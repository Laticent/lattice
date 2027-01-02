import type { Page, Route } from '@playwright/test';
import { pastWindow } from './barriers';
import { addPhoto, closeLibrary, openLibraryImages } from './library-fixture';
import { RENDER_NOTICES } from './storage-pin';
import { appendToEditor, CHROME, deckEditorText, deckSwitcher, expect, expectNotice, gotoStudio, isPhone, openStudioMenu, pressNotice, raisesNotice, test } from './studio-fixture';
import { liveVaultRecord, vaultRecords } from './vault-index';

// The Deleted tab beside History (the vault's Trash, lib/vault/README.md §The Trash; the owner's pick, 2026-12-14): a
// deleted deck or photo waits there 7 days, and Restore brings it back where it was; Delete now ends it at once. Driven
// the way a person does it, on Chromium, WebKit at an iPhone's size and Gecko. Every wait is on a signal (#32): the
// Undo window of a delete ends when the vault holds a tombstone in its Trash, read from its own IndexedDB. Test content
// only: a generated deck and a flat generated picture.

/** The vault paths that sit in the Trash now: tombstones with a `purgeAt`. */
async function trashPaths(page: Page): Promise<string[]> {
	return (await vaultRecords(page)).filter((e) => e.purgeAt !== undefined).map((e) => e.path).sort();
}

/** True once a deck that is not one of the starter set is marked as living in the vault, its localStorage copy gone. */
function newDeckInVault(page: Page): Promise<boolean> {
	return page.evaluate(() => {
		const idx = JSON.parse(localStorage.getItem('feybon-studio-deck-index') ?? '[]') as { id: string; builtin?: boolean; vault?: boolean }[];
		return idx.some((e) => !e.builtin && e.vault === true && localStorage.getItem(`feybon-studio-src-${e.id}`) === null);
	});
}

/** The last console lines of each page, kept from the start of every test: a stalled move (below) reports them. At
 *  most 200 lines a page, each cut to 300 characters. */
const consoles = new WeakMap<Page, string[]>();
function consoleOf(page: Page): string[] {
	let lines = consoles.get(page);
	if (!lines) {
		const into: string[] = [];
		const keep = (line: string) => {
			into.push(line.slice(0, 300));
			if (into.length > 200) into.shift();
		};
		page.on('console', (m) => keep(`${m.type()} ${m.text()}`));
		page.on('pageerror', (e) => keep(`pageerror ${String(e)}`));
		consoles.set(page, into);
		lines = into;
	}
	return lines;
}

/** Waits for a new deck's move into the vault. It still fails if the move stalls, but first it attaches what the page
 *  held: the decks in its index (with whether a localStorage copy is left), the vault, move and direction keys, and its
 *  last console lines. The move took 3 to 493 ms in 48 passing runs; it stalled in about 1 of 30 runs on webkit-phone
 *  at 4 workers (CI), at the 60 s limit, so it left no trace. The 30 s wait leaves the test time to report. */
async function untilNewDeckInVault(page: Page): Promise<void> {
	try {
		await expect.poll(() => newDeckInVault(page), { timeout: 30_000 }).toBe(true);
	} catch (e) {
		// Bounded: a page whose script is wedged would hold an evaluate until the test's limit, and leave no report.
		const giveUp = new Promise<{ error: string }>((r) => setTimeout(() => r({ error: 'the page did not answer in 5 s' }), 5000));
		const read = page
			.evaluate(() => {
				const idx = JSON.parse(localStorage.getItem('feybon-studio-deck-index') ?? '[]') as { id: string; builtin?: boolean }[];
				const decks = idx.filter((x) => !x.builtin).map((x) => ({ ...x, localCopy: localStorage.getItem(`feybon-studio-src-${x.id}`) !== null }));
				const keys = Object.keys(localStorage)
					.filter((k) => /move|vault|direction|backup|unsaved/i.test(k))
					.map((k) => `${k}=${(localStorage.getItem(k) ?? '').slice(0, 120)}`);
				return { decks, keys };
			})
			.catch((err) => ({ error: String(err) }));
		const held = await Promise.race([read, giveUp]);
		const lines = consoleOf(page).filter((l) => /feybon|deck|vault|error|warn/i.test(l)).slice(-25);
		await test.info().attach('stalled-move.json', { contentType: 'application/json', body: JSON.stringify({ ...held, console: lines }, null, 2) });
		throw e;
	}
}

/** The photo tests are the longest here: the Studio's boot, the Library's first open and a photo's add, on a phone's
 *  WebKit. On main they took 41 to 56 s of the default 60 s on webkit-phone at 4 workers (CI), and a runner 1.05 to
 *  1.64x slower timed one out at its last step (F4). Now each step has its own deadline, so a hang fails AT that step,
 *  by name. The Undo window is ended with the page's clock, not waited out (7 s saved). Sizes, for the slowest runner:
 *  no step passed 10 s locally on webkit-phone at 4 workers, and the boot, the longest under an 8x CPU throttle, took
 *  41 s there; the whole test takes 34 to 38 s locally on webkit-phone, about 80 s at most on CI's slowest measured
 *  runner (1.3x local, then 1.64x). The move to the Trash keeps the 30 s it had. */
