import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { CAP, NAME_HEIGHT, NAME_WIDTH } from '../src/components/site/brand-lockup.generated';
import { expect, test } from './studio-fixture';

// The Feybon logo in the site's header and footer follows the SITE's theme, not the visitor's
// operating system. Each test sets the two against each other: the symbol's lines are navy or sky
// blue, and the wrong one nearly vanishes (navy on the near-black page is 1.66:1).
//
// The check reads PIXELS. The symbol used to be an <img>, whose inside no computed style can see,
// and the engines were free to disagree about it. The footers and the phone menu draw the header's symbol
// by its id, and the name is a mask in the stylesheet, so a blank one shows here too.

const NAVY = [0, 61, 102];
const SKY = [79, 168, 218];

/** The colors at `points` (0 to 1, both ways) of `selector`, read from a copy of it drawn `width` by `height`. */
async function colorsAt(page: Page, selector: string, width: number, height: number, points: number[][]) {
	// Nothing here may wait on a promise in the page: with script off, Firefox never settles one.
	await page.locator(selector).first().evaluate((el, [w, h]) => {
		document.querySelector('#mark-under-test')?.remove();
		const ground = document.createElement('div');
		ground.id = 'mark-under-test';
		ground.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;z-index:2147483647;background:var(--bg);color:${getComputedStyle(el).color}`;
		const copy = el.cloneNode(true) as HTMLElement | SVGElement;
		copy.style.cssText = `display:block;width:${w}px;height:${h}px;max-width:none`;
		ground.append(copy);
		document.body.append(ground);
	}, [width, height]);
	const shot = await page.screenshot({ clip: { x: 0, y: 0, width, height } });
	const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	return points.map(([x, y]) => {
		const at = (Math.round(y * info.height) * info.width + Math.round(x * info.width)) * info.channels;
		return [...data.subarray(at, at + 3)];
	});
}

/** The middle of each of the symbol's four lines. */
const NEAR = 40.65 / 128, FAR = 87.35 / 128;
const LINES = [[FAR, NEAR], [FAR, FAR], [NEAR, FAR], [NEAR, NEAR]];
/** The capital F below its lower arm: on the stem, and on the blank to the right of it. */
const F_POINTS = [8, 24].map((x) => [x / NAME_WIDTH, (NAME_HEIGHT / 2 + CAP / 4) / NAME_HEIGHT]);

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

function same(what: string, got: number[], want: readonly number[]) {
	for (const i of [0, 1, 2]) expect(Math.abs(got[i] - want[i]), `${what} is rgb(${got}), wanted rgb(${want})`).toBeLessThan(12);
}

/** The logo's lines are `want`, and its name is in the page's heading color. */
async function expectLogo(page: Page, place: string, want: readonly number[]) {
	for (const got of await colorsAt(page, `${place} svg`, 256, 256, LINES)) same(`${place} line`, got, want);
	const [heading, ground] = await page.evaluate(() => {
		const probe = document.body.appendChild(document.createElement('i'));
		const colors = ['--text-heading', '--bg'].map((token) => {
			probe.style.color = `var(${token})`;
			return getComputedStyle(probe).color;
		});
		probe.remove();
		return colors.map((c) => (c.match(/\d+/g) ?? []).map(Number));
	});
	const [stem, blank] = await colorsAt(page, `${place} .brand-name`, 240, Math.round((240 * NAME_HEIGHT) / NAME_WIDTH), F_POINTS);
	same(`${place} name`, stem, heading);
	same(`${place} blank beside the F`, blank, ground);
}

// Two titles, because the `desktop` project skips every title that names a WebKit project.
for (const tags of ['@smoke @gecko', '@phone-smoke @webkit-phone @webkit-tablet']) {
	for (const c of CASES) {
		test(`${tags} the logo follows the site: system ${c.os}, site ${c.mode}, palette ${c.palette}`, async ({ page }) => {
			await visit(page, '/features/', c);
			for (const place of ['.sh-brand-logo', '.foot .brand-logo']) await expectLogo(page, place, c.line);
		});
	}

	// Each of these pages writes its own footer.
	for (const path of ['/', '/comparison/', '/libraries/']) {
		test(`${tags} the footer logo on ${path} follows the site: system light, site dark`, async ({ page }) => {
			await visit(page, path, CASES[0]);
			await expectLogo(page, '.foot .brand-logo', SKY);
		});
	}

	for (const c of CASES) {
		test(`${tags} the printed footer keeps the lettering: site ${c.mode}, palette ${c.palette}`, async ({ page }) => {
			await visit(page, '/features/', c);
			await page.emulateMedia({ media: 'print' });
			// The lettering, in the page's heading color: the logo test above, on the printed page.
			await expectLogo(page, '.foot .brand-logo', c.line);
			// Text, so the browser keeps it with backgrounds off and darkens it on white. A mask would vanish or print as a bar.
			const css = await page.locator('.foot .brand-name').evaluate((el) => {
				const box = getComputedStyle(el), text = getComputedStyle(el, '::before');
				return { text: text.content, font: text.fontFamily, mask: box.maskImage || box.webkitMaskImage, split: box.breakInside };
			});
			expect(css).toMatchObject({ text: '"Feybon"', mask: 'none', split: 'avoid' });
			expect(css.font).toMatch(/^"?Feybon Name/);
			expect(await page.evaluate(() => [...document.fonts].some((f) => f.family.includes('Feybon Name') && f.status === 'loaded'))).toBe(true);
		});
	}

	test(`${tags} the logo in the phone menu follows the site: system light, site dark`, async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await visit(page, '/features/', CASES[0]);
		const logo = page.getByRole('dialog').locator('.brand-lockup');
		// The button is in the page before its script is: click until the menu answers.
		await expect(async () => {
			if (!(await logo.isVisible())) await page.locator('header').getByRole('button', { name: 'Menu', exact: true }).click();
			await expect(logo).toBeVisible({ timeout: 1000 });
		}).toPass();
		await expectLogo(page, '[role=dialog] .brand-lockup', SKY);
	});

	test.describe('without JavaScript', () => {
		// No saved storage: seeding it opens the site first, and with script off Firefox never finishes that load.
		test.use({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
		// A script applies the site's setting, so without one this page is light on every system. The logo must match it.
		test(`${tags} the logo matches the light page: system dark`, async ({ page }) => {
			await page.emulateMedia({ colorScheme: 'dark' });
			await page.goto('/features/');
			await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
			for (const place of ['.sh-brand-logo', '.foot .brand-logo']) await expectLogo(page, place, NAVY);
		});
	});
}
