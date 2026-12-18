import { type Browser, expect, type Page } from '@playwright/test';
import { NOTIFY_ACTION_EVENT } from '../src/lib/notify';
import { RENDER_NOTICES } from './storage-pin';
import { gotoStudio, test } from './studio-fixture';

// A TOAST NEVER COVERS A CONTROL (owner, 2026-12-18: "the toast position should be bottom right like vscode on desktop
// and tablet. on phone/mobile the toast should be bottom center or bottom left. maybe we lift the new slide button
// higher so the toast doesn't cover it"). ui/sonner.tsx (5) places the toaster; studio/toast-lift.ts lifts it over the
// slide strip, every floating New slide door and the keyboard; QuickScroll steps clear of a toast.
//
// Every frame counts, not only the settled one: the toast slides in from below for 400 ms, and a box that crossed a
// control halfway would take a tap aimed at it. So the page samples every box on every animation frame from the raise
// until the toast has been still for 10 frames, and the test reads the whole film.
//
// Failing arms (2026-12-18, desktop project): against main's toaster, 1440 and 820 fail (the slide-in sweeps the New
// slide door for 8 to 10 frames) and 390 fails its place (the toast sat at the top). With the phone toast at the bottom
// but main's NewSlideButton and QuickScroll, the edit-pane door and the quick-scroll stack are both covered.

type Box = { left: number; top: number; right: number; bottom: number };
type Frame = { toasts: Box[]; controls: { name: string; box: Box }[] };

const SIZES = [
	{ name: 'desktop', width: 1440, height: 900, phone: false },
	{ name: 'tablet', width: 820, height: 1180, phone: false },
	{ name: 'phone', width: 390, height: 844, phone: true },
] as const;

async function open(browser: Browser, size: (typeof SIZES)[number]): Promise<Page> {
	const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, storageState: RENDER_NOTICES, hasTouch: size.phone, isMobile: size.phone });
	const page = await ctx.newPage();
	await gotoStudio(page);
	return page;
}

/** Raise an Undo toast (or, with `message` null, raise nothing) and film every box, frame by frame, until the toast has
 *  held still for 10 frames. */
async function film(page: Page, message: string | null): Promise<Frame[]> {
	return page.evaluate(
		({ type, message }) =>
			new Promise<Frame[]>((done, fail) => {
				const frames: Frame[] = [];
				const box = (el: Element): Box | null => {
					const r = el.getBoundingClientRect();
					const s = getComputedStyle(el);
					return r.width && r.height && s.visibility !== 'hidden' && s.display !== 'none' ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
				};
				const controls = () => {
					const out: { name: string; box: Box }[] = [];
					for (const el of document.querySelectorAll('[data-new-slide=fab]')) {
						const b = box(el);
						if (b) out.push({ name: 'New slide', box: b });
					}
					// An open modal's own buttons: Present's bars and dock, a sheet's rows.
					for (const el of document.querySelectorAll('[role="dialog"][aria-modal="true"] button, [data-slot="sheet-content"][data-state="open"] button')) {
						const b = box(el);
						if (b) out.push({ name: `dialog button "${el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 24)}"`, box: b });
					}
					for (const el of document.querySelectorAll('#pg-walk button')) {
						const b = box(el);
						if (b) out.push({ name: `walk bar ${el.textContent?.trim()}`, box: b });
					}
					for (const el of document.querySelectorAll('[data-slot=quick-scroll][data-state=shown]')) {
						const b = box(el);
						if (b) out.push({ name: `quick scroll ${el.getAttribute('data-dir')}`, box: b });
					}
					return out;
				};
				let still = 0;
				let last = '';
				const tick = () => {
					const toasts = [...document.querySelectorAll('[data-sonner-toast]')].map(box).filter((b): b is Box => !!b);
					frames.push({ toasts, controls: controls() });
					const sig = JSON.stringify(toasts);
					still = toasts.length && sig === last ? still + 1 : 0;
					last = sig;
					if (still >= 10) return done(frames);
					if (frames.length > 600) return fail(new Error(`the toast never settled: ${sig}`));
					requestAnimationFrame(tick);
				};
				if (message) window.dispatchEvent(new CustomEvent(type, { cancelable: true, detail: { message, opts: { label: 'Undo', onClick: () => {} } } }));
				requestAnimationFrame(tick);
			}),
		{ type: NOTIFY_ACTION_EVENT, message },
	);
}

const hit = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function expectClear(frames: Frame[], where: string) {
	const crossings = frames.flatMap((f, i) => f.toasts.flatMap((t) => f.controls.filter((c) => hit(t, c.box)).map((c) => `frame ${i}: the toast covers ${c.name}`)));
	expect(crossings, `${where}: no frame has a toast over a control`).toEqual([]);
	expect(frames.at(-1)?.controls.length, `${where}: a control was on screen to cover`).toBeGreaterThan(0);
}

