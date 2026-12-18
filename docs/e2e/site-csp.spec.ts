import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { pageSettler } from './barriers';
import { BASE_URL } from './storage-pin';
import { gotoStudio, SHARE_EXPORTS, setEditorContent } from './studio-fixture';

// THE STRICT CSP HOLDS ON THE PAGES THAT CARRY IT (#3207, stage 1; docs/scripts/csp.mjs).
//
// csp.mjs hashes every inline script a policy page ships and writes a policy
// that admits nothing else. What no build step can see is code that builds a script or a
// style AT RUN TIME, or loads something from another origin. The browser reports each of
// those as a `securitypolicyviolation` event, and this spec fails on any. It also drives the
// two features a policy most easily breaks while they still look fine: the search (⌘K loads a
// module and fetches the index, and CommandMenu swallows a load failure into "no doc
// results") and the palette/mode controls (their label rules were a runtime <style> until
// this change).
//
// The page list is read from the built dist/ — every page csp.mjs actually gave a policy —
// so a page that gains or loses one is covered without editing this file.

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const CSP_META = 'meta[http-equiv="Content-Security-Policy"]';

function policyRoutes(): string[] {
	const out: string[] = [];
	(function walk(dir: string) {
		for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
			const p = path.join(dir, e.name);
			if (e.isDirectory()) {
				if (e.name !== '_astro' && !p.includes(`${path.sep}playground${path.sep}v`)) walk(p);
			} else if (e.name === 'index.html' && fs.readFileSync(p, 'utf8').includes('http-equiv="Content-Security-Policy"')) {
				const rel = path.relative(DIST, path.dirname(p)).split(path.sep).join('/');
				out.push(rel ? `/${rel}/` : '/');
			}
		}
	})(DIST);
	return out.sort();
}

/**
 * Record every CSP violation from the first byte, in EVERY frame, then return a reader for them.
 *
 * In every frame because a preview is a frame: a srcdoc preview inherits the page's policy, and a
 * script it refuses is reported to the FRAME's document, never the page's. A reader that listened on
 * the page alone passed while the Playground's preview sat blank under stage 1's trial. The report
 * goes out through a binding, which reaches a sandboxed frame too (the draw host, the code sandbox).
 * `clear()` forgets what was seen so far, for a test that walks many pages.
 *
 * AND FROM THE CONSOLE, because the event is not always fired. Measured 2026-11-17 with an inline
 * script put back into the single-slide preview: WebKit fired `securitypolicyviolation` in the frame;
 * Chromium and Gecko refused the script, printed the refusal, and fired nothing, so an event-only
 * reader stayed green over a blank preview. Gecko's "Ignoring …" notices are about a source the
 * frame's own policy names and makes moot, not a refusal, so they do not count.
 */
const CSP_REFUSAL = /^Refused to |Content-Security-Policy:.*\bblocked\b/;
function watchConsoleRefusals(page: Page, seen: string[]) {
	page.on('console', (m) => {
		const text = m.text();
		if (CSP_REFUSAL.test(text)) seen.push(`console: ${text.slice(0, 240)}`);
	});
}
async function watchViolations(page: Page) {
	const seen: string[] = [];
	watchConsoleRefusals(page, seen);
	await page.exposeBinding('__reportCsp', (src, what: string) => {
		const where = src.frame === page.mainFrame() ? '' : ` (in frame ${src.frame.url().slice(0, 60)})`;
		seen.push(`${what}${where}`);
	});
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (e) => {
			(window as unknown as { __reportCsp: (w: string) => void }).__reportCsp(`${e.effectiveDirective} blocked ${e.blockedURI || 'inline'} ${e.sample ?? ''}`.trim());
		});
	});
	return Object.assign(() => Promise.resolve([...seen]), { clear: () => void seen.splice(0) });
}

// Pages settle with barriers.ts `pageSettler`: no request in flight and the main thread idle, twice in a row. NOT
// `waitForLoadState('networkidle')`: that is a quiet period, so load can stretch it, and on Gecko under four workers it
// never arrived on the Playground with no request of the page's still open (1 run in 8; engineering/gotchas/
// browser-engine.md, "networkidle0 stays a duration").

