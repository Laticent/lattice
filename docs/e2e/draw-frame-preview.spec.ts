import type { Page } from '@playwright/test';
import { pictureStill } from './barriers';
import { expect, gotoStudio, LIVE_PREVIEW, livePreview, setEditorContent, test } from './studio-fixture';

// ── The previews draw function-plot (and, in the next steps, Mermaid and math) in a SANDBOXED DRAW FRAME, not in the
//    page that holds the deck (owner decisions 14 and 15, D1 A, 2026-10-20; HARD RULE #23: the real Studio) ──
//
//   1. DRAWN       a ```functionplot fence draws in the live preview as it did before
//   2. NOT IN PAGE the preview frame never loads function-plot.js, and its document holds no copy of the library
//   3. SANDBOXED   the Studio page holds ONE draw frame for it, `sandbox="allow-scripts"` and nothing more (no
//                  allow-same-origin, so an opaque origin), laid out but invisible
//   4. THREE WIDTHS the plot fits 1440, 820 and 390 px (screenshots when LATTICE_EVIDENCE_DIR is set)

test.describe.configure({ timeout: 300_000 });

const DECK = '---\ntheme: indaco\n---\n\n## A plot\n\n```functionplot\n{ "data": [{ "fn": "x^2" }, { "fn": "sin(x)" }], "grid": true }\n```\n';

// BASELINE MODE (LATTICE_NO_DRAW_HOST=1): the host's name is defined as null before the page's own code runs, so the Studio
// does not install it and the runtime takes the old in-page path. The same checks of the drawing run and the checks of the
// frame are skipped, so one build gives both sides of a before and after (screenshots, latency) without a second checkout.
const baseline = !!process.env.LATTICE_NO_DRAW_HOST;

// All three engines, as plugin-slots.spec.ts runs them: `@gecko` runs on the desktop (Chromium) project and the gecko one;
// the `@webkit-tablet` twin runs on WebKit. A sandboxed srcdoc frame, its CSP and postMessage are engine behavior.
for (const tag of [' @gecko', ' @webkit-tablet']) {
test(`function-plot draws in the preview through a sandboxed draw frame, and its library never loads into the deck page @smoke${tag}`, async ({ page, browserName }) => {
	const evidence = process.env.LATTICE_EVIDENCE_DIR;
	if (baseline) await page.addInitScript(() => Object.defineProperty(window, '__latticeDrawHost', { value: null, writable: false, configurable: false }));
	const loaded: string[] = [];
	page.on('request', (r) => {
		if (/function-plot\.js/.test(r.url())) loaded.push(`${r.frame()?.url() || ''} → ${r.url()}`);
	});
	await gotoStudio(page);
	const preview = livePreview(page);
	const frames = page.locator('iframe[data-lattice-draw-frame="function-plot"]');
	const started = Date.now();
	await setEditorContent(page, DECK);

	// 1. DRAWN
	const plot = preview.locator('[data-lattice-hydrate="function-plot"] svg.function-plot');
	await expect(plot).toHaveCount(1, { timeout: 60_000 });
	await expect(preview.locator('[data-lattice-hydrate="function-plot"]')).toHaveAttribute('data-lattice-settle', 'rendered');
	const firstDrawMs = Date.now() - started;
	await expect(plot.locator('path.line').first()).toBeAttached();

	if (!baseline) await framesAndPage();
	else test.info().annotations.push({ type: 'baseline', description: 'the library loaded into the preview page, as before' });
	async function framesAndPage() {
	// 2. NOT IN PAGE: no script tag for the library in the preview's document, and the library was never requested by it.
	await expect(preview.locator('script[src*="function-plot"]')).toHaveCount(0);
	expect(await preview.locator('html').evaluate(() => typeof (window as unknown as { functionPlot?: unknown }).functionPlot)).toBe('undefined');

	// 3. SANDBOXED: one frame, the pool's sandbox, an opaque origin.
	await expect(frames).toHaveCount(1);
	expect(await frames.first().getAttribute('sandbox')).toBe('allow-scripts');
	expect(await frames.first().evaluate((el) => (el as HTMLIFrameElement).contentDocument === null)).toBe(true);
	// The library was fetched by the Studio page (the host pins it), not by the preview frame.
	expect(loaded.filter((l) => l.includes('srcdoc') || l.startsWith('about:srcdoc')), `the preview frame requested the library: ${loaded.join(' | ')}`).toEqual([]);
	}

	// A later edit redraws through the same frame: no second frame, and it is faster than the first.
	const again = Date.now();
	await setEditorContent(page, DECK.replace('sin(x)', 'cos(x)'));
	await expect(preview.locator('[data-lattice-hydrate="function-plot"] svg.function-plot')).toHaveCount(1);
	if (!baseline) await expect(frames).toHaveCount(1);
	const redrawMs = Date.now() - again;
	test.info().annotations.push({ type: 'latency', description: `first draw ${firstDrawMs} ms, redraw ${redrawMs} ms` });
	// Each phase of the first draw, from the page's own timeline (the host marks them): where the time goes.
	const marks = await page.evaluate(() => performance.getEntriesByType('mark').filter((m) => m.name.startsWith('lattice-draw:')).map((m) => `${m.name.slice(13)}@${Math.round(m.startTime)}`));
	test.info().annotations.push({ type: 'phases', description: marks.join(' ') });

	// 4. THREE WIDTHS
	for (const [width, height] of [
		[1440, 900],
		[820, 1180],
		[390, 844],
	]) {
		await page.setViewportSize({ width, height });
		await expect(plot).toBeVisible();
		await pictureStill(page);
		if (evidence) await page.screenshot({ path: `${evidence}/draw-frame-plot${baseline ? '-baseline' : ''}-${browserName}-${width}.png` });
	}
});
}

