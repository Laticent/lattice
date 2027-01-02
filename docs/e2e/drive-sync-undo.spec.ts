// @critical: Google Drive sync
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { fakeDrive } from '../src/lib/vault/fake-drive.test-helper';
import { CADENCE, closeLibrary, connect, deckText, ID, secondDevice, seedDeck, stubGoogle, test, type } from './drive-fixture';
import { deckSwitcher, expectNotice, pressNotice } from './studio-fixture';
import { vaultRecords } from './vault-index';

// AN UNDO WHILE ANOTHER DEVICE DELETES THE SAME DECK (the #4203 review's P2, docs/src/lib/drive-sync/README.md §Deletes),
// on the real Studio over the fake Drive (drive-sync.spec.ts says how two contexts are two devices). Device A deletes the
// deck and holds its Undo; device B deletes it too, and A's next pull sends A's copy of its files to A's Trash. Then A
// presses Undo.
//
// A's Undo window is a 6 s notice plus a 1 s purge timer, shorter than B's own delete takes to reach Drive. So A runs on
// Playwright's clock, PAUSED from its delete to its Undo: no timer of A's moves while B deletes in real time, and A's pull
// is stepped on, 200 ms at a time, until A's vault holds the deck in its Trash. That is a signal, never a wait (#32).
// Two real devices and a real Drive are UNVERIFIED (HARD RULE #23).

test.describe.configure({ timeout: 480_000 });
// Device A, the one under test, at desktop size on every engine: the flow reaches Version history from the desktop layout.
test.use({ helperDesktop: true });

const DECK_MD = `Decks/${ID}.md`;
/** A's paused time, spent 200 ms at a time until `done` holds. One budget for the whole hold, kept well inside the 7 s
 *  before A's purge timer, so the Undo is still open when the test presses it. */
function pausedSteps(page: Page) {
	let spent = 0;
	return async (done: () => Promise<boolean>) => {
		while (!(await done())) {
			if (spent >= 5_000) return false;
			await page.clock.runFor(200);
			spent += 200;
		}
		return true;
	};
}
const deckMdOnDrive = (drive: ReturnType<typeof fakeDrive>) =>
	new TextDecoder().decode(drive.files().find((f) => f.path === `Feybon/${DECK_MD}` && !f.trashed)?.bytes ?? new Uint8Array());
const trashed = async (page: Page) => (await vaultRecords(page)).filter((e) => e.purgeAt !== undefined).map((e) => e.path);
/** End the deck's 7 days in the Trash, as the vault's Trash sweep does (lib/vault/core.ts, THE TRASH): each of its
 *  tombstones loses `purgeAt`, so nothing can restore it; the bytes it held are left for the next scan's orphan sweep.
 *  Under the vault's lock, as the sweep runs. Not through Deleted: there a deck inside its Undo window is the stage's
 *  row, and its Delete now ends the window (#4457), which is a delete for good, not an emptied Trash. */
const sweepDeckFromTrash = (page: Page) =>
	page.evaluate(
		(id) =>
			navigator.locks.request('feybon-vault', { mode: 'exclusive' }, async () => {
				const db: IDBDatabase = await new Promise((res, rej) => {
					const r = indexedDB.open('feybon-vault');
					r.onsuccess = () => res(r.result);
					r.onerror = () => rej(r.error);
				});
				try {
					await new Promise<void>((res, rej) => {
						const tx = db.transaction('entries', 'readwrite');
						const store = tx.objectStore('entries');
						const q = store.getAll();
						q.onsuccess = () => {
							for (const rec of q.result as { path: string; purgeAt?: number }[]) {
								if (rec.purgeAt === undefined || !rec.path.includes(id)) continue;
								const { purgeAt: _gone, ...swept } = rec;
								store.put(swept);
							}
						};
						tx.oncomplete = () => res();
						tx.onerror = () => rej(tx.error);
					});
				} finally {
					db.close();
				}
			}),
		ID,
	);

/** A saves a version, deletes the deck and holds its Undo; B, which has the deck, deletes it too; A's pull takes its files
 *  to A's Trash. Returns with A's clock paused and the Undo still open. */
