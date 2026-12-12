import { expect, type Locator, type Page, test } from '@playwright/test';
import { gotoStudio, railButtons, typeDeck } from './studio-fixture';

/**
 * A mouse wheel over a horizontal-only strip scrolls it sideways (docs/src/lib/wheel-sideways.ts): the Studio's
 * slide pills and the horizontal slide map. The owner reported both as no longer scrolling with the mouse
 * (2026-11-21); in every engine a vertical wheel ignores a horizontal-only scroller, so the strip answers it.
 * The wheel lands mid-strip, nowhere near the scrollbar, so it never relies on Windows' wheel-over-the-bar.
 */

// Classic scrollbars ON (headless Chromium hides them): the layout real Windows users get, and the one where a
// bar takes space. File-wide, as map-classic-scrollbars.spec.ts does.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

async function wheelMidStrip(page: Page, strip: Locator) {
	await expect.poll(() => strip.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(20);
	const before = await strip.evaluate((el) => el.scrollLeft);
	const box = await strip.boundingBox();
	if (!box) throw new Error('strip has no box');
	await page.mouse.move(box.x + box.width / 2, box.y + Math.min(8, box.height / 2));
	await page.mouse.wheel(0, 240);
	await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);
}

// The test's own deck, long enough that both strips overflow at every width a project runs. Never the Welcome
// deck: a strip that scrolls only while a sample deck is long enough fails when the sample is rewritten (#3893 cut it
// from 7 slides to 6, and the pills stopped overflowing at 1440 px).
const SLIDES = 40;
const DECK = Array.from({ length: SLIDES }, (_, i) => `# Slide ${i + 1}\n\nBody ${i + 1}.`).join('\n\n---\n\n');

async function openStudio(page: Page) {
	await gotoStudio(page);
	await typeDeck(page, DECK);
	await expect(railButtons(page)).toHaveCount(SLIDES);
	// Typing leaves the caret on the last slide, and both strips center the current slide, so they open scrolled to
	// their right end, where a wheel down has nowhere to go. Start from the first slide, with room to scroll right.
	await railButtons(page).first().click();
	await expect(page.getByText(`Slide 1 / ${SLIDES}`, { exact: true })).toBeVisible();
}

test('@gecko Studio: a mouse wheel over the slide pills scrolls them sideways', async ({ page }) => {
	await openStudio(page);
	await wheelMidStrip(page, page.locator('nav[data-strip="pills"]'));
});

test('@gecko Studio: a mouse wheel over the horizontal slide map scrolls it sideways', async ({ page }) => {
	await openStudio(page);
	await page.getByRole('button', { name: 'Slide map' }).first().click();
	const scroller = page.locator('.overflow-x-scroll').filter({ has: page.locator('button') }).first();
	await wheelMidStrip(page, scroller);
});

test('@gecko Studio: the slide map shows no scrollbar, even with classic scrollbars', async ({ page }) => {
	await openStudio(page);
	await page.getByRole('button', { name: 'Slide map' }).first().click();
	const scroller = page.locator('[data-map-rail] [data-scrollbar="none"]').first();
	await expect(scroller).toBeVisible();
	// The owner's call (2026-11-21): no bar at all, rather than an empty reserved strip when nothing scrolls.
	expect(await scroller.evaluate((el) => (el as HTMLElement).offsetHeight - el.clientHeight)).toBe(0);
});
