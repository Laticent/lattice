import { expect, type Page, test } from '@playwright/test';

// A PLAIN KIT BOTTOM SHEET ON A PHONE, placed from what you can see (owner, #4421; the owner's iPhone check, 2026-12-21).
//
// /proto/sheet/ mounts the kit's SheetContent with one text field as its last row and nothing from the Studio's panel
// around it, so the kit's own box is what is measured. The owner checks the same page on a real iPhone (claim 13).
//
// iOS moves the VISIBLE area, not the page: the keyboard and its accessory bar, Safari's toolbar, and a visible area
// left offset after the keyboard closes all leave `window.innerHeight` where it was. The owner's first check failed on
// exactly those, which a keyboard modelled as "innerHeight minus 336" never showed. So each test here sets the visual
// viewport the way Safari reports it (`height`, `offsetTop`), and asserts the sheet's place against that visible area:
//   1. at rest it spans the width and stands on the visible bottom, a band of the page above it;
//   2. it never runs past the visible bottom: not under a toolbar, not after the visible area moved;
//   3. while a field has focus it is a card CENTERED in the visible area, with equal room at both sides;
//   4. when the keyboard closes it re-centers, and when the field loses focus it settles back on the visible bottom.
// A real keyboard cannot be raised here, and neither can the iOS Simulator raise one (engineering/gotchas/
// studio-playground.md). This is WebKit and Chromium with a phone's viewport and touch, NOT an iPhone.

const KEYBOARD = 336;
/** Safari's bottom toolbar over the page, as a visible area this much shorter than the layout viewport. */
const TOOLBAR = 50;
/** The band of page the resting sheet leaves above itself, the app header's height (ui/sheet.tsx). */
const TOP_BAND = 54;
/** The least room between the floating card and any edge of the visible area. */
const EDGE = 16;
/** Rounding slack, in CSS pixels. */
const SLACK = 1.5;

async function openSheet(page: Page, query = '') {
	await page.goto(`/proto/sheet/${query}`);
	// Wait for hydration: the server-rendered button opens nothing until React has taken it over.
	await expect(page.locator('[data-proof=open-sheet][data-ready]')).toBeVisible();
	await page.getByRole('button', { name: 'Open the sheet' }).click();
	await expect(page.locator('[data-proof=sheet]')).toBeVisible();
}

/** Set the visible area as Safari reports it, tell its listeners, and wait until the sheet's hook has published it. */
async function setVisible(page: Page, { cut = 0, offsetTop = 0 }: { cut?: number; offsetTop?: number }) {
	const height = await page.evaluate(
		({ cut, offsetTop }) => {
			const vv = window.visualViewport;
			if (!vv) throw new Error('no visualViewport');
			const h = window.innerHeight - cut;
			Object.defineProperty(vv, 'height', { configurable: true, get: () => h });
			Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => offsetTop });
			vv.dispatchEvent(new Event('resize'));
			vv.dispatchEvent(new Event('scroll'));
			return h;
		},
		{ cut, offsetTop },
	);
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--vvh').trim())).toBe(`${height}px`);
}

type Box = { top: number; bottom: number; left: number; right: number };
const box = (page: Page, sel: string): Promise<Box> =>
	page.locator(sel).evaluate((el) => {
		const r = el.getBoundingClientRect();
		return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
	});
/** The visible area in layout coordinates, from the same visual viewport the page reads. */
const visible = (page: Page) =>
	page.evaluate(() => {
		// Read through `visualViewport` by name: its own offset, not an element's (the offset-geometry gate skips it).
		const top = window.visualViewport?.offsetTop ?? 0;
		return { top, bottom: top + (window.visualViewport?.height ?? window.innerHeight), width: window.innerWidth };
	});

/** Wait until the sheet's glide has settled where `ok` says, then return its box. */
async function settled(page: Page, ok: (b: Box, v: Awaited<ReturnType<typeof visible>>) => boolean): Promise<Box> {
	await expect.poll(async () => ok(await box(page, '[data-proof=sheet]'), await visible(page)), { timeout: 5000 }).toBe(true);
	return box(page, '[data-proof=sheet]');
}

const onBottom = (b: Box, v: { bottom: number }) => Math.abs(b.bottom - v.bottom) <= SLACK;
const centered = (b: Box, v: { top: number; bottom: number }) => Math.abs(b.top - v.top - (v.bottom - b.bottom)) <= SLACK * 2;