const PHOTO_TEST_BUDGET = 90_000;
const STEP_DEADLINE = 45_000;
/** How far ahead `stopClock` pauses. Playwright's fake clock keeps running in each frame until the pause reaches it, and
 *  a pause at a moment that frame has already passed throws "Cannot fast-forward to the past". At 1 s, a Studio main
 *  thread busy for over a second (two tabs at 4 workers) lost that race. The pause jumps the page this far, before the
 *  delete it stops for, so no test's Undo window is touched by it. */
const PAUSE_LEAD = 5000;
/** The two-tab Restore test boots the first tab, the second, then the first again (the reload the older-name run came
 *  through), and waits for a new deck's move into the vault. On main it took 41 to 50 s of the default 60 s on
 *  webkit-phone at 4 workers (CI) and timed out at whatever step it had reached (F4). It now runs as named steps
 *  (`step`). Locally on webkit-phone at 4 workers it took 42 to 49 s: about 104 s on CI's slowest measured runner (1.3x
 *  local, then 1.64x), so 120 s. */
const TWO_TAB_TEST_BUDGET = 120_000;
/** A photo's delete purges ACTION_DURATION + LAPSE_GRACE after it (Library.tsx `deleteFromShelf`): one second past that. */
const UNDO_WINDOW_PAST = 8000;

/** One named step with its own hang deadline (F4): a step that stalls fails here, by name, not at the test's total. */
function step(title: string, body: () => Promise<void>): Promise<void> {
	return test.step(title, body, { timeout: STEP_DEADLINE });
}

/** The Library open on its photos, on the page's clock. The clock is installed before the page loads (engineering/testing.md,
 *  "a first clock call after load") and runs as usual; a test ends a delete's Undo window on purpose, never waits it out. */
async function openLibraryForPhotos(page: Page): Promise<void> {
	test.setTimeout(PHOTO_TEST_BUDGET);
	await page.clock.install();
	await step('open the Studio', () => gotoStudio(page));
	await step('open the Library', () => openLibraryImages(page));
}

const deletedRow = (page: Page, name: string) => page.getByRole('list', { name: 'Deleted items' }).getByRole('listitem').filter({ hasText: name });

async function openDeletedFromSwitcher(page: Page) {
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'Deleted', exact: true }).click();
	await expect(page.getByRole('tab', { name: 'Deleted' })).toHaveAttribute('aria-selected', 'true');
}

/** The deck switcher's menu stays open after a row's delete: closed before the next click on the switcher, or that click
 *  would close it instead of opening it. */
async function closeMenu(page: Page) {
	if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
}

/** Two decks deleted and both in the Trash, Deleted open, and Restore pressed on the first. Returns the second's Restore. */
async function restoreFirstOfTwo(page: Page) {
	await deleteNewVaultDeck(page, 'First gone deck', 'one');
	await deleteAnotherVaultDeck(page, 'Second gone deck', 'two');
	await openDeletedFromSwitcher(page);
	await deletedRow(page, 'First gone deck').getByRole('button', { name: 'Restore “First gone deck”' }).click();
	return deletedRow(page, 'Second gone deck').getByRole('button', { name: 'Restore “Second gone deck”' });
}

async function closeSheet(page: Page) {
	await page.keyboard.press('Escape');
	await expect(page.getByRole('tab', { name: 'Deleted' })).toHaveCount(0);
}

/** Decks in the storage vault, as shipped: the fixture keeps them in localStorage (its init script runs first and
 *  writes `local`), so this sets `vault` over it, as new-deck-ready.spec.ts does. */
async function decksInVault(page: Page) {
	await page.addInitScript(() => {
		const was = localStorage.getItem('feybon-deck-storage');
		if (was === null || was === 'local') localStorage.setItem('feybon-deck-storage', 'vault');
	});
}

/** Stop the page's clock, so a delete's Undo window (its notice, then its purge 7 s later) cannot end on its own: a row
 *  seen after this came from the stage, never from the Trash (#32, #34). `page.clock.runFor` ends a window on purpose;
 *  `page.clock.resume()` lets time run again. */
