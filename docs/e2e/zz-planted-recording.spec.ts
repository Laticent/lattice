// PROBE ONLY, never merges: one passing and one planted failing test, to show which artifacts the nightly keeps.
import { expect, test } from '@playwright/test';

test('planted pass', async ({ page }) => {
	await page.setContent('<h1>ok</h1>');
	await expect(page.locator('h1')).toHaveText('ok');
});

test('planted fail', async ({ page }) => {
	await page.setContent('<h1>ok</h1>');
	await expect(page.locator('h1')).toHaveText('nope', { timeout: 500 });
});
