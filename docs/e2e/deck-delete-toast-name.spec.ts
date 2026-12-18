import type { Page } from '@playwright/test';
import { expect, expectNotice, gotoStudio, setEditorContent, test } from './studio-fixture';

// Deleting the deck you have open says its name as the switcher shows it (#4210, design/editorial.md §Studio buttons
// that commit). The open deck's title comes from its text as you type; the stored list catches up only when you leave
// it, so a toast built from the list said "Untitled deck" for a deck the switcher called "Doomed deck" (Studio watch,
// #4219 studio-smoke run 49381112241).

/** The header's deck switcher, whatever the open deck is called. */
const switcher = (page: Page) => page.locator('header').getByRole('button', { name: /slides?$|deck|You tell the story/ }).first();

test('deleting the open deck names it as the switcher does @crosswidth', async ({ page }) => {
	await gotoStudio(page);
	await switcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expectNotice(page, 'New deck created');
	await setEditorContent(page, '# Doomed deck\n\nSoon gone.\n');
	await switcher(page).click();
	const row = page.getByRole('menuitem').filter({ hasText: /Doomed deck/ }).first();
	await expect(row, 'the switcher already calls it Doomed deck').toBeVisible();
	await row.hover();
	await row.getByRole('button', { name: /^Delete / }).click();
	expect((await expectNotice(page, /^Deleted/)).message).toBe('Deleted “Doomed deck”.');
});