test.describe('a plain kit bottom sheet on a phone @mobile @webkit-phone', () => {
	test('at rest: spans the width, stands on the visible bottom, and leaves a band of the page above it', async ({ page }) => {
		// No field focused: the sheet otherwise focuses its field as it opens.
		await openSheet(page, '?tall&nofocus');
		await expect(page.locator('[data-proof=field]')).not.toBeFocused();
		const sheet = await settled(page, onBottom);
		const v = await visible(page);
		expect(sheet.left).toBe(0);
		expect(sheet.right).toBe(v.width);
		// Forty rows are taller than the screen: the sheet stops short of the top and scrolls inside.
		expect(sheet.top - v.top).toBeGreaterThanOrEqual(TOP_BAND - SLACK);
		expect(await page.locator('[data-proof=sheet]').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
	});

	test('at rest: its last row keeps room above the bottom edge', async ({ page }) => {
		await openSheet(page, '?nofocus');
		await setVisible(page, { cut: TOOLBAR });
		await settled(page, onBottom);
		const field = await box(page, '[data-proof=field]');
		expect((await visible(page)).bottom - field.bottom).toBeGreaterThanOrEqual(EDGE - SLACK);
	});

	test('at rest: never runs under Safari’s toolbar or past a visible area that moved', async ({ page }) => {
		await openSheet(page, '?tall&nofocus');
		// Safari's bottom toolbar covers the page's bottom: the sheet stands on top of it.
		await setVisible(page, { cut: TOOLBAR });
		let sheet = await settled(page, onBottom);
		expect(sheet.top - (await visible(page)).top).toBeGreaterThanOrEqual(TOP_BAND - SLACK);
		// After the keyboard closes the visible area can stay scrolled down the page for a while: the sheet follows it.
		await setVisible(page, { cut: TOOLBAR + 80, offsetTop: 80 });
		sheet = await settled(page, onBottom);
		expect(sheet.bottom).toBeLessThanOrEqual((await visible(page)).bottom + SLACK);
	});

	test('while typing: a card centered above the keyboard, with equal room at both sides', async ({ page }) => {
		await openSheet(page);
		await setVisible(page, { cut: KEYBOARD });
		await page.locator('[data-proof=field]').click();
		await expect(page.locator('[data-proof=field]')).toBeFocused();
		const sheet = await settled(page, centered);
		const v = await visible(page);
		// Centered between the top of what is visible and the keyboard, never touching either.
		expect(sheet.top - v.top).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(v.bottom - sheet.bottom).toBeGreaterThanOrEqual(EDGE - SLACK);
		// Room at both sides, and the same on each.
		expect(sheet.left).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(Math.abs(sheet.left - (v.width - sheet.right))).toBeLessThanOrEqual(SLACK);
		// The card hugs its content (16px under the field, its last row), not stretched to fill the visible area, and the
		// field sits clear of the keyboard.
		const field = await box(page, '[data-proof=field]');
		expect(sheet.bottom - field.bottom).toBeLessThanOrEqual(EDGE + 2 + SLACK);
		expect(v.bottom - field.bottom).toBeGreaterThanOrEqual(EDGE * 2 - SLACK);
	});

	test('while typing a tall sheet: the card fits the visible area and scrolls inside', async ({ page }) => {
		await openSheet(page, '?tall');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator('[data-proof=field]').click();
		await expect(page.locator('[data-proof=field]')).toBeFocused();
		const sheet = await settled(page, centered);
		const v = await visible(page);
		expect(sheet.top - v.top).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(v.bottom - sheet.bottom).toBeGreaterThanOrEqual(EDGE - SLACK);
	});

	test('when the keyboard closes it re-centers, and when the field lets go it settles on the visible bottom', async ({ page }) => {
		await openSheet(page);
		await setVisible(page, { cut: KEYBOARD });
		await page.locator('[data-proof=field]').click();
		await settled(page, centered);
		// The keyboard closes with the field still focused, Safari's toolbar back: centered in what is visible now.
		await setVisible(page, { cut: TOOLBAR });
		let sheet = await settled(page, centered);
		expect(sheet.bottom).toBeLessThanOrEqual((await visible(page)).bottom - EDGE + SLACK);
		expect(sheet.bottom - (await box(page, '[data-proof=field]')).bottom).toBeLessThanOrEqual(EDGE + 2 + SLACK);
		// The field lets go: back to resting on the visible bottom, not past it.
		await page.locator('[data-proof=field]').blur();
		sheet = await settled(page, onBottom);
		expect(sheet.left).toBe(0);
	});
});
