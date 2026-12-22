import { appendToEditor, deckEditorText, deckSwitcher, expect, expectNotice, gotoStudio, pressNotice, readStorage, test, waitForStudioPaint } from './studio-fixture';

// Deck lifecycle: create and rename decks. The persisted deck index and the
// switcher title are the oracles, asserted relative to the seeded deck set.

function deckCount(page: import('@playwright/test').Page): Promise<number> {
	return readStorage(page, 'lattice-studio-deck-index').then((v) => (v ? JSON.parse(v).length : 0));
}

test('creating a new deck adds it to the index and switches to it @journey-4', async ({ page }) => {
	await gotoStudio(page);

	// Deck CRUD lives in the deck switcher (not the Workspace launcher).
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();

	await expectNotice(page, 'New deck created');
	await expect(page.getByRole('button', { name: /Untitled deck/ })).toBeVisible();
	// New deck persists the full seeded list + the new one → at least two entries.
	await expect.poll(() => deckCount(page)).toBeGreaterThanOrEqual(2);
});

test('renaming a deck updates the switcher title @journey-4', async ({ page }) => {
	await gotoStudio(page);

	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: /^Rename/ }).click();
	// Rename is an inline field in the header: type the name, Enter keeps it.
	await page.getByRole('textbox', { name: 'Deck name' }).fill('Renamed E2E Deck');
	await page.getByRole('textbox', { name: 'Deck name' }).press('Enter');

	await expectNotice(page, 'Renamed to');
	await expect(page.getByRole('button', { name: /Renamed E2E Deck/ })).toBeVisible();
});

// RENAME IS AN INLINE FIELD (design/editorial.md §Studio buttons that commit): a tap elsewhere keeps the name, as Enter
// does; Escape puts the old name back and writes nothing. It was a browser prompt, whose OK named nothing.
test('@crosswidth @webkit-tablet @gecko renaming: a tap elsewhere keeps the name, Escape puts the old one back', async ({ page }) => {
	await gotoStudio(page);
	page.on('dialog', (d) => {
		throw new Error(`a browser ${d.type()} box opened: ${d.message()}`);
	});
	const field = page.getByRole('textbox', { name: 'Deck name' });
	const before = (await deckSwitcher(page).innerText()).split('\n')[0].trim();

	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: /^Rename/ }).click();
	await field.fill('Escaped name');
	await field.press('Escape');
	await expect(field).toBeHidden();
	await expect(deckSwitcher(page)).toContainText(before);
	await expect(deckSwitcher(page)).toBeFocused();

	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: /^Rename/ }).click();
	await field.fill('Kept by a tap');
	await page.locator('main').first().click({ position: { x: 20, y: 200 } });
	await expect(field).toBeHidden();
	await expect(deckSwitcher(page)).toContainText('Kept by a tap');
});

// The switcher reads a saved deck's stored page count when it OPENS (studio-store `deckMetaFor`), not when the
// list loads at boot (engineering/decisions/2026-11-09-studio-react-mount-profile.md §4 lever 2). Both
// rows must still read right: the active deck's from the live editor, the other deck's from storage.
test('the switcher labels the active deck and a saved deck with their page counts', async ({ page }) => {
	await gotoStudio(page);
	// innerText, not textContent: the chip holds a short and a long label and shows one by width (page-runs.tsx
	// `DeckPageCount`); textContent ran both together after the title. At 1440 the chip reads the sentence
	// ("6 pages, more if a slide overflows", 2026-12-11-lente-deck-state-machine.md §6).
	const [firstTitle, label = ''] = (await deckSwitcher(page).innerText()).split('\n').map((s) => s.trim());
	const pages = /^(\d+) pages?, more if a slide overflows$/.exec(label)?.[1];
	expect(pages, `no page count in the switcher button: "${firstTitle}" / "${label}"`).toBeTruthy();

	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expectNotice(page, 'New deck created');

	await page.locator('header').getByRole('button', { name: /Untitled deck/ }).first().click();
	const rows = page.getByRole('menuitem');
	// A new deck opens empty (#3782 A1, the owner's D1 answer), so its active row reads "No pages" until the first
	// keystroke. The saved deck's row reads its stored page count when the menu opens (`deckMetaFor`): the same pages,
	// "or more", since a render can split a slide (#4482).
	await expect(rows.filter({ hasText: 'Untitled deck' }).first()).toContainText('No pages');
	await expect(rows.filter({ hasText: firstTitle }).first()).toContainText(new RegExp(`\\b${pages} pages? or more$`));
});

