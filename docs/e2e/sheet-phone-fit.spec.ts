import { expect, type Page, test } from '@playwright/test';

// A PLAIN KIT BOTTOM SHEET ON A PHONE: SIZED FOR THE SCREEN, ABOVE THE KEYBOARD, WITH ROOM AT ITS EDGES (owner, #4421).
//
// /proto/sheet/ mounts the kit's SheetContent with one text field as its last row and nothing from the Studio's panel
// around it, so the kit's own box is what is measured (the panel lifts itself, so a Studio field cannot show this).
// The owner checks the same page on a real iPhone, on the PR preview (#4421, claim 13).
// A real keyboard cannot be raised here, and neither can the iOS Simulator raise one (engineering/gotchas/
// studio-playground.md), so the keyboard is a 336px visual-viewport inset, the height round 1's compose field sat behind;
// `useKeyboardInset` reads it as iOS reports it. This is WebKit and Chromium with a phone's viewport and touch, NOT an iPhone.

const KEYBOARD = 336;
/** The band of page the sheet leaves above itself, the app header's height (ui/sheet.tsx, ui/panel.tsx MOBILE_HEIGHT). */
const TOP_BAND = 54;
/** The least room between a row and an edge: the keyboard, or the screen's sides. */
const EDGE = 16;

async function openSheet(page: Page, query = '') {
	await page.goto(`/proto/sheet/${query}`);
	// Wait for hydration: the server-rendered button opens nothing until React has taken it over.
	await expect(page.locator('[data-proof=open-sheet][data-ready]')).toBeVisible();
	await page.getByRole('button', { name: 'Open the sheet' }).click();
	await expect(page.locator('[data-proof=sheet]')).toBeVisible();
}

/** Shrink the visual viewport by the keyboard and tell its listeners, as iOS does when a keyboard comes up. */
async function raiseKeyboard(page: Page) {
	await page.evaluate((kb) => {
		const vv = window.visualViewport;
		if (!vv) throw new Error('no visualViewport');
		const height = window.innerHeight - kb;
		Object.defineProperty(vv, 'height', { configurable: true, get: () => height });
		vv.dispatchEvent(new Event('resize'));
	}, KEYBOARD);
	// The inset is published before the field is tapped, so the lift below answers to focus, not to a race.
	await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--kb').trim())).toBe(`${KEYBOARD}px`);
}

const box = (page: Page, sel: string) =>
	page.locator(sel).evaluate((el) => {
		const r = el.getBoundingClientRect();
		return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height };
	});

test.describe('a plain kit bottom sheet on a phone @mobile @webkit-phone', () => {
	test('spans the width and leaves a band of the page above it', async ({ page }) => {
		// No field focused: the cap that holds when nothing is typed (the sheet otherwise focuses its field on open).
		await openSheet(page, '?tall&nofocus');
		await expect(page.locator('[data-proof=field]')).not.toBeFocused();
		const width = await page.evaluate(() => window.innerWidth);
		const height = await page.evaluate(() => window.innerHeight);
		// The sheet slides up as it opens: measure once it stands on the bottom edge.
		await expect.poll(async () => Math.round((await box(page, '[data-proof=sheet]')).bottom)).toBe(height);
		const sheet = await box(page, '[data-proof=sheet]');
		expect(sheet.left).toBe(0);
		expect(sheet.right).toBe(width);
		// Forty rows are taller than the screen: the sheet stops short of the top and scrolls inside.
		expect(Math.round(sheet.top)).toBeGreaterThanOrEqual(TOP_BAND);
		const scrolls = await page.locator('[data-proof=sheet]').evaluate((el) => el.scrollHeight > el.clientHeight);
		expect(scrolls).toBe(true);
	});

	test('lifts its field above the keyboard, with room under it and at the sides', async ({ page }) => {
		await openSheet(page);
		await raiseKeyboard(page);
		await page.locator('[data-proof=field]').click();
		await expect(page.locator('[data-proof=field]')).toBeFocused();
		const keyboardTop = await page.evaluate((kb) => window.innerHeight - kb, KEYBOARD);
		await expect.poll(async () => Math.round((await box(page, '[data-proof=sheet]')).bottom)).toBe(keyboardTop);
		const sheet = await box(page, '[data-proof=sheet]');
		const field = await box(page, '[data-proof=field]');
		const width = await page.evaluate(() => window.innerWidth);
		// Above the keyboard, with room between the field (the sheet's last row) and the keyboard.
		expect(keyboardTop - field.bottom).toBeGreaterThanOrEqual(EDGE);
		// Inside the visible screen, and off its sides.
		expect(sheet.top).toBeGreaterThanOrEqual(0);
		expect(field.left).toBeGreaterThanOrEqual(EDGE);
		expect(width - field.right).toBeGreaterThanOrEqual(EDGE);
	});

	test('keeps the band above a tall sheet while the keyboard is up', async ({ page }) => {
		await openSheet(page, '?tall');
		await raiseKeyboard(page);
		await page.locator('[data-proof=field]').click();
		await expect(page.locator('[data-proof=field]')).toBeFocused();
		const keyboardTop = await page.evaluate((kb) => window.innerHeight - kb, KEYBOARD);
		await expect.poll(async () => Math.round((await box(page, '[data-proof=sheet]')).bottom)).toBe(keyboardTop);
		const sheet = await box(page, '[data-proof=sheet]');
		const visibleTop = await page.evaluate(() => window.visualViewport?.offsetTop ?? 0);
		// Typing does not fill the screen: the 54px band stays, and the sheet scrolls inside.
		expect(Math.round(sheet.top)).toBeGreaterThanOrEqual(visibleTop + TOP_BAND);
	});
});