async function deleteOnBothWhileAHoldsUndo(devices: { a: import('@playwright/test').BrowserContext; b: import('@playwright/test').BrowserContext }) {
	const drive = fakeDrive();
	await stubGoogle(devices.a, drive, undefined, 'a');
	await stubGoogle(devices.b, drive, undefined, 'b');
	const live = (path: string) => drive.files().some((f) => f.path === `Feybon/${path}` && !f.trashed);

	const a = await devices.a.newPage();
	await a.clock.install(); // time runs as usual until the delete below pauses it
	await seedDeck(a);
	await connect(a, true);
	await closeLibrary(a);
	await expect.poll(() => live(DECK_MD), CADENCE).toBe(true);
	await a.getByRole('button', { name: 'Version history' }).click();
	await a.getByRole('button', { name: 'Save a version' }).click();
	await expectNotice(a, 'Version saved');
	await a.keyboard.press('Escape');

	const b = await secondDevice(devices);

	// A's time stands still from just before its delete to its Undo. Paused BEFORE the delete, a few seconds ahead so the
	// target is never in the past however slow the runner, and the delete's purge timer counts from the frozen time.
	await a.clock.pauseAt((await a.evaluate(() => Date.now())) + 3_000);
	const step = pausedSteps(a);
	await deckSwitcher(a).click();
	await a.locator('button[aria-label="Delete Synced deck"]').dispatchEvent('click');
	await expectNotice(a, /^Deleted “Synced deck”/);
	if (await a.getByRole('menu').count()) await a.keyboard.press('Escape');
	// The delete moves A to the next deck partly on timers and frames, which the paused clock holds: let that switch
	// finish (the editor shows another deck), as it does within moments for a person, before anything else happens.
	expect(await step(async () => !((await deckText(a)) ?? '- first line').includes('- first line'))).toBe(true);

	// B deletes the same deck; its Undo window ends in real time and its tombstone reaches Drive.
	await deckSwitcher(b).click();
	await b.locator('button[aria-label="Delete Synced deck"]').dispatchEvent('click');
	await expectNotice(b, /^Deleted “Synced deck”/);
	if (await b.getByRole('menu').count()) await b.keyboard.press('Escape');
	await expect.poll(() => live(`.feybon/deleted/${ID}.json`), CADENCE).toBe(true);

	// A pulls (focus polls at once), its paused time stepped on until its vault holds the deck in the Trash.
	await a.evaluate(() => window.dispatchEvent(new Event('focus')));
	expect(await step(async () => (await trashed(a)).includes(DECK_MD)), 'A pulled B’s delete while its Undo was open').toBe(true);
	return { a, b, drive, live };
}

test.describe('an Undo while another device deletes the same deck @crosswidth @webkit-phone @gecko', () => {
	test('brings the deck back whole: its text, its versions, nothing left in Deleted, and a new edit syncs', async ({ devices }) => {
		const { a, drive } = await deleteOnBothWhileAHoldsUndo(devices);
		await pressNotice(a, /^Deleted “Synced deck”/, 'Undo');
		await a.clock.resume(); // flaky-ok: the hold ends with the Undo; every later step waits on a signal, none on the paused clock

		await expect.poll(() => deckText(a), CADENCE).toContain('- first line');
		await expect.poll(() => trashed(a), CADENCE).not.toContain(DECK_MD); // its files came back from the Trash
		await a.getByRole('button', { name: 'Version history' }).click();
		await expect(a.getByText('Saved version')).toHaveCount(1);
		await a.keyboard.press('Escape');
		await deckSwitcher(a).click();
		await a.getByRole('menuitem', { name: 'Deleted', exact: true }).click();
		await expect(a.getByText('Nothing deleted')).toBeVisible();
		await a.keyboard.press('Escape');

		await type(a, '\n- after the Undo');
		await expect.poll(() => deckMdOnDrive(drive), CADENCE).toContain('- after the Undo');
		expect(drive.transportErrors).toEqual([]);
	});

	test('when this browser’s Trash no longer holds the files, it says the deck is back as a new copy, and it syncs', async ({ devices }) => {
		const { a, drive } = await deleteOnBothWhileAHoldsUndo(devices);
		// The Trash's 7 days end before the Undo, as the sweep ends them (`sweepDeckFromTrash` says why not Delete now).
		expect(await trashed(a)).toContain(DECK_MD);
		await sweepDeckFromTrash(a);
		expect((await trashed(a)).filter((p) => p.includes(ID))).toEqual([]);

		await pressNotice(a, /^Deleted “Synced deck”\./, 'Undo');
		await a.clock.resume(); // flaky-ok: the hold ends with the Undo; every later step waits on a signal, none on the paused clock
		await expectNotice(a, '“Synced deck” is back as a new copy.', CADENCE);
		await expect.poll(() => deckText(a), CADENCE).toContain('- first line');
		await type(a, '\n- after the Undo');
		await expect.poll(() => deckMdOnDrive(drive), CADENCE).toContain('- after the Undo');
	});
});
