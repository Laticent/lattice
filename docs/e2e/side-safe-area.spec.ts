import { expect, test } from '@playwright/test';

// A PHONE HELD SIDEWAYS: NOTHING TO READ OR PRESS UNDER THE CAMERA CUTOUT.
//
// These pages draw to the screen's edges (`viewport-fit=cover`), so an iPhone held sideways hands them 59 px on each side
// that the cutout can cover. The page's side padding was a flat 24 px, and the cutout hid the start of the home page's
// email form (iPhone Simulator, harness run 52488531793 on #4755). `.wrap` (styles/landing.css) and the site header now
// keep clear of it. Only Chromium can set the insets from a test, over CDP, so no other engine runs this.

const INSET = 59;

for (const route of ['/', '/features/', '/comparison/', '/plugins/', '/libraries/']) {
	test(`@smoke ${route} keeps its text and controls clear of the cutout on a phone held sideways`, async ({ page, context }) => {
		await page.setViewportSize({ width: 874, height: 402 });
		const cdp = await context.newCDPSession(page);
		await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: INSET, right: INSET } });
		await page.goto(route, { waitUntil: 'load' });
		await page.evaluate(() => document.fonts.ready);
		const { sides, read, covered } = await page.evaluate((inset) => {
			// Read the insets back: a refused override would pass on a page that has none.
			const probe = document.body.appendChild(document.createElement('div'));
			probe.style.cssText = 'position:fixed;padding:0 env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)';
			const sides = [getComputedStyle(probe).paddingLeft, getComputedStyle(probe).paddingRight];
			probe.remove();
			const covered: string[] = [];
			let read = 0;
			const check = (box: DOMRect, what: string) => {
				if (box.width <= 1 || box.height <= 1 || box.right <= 0 || box.left >= innerWidth) return;
				read++;
				if (box.left < inset - 1 || box.right > innerWidth - inset + 1) covered.push(`${what} at ${Math.round(box.left)}-${Math.round(box.right)}`);
			};
			// Text still waiting to fade in counts: it has its place already.
			const shown = (el: Element | null) => !!el && !el.closest('[aria-hidden="true"], script, style') && el.checkVisibility({ visibilityProperty: true });
			const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			while (words.nextNode()) {
				const text = words.currentNode as Text;
				if (!text.data.trim() || !shown(text.parentElement)) continue;
				const range = document.createRange();
				range.selectNodeContents(text);
				check(range.getBoundingClientRect(), `"${text.data.trim().slice(0, 40)}"`);
			}
			for (const el of document.querySelectorAll('a, button, input, select, textarea')) if (shown(el)) check(el.getBoundingClientRect(), `<${el.tagName.toLowerCase()}> ${el.textContent?.trim().slice(0, 30)}`);
			return { sides, read, covered };
		}, INSET);
		expect(sides).toEqual([`${INSET}px`, `${INSET}px`]);
		expect(read, 'the page has text to check').toBeGreaterThan(20);
		expect(covered, `${route}: under the cutout`).toEqual([]);
	});
}
