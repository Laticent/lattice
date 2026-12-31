// @critical: deck and slide settings
import type { Page } from '@playwright/test';
import { CHROME, currentSlide, expect, gotoStudio, isPhone, livePreview, openDeckSettingsAt, openInspector, openSection, persistedSource, test, waitForStudioPaint } from './studio-fixture';

// The deck settings people change first, each read off the slide itself: color mode, footer, header, page numbers and size.
// They hold after a reload, and Undo takes each one back.

const DECK = '---\npalette: ardesia\ncolor-mode: light\n---\n\n## Where the year went.\n\nThree markets, one plan.\n';

const section = (page: Page) => livePreview(page).locator('section').first();
/** How light the slide's surface is, 0 (black) to 255; NaN, which fails every check, while it has no solid color of its own. */
const lightness = (page: Page) =>
	currentSlide(page).evaluate((root) => {
		const el = root.matches('section') ? root : (root.querySelector('section') ?? root);
		const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
		if (!c) return Number.NaN;
		c.fillStyle = getComputedStyle(el).backgroundColor;
		c.fillRect(0, 0, 1, 1);
		const [r, g, b, alpha] = c.getImageData(0, 0, 1, 1).data;
		return alpha === 255 ? (r + g + b) / 3 : Number.NaN;
	});
/** The slide's shape: 4:3 is 1.33 wide for its height and 16:9 is 1.78, give or take a rounded pixel. */
const shape = (page: Page) => section(page).evaluate((el) => (!el.clientHeight ? 'not drawn' : el.clientWidth / el.clientHeight < 1.5 ? '4:3' : '16:9'));

const openSettings = (page: Page) => (isPhone(page) ? openDeckSettingsAt(page, 390) : openInspector(page));
async function openDeck(page: Page): Promise<void> {
	// Stored before the first load only: this script runs again on the reload, where the deck must be the one the Studio saved.
	await page.addInitScript((deck) => {
		const key = 'feybon-studio-src-welcome';
		if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(deck));
	}, DECK);
	await gotoStudio(page);
	await expect(section(page)).toContainText('Where the year went.');
	await openSettings(page);
}
async function pick(page: Page, control: string, option: RegExp): Promise<void> {
	await page.getByRole('combobox', { name: control }).click();
	await page.getByRole('option', { name: option }).click();
}
async function fill(page: Page, field: 'Header' | 'Footer', text: string): Promise<void> {
	const box = page.getByRole('textbox', { name: field, exact: true });
	await box.fill(text);
	await box.press('Enter');
}

test('@crosswidth @webkit-tablet @gecko dark mode and a footer set in the deck settings show on the slide, and hold after a reload', async ({ page }) => {
	test.setTimeout(120_000); // it paints twice, and the first-paint budget alone is 45 s (studio-fixture.ts)
	await openDeck(page);
	await expect.poll(() => lightness(page)).toBeGreaterThan(180);
	await openSection(page, CHROME.deckTab.look);
	await pick(page, 'Choose deck color mode', /^Dark/);
	await expect.poll(() => lightness(page)).toBeLessThan(80);
	await openSection(page, CHROME.deckTab.chrome);
	await fill(page, 'Footer', 'Board only');
	await expect(section(page).locator('footer')).toHaveText('Board only');
	await expect.poll(() => persistedSource(page)).toMatch(/color-mode: dark[\s\S]*footer: .*Board only/);

	await page.reload();
	await waitForStudioPaint(page);
	await expect(section(page).locator('footer')).toHaveText('Board only');
	await expect.poll(() => lightness(page)).toBeLessThan(80);
	await openSettings(page);
	await openSection(page, CHROME.deckTab.look);
	await expect(page.getByRole('combobox', { name: 'Choose deck color mode' })).toContainText('Dark');
	await openSection(page, CHROME.deckTab.chrome);
	await expect(page.getByRole('textbox', { name: 'Footer', exact: true })).toHaveValue('Board only');
});

test('@crosswidth @webkit-tablet @gecko Undo takes back the header, the page numbers and the size, one at a time', async ({ page }) => {
	await openDeck(page);
	await expect(section(page)).toHaveAttribute('data-feybon-pagination', '1');
	const before = await persistedSource(page);
	await openSection(page, CHROME.deckTab.look);
	await pick(page, 'Choose deck size', /Standard 4 . 3/);
	await expect.poll(() => shape(page)).toBe('4:3');
	await openSection(page, CHROME.deckTab.chrome);
	await page.getByRole('switch', { name: 'Pagination' }).click();
	await expect(section(page)).not.toHaveAttribute('data-feybon-pagination');
	await fill(page, 'Header', 'Acme');
	await expect(section(page).locator('header')).toHaveText('Acme');

	await page.keyboard.press('ControlOrMeta+z');
	await expect(section(page).locator('header')).toHaveCount(0);
	await expect(section(page)).not.toHaveAttribute('data-feybon-pagination');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(section(page)).toHaveAttribute('data-feybon-pagination', '1');
	expect(await shape(page)).toBe('4:3');
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(() => shape(page)).toBe('16:9');
	await expect.poll(() => persistedSource(page)).toBe(before);
});
