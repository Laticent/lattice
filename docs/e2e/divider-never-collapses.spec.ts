import type { Page } from '@playwright/test';
import { SPLIT_RESIZE_SETTLED } from '../src/components/ui/split-storage';
import { expect, gotoStudio, test } from './studio-fixture';

// A DRAG ON THE EDITOR|PREVIEW DIVIDER ONLY RESIZES (owner, 2026-12-18, event 254d061b: "A: never collapse"). Before, a
// quick drag past a pane's minimum collapsed it to its rail: a flick right left the editor at 1393 of 1440, a flick left
// took it to 0, and in Chromium a slow drag past the clamp jumped 1139→1393 mid-drag. The owner met it as "Compose slides
// all the way to the left or right" (Firefox on Windows). Collapse stays on the pane headers' buttons, ⌘K and Enter on
// the divider; a collapsed pane's rail can still be dragged back open.
//
// THE ORACLE samples both panes' widths on every frame of the drag (engineering/jank.md §What "jank" means here): a pane
// may never be SHOWN below its minimum, not only end above it.

const MIN = 300; // PREVIEW_CHROME.splitEditorMin and splitPreviewMin
const PG_MIN = 300; // PG_SPLIT_MIN.editor and .preview (playground/pg-split.ts)
const HANDLE = '[data-slot="resizable-handle"][aria-label="Resize editor and preview"]';

async function openStudio(page: Page): Promise<void> {
	await gotoStudio(page);
	await expect(page.locator(HANDLE)).toBeVisible();
	await expect(page.locator('[data-pane-role="editor"]')).toBeVisible();
}

function widths(page: Page): Promise<{ editor: number; preview: number }> {
	return page.evaluate(() => {
		const w = (role: string) => Math.round((document.querySelector(`[data-pane-role="${role}"]`) as HTMLElement).getBoundingClientRect().width);
		return { editor: w('editor'), preview: w('preview') };
	});
}

/** Record both panes' widths on every frame until `stopSampling`: rAF, and a ResizeObserver for a frame that resizes. */
function startSampling(page: Page): Promise<void> {
	return page.evaluate(() => {
		const w = window as unknown as { __div?: { editor: number; preview: number }[]; __divStop?: () => void };
		const pane = (role: string) => document.querySelector(`[data-pane-role="${role}"]`) as HTMLElement;
		const read = () => w.__div?.push({ editor: pane('editor').getBoundingClientRect().width, preview: pane('preview').getBoundingClientRect().width });
		w.__div = [];
		read();
		let on = true;
		const ro = new ResizeObserver(read);
		ro.observe(pane('editor'));
		ro.observe(pane('preview'));
		const tick = () => {
			if (!on) return;
			read();
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		w.__divStop = () => {
			on = false;
			ro.disconnect();
		};
	});
}

async function stopSampling(page: Page): Promise<{ editor: number; preview: number }[]> {
	return page.evaluate(async () => {
		const w = window as unknown as { __div?: { editor: number; preview: number }[]; __divStop?: () => void };
		await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
		w.__divStop?.();
		return w.__div ?? [];
	});
}

/** Drag the divider to `x` in `steps` mouse moves, then release (at `releaseAt` when given). */
async function drag(page: Page, x: number, steps: number, via?: number): Promise<void> {
	const box = await page.locator(HANDLE).boundingBox();
	if (!box) throw new Error('the editor|preview divider is not on the page');
	const x0 = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x0, y);
	await page.mouse.down();
	const legs = via === undefined ? [x] : [via, x];
	let from = x0;
	for (const to of legs) {
		for (let i = 1; i <= steps; i++) await page.mouse.move(from + ((to - from) * i) / steps, y);
		from = to;
	}
	await page.mouse.up();
}

function expectNeverCollapsed(samples: { editor: number; preview: number }[], what: string): void {
	expect(samples.length, `${what}: frames were sampled`).toBeGreaterThan(2);
	const editor = Math.round(Math.min(...samples.map((s) => s.editor)));
	const preview = Math.round(Math.min(...samples.map((s) => s.preview)));
	// Both panes in one assertion, so a failure names every pane that went under (the editor's 0 and the preview's 46).
	expect({ editor: editor >= MIN - 1, preview: preview >= MIN - 1 }, `${what}: the narrowest frame showed the editor at ${editor}px and the preview at ${preview}px (minimum ${MIN})`).toEqual({ editor: true, preview: true });
}