// One page of each kind csp.mjs covers: a Starlight docs page, a standalone article, the
// features catalog, a catalog Learn page, a library demo shell and the offline fallback — and,
// since stage 2, the pages that build a slide preview: a component page, the function-plot plugin
// page (its figure draws in the draw host's sandboxed frame, which needs `'unsafe-eval'` the page
// itself never grants) and the Playground.
// (Not Cadenza or Suono: csp.mjs holds them back by name until a change drives their on-device voices
// under the policy. The Studio is below, driven through its exports.) The landing page is in the
// every-page cell below, which walks every route that carries the policy.
const REPRESENTATIVE = ['/getting-started/', '/comparison/', '/features/', '/plugins/math/learn/', '/libraries/lente/', '/offline/', '/components/chart/bar/', '/plugins/function-plot/', '/playground/'];

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko a page of every kind loads under its strict CSP with no violation', async ({ page }) => {
	const violations = await watchViolations(page);
	const settle = pageSettler(page);
	for (const route of REPRESENTATIVE) {
		await page.goto(route, { waitUntil: 'load' });
		// The policy is really there: a test that passes because the page had none proves nothing.
		await expect(page.locator(CSP_META)).toHaveCount(1);
		await settle();
		expect(await violations(), route).toEqual([]);
	}
});

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko search, the palette picker and the mode toggle work under the CSP', async ({ page }) => {
	const violations = await watchViolations(page);
	await page.goto('/getting-started/');
	await expect(page.locator(CSP_META)).toHaveCount(1);

	// The palette label is painted by the static rules SiteHeader ships, keyed on <html
	// data-palette>: the current palette's label computes to `inline`, every other to `none`.
	// Read as computed style rather than visibility, because on a phone the control itself sits
	// in the closed menu sheet; the rule applies (or not) at every width.
	const labels = await page.evaluate(() => {
		const current = document.documentElement.getAttribute('data-palette');
		const spans = [...document.querySelectorAll<HTMLElement>('.site-header [data-palette-label]')];
		return {
			current: spans.filter((s) => s.dataset.paletteLabel === current).map((s) => getComputedStyle(s).display),
			others: [...new Set(spans.filter((s) => s.dataset.paletteLabel !== current).map((s) => getComputedStyle(s).display))],
		};
	});
	expect(labels.current.length).toBeGreaterThan(0);
	expect(new Set(labels.current)).toEqual(new Set(['inline']));
	expect(labels.others).toEqual(['none']);

	// Search: a real search hit, not merely an open dialog. The signal it can open: the island
	// that holds the search button has hydrated (Astro removes `ssr` on mount). A click before
	// that lands on the server-rendered button, opens nothing, and failed 1 run in 10.
	await expect(page.locator('.site-header astro-island:has(button[aria-label^="Search"])').first()).not.toHaveAttribute('ssr');
	await page.locator('.site-header').getByRole('button', { name: /^Search/ }).filter({ visible: true }).first().click();
	await page.getByPlaceholder(/Search docs, jump to a page/).fill('front matter');
	await expect(page.getByRole('option', { name: /front.matter reference/i }).first()).toBeVisible();
	await page.keyboard.press('Escape');
	// The signal the header is reachable again: Radix hides everything outside an open dialog
	// from the accessibility tree until the dialog has finished closing.
	await expect(page.getByRole('dialog')).toHaveCount(0);

	// The mode control moves to its next stop (system → dark → light → system).
	const pref = () => page.evaluate(() => document.documentElement.getAttribute('data-mode-pref'));
	const before = await pref();
	const modeButton = page.locator('.site-header').getByRole('button', { name: /^Color mode:/ }).filter({ visible: true });
	if ((await modeButton.count()) === 0) {
		// A phone keeps the mode control in the menu sheet.
		await page.locator('.site-header').getByRole('button', { name: 'Menu' }).click();
	}
	await page.getByRole('button', { name: /^Color mode:/ }).filter({ visible: true }).first().click();
	await expect.poll(pref).not.toBe(before);

	expect(await violations()).toEqual([]);
});

// LOADING IS NOT USING. The first version of this spec only loaded pages, and review found two
// features a policy broke without a sound: Calco's PPTX export (HarfBuzz builds code from strings
// through an alias no text search sees; the export hung at "Embedding fonts…") and the voice
// demos' cloud calls. These tests drive the features themselves: they are the run-time guard for
// what static analysis cannot see.