async function stopClock(page: Page) {
	await page.clock.install();
	await page.clock.pauseAt(Date.now() + PAUSE_LEAD);
}
/** The decks inside their delete's Undo window (studio-store `stageDeckDelete`), by id. */
/** Open the Studio, delete the built-in Q3 Board Review from the switcher with the page's clock stopped, and close the menu. */
async function deleteQ3WithClockStopped(page: Page) {
	await gotoStudio(page);
	await deckSwitcher(page).click();
	await expect(page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' }).first()).toBeVisible();
	await stopClock(page);
	await page.locator('button[aria-label="Delete Q3 Board Review"]').dispatchEvent('click');
	await expectNotice(page, /^Deleted “Q3 Board Review”/);
	await closeMenu(page);
}
/** Hold the vault's lock to itself in `p` until `window.letGo()`. */
function holdVaultLock(p: Page): Promise<void> {
	return p.evaluate(
		() =>
			new Promise<void>((held) => {
				void navigator.locks.request('feybon-vault', { mode: 'exclusive' }, () => {
					held();
					return new Promise<void>((let_go) => {
						(window as unknown as { letGo: () => void }).letGo = let_go;
					});
				});
			}),
	);
}
function stagedIds(page: Page): Promise<string[]> {
	return page.evaluate(() => (JSON.parse(localStorage.getItem('feybon-studio-staged-deletes') ?? '[]') as { entry: { id: string } }[]).map((s) => s.entry.id));
}

/** A new deck in the storage vault, with `title` and one `line`, deleted from the switcher. By default it waits until
 *  the Undo window ends and the deck's file is in the vault's Trash; `inWindow` returns while the delete is staged, and
 *  `stopped` stops the clock just before the delete (`stopClock`). */
async function deleteNewVaultDeck(page: Page, title: string, line: string, { inWindow = false, stopped = false } = {}) {
	await decksInVault(page);
	await gotoStudio(page);
	await deleteAnotherVaultDeck(page, title, line, { inWindow, stopped });
}

/** True once a deck's file is in the vault's Trash. */
const deckInTrash = (page: Page) => trashPaths(page).then((p) => p.some((x) => /^Decks\/.+\.md$/.test(x)));

/** Reload, and the deck titled `title`, deleted before, is not on the shelf but is in Deleted. Then `mend` runs, and after
 *  one more reload the boot finishes the delete: the deck's file reaches the Trash, and still no shelf lists it. */
async function staysDeletedAfterReload(page: Page, title: string, mend?: () => Promise<void>) {
	const offTheShelf = async () => {
		await deckSwitcher(page).click();
		await expect(page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' }).first()).toBeVisible();
		await expect(page.getByRole('menuitem').filter({ hasText: title })).toHaveCount(0);
		await closeMenu(page);
	};
	await page.clock.resume(); // flaky-ok: a stopped clock would stop the reloaded page too; nothing pauses it again, and every step after waits on a signal
	await page.reload();
	await openDeletedFromSwitcher(page);
	await expect(deletedRow(page, title)).toHaveCount(1);
	await closeSheet(page);
	await offTheShelf();
	await mend?.();
	await page.reload();
	await expect.poll(() => deckInTrash(page), { timeout: 30_000 }).toBe(true);
	await expect.poll(() => stagedIds(page)).toEqual([]);
	await offTheShelf();
}

/** One more new deck on the page already open, deleted the same way, with the same options. */
async function deleteAnotherVaultDeck(page: Page, title: string, line: string, { inWindow = false, stopped = false } = {}) {
	const trashed = (await trashPaths(page)).filter((x) => /^Decks\/.+\.md$/.test(x)).length;
	await deckSwitcher(page).click();
	await raisesNotice(page, 'New deck created', () => page.getByRole('menuitem', { name: 'New deck' }).click());
	await appendToEditor(page, `# ${title}\n\n- ${line}`);
	await expect.poll(() => deckEditorText(page)).toContain(line);
	// The deck is in the vault (the boot move takes every deck in, at an idle moment): only a vault deck has a Trash.
	await untilNewDeckInVault(page);
	await deckSwitcher(page).click();
	await expect(page.getByRole('menuitem').filter({ hasText: title }).first()).toBeVisible();
	if (stopped) await stopClock(page);
	// The row's trash button shows on hover, which touch has none of: the click goes to the button itself (decks.spec.ts).
	await raisesNotice(page, `Deleted “${title}”.`, () => page.locator(`button[aria-label="Delete ${title}"]`).dispatchEvent('click'));
	await closeMenu(page);
	if (inWindow) return;
	// The Undo window ends and the deck's files go to the vault's Trash.
	await expect.poll(() => trashPaths(page).then((p) => p.filter((x) => /^Decks\/.+\.md$/.test(x)).length), { timeout: 30_000 }).toBe(trashed + 1);
}

test.beforeEach(({ page }) => {
	consoleOf(page);
});

test.describe('the Deleted tab @crosswidth @webkit-phone @gecko', () => {
	test('a deleted deck waits in Deleted, and Restore puts it back on the shelf with its text', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Trash test deck', 'bring me back');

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

	test('Restore that waits on another tab says so, and finishes the moment that tab lets go', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Locked deck', 'wait for me');
		await openDeletedFromSwitcher(page);
		const row = deletedRow(page, 'Locked deck');
		await expect(row).toBeVisible();

		// Another tab holds the vault's lock to itself, as its Trash purge or blob sweep does (and a shared hold does as much
		// once any tab queues for it alone: later requests wait behind that one). A phone may suspend a background tab in
		// the middle of one; the iOS Simulator did not (#4457).
		const other = await page.context().newPage();
		await gotoStudio(other);
		await holdVaultLock(other);

		await row.getByRole('button', { name: 'Restore “Locked deck”' }).click();
		await expect(row.getByRole('button', { name: 'Restore “Locked deck”' })).toHaveText('Restoring…');
		await expect(row.getByRole('status')).toHaveText('Waiting for another Feybon tab. Open it, or close it, and this finishes.', { timeout: 15_000 });

		await other.evaluate(() => (window as unknown as { letGo: () => void }).letGo());
		await expectNotice(page, 'Restored “Locked deck”');
		await expect(row).toHaveCount(0);
		await other.close();
	});

	// The line names another tab only when one holds the lock. This tab's own hold (its own first read, slow on an
	// iPhone) shows no such line: the checker's finding on #4457.
	test('Restore that waits on a lock this same tab holds does not blame another tab', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Self locked deck', 'my own lock');
		await openDeletedFromSwitcher(page);
		const row = deletedRow(page, 'Self locked deck');
		await expect(row).toBeVisible();
		await holdVaultLock(page);
		await row.getByRole('button', { name: 'Restore “Self locked deck”' }).click();
		await expect(row.getByRole('button', { name: 'Restore “Self locked deck”' })).toHaveText('Restoring…');
		await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).pending?.some((l) => l.name === 'feybon-vault'))).toBe(true);
		// The row's look at the locks (first at 3 s) found this tab's own hold, not another tab's.
		await expect(row).toHaveAttribute('data-lock-wait', 'none', { timeout: 15_000 });
		await expect(row.getByRole('status')).toHaveCount(0);
		await page.evaluate(() => (window as unknown as { letGo: () => void }).letGo());
		await expectNotice(page, 'Restored “Self locked deck”');
	});

	test('Undo on a restore deletes the deck again the usual way, and History opens on History after a visit to Deleted', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Undo test deck', 'twice');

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

	test('a second restore inside the Undo window of an Undo leaves the undone deck deleted', async ({ page }) => {
		const second = await restoreFirstOfTwo(page);
		await pressNotice(page, 'Restored “First gone deck”');
		// Undone: the deck is staged for delete again, its files still in the vault until the window ends. The next restore
		// reads the vault again (trash-list.ts `restoreDeck`), and that read once listed the undone deck again for good.
		// Still inside the window: only the second deck's file is in the Trash, so the read below meets a staged deck.
		expect((await trashPaths(page)).filter((x) => /^Decks\/.+\.md$/.test(x))).toHaveLength(1);
		await second.click();
		await expectNotice(page, 'Restored “Second gone deck”');
		await closeSheet(page);
		await deckSwitcher(page).click();
		await expect(page.getByRole('menuitem').filter({ hasText: 'Second gone deck' }).first()).toBeVisible();
		await expect(page.getByRole('menuitem').filter({ hasText: 'First gone deck' })).toHaveCount(0);
	});

	test('a press on Restore counts although the list changes before the release', async ({ page }) => {
		const second = await restoreFirstOfTwo(page);
		await expectNotice(page, 'Restored “First gone deck”');
		await expect(deletedRow(page, 'First gone deck')).toHaveCount(0);
		await expect(second).toBeEnabled();
		await second.hover();
		await page.mouse.down();
		// The undone deck comes back above this row, and used to push it out from under the pointer. The list says nothing
		// when it has been read and waits, so the press lasts a window in which it always had moved.
		await pressNotice(page, 'Restored “First gone deck”');
		await pastWindow(page, 1_000);
		await expect(deletedRow(page, 'First gone deck')).toHaveCount(0);
		await page.mouse.up();
		await expectNotice(page, 'Restored “Second gone deck”');
		// Once the press is over the list is right again.
		await expect(deletedRow(page, 'First gone deck')).toHaveCount(1);
		await expect(deletedRow(page, 'Second gone deck')).toHaveCount(0);
	});

	test('a deleted photo waits in Deleted, reached from the Library, and Restore puts it back in the Library', async ({ page }) => {
		await openLibraryForPhotos(page);
		// Two photos, so the row a restore removes has a neighbor to hand the keyboard to.
		for (const name of ['trash-test-photo', 'trash-other-photo']) {
			await step(`add and delete ${name}`, async () => {
				await addPhoto(page, name, { noise: true });
				const card = page.locator(`[data-media-card="${name}"]`);
				await expect(card).toHaveCount(1);
				await card.getByRole('button', { name: `Delete ${name}` }).click();
				await expect(card).toHaveCount(0);
			});
		}
		await step('end the Undo windows: both photos reach the Trash', async () => {
			await page.clock.runFor(UNDO_WINDOW_PAST);
			await expect.poll(() => trashPaths(page).then((p) => p.filter((x) => x.startsWith('.feybon/media/')).length), { timeout: 30_000 }).toBe(2);
		});

		const row = deletedRow(page, 'trash-test-photo');
		await step('open Deleted and restore one photo', async () => {
			await page.getByRole('button', { name: 'Deleted', exact: true }).filter({ visible: true }).first().click();
			await expect(page.getByRole('tab', { name: 'Deleted' })).toHaveAttribute('aria-selected', 'true');
			await expect(row).toContainText('Photo · Deleted');
			await row.getByRole('button', { name: 'Restore “trash-test-photo”' }).click();
			await expectNotice(page, 'Restored “trash-test-photo”');
			await expect(row).toHaveCount(0);
			// The keyboard moves to the next row, not to the page.
			await expect(deletedRow(page, 'trash-other-photo').getByRole('button', { name: 'Restore “trash-other-photo”' })).toBeFocused();
		});
		await step('the restored photo is back in the Library', async () => {
			await closeSheet(page);
			await closeLibrary(page);
			await openLibraryImages(page);
			await expect(page.locator('[data-media-card="trash-test-photo"]')).toHaveCount(1);
		});
	});

	test('Delete now asks once, then the item is gone for good and cannot come back', async ({ page }) => {
		await openLibraryForPhotos(page);
		await step('add and delete the photo, then end its Undo window', async () => {
			await addPhoto(page, 'trash-gone-photo');
			const card = page.locator('[data-media-card="trash-gone-photo"]');
			await card.getByRole('button', { name: 'Delete trash-gone-photo' }).click();
			await expect(card).toHaveCount(0);
			await page.clock.runFor(UNDO_WINDOW_PAST);
			// The record is the last thing a photo's delete moves: the signal the row is listed by name.
			await expect.poll(() => trashPaths(page).then((p) => p.some((x) => x.startsWith('.feybon/media/'))), { timeout: 30_000 }).toBe(true);
			await closeLibrary(page);
		});

		const row = deletedRow(page, 'trash-gone-photo');
		await step('Delete now, Keep, then Delete for good', async () => {
			await openDeletedFromSwitcher(page);
			await row.getByRole('button', { name: 'Delete “trash-gone-photo” now' }).click();
			// One question, opened on its safe answer; Keep backs out of it and hands the keyboard back to Delete now.
			await expect(row.getByRole('button', { name: 'Keep' })).toBeFocused();
			await row.getByRole('button', { name: 'Keep' }).click();
			await expect(row.getByRole('button', { name: 'Delete “trash-gone-photo” now' })).toBeFocused();
			await row.getByRole('button', { name: 'Delete “trash-gone-photo” now' }).click();
			await row.getByRole('button', { name: 'Delete for good' }).click();
			await expectNotice(page, 'Deleted “trash-gone-photo” for good');
			await expect(page.getByText('Nothing deleted')).toBeVisible();
		});
		expect(await trashPaths(page)).toEqual([]);
	});
});