async function check(page: Page, what: string, run: () => Promise<void>): Promise<void> {
	await startSampling(page);
	await run();
	expectNeverCollapsed(await stopSampling(page), what);
	await expect(page.getByRole('button', { name: /^(Expand|Show) (editor|preview)/ })).toHaveCount(0);
}

// `desktop` and `gecko` take `@gecko`; `webkit-tablet` and `tablet-touch` take their own tags only.
for (const tag of ['@gecko', '@webkit-tablet']) {
	// `@smoke` on one engine's copy: the owner met this defect, so the per-PR gate runs it (desktop only).
	test(`${tag}${tag === '@gecko' ? ' @smoke' : ''} a quick flick past either minimum only resizes, inside the window and past its edge`, async ({ page, browserName }) => {
		await openStudio(page);
		const vw = page.viewportSize()?.width ?? 1440;
		// Each flick ends with the pane it pushed AT its minimum: the drag moved the divider, and stopped there.
		await check(page, 'flick right', () => drag(page, vw - 68, 2));
		expect((await widths(page)).preview, 'a flick right leaves the preview at its minimum').toBeLessThanOrEqual(MIN + 3);
		await check(page, 'flick left', () => drag(page, 54, 2));
		expect((await widths(page)).editor, 'a flick left leaves the editor at its minimum').toBeLessThanOrEqual(MIN + 3);
		// Past the window's edge, where the library reads the delta as ±100% once the pointer leaves. Only "never
		// collapsed" is asserted here. Not in Firefox: Playwright's Firefox does not deliver a mouse move outside the viewport
		// (the drag ends at its last step inside it), so the case tests nothing there, and the one Firefox process exit this
		// spec met (1 run in about 165, "Exiting due to channel error", not reproduced in 80 more) was in this test, whose only
		// unusual input is that move. A hypothesis, not a confirmed cause: the input path is dropped where it proves nothing.
		if (browserName !== 'firefox') {
			await check(page, 'flick right past the edge', () => drag(page, vw + 40, 2));
			await check(page, 'flick left past the edge', () => drag(page, -40, 2));
		}
	});

	test(`${tag} a slow drag past either minimum stops at it, with no jump`, async ({ page }) => {
		await openStudio(page);
		const vw = page.viewportSize()?.width ?? 1440;
		await check(page, 'slow drag right', () => drag(page, vw - 20, 40));
		expect((await widths(page)).preview, 'the slow drag stopped the preview at its minimum').toBeLessThanOrEqual(MIN + 3);
		await check(page, 'slow drag left', () => drag(page, 20, 40));
		expect((await widths(page)).editor, 'the slow drag stopped the editor at its minimum').toBeLessThanOrEqual(MIN + 3);
	});

	test(`${tag} a drag across the preview frame and back only resizes`, async ({ page }) => {
		await openStudio(page);
		const vw = page.viewportSize()?.width ?? 1440;
		const before = (await widths(page)).editor;
		const home = ((await page.locator(HANDLE).boundingBox())?.x ?? 0) + 0.5;
		await startSampling(page);
		await drag(page, home, 10, vw - 30);
		const across = await stopSampling(page);
		expectNeverCollapsed(across, 'across the preview and back');
		expect(Math.max(...across.map((x) => x.editor)), 'the drag crossed the preview').toBeGreaterThan(before + 100);
		const after = (await widths(page)).editor;
		expect(Math.abs(after - before), 'the drag back ends where it began').toBeLessThanOrEqual(4);
	});

	test(`${tag} after a drag, the collapse button and Enter on the divider still collapse the editor`, async ({ page }) => {
		// A drag can no longer collapse a pane, so collapse is a grant (ui/use-resizable-split.ts): the header button asks
		// through collapse(), and Enter on the divider through a window-capture keydown that runs before the library's own
		// Enter reads \`collapsible\`. Each must still collapse the editor after a drag left it non-collapsible.
		await openStudio(page);
		const vw = page.viewportSize()?.width ?? 1440;
		await drag(page, vw / 2, 4);
		await page.getByRole('button', { name: 'Collapse editor', exact: true }).first().click();
		await expect(page.getByRole('button', { name: 'Expand editor' }), 'the button collapses the editor').toBeVisible();
		await page.getByRole('button', { name: 'Expand editor' }).click();
		await expect(page.getByRole('button', { name: 'Expand editor' })).toHaveCount(0);
		await drag(page, vw / 2 - 40, 4);
		await page.locator(HANDLE).focus();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('button', { name: 'Expand editor' }), 'Enter on the divider collapses the editor').toBeVisible();
	});

	test(`${tag} a collapsed pane's rail still drags back open, and the drag stops at the other pane's minimum`, async ({ page }) => {
		await openStudio(page);
		await page.getByRole('button', { name: 'Collapse editor', exact: true }).first().click();
		await expect(page.getByRole('button', { name: 'Expand editor' })).toBeVisible();
		const vw = page.viewportSize()?.width ?? 1440;
		await startSampling(page);
		await drag(page, vw - 20, 30);
		const samples = await stopSampling(page);
		// The drag opened the editor (a restore path the spec keeps) and the editor FOLLOWED the pointer to the far side, not
		// stopping at its minimum where it opened (the checker on 9487d73: it froze at 300), and never pushed the preview
		// under its minimum.
		const { editor, preview } = await widths(page);
		expect(editor, `the rail drag stopped following the pointer at ${editor}px`).toBeGreaterThan(MIN + 150);
		expect(preview, 'the drag ends with the preview at its minimum').toBeLessThanOrEqual(MIN + 3);
		expect(Math.min(...samples.map((x) => x.preview)), 'the preview never went under its minimum').toBeGreaterThanOrEqual(MIN - 1);
		await expect(page.getByRole('button', { name: 'Expand editor' })).toHaveCount(0);
	});
}