// Calco carries the policy since its font subsetter moved into a same-origin worker, which starts with no policy of its
// own (docs/src/components/studio/export/font-subset-worker.js; HarfBuzz's woff2 decoder builds code from strings).
// This pins the feature itself: the fonts really are embedded, under the policy, with nothing refused.
test('@smoke Calco’s PowerPoint export embeds its fonts', async ({ page }) => {
	const violations = await watchViolations(page);
	await page.goto('/libraries/calco/');
	await expect(page.locator(CSP_META)).toHaveCount(1);
	await page.locator('#pptxBtn').click();
	// The signal is Calco's own status line, written when the file is done ("… · N fonts
	// embedded · K KB"). Rasterizing and subsetting takes a few seconds on a CI runner.
	await expect(page.locator('#status')).toContainText(/fonts embedded/, { timeout: 60_000 });
	const fonts = Number((await page.locator('#status').textContent())?.match(/(\d+) fonts embedded/)?.[1] ?? 0);
	expect(fonts).toBeGreaterThan(0);
	expect(await violations()).toEqual([]);
});

// THE STUDIO, UNDER ITS POLICY (#3581 slice C; engineering/decisions/2026-12-11-studio-csp.md). Each export is where the
// policy bit before, so each is driven to a FILE and the file is read, because each failure was quiet:
//   - PDF: the glyph subsetter's woff2 decoder builds code from strings. Refused on the page, every face failed, and
//     the PDF drew its words as pictures: still a PDF, still "ready". So the file must hold an embedded font program.
//   - PowerPoint: the same subsetter, for Calco's embedded faces ("Embedding fonts…" hung). The file must embed one.
//   - Webpage: the prune lays the assembled player out in a frame and probes what its script made. As a srcdoc the frame
//     inherited the page's policy and the player's script never ran. It now opens through the player frame shell; the
//     player's own policy must be in the file, the prune must have run (the file is small), and no frame may report a
//     refusal. That its fonts were subset to the CLI's bytes is test/integration/export/player-host-parity.test.js's.
// The file is read from the download. An iPhone or iPad user agent saves through the share sheet instead (download.js),
// which export-filenames.spec.ts drives; here the page is told it is not iOS, so it downloads, on the project's own
// engine and box.
const STUDIO_DECK = [
	'<!-- @meta{layout=title} -->\n\n# Atlas expansion plan\n\n`Growth · FY27`\n\nThree markets, one playbook.',
	'## Why now\n\n- First\n  - Demand is already there.\n- Second\n  - The platform is ready.',
].join('\n\n---\n\n');

