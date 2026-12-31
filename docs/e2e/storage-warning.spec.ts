// @critical: type and keep the text
import type { Page } from '@playwright/test';
import { expect, expectNotice, gotoStudio, noNotice, pressNotice, setEditorContent, test, waitForStudioPaint } from './studio-fixture';

// THE STORAGE WARNING (components/studio/storage-durability.ts, #3782 B1). When the browser refuses to keep the
// Studio's storage, a person with decks of their own is told once, with a one-tap backup. Its notice is logged like
// every other (e2e/notices.ts), so this file reads the log and presses Back up there.
//
// persist() is stubbed to refuse: headless Chromium and WebKit refuse it anyway, but Firefox waits on a permission
// prompt no headless run answers, so the answer is fixed here rather than left to the engine (HARD RULE #32).

const MESSAGE = 'This browser may clear your decks when space runs low.';
// Counts each ask and each refusal event. A "says nothing" check waits for the ask, then one task turn: the event
// fires in the ask's own promise chain, so after that turn a count of zero is final, not just not yet.
const refuse = () => {
	const w = window as unknown as { __persistAsks: number; __refusals: number };
	w.__persistAsks = 0;
	w.__refusals = 0;
	window.addEventListener('feybon:storage-refused', () => w.__refusals++);
	if (navigator.storage)
		navigator.storage.persist = async () => {
			w.__persistAsks++;
			return false;
		};
};
const asks = (page: Page) => page.evaluate(() => (window as unknown as { __persistAsks: number }).__persistAsks);
async function saidNothing(page: Page): Promise<void> {
	await expect.poll(() => asks(page)).toBe(1);
	await page.evaluate(() => new Promise((r) => setTimeout(r, 0))); // flaky-ok: one task turn, not a duration; the refusal event fires in the ask's promise chain, which ends first
	expect(await page.evaluate(() => (window as unknown as { __refusals: number }).__refusals)).toBe(0);
	expect(await noNotice(page, MESSAGE)).toBe(true);
}

test('@smoke a refused browser warns a person with an edited deck once, and Back up opens Workspace', async ({ page }) => {
	await page.addInitScript(refuse);
	await gotoStudio(page);
	// The welcome deck is not the person's own yet, so the boot ask stays quiet.
	await saidNothing(page);

	await setEditorContent(page, '# My deck\n\nMy own words.\n');
	await page.reload();
	await expectNotice(page, MESSAGE);
	await pressNotice(page, MESSAGE, 'Back up');
	await expect(page.getByRole('dialog')).toBeVisible();

	// Once ever: the next visit says nothing.
	await page.reload();
	await waitForStudioPaint(page);
	await saidNothing(page);
});

test('@smoke a new empty deck is nothing to lose: a reload does not warn', async ({ page }) => {
	await page.addInitScript(refuse);
	await gotoStudio(page);
	await saidNothing(page);
	// An empty deck stores '' as its text; that is not the person's work yet.
	await page.evaluate(() => {
		const index = JSON.parse(localStorage.getItem('feybon-studio-deck-index') || '[]');
		index.push({ id: 'deck-empty-e2e', title: 'Untitled deck', builtin: false });
		localStorage.setItem('feybon-studio-deck-index', JSON.stringify(index));
		localStorage.setItem('feybon-studio-src-deck-empty-e2e', JSON.stringify(''));
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'deck-empty-e2e', slideIndex: 0 }));
	});
	await page.reload();
	await saidNothing(page);
});