// A NARROWER WINDOW only clamps too. The Devices Desk, real Windows Firefox: with the editor at its minimum, a window
// 1424 → 804 shrank it 300 → 169 → 0 and it collapsed, and stayed collapsed back at 1424. The library resizes the panes
// in percentages and collapsed a collapsible pane that fell half way to its rail; a pane now collapses only when asked.
for (const tag of ['@gecko', '@webkit-tablet']) {
	test(`${tag} a narrower window never collapses a pane at its minimum, and the wider one gets it back`, async ({ page }) => {
		// The split re-applies the person's saved layout once a resize settles, and says so with SPLIT_RESIZE_SETTLED.
		await page.addInitScript((name) => {
			const w = window as unknown as { __splitSettled: number };
			w.__splitSettled = 0;
			window.addEventListener(name, () => {
				w.__splitSettled++;
			});
		}, SPLIT_RESIZE_SETTLED);
		const settled = () => page.evaluate(() => (window as unknown as { __splitSettled?: number }).__splitSettled ?? 0);
		await page.setViewportSize({ width: 1440, height: 900 });
		await openStudio(page);
		await drag(page, 20, 4);
		const prior = await widths(page);
		expect(prior.editor, 'the editor starts at its minimum').toBeLessThanOrEqual(MIN + 3);
		for (const width of [820, 1440]) {
			const count = await settled();
			await startSampling(page);
			await page.setViewportSize({ width, height: 900 });
			await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
			await expect.poll(settled, { message: `the split settled after the resize to ${width}px` }).toBeGreaterThan(count);
			// The panes settle a frame after the window does.
			await expect.poll(async () => (await widths(page)).editor, { message: `the editor settles at its minimum at ${width}px` }).toBeGreaterThanOrEqual(MIN - 1);
			const frames = await stopSampling(page);
			// No frame shows a collapsed pane. NOT "never under the minimum": for one frame after the window changes, the
			// panes keep their old percentages until the library lays them out again (177px at 820, on main too); that
			// frame is followups.d/4308-p1-window-resize-paints-under-minimum.md.
			const rail = 46;
			const editor = Math.round(Math.min(...frames.map((f) => f.editor)));
			const preview = Math.round(Math.min(...frames.map((f) => f.preview)));
			expect({ editor: editor > rail * 2, preview: preview > rail * 2 }, `window to ${width}px: a frame showed the editor at ${editor}px and the preview at ${preview}px, a collapsed pane`).toEqual({ editor: true, preview: true });
			await expect(page.getByRole('button', { name: /^Expand (editor|preview)/ })).toHaveCount(0);
		}
		// Back at the first width, the split is the one the person left: the editor at its minimum, the preview the rest.
		const back = await widths(page);
		expect(Math.abs(back.editor - prior.editor), `the editor came back at ${back.editor}px, not ${prior.editor}px`).toBeLessThanOrEqual(2);
		expect(Math.abs(back.preview - prior.preview), `the preview came back at ${back.preview}px, not ${prior.preview}px`).toBeLessThanOrEqual(2);
	});
}

