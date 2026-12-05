import { expect, type Page, test } from '@playwright/test';
import { persistedSource } from './studio-fixture';

// A NEW DECK OPENS READY TO TYPE (#3782 A1; the owner's D1 answer "A": empty, a line and four starters,
// caret ready). The home page's main button opens `/studio/?new=1`. Before this, the new deck opened on a
// seeded slide with focus on <body>, so typing did nothing, and a phone landed on its Preview pane. Opened the
// way a visitor opens it: nothing stored but local deck storage, so the Studio boots in Compose as it ships.

const WORDS = 'Revenue grew 22% this year';

async function openNewDeck(page: Page): Promise<void> {
	// Deck text in localStorage, so `persistedSource` can read it (the vault keeps it elsewhere).
	await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
	// No `waitForStudioPaint`: an empty deck has no slide to paint, and a phone shows the edit pane, not the preview.
	// The start grid below is the ready signal.
	await page.goto('/studio/?new=1', { waitUntil: 'domcontentloaded' });
}

async function typesIntoSlideOne(page: Page): Promise<void> {
	await openNewDeck(page);
	// The empty deck's start: one empty line and four starting slides, on screen at every width.
	await expect(page.getByRole('heading', { name: 'Start your deck' })).toBeVisible({ timeout: 45_000 });
	// The caret is already in Compose's empty line: no click before the keystrokes.
	await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#studio-pane-editor .ProseMirror'))).toBe(true);
	await page.keyboard.type(WORDS);
	// The words are slide 1 of the saved deck, and the start grid has given way to it.
	await expect.poll(() => persistedSource(page)).toContain(WORDS);
	await expect(page.getByRole('heading', { name: 'Start your deck' })).toHaveCount(0);
	// The query is spent: a reload does not mint a second deck.
	expect(new URL(page.url()).searchParams.has('new')).toBe(false);
}

for (const [label, width, height] of [
	['desktop', 1440, 900],
	['tablet', 820, 1180],
	['phone', 390, 844],
] as const) {
	// Two titles, one body: the `desktop` project drops any title tagged `@webkit-tablet`, so WebKit gets its own copy
	// and Chromium (with Firefox, via `@gecko`) keeps this one.
	test(`@gecko a new deck from the home page takes typing into slide 1 at ${label} width`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		await typesIntoSlideOne(page);
	});
	test(`@webkit-tablet in WebKit, a new deck takes typing into slide 1 at ${label} width`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		await typesIntoSlideOne(page);
	});
}

test('@webkit-phone a new deck on an iPhone opens Compose with the caret in slide 1', async ({ page }) => {
	await typesIntoSlideOne(page);
});