async function exportedBytes(page: Page, format: 'pdf' | 'pptx' | 'webpage'): Promise<Buffer> {
	const { row, confirm } = SHARE_EXPORTS[format];
	await page.getByRole('button', { name: 'Share', exact: true }).first().click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: row }).click();
	// The editable PowerPoint is the one that embeds fonts (Calco's font host); the picture-only file draws the page.
	if (format === 'pptx') {
		const editable = dialog.getByRole('switch', { name: 'Editable text' });
		if ((await editable.getAttribute('aria-checked')) !== 'true') await editable.click();
	}
	const download = page.waitForEvent('download', { timeout: 240_000 });
	await dialog.getByRole('button', { name: confirm as RegExp }).click();
	const bytes = fs.readFileSync((await (await download).path()) as string);
	// The sheet stays open after an export, and while it is open the rest of the Studio is inert.
	if (await dialog.isVisible()) await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	return bytes;
}

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko the Studio’s PDF, PowerPoint and Webpage exports run under the CSP', async ({ page }) => {
	test.setTimeout(900_000);
	const violations = await watchViolations(page);
	await page.addInitScript(() => {
		// Not iOS (download.js `isIOSLike`): the export downloads instead of waiting on the share sheet.
		Object.defineProperty(navigator, 'platform', { configurable: true, get: () => 'Linux x86_64' });
		Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => navigator.appVersion.replace(/iPhone|iPad|iPod/g, 'X11') });
	});
	// Type at desktop width, where the editor is on screen (a phone shows the preview first), then export from the
	// project's own box.
	const target = page.viewportSize() ?? { width: 1440, height: 900 };
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await expect(page.locator(CSP_META)).toHaveCount(1);
	await setEditorContent(page, STUDIO_DECK);
	await page.setViewportSize(target);

	// An embedded TrueType program: the subsetter ran. Without it every word is a picture and there is none. Read through
	// pdf-lib, because the writer packs its objects into compressed object streams.
	const { PDFDocument, PDFDict, PDFName } = await import('pdf-lib');
	const pdf = await PDFDocument.load(await exportedBytes(page, 'pdf'));
	const fontFiles = pdf.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.has(PDFName.of('FontFile2'))).length;
	expect(fontFiles, 'the PDF embeds no font: its words were drawn as pictures').toBeGreaterThan(0);

	const pptx = await exportedBytes(page, 'pptx');
	const JSZip = (await import('jszip')).default;
	const zip = await JSZip.loadAsync(pptx);
	expect(Object.keys(zip.files).filter((f) => /^ppt\/fonts\/.+\.fntdata$/.test(f)).length, 'the PowerPoint embeds no font').toBeGreaterThan(0);

	const html = (await exportedBytes(page, 'webpage')).toString('utf8');
	expect(html).toMatch(/<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-/);
	expect(html).toContain('Atlas expansion plan');
	// The prune ran: it probes the player in its frame and drops the visual contract's unused rules, taking the file from
	// ~1.6 MB toward ~0.4 MB (share-export.ts). A frame that could not open ships the whole player, with no refusal to show.
	expect(html.length, 'the Webpage export shipped the unpruned player: its frame did not open').toBeLessThan(1_000_000);

	expect(await violations()).toEqual([]);
});

