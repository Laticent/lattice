// @critical: security and privacy
import { expect, test } from '@playwright/test';

// The privacy page is reachable from the email form and from each hand-built footer. Followed from the keyboard: the
// home page can still grow while it loads, and a link that moves mid-click gets no click.
test('@crosswidth @gecko @webkit-phone @webkit-tablet the email form links to the section that says what it sends', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'Where your address goes' }).press('Enter');
	await expect(page).toHaveURL(/\/privacy\/#the-email-list$/);
	await expect(page.getByRole('heading', { name: 'The email list' })).toBeInViewport();
});

for (const from of ['/', '/features/', '/comparison/', '/libraries/', '/plugins/']) {
	test(`@crosswidth @gecko @webkit-phone the footer of ${from} links to the privacy page`, async ({ page }) => {
		await page.goto(from);
		await page.locator('footer.foot').getByRole('link', { name: 'Privacy', exact: true }).press('Enter');
		await expect(page).toHaveURL(/\/privacy\/$/);
		await expect(page.getByRole('heading', { level: 1 })).toContainText('Privacy');
	});
}
