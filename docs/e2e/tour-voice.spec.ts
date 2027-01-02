import type { Page } from '@playwright/test';
import { expect, gotoStudio, openShowMe, test } from './studio-fixture';

// The second tour speaks like the first. Each tour has its own small list of recordings (voice.json). When that list
// once failed to load, the tour had captions and no voice, at every start until the page was reloaded.

test.describe.configure({ timeout: 90_000 });

/** Note each recorded line that sounds, by its caption. A clip starts a moment before its caption changes, and every
 *  line lasts seconds, so the caption is read a second later. */
const listen = (page: Page) =>
	page.addInitScript(() => {
		const heard: string[] = [];
		(window as unknown as { __heard: string[] }).__heard = heard;
		const play = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof play>) {
			// Longer than the one sample that unlocks the sound.
			if ((this.buffer?.duration ?? 0) > 0.3) setTimeout(() => heard.push(document.querySelector('.vetrina-narration')?.textContent ?? ''), 1000);
			return play.apply(this, a);
		};
	});
const heard = (page: Page) => page.evaluate(() => (window as unknown as { __heard: string[] }).__heard);
/** How many recorded lines have started to sound. */
const spoken = async (page: Page) => (await heard(page)).length;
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
	await listen(page);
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
	// It says so and stands still. Play asks again. Refused again, the next Play goes on without the voice.
	await expect(line(page)).toHaveText("The voice didn't load. Press Play to try again.", { timeout: 30_000 });
	const asked = refused;
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	await expect(line(page)).toHaveText("The voice still won't load. Press Play to go on without it.", { timeout: 30_000 });
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	await expect(line(page)).toContainText('Present plays', { timeout: 30_000 });
	await expect(line(page)).toContainText('Move with', { timeout: 30_000 });
	expect(refused).toBeGreaterThan(asked);
	expect(refused).toBeGreaterThan(0);
	expect(await spoken(page)).toBe(before);
	await stop(page);

	down = false;
	await start(page, 'present');
	await expect.poll(() => spoken(page), { timeout: 30_000 }).toBeGreaterThan(before);
});

test('one recording fails: the tour says so, and Play speaks that line @webkit-phone @gecko', async ({ page }) => {
	await listen(page);
	let down = true;
	await page.route(/\/tour-present\/[^/]+\.(mp3|m4a|opus|ogg|wav)/, (route) => (down ? route.abort() : route.continue()));
	await gotoStudio(page);
	await start(page, 'present');
	await expect(line(page)).toContainText("The voice didn't load.", { timeout: 30_000 });
	expect(await heard(page)).toEqual([]);
	down = false;
	await page.getByRole('button', { name: 'Play', exact: true }).click();
	await expect.poll(() => spoken(page), { timeout: 30_000 }).toBeGreaterThan(0);
	expect((await heard(page))[0]).toContain('Present plays');
});

test('a tour whose recordings come late waits with its first line, then speaks it @webkit-phone @gecko', async ({ page }) => {
	await listen(page);
	let arrive = () => {};
	const arrived = new Promise<void>((r) => (arrive = r));
	await page.route(/\/tour-present\/voice\.json/, async (route) => {
		await arrived;
		await route.continue();
	});
	await gotoStudio(page);
	await start(page, 'present');
	await expect(line(page)).toContainText('Present plays', { timeout: 30_000 });
	expect(await heard(page)).toEqual([]);
	arrive();
	await expect.poll(() => spoken(page), { timeout: 30_000 }).toBeGreaterThan(0);
	expect((await heard(page))[0]).toContain('Present plays');
});