// Every control on every library demo that carries a policy, pressed once. A demo is a page of
// buttons that run real library code (a wasm module, a worker, a generated file), so this is
// where a feature the policy blocks shows up. Downloads are accepted and discarded.
//
// HOW IT WAITS (HARD RULE #32: a signal, never a duration). A violation can fire seconds after
// the click that caused it (Calco's subsetter evaluates code only after it rasterizes). So:
//   - violations are reported OUT of the page, through a binding, as they happen. Nothing is
//     read-then-cleared, and a navigation cannot erase one;
//   - after each click the test waits until the page has settled: no request in flight AND the
//     main thread idle (requestIdleCallback, which fires only when no task is queued; two
//     animation frames on WebKit, which lacks it), checked until two rounds in a row agree, so
//     work a click spawned in stages is waited out. A violation event queued before that has
//     been delivered by then.
// Two signals this replaced: `waitForLoadState('networkidle')`, which returns at once on a page
// that was already idle (found by review), and "the control is usable again", which never
// comes for a control that disables itself for good (Squadra's "Fix all", once nothing is left).
test('@crosswidth @webkit-phone @webkit-tablet @gecko every control on the library demos with a policy runs with no violation', async ({ page }) => {
	test.setTimeout(300_000);
	const demos = policyRoutes().filter((r) => /^\/libraries\/[^/]+\/$/.test(r));
	expect(demos.length).toBeGreaterThan(5);

	const seen: { page: string; what: string }[] = [];
	await page.exposeBinding('__reportCsp', (_src, pageUrl: string, what: string) => {
		seen.push({ page: new URL(pageUrl).pathname, what });
	});
	// The console too: Chromium and Gecko refuse some scripts without firing the event (watchViolations).
	page.on('console', (m) => {
		if (CSP_REFUSAL.test(m.text())) seen.push({ page: new URL(page.url()).pathname, what: `console: ${m.text().slice(0, 240)}` });
	});
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (e) => {
			(window as unknown as { __reportCsp: (u: string, w: string) => void }).__reportCsp(
				location.href,
				`${e.effectiveDirective} blocked ${e.blockedURI || 'inline'} ${e.sample ?? ''}`.trim(),
			);
		});
	});
	// A press can start work that outlives the network and the idle main thread: Calco's "Write" packs a zip in
	// chunks, then saves it through a download link. A `goto` made while that save was still coming lost the race on
	// Gecko, "Navigation to /libraries/cartiglio/ is interrupted by another navigation to the same URL" (3 runs in 8 at
	// --workers=8, 2026-12-14): the download link landed mid-navigation. So a page is settled only when no region says it
	// is mid-update (`aria-busy`, which Calco holds from the click until it hands the file to `downloadBlob`), every
	// download link the page clicked has reached Playwright as a download, and a quiet period added no new link. The last
	// part is for iPhone: `downloadBlob` there loads a chunk first, so the link comes after `aria-busy` has cleared.
	let downloadsSeen = 0;
	let downloadsSeenAtLoad = 0; // the in-page count starts again with each document
	page.on('download', () => downloadsSeen++);
	await page.addInitScript(() => {
		const w = window as unknown as { __downloadsStarted: number };
		w.__downloadsStarted = 0;
		document.addEventListener('click', (e) => {
			if ((e.target as Element | null)?.closest?.('a[download]')) w.__downloadsStarted++;
		}, true);
	});
	/** No request in flight and the main thread idle, twice in a row (barriers.ts `pageSettler`). */
	const quiet = pageSettler(page);
	const startedOnPage = () => page.evaluate(() => (window as unknown as { __downloadsStarted: number }).__downloadsStarted);
	const settle = async () => {
		await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 60_000 });
		// Each pass needs a new download link to repeat, so the loop ends.
		for (let started = await startedOnPage(); ; ) {
			await expect.poll(() => downloadsSeen, { message: 'every download the page started reached Playwright' }).toBeGreaterThanOrEqual(downloadsSeenAtLoad + started);
			await quiet();
			const now = await startedOnPage();
			if (now === started) break;
			started = now;
		}
	};

	const pressedOn: Record<string, number> = {};
	for (const route of demos) {
		await page.goto(route, { waitUntil: 'load' });
		downloadsSeenAtLoad = downloadsSeen;
		await settle();
		// One fixed list per page, taken before anything is pressed: re-querying by index while
		// clicks show and hide controls would skip some and press others twice.
		const controls = await page.locator('main button, .wrap button').elementHandles();
		pressedOn[route] = 0;
		for (const control of controls) {
			if (!(await control.isVisible()) || !(await control.isEnabled())) continue;
			if (!(await control.click({ timeout: 2_000 }).then(() => true, () => false))) continue;
			pressedOn[route]++;
			if (new URL(page.url()).pathname !== route) break; // it navigated: the rest of the list is gone
			await settle();
		}
	}
	expect(seen).toEqual([]);
	// Work done, not a vacuous pass: every demo had something pressed.
	for (const route of demos) expect(pressedOn[route], route).toBeGreaterThan(0);
	test.info().annotations.push({ type: 'pressed', description: JSON.stringify(pressedOn) });
});

test('every page that carries the CSP loads with no violation', async ({ page }) => {
	// About 200 pages, each loaded and waited to network quiet, most of them building a preview
	// frame: the default 60 s is a budget for one page's worth of test.
	test.setTimeout(900_000);
	const routes = policyRoutes();
	// csp.mjs gave 199 routes a policy in stage 2 (75 in stage 1); far fewer means the build lost
	// them. csp.mjs's own MIN_POLICY_PAGES floor fails the build first.
	expect(routes.length).toBeGreaterThan(190);
	const violations = await watchViolations(page);
	const settle = pageSettler(page);
	const found: Record<string, string[]> = {};
	for (const route of routes) {
		await page.goto(route, { waitUntil: 'load' });
		await settle();
		const v = await violations();
		if (v.length) found[route] = v;
		violations.clear();
	}
	expect(found).toEqual({});
});

