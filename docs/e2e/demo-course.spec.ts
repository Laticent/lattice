import { expect, gotoStudio, test } from './studio-fixture';

// THE COURSE: each tour ends on a card that offers the next one ("Go further"). Every tour works on every screen, so
// the card offers the same next tour however the device is turned. Each link of the course is followed in
// tour-steps-*.spec.ts; this is the first visit, from the start card.

test.use({ hasTouch: true });
test.describe.configure({ timeout: 300_000 });

test('a first visit on a phone: Welcome, then Go further offers Read at every width, and starts it @mobile @gecko @webkit-phone', async ({ page }) => {
	const voices: string[] = [];
	page.on('request', (r) => r.url().includes('/voice.json') && voices.push(new URL(r.url()).pathname));
	await page.setViewportSize({ width: 390, height: 844 });
	await gotoStudio(page, { query: '?welcome=1' });
	await page.getByRole('button', { name: 'Start without sound' }).tap();
	await expect(page.locator('.vetrina-stage')).toBeVisible();
	const card = page.locator('[data-welcome="end"]');
	await expect(card).toBeVisible({ timeout: 200_000 });
	const next = card.locator('[data-welcome="next"]');
	// The card fetched the voice of the tour it offers, before the press.
	await expect.poll(() => voices).toContain('/lesson-voice/tour-read/voice.json');
	for (const [width, height] of [[844, 390], [820, 1180], [1180, 820], [1440, 900], [390, 844]]) {
		await page.setViewportSize({ width, height });
		await expect(next, `${width} by ${height}`).toHaveText('Go further: read tour');
	}
	await next.tap();
	await expect(page.locator('.vetrina-narration')).toContainText('This is Read.');
});
