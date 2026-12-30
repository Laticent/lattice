import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { expect, test } from './studio-fixture';

// The Feybon symbol in the site's header and footer follows the SITE's theme, not the visitor's
// operating system. Each test sets the two against each other: the symbol's lines are navy or sky
// blue, and the wrong one nearly vanishes (navy on the near-black page is 1.66:1).
//
// The check reads PIXELS. The symbol used to be an <img>, whose inside no computed style can see,
// and the engines were free to disagree about it.

const NAVY = [0, 61, 102];
const SKY = [79, 168, 218];

/** The color on the middle of the symbol's upper right line, read from a copy of it drawn at 256 px. */
async function lineColor(page: Page, selector: string) {
	await page.locator(selector).first().evaluate(async (el) => {
		document.querySelector('#mark-under-test')?.remove();
		const copy = el.cloneNode(true) as HTMLElement | SVGElement;
		copy.id = 'mark-under-test';
		copy.style.cssText = 'position:fixed;left:0;top:0;width:256px;height:256px;max-width:none;z-index:2147483647;background:var(--bg)';
		document.body.append(copy);
		if (copy instanceof HTMLImageElement) await copy.decode();
	});
	const shot = await page.locator('#mark-under-test').screenshot();
	const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	const at = (Math.round((40.65 / 128) * info.height) * info.width + Math.round((87.35 / 128) * info.width)) * info.channels;
	return [...data.subarray(at, at + 3)];
}

const CASES = [
	{ os: 'light', mode: 'dark', palette: 'cuoio', line: SKY },
	{ os: 'dark', mode: 'light', palette: 'cuoio', line: NAVY },
	// This palette's page is white in both modes, so its lines stay navy.
	{ os: 'dark', mode: 'dark', palette: 'a11y-deuteranopia', line: NAVY },
] as const;

for (const c of CASES) {
	// Two titles, because the `desktop` project skips every title that names a WebKit project.
	for (const tags of ['@smoke @gecko', '@phone-smoke @webkit-phone @webkit-tablet']) {
		test(`${tags} the symbol follows the site: system ${c.os}, site ${c.mode}, palette ${c.palette}`, async ({ page }) => {
			await page.emulateMedia({ colorScheme: c.os });
			await page.addInitScript(({ mode, palette }) => {
				localStorage.setItem('feybon-docs-mode', mode);
				localStorage.setItem('feybon-docs-palette', palette);
			}, c);
			await page.goto('/features/');
			await expect(page.locator('html')).toHaveAttribute('data-palette', c.palette);
			for (const place of ['.sh-brand-logo', '.foot .brand-logo']) {
				const got = await lineColor(page, place);
				for (const i of [0, 1, 2]) expect(Math.abs(got[i] - c.line[i]), `${place} line is rgb(${got}), wanted rgb(${c.line})`).toBeLessThan(12);
			}
		});
	}
}