// A PREVIEW UNDER THE POLICY, used and not only loaded (stage 2). Each frame inherits the page's
// policy, so a refused agent shows as a slide that never appears: these cells wait for the thing a
// reader sees, then for no violation in any frame.
test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko a component page’s slide preview renders under the CSP', async ({ page }) => {
	const violations = await watchViolations(page);
	await page.goto('/components/chart/bar/');
	await expect(page.locator(CSP_META)).toHaveCount(1);
	// The fit agent reveals `.lattice` once it has scaled the slide and the faces are in.
	const frame = page.frameLocator('iframe').first();
	await expect(frame.locator('.lattice')).toHaveCSS('visibility', 'visible');
	await expect(frame.locator('.lattice > section').first()).toBeVisible();
	expect(await violations()).toEqual([]);
});

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko the function-plot figure draws in its sandbox under the CSP', async ({ page }) => {
	const violations = await watchViolations(page);
	await page.goto('/plugins/function-plot/');
	await expect(page.locator(CSP_META)).toHaveCount(1);
	// The draw host loads the sandbox shell, which writes the frame's own strict document into itself
	// (lib/packages/sandbox-shell.mjs). The figure draws when the slide is on screen.
	const preview = page.locator('iframe:not([data-lattice-draw-frame])').first();
	await preview.scrollIntoViewIfNeeded();
	const slide = page.frameLocator('iframe:not([data-lattice-draw-frame])').first();
	await expect(slide.locator('svg.function-plot').first()).toBeVisible({ timeout: 30_000 });
	await expect(slide.locator('.functionplot-error')).toHaveCount(0);
	await expect(page.locator('iframe[data-lattice-draw-frame="function-plot"]')).toHaveAttribute('src', /lattice-sandbox\.html$/);
	expect(await violations()).toEqual([]);
});

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko the Playground preview renders under the CSP', async ({ page }) => {
	const violations = await watchViolations(page);
	await page.goto('/playground/');
	await expect(page.locator(CSP_META)).toHaveCount(1);
	const frame = page.frameLocator('iframe[title]').first();
	await expect(frame.locator('.lattice')).toHaveCSS('visibility', 'visible', { timeout: 30_000 });
	await expect(frame.locator('.lattice > section').first()).toBeAttached();
	expect(await violations()).toEqual([]);
});

// That frame is the BAKE (`data-pg-bake`, bake-newcomer-frame.mjs), written at build time. The preview the
// Playground builds for an author's own deck (deck-preview.js buildSrcdoc) first appears in the editing
// view, so check that one too: an inline script patched into the built builder passed the bake-only check
// above in Chromium and Gecko. Its own test and its own first navigation: this was a second `goto` in the
// cell above, made while the bake page's frames were still loading, and WebKit dropped it ("WebKit
// encountered an internal error", 1 in 50 runs on webkit-phone, 2026-11-21; lessons.spec.ts met the same;
// 1,320 runs of the old cell later passed, so that drop is rare, not proven gone).
// The one run that ever lost the agents mark (a1e50c1's message) came right after its preview server was
// stopped: killing the server mid-test gives this test's exact error with `its loads: []`, 3 of 3 runs on
// webkit-phone, desktop and gecko (2026-11-22). Read a failure by its loads: `[]` means the page lost its
// server, while a 404, a failed request or a 200 with no mark is a product fault.
test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko the Playground live preview runs its agents under the CSP', async ({ page }) => {
	const violations = await watchViolations(page);
	// Every load of the agents file, frames included, so a missing mark says whether the file arrived.
	const agentLoads: string[] = [];
	page.on('response', (r) => {
		if (r.url().endsWith('/lattice-frame-agents.js')) agentLoads.push(`${r.status()} ${r.url()}`);
	});
	page.on('requestfailed', (r) => {
		if (r.url().endsWith('/lattice-frame-agents.js')) agentLoads.push(`failed (${r.failure()?.errorText}) ${r.url()}`);
	});
	await page.goto('/playground/?view=edit');
	const liveFrame = page.locator('iframe[title]:not([data-pg-bake])').first();
	const live = page.frameLocator('iframe[title]:not([data-pg-bake])').first();
	// The mark is what proves the agents ran: lattice-frame-agents.js sets it, and so does the inline
	// fallback, which the policy refuses. It holds at every width.
	try {
		await expect(live.locator('html:not([data-pg-bake])[data-latt-agents]')).toHaveCount(1, { timeout: 30_000 });
	} catch (err) {
		throw new Error(`the live frame never ran lattice-frame-agents.js; its loads: ${JSON.stringify(agentLoads)}\n${err}`);
	}
	await expect(live.locator('.lattice > section').first()).toBeAttached();
	// On a phone the edit view gives the editor the whole screen and the preview frame 0 x 0, so the fit
	// agent has nothing to fit into and keeps the slides hidden (measured 2026-11-21 at 390 px in Chromium
	// and WebKit). Every wider project shows the preview beside the editor, so there the frame must have a
	// size and its slides must be visible. Keyed on the width, not on the box, so a regression that
	// collapses the frame on a tablet or desktop fails here instead of skipping the check.
	if ((page.viewportSize()?.width ?? 0) >= 600) {
		await expect
			.poll(async () => {
				const box = await liveFrame.boundingBox();
				return box ? Math.min(box.width, box.height) : 0;
			}, { message: 'the edit view shows its preview beside the editor', timeout: 30_000 })
			.toBeGreaterThan(0);
		await expect(live.locator('.lattice')).toHaveCSS('visibility', 'visible', { timeout: 30_000 });
	}
	expect(await violations()).toEqual([]);
});