// ── MERMAID: the same wall. The preview frame holds a stand-in for `window.mermaid` that sends each definition to a
//    sandboxed draw frame; the library is never loaded into the deck's page. A flowchart's tooltip and a gantt's link
//    still work, and the diagram fits the three widths.
// The preview shows one slide at a time, so each diagram has its own deck.
/**
 * WHAT THE LIVE PREVIEW HOLDS, for a failure message. Local failures of the redraw checks below (2026-12-06, under load)
 * wrote the slide and reached gate 6, and the frame was revealed, yet its slide held only the page number. The dump reads
 * the scheduler's trace (DeckPreview.tsx `previewTrace`), the host's state (single-slide-render.ts `LiveHost`) and the
 * frame's document. Its `srcdoc` fields found the cause: the attribute held the newest document while the frame showed the
 * previous one, a stale commit that single-slide-render.ts `stampWrite` now refuses.
 */
async function previewDump(page: Page) {
	return page.evaluate((sel) => {
		const host = document.querySelector('[data-lattice-gate]') as (HTMLElement & { __latticePendingLoad?: boolean; __latticeRevealPoll?: unknown; __latticeStaleRewrites?: number }) | null;
		const fr = document.querySelector(sel) as HTMLIFrameElement | null;
		const doc = fr?.contentDocument;
		const slide = doc?.querySelector('.lattice');
		return {
			trace: (window as unknown as { __latticePreviewTrace?: string[] }).__latticePreviewTrace,
			gate: host?.getAttribute('data-lattice-gate'),
			now: Math.round(performance.now()),
			pendingLoad: host?.__latticePendingLoad,
			revealPoll: !!host?.__latticeRevealPoll,
			staleRewrites: host?.__latticeStaleRewrites ?? 0,
			frames: host?.querySelectorAll('iframe').length,
			opacity: fr?.style.opacity,
			readyState: doc?.readyState,
			slides: doc?.querySelectorAll('.lattice').length,
			text: (slide?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
			settle: [...(doc?.querySelectorAll('[data-lattice-settle]') || [])].map((e) => e.getAttribute('data-lattice-settle')),
			svgs: doc?.querySelectorAll('svg[id^="lattice-mmd-"]').length,
			drawFrames: document.querySelectorAll('iframe[data-lattice-draw-frame]').length,
			slideHtml: (slide?.outerHTML || '').replace(/\s+/g, ' ').slice(0, 600),
			// The frame's srcdoc ATTRIBUTE is the last document the renderer wrote; the document is what the browser shows.
			// They disagree when a write never committed.
			srcdocLen: fr?.srcdoc.length,
			srcdocTheme: /data-theme="([^"]+)"/.exec(fr?.srcdoc || '')?.[1],
			srcdocDrafted: (fr?.srcdoc || '').includes('Drafted'),
			srcdocFlow: (fr?.srcdoc || '').includes('A flow'),
			docTheme: doc?.querySelector('section')?.getAttribute('data-theme'),
		};
	}, LIVE_PREVIEW);
}

