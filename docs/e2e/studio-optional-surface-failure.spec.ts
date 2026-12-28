import { expect, type Page, test } from '@playwright/test';
import { expectNotice, keepNotices } from './notices';
import { cutNetwork, serveDist, workerInControl } from './serve-dist';
import { CHROME, railButtons, waitForStudioPaint } from './studio-fixture';

// THE SLIDE MAP, FIND AND THE DELETED LIST FAIL ALONE (#4724). Each loads its code on the click, so with no network the
// first press fails. That used to replace the whole Studio with the Reload card, and the open map was remembered, so
// every reload showed the card again: the author was locked out of the deck until the connection came back.
// A real network cut with the service worker on, not context.setOffline(): see serve-dist.ts.
test.use({ serviceWorkers: 'allow' });

const TYPED = 'A line typed with no network.';
const MAP_KEY = 'feybon-studio-map';

/** Press a button from inside the page: on a worker-controlled page Playwright's Firefox click can hang (gotchas/browser-engine.md). */
async function press(page: Page, name: string): Promise<void> {
	const button = page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
	await expect(button).toBeEnabled();
	await button.evaluate((el: HTMLElement) => {
		setTimeout(() => el.click(), 0);
	});
}

/** The Studio is up: the slide pills and the editor show, the typed text is in it, and no Reload card covers them. */
async function expectStudioUp(page: Page): Promise<void> {
	await expect(railButtons(page).first()).toBeVisible({ timeout: 30_000 });
	await expect(page.locator('.cm-content').first()).toContainText(TYPED);
	await expect(page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Reload' }) })).toHaveCount(0);
}

const failsAlone = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist();
	try {
		await keepNotices(page);
		await page.addInitScript(() => {
			localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'source' }));
		});
		await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
		await workerInControl(page);
		// The controlled load is the one whose files are kept.
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		await expect(page.locator('.cm-content').first()).toBeVisible({ timeout: 30_000 });
		await cutNetwork(server);

		await page.locator('.cm-content').first().focus();
		await page.keyboard.press('ControlOrMeta+a');
		await page.keyboard.insertText(`# Offline\n\n${TYPED}\n`);

		await press(page, 'Slide map');
		await expectNotice(page, "The slide map couldn't open.");
		await expectStudioUp(page);
		expect(await page.evaluate((k) => localStorage.getItem(k), MAP_KEY), 'a map that failed is not remembered as open').toBe('0');

		await press(page, 'Find and replace');
		await expectNotice(page, "Find and replace couldn't open.");
		await expect(page.getByRole('search', { name: 'Find and replace' })).toHaveCount(0);
		await expectStudioUp(page);

		// A browser locked out before this fix still holds the open map. Its next load has to recover by itself.
		await page.evaluate((k) => localStorage.setItem(k, '1'), MAP_KEY);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await expectStudioUp(page);
		await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), MAP_KEY)).toBe('0');

		// The Deleted list says so inside its own sheet, as the other panels do, and closing the sheet leaves the Studio.
		await press(page, CHROME.versionHistory);
		const sheet = page.getByRole('dialog');
		await sheet.getByRole('tab', { name: 'Deleted' }).focus();
		await page.keyboard.press('Enter');
		await expect(sheet.getByRole('button', { name: 'Reload' })).toBeVisible({ timeout: 30_000 });
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expectStudioUp(page);
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('offline, the slide map, Find and the Deleted list fail alone and the deck stays open @gecko', failsAlone);
test('offline, the slide map, Find and the Deleted list fail alone and the deck stays open (WebKit) @webkit-tablet', failsAlone);
