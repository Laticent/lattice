import { expect, type Page, test } from '@playwright/test';
import { controlReady } from './studio-fixture';

// A PHONE HELD SIDEWAYS: NOTHING TO READ OR PRESS UNDER THE CAMERA CUTOUT.
//
// These pages draw to the screen's edges (`viewport-fit=cover`), so an iPhone held sideways hands them 59 px on each side
// that the cutout can cover. The page's side padding was a flat 24 px, and the cutout hid the start of the home page's
// email form (iPhone Simulator, harness run 52488531793 on #4755). `.wrap` (styles/landing.css), the site header and its
// menu now keep clear of it. Only Chromium can set the insets from a test, over CDP, so the checks of the cutout run there
// alone. The last two, a finger's tap on the menu, run in WebKit at an iPhone's size, with no insets.

const INSET = 59;

async function openSideways(page: Page, route: string) {
	await page.setViewportSize({ width: 874, height: 402 });
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: INSET, right: INSET } });
	await page.goto(route, { waitUntil: 'load' });
	await page.evaluate(() => document.fonts.ready);
	// Read the insets back: a refused override would pass on a page that has none.
	const sides = await page.evaluate(() => {
		const probe = document.body.appendChild(document.createElement('div'));
		probe.style.cssText = 'position:fixed;padding:0 env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)';
		const { paddingLeft, paddingRight } = getComputedStyle(probe);
		probe.remove();
		return [paddingLeft, paddingRight];
	});
	expect(sides).toEqual([`${INSET}px`, `${INSET}px`]);
}

/** The text and controls inside `root` whose visible part reaches into the insets, and how many were looked at. */
function underCutout(page: Page, root: string) {
	return page.locator(root).evaluate((scope, inset) => {
		const covered: string[] = [];
		let read = 0;
		const check = (box: DOMRect, holder: Element, what: string) => {
			// A box that scrolls or clips hides what runs past it: count only the part it shows.
			let { left, right } = box;
			for (let el: Element | null = holder; el && el !== document.body; el = el.parentElement) {
				if (getComputedStyle(el).overflowX === 'visible') continue;
				const clip = el.getBoundingClientRect();
				left = Math.max(left, clip.left);
				right = Math.min(right, clip.right);
			}
			if (right - left <= 1 || box.height <= 1 || right <= 0 || left >= innerWidth) return;
			read++;
			if (left < inset - 1 || right > innerWidth - inset + 1) covered.push(`${what} at ${Math.round(left)}-${Math.round(right)}`);
		};
		const shown = (el: Element | null): el is Element => !!el && !el.closest('[aria-hidden="true"], script, style') && el.checkVisibility({ visibilityProperty: true });
		const words = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
		while (words.nextNode()) {
			const text = words.currentNode as Text;
			if (!text.data.trim() || !shown(text.parentElement)) continue;
			const range = document.createRange();
			range.selectNodeContents(text);
			for (const line of range.getClientRects()) check(line, text.parentElement, `"${text.data.trim().slice(0, 40)}"`);
		}
		for (const el of scope.querySelectorAll('a, button, input, select, textarea')) {
			if (shown(el) && el.parentElement) check(el.getBoundingClientRect(), el.parentElement, `<${el.tagName.toLowerCase()}> ${el.textContent?.trim().slice(0, 30)}`);
		}
		return { read, covered };
	}, INSET);
}

for (const route of ['/', '/features/', '/comparison/', '/plugins/', '/libraries/']) {
	test(`@smoke ${route} keeps its text and controls clear of the cutout on a phone held sideways`, async ({ page }) => {
		await openSideways(page, route);
		if (route === '/') {
			// The live demos draw only in the browser: the page is whole once each has. Only a drawn one holds a slide's
			// frame; the box that keeps its place until then does not.
			const demos = page.locator('astro-island[component-export$="Live"]');
			expect(await demos.count(), 'the live demos').toBeGreaterThan(1);
			for (const demo of await demos.all()) {
				await demo.locator('..').scrollIntoViewIfNeeded(); // the island itself has no box
				await expect(demo.locator('iframe').first(), `${await demo.getAttribute('component-export')} drew`).toBeAttached({ timeout: 30_000 });
			}
		}
		const { read, covered } = await underCutout(page, 'body');
		expect(read, 'the page has text to check').toBeGreaterThan(20);
		expect(covered, `${route}: under the cutout`).toEqual([]);
	});
}

test('@smoke the site menu keeps its links and Close button clear of the cutout on a phone held sideways', async ({ page }) => {
	await openSideways(page, '/');
	const menu = page.getByRole('dialog', { name: 'Feybon' });
	await expect(async () => {
		if (!(await menu.isVisible())) await page.getByRole('button', { name: 'Menu', exact: true }).click();
		await expect(menu).toBeVisible({ timeout: 1000 });
	}).toPass();
	await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
	const { read, covered } = await underCutout(page, '[role="dialog"]');
	expect(read, 'the menu has links to check').toBeGreaterThan(10);
	expect(covered, 'the menu: under the cutout').toEqual([]);
});

/** One tap on Menu and one on Close, never a second try. The page counts the touches: a click that stood in for one fails. */
async function tapMenuOpenAndShut(page: Page) {
	await page.evaluate(() => {
		addEventListener('touchstart', () => document.documentElement.setAttribute('data-touches', String(Number(document.documentElement.getAttribute('data-touches') ?? 0) + 1)), true);
	});
	const trigger = page.getByRole('button', { name: 'Menu', exact: true });
	await controlReady(trigger);
	await trigger.tap();
	const menu = page.getByRole('dialog', { name: 'Feybon' });
	await expect(menu).toBeVisible();
	await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
	const close = menu.getByRole('button', { name: 'Close' });
	const right = await close.evaluate((el) => innerWidth - el.getBoundingClientRect().right);
	await close.tap();
	await expect(menu).toHaveCount(0);
	await expect(page.locator('html'), 'both were touches').toHaveAttribute('data-touches', '2');
	return right;
}

test.describe('with a touch screen', () => {
	test.use({ hasTouch: true });
	test('@smoke a tap opens the site menu and a tap on Close shuts it, with the cutout beside it', async ({ page }) => {
		await openSideways(page, '/');
		expect(await tapMenuOpenAndShut(page), 'Close sits clear of the cutout').toBeGreaterThanOrEqual(INSET);
	});
});

// The same two taps in WebKit, at an iPhone's size. It cannot set the insets, so this is the menu with no side room.
for (const [held, size] of [
	['upright', { width: 393, height: 659 }],
	['sideways', { width: 852, height: 393 }],
] as const) {
	test(`@phone-smoke @webkit-phone a tap opens the site menu and a tap on Close shuts it, held ${held}`, async ({ page }) => {
		await page.setViewportSize(size);
		await page.goto('/');
		await tapMenuOpenAndShut(page);
	});
}