// Deleting the deck that is open moves the Studio to the next deck. It once kept the deleted deck's text in the editor
// under the next deck's id (a check of the deck ref that could not pass before the switch committed), so the next
// save wrote it over that deck (StudioShell `finishRemoveDeck`).
test('deleting the open deck opens the next deck with its own text, and saves nothing over it @crosswidth @webkit-phone @gecko @parity', async ({ page }) => {
	await gotoStudio(page);
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expectNotice(page, 'New deck created');
	await appendToEditor(page, '# Doomed deck\n\n- delete me');
	await expect.poll(() => deckEditorText(page)).toContain('delete me');
	await deckSwitcher(page).click();
	// The row's trash button shows on hover, which touch has none of: the click goes to the button itself, so the switch
	// after the delete is tested on every engine and input (the fix does not depend on how the click arrives).
	await expect(page.getByRole('menuitem').filter({ hasText: 'Doomed deck' }).first()).toBeVisible();
	await page.locator('button[aria-label="Delete Doomed deck"]').dispatchEvent('click');
	expect((await expectNotice(page, /^Deleted/)).message).toBe('Deleted “Doomed deck”.');
	if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect.poll(() => deckEditorText(page)).not.toContain('delete me');
	const shown = (await deckEditorText(page)) ?? '';
	expect(shown.length).toBeGreaterThan(0);
	// What the next deck stores is its own text, not the deleted one's: a reload shows the same.
	await page.reload();
	await waitForStudioPaint(page);
	await expect.poll(() => deckEditorText(page)).toBe(shown);
	expect(await deckEditorText(page)).not.toContain('delete me');
});

// The deck switcher's trash shows in the slide count's place on hover, and nothing moves: the row keeps its size, and the
// menu keeps its height. It once swapped the two with `display`, so the row resized under the pointer and the menu jumped
// (owner, 2026-12-21).
test('hovering a deck row in the switcher shows its trash in place, and the row and the menu keep their size', async ({ page }) => {
	await gotoStudio(page);
	await deckSwitcher(page).click();
	const menu = page.getByRole('menu');
	const row = page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' }).first();
	const trash = page.getByRole('button', { name: 'Delete Q3 Board Review' });
	await expect(row).toBeVisible();
	// The menu's open animation scales it: measure once it has finished.
	await expect.poll(() => menu.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
	await expect(trash).toBeHidden();
	const rowBefore = await row.boundingBox();
	const menuBefore = await menu.boundingBox();
	// At rest, a deck row is as tall as a menu row with no trash: the hidden trash reserves no room.
	expect(rowBefore?.height).toBe((await page.getByRole('menuitem', { name: 'New deck' }).boundingBox())?.height);
	await row.hover();
	await expect(trash).toBeVisible();
	expect(await row.boundingBox()).toEqual(rowBefore);
	expect(await menu.boundingBox()).toEqual(menuBefore);
	// The row is named by its title and page count, never by the trash it now shows.
	await expect(row).toHaveAccessibleName(/^Q3 Board Review \d+ pages? or more$/);
});

// The keyboard: the highlight keeps the page count (the trash is a mouse's and a finger's), and Delete deletes the
// highlighted deck, with Undo on the notice as for the trash.
test('the keyboard highlight keeps a deck row as it is, and Delete or Backspace deletes the highlighted deck', async ({ page }) => {
	await gotoStudio(page);
	await deckSwitcher(page).click();
	const row = page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' }).first();
	await expect(row).toBeVisible();
	await row.focus();
	await expect(row).toHaveAttribute('data-highlighted', '');
	await expect(page.getByRole('button', { name: 'Delete Q3 Board Review' })).toBeHidden();
	await expect(row).toHaveAccessibleName(/^Q3 Board Review \d+ pages? or more$/);
	await page.keyboard.press('Delete');
	expect((await expectNotice(page, /^Deleted/)).message).toBe('Deleted “Q3 Board Review”.');
	await expect(page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' })).toHaveCount(0);
	// Backspace too: a Mac keyboard's delete key sends it.
	const next = page.getByRole('menuitem').filter({ hasText: 'FY27 Product Strategy' }).first();
	await next.focus();
	await expect(next).toHaveAttribute('data-highlighted', '');
	await page.keyboard.press('Backspace');
	expect((await expectNotice(page, /^Deleted “FY27/)).message).toBe('Deleted “FY27 Product Strategy”.');
	await expect(page.getByRole('menuitem').filter({ hasText: 'FY27 Product Strategy' })).toHaveCount(0);
});

// A touch screen has no hover, so the trash shows on every deck row there, and a real tap deletes; Undo on the notice brings
// the deck back, as for a Library photo (owner's pick A, 2026-12-21). Before, the trash appeared only on hover, so a phone or
// tablet had no way to delete a deck.
test('on a touch screen every deck row shows its trash, a tap deletes the deck and Undo brings it back @webkit-phone @parity', async ({ page }) => {
	await gotoStudio(page);
	expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'a touch-screen project').toBe(true);
	await deckSwitcher(page).click();
	const row = () => page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' });
	await expect(row().first()).toBeVisible();
	// The trash's hit area is its own row's right edge, top to bottom: a tap just inside either edge of the row lands on
	// this row's trash, never on a neighbor's (whose delete would take the wrong deck).
	const hits = await row().first().evaluate((el) => {
		const r = el.getBoundingClientRect();
		const x = r.right - 6;
		return [r.top + 1, r.bottom - 1].map((y) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? null);
	});
	expect(hits).toEqual(['Delete Q3 Board Review', 'Delete Q3 Board Review']);
	await page.getByRole('button', { name: 'Delete Q3 Board Review' }).tap();
	expect((await expectNotice(page, /^Deleted/)).message).toBe('Deleted “Q3 Board Review”.');
	if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await deckSwitcher(page).click();
	await expect(page.getByRole('menuitem', { name: 'New deck' })).toBeVisible();
	await expect(row()).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
	await pressNotice(page, 'Deleted “Q3 Board Review”.');
	await deckSwitcher(page).click();
	await expect(row().first()).toBeVisible();
});
