import type { Locator } from '@playwright/test';
import { connectMockModel, routeMockModel, say } from './mock-model';
import { expect, gotoStudio, isPhone, openChatAtWidth, test } from './studio-fixture';

// A FINGER THAT MOVES A LITTLE IS STILL TAPPING (ui/tap-wobble.ts). An open sheet locks the page's scroll by stopping touch
// moves, and Safari on iOS sends no click for a tap whose move was stopped. No browser on Linux drops that click, so this
// reads whether the move is stopped, which is its cause. The events are made up, as WebKit here has no touch input.
async function stopped(el: Locator, ...places: number[]): Promise<boolean[]> {
	return el.evaluate((node, downs) => {
		const r = node.getBoundingClientRect();
		const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
		const send = (type: string, dy: number) => {
			const touch = [{ identifier: 1, target: node, clientX: x, clientY: y + dy }];
			const e = Object.assign(new Event(type, { bubbles: true, cancelable: true, composed: true }), { touches: type === 'touchend' ? [] : touch, changedTouches: touch });
			node.dispatchEvent(e);
			return e.defaultPrevented;
		};
		send('touchstart', 0);
		const out = downs.map((dy) => send('touchmove', dy));
		send('touchend', downs[downs.length - 1]);
		return out;
	}, places);
}

test('@webkit-phone @phone-smoke a tap that wobbles is left alone in the chat sheet and in a panel opened from it', async ({ page }) => {
	test.skip(!isPhone(page), 'a phone only: the chat is a sheet there');
	await connectMockModel(page);
	await routeMockModel(page, () => say('ok'));
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 390);
	const library = page.getByRole('button', { name: 'Attach from your Library' });
	await expect(page.locator('body')).toHaveAttribute('data-scroll-locked');
	expect(await stopped(library, 1, 5)).toEqual([false, false]);
	await library.click();
	const videos = page.getByTestId('chat-attach').getByRole('tab', { name: 'Videos' });
	expect(await stopped(videos, 1, 5)).toEqual([false, false]);
	// A drag still belongs to the lock, or the page behind would scroll.
	expect(await stopped(videos, 2, 30, 90)).toEqual([false, true, true]);
});

test('on a pinched page a slow drag beside an open menu does not move the page behind it', async ({ browser, baseURL, browserName }) => {
	test.skip(browserName !== 'chromium', 'only Chromium takes a real finger and a real pinch from a test');
	const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
	const page = await context.newPage();
	await page.goto('/features/');
	const sheet = page.locator('[data-slot=sheet-content][data-state=open]');
	await expect(async () => {
		if (!(await sheet.count())) await page.getByRole('button', { name: 'Menu', exact: true }).click({ timeout: 1000 });
		await expect(sheet).toBeVisible({ timeout: 1000 });
	}).toPass();
	const cdp = await context.newCDPSession(page);
	await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
	await expect.poll(() => page.evaluate(() => window.visualViewport?.scale)).toBe(2);
	// Where the page is, and how many of the finger's moves came and were stopped.
	await page.evaluate(() => {
		const seen = { moves: 0, stopped: 0 };
		Object.assign(window, { seen });
		window.addEventListener('touchmove', (e) => {
			seen.moves++;
			setTimeout(() => { if (e.defaultPrevented) seen.stopped++; });
		}, { capture: true, passive: true });
	});
	const at = () => page.evaluate(() => [window.scrollY, window.visualViewport?.offsetTop, window.visualViewport?.offsetLeft]);
	const before = await at();
	const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', up = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 15, y: 220 - up }] });
	await finger('touchStart');
	for (let up = 1; up <= 120; up++) await finger('touchMove', up);
	await finger('touchEnd');
	await expect.poll(() => page.evaluate(() => (window as unknown as { seen: { moves: number } }).seen.moves)).toBeGreaterThan(20);
	expect(await at()).toEqual(before);
	expect(await page.evaluate(() => (window as unknown as { seen: { stopped: number } }).seen.stopped)).toBeGreaterThan(20);
	await context.close();
});
