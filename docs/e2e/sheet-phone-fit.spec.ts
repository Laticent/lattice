import { expect, type Page, test } from '@playwright/test';

// THE KIT'S TWO PHONE SURFACES WITH A FIELD, placed from what you can see (owner, #4421; the owner's iPhone checks,
// 2026-12-21). /proto/sheet/ mounts a plain bottom DRAWER and a DIALOG, each with one text field and nothing from the
// Studio's panel around it, so the kit's own boxes are what is measured. The owner checks the same page on a real iPhone.
//
// iOS moves the VISIBLE area, not the page: the keyboard and its accessory bar, Safari's toolbar, and a visible area left
// offset after the keyboard closes all leave `window.innerHeight` where it was. The owner's first check failed on exactly
// those, which a keyboard modelled as "innerHeight minus 336" never showed. So each test sets the visual viewport the way
// Safari reports it (`height`, `offsetTop`) and asserts against that visible area:
//   - the DRAWER stands on the visible bottom, full width, whatever covers the rest: on the keyboard while typing, above
//     the toolbar at rest, never past the edge, with room under its last row, and it never changes shape;
//   - the DIALOG is a card centered in the visible area, keyboard up or down, with equal room at both sides.
// A real keyboard cannot be raised here, and neither can the iOS Simulator raise one (engineering/gotchas/
// studio-playground.md). This is WebKit and Chromium with a phone's viewport and touch, NOT an iPhone.

const KEYBOARD = 336;
/** Safari's bottom toolbar over the page, as a visible area this much shorter than the layout viewport. */
const TOOLBAR = 50;
/** The band of page the drawer leaves above itself, the app header's height (ui/sheet.tsx). */
const TOP_BAND = 54;
/** The least room between a box or its field and an edge of the visible area. */
const EDGE = 16;
/** Rounding slack, in CSS pixels. */
const SLACK = 1.5;

type Which = 'sheet' | 'dialog';
const FIELD: Record<Which, string> = { sheet: '[data-proof=field]', dialog: '[data-proof=dialog-field]' };

async function open(page: Page, which: Which, query = '') {
	await page.goto(`/proto/sheet/${query}`);
	const opener = which === 'sheet' ? 'open-sheet' : 'open-dialog';
	// Wait for hydration: the server-rendered button opens nothing until React has taken it over.
	await expect(page.locator(`[data-proof=${opener}][data-ready]`)).toBeVisible();
	await page.locator(`[data-proof=${opener}]`).click();
	await expect(page.locator(`[data-proof=${which}]`)).toBeVisible();
}

/** Set the visible area as Safari reports it, tell its listeners, and wait until the surface's hook has published it. */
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
type Visible = { top: number; bottom: number; width: number };
/** The visible area in layout coordinates, from the same visual viewport the page reads. */
const visible = (page: Page): Promise<Visible> =>
	page.evaluate(() => {
		// Read through `visualViewport` by name: its own offset, not an element's (the offset-geometry gate skips it).
		const top = window.visualViewport?.offsetTop ?? 0;
		return { top, bottom: top + (window.visualViewport?.height ?? window.innerHeight), width: window.innerWidth };
	});

/** Wait until the surface's glide has settled where `ok` says, then return its box. */
async function settled(page: Page, which: Which, ok: (b: Box, v: Visible) => boolean): Promise<Box> {
	const sel = `[data-proof=${which}]`;
	await expect.poll(async () => ok(await box(page, sel), await visible(page)), { timeout: 5000 }).toBe(true);
	return box(page, sel);
}

const onBottom = (b: Box, v: Visible) => Math.abs(b.bottom - v.bottom) <= SLACK;
const fullWidth = (b: Box, v: Visible) => Math.abs(b.left) <= SLACK && Math.abs(b.right - v.width) <= SLACK;
const centered = (b: Box, v: Visible) => Math.abs(b.top - v.top - (v.bottom - b.bottom)) <= SLACK * 2;

