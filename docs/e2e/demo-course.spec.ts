import type { Page } from '@playwright/test';
import { expect, gotoStudio, test } from './studio-fixture';

// THE COURSE: each tour ends on a card that offers the next one ("Go further"). Two of the tours, Read and Craft,
// point at controls only the desktop layout has (1100 px and wider), and the menus leave them out below that. The card
// does the same: it names, and its button starts, the next tour that works on the screen as it is now.

test.use({ hasTouch: true });
test.describe.configure({ timeout: 300_000 });

const PHONE = { width: 390, height: 844 };
const PHONE_SIDEWAYS = { width: 844, height: 390 };
const TABLET = { width: 820, height: 1180 };
const TABLET_SIDEWAYS = { width: 1180, height: 820 };

/** Run the Welcome tour to its end at this size, and leave its card open. */
async function finishWelcome(page: Page, size: { width: number; height: number }) {
	await page.setViewportSize(size);
	await gotoStudio(page, { query: '?welcome=1' });
	await page.getByRole('button', { name: 'Start without sound' }).tap();
	await expect(page.locator('.vetrina-stage')).toBeVisible();
	const card = page.locator('[data-welcome="end"]');
	await expect(card).toBeVisible({ timeout: 200_000 });
	return card.locator('[data-welcome="next"]');
}

async function presentTourRuns(page: Page) {
	await expect(page.getByText('Present plays your deck full screen.')).toBeVisible({ timeout: 15_000 });
	await expect(page.getByRole('button', { name: 'Exit present' })).toBeVisible({ timeout: 30_000 });
}

test('Welcome on a phone, then the card at every width: Go further offers the next tour that works there, and starts it @mobile @gecko @webkit-phone', async ({ page }) => {
	const next = await finishWelcome(page, PHONE);
	for (const [size, tour] of [
		[PHONE, 'present'],
		[PHONE_SIDEWAYS, 'present'],
		[{ width: 1440, height: 900 }, 'read'],
		[{ width: 1100, height: 900 }, 'read'],
		[{ width: 1099, height: 900 }, 'present'],
		[PHONE, 'present'],
	] as const) {
		await page.setViewportSize(size);
		await expect(next, `${size.width} by ${size.height}`).toHaveText(`Go further: ${tour} tour`);
	}
	await next.tap();
	await presentTourRuns(page);
});

test('Welcome on an upright tablet: Go further starts Present, and a tablet wide enough for the desktop layout is offered Read @mobile @webkit-tablet', async ({ page }) => {
	const lists: string[] = [];
	page.on('request', (r) => r.url().includes('/voice.json') && lists.push(new URL(r.url()).pathname));
	const next = await finishWelcome(page, TABLET);
	await expect(next).toHaveText('Go further: present tour');
	// The card fetched the voice of the tour it offers, before the press.
	await expect.poll(() => lists).toContain('/lesson-voice/tour-present/voice.json');
	await page.setViewportSize(TABLET_SIDEWAYS);
	await expect(next).toHaveText('Go further: read tour');
	await page.setViewportSize(TABLET);
	await expect(next).toHaveText('Go further: present tour');
	await next.tap();
	await presentTourRuns(page);
});

test('the card at desktop width: Go further starts Read @mobile', async ({ page }) => {
	const next = await finishWelcome(page, PHONE);
	await page.setViewportSize({ width: 1440, height: 900 });
	await expect(next).toHaveText('Go further: read tour');
	await next.tap();
	await expect(page.getByText('This is Read. Just the slides, full size')).toBeVisible({ timeout: 15_000 });
});