// THE PLAYGROUND shares the hook (ui/use-resizable-split.ts), so its split only resizes on a drag too.
for (const tag of ['@gecko', '@webkit-tablet']) {
	test(`${tag} the Playground's divider only resizes on a quick flick`, async ({ page }) => {
		await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
		const handle = page.locator('#pg-split [data-slot="resizable-handle"]').first();
		await expect(handle).toBeVisible();
		const pane = (side: 'editor' | 'preview') => page.locator(`#pg-split .pg-pane.${side}`).first();
		const vw = page.viewportSize()?.width ?? 1440;
		for (const x of [vw - 20, 20]) {
			const box = await handle.boundingBox();
			if (!box) throw new Error('no Playground divider');
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
			await page.mouse.down();
			await page.mouse.move((box.x + x) / 2, box.y + box.height / 2);
			await page.mouse.move(x, box.y + box.height / 2);
			await page.mouse.up();
			for (const side of ['editor', 'preview'] as const) {
				await expect.poll(async () => Math.round((await pane(side).boundingBox())?.width ?? 0), { message: `the Playground ${side} after a flick to ${x}` }).toBeGreaterThanOrEqual(PG_MIN - 1);
			}
		}
		await expect(page.getByRole('button', { name: /^Expand (editor|preview)/ })).toHaveCount(0);
	});
}

// A TOUCH drag (Chromium's touch emulation: `tablet-touch` at 820x1180 and `desktop-touch`). Playwright has no touch-move
// API, so the drag goes through the DevTools protocol's touch events, which the page sees as pointer events.
test('@parity a quick touch flick past either minimum only resizes', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'touch events through the DevTools protocol are Chromium only');
	await openStudio(page);
	test.skip(!(await page.locator(HANDLE).isVisible()), 'a phone has no divider');
	const cdp = await page.context().newCDPSession(page);
	const flick = async (x: number) => {
		const box = await page.locator(HANDLE).boundingBox();
		if (!box) throw new Error('no divider');
		const x0 = box.x + box.width / 2;
		const y = box.y + box.height / 2;
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (x0 + x) / 2, y }] });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	};
	const vw = page.viewportSize()?.width ?? 820;
	await check(page, 'touch flick right', () => flick(vw - 8));
	await check(page, 'touch flick left', () => flick(8));
	// The drag really moved the divider: a flick that did nothing would pass the checks above.
	const { editor, preview } = await widths(page);
	expect(Math.min(editor, preview), 'the last flick left the editor at its minimum').toBeLessThanOrEqual(MIN + 2);
});

// A TOUCH DRAG THAT IS CANCELLED after opening a rail (the browser takes the gesture: pointercancel). The library does not
// listen for pointercancel and keeps its drag "active", so a pane that opened under it stayed collapsible, and the next
// touch flick collapsed it (the checker on 874b17e: {editor 46, preview 1341}). The opened pane must stop being
// collapsible however the drag ends.
test('@parity a touch rail drag that is cancelled leaves the pane non-collapsible for the next flick', async ({ page, browserName }) => {
	test.skip(browserName !== 'chromium', 'touch events through the DevTools protocol are Chromium only');
	await openStudio(page);
	test.skip(!(await page.locator(HANDLE).isVisible()), 'a phone has no divider');
	await page.getByRole('button', { name: 'Collapse editor', exact: true }).first().click();
	await expect(page.getByRole('button', { name: 'Expand editor' })).toBeVisible();
	const cdp = await page.context().newCDPSession(page);
	const at = async () => {
		const box = await page.locator(HANDLE).boundingBox();
		if (!box) throw new Error('no divider');
		return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	};
	// Open the rail by touch, then cancel the gesture instead of lifting the finger.
	const a = await at();
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + 200, y: a.y }] });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + 450, y: a.y }] });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
	await expect(page.getByRole('button', { name: 'Expand editor' }), 'the cancelled drag opened the editor').toHaveCount(0);
	// The next touch flick only resizes.
	const vw = page.viewportSize()?.width ?? 1440;
	await check(page, 'touch flick after a cancelled rail drag', async () => {
		const b = await at();
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x, y: b.y }] });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (b.x + 8) / 2, y: b.y }] });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 8, y: b.y }] });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	});
	expect((await widths(page)).editor, `the flick moved the divider (viewport ${vw})`).toBeLessThanOrEqual(MIN + 3);
});