const FLOW_DECK = `---
theme: indaco
---

## A flow

\`\`\`mermaid
flowchart LR
  A[Draft] --> B{Review}
  B -->|ok| C[Ship]
  click A "https://example.com/draft" "Where it starts"
\`\`\`
`;
const GANTT_DECK = `---
theme: indaco
---

## A schedule

\`\`\`mermaid
gantt
  dateFormat YYYY-MM-DD
  section Build
  Design :d1, 2026-01-01, 5d
  Ship :d2, after d1, 3d
  click d1 href "https://example.com/design"
\`\`\`
`;

for (const tag of [' @gecko', ' @webkit-tablet']) {
	test(`mermaid draws in the preview through a sandboxed draw frame, with its tooltip and its gantt link, and its library never loads into the deck page @smoke${tag}`, async ({ page, browserName }) => {
		// The host offers Mermaid (docs/src/lib/preview-draw-host.ts `KINDS`), so the frame arm runs; with LATTICE_NO_DRAW_HOST=1 the same
		// spec measures the in-page path for the before/after.
		const evidence = process.env.LATTICE_EVIDENCE_DIR;
		if (baseline) await page.addInitScript(() => Object.defineProperty(window, '__latticeDrawHost', { value: null, writable: false, configurable: false }));
		const loaded: string[] = [];
		page.on('request', (r) => {
			if (/mermaid(\.min)?\.js/.test(r.url())) loaded.push(`${r.frame()?.url() || ''} → ${r.url()}`);
		});
		await gotoStudio(page);
		const preview = livePreview(page);
		const started = Date.now();
		await setEditorContent(page, FLOW_DECK);

		const flow = preview.locator('svg[id^="lattice-mmd-"]').first();
		await expect(flow).toBeAttached({ timeout: 90_000 });
		await expect(preview.locator('[data-lattice-settle="rendered"]').first()).toBeAttached({ timeout: 90_000 });
		const firstDrawMs = Date.now() - started;
		await expect(flow.locator('.node').first()).toBeAttached();

		const offered = await page.evaluate(() => !!(window as unknown as { __latticeDrawHost?: { kinds?: string[] } }).__latticeDrawHost?.kinds?.includes('mermaid'));
		if (offered) {
			// NOT IN PAGE; ONE SANDBOXED FRAME; the library was fetched by the Studio page, not by the preview frame.
			expect(await preview.locator('html').evaluate(() => typeof (window as unknown as { mermaid?: { render?: unknown } }).mermaid?.render)).toBe('function');
			await expect(preview.locator('script[src*="mermaid"]')).toHaveCount(0);
			const frames = page.locator('iframe[data-lattice-draw-frame="mermaid"]');
			await expect(frames).toHaveCount(1);
			expect(await frames.first().getAttribute('sandbox')).toBe('allow-scripts');
			expect(loaded.filter((l) => l.startsWith('about:srcdoc')), `the preview frame requested the library: ${loaded.join(' | ')}`).toEqual([]);
		}

		// A LATER EDIT redraws: the time from the edit to the new label, through the open frame (or the loaded library).
		const again = Date.now();
		// THE PREVIEW TRACE (DeckPreview.tsx `previewTrace`): the live preview logs what its scheduler decided while this
		// array exists, and a failure prints it with the frame's state (`previewDump`). Run 47657741151 lost this edit on
		// webkit-tablet: WebKit committed the previous write's srcdoc over the newest one (single-slide-render.ts `stampWrite`).
		await page.evaluate(() => {
			(window as unknown as { __latticePreviewTrace: string[] }).__latticePreviewTrace = [];
		});
		await setEditorContent(page, FLOW_DECK.replace('Draft', 'Drafted'));
		try {
			await expect(preview.locator('svg[id^="lattice-mmd-"]').first()).toContainText('Drafted', { timeout: 60_000 });
		} catch (e) {
			console.log(`[preview-trace] ${JSON.stringify(await previewDump(page))}`);
			throw e;
		}
		const redrawMs = Date.now() - again;
		// THE STALE-COMMIT GUARD AT WORK: a pass that needed a re-send says so, the evidence that it fired and recovered.
		const resent = await page.evaluate(() => (document.querySelector('[data-lattice-gate]') as (HTMLElement & { __latticeStaleRewrites?: number }) | null)?.__latticeStaleRewrites ?? 0);
		if (resent) console.log(`[stale-rewrites] ${resent} on a passing redraw`);
		await setEditorContent(page, FLOW_DECK);
		try {
			await expect(preview.locator('svg[id^="lattice-mmd-"]').first()).not.toContainText('Drafted', { timeout: 60_000 });
		} catch (e) {
			console.log(`[preview-trace] ${JSON.stringify(await previewDump(page))}`);
			throw e;
		}

		// THE TOOLTIP: hovering the clickable node shows its text.
		const node = preview.locator('g.node.clickable').first();
		await expect(node).toBeAttached();
		if (offered) await expect(node).toHaveAttribute('data-lattice-tip', 'Where it starts');
		// A real pointer reaches the node only through the Studio's own stage, which the preview owns; the binder is the subject here.
		await node.dispatchEvent('mouseover');
		await expect(preview.locator('body > .mermaidTooltip').first()).toHaveText('Where it starts');

		// THE GANTT LINK: the bar of a task with a `click` opens the link; the frame sent the chart's links with its drawing.
		await setEditorContent(page, GANTT_DECK);
		const bar = preview.locator('svg[id^="lattice-mmd-"] rect[id$="-d1"]').first();
		await expect(bar).toBeAttached({ timeout: 60_000 });
		await preview.locator('html').evaluate(() => {
			const opened: string[] = [];
			(window as unknown as { __opened: string[] }).__opened = opened;
			window.open = ((u: string) => {
				opened.push(String(u));
				return null;
			}) as typeof window.open;
		});
		await bar.dispatchEvent('click');
		expect(await preview.locator('html').evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(['https://example.com/design']);

		test.info().annotations.push({ type: 'latency', description: `mermaid first draw ${firstDrawMs} ms, redraw ${redrawMs} ms` });
		const marks = await page.evaluate(() => performance.getEntriesByType('mark').filter((m) => m.name.startsWith('lattice-draw:')).map((m) => `${m.name.slice(13)}@${Math.round(m.startTime)}`));
		test.info().annotations.push({ type: 'phases', description: marks.join(' ') });
		if (evidence) {
			for (const [width, height] of [
				[1440, 900],
				[820, 1180],
				[390, 844],
			]) {
				await page.setViewportSize({ width, height });
				await expect(flow).toBeVisible();
				await pictureStill(page);
				await page.screenshot({ path: `${evidence}/draw-frame-mermaid${baseline ? '-baseline' : ''}-${browserName}-${width}.png` });
			}
		}
	});
}

test('a Studio export draws Mermaid itself, never through the preview draw frame @smoke', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'the export path is the same code on every engine; one engine is enough to pin that the frame is not used');
	test.setTimeout(240_000);
	// Every draw the host takes leaves a mark. Tag each one with WHO asked, from the call stack at the mark: the preview
	// frame's runtime (lattice-runtime.js) or the Studio's deck-wide plugin check (the plugin-checks-run chunk, 3 s after
	// the deck settles). Anything else is the export. This replaces a wait for the draws to go quiet (a 3.5 s sleep
	// inside a poll, HARD RULE #32): a background draw that lands during the export is now named, not miscounted.
	await page.addInitScript(() => {
		const w = window as unknown as { __draws: string[] };
		w.__draws = [];
		const mark = performance.mark.bind(performance);
		performance.mark = ((name: string, options?: PerformanceMarkOptions) => {
			if (name === 'lattice-draw:draw-called') {
				const limit = Error.stackTraceLimit;
				Error.stackTraceLimit = 100;
				const stack = new Error().stack ?? '';
				Error.stackTraceLimit = limit;
				w.__draws.push(/lattice-runtime/.test(stack) ? 'preview' : /plugin-checks-run/.test(stack) ? 'check' : `other: ${stack.split('\n').slice(1, 6).join(' | ')}`);
			}
			return mark(name, options);
		}) as typeof performance.mark;
	});
	const draws = () => page.evaluate(() => (window as unknown as { __draws: string[] }).__draws);
	await gotoStudio(page);
	const preview = livePreview(page);
	await setEditorContent(page, FLOW_DECK);
	await expect(preview.locator('svg[id^="lattice-mmd-"]').first()).toBeAttached({ timeout: 90_000 });
	// Positive control: the tagging sees the preview's own draw, so an empty "other" list below is not a blind spot.
	await expect.poll(draws, { timeout: 30_000 }).toContain('preview');
	expect((await draws()).filter((d) => d.startsWith('other')), 'a draw before the export came from an unknown caller').toEqual([]);
	await page.getByRole('button', { name: 'Share', exact: true }).first().click();
	await page.getByRole('dialog').getByRole('button', { name: /^PDF/ }).first().click();
	const download = page.waitForEvent('download', { timeout: 200_000 });
	await page.getByRole('dialog').getByRole('button', { name: /^Download PDF/ }).click();
	await download;
	expect((await draws()).filter((d) => d.startsWith('other')), 'the export asked the draw host to draw').toEqual([]);
});