// Pentimento §5 (docs/src/content/docs/pentimento.md): the list of deleted things takes a delete back "if you only
// notice later", and later starts the moment the deck goes, not when its Undo window ends (the owner's pick "1A").
test.describe('a deck in Deleted at once @crosswidth @webkit-phone @gecko', () => {
	test('a deck just deleted is a normal row in Deleted, and Restore puts it back for good', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Fresh delete deck', 'still here', { inWindow: true, stopped: true });
		expect(await stagedIds(page)).toHaveLength(1);

		await openDeletedFromSwitcher(page);
		const row = deletedRow(page, 'Fresh delete deck');
		await expect(row).toContainText(/Deck · Deleted just now · 7 days left/);
		await expect(row).toHaveAttribute('data-staged', ''); // from the stage: the clock is stopped, so not the Trash
		await expect(row.getByRole('button', { name: 'Delete “Fresh delete deck” now' })).toBeEnabled();
		await row.getByRole('button', { name: 'Restore “Fresh delete deck”' }).click();
		await expectNotice(page, 'Restored “Fresh delete deck”');
		await expect(row).toHaveCount(0);
		// Off the stage, so the window's late purge finds nothing to do: the deck's file stays live, out of the Trash.
		expect(await stagedIds(page)).toEqual([]);
		await page.clock.runFor(8000); // the first delete's purge timer fires now
		await page.clock.resume(); // flaky-ok: time runs again after the stopped window; every step after waits on a signal
		await closeSheet(page);

		await deckSwitcher(page).click();
		await page.getByRole('menuitem').filter({ hasText: 'Fresh delete deck' }).first().click();
		await expect.poll(() => deckEditorText(page)).toContain('still here');
		expect(await trashPaths(page)).toEqual([]);
	});

	test('Delete now on a deck just deleted ends it at once: nothing of it waits in the Trash', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Gone now deck', 'bye', { inWindow: true, stopped: true });

		await openDeletedFromSwitcher(page);
		const row = deletedRow(page, 'Gone now deck');
		await expect(row).toHaveAttribute('data-staged', '');
		await row.getByRole('button', { name: 'Delete “Gone now deck” now' }).click();
		await row.getByRole('button', { name: 'Delete for good' }).click();
		await expectNotice(page, 'Deleted “Gone now deck” for good');
		await expect(row).toHaveCount(0);
		expect(await stagedIds(page)).toEqual([]);
		expect((await trashPaths(page)).filter((p) => p.startsWith('Decks/'))).toEqual([]);
		await page.clock.resume(); // flaky-ok: time runs again after the stopped window; every step after waits on a signal
		await closeSheet(page);
		await deckSwitcher(page).click();
		await expect(page.getByRole('menuitem').filter({ hasText: 'Gone now deck' })).toHaveCount(0);
	});

	test('the delete notice\'s Undo, pressed with Deleted open, takes the row off the list', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Undo open deck', 'back', { inWindow: true, stopped: true });

		await openDeletedFromSwitcher(page);
		const row = deletedRow(page, 'Undo open deck');
		await expect(row).toHaveAttribute('data-staged', ''); // the stopped clock keeps the notice up for the Undo
		await pressNotice(page, /^Deleted “Undo open deck”/);
		await expect(row).toHaveCount(0);
		expect(await stagedIds(page)).toEqual([]);
	});

	test('opening the deck switcher loads Deleted\'s code, so the list is ready when it is picked', async ({ page }) => {
		await gotoStudio(page);
		const loaded = page.waitForRequest((r) => /\/DeletedList\.[^/]*\.js$/.test(r.url()));
		await deckSwitcher(page).click();
		await expect(page.getByRole('menuitem', { name: 'Deleted', exact: true })).toBeVisible();
		await loaded; // requested before Deleted was picked
	});

	test('a reload inside the Undo window keeps the deck in Deleted, through to the Trash', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Reload deck', 'survive', { inWindow: true });
		await page.reload();
		await openDeletedFromSwitcher(page);
		await expect(deletedRow(page, 'Reload deck')).toHaveCount(1);
		// The boot finishes the delete once the window has passed: the deck's file reaches the Trash, and its row stays.
		await expect.poll(() => trashPaths(page).then((p) => p.some((x) => /^Decks\/.+\.md$/.test(x))), { timeout: 30_000 }).toBe(true);
		await closeSheet(page);
		await openDeletedFromSwitcher(page);
		await expect(deletedRow(page, 'Reload deck')).toContainText('7 days left');
	});

	// Deleted opened while a window's end is still moving the deck to the Trash: the stage stays until the file is there, so
	// the row never goes missing. The vault's lock, held here, keeps the move waiting until Deleted has read.
	test('Deleted opened while a deck is on its way to the Trash lists it, before and after it lands', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Moving deck', 'on its way', { inWindow: true, stopped: true });
		await holdVaultLock(page);
		await page.clock.runFor(8000); // the window ends: the move to the Trash waits on the lock
		await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).pending?.some((l) => l.name === 'feybon-vault'))).toBe(true);
		await openDeletedFromSwitcher(page);
		await expect(deletedRow(page, 'Moving deck')).toHaveCount(1);
		await page.evaluate(() => (window as unknown as { letGo: () => void }).letGo());
		await expect.poll(() => deckInTrash(page), { timeout: 30_000 }).toBe(true);
		await expect.poll(() => stagedIds(page)).toEqual([]);
		await expect(deletedRow(page, 'Moving deck')).toContainText('7 days left');
	});

	// The purge once forgot the delete before the deck's file had moved. A full disk, or a tab closed in that moment, then
	// left a file nobody had marked as deleted, and the next visit listed the deck again.
	test('a full disk at the end of the Undo window: the deleted deck does not come back, and goes to the Trash once there is room', async ({ page }) => {
		await page.addInitScript(() => {
			// The disk is full while the key is set: the vault's own database refuses every write, as a browser does.
			const put = IDBObjectStore.prototype.put;
			IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
				if (this.transaction.db.name === 'feybon-vault' && localStorage.getItem('e2e-disk-full')) {
					localStorage.setItem('e2e-disk-full', 'refused');
					throw new DOMException('full', 'QuotaExceededError');
				}
				return put.apply(this, args);
			};
		});
		await deleteNewVaultDeck(page, 'Full disk deck', 'stay gone', { inWindow: true, stopped: true });
		await page.evaluate(() => localStorage.setItem('e2e-disk-full', 'yes'));
		await page.clock.runFor(8000);
		await expect.poll(() => page.evaluate(() => localStorage.getItem('e2e-disk-full'))).toBe('refused');
		await staysDeletedAfterReload(page, 'Full disk deck', () => page.evaluate(() => localStorage.removeItem('e2e-disk-full')));
	});

	test('a tab closed while the deck is on its way to the Trash: it does not come back, and the next visit finishes the delete', async ({ page }) => {
		await deleteNewVaultDeck(page, 'Closed tab deck', 'stay gone', { inWindow: true, stopped: true });
		await holdVaultLock(page);
		await page.clock.runFor(8000);
		await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).pending?.some((l) => l.name === 'feybon-vault'))).toBe(true);
		await staysDeletedAfterReload(page, 'Closed tab deck'); // the reload ends the page with its move still waiting
	});

	// The row stays while the files move, so another tab's Restore can land then: it waits for the move, and takes the deck
	// from the Trash. A third tab hears both and must keep the deck too.
	test('another tab restores a deck while its files move to the Trash: it is back in every tab, and after a reload', async ({ page, context }) => {
		test.setTimeout(TWO_TAB_TEST_BUDGET);
		const other = await context.newPage();
		const third = await context.newPage();
		// Before the delete: a tab that starts after the window's end purges the deck itself.
		await step('open the Studio in three tabs', async () => {
			await decksInVault(page);
			await gotoStudio(page);
			await Promise.all([gotoStudio(other), gotoStudio(third)]);
		});
		await step('delete a deck in the first tab', () => deleteAnotherVaultDeck(page, 'Shared deck', 'keep me', { inWindow: true }));
		const [id] = await stagedIds(page);
		// A tab that heard of the new deck while its text was on its way saves it as well. Held up by the lock below, that would hold
		// up the tab's own Restore.
		await expect.poll(() => page.evaluate(async (name) => Object.values(await navigator.locks.query()).flat().some((l) => l.name === name), `feybon-deck-doc:${id}`)).toBe(false);
		await holdVaultLock(page);
		await step('open Deleted in the second tab', async () => {
			await openDeletedFromSwitcher(other);
			await expect(deletedRow(other, 'Shared deck')).toHaveCount(1);
		});
		const waitsFor = (name: string) => page.evaluate(async (name) => (await navigator.locks.query()).pending?.some((l) => l.name === name), name);
		// The window ends, in real time (a stopped clock would stop every tab): the first tab claims the delete, then its move
		// waits on the lock.
		await expect.poll(() => page.evaluate(() => localStorage.getItem('feybon-studio-staged-deletes')), { timeout: 30_000 }).toContain('"moving":1');
		await deletedRow(other, 'Shared deck').getByRole('button', { name: 'Restore “Shared deck”' }).click();
		await expect.poll(() => waitsFor(`feybon-deck-move:${id}`), { message: 'the Restore waits behind the move' }).toBe(true);
		await page.evaluate(() => (window as unknown as { letGo: () => void }).letGo());
		await expect.poll(() => stagedIds(page)).toEqual([]);
		await expect.poll(() => liveVaultRecord(other, `Decks/${id}.md`), { timeout: 30_000 }).toBeTruthy();
		await closeSheet(other);
		for (const [name, p] of Object.entries({ first: page, second: other, third })) {
			await step(`the ${name} tab lists it with its text`, async () => {
				await deckSwitcher(p).click();
				await p.getByRole('menuitem').filter({ hasText: 'Shared deck' }).first().click();
				await expect.poll(() => deckEditorText(p)).toContain('keep me');
			});
		}
		await step('and after a reload', async () => {
			await third.reload();
			await expect.poll(() => deckEditorText(third)).toContain('keep me');
			expect(await deckInTrash(third)).toBe(false);
		});
	});

	test('a browser with no room to remember a delete keeps the deck and says so', async ({ page }) => {
		await decksInVault(page);
		await gotoStudio(page);
		await deckSwitcher(page).click();
		await expect(page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' }).first()).toBeVisible();
		await page.evaluate(() => {
			const set = Storage.prototype.setItem;
			Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
				if (k === 'feybon-studio-staged-deletes') throw new DOMException('full', 'QuotaExceededError');
				set.call(this, k, v);
			};
		});
		await raisesNotice(page, "Couldn't delete “Q3 Board Review”: this browser's storage is full.", () => page.locator('button[aria-label="Delete Q3 Board Review"]').dispatchEvent('click'));
		await expect(page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' }).first()).toBeVisible();
	});

	test('another tab lists a delete at once, and its Restore brings the deck back in the tab that deleted it', async ({ page, context }) => {
		test.setTimeout(TWO_TAB_TEST_BUDGET);
		const other = await context.newPage();
		await step('open the Studio in the first tab', async () => {
			await decksInVault(page);
			await gotoStudio(page);
		});
		await step('open the Studio in the second tab', () => gotoStudio(other));
		await step('open Deleted in the second tab', () => openDeletedFromSwitcher(other));
		const row = deletedRow(other, 'Two tab deck');
		await step('delete a new deck in the first tab: the second lists it at once', async () => {
			// The first tab boots again here, as it always has: the run that showed an older name came through this reload.
			await deleteNewVaultDeck(page, 'Two tab deck', 'seen', { inWindow: true, stopped: true });
			await expect(row).toContainText(/Deck · Deleted just now · 7 days left/);
			await expect(row).toHaveAttribute('data-staged', '');
		});
		// Restored in the other tab while the first still runs its Undo window: the window's end then finds nothing staged.
		await step('restore it in the second tab', async () => {
			await row.getByRole('button', { name: 'Restore “Two tab deck”' }).click();
			await expectNotice(other, 'Restored “Two tab deck”');
			await expect(row).toHaveCount(0);
		});
		await step('the first tab lists it again once its window ends', async () => {
			await page.clock.runFor(8000); // the first tab's purge timer fires, and finds nothing staged
			await page.clock.resume(); // flaky-ok: time runs again after the stopped window; every step after waits on a signal
			await deckSwitcher(page).click();
			await expect(page.getByRole('menuitem').filter({ hasText: 'Two tab deck' }).first()).toBeVisible();
			expect(await stagedIds(page)).toEqual([]);
		});
	});

	test('a deck this tab lost from its shelf, named from an older copy, shows its current name again', async ({ page }) => {
		const warnings: string[] = [];
		page.on('console', (m) => {
			if (m.type() === 'warning') warnings.push(m.text());
		});
		await decksInVault(page);
		await gotoStudio(page);
		await deckSwitcher(page).click();
		await raisesNotice(page, 'New deck created', () => page.getByRole('menuitem', { name: 'New deck' }).click());
		await appendToEditor(page, '# Heal deck\n\n- current');
		await expect.poll(() => newDeckInVault(page), { timeout: 60_000 }).toBe(true);
		// Another deck open, so the switcher names this one from its stored record, not from the editor.
		await deckSwitcher(page).click();
		await page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' }).first().click();
		await expect.poll(() => deckEditorText(page)).toContain('Q3');
		// What tab A had at studio-deleted:361: the deck's text gone from its built shelf, and the record from an older copy.
		await page.evaluate(() => {
			const titles = JSON.parse(localStorage.getItem('feybon-studio-list-titles') ?? '{}') as Record<string, [number, string, ...unknown[]]>;
			const id = Object.keys(titles).find((k) => titles[k][1] === 'Heal deck');
			if (!id) throw new Error('no record for the new deck');
			titles[id] = [titles[id][0] - 1, 'Heal dec'];
			localStorage.setItem('feybon-studio-list-titles', JSON.stringify(titles));
			(window as unknown as { __feybonDropFromShelf: (id: string) => void }).__feybonDropFromShelf(id);
			window.dispatchEvent(new CustomEvent('feybon:deck-list', { detail: {} }));
		});
		await deckSwitcher(page).click();
		await expect(page.getByRole('menuitem').filter({ hasText: 'Heal deck' }).first()).toBeVisible();
		await closeMenu(page);
		expect(warnings.filter((w) => w.includes('was missing from the shelf; read again (last drop: e2e hook'))).toHaveLength(1);
	});

	// The owner's pick "2A": a built-in never edited has no file in the vault, so its delete used to leave nothing in the
	// Trash. Its text goes there now, and Restore brings it back like any deck.
	test('a deleted built-in deck waits in Deleted past its Undo window, and Restore brings it back', async ({ page }) => {
		await decksInVault(page);
		await deleteQ3WithClockStopped(page);

		await openDeletedFromSwitcher(page);
		await expect(deletedRow(page, 'Q3 Board Review')).toContainText(/Deck · Deleted just now · 7 days left/);
		await expect(deletedRow(page, 'Q3 Board Review')).toHaveAttribute('data-staged', '');
		await page.clock.runFor(8000);
		await page.clock.resume(); // flaky-ok: time runs again after the stopped window; every step after waits on a signal
		// The window ended: the built-in's text is in the vault's Trash, and its row is still there.
		await expect.poll(() => trashPaths(page), { timeout: 30_000 }).toContain('Decks/q3-board.md');
		await closeSheet(page);
		await openDeletedFromSwitcher(page);
		const row = deletedRow(page, 'Q3 Board Review');
		await row.getByRole('button', { name: 'Restore “Q3 Board Review”' }).click();
		await expectNotice(page, 'Restored “Q3 Board Review”');
		await expect(row).toHaveCount(0);
		await closeSheet(page);

		await deckSwitcher(page).click();
		await page.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' }).first().click();
		await expect.poll(() => deckEditorText(page)).toContain('Ahead of plan on revenue');
		expect(await trashPaths(page)).toEqual([]);
	});

	// A first visit on an iPhone read the vault for over 35 s in the iOS Simulator (#4457): a built-in deleted then was left
	// out of Deleted, and its purge, run before the shelf knew the vault would take its text, ended it for good. Holding
	// back the vault engine's code (deck-vault, which the first read builds on) makes that read slow here.
	test('a built-in deleted before the vault is first read is in Deleted at once, and its text reaches the Trash', async ({ page }) => {
		await decksInVault(page);
		const held: Route[] = [];
		await page.route(/\/_astro\/deck-vault\.[^/]+\.js$/, (route) => {
			held.push(route);
		});
		await deleteQ3WithClockStopped(page);
		expect(held.length).toBeGreaterThan(0); // the first read is still out

		await openDeletedFromSwitcher(page);
		await expect(deletedRow(page, 'Q3 Board Review')).toHaveAttribute('data-staged', '');
		await page.clock.runFor(8000); // the Undo window ends while the vault is still unread
		await page.clock.resume(); // flaky-ok: time runs again after the stopped window; every step after waits on a signal
		await expect(deletedRow(page, 'Q3 Board Review')).toBeVisible();

		for (const r of held.splice(0)) await r.continue();
		await page.unroute(/\/_astro\/deck-vault\.[^/]+\.js$/);
		await expect.poll(() => trashPaths(page), { timeout: 30_000 }).toContain('Decks/q3-board.md');
		await expect(deletedRow(page, 'Q3 Board Review')).toBeVisible();
	});
});

