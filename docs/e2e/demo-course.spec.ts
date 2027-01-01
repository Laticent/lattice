import { expect, gotoStudio, test } from './studio-fixture';

// THE COURSE: each tour ends on a card that offers the next one ("Go further"). Two of the tours, Read and Craft,
// point at controls only a desktop has, and the menus leave them out on a phone or tablet. The card has to do the same:
// it names, and its button starts, the next tour that works on this screen.

test.describe.configure({ timeout: 180_000 });

const STAGE = '.vetrina-stage';
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1440, height: 900 };

for (const [name, size] of [['phone', PHONE], ['tablet', TABLET]] as const) {
	test(`after Welcome on a ${name}, Go further names and starts the next tour that works there @mobile @gecko @webkit-phone`, async ({ page }) => {
		// The tour itself runs in the phone layout both times: it is the short version, and the card reads the width when it is drawn.
		await page.setViewportSize(PHONE);
		await gotoStudio(page, { query: '?welcome=1' });
		await page.getByRole('button', { name: 'Start without sound' }).click();
		await expect(page.locator(STAGE)).toBeVisible();

		const card = page.locator('[data-welcome="end"]');
		await expect(card).toBeVisible({ timeout: 120_000 });
		await page.setViewportSize(size);
		const next = card.locator('[data-welcome="next"]');
		await expect(next).toHaveText('Go further: present tour');
		await expect(card).toContainText('Next is the present tour: play the deck full screen');

		await next.click();
		await expect(page.getByText('Present plays your deck full screen.')).toBeVisible({ timeout: 15_000 });
		await expect(page.getByRole('button', { name: 'Exit present' })).toBeVisible({ timeout: 30_000 });
	});
}

test('after Welcome on a desktop, Go further still starts the Read tour @mobile', async ({ page }) => {
	await page.setViewportSize(PHONE);
	await gotoStudio(page, { query: '?welcome=1' });
	await page.getByRole('button', { name: 'Start without sound' }).click();
	const card = page.locator('[data-welcome="end"]');
	await expect(card).toBeVisible({ timeout: 120_000 });
	await page.setViewportSize(DESKTOP);
	await expect(card.locator('[data-welcome="next"]')).toHaveText('Go further: read tour');
	await card.locator('[data-welcome="next"]').click();
	await expect(page.getByText('This is Read. Just the slides, full size')).toBeVisible({ timeout: 15_000 });
});