test('when the Mermaid frame cannot load its modules, the host says so at once and the next preview draws in the page @smoke', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'the fallback is engine-independent code; one engine pins it');
	test.setTimeout(240_000);
	// The frame's modules fail (a stale deploy, a dropped link), but only AFTER the preview frame has installed its stand-in for Mermaid:
	// the hard case, where the page must take the figure back from a stand-in it already holds. The gate holds every request under
	// frames/mermaid/ until the test lets it fail.
	let release: () => void = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(/\/frames\/mermaid\//, async (route) => {
		await gate;
		await route.abort();
	});
	// A LISTENER, not a poll: the preview frame fires no event when it installs its Mermaid stand-in, so this traps the
	// assignment itself. The init script runs at document start in every frame, including each document the preview swaps
	// in, and calls back the moment `window.mermaid.render` is a function. Polling the frame instead raced those swaps:
	// a read against a replaced document threw "Execution context was destroyed", and expect.poll does not retry a throw
	// (studio-smoke, run 41949443186).
	let standInInstalled: () => void = () => {};
	const installed = new Promise<void>((resolve) => {
		standInInstalled = resolve;
	});
	await page.exposeFunction('__latticeMermaidStandIn', () => standInInstalled());
	await page.addInitScript(() => {
		const w = window as unknown as { mermaid?: { render?: unknown }; __latticeMermaidStandIn?: () => void };
		let value: unknown;
		Object.defineProperty(window, 'mermaid', {
			configurable: true,
			get: () => value,
			set: (v) => {
				value = v;
				if (typeof (v as { render?: unknown } | undefined)?.render === 'function') w.__latticeMermaidStandIn?.();
			},
		});
	});
	// EVERY MERMAID FRAME OPENED AFTER THE KIND WAS GIVEN BACK, counted as it is inserted, not only at the end: a frame that opens for
	// the dead kind fails and is removed again, so a count taken at the end sees it only when it lands in that window (once under load
	// on #3864's branch). The edit below warms Mermaid (render-engine.ts `warmPreviewDrawHost`), which opened one on every run.
	await page.addInitScript(() => {
		if (window.top !== window) return;
		const w = window as unknown as { __latticeLateDrawFrames?: number; __latticeDrawHost?: { kinds?: readonly string[] } };
		w.__latticeLateDrawFrames = 0;
		new MutationObserver((records) => {
			for (const r of records)
				for (const n of r.addedNodes)
					if (n instanceof HTMLIFrameElement && n.dataset.latticeDrawFrame === 'mermaid' && w.__latticeDrawHost?.kinds && !w.__latticeDrawHost.kinds.includes('mermaid')) w.__latticeLateDrawFrames = (w.__latticeLateDrawFrames ?? 0) + 1;
		}).observe(document, { childList: true, subtree: true });
	});
	await gotoStudio(page);
	const preview = livePreview(page);
	await setEditorContent(page, FLOW_DECK);
	await installed;
	release();
	// The host learns of the failure from the frame at once, not after its 30 s open timeout.
	await expect
		.poll(() => page.evaluate(() => (window as unknown as { __latticeDrawHost?: { kinds?: string[] } }).__latticeDrawHost?.kinds?.includes('mermaid') ?? false), { timeout: 20_000 })
		.toBe(false);
	// The next edit finds a stand-in that is stale and loads the library into the page.
	await setEditorContent(page, FLOW_DECK.replace('Draft', 'Drafted'));
	await expect(preview.locator('svg[id^="lattice-mmd-"]').first()).toContainText('Drafted', { timeout: 90_000 });
	expect(await page.locator('iframe[data-lattice-draw-frame="mermaid"]').count(), 'the failed frame is gone').toBe(0);
	expect(await page.evaluate(() => (window as unknown as { __latticeLateDrawFrames?: number }).__latticeLateDrawFrames), 'no Mermaid frame opened after the kind was given back').toBe(0);
});

