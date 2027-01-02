import { expect, type Page } from '@playwright/test';

/** The strip an iPhone held sideways reserves at each side for its camera cutout (iPhone Simulator, harness run 52509657935). */
export const SIDE_INSET = 62;

/** Reserve the strips for every page opened from here on. Only Chromium can set them from a test, over CDP. */
export async function reserveCutout(page: Page) {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: SIDE_INSET, right: SIDE_INSET } });
}

/** Reserve the strips, then open `route`. */
export async function openWithCutout(page: Page, route: string) {
	await reserveCutout(page);
	await page.goto(route);
	await page.evaluate(() => document.fonts.ready);
	await expectCutout(page);
}

/** The open page has the strips. Ask before measuring, where the test opens the page its own way. */
export async function expectCutout(page: Page) {
	// Read the insets back: a refused override would pass on a page that has none.
	const sides = await page.evaluate(() => {
		const probe = document.body.appendChild(document.createElement('div'));
		probe.style.cssText = 'position:fixed;padding:0 env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)';
		const { paddingLeft, paddingRight } = getComputedStyle(probe);
		probe.remove();
		return [paddingLeft, paddingRight];
	});
	expect(sides).toEqual([`${SIDE_INSET}px`, `${SIDE_INSET}px`]);
}

/** The text, controls and frames inside `root` whose visible part reaches into the strips, and how many were looked at. */
export function underCutout(page: Page, root: string) {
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
		for (const el of scope.querySelectorAll('a, button, input, select, textarea, iframe')) {
			if (shown(el) && el.parentElement) check(el.getBoundingClientRect(), el.parentElement, `<${el.tagName.toLowerCase()}> ${el.textContent?.trim().slice(0, 30)}`);
		}
		return { read, covered };
	}, SIDE_INSET);
}

/** Turn the phone with a panel open: nothing in `panel` may lie in the strips, on either side. `least`: how much it must show at all. */
export async function turnedClear(page: Page, panel: string, least = 4) {
	await reserveCutout(page);
	await page.setViewportSize({ width: 874, height: 338 });
	await expectCutout(page);
	await expect(page.locator(panel)).toBeVisible();
	await expect.poll(async () => (await underCutout(page, panel)).covered, { message: `${panel} keeps clear of the camera` }).toEqual([]);
	expect((await underCutout(page, panel)).read).toBeGreaterThanOrEqual(least);
}
