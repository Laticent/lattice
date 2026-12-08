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

// Where each focus happens: inside one of the tap's own events (from its capture on window to its bubble on window,
// the span a handler's synchronous focus falls in) or after. Playwright sends a tap as separate pointer, mouse and
// click events with work in between, so "where is the focus when click bubbles" catches a later focus too.
async function recordFocus(page: Page): Promise<void> {
	await page.evaluate(() => {
		const w = window as unknown as { __during?: string | null; __focus?: string[] };
		w.__during = null;
		w.__focus = [];
		for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchend', 'click']) {
			window.addEventListener(type, () => { w.__during = type; }, true);
			window.addEventListener(type, () => { w.__during = null; });
		}
		document.addEventListener('focusin', (e) => {
			const t = e.target as HTMLElement;
			w.__focus?.push(`${t.closest('#studio-pane-editor .ProseMirror') ? 'compose' : t.tagName.toLowerCase()}@${w.__during ?? 'later'}`);
		}, true);
	});
}
const clearFocusLog = (page: Page) => page.evaluate(() => { (window as unknown as { __focus: string[] }).__focus.length = 0; });
/** Compose's line took the focus inside the New deck tap, and nothing took it away afterwards. */
async function expectComposeFocusedInTap(page: Page): Promise<void> {
	const focus = await page.evaluate(() => (window as unknown as { __focus: string[] }).__focus);
	expect(focus.find((f) => f.startsWith('compose@')), `where Compose's line first took the focus (every focus: ${focus.join(', ')})`).toMatch(/^compose@(pointerup|mouseup|touchend|click)$/);
	await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#studio-pane-editor .ProseMirror')), { message: 'something took the focus from Compose after the tap' }).toBe(true);
}

// NEW DECK RAISES A PHONE'S KEYBOARD, AND TYPING REACHES THE DECK, WITH ONE TAP (#3833; the owner on a real iPhone,
// issue #3879: "keyboard shouldn't need a tap"). iOS starts typing into a field only when that field is focused INSIDE
// the tap. So by the end of the New deck tap's own click, Compose's empty line itself must have the focus. A focus made
// later draws a caret with no keyboard; a stand-in field focused in the tap, with Compose's line taking the focus later,
// raised a keyboard whose keys reached nothing on a real iPhone (#3887's first cut, which an "any text field" check here
// passed). Playwright's WebKit has no on-screen keyboard, so this holds the condition iOS keys on; the keyboard itself
// is checked on a real iPhone.
test('@webkit-phone New deck on a phone puts the focus in Compose\'s line inside the tap, and typing lands in slide 1', async ({ page }) => {
	// As a visitor opens the Studio: Compose, the shipped mode (the fixture's `gotoStudio` stores Source).
	await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await expect(deckSwitcher(page)).toBeVisible({ timeout: 45_000 });
	await recordFocus(page);
	await deckSwitcher(page).click();
	await clearFocusLog(page);
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expect(page.getByRole('heading', { name: 'Start your deck' })).toBeVisible({ timeout: 45_000 });
	await expectComposeFocusedInTap(page);
	await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#studio-pane-editor .ProseMirror'))).toBe(true);
	await page.keyboard.type(WORDS);
	await expect.poll(() => persistedSource(page)).toContain(WORDS);
});

// The same from the command palette (Menu → Search / commands → New deck on a phone): the palette is a dialog, and as it
// closes it hands the focus back to what opened it. That must not take the focus from Compose's line (the card's grader
// on #3887).
test('@webkit-phone New deck from the command palette leaves the focus in Compose\'s line, and typing lands in slide 1', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await expect(deckSwitcher(page)).toBeVisible({ timeout: 45_000 });
	await recordFocus(page);
	await page.getByRole('button', { name: 'Menu', exact: true }).first().click();
	await page.getByRole('dialog', { name: 'Menu' }).last().getByRole('button', { name: 'Search / commands', exact: true }).click();
	await page.getByPlaceholder('Search or run a command…').filter({ visible: true }).first().fill('New deck');
	const row = page.getByRole('option', { name: 'New deck', exact: true });
	await expect(row).toBeVisible();
	await clearFocusLog(page);
	await row.click();
	await expect(page.getByRole('heading', { name: 'Start your deck' })).toBeVisible({ timeout: 45_000 });
	await expect(page.getByRole('dialog', { name: 'Search / commands' })).toHaveCount(0);
	await expectComposeFocusedInTap(page);
	await page.keyboard.type(WORDS);
	await expect.poll(() => persistedSource(page)).toContain(WORDS);
});

// And on a desktop, where the palette opens on Ctrl/⌘+K as a different component (a `CommandDialog`, not the phone's
// sheet) that also hands the focus back as it closes (the card's grader on #3887). No on-screen keyboard here, but a
// focus taken back would drop the author's first keystrokes all the same.
test('@gecko New deck from the Ctrl/⌘+K command palette leaves the focus in Compose\'s line, and typing lands in slide 1', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await expect(deckSwitcher(page)).toBeVisible({ timeout: 45_000 });
	await recordFocus(page);
	await page.keyboard.press('ControlOrMeta+k');
	const search = page.getByPlaceholder('Search or run a command…');
	await search.fill('New deck');
	const row = page.getByRole('option', { name: 'New deck', exact: true });
	await expect(row).toBeVisible();
	await clearFocusLog(page);
	await row.click();
	await expect(page.getByRole('heading', { name: 'Start your deck' })).toBeVisible({ timeout: 45_000 });
	await expect(search).toBeHidden();
	await expectComposeFocusedInTap(page);
	await page.keyboard.type(WORDS);
	await expect.poll(() => persistedSource(page)).toContain(WORDS);
});