test("the Studio's deck-wide diagram check draws through the frame and never loads Mermaid into the page @gecko @webkit-tablet", async ({ page }) => {
	test.setTimeout(240_000);
	const pageLibrary: string[] = [];
	page.on('request', (r) => {
		// LOADED AS CODE, not merely fetched. The Studio's idle warm-up `fetch()`es the diagram library once this browser has
		// shown a diagram, so a later diagram met offline still draws (studio-warm.ts); that request executes nothing.
		// Counting it failed this test whenever the warm-up started inside its window: 5 of 11 Firefox runs (followups.d/3087-p5).
		if (/mermaid\.min\.js/.test(r.url()) && r.resourceType() === 'script') pageLibrary.push(r.url());
	});
	await gotoStudio(page);
	const preview = livePreview(page);
	const slide = (n: number) => `## Flow ${n}\n\n\`\`\`mermaid\nflowchart LR\n  A${n}[Draft] --> B${n}[Ship]\n\`\`\`\n`;
	await setEditorContent(page, `---\ntheme: indaco\n---\n\n${slide(1)}\n---\n\n${slide(2)}\n---\n\n${slide(3)}`);
	await expect(preview.locator('svg[id^="lattice-mmd-"]').first()).toBeAttached({ timeout: 90_000 });
	// The preview draws the current slide (one draw). The check starts 900 ms after the deck settles and draws all three, one after the other.
	await expect
		.poll(() => page.evaluate(() => performance.getEntriesByName('lattice-draw:draw-called').length), { timeout: 60_000, message: 'the check drew the other slides' })
		.toBeGreaterThanOrEqual(4);
	expect(pageLibrary, 'the Studio page loaded the Mermaid library').toEqual([]);
});