// #4757: a delete is final only once its notice's time is over, and that time starts when the notice can be seen. The deck's
// half is in notices-render.spec.ts; this is the Library's. The notice is held unseen by a style for 20 s.
test.describe('with notices drawn', () => {
	test.use({ storageState: RENDER_NOTICES });

	test('a Library delete whose notice shows late can still be undone', async ({ page }) => {
		await openLibraryForPhotos(page);
		await step('add a photo', () => addPhoto(page, 'late-notice-photo'));
		const card = page.locator('[data-media-card="late-notice-photo"]');
		await expect(card).toHaveCount(1);
		const veil = await page.addStyleTag({ content: '[data-sonner-toast] { opacity: 0 !important; }' });
		await card.getByRole('button', { name: 'Delete late-notice-photo' }).click();
		await expect(card).toHaveCount(0);
		await page.clock.runFor(20_000);
		await veil.evaluate((el) => (el as HTMLElement).remove());
		await page.locator('[data-sonner-toast]').filter({ hasText: 'Deleted late-notice-photo.' }).getByRole('button', { name: 'Undo', exact: true }).click();
		await expect(card, 'Undo brought the photo back').toHaveCount(1);
		await page.clock.runFor(10_000);
		await expect(card, 'and it stays').toHaveCount(1);
	});
});