test.describe('the kit drawer on a phone @mobile @webkit-phone', () => {
	test('at rest: full width on the visible bottom, a band of the page above it, scrolling past that', async ({ page }) => {
		// No field focused: the drawer otherwise focuses its field as it opens.
		await open(page, 'sheet', '?tall&nofocus');
		await expect(page.locator(FIELD.sheet)).not.toBeFocused();
		const sheet = await settled(page, 'sheet', onBottom);
		const v = await visible(page);
		expect(fullWidth(sheet, v)).toBe(true);
		expect(sheet.top - v.top).toBeGreaterThanOrEqual(TOP_BAND - SLACK);
		expect(await page.locator('[data-proof=sheet]').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
	});

	test('at rest: clears Safari’s toolbar, follows a visible area that moved, and keeps room under its last row', async ({ page }) => {
		await open(page, 'sheet', '?nofocus');
		await setVisible(page, { cut: TOOLBAR });
		await settled(page, 'sheet', onBottom);
		const field = await box(page, FIELD.sheet);
		expect((await visible(page)).bottom - field.bottom).toBeGreaterThanOrEqual(EDGE - SLACK);
		// After the keyboard closes the visible area can stay scrolled down the page for a while: the drawer follows it.
		await setVisible(page, { cut: TOOLBAR + 80, offsetTop: 80 });
		const sheet = await settled(page, 'sheet', onBottom);
		expect(sheet.bottom).toBeLessThanOrEqual((await visible(page)).bottom + SLACK);
	});

	test('while typing: rides the keyboard, full width, with room under the field and no change of shape', async ({ page }) => {
		await open(page, 'sheet');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.sheet).click();
		await expect(page.locator(FIELD.sheet)).toBeFocused();
		const sheet = await settled(page, 'sheet', onBottom);
		const v = await visible(page);
		expect(fullWidth(sheet, v)).toBe(true);
		const field = await box(page, FIELD.sheet);
		// Room between the field (its last row) and the keyboard, and it hugs its content rather than stretching.
		expect(v.bottom - field.bottom).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(sheet.bottom - field.bottom).toBeLessThanOrEqual(EDGE + SLACK);
		expect(sheet.top - v.top).toBeGreaterThanOrEqual(TOP_BAND - SLACK);
	});

	test('when the keyboard closes it slides back down onto the visible bottom, still full width', async ({ page }) => {
		await open(page, 'sheet');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.sheet).click();
		await settled(page, 'sheet', onBottom);
		// The keyboard closes with the field still focused, Safari's toolbar back.
		await setVisible(page, { cut: TOOLBAR });
		let sheet = await settled(page, 'sheet', onBottom);
		expect(fullWidth(sheet, await visible(page))).toBe(true);
		// The field lets go: the same place, the same shape.
		await page.locator(FIELD.sheet).blur();
		sheet = await settled(page, 'sheet', onBottom);
		expect(fullWidth(sheet, await visible(page))).toBe(true);
	});
});

test.describe('the kit dialog on a phone @mobile @webkit-phone', () => {
	test('a card centered in the window, with equal room at both sides', async ({ page }) => {
		await open(page, 'dialog');
		const dialog = await settled(page, 'dialog', centered);
		const v = await visible(page);
		expect(dialog.left).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(Math.abs(dialog.left - (v.width - dialog.right))).toBeLessThanOrEqual(SLACK);
	});

	test('while typing: centered in the space above the keyboard, the field clear of it', async ({ page }) => {
		await open(page, 'dialog');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.dialog).click();
		await expect(page.locator(FIELD.dialog)).toBeFocused();
		const dialog = await settled(page, 'dialog', centered);
		const v = await visible(page);
		expect(dialog.top - v.top).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(v.bottom - dialog.bottom).toBeGreaterThanOrEqual(EDGE - SLACK);
		expect(Math.abs(dialog.left - (v.width - dialog.right))).toBeLessThanOrEqual(SLACK);
		expect(v.bottom - (await box(page, FIELD.dialog)).bottom).toBeGreaterThanOrEqual(EDGE * 2 - SLACK);
	});

	test('when the keyboard closes it glides back to the middle, and follows a visible area that moved', async ({ page }) => {
		await open(page, 'dialog');
		await setVisible(page, { cut: KEYBOARD });
		await page.locator(FIELD.dialog).click();
		await settled(page, 'dialog', centered);
		await setVisible(page, { cut: TOOLBAR });
		await settled(page, 'dialog', centered);
		await setVisible(page, { cut: TOOLBAR + 80, offsetTop: 80 });
		const dialog = await settled(page, 'dialog', centered);
		const v = await visible(page);
		expect(dialog.top).toBeGreaterThanOrEqual(v.top + EDGE - SLACK);
		expect(dialog.bottom).toBeLessThanOrEqual(v.bottom - EDGE + SLACK);
	});
});