// A diagram that arrives in a frame that has never held one is hidden under its tag within a beat, not left as source for seconds. The
// frame answers the runtime's library request on the spot (it installs the stand-in), so no load is coming to run the pass again; the
// pass has to run itself, or the fence's source stays on screen until some later edit does (measured before the fix: 99 painted frames).
// Counts the frames the preview PAINTS with the source visible, as docs/scripts/diagram-flash-bench.mjs does, from a sampler installed at
// document start in every preview frame (a document the Studio replaces would lose one installed later).
test('the first diagram a preview gains does not paint its source @gecko @webkit-tablet', async ({ page }) => {
	test.setTimeout(240_000);
	await page.addInitScript(() => {
		if (window === window.top) return;
		const w = window as unknown as { __srcFrames: number };
		w.__srcFrames = 0;
		const tick = () => {
			const code = [...document.querySelectorAll('pre > code')].find((c) => (c.textContent || '').includes('flowchart LR')) as HTMLElement | undefined;
			if (code) {
				const r = code.getBoundingClientRect();
				if (r.width > 2 && r.height > 2 && getComputedStyle(code).visibility !== 'hidden') w.__srcFrames++;
			}
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	await gotoStudio(page);
	const preview = livePreview(page);
	const frameCount = () => preview.locator('.lattice').first().evaluate(() => (window as unknown as { __srcFrames: number }).__srcFrames);
	// The caret ends on the last (prose) slide, so the diagram slide has never been shown when the test opens it.
	await setEditorContent(page, '---\ntheme: lattice\npalette: indaco\n---\n\n# Prose\n\nNo diagram yet.\n\n---\n\n<!-- @meta{layout=diagram} -->\n\n## Signals move from input to decision.\n\n```mermaid\nflowchart LR\n  A[Input] --> B[Process]\n  B --> C{Decision}\n  C -->|yes| D[Ship]\n```\n\n---\n\n# Last\n\nThe caret ends here.\n');
	await expect(preview.locator('.lattice').first()).toBeAttached({ timeout: 60_000 });
	await expect(preview.locator('section').first()).toContainText('The caret ends here', { timeout: 60_000 });
	const before = await frameCount();
	await page.getByRole('button', { name: /^Slide 2/ }).click();
	await expect(preview.locator('pre[data-lattice-hydrate="mermaid"]')).toHaveAttribute('data-lattice-settle', 'rendered', { timeout: 60_000 });
	const frames = (await frameCount()) - before;
	test.info().annotations.push({ type: 'source-frames', description: String(frames) });
	// The page's own slow path is about ten frames (the 150 ms debounce); the bug was around a hundred.
	expect(frames, `${frames} painted frames showed the diagram's source`).toBeLessThan(40);
});
