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

/** The color on the middle of each of the symbol's four lines, read from a copy of it drawn at 256 px. */
async function lineColors(page: Page, selector: string) {
	// Nothing here may wait on a promise in the page: with script off, Firefox never settles one.
	await page.locator(selector).first().evaluate((el) => {
		document.querySelector('#mark-under-test')?.remove();
		const copy = el.cloneNode(true) as HTMLElement | SVGElement;
		copy.id = 'mark-under-test';
		copy.style.cssText = 'position:fixed;left:0;top:0;width:256px;height:256px;max-width:none;z-index:2147483647;background:var(--bg)';
		document.body.append(copy);
	});
	const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 256, height: 256 } });
	const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	const near = 40.65 / 128, far = 87.35 / 128;
	return [[far, near], [far, far], [near, far], [near, near]].map(([x, y]) => {
		const at = (Math.round(y * info.height) * info.width + Math.round(x * info.width)) * info.channels;
		return [...data.subarray(at, at + 3)];
	});
}

const CASES = [
	{ os: 'light', mode: 'dark', palette: 'cuoio', line: SKY },
	{ os: 'dark', mode: 'light', palette: 'cuoio', line: NAVY },
	// This palette's page is white in both modes, so its lines stay navy.
	{ os: 'dark', mode: 'dark', palette: 'a11y-deuteranopia', line: NAVY },
] as const;

type Case = (typeof CASES)[number];

/** Open the site with the system on one scheme and the site's own setting on the other. */
async function visit(page: Page, path: string, c: Case) {
	await page.emulateMedia({ colorScheme: c.os });
	await page.addInitScript(({ mode, palette }) => {
		localStorage.setItem('feybon-docs-mode', mode);
		localStorage.setItem('feybon-docs-palette', palette);
	}, c);
	await page.goto(path);
	await expect(page.locator('html')).toHaveAttribute('data-palette', c.palette);
}

async function expectLine(page: Page, place: string, want: readonly number[]) {
	for (const got of await lineColors(page, place)) for (const i of [0, 1, 2]) expect(Math.abs(got[i] - want[i]), `${place} line is rgb(${got}), wanted rgb(${want})`).toBeLessThan(12);
}

// Two titles, because the `desktop` project skips every title that names a WebKit project.
for (const tags of ['@smoke @gecko', '@phone-smoke @webkit-phone @webkit-tablet']) {
	for (const c of CASES) {
		test(`${tags} the symbol follows the site: system ${c.os}, site ${c.mode}, palette ${c.palette}`, async ({ page }) => {
			await visit(page, '/features/', c);
			for (const place of ['.sh-brand-logo', '.foot .brand-logo']) await expectLine(page, place, c.line);
		});
	}

	// Each of these pages writes its own footer.
	for (const path of ['/', '/comparison/', '/libraries/']) {
		test(`${tags} the footer symbol on ${path} follows the site: system light, site dark`, async ({ page }) => {
			await visit(page, path, CASES[0]);
			await expectLine(page, '.foot .brand-logo', SKY);
		});
	}

	test(`${tags} the symbol in the phone menu follows the site: system light, site dark`, async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await visit(page, '/features/', CASES[0]);
		const symbol = page.getByRole('dialog').locator('svg, img').first();
		// The button is in the page before its script is: click until the menu answers.
		await expect(async () => {
			if (!(await symbol.isVisible())) await page.locator('header').getByRole('button', { name: 'Menu', exact: true }).click();
			await expect(symbol).toBeVisible({ timeout: 1000 });
		}).toPass();
		await symbol.evaluate((el) => el.setAttribute('data-in-menu', ''));
		await expectLine(page, '[data-in-menu]', SKY);
	});

	test.describe('without JavaScript', () => {
		// No saved storage: seeding it opens the site first, and with script off Firefox never finishes that load.
		test.use({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
		// A script applies the site's setting, so without one this page is light on every system. The symbol must match it.
		test(`${tags} the symbol matches the light page: system dark`, async ({ page }) => {
			await page.emulateMedia({ colorScheme: 'dark' });
			await page.goto('/features/');
			await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
			for (const place of ['.sh-brand-logo', '.foot .brand-logo']) await expectLine(page, place, NAVY);
		});
	});
}
