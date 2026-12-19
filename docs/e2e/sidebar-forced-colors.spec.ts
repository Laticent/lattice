import fs from 'node:fs';
import path from 'node:path';
import { type Browser, chromium, expect, firefox, test } from '@playwright/test';

/**
 * The docs sidebar's group arrow under a REAL Windows contrast theme (#4350, claim 17). The arrow is a CSS mask
 * painted with `background-color: currentColor` (src/components/SidebarSublist.astro). Under forced colors a
 * browser repaints backgrounds as Canvas, which would hide it; `forced-color-adjust: preserve-parent-color` keeps
 * it in the label's forced color. This spec proves that on Windows itself, not in emulation: the
 * docs-forced-colors-windows platform suite turns the contrast theme on first (scripts/windows-contrast-theme.ps1),
 * and the test fails unless the browser reports `forced-colors: active` with no emulation asked for.
 *
 * Both browsers run HEADED and are launched here, so each reads the theme from Windows the way a reader's browser
 * does. Windows only: no other OS has a contrast theme a test can turn on, and the per-PR checks cover the CSS
 * (src/components/sidebar-sublist.test.ts).
 */
test.skip(process.platform !== 'win32', 'needs a real Windows contrast theme; the docs-forced-colors-windows platform suite runs it');

const engines: [string, () => Promise<Browser>][] = [
	['chromium', () => chromium.launch({ headless: false })],
	['firefox', () => firefox.launch({ headless: false })],
];

for (const [name, launch] of engines) {
	test(`the sidebar arrow shows in its label's color under a real Windows contrast theme, in ${name}`, async () => {
		const browser = await launch();
		try {
			// `forcedColors: null` hands the media feature back to the system. Playwright's default is 'none', which in
			// Chromium overrides Windows' contrast theme (the first run of this suite: Windows reported it ON, Chromium
			// reported forced-colors false, Firefox true).
			const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, forcedColors: null, colorScheme: null });
			await page.goto(new URL('/trust/security/', test.info().project.use.baseURL).href, { waitUntil: 'domcontentloaded' });
			const caret = page.locator('#starlight__sidebar summary .caret').first();
			await expect(caret).toBeVisible();
			const seen = await caret.evaluate((el) => {
				const cs = getComputedStyle(el);
				return {
					forced: matchMedia('(forced-colors: active)').matches,
					caret: cs.backgroundColor,
					label: getComputedStyle(el.parentElement as Element).color,
					canvas: getComputedStyle(document.body).backgroundColor,
					carets: document.querySelectorAll('#starlight__sidebar summary .caret').length,
				};
			});
			const dir = path.resolve(process.cwd(), '..', 'platform-suite-artifacts');
			fs.mkdirSync(dir, { recursive: true });
			await page.locator('#starlight__sidebar').screenshot({ path: path.join(dir, `sidebar-forced-colors-${name}.png`) });
			fs.writeFileSync(path.join(dir, `sidebar-forced-colors-${name}.json`), `${JSON.stringify({ browser: name, version: browser.version(), ...seen }, null, 2)}\n`);
			console.log(`sidebar-forced-colors ${name} ${browser.version()}: ${JSON.stringify(seen)}`);
			expect(seen.forced, 'Windows did not put the browser in forced colors: is the contrast theme on?').toBe(true);
			expect(seen.carets).toBeGreaterThan(10);
			expect(seen.caret, 'the arrow must take its label\'s forced color').toBe(seen.label);
			expect(seen.caret, 'an arrow the color of the page is invisible').not.toBe(seen.canvas);
		} finally {
			await browser.close();
		}
	});
}
