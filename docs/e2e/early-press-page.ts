import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Locator, Page } from '@playwright/test';
import { pressAt } from './press-at';
import { routeHolds } from './route-hold';
import { BASE_URL } from './storage-pin';
import { deckSwitcher, expect, waitForStudioPaint } from './studio-fixture';

// The loading screen, held up for as long as a test needs: the app's own file waits until the test lets it go (HARD RULE #32).
// For the specs of src/components/studio/early-press.ts.

export async function hold(page: Page, file: RegExp) {
	const holds = routeHolds();
	await page.route(file, async (route) => {
		await holds.hold();
		await route.continue();
	});
	return holds.releaseAll;
}
export const holdApp = (page: Page) => hold(page, /\/_astro\/StudioIsland\.[^/]*\.js/);
export const early = (page: Page) => page.locator('#studio-early');

/** The middle of one of the loading screen's buttons. They are inert, so no click helper can reach one. */
export async function middleOf(page: Page, name: string) {
	const boxes = page.locator(`#studio-ssr-shell [aria-label="${name}"]`);
	await expect(boxes.filter({ visible: true }).first()).toBeAttached();
	const b = await boxes.filter({ visible: true }).first().boundingBox();
	if (!b) throw new Error(`the loading screen shows no ${name}`);
	return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** The "still loading" bar comes 20 s after the page and ends a kept press. Its delay is a CSS animation: stop that clock, or a
 *  loaded runner decides the test. */
export const pauseLateBar = (page: Page) =>
	expect
		.poll(() => page.evaluate(() => {
			const late = document.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'studio-late');
			for (const a of late) a.pause();
			return late.length;
		}))
		.toBe(1);
/** The loading screen, held, of a first visit or (`reloadLoading`) of the page already open. */
async function heldLoading(page: Page, go: () => Promise<unknown>) {
	const release = await holdApp(page);
	await go();
	await expect(early(page)).toBeAttached();
	await pauseLateBar(page);
	return release;
}
export const openLoading = (page: Page, query = '') => heldLoading(page, () => page.goto(`/studio/${query}`, { waitUntil: 'commit' }));
export const reloadLoading = (page: Page) => heldLoading(page, () => page.reload({ waitUntil: 'commit' }));

/** The site on a slow line: the Studio's HTML stops right after the loading screen, as it can between two packets, until the test
 *  lets the rest come. Playwright can only answer with a whole page, so this is a server of its own. */
export async function studioInTwoParts(page: Page) {
	const holds = routeHolds();
	const server = createServer(async (q, r) => {
		const from = await fetch(BASE_URL + q.url);
		const body = Buffer.from(await from.arrayBuffer());
		r.writeHead(from.status, { 'content-type': from.headers.get('content-type') ?? '' });
		if (!q.url?.startsWith('/studio/?') && q.url !== '/studio/') return r.end(body);
		const end = body.indexOf('<div role="status"><div class="studio-late"');
		if (end < 0) return r.end('the loading screen does not end where this test looks');
		r.write(body.subarray(0, end));
		await holds.hold();
		r.end(body.subarray(end));
	});
	await new Promise<void>((up) => { server.listen(0, 'localhost', up); });
	await page.goto(`http://localhost:${(server.address() as AddressInfo).port}/studio/`, { waitUntil: 'commit' });
	return { rest: holds.releaseAll, close: () => { server.closeAllConnections(); server.close(); } };
}

/** A saved deck the start cache does not hold, so a new tab on it has to read it. */
export async function deckToRead(page: Page) {
	const start = async (layout: string) => {
		await deckSwitcher(page).click();
		await page.getByRole('menuitem', { name: 'New deck' }).click();
		await page.getByRole('button', { name: `Insert ${layout} —` }).first().click();
		await expect(deckSwitcher(page)).toContainText('1 page');
	};
	await page.addInitScript(() => localStorage.setItem('feybon-deck-storage', 'vault'));
	await page.goto('/studio/');
	await waitForStudioPaint(page);
	await start('title');
	const id = new URL(page.url()).searchParams.get('deck');
	expect(id).toBeTruthy();
	await start('big-number');
	await expect.poll(() => new URL(page.url()).searchParams.get('deck')).not.toBe(id);
	// Saved, and the start cache holds the second deck.
	await page.reload();
	await waitForStudioPaint(page);
	return id;
}

/** The app has run its first effects, so its own 20 s limit on a press is counting. */
export async function limitCounts(page: Page) {
	await expect(page.locator('astro-island[component-url*="/StudioIsland."]')).not.toHaveAttribute('ssr', /.*/, { timeout: 60_000 });
	await page.waitForFunction(() => '__feybonFiloProbe' in window, undefined, { timeout: 60_000, polling: 50 });
}
/** A press on a spot of the loading screen where no button is. */
export async function pressNothing(page: Page) {
	const at = await page.evaluate(() => {
		const boxes = [...document.querySelectorAll('#studio-ssr-shell button')].map((b) => b.getBoundingClientRect());
		for (let y = innerHeight / 2; y > 0; y -= 7) if (!boxes.some((r) => r.left < 130 && r.right > 110 && r.top < y + 10 && r.bottom > y - 10)) return { x: 120, y };
		throw new Error('the loading screen has a button everywhere');
	});
	await pressAt(page, at.x, at.y);
}

/** What ends any early press, whichever button it was on. */
export const LEAVING: [string, (page: Page) => Promise<void>][] = [
	['Escape', (page) => page.keyboard.press('Escape')],
	['leaving the tab', (page) => page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); Object.defineProperty(document, 'hidden', { value: false, configurable: true }); })],
	['leaving the page', (page) => page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); })],
	['the "still loading" bar', async (page) => {
		// Its 20 s are a CSS delay: move that animation on instead of waiting.
		await page.evaluate(() => { for (const a of document.getAnimations()) if ((a as CSSAnimation).animationName === 'studio-late') { a.currentTime = 20_050; a.play(); } });
		await expect(page.getByText('The Studio is still loading.')).toBeVisible();
	}],
];

/** A new tab on a saved deck it has to read from storage that never answers, with `press` made while it loads. The app runs. */
export async function pressedWithoutStorage(page: Page, press: (tab: Page) => Promise<void>) {
	const id = await deckToRead(page);
	const tab = await page.context().newPage();
	await tab.clock.install();
	await tab.addInitScript(() => {
		IDBFactory.prototype.open = () => new EventTarget() as IDBOpenDBRequest;
	});
	const release = await openLoading(tab, `?deck=${id}`);
	await press(tab);
	await release();
	await limitCounts(tab);
	return tab;
}

/** A first visit: its card waits until what `press` opened (`opened`) is closed. The clock is the test's. */
export async function cardWaitsFor(page: Page, press: () => Promise<void>, opened: Locator) {
	await page.clock.install();
	const release = await openLoading(page, '?welcome=1');
	await press();
	await release();
	await expect(opened).toBeVisible({ timeout: 60_000 });
	await page.clock.runFor(5000);
	const card = page.getByRole('dialog', { name: 'Welcome to Feybon' });
	await expect(card).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(opened).toHaveCount(0);
	await page.clock.runFor(1000);
	await expect(card).toBeVisible({ timeout: 60_000 });
}
