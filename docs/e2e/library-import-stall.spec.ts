import type { Page } from '@playwright/test';
import { confirmPhotoFormat } from './photo-format';
import { CHROME, expect, expectNotice, gotoStudio, test } from './studio-fixture';

// A browser that stops answering while a photo is added (found on #4830: a phone stood at "Adding…" for five minutes).
// The person is told in words, the Library is free again, nothing is half saved, and the same photo goes in on a second try.
// On real engines, because the answer that never comes is the browser's own: a decode, and the lock a second tab holds.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGM8oaHBwMDAxMDAwMDAAAAN6gEcJJUQNAAAAABJRU5ErkJggg==', 'base64');
const ADDED = /Added 1 image to all decks/;

async function open(page: Page) {
	await gotoStudio(page);
	await page.getByRole('button', { name: CHROME.library }).click();
	await page.getByRole('tab', { name: 'Media', exact: true }).click();
}
async function add(page: Page) {
	await page.getByTestId('library-import-input').setInputFiles({ name: 'hero.png', mimeType: 'image/png', buffer: PNG });
	await confirmPhotoFormat(page, 'Keep original');
}
const saved = (page: Page) =>
	page.evaluate(async () => {
		const db: IDBDatabase = await new Promise((res, rej) => {
			const r = indexedDB.open('feybon-workbench');
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
		const rows: { kind: string; name: string }[] = await new Promise((res) => {
			const r = db.transaction('assets').objectStore('assets').getAll();
			r.onsuccess = () => res(r.result);
		});
		db.close();
		return rows.filter((x) => x.kind === 'image').map((x) => x.name);
	});

test.use({ viewport: { width: 1440, height: 900 } });

// `@gecko` runs on Chromium (`desktop`) and Firefox; a `@webkit-tablet` test leaves `desktop`, so it is one of its own.
for (const where of ['@gecko', '@webkit-tablet']) {
test(`a photo the browser never opens is let go in words, and goes in on a second try ${where}`, async ({ page }) => {
	await page.clock.install(); // before the page loads (engineering/testing.md, "a first clock call after load")
	await open(page);
	await page.evaluate(() => {
		const own = window.createImageBitmap;
		const w = window as unknown as { asked: number };
		w.asked = 0;
		window.createImageBitmap = (() => {
			w.asked++;
			return new Promise(() => {});
		}) as typeof window.createImageBitmap;
		(window as unknown as { answerAgain: () => void }).answerAgain = () => {
			window.createImageBitmap = own;
		};
	});
	await add(page);
	await expect(page.getByText('Adding…')).toBeVisible();
	await expect.poll(() => page.evaluate(() => (window as unknown as { asked: number }).asked), 'the dialog asked once, the import once').toBe(2);
	await page.clock.runFor(121_000);
	await expectNotice(page, /hero\.png was not added: the browser stopped answering while it opened the photo\. Try again\. If it happens again, reload the page first\./);
	await expect(page.getByText('Adding…')).toBeHidden();
	expect(await saved(page)).toEqual([]);

	await page.evaluate(() => (window as unknown as { answerAgain: () => void }).answerAgain());
	await add(page);
	await expectNotice(page, ADDED);
	expect(await saved(page)).toEqual(['hero']);
});

test(`a second tab that holds the Library is named, and the photo goes in once it is closed ${where}`, async ({ page, context }) => {
	// The clock is the whole context's: set before the second tab exists, since Firefox can lose it in a tab already open.
	await page.clock.install();
	const other = await context.newPage();
	await other.goto('/');
	await other.evaluate(
		() =>
			new Promise<void>((held) => {
				void navigator.locks.request('feybon-media-files', () => {
					held();
					return new Promise(() => {});
				});
			}),
	);
	await page.bringToFront();
	await open(page);
	await add(page);
	await expect(page.getByText('Adding…')).toBeVisible();
	const waiting = () => page.evaluate(async () => (await navigator.locks.query()).pending?.some((l) => l.name === 'feybon-media-files') ?? false);
	await expect.poll(waiting, 'the save waits for its turn').toBe(true);
	await page.clock.runFor(62_000);
	await expectNotice(page, /Can't add — another Feybon tab is busy with the Library and has not finished\. Close that tab, then try again\./);
	await expect(page.getByText('Adding…')).toBeHidden();

	await other.close();
	await expect.poll(waiting, 'the save given up has had its turn').toBe(false);
	expect(await saved(page), 'and did not land late').toEqual([]);
	await add(page);
	await expectNotice(page, ADDED);
	expect(await saved(page)).toEqual(['hero']);
});
}
