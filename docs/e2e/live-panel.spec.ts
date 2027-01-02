// @critical: live session
// The Live panel against fixtures: the real <LivePanel> (real menus, Tailwind and palette tokens).
//
// Why a bundled harness and not the Studio: the Studio mounts the panel only inside a live session,
// which needs a relay and a second browser. The panel is pure over `LiveView` + `LiveActions`
// (live-model.ts), so the harness feeds it both and records every action it calls. NIGHTLY, like the
// rest of this suite. What the two-browser tests (a local relay, real WebRTC) and
// tools/live-session-check.mjs cover is the transport; what this covers is what a person sees and
// can do in the panel. Fixtures: docs/e2e/live-panel-harness/.

import { expect, test } from '@playwright/test';
import { assertFocusTrapped, axeFindings, calls, closeMenu, type Harness, live, onCall, open as openPage, optionsFor, startHarness } from './live-panel-harness/serve';

let harness: Harness;
test.beforeAll(async () => {
	harness = await startHarness();
});
test.afterAll(async () => {
	await harness?.close();
});
const open = (page: import('@playwright/test').Page, query = '') => openPage(page, harness.baseURL, query);

test('@crosswidth @webkit-phone your own row carries the call: join, mute, leave @journey-12', async ({ page }) => {
	await open(page);
	// Not on the call yet: Join audio AND the Your audio popover are both on your row (nothing waits for a state).
	await expect(page.getByRole('button', { name: 'Your audio', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Join audio', exact: true }).click();
	await onCall(page);
	await page.getByRole('button', { name: 'Mute', exact: true }).click();
	await page.getByRole('button', { name: 'Leave call' }).click();
	expect((await calls(page)).map((c) => c[0])).toEqual(['toggleMic', 'toggleMic', 'leaveCall']);
});

test('@crosswidth @webkit-phone leaving or ending the session asks first, and acts once', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: 'Session options' }).click();
	await page.getByRole('menuitem', { name: /End session for everyone/ }).click();
	await expect(page.getByRole('alertdialog')).toContainText('End the session for everyone?');
	expect((await calls(page)).filter((c) => c[0] === 'end')).toHaveLength(0);
	await page.getByRole('button', { name: /^End session/ }).dblclick();
	expect((await calls(page)).filter((c) => c[0] === 'end')).toHaveLength(1);
	await live(page, (l) => l.clear());
	await live(page, (l) => l.set({ isHost: false }));
	await page.getByRole('button', { name: 'Session options' }).click();
	await page.getByRole('menuitem', { name: /Leave session/ }).click();
	await expect(page.getByRole('alertdialog')).toContainText('Leave the session?');
});

test('@crosswidth @webkit-phone the person menu stays inside the screen and the page never scrolls sideways', async ({ page }) => {
	await open(page);
	await onCall(page);
	await optionsFor(page, 'Amina').click();
	const menu = page.locator('[role=menu]');
	await expect(menu).toBeVisible();
	const box = (await menu.boundingBox()) as { x: number; y: number; width: number; height: number };
	const vp = page.viewportSize() as { width: number; height: number };
	expect(box.x).toBeGreaterThanOrEqual(0);
	expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
	expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('@crosswidth @webkit-phone in the docked column at its narrowest, the invite shortens and nothing overflows', async ({ page }) => {
	await open(page, '?w=272');
	await expect(page.getByRole('button', { name: 'Copy invite link' })).toContainText('Copy');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	await onCall(page);
	const row = page.locator('[data-live-call]');
	const r = (await row.boundingBox()) as { x: number; width: number };
	expect(r.x + r.width).toBeLessThanOrEqual(272);
});

test('@a11y @webkit-phone the panel and a person\'s menu have no axe findings, in both color modes', async ({ page }) => {
	await open(page);
	// No volume or quality: those rows are the call-feature spec's (live-panel-calls.spec.ts), which names its own known finding.
	await onCall(page, { volume: undefined, quality: undefined });
	for (const mode of ['dark', 'light']) {
		await page.evaluate((m) => document.documentElement.setAttribute('data-mode', m), mode);
		expect(await axeFindings(page), `axe findings in the panel (${mode})`).toEqual([]);
		await optionsFor(page, 'Amina').click();
		expect(await axeFindings(page, { menuOpen: true }), `axe findings in a person's menu (${mode})`).toEqual([]);
		expect(await assertFocusTrapped(page), 'focus escaped the open menu').toEqual([]);
		await closeMenu(page);
		await page.mouse.move(0, 0); // resting state: a hovered row has its own, lower contrast (a recorded follow-up)
	}
});

// Held sideways the whole panel scrolls, rows and fields together (#4819), so the message field began below the screen and
// nobody saw that there is a chat. It is held at the bottom edge until you type in it.
test.describe('a phone held sideways', () => {
	test.use({ hasTouch: true, isMobile: true }); // the `mobile` project is a narrow window without touch
	test('@mobile @webkit-phone on a phone held sideways, the message field shows before any tap, and while you type', async ({ page }) => {
		await page.setViewportSize({ width: 874, height: 292 });
		await open(page, '?modal=1');
		const field = page.getByRole('textbox', { name: 'Message everyone' });
		await expect(field).toBeVisible();
		const sheet = page.locator('[data-live-modal-sheet]');
		/** Rows of the field that are off the screen or covered. */
		const hidden = (visible: number) => field.evaluate((el, visible) => {
			const f = el.getBoundingClientRect();
			let rows = 0;
			for (let y = Math.ceil(f.top); y < Math.floor(f.bottom); y++) if (y < 0 || y >= visible || !el.contains(document.elementFromPoint(f.left + f.width / 2, y))) rows++;
			return rows;
		}, visible);
		// The people and the chat are longer than the screen: that is what pushed the field off it.
		await expect.poll(() => sheet.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(40);
		await expect.poll(() => hidden(292), 'before any tap').toBe(0);
		await sheet.evaluate((el) => { el.scrollTop = el.scrollHeight / 4; });
		await expect.poll(() => hidden(292), 'after scrolling the panel').toBe(0);
		await sheet.evaluate((el) => { el.scrollTop = 0; });
		await field.tap();
		await page.evaluate(() => {
			const vv = window.visualViewport as VisualViewport;
			Object.defineProperty(vv, 'height', { configurable: true, get: () => 60 });
			vv.dispatchEvent(new Event('resize'));
		});
		await expect.poll(() => hidden(60), 'with the keyboard up').toBe(0);
	});

	// The home bar of an iPhone: 20px along the bottom edge, which no browser here has by itself. The sheet pads itself by it, and
	// a sticky box counts that padding too, so a `bottom` of the same 20px left a second strip with the chat showing in it (#4836).
	test('@mobile over a home bar, nothing of the panel shows under the message field', async ({ page }) => {
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 20 } });
		await page.setViewportSize({ width: 874, height: 292 });
		await open(page, '?modal=1');
		const sheet = page.locator('[data-live-modal-sheet]');
		await expect.poll(() => sheet.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(40);
		expect(await sheet.evaluate((el) => getComputedStyle(el).paddingBottom), 'the home bar is there').toBe('20px');
		for (const part of [0, 0.5, 1]) {
			await sheet.evaluate((el, part) => { el.scrollTop = (el.scrollHeight - el.clientHeight) * part; }, part);
			await expect.poll(() => sheet.locator('.panel-dock').evaluate((el) => window.innerHeight - el.getBoundingClientRect().bottom), `scrolled to ${part}`).toBe(20);
		}
	});
});