for (const size of SIZES) {
	test(`${size.phone ? '@crosswidth @webkit-phone @gecko ' : '@crosswidth @webkit-tablet @gecko '}${size.name} (${size.width}px): the toast sits ${size.phone ? 'bottom-center' : 'bottom-right'} and never covers the New slide door`, async ({ browser }, testInfo) => {
		const page = await open(browser, size);
		if (size.phone) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
		await expect(page.locator('[data-new-slide=fab]').first()).toBeVisible();
		const frames = await film(page, 'Slide deleted');
		await page.screenshot({ path: testInfo.outputPath(`toast-${size.width}.png`) });
		expectClear(frames, `${size.width}px`);
		// The place: the settled toast's bottom edge in the bottom third, and its center at the right (or, at full width
		// on a phone, the middle).
		const t = frames.at(-1)?.toasts[0] as Box;
		expect(t.bottom, 'at the bottom').toBeGreaterThan(size.height * (2 / 3));
		const mid = (t.left + t.right) / 2;
		if (size.phone) expect(Math.abs(mid - size.width / 2), 'centered').toBeLessThan(2);
		else expect(mid, 'at the right').toBeGreaterThan(size.width / 2);
		await page.context().close();
	});
}

test('@crosswidth @webkit-phone @gecko phone (390px): on the edit pane the toast rises over the floating New slide door', async ({ browser }, testInfo) => {
	const page = await open(browser, SIZES[2]);
	await page.getByRole('button', { name: 'Markdown source' }).first().click();
	await expect(page.locator('[data-new-slide=fab]').first()).toBeVisible();
	const frames = await film(page, 'Slide deleted');
	await page.screenshot({ path: testInfo.outputPath('toast-390-edit.png') });
	expectClear(frames, '390px edit pane');
	await page.context().close();
});

test('@crosswidth @webkit-phone @gecko phone (390px): Compose\'s quick-scroll stack and a toast never cross', async ({ browser }, testInfo) => {
	const page = await open(browser, SIZES[2]);
	await page.getByRole('button', { name: /^Compose/ }).first().click();
	const host = page.locator('.cs-host');
	await expect(host.locator('.ProseMirror')).toBeVisible();
	// A touch-drag as the control hears it (quick-scroll.spec.ts): the reader's touch, then the pane moving.
	await host.evaluate((el) => {
		el.dispatchEvent(new Event('touchstart', { bubbles: true }));
		el.scrollTop = el.scrollHeight / 3;
	});
	await expect(page.locator('[data-slot=quick-scroll][data-dir=bottom]')).toHaveAttribute('data-state', 'shown');
	const frames = await film(page, 'Slide deleted');
	await page.screenshot({ path: testInfo.outputPath('toast-390-quick-scroll.png') });
	expectClear(frames, '390px Compose');
	// The stack hides 1.5 s after the last scroll (IDLE_MS), which can land before the toast has settled; what counts
	// is that the two were on screen together, and the film above found no frame where they crossed.
	expect(frames.some((f) => f.toasts.length > 0 && f.controls.some((c) => c.name.startsWith('quick scroll'))), 'the stack and the toast were up together').toBe(true);
	await page.context().close();
});

// The Playground's toaster rises over its walk bar (WalkBar registers it): on a phone the bar is the bottom of the screen.
for (const size of [SIZES[0], SIZES[2]]) {
	test(`${size.phone ? '@crosswidth @webkit-phone @gecko ' : '@crosswidth @webkit-tablet @gecko '}Playground ${size.width}px: the toast never covers the walk bar`, async ({ browser }, testInfo) => {
		const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, storageState: RENDER_NOTICES, hasTouch: size.phone, isMobile: size.phone });
		const page = await ctx.newPage();
		await page.goto('/playground/', { waitUntil: 'domcontentloaded' });
		await expect(page.locator('#pg-walk button').first()).toBeVisible();
		await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/);
		const frames = await film(page, 'Draft restored');
		await page.screenshot({ path: testInfo.outputPath(`toast-playground-${size.width}.png`) });
		expectClear(frames, `Playground ${size.width}px`);
		await ctx.close();
	});
}

// A phone toast already up when a sheet opens must not drop onto the sheet's rows (the checker's repro, 2026-12-18: the
// Undo toast fell onto Share's "Webpage" row once the sheet hid the strip that lifted it). While a sheet is open, the
// phone's toaster stands at the top. Share fills a phone's screen, so its header's back button is the one control left
// under the toast: no spot is clear, and the top is where main put every phone toast. Its rows, the things a reader
// taps, stay clear.
test('@crosswidth @webkit-phone @gecko phone (390px): a toast up when Share opens moves clear of the sheet', async ({ browser }, testInfo) => {
	const page = await open(browser, SIZES[2]);
	await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await film(page, 'Slide deleted');
	await page.getByRole('button', { name: 'Share', exact: true }).first().click();
	await expect(page.locator('[role="dialog"][aria-modal="true"]').first()).toBeVisible();
	const frames = (await film(page, null)).map((f) => ({ ...f, controls: f.controls.filter((c) => !c.name.includes('Back to')) }));
	await page.screenshot({ path: testInfo.outputPath('toast-390-share.png') });
	expectClear(frames, '390px Share sheet');
	expect(frames.at(-1)?.toasts[0]?.top, 'at the top while the sheet is open').toBeLessThan(844 / 3);
	await page.context().close();
});

// Over Present, the bottom stays clear above the dock (the strip under it still lifts the toaster); the top would cover
// Present's exit and view buttons.
test('@crosswidth @webkit-phone @gecko phone (390px): a toast raised over Present covers none of its controls', async ({ browser }, testInfo) => {
	const page = await open(browser, SIZES[2]);
	await page.locator('button:visible', { hasText: /^Present$/ }).first().click();
	await expect(page.getByRole('dialog', { name: 'Present' })).toBeVisible();
	const frames = await film(page, 'Slide deleted');
	await page.screenshot({ path: testInfo.outputPath('toast-390-present.png') });
	expectClear(frames, '390px Present');
	await page.context().close();
});
