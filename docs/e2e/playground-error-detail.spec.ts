import { expect, type Page, test } from '@playwright/test';

// THE PHONE'S ERROR DETAIL OPENS ONLY WHEN ASKED (the 〰️ jank sweep, item 11). At 560 px or less the status line hides and
// a "!" badge opens the error in full. Its open state outlived the error, so the next error opened the detail by itself,
// over the deck. Real Chromium at 390 px, with a real failure: the curated gallery fetch answered 500, which the
// Playground reports as "Gallery unavailable." Failing arm: on main the third step finds the detail already open.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function pickGallery(page: Page, name: RegExp) {
	await page.getByRole('button', { name: 'Galleries' }).click();
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('button', { name }).first().click();
}

test('@crosswidth @webkit-phone after an error clears, the next error shows the badge, not the opened detail', async ({ page }, testInfo) => {
	let fail = true;
	await page.route('**/curated/*.md', (route) => (fail ? route.fulfill({ status: 500, body: 'down' }) : route.continue()));
	await page.goto('/playground/', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('.pg-preview-wrap')).toHaveClass(/is-live/);

	const badge = page.getByRole('button', { name: 'Show render error' });
	const detail = page.locator('.pg-error-detail');

	// 1. A failed gallery: the badge shows; the reader opens the detail.
	await pickGallery(page, /^Jargon/);
	await expect(badge).toBeVisible();
	await badge.click();
	await expect(detail).toContainText('Gallery unavailable.');
	await page.screenshot({ path: testInfo.outputPath('1-error-opened.png') });

	// 2. A gallery that loads: the error clears, and the badge and detail go.
	fail = false;
	await pickGallery(page, /^Jargon/);
	await expect(badge).toHaveCount(0);
	await expect(detail).toHaveCount(0);
	await page.screenshot({ path: testInfo.outputPath('2-clean.png') });

	// 3. Another failure: the badge comes back, and the detail stays closed until it is tapped.
	fail = true;
	await pickGallery(page, /^Jargon/);
	await expect(badge).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath('3-next-error.png') });
	expect(await detail.count(), 'the detail did not open by itself').toBe(0);
});
