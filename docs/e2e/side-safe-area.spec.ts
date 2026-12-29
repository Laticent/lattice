import { expect, type Page, test } from '@playwright/test';

// A PHONE HELD SIDEWAYS: NOTHING TO READ OR PRESS UNDER THE CAMERA CUTOUT.
//
// These pages draw to the screen's edges (`viewport-fit=cover`), so an iPhone held sideways hands them 59 px on each side
// that the cutout can cover. The page's side padding was a flat 24 px, and the cutout hid the start of the home page's
// email form (iPhone Simulator, harness run 52488531793 on #4755). `.wrap` (styles/landing.css), the site header and its
// menu now keep clear of it. Only Chromium can set the insets from a test, over CDP, so no other engine runs this.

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
			// Two scenes draw only in the browser: the page is whole once both have. Only a drawn scene holds a slide's
			// frame; the box that keeps its place until then does not.
			for (const scene of ['VenueDemoLive', 'CloseScreensLive']) {
				const island = page.locator(`astro-island[component-export="${scene}"]`);
				await island.scrollIntoViewIfNeeded();
				await expect(island.locator('iframe').first(), `${scene} drew`).toBeAttached({ timeout: 30_000 });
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
