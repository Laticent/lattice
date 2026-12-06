import { expect, type Page, test } from '@playwright/test';
import { deckSwitcher, gotoStudio, persistedSource, typeDeck } from './studio-fixture';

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

// NEW DECK RAISES A PHONE'S KEYBOARD WITH NO SECOND TAP (#3833; the owner on a real iPhone, issue #3879: "keyboard
// shouldn't need a tap"). iOS raises the keyboard only for a focus made inside the tap itself, and Compose's empty line
// takes the caret a few renders later. So by the end of the New deck tap's own click, a text field must already have
// the focus (keyboard-hold.ts), and it must hand the focus on to Compose's line, leaving no stand-in behind. Before,
// the focus sat on the menu at the end of the tap, and the line took it later, which on an iPhone drew a caret and no
// keyboard. Playwright's WebKit has no on-screen keyboard, so this holds the condition iOS keys on; the keyboard
// itself is checked on a real iPhone.
test('@webkit-phone New deck on a phone gives a text field the focus inside the tap, then Compose takes it', async ({ page }) => {
	// As a visitor opens the Studio: Compose, the shipped mode (the fixture's `gotoStudio` stores Source).
	await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await expect(deckSwitcher(page)).toBeVisible({ timeout: 45_000 });
	await page.evaluate(() => {
		const w = window as unknown as { __tapFocus?: string };
		// Bubbling, on window: it runs after the menu item's own click handler, still inside the tap.
		window.addEventListener('click', (e) => {
			if (!(e.target as Element | null)?.closest?.('[role="menuitem"]')?.textContent?.includes('New deck')) return;
			const a = document.activeElement as HTMLElement | null;
			w.__tapFocus = a && (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'INPUT') ? 'text field' : `${a?.tagName ?? 'none'} ${a?.getAttribute('role') ?? ''}`.trim();
		});
	});
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	expect(await page.evaluate(() => (window as unknown as { __tapFocus?: string }).__tapFocus), 'the focus at the end of the New deck tap').toBe('text field');
	await expect(page.getByRole('heading', { name: 'Start your deck' })).toBeVisible({ timeout: 45_000 });
	await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#studio-pane-editor .ProseMirror'))).toBe(true);
	await expect(page.locator('[data-keyboard-hold]')).toHaveCount(0);
	await page.keyboard.type(WORDS);
	await expect.poll(() => persistedSource(page)).toContain(WORDS);
});

// The other arm: in Source no line takes the caret after New deck, so no stand-in may be left holding the focus, or the
// next keys would land in it.
test('@webkit-phone New deck in Source leaves no keyboard stand-in behind', async ({ page }) => {
	await gotoStudio(page);
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expect(page.getByRole('button', { name: /Untitled deck/ }).filter({ visible: true })).toBeVisible();
	await expect(page.locator('[data-keyboard-hold]')).toHaveCount(0);
});
