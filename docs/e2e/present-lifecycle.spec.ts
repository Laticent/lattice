import type { Page } from '@playwright/test';
import { expect, gotoStudio, railButtons, setEditorContent, test } from './studio-fixture';

// ONE PRESENT LIFECYCLE, FROM EVERY DOOR (docs/src/components/studio/present/use-present-place.ts, #4277 rank 3).
//
// Present stays mounted across close and reopen and renders nothing while closed, so its place (the slide, the view,
// the page and the step) outlives a close. Each OPEN is what lands a showing on the slide being edited: the first one,
// and every reopen after the presenter moved somewhere else. This walks that cycle from each way a person opens
// Present: open on the editor's slide, move on, close, pick another slide in the editor, reopen, and land on it.

const DECK = ['---', 'theme: indaco', '---', '', '# Alpha', '', '---', '', '# Bravo', '', '---', '', '# Charlie', '', '---', '', '# Delta', ''].join('\n');

type Door = { name: string; width: number; open: (page: Page) => Promise<void> };

const DOORS: Door[] = [
	{ name: 'the toolbar Present button', width: 1440, open: (page) => page.getByRole('button', { name: 'Present', exact: true }).filter({ visible: true }).first().click() },
	{
		name: 'the command palette',
		width: 1440,
		open: async (page) => {
			await page.keyboard.press('ControlOrMeta+k');
			await page.getByPlaceholder('Search or run a command…').fill('Present');
			await page.getByRole('option', { name: 'Present', exact: true }).click();
		},
	},
	{
		name: 'the Share sheet',
		width: 1440,
		open: async (page) => {
			await page.getByRole('button', { name: 'Share', exact: true }).filter({ visible: true }).first().click();
			await page.getByRole('dialog').getByRole('button', { name: /Present link/ }).click();
		},
	},
	{
		name: 'the menu, where the toolbar has no room for Present',
		width: 720,
		open: async (page) => {
			await page.getByRole('button', { name: /^(Menu|More controls)$/ }).filter({ visible: true }).first().click();
			await page.getByRole('menuitem', { name: 'Present' }).click();
		},
	},
];

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Present' });
const at = (page: Page, n: number) => expect(dialog(page).getByText(`${n} / 4`, { exact: true })).toBeVisible({ timeout: 30_000 });

for (const door of DOORS) {
	test(`Present opens, closes and reopens on the editor's slide from ${door.name} @crosswidth @webkit-tablet @gecko`, async ({ page }, info) => {
		// `@crosswidth` keeps this on desktop beside the `@webkit-tablet` run; the phone width has its own test below.
		test.skip(info.project.name === 'mobile', 'the phone opens Present from its bar: the phone bar test');
		await page.setViewportSize({ width: door.width, height: 900 });
		await gotoStudio(page);
		await setEditorContent(page, DECK);
		await expect.poll(() => railButtons(page).count(), { timeout: 30_000 }).toBe(4);

		// First open: on the slide being edited.
		await railButtons(page).nth(2).click();
		await door.open(page);
		await at(page, 3);
		// Move on, then close. The place Present held is not where the next showing starts.
		await dialog(page).getByRole('button', { name: 'Next slide' }).first().click();
		await at(page, 4);
		await page.keyboard.press('Escape');
		await expect(dialog(page)).toBeHidden();

		// Reopen after editing another slide: on that slide.
		await railButtons(page).nth(1).click();
		await door.open(page);
		await at(page, 2);
		await page.keyboard.press('Escape');
		await expect(dialog(page)).toBeHidden();

		// Reopen on the same editor slide, after moving away inside Present: back on the editor's slide again.
		await door.open(page);
		await at(page, 2);
		await page.keyboard.press('End');
		await at(page, 4);
		await page.keyboard.press('Escape');
		await expect(dialog(page)).toBeHidden();
		await door.open(page);
		await at(page, 2);
	});
}

// The phone has no rail and no toolbar button: Present opens from the bar, on the slide the editor shows, and a reopen
// after moving inside Present starts there again. The editor is put on slide 2 first, so the open cannot pass by
// landing on the first slide.
test('Present opens, closes and reopens from the phone bar @webkit-phone', async ({ page }) => {
	await gotoStudio(page);
	// A phone shows one pane at a time and opens on the preview: write the deck at desktop width, as the cross-width specs
	// do, then go back to the phone's own size.
	const own = page.viewportSize();
	await page.setViewportSize({ width: 1440, height: 900 });
	await setEditorContent(page, DECK);
	await expect.poll(() => railButtons(page).count(), { timeout: 30_000 }).toBe(4);
	await railButtons(page).nth(1).click();
	if (own) await page.setViewportSize(own);
	const open = () => page.getByRole('button', { name: 'Present', exact: true }).filter({ visible: true }).first().click();
	await open();
	await at(page, 2);
	await dialog(page).getByRole('button', { name: 'Next slide' }).first().click();
	await at(page, 3);
	await dialog(page).getByRole('button', { name: 'Exit present' }).filter({ visible: true }).first().click();
	await expect(dialog(page)).toBeHidden();
	await open();
	await at(page, 2);
});
