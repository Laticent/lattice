import { expect, test } from '@playwright/test';

// A GLYPH THE SITE PAINTS UNDER A CSS MASK KEEPS ITS COLOR IN HIGH CONTRAST (forced colors).
//
// The site draws an icon as a background in the text color, under a mask. In forced colors a browser repaints every
// background as the page's ground, so the glyph took the color of what it sat on and could not be seen. Chromium did
// that to every `.ico`, to the catalog's menu glyph and to the craft lab's expand glyph; on the home page the
// frames' expand button, an icon and nothing else on a wide screen, was blank. Each glyph now keeps the forced
// color of the words beside it (`forced-color-adjust: preserve-parent-color`), the fix the docs sidebar's arrow got.
//
// Firefox never had the fault (it keeps `currentColor`), and WebKit has no such mode. The spec runs in both
// engines that have one, on five pages that between them carry every kind of glyph. Forced colors here is the
// browser's emulation: a real Windows contrast theme is the docs-forced-colors-windows suite
// (sidebar-forced-colors.spec.ts), which reads the sidebar's arrow. The source's side: src/styles/masked-icons.test.ts.
const GLYPHS = '.ico, .cnav-toggle-bars, [class*="mask:var(--icon-"]';

const PAGES: { path: string; what: string; width: number; marker: string; atLeast: number }[] = [
	{ path: '/', what: 'the home page, whose frames expand by an icon alone', width: 1440, marker: '.live-frame-expand .ico', atLeast: 3 },
	{ path: '/libraries/', what: 'the libraries index, where an icon sets a color of its own', width: 1440, marker: '.cat-trait .ico', atLeast: 40 },
	{ path: '/libraries/battuta/learn/', what: "a library's lessons, their tabs and their links", width: 1440, marker: '.cat-deeper .ico', atLeast: 3 },
	{ path: '/layouts/anchor/title/', what: "a layout's page on a phone, where the menu button shows", width: 390, marker: '.cnav-toggle-bars', atLeast: 1 },
	{ path: '/craft/components/anatomy/', what: "a craft lesson, whose lab expands by an icon alone", width: 1440, marker: '[class*="mask:var(--icon-maximize)"]', atLeast: 1 },
];

for (const { path, what, width, marker, atLeast } of PAGES) {
	for (const colorScheme of ['light', 'dark'] as const) {
		test(`@gecko in high contrast every masked glyph is drawn in the color of its words: ${what} (${colorScheme})`, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 });
			await page.emulateMedia({ forcedColors: 'active', colorScheme });
			await page.goto(path, { waitUntil: 'domcontentloaded' });
			// The craft lab is an island that loads when it nears the viewport; the others are in the page's HTML.
			const island = page.locator('astro-island[component-url*="CraftLab"]').first();
			if (await island.count()) await island.scrollIntoViewIfNeeded();
			await expect(page.locator(marker).first()).toBeAttached();
			if (width < 880) await expect(page.locator(marker).first()).toBeVisible();

			const read = await page.evaluate((selector) => {
				const probe = document.body.appendChild(document.createElement('span'));
				probe.style.color = 'Canvas';
				const ground = getComputedStyle(probe).color;
				probe.remove();
				const glyphs = [...document.querySelectorAll(selector)].map((el) => ({
					glyph: getComputedStyle(el).backgroundColor,
					words: getComputedStyle(el.parentElement as Element).color,
				}));
				return { forced: matchMedia('(forced-colors: active)').matches, ground, glyphs };
			}, GLYPHS);

			expect(read.forced, 'the browser is not in forced colors').toBe(true);
			expect(read.glyphs.length).toBeGreaterThanOrEqual(atLeast);
			// Each glyph in the color of the words beside it, and none in the color of the page.
			expect(read.glyphs.filter((g) => g.glyph !== g.words)).toEqual([]);
			expect(read.glyphs.filter((g) => g.glyph === read.ground)).toEqual([]);
		});
	}
}
