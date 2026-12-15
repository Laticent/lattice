import type { Page } from '@playwright/test';
import { addPhoto, closeLibrary, openLibraryImages } from './library-fixture';
import { appendToEditor, CHROME, deckEditorText, deckSwitcher, expect, expectNotice, gotoStudio, isPhone, openStudioMenu, pressNotice, test } from './studio-fixture';

// The Deleted tab beside History (the vault's Trash, lib/vault/README.md §The Trash; the owner's pick, 2026-12-14): a
// deleted deck or photo waits there 7 days, and Restore brings it back where it was; Delete now ends it at once. Driven
// the way a person does it, on Chromium, WebKit at an iPhone's size and Gecko. Every wait is on a signal (#32): the
// Undo window of a delete ends when the vault holds a tombstone in its Trash, read from its own IndexedDB. Test content
// only: a generated deck and a flat generated picture.

/** The vault paths that sit in the Trash now: tombstones with a `purgeAt`. */
function trashPaths(page: Page): Promise<string[]> {
	return page.evaluate(
		() =>
			new Promise<string[]>((resolve) => {
				const open = indexedDB.open('lattice-vault');
				open.onerror = () => resolve([]);
				open.onsuccess = () => {
					const db = open.result;
					if (!db.objectStoreNames.contains('entries')) {
						db.close();
						return resolve([]);
					}
					const get = db.transaction('entries', 'readonly').objectStore('entries').getAll();
					get.onsuccess = () => {
						resolve((get.result as { path: string; purgeAt?: number }[]).filter((e) => e.purgeAt !== undefined).map((e) => e.path).sort());
						db.close();
					};
					get.onerror = () => {
						resolve([]);
						db.close();
					};
				};
			}),
	);
}

/** True once a deck that is not one of the starter set is marked as living in the vault, its localStorage copy gone. */
function newDeckInVault(page: Page): Promise<boolean> {
	return page.evaluate(() => {
		const idx = JSON.parse(localStorage.getItem('lattice-studio-deck-index') ?? '[]') as { id: string; builtin?: boolean; vault?: boolean }[];
		return idx.some((e) => !e.builtin && e.vault === true && localStorage.getItem(`lattice-studio-src-${e.id}`) === null);
	});
}

const deletedRow = (page: Page, name: string) => page.getByRole('list', { name: 'Deleted items' }).getByRole('listitem').filter({ hasText: name });

async function openDeletedFromSwitcher(page: Page) {
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'Deleted', exact: true }).click();
	await expect(page.getByRole('tab', { name: 'Deleted' })).toHaveAttribute('aria-selected', 'true');
}

async function closeSheet(page: Page) {
	await page.keyboard.press('Escape');
	await expect(page.getByRole('tab', { name: 'Deleted' })).toHaveCount(0);
}

