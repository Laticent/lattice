import { expect, gotoStudio, setEditorContent, test, waitForStudioPaint } from './studio-fixture';

// ⌘K FINDS A DECK BY WHAT IS IN IT (S3 of the search-engine plan, #4118; lib/deck-search-host.ts).
// "trials leak" is a heading inside the built-in Q3 Board Review deck and in no deck's title, so before deck search the
// palette's title filter showed no deck row for it. The index lives in a worker and is saved in IndexedDB
// `lattice-deck-search`; search survives a reload, and an edit to the open deck reaches it on the next ⌘K open.
//
// NO RACE (HARD RULE #32): every wait is on the row or the saved record appearing, never on a clock.

const deckRow = (page: import('@playwright/test').Page, title: string) => page.getByRole('option').filter({ hasText: title });

async function openPalette(page: import('@playwright/test').Page, query: string) {
	await page.keyboard.press('ControlOrMeta+k');
	const search = page.getByPlaceholder('Search or run a command…');
	await search.fill(query);
	return search;
}

const savedStamps = (page: import('@playwright/test').Page) =>
	page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				const req = indexedDB.open('lattice-deck-search');
				req.onupgradeneeded = () => req.result.createObjectStore('index');
				req.onsuccess = () => {
					const db = req.result;
					const get = db.transaction('index').objectStore('index').get('decks');
					get.onsuccess = () => {
						resolve(Array.isArray(get.result?.stamps) ? get.result.stamps.length : 0);
						db.close();
					};
					get.onerror = () => resolve(0);
				};
				req.onerror = () => resolve(0);
			}),
	);

test('@crosswidth @webkit-phone @gecko ⌘K finds a deck by a heading inside it, after a reload, and after an edit', async ({ page }) => {
	test.setTimeout(120_000);
	await gotoStudio(page);

	await openPalette(page, 'trials leak');
	const q3 = deckRow(page, 'Q3 Board Review');
	await expect(q3).toBeVisible({ timeout: 30_000 });
	await expect(q3).toContainText('Activation is where trials leak.');
	await page.keyboard.press('Escape');

	// Saved, and found again after a reload. This proves the record lands and search survives a reload; that the reload
	// RESTORES the saved index instead of rebuilding it is the unit test's (deck-search.test.ts), since a rebuild would
	// also find the row here.
	await expect.poll(() => savedStamps(page), { timeout: 30_000 }).toBeGreaterThan(1);
	await page.reload();
	await waitForStudioPaint(page); // `reload` returns at the load event, before the Studio hydrates (F3)
	await openPalette(page, 'trials leak');
	await expect(deckRow(page, 'Q3 Board Review')).toBeVisible({ timeout: 30_000 });
	await page.keyboard.press('Escape');

	// An edit to the open deck reaches the index on the next open.
	const width = page.viewportSize()?.width;
	if (width !== undefined && width <= 699) {
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await expect(page.getByLabel('Deck source')).toBeVisible();
	}
	await setEditorContent(page, '# Harbor offsite\n\n---\n\n## Kayak safety briefing\n\nLife vests for everyone.\n');
	await openPalette(page, 'kayak safety');
	const edited = deckRow(page, 'Harbor offsite');
	await expect(edited).toBeVisible({ timeout: 30_000 });
	await expect(edited).toContainText('Kayak safety briefing');
});
