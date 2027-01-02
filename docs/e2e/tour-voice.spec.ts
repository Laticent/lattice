import type { Page } from '@playwright/test';
import { expect, gotoStudio, openShowMe, test } from './studio-fixture';

// The second tour speaks like the first. Each tour has its own small list of recordings (voice.json). When that list
// once failed to load, the tour had captions and no voice, at every start until the page was reloaded.

test.describe.configure({ timeout: 90_000 });

/** How many recorded lines have started to sound. */
const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: number }).__spoken);
const line = (page: Page) => page.locator('.vetrina-narration');

async function start(page: Page, tour: string): Promise<void> {
	await openShowMe(page);
	await page.locator(`[data-tour="${tour}"]`).filter({ visible: true }).first().click();
}
async function stop(page: Page): Promise<void> {
	await page.keyboard.press('Escape');
	await expect(page.locator('.vetrina-stage')).toHaveCount(0);
}

test('a tour whose recordings once failed to load speaks at its next start, without a reload @webkit-phone @gecko', async ({ page }) => {
	await page.addInitScript(() => {
		const w = window as unknown as { __spoken: number };
		w.__spoken = 0;
		const play = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof play>) {
			if ((this.buffer?.duration ?? 0) > 0.3) w.__spoken++; // not the unlock's one sample
			return play.apply(this, a);
		};
	});
	let down = true;
	let refused = 0;
	await page.route(/\/tour-present\/voice\.json/, async (route) => {
		if (!down) return route.continue();
		refused++;
		return route.abort();
	});
	await gotoStudio(page);

	await start(page, 'share');
	await expect.poll(() => spoken(page), { timeout: 30_000 }).toBeGreaterThan(0);
	await stop(page);

	const before = await spoken(page);
	await start(page, 'present');
	// Two captions in, so the first has had its whole time to speak.
	await expect(line(page)).toContainText('Present plays', { timeout: 30_000 });
	await expect(line(page)).not.toContainText('Present plays', { timeout: 30_000 });
	expect(refused).toBeGreaterThan(0);
	expect(await spoken(page)).toBe(before);
	await stop(page);

	down = false;
	await start(page, 'present');
	await expect.poll(() => spoken(page), { timeout: 30_000 }).toBeGreaterThan(before);
});