test.describe('the Deleted tab @crosswidth @webkit-phone @gecko', () => {
	test('a deleted deck waits in Deleted, and Restore puts it back on the shelf with its text', async ({ page }) => {
		// Decks in the storage vault, as shipped: the fixture keeps them in localStorage (its init script runs first and
		// writes `local`), so this one sets `vault` over it, as new-deck-ready.spec.ts does.
		await page.addInitScript(() => {
			const was = localStorage.getItem('lattice-deck-storage');
			if (was === null || was === 'local') localStorage.setItem('lattice-deck-storage', 'vault');
		});
		await gotoStudio(page);
		await deckSwitcher(page).click();
		await page.getByRole('menuitem', { name: 'New deck' }).click();
		await expectNotice(page, 'New deck created');
		await appendToEditor(page, '# Trash test deck\n\n- bring me back');
		await expect.poll(() => deckEditorText(page)).toContain('bring me back');
		// The deck is in the vault (the boot move takes every deck in, at an idle moment): only a vault deck has a Trash.
		await expect.poll(() => newDeckInVault(page), { timeout: 60_000 }).toBe(true);
		await deckSwitcher(page).click();
		await expect(page.getByRole('menuitem').filter({ hasText: 'Trash test deck' }).first()).toBeVisible();
		// The row's trash button shows on hover, which touch has none of: the click goes to the button itself (decks.spec.ts).
		await page.locator('button[aria-label="Delete Trash test deck"]').dispatchEvent('click');
		await expectNotice(page, /^Deleted “/);
		if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
		// The Undo window ends and the deck's files go to the vault's Trash.
		await expect.poll(() => trashPaths(page).then((p) => p.some((x) => /^Decks\/.+\.md$/.test(x))), { timeout: 30_000 }).toBe(true);

		await openDeletedFromSwitcher(page);
		const row = deletedRow(page, 'Trash test deck');
		await expect(row).toContainText(/Deck · Deleted (just now|\d+ min ago) · 7 days left/);
		await row.getByRole('button', { name: 'Restore “Trash test deck”' }).click();
		await expectNotice(page, 'Restored “Trash test deck”');
		await expect(row).toHaveCount(0);
		await closeSheet(page);

		await deckSwitcher(page).click();
		await page.getByRole('menuitem').filter({ hasText: 'Trash test deck' }).first().click();
		await expect.poll(() => deckEditorText(page)).toContain('bring me back');
		expect(await trashPaths(page)).toEqual([]);
	});

	test('Undo on a restore deletes the deck again the usual way, and History opens on History after a visit to Deleted', async ({ page }) => {
		await page.addInitScript(() => {
			const was = localStorage.getItem('lattice-deck-storage');
			if (was === null || was === 'local') localStorage.setItem('lattice-deck-storage', 'vault');
		});
		await gotoStudio(page);
		await deckSwitcher(page).click();
		await page.getByRole('menuitem', { name: 'New deck' }).click();
		await expectNotice(page, 'New deck created');
		await appendToEditor(page, '# Undo test deck\n\n- twice');
		await expect.poll(() => newDeckInVault(page), { timeout: 60_000 }).toBe(true);
		await deckSwitcher(page).click();
		await page.locator('button[aria-label="Delete Undo test deck"]').dispatchEvent('click');
		if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
		await expect.poll(() => trashPaths(page).then((p) => p.some((x) => /^Decks\/.+\.md$/.test(x))), { timeout: 30_000 }).toBe(true);

		await openDeletedFromSwitcher(page);
		await deletedRow(page, 'Undo test deck').getByRole('button', { name: 'Restore “Undo test deck”' }).click();
		// Undo on the restore's notice: the shell's own delete takes it off the switcher again.
		await pressNotice(page, 'Restored “Undo test deck”');
		await closeSheet(page);
		await deckSwitcher(page).click();
		await expect(page.getByRole('menuitem').filter({ hasText: 'Undo test deck' })).toHaveCount(0);
		await page.keyboard.press('Escape');

		// The Version history button opens on History, not on the Deleted tab last shown: in the top bar, or on a phone in the
		// Studio menu.
		if (isPhone(page)) await openStudioMenu(page);
		await page.getByRole('button', { name: CHROME.versionHistory }).filter({ visible: true }).first().click();
		await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
	});

	test('a deleted photo waits in Deleted, reached from the Library, and Restore puts it back in the Library', async ({ page }) => {
		await gotoStudio(page);
		await openLibraryImages(page);
		// Two photos, so the row a restore removes has a neighbor to hand the keyboard to.
		for (const name of ['trash-test-photo', 'trash-other-photo']) {
			await addPhoto(page, name, { noise: true });
			const card = page.locator(`[data-media-card="${name}"]`);
			await expect(card).toHaveCount(1);
			await card.getByRole('button', { name: `Delete ${name}` }).click();
			await expect(card).toHaveCount(0);
		}
		await expect.poll(() => trashPaths(page).then((p) => p.filter((x) => x.startsWith('.lattice/media/')).length), { timeout: 30_000 }).toBe(2);

		await page.getByRole('button', { name: 'Deleted', exact: true }).filter({ visible: true }).first().click();
		await expect(page.getByRole('tab', { name: 'Deleted' })).toHaveAttribute('aria-selected', 'true');
		const row = deletedRow(page, 'trash-test-photo');
		await expect(row).toContainText('Photo · Deleted');
		await row.getByRole('button', { name: 'Restore “trash-test-photo”' }).click();
		await expectNotice(page, 'Restored “trash-test-photo”');
		await expect(row).toHaveCount(0);
		// The keyboard moves to the next row, not to the page.
		await expect(deletedRow(page, 'trash-other-photo').getByRole('button', { name: 'Restore “trash-other-photo”' })).toBeFocused();
		await closeSheet(page);
		await closeLibrary(page);
		await openLibraryImages(page);
		await expect(page.locator('[data-media-card="trash-test-photo"]')).toHaveCount(1);
	});

	test('Delete now asks once, then the item is gone for good and cannot come back', async ({ page }) => {
		await gotoStudio(page);
		await openLibraryImages(page);
		await addPhoto(page, 'trash-gone-photo');
		const card = page.locator('[data-media-card="trash-gone-photo"]');
		await card.getByRole('button', { name: 'Delete trash-gone-photo' }).click();
		// The record is the last thing a photo's delete moves: the signal the row is listed by name.
		await expect.poll(() => trashPaths(page).then((p) => p.some((x) => x.startsWith('.lattice/media/'))), { timeout: 30_000 }).toBe(true);
		await closeLibrary(page);

		await openDeletedFromSwitcher(page);
		const row = deletedRow(page, 'trash-gone-photo');
		await row.getByRole('button', { name: 'Delete “trash-gone-photo” now' }).click();
		// One question, opened on its safe answer; Keep backs out of it and hands the keyboard back to Delete now.
		await expect(row.getByRole('button', { name: 'Keep' })).toBeFocused();
		await row.getByRole('button', { name: 'Keep' }).click();
		await expect(row.getByRole('button', { name: 'Delete “trash-gone-photo” now' })).toBeFocused();
		await row.getByRole('button', { name: 'Delete “trash-gone-photo” now' }).click();
		await row.getByRole('button', { name: 'Delete for good' }).click();
		await expectNotice(page, 'Deleted “trash-gone-photo” for good');
		await expect(page.getByText('Nothing deleted')).toBeVisible();
		expect(await trashPaths(page)).toEqual([]);
	});
});
