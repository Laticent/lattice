import { expect, type Page, test } from '@playwright/test';
// @ts-expect-error pngjs ships no types
import { PNG } from 'pngjs';
import { pixelsOff, withinSlack } from '../scripts/lib/pixel-slack.mjs';

// THE OPENING SHEET (scripts/split-opening-css.mjs, engineering/decisions/2026-12-27-studio-opening-stylesheet.md). The
// Studio's first paint waits for the part of its stylesheet the opening screen uses; the whole sheet follows without
// blocking, and the app waits for that one. The build proves the two look the same in Chrome, element by element. These
// tests hold the order of events, and the picture in every engine.
const WHOLE = /\/_astro\/landing\.[^/]*\.css$/;
const APP = /\/_astro\/StudioIsland\.[^/]*\.js$/;
const ENGINE = /\/esm\/[^/]*engine[^/]*\.js$/;

/** Hold every request `pattern` matches until the returned function runs. */
async function hold(page: Page, pattern: RegExp): Promise<() => void> {
	let release: () => void = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(pattern, async (route) => {
		await gate;
		await route.continue();
	});
	return release;
}

const shell = (page: Page) => page.locator('#studio-ssr-shell');
const mounted = (page: Page) => page.locator('[aria-label="Live deck preview"] iframe.live');

test('the opening screen is on screen while the whole sheet is still loading, and the app waits for it @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	const release = await hold(page, WHOLE);
	// The app's first module starts the engine download, then waits for the sheet: this request says the app's code is in.
	const appIsIn = page.waitForRequest(ENGINE);
	await page.goto('/studio/', { waitUntil: 'commit' });
	await expect(page.locator('#ssr-slidebox')).toBeVisible();
	await expect.poll(() => page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length)).toBe(1);
	await appIsIn;
	await expect(shell(page)).not.toHaveAttribute('data-handoff', 'chrome');
	await expect(mounted(page)).toHaveCount(0);
	expect(await page.evaluate(() => document.querySelector<HTMLLinkElement>('#studio-sheet')?.media)).toBe('print');
	release();
	await expect(mounted(page)).toBeVisible({ timeout: 45_000 });
	expect(await page.evaluate(() => document.querySelector<HTMLLinkElement>('#studio-sheet')?.media)).toBe('all');
});

for (const colorScheme of ['light', 'dark'] as const) {
	test(`the opening screen (${colorScheme}) looks the same with the opening sheet alone as with both @crosswidth @webkit-phone @webkit-tablet @gecko`, async ({ page }) => {
		// Reduced motion stills the placeholder, so two pictures of the same screen match.
		await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
		// An app that never starts, rather than a request that never ends: a page still loading reports no fonts ready.
		await page.route(APP, (route) => route.fulfill({ contentType: 'text/javascript', body: 'await new Promise(() => {});' }));
		await page.goto('/studio/', { waitUntil: 'commit' });
		await expect(page.locator('#ssr-slidebox')).toBeVisible();
		await page.evaluate(() => window.__studioSheet);
		await page.evaluate(() => document.fonts.ready);
		const both = await page.screenshot();
		// Switched off rather than held, for the same reason.
		const rules = await page.evaluate(() => {
			const sheet = document.querySelector<HTMLLinkElement>('#studio-sheet')?.sheet as CSSStyleSheet;
			sheet.disabled = true;
			return sheet.cssRules.length;
		});
		expect(rules).toBeGreaterThan(0);
		const alone = PNG.sync.read(await page.screenshot());
		// Chrome's repaint can round a pixel or two by one level.
		const off = pixelsOff(PNG.sync.read(both), alone);
		expect(withinSlack(off, alone.width, alone.height), `the opening screen needs a rule the opening sheet lacks: ${off} pixels differ`).toBe(true);
	});
}

test('the whole sheet arriving fetches no font again and restarts no animation @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	await page.route(APP, (route) => route.fulfill({ contentType: 'text/javascript', body: 'await new Promise(() => {});' }));
	const release = await hold(page, WHOLE);
	await page.goto('/studio/', { waitUntil: 'commit' });
	await expect(page.locator('#ssr-slidebox')).toBeVisible();
	// The placeholder is moving: every animation has a start time, which changes when it restarts.
	const state = () => page.evaluate(() => ({ faces: document.fonts.size, starts: document.getAnimations().map((a) => a.startTime) }));
	await expect.poll(async () => (await state()).starts.length > 0 && (await state()).starts.every((t) => t !== null)).toBe(true);
	const before = await state();
	release();
	await page.evaluate(() => window.__studioSheet);
	// Two frames: the whole sheet's styles are applied, and an animation they restart has its new start time.
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
	expect(await page.evaluate(() => document.querySelector<HTMLLinkElement>('#studio-sheet')?.media)).toBe('all');
	expect(await state(), 'the whole sheet added its fonts a second time, or restarted an animation').toEqual(before);
});

test('the app still starts when the whole sheet fails', async ({ page }) => {
	await page.route(WHOLE, (route) => route.abort());
	await page.goto('/studio/', { waitUntil: 'commit' });
	await expect(mounted(page)).toBeVisible({ timeout: 45_000 });
});

test.describe('with scripts off', () => {
	// No stored state either: Firefox runs a script to restore it.
	test.use({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
	test('the page gets its whole stylesheet @webkit-phone @gecko', async ({ page }) => {
		await page.goto('/studio/');
		const sheets = await page.evaluate(() => [...document.styleSheets].map((s) => ({ href: s.href ?? '', media: s.media.mediaText })));
		expect(sheets.filter((s) => WHOLE.test(s.href) && s.media === '')).toHaveLength(1);
	});
});
