import type { Page } from '@playwright/test';
import { deckSwitcher, expect, expectNotice, gotoStudio, test } from './studio-fixture';

// ENTER RUNS THE BEST MATCH, WHICHEVER GROUP IT IS IN (#4806). Typing "New deck" and pressing Enter started the lesson
// "How do I start a new deck?", because cmdk never moved a group and Learn is written above Switch deck. The rules for
// every group are in palette-group-order.test.tsx; here, real keys in each engine, in the bar and in the phone's sheet.
//
// The order is settled in the same render as the letter that caused it, so there is nothing to wait for (HARD RULE #32):
// the assertions wait for the row Enter would run, and then press it.

const field = (page: Page) => page.getByPlaceholder('Search or run a command…');
const chosen = (page: Page) => page.locator('[cmdk-item][data-selected="true"]');
const topRow = (page: Page) => page.locator('[cmdk-item]').first();

test.beforeEach(async ({ page }) => {
	await gotoStudio(page);
	await page.keyboard.press('ControlOrMeta+k');
	await expect(field(page)).toBeVisible();
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko "New deck" and Enter makes a new deck, not a lesson', async ({ page }) => {
	await field(page).pressSequentially('New deck');
	await expect(chosen(page)).toHaveText(/^New deck/);
	await expect(topRow(page)).toHaveText(/^New deck/);
	await page.keyboard.press('Enter');
	await expect(field(page)).toBeHidden();
	await expectNotice(page, 'New deck created');
});

// The deck index answers after each letter, and its answer puts a fresh row in the old one's place. The chosen row has to
// survive that, or Enter has nothing to run.
test('@crosswidth @webkit-phone @webkit-tablet @gecko a deck typed by its title is still chosen once the deck index answers, and Enter opens it', async ({ page }) => {
	await field(page).pressSequentially('Q3 Board Review');
	const hit = page.locator('[data-deck-hit]', { has: page.getByText('Q3 Board Review', { exact: true }) });
	await expect(hit).toBeVisible();
	await expect(hit).toHaveAttribute('data-selected', 'true');
	// Both read at once: an answer to an earlier letter can still be replaced by the last one.
	const same = () => page.evaluate(() => document.querySelector('[cmdk-input]')?.getAttribute('aria-activedescendant') === document.querySelector('[data-deck-hit][data-selected="true"]')?.id);
	await expect.poll(same, 'a screen reader is told of the same row').toBe(true);
	await page.keyboard.press('Enter');
	await expect(field(page)).toBeHidden();
	await expect(deckSwitcher(page)).toContainText('Q3 Board Review');
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko the list is back in its own order once the search is cleared', async ({ page }) => {
	const groups = () => page.locator('[cmdk-group]:visible [cmdk-group-heading]').allTextContents();
	const written = await groups();
	expect(written.length).toBeGreaterThan(2);
	await field(page).pressSequentially('onyx');
	await expect(chosen(page)).toHaveText(/^onyx/i);
	await field(page).fill('');
	await expect.poll(groups).toEqual(written);
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko the chosen row is on top and in view, after an arrow key and after a deck is found by its content', async ({ page }) => {
	const onTop = () => page.evaluate(() => {
		const top = document.querySelector('[cmdk-item]');
		return { scrolled: document.querySelector('[cmdk-list]')?.scrollTop, chosen: top?.getAttribute('data-selected'), named: document.querySelector('[cmdk-input]')?.getAttribute('aria-activedescendant') === top?.id };
	});
	const right = { scrolled: 0, chosen: 'true', named: true };
	for (const typed of ['a', 'o']) {
		await field(page).fill('');
		await page.keyboard.press('ArrowDown'); // cmdk scrolls back to the row this chose, and goes on naming it to a screen reader
		await field(page).pressSequentially(typed);
		await expect.poll(onTop, `after "${typed}"`).toEqual(right);
	}
	await field(page).fill('');
	await field(page).pressSequentially('churn');
	await expect(page.locator('[data-deck-hit]').first()).toBeAttached();
	expect(await onTop()).toEqual(right);
});
