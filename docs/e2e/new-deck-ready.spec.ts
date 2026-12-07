import { expect, type Page, test } from '@playwright/test';
import { DECKS } from '../src/components/studio/decks';
import { gotoStudio, persistedSource, typeDeck } from './studio-fixture';

// A NEW DECK OPENS READY TO TYPE (#3782 A1; the owner's D1 answer "A": empty, a line and four starters,
// caret ready). The home page's main button opens `/studio/?new=1`. Before this, the new deck opened on a
// seeded slide with focus on <body>, so typing did nothing, and a phone landed on its Preview pane. Opened the
// way a returning visitor opens it: local deck storage and a last-viewed deck, so the Studio boots in Compose as
// it ships. A FIRST visit opens the Welcome deck instead (the owner, 2026-12-07: "welcome first"; test at the end).

const WORDS = 'Revenue grew 22% this year';

async function openNewDeck(page: Page): Promise<void> {
	// Deck text in localStorage, so `persistedSource` can read it (the vault keeps it elsewhere).
	await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
	// A RETURNING visitor: the Studio has shown this browser a deck before. A first visit stays on the Welcome deck
	// (the first-visit test below). Seeded once, not on every navigation, so a reload keeps the pointer the app wrote.
	await page.addInitScript(() => {
		if (sessionStorage.getItem('seeded-returning')) return;
		sessionStorage.setItem('seeded-returning', '1');
		localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: 'welcome', slideIndex: 0 }));
	});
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

// A NEW DECK IS WHERE A RELOAD LANDS, EMPTY OR NOT (followups 3853-p2). The reload pointer (`lattice-studio-active`) was
// saved only once a slide had focus, and an empty deck has none, so a reload before the first keystroke took the
// person back to the deck they had left and the new deck sat empty in the list.
async function reloadsOntoTheNewDeck(page: Page): Promise<void> {
	await openNewDeck(page);
	const start = page.getByRole('heading', { name: 'Start your deck' });
	await expect(start).toBeVisible({ timeout: 45_000 });
	// The pointer names the new deck before the reload: wait on that write, not on a clock.
	const newId = await page.evaluate(() => {
		// The one deck the person made: every shipped deck is `builtin` (studio-store.ts IndexEntry).
		const index = JSON.parse(localStorage.getItem('lattice-studio-deck-index') || '[]') as { id: string; builtin?: boolean }[];
		const made = index.filter((d) => !d.builtin);
		return made.length === 1 ? made[0].id : '';
	});
	expect(newId).not.toBe('');
	await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-active') || '{}').deckId)).toBe(newId);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await expect(start).toBeVisible({ timeout: 45_000 });
	await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#studio-pane-editor .ProseMirror'))).toBe(true);
}

test('@gecko a reload before the first keystroke reopens the new empty deck', async ({ page }) => {
	await reloadsOntoTheNewDeck(page);
});
test('@webkit-phone on an iPhone, a reload before the first keystroke reopens the new empty deck', async ({ page }) => {
	await reloadsOntoTheNewDeck(page);
});

// The other arm: the empty-deck save must not reopen the window the focus guard closes. A deck with slides still
// boots on the slide the person left, not on slide 1.
test('@gecko a reload on a deck with slides still boots on the slide you left', async ({ page }) => {
	await gotoStudio(page);
	await page.locator('[data-strip]').filter({ visible: true }).getByRole('button', { name: /^Slide 3 — / }).click();
	await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-active') || '{}').slideIndex)).toBe(2);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await expect(page.locator('[data-strip]').filter({ visible: true }).getByRole('button', { name: /^Slide 3 — / })).toHaveAttribute('aria-current', 'true', { timeout: 45_000 });
});

// A deck of the person's own lives in the storage vault and loads its text after the first render. It must still boot
// on the slide they left, with no caret placed as if it were empty (the checker on #3865: `deckLoaded` can turn true a
// render before the deck's text reaches the shell).
for (const tag of ['@gecko', '@webkit-phone']) {
	test(`${tag} a vault deck with slides reloads onto the slide you left, not as an empty deck`, async ({ page }) => {
		await page.addInitScript(() => {
			if (localStorage.getItem('lattice-deck-storage') === 'local' || localStorage.getItem('lattice-deck-storage') === null) localStorage.setItem('lattice-deck-storage', 'vault');
		});
		await gotoStudio(page);
		await typeDeck(page, ['# One', '', 'First.', '', '---', '', '# Two', '', 'Second.', '', '---', '', '# Three', '', 'Third.', ''].join('\n'));
		const pill3 = page.locator('[data-strip]').filter({ visible: true }).getByRole('button', { name: /^Slide 3 — / });
		await pill3.click();
		await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-active') || '{}').slideIndex)).toBe(2);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await expect(pill3).toHaveAttribute('aria-current', 'true', { timeout: 45_000 });
		expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-active') || '{}').slideIndex)).toBe(2);
		await expect(page.getByRole('heading', { name: 'Start your deck' })).toHaveCount(0);
	});
}

// A FIRST VISIT FROM THE HOME PAGE MEETS THE WELCOME DECK (the owner, 2026-12-07: "welcome first"). Nothing stored, the
// way a newcomer arrives from "Start a deck, free": `?new=1` is spent without minting a deck, and the Welcome deck
// stays. It used to draw the Welcome deck for about a second, then swap to a blank "Untitled deck" with a toast, so
// the watcher below fails on that flash as well as on the end state.
for (const tag of ['@gecko', '@webkit-phone'] as const) {
	test(`${tag} a first visit with ?new=1 stays on the Welcome deck and mints no deck`, async ({ page }) => {
		await page.addInitScript(() => {
			localStorage.setItem('lattice-deck-storage', 'local');
			// Record the moment a "New deck created" toast ever appears, so a swap that comes and goes still fails.
			const seen = () => {
				if (document.body?.innerText.includes('New deck created')) (window as unknown as { __minted?: boolean }).__minted = true;
			};
			new MutationObserver(seen).observe(document, { childList: true, subtree: true, characterData: true });
		});
		await page.goto('/studio/?new=1', { waitUntil: 'domcontentloaded' });
		const welcome = DECKS[0].title;
		await expect(page.locator('[data-demo="deck-switcher"]').first()).toContainText(welcome.slice(0, 8), { timeout: 45_000 });
		// The app has booted and saved where the visitor is: the Welcome deck.
		await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-active') || '{}').deckId), { timeout: 45_000 }).toBe('welcome');
		expect(new URL(page.url()).searchParams.has('new')).toBe(false);
		const made = await page.evaluate(() => (JSON.parse(localStorage.getItem('lattice-studio-deck-index') || '[]') as { builtin?: boolean }[]).filter((d) => !d.builtin).length);
		expect(made, 'a first visit must not mint a deck').toBe(0);
		await expect(page.getByRole('heading', { name: 'Start your deck' })).toHaveCount(0);
		expect(await page.evaluate(() => !!(window as unknown as { __minted?: boolean }).__minted), 'no "New deck created" toast, not even for a moment').toBe(false);
	});
}
