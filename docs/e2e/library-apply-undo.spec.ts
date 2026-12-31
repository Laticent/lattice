// @critical: deck and slide settings
import type { Page } from '@playwright/test';
import { CHROME, expect, expectNotice, gotoStudio, notices, persistedSource, pressNotice, setEditorContent, test } from './studio-fixture';

// EVERY LIVE CHANGE HAS UNDO ON ITS TOAST (design/editorial.md §Studio buttons that commit; the audit's fix 3,
// engineering/decisions/2026-12-14-studio-action-semantics.md). The Library's Apply on a saved finish used to raise three
// toasts, none of them the one the author read with Undo, and Apply on a saved theme raised a plain one: the palette is
// the Studio's own setting, so Filo's Undo never reached it. Now each Apply raises one toast, named for what it applied,
// with Undo.

const DECK = ['---', 'palette: indaco', '---', '', '# One', '', 'A slide.', ''].join('\n');

async function saveInFoundry(page: Page, tab: 'Finish' | 'Palette', label: string) {
	await page.getByRole('button', { name: CHROME.workspaceLauncher }).click();
	await page.getByRole('menuitem', { name: /Foundry/ }).click();
	await page.getByRole('button', { name: tab, exact: true }).click();
	await page.getByRole('textbox', { name: new RegExp(`${tab} name`, 'i') }).fill(label);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expectNotice(page, new RegExp(`^Saved ["“]${label}["”]`, 'i'));
	await page.getByRole('button', { name: /Back to Compose/ }).click();
}

/** The Library card for a saved item, found by its Edit button. */
const card = (page: Page, label: string) => page.locator('div.rounded-xl', { has: page.getByRole('button', { name: `Edit ${label}`, exact: true }) });

test.describe('the Library Apply toast carries Undo', () => {
	test.beforeEach(async ({ page }) => {
		const width = page.viewportSize()?.width;
		test.skip(width !== undefined && width < 1100, 'the docked Library button is a desktop control');
	});

	test('@crosswidth @gecko @webkit-tablet Apply on a saved finish: one toast, and its Undo takes the finish back off', async ({ page }) => {
		test.slow();
		await gotoStudio(page);
		await setEditorContent(page, DECK);
		await saveInFoundry(page, 'Finish', 'Undo Wash');
		await page.getByRole('button', { name: CHROME.library }).click();
		const before = (await notices(page)).length;
		await card(page, 'Undo Wash').getByRole('button', { name: 'Apply', exact: true }).click();
		await expect.poll(() => persistedSource(page)).toContain('finish: finish-undo-wash');
		const raised = (await notices(page)).slice(before).map((n) => n.message);
		expect(raised).toEqual(['Applied Undo Wash.']);
		await pressNotice(page, 'Applied Undo Wash.', 'Undo');
		await expect.poll(() => persistedSource(page)).not.toContain('finish-undo-wash');
	});

	test('@crosswidth @gecko @webkit-tablet Apply on a saved theme: its Undo puts the previous theme back', async ({ page }) => {
		test.slow();
		await gotoStudio(page);
		await setEditorContent(page, DECK);
		const palette = () => page.evaluate(() => localStorage.getItem('feybon-studio-palette'));
		// The palette in use before, as the page draws it (storage holds nothing until a palette is picked).
		const was = await page.evaluate(() => document.documentElement.getAttribute('data-palette'));
		expect(was).toBeTruthy();
		await saveInFoundry(page, 'Palette', 'undotide');
		await page.getByRole('button', { name: CHROME.library }).click();
		await card(page, 'Undotide').getByRole('button', { name: 'Apply', exact: true }).click();
		await expect.poll(palette).toBe('undotide');
		await pressNotice(page, 'Applied Undotide.', 'Undo');
		await expect.poll(palette).toBe(was);
	});
});
