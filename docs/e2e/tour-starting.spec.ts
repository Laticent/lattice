// The press that starts a tour or a lesson shows at once that it was taken, however slowly the rest arrives.
import type { Page } from '@playwright/test';
import { expect, gotoStudio, openShowMe, test } from './studio-fixture';

test.describe.configure({ timeout: 90_000 });

const SIGN = '.tour-starting';
const LINE = '.vetrina-narration';

/** The slowest connection there is: what a start loads on demand (the library, the script, the list of recorded lines)
 *  does not arrive until the returned function is called. */
async function hold(page: Page): Promise<() => Promise<void>> {
	const files = /\/_astro\/(vetrina|lesson-kit|tour-voice)\.[^/]*\.js|\/voice\.json/;
	let open = () => {};
	const opened = new Promise<void>((r) => (open = r));
	let waiting = 0;
	let arrived = 0;
	const count = (by: number, here: number) => (r: { url(): string }) => {
		if (!files.test(r.url())) return;
		waiting += by;
		arrived += here;
	};
	page.on('request', count(1, 0));
	page.on('requestfinished', count(-1, 1));
	page.on('requestfailed', count(-1, 0));
	await page.route(files, async (route) => {
		await opened;
		await route.continue();
	});
	return async () => {
		open();
		await expect.poll(() => arrived > 0 && waiting === 0, { timeout: 30_000 }).toBe(true);
	};
}

/** Does a tour appear in the 120 frames after its files came in? */
const cameAnyway = (page: Page): Promise<boolean> =>
	page.evaluate(async () => {
		for (let i = 0; i < 120; i++) {
			if (document.querySelector('.vetrina-stage')) return true;
			await new Promise(requestAnimationFrame);
		}
		return false;
	});

const STARTS: [string, string, (page: Page) => Promise<void>][] = [
	[
		'a Studio tour',
		'Starting the tour',
		async (page) => {
			await gotoStudio(page);
			await openShowMe(page);
			await page.locator('[data-tour="welcome"]').first().click();
		},
	],
	['a lesson', 'Starting the lesson', (page) => gotoStudio(page, { query: '?lesson=present' })],
	[
		'the Playground tour',
		'Starting the tour',
		async (page) => {
			await page.goto('/playground/?tour=1');
			await page.getByRole('button', { name: 'Start without sound' }).click({ timeout: 30_000 });
		},
	],
];

for (const [name, words, start] of STARTS) {
	test(`${name} says at once that it is starting, and gives way to the first line @crosswidth @webkit-phone @gecko`, async ({ page }) => {
		const release = await hold(page);
		await start(page);
		await expect(page.locator(SIGN)).toContainText(words);
		await expect(page.locator(LINE)).toHaveCount(0);
		await release();
		expect(await cameAnyway(page)).toBe(true); // the same look the tests below take, so theirs can fail
		await expect(page.locator(LINE)).toHaveText(/\w/, { timeout: 30_000 });
		await expect(page.locator(SIGN)).toHaveCount(0);
	});

	for (const [way, press] of [
		['Stop', (page: Page) => page.locator(SIGN).getByRole('button', { name: 'Stop' }).click()],
		['Escape', (page: Page) => page.keyboard.press('Escape')],
	] as const)
		test(`${way} while ${name} is starting calls it off for good @crosswidth`, async ({ page }) => {
			const release = await hold(page);
			await start(page);
			await expect(page.locator(SIGN)).toBeVisible();
			await press(page);
			await expect(page.locator(SIGN)).toHaveCount(0);
			await release();
			expect(await cameAnyway(page)).toBe(false);
		});
}

test('Back while a lesson is starting calls it off and stays in the Studio', async ({ page }, info) => {
	test.skip(!info.project.use.hasTouch, 'Back stops a tour on a touch device only');
	const release = await hold(page);
	await gotoStudio(page, { query: '?lesson=present' });
	await expect(page.locator(SIGN)).toBeVisible();
	await page.goBack();
	await expect(page.locator(SIGN)).toHaveCount(0);
	await release();
	expect(await cameAnyway(page)).toBe(false);
	expect(new URL(page.url()).pathname).toBe('/studio/');
});

test('Stop after a tour took the place of a lesson still starting calls off both', async ({ page }, info) => {
	test.skip(info.project.name !== 'desktop', 'the command menu is opened by keyboard');
	const release = await hold(page);
	await gotoStudio(page, { query: '?lesson=present' });
	await expect(page.locator(SIGN)).toContainText('Starting the lesson');
	await page.keyboard.press('ControlOrMeta+k');
	await page.keyboard.type('watch demo');
	await page.getByRole('option').filter({ hasText: 'Watch demo' }).first().click();
	await expect(page.locator(SIGN)).toContainText('Starting the tour');
	await page.locator(SIGN).getByRole('button', { name: 'Stop' }).click();
	await expect(page.locator(SIGN)).toHaveCount(0);
	await release();
	expect(await cameAnyway(page)).toBe(false);
});

test('Stop after the Playground tour was started twice calls off both @crosswidth', async ({ page }) => {
	const release = await hold(page);
	await page.goto('/playground/?tour=1');
	const start = page.getByRole('button', { name: 'Start without sound' });
	await start.click({ timeout: 30_000 });
	await expect(page.locator(SIGN)).toBeVisible();
	await page.evaluate(() => document.dispatchEvent(new CustomEvent('pg-tour-offer'))); // what the Tour button sends
	await start.click();
	await expect(start).toHaveCount(0);
	await expect(page.locator(SIGN)).toBeVisible();
	await page.locator(SIGN).getByRole('button', { name: 'Stop' }).click();
	await expect(page.locator(SIGN)).toHaveCount(0);
	await release();
	expect(await cameAnyway(page)).toBe(false);
});
