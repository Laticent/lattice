import { expect, test } from '@playwright/test';

// NO PAGE IS WIDER THAN A 320 PX WINDOW — on the six the docs reader audit found wider.
//
// The audit loaded every route at 320 px and six scrolled sideways, by 6 to 74 px
// (engineering/decisions/2026-12-04-docs-reader-audit.md §5.6, page-census.csv; #3785 slice 0e).
// The causes were four, each fixed at its root: a grid track sized to its widest child's minimum
// (the catalog groups, the Learn lists, the Vetrina board: `minmax(0, 1fr)`), long inline code that
// could not break (`overflow-wrap: anywhere`), and a layout card's header row that could not wrap.
// The sweep over every route at five widths is slice 7's; these six hold the fixes until then.

for (const route of [
	'/components/',
	'/components/chart/heatmap/',
	'/components/chart/quadrant/',
	'/libraries/segno-languages/learn/',
	'/libraries/vetrina/',
	'/plugins/',
]) {
	test(`@smoke @crosswidth @webkit-phone @webkit-tablet @gecko ${route} is no wider than a 320 px window`, async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 720 });
		await page.goto(route, { waitUntil: 'load' });
		await page.evaluate(() => document.fonts.ready);
		const { scroll, client, culprit } = await page.evaluate(() => {
			const html = document.documentElement;
			const W = html.clientWidth;
			// Name the outermost element past the right edge that no scrolling box contains.
			let culprit = '';
			for (const el of document.querySelectorAll('body *')) {
				if (el.getBoundingClientRect().right <= W + 0.5) continue;
				let a = el.parentElement;
				let contained = false;
				while (a && a !== html) {
					if (getComputedStyle(a).overflowX !== 'visible' || a.getBoundingClientRect().right > W + 0.5) {
						contained = true;
						break;
					}
					a = a.parentElement;
				}
				if (!contained) {
					culprit = `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`;
					break;
				}
			}
			return { scroll: html.scrollWidth, client: W, culprit };
		});
		expect(scroll - client, `${route} scrolls sideways at 320 px; the widest element: ${culprit}`).toBe(0);
	});
}