// WITH THE SERVICE WORKER IN CONTROL, which is how a visitor meets every page after their first. The
// config blocks service workers, so every cell above ran without one, and that hid a Gecko defect: a
// srcdoc preview inherits the page's policy, and Firefox matched its `'self'` wrongly for anything the
// worker answered, so on the second page a visitor opened it refused the frame's own runtime, agents
// file and theme fonts, and the preview fell back to the default serif (measured 2026-11-19; Chromium
// and WebKit were clean). csp.mjs names the site's own origins beside `'self'`, which Gecko matches.
//
// SO IT HOLDS ONLY ON A BUILD THAT NAMES THE ORIGIN IT IS SERVED FROM. `npm run build` names https://lattice.style alone;
// served from localhost, Gecko under the worker refuses the frame's own lattice-runtime.js, the preview's font gate never
// opens, and this cell used to spend its 30 s poll on that instead of saying it (2 runs in 2 on a full build, none in 12
// on `build:e2e`, 2026-12-14). That is the page as a Gecko visitor would meet it on a mis-named deploy, so it fails, but
// up front and by name: `build:e2e` names `http://localhost:*`, the way a deploy names its own origin.
test.describe('under the service worker', () => {
	test.use({ serviceWorkers: 'allow' });
	test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko the preview pages load with no violation once the service worker controls them', async ({ page }) => {
		const scriptSrc = /script-src ([^;]*)/.exec(fs.readFileSync(path.join(DIST, 'components', 'chart', 'bar', 'index.html'), 'utf8'))?.[1].split(' ') ?? [];
		const served = new URL(BASE_URL);
		expect(
			scriptSrc.filter((o) => o === served.origin || o === `${served.protocol}//${served.hostname}:*`),
			`dist/'s policy names ${scriptSrc.filter((o) => /^https?:/.test(o)).join(' ')}, not ${served.origin}, where it is served: build it with \`npm run build:e2e\``,
		).toHaveLength(1);
		const violations = await watchViolations(page);
		await page.goto('/getting-started/');
		// A page is controlled only from the navigation after the worker activates, so wait for it, then walk.
		await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
		for (const route of ['/components/chart/bar/', '/plugins/function-plot/', '/playground/']) {
			violations.clear();
			await page.goto(route, { waitUntil: 'load' });
			expect(await page.evaluate(() => !!navigator.serviceWorker.controller), `${route} is controlled`).toBe(true);
			await expect(page.locator(CSP_META)).toHaveCount(1);
			const frame = page.frameLocator(route === '/playground/' ? 'iframe[title]' : 'iframe:not([data-lattice-draw-frame])').first();
			await expect(frame.locator('.lattice')).toHaveCSS('visibility', 'visible', { timeout: 30_000 });
			// Wait on the font gate's own signal, not on network idle: the worker keeps the network busy
			// (it revalidates in the background), and `networkidle` timed out under --workers=4. A refused
			// face is reported when it is fetched, which is before the gate settles.
			// A refusal already seen ends the wait too: a refused runtime leaves the gate shut, and the assertion below then
			// names what was refused, at once, instead of a 30 s poll saying only that the gate never opened.
			await expect
				.poll(async () => {
					if ((await violations()).length) return true;
					return Promise.all(page.frames().map((f) => f.evaluate(() => (window as unknown as { __latticeFontsSettled?: boolean }).__latticeFontsSettled === true).catch(() => false))).then((r) => r.some(Boolean));
				}, { message: `${route}: a preview frame's font gate opened, or something was refused`, timeout: 30_000 })
				.toBe(true);
			expect(await violations(), route).toEqual([]);
		}
	});
});
