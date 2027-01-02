import { localRelay } from './live-relay';
import { CHROME, enterPresent, expect, expectNotice, gotoStudio, livePreview, noNotice, persistedSource, test, typeDeck } from './studio-fixture';

// #1242 — a tab open across a deploy, or a dropped connection. Superseded build assets are
// deleted (feybon.com is GitHub Pages, which serves only the current deployment), so a
// lazy chunk the tab has never loaded resolves to a 404. The generic card said "Feybon
// Studio hit an unexpected error … Try again" — and a retry cannot work for ANY cause,
// because the module map caches the rejection for the document's lifetime.
//
// Tagged `@webkit-phone` as well as running on desktop: the motivating surface is iOS
// Safari, and playwright.config.ts exists on the premise that a Chromium project cannot
// stand in for engine behavior. WebKit words this failure differently ("Importing a module
// script failed."), so running it there is what makes the matcher's iOS pattern a committed
// fact rather than a literal in a unit test.
//
// The 404 is answered by the browser, on the real built app. What this does NOT reproduce is
// the tab-restore path that CREATES a stale tab — that needs two deploys and a device, and
// stays UNVERIFIED (HARD RULE #23).
test('a lazy chunk that never loads offers a reload that actually reloads (#1242) @webkit-phone', async ({ page }) => {
	await gotoStudio(page);

	// Armed AFTER the initial load, so the shell boots normally and only the on-demand import
	// fails — exactly the real shape.
	await page.route(/\/_astro\/Foundry\.[^/]*\.js/, (route) => route.fulfill({ status: 404, body: '' }));

	await page.getByRole('button', { name: CHROME.workspaceLauncher }).click();
	await page.getByRole('menuitem', { name: /Foundry/ }).click();

	// The page is already looking for a version that is whole, and says so. Nothing else on it works, so nothing else is offered.
	const line = page.getByRole('status').filter({ hasText: 'getting a complete copy' });
	await expect(line).toBeVisible();
	// It must not assert a cause the error cannot establish: a 404, a 403, a 500 and being
	// offline are byte-identical at this layer.
	await expect(line).not.toContainText(/updated|newer version|shipped/i);
	// Nor read as a crash, nor offer the doomed retry.
	await expect(line).not.toContainText(/hit an unexpected error/i);
	await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);

	// The button must NAVIGATE, not just exist. Asserting its presence alone let a swap to the
	// boundary's `reset()` — which re-throws instantly — keep both tiers green. The page's own move goes to a
	// `?__fresh=` address, so a plain address is the button's.
	const pressed = page.waitForRequest((r) => r.isNavigationRequest() && r.frame() === page.mainFrame());
	await line.getByRole('button', { name: 'Reload' }).click();
	expect((await pressed).url()).not.toMatch(/__fresh=/);
	await expect(page.getByRole('button', { name: CHROME.workspaceLauncher })).toBeVisible();
});

// The boundary covers exactly ONE surface: `Foundry` is the only React.lazy a stale tab can
// reach (the Editor is warmed at hydration). Every other failure of this kind is an
// `await import()` inside an event handler, which never reaches a boundary — it lands in a
// notice that blames the deck. Share is the highest-stakes of those: twelve export rows funnel
// through one catch that used to echo the engine's raw text, hashed asset URL and all.
test('an export whose chunk never loads blames the load, not the deck (#1242)', async ({ page }) => {
	await gotoStudio(page);
	await page.route(/\/_astro\/deck-export\.[^/]*\.js/, (route) => route.fulfill({ status: 404, body: '' }));

	await page.getByRole('button', { name: 'Share' }).click();
	// Scoped to the sheet: the Share sheet keeps the page `inert` while open, not `aria-hidden`, and
	// Playwright's role query still finds inert elements, so the header's deck switcher (named after
	// the welcome deck) matched first.
	await page.getByRole('dialog').getByRole('button', { name: /Markdown/ }).first().click();

	await expectNotice(page, /couldn't load part of the app/i, { timeout: 15_000 });
	// The defect this replaces: the raw engine string, hashed URL and all.
	expect(await noNotice(page, /dynamically imported module|_astro/i)).toBe(true);
});

// A tab that outlived a deploy, in the preview: the owner's iPhone report (2026-12-05, a deck of heatmaps, slide 43 of
// 50). Each deploy replaces `/playground/v/<hash>/`, so a chart kernel this tab has not loaded yet answers 404. Reproduced
// against feybon.com itself with a Studio booted from the 15:08 UTC deploy of 2026-12-04: "This preview couldn't render
// — Feybon couldn't load part of the app. Reload to continue." in Chromium and WebKit. The Studio writes the deck on
// `pagehide`, so its preview swaps onto the live page by itself (chunk-load.ts `recoverStaleDeploy`).
//
// The deploy is staged in two parts, both on the real built app. Its deleted file: the heatmap kernel answers 404 until
// the deploy lands. Its new page: the live page the probe fetches (`?__fresh=`) names another island bundle and another
// engine directory, as every deploy that changes the Studio or the engine does. The swap then loads the real page,
// which this build serves whole.
const HEATMAP_DECK = [
	'## One',
	'',
	'---',
	'',
	'## Two',
	'',
	'---',
	'',
	'<!-- @meta{layout=heatmap} -->',
	'',
	'## Where it concentrates.',
	'',
	'|  | Col A | Col B |',
	'| --- | --: | --: |',
	'| First row | 12 | 34 |',
	'| Second row | 21 | 43 |',
].join('\n');
const KERNEL = /\/esm\/chart-heatmap\.js(\?|$)/;
const PROBE = /[?&]__fresh=/;

test('a preview in a tab that outlived a deploy swaps onto the live page, keeping the deck (#1242) @crosswidth @webkit-phone', async ({ page }) => {
	await gotoStudio(page);
	let deployed = false;
	await page.route(KERNEL, (route) => (deployed ? route.continue() : route.fulfill({ status: 404, body: '' })));
	await page.route(PROBE, async (route) => {
		if (route.request().resourceType() === 'document') return route.continue();
		const live = await route.fetch();
		const html = (await live.text())
			.replace(/\/playground\/v\/[0-9a-f]+\//g, '/playground/v/0ddba11deploy/')
			.replace(/\/_astro\/StudioIsland\.[^"'\s]+\.js/g, '/_astro/StudioIsland.NEWDEPLOY.js');
		deployed = true;
		return route.fulfill({ response: live, body: html });
	});

	// The swap is a navigation, and it can land before typing returns, so the listener goes on first. Its BUDGET starts
	// after typing: under load (8 workers on 4 cores, with and without CPU burners) typeDeck alone took 6.7 to 11.3 s and
	// the swap after it 1.1 to 6.1 s, so a `waitForEvent('load')` armed here spent its 15 s mostly on typing and timed
	// out with the swap still on its way.
	let swapped = false;
	page.once('load', () => {
		swapped = true;
	});
	await typeDeck(page, HEATMAP_DECK);
	// No read of the page between the edit and the swap: the swap destroys the page any read would run in. That the
	// deck was saved on the way out is what the next page shows.
	await expect.poll(() => swapped, { message: 'the stale tab swaps onto the live page' }).toBe(true);

	// The new page: the deck, the slide the author was on, and the chart, with no card and no button to press.
	expect(page.url()).not.toMatch(PROBE);
	expect(await persistedSource(page)).toContain('| Second row | 21 | 43 |');
	await expect(livePreview(page).getByText('Where it concentrates.')).toBeVisible({ timeout: 45_000 });
	// The kernel that 404ed before the swap drew the chart: four cells, one per value.
	await expect(livePreview(page).locator('.heatmap-cell')).toHaveCount(4);
	await expect(page.locator('.nacre-failed')).toHaveCount(0);
});

test('a preview in a tab that is current keeps its card: the live page still names its files (#1242)', async ({ page }) => {
	await gotoStudio(page);
	const url = page.url();
	let navigated = false;
	page.on('framenavigated', (f) => {
		if (f === page.mainFrame()) navigated = true;
	});
	await page.route(KERNEL, (route) => route.fulfill({ status: 404, body: '' }));

	await typeDeck(page, HEATMAP_DECK);
	// The probe answered with this very page, so the failure is the network's: no swap, and the card says to reload.
	// The hook writes its verdict once decided, so the absence checks after it have a signal to wait on.
	await expect(page.locator('html')).toHaveAttribute('data-stale-deploy', 'current', { timeout: 30_000 });
	await expect(page.locator('.nacre-failed__text')).toContainText("couldn't load part of the app. Reload to continue.");
	await expect(page.locator('.nacre-failed__text')).not.toContainText('..');
	expect(navigated).toBe(false);
	expect(page.url()).toBe(url);
});

const EDITOR = /\/_astro\/Editor\.[^/]*\.js/;
const FOUNDRY = /\/_astro\/Foundry\.[^/]*\.js/;
/** Marks this page, so a test can tell it is still the same one. */
const mark = (page: import('@playwright/test').Page) => page.evaluate(() => void ((window as { __same?: boolean }).__same = true));
const same = (page: import('@playwright/test').Page) => page.evaluate(() => (window as { __same?: boolean }).__same === true);

// A missing part must not end a talk. The author starts presenting before the editor's file came, and then it is a 404.
test('a part that does not load while you present leaves the slides up, and arrives later', async ({ page }) => {
	let asked = 0;
	let there = false;
	let answer = () => {};
	const held = new Promise<void>((resolve) => (answer = resolve));
	await page.route(EDITOR, async (route) => {
		asked++;
		await held;
		return there ? route.continue() : route.fulfill({ status: 404, body: '' });
	});
	await gotoStudio(page);
	await mark(page);
	const present = await enterPresent(page);
	await expect(present.getByRole('button', { name: /^Highlight (on|off)/ })).toBeVisible();
	answer();
	const first = asked;
	// The page asked again, so the failure is behind it, and the talk goes on.
	await expect.poll(() => asked, { timeout: 30_000 }).toBeGreaterThan(first);
	await expect(present).toBeVisible();
	there = true;
	await expect(page.locator('#studio-pane-editor .cm-content')).toBeAttached({ timeout: 30_000 });
	await expect(present).toBeVisible();
	expect(await same(page)).toBe(true);
});

test('a part that does not load in a live session leaves the session up, and arrives later', async ({ page, context }) => {
	test.setTimeout(120_000);
	await localRelay().attach(context);
	await gotoStudio(page);
	await mark(page);
	await page.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
	await page.locator('#live-start-name').fill('Host');
	await page.getByRole('button', { name: 'Start live session' }).click();
	await expect(page.getByText('In this session (1/4)')).toBeVisible({ timeout: 30_000 });
	let asked = 0;
	let there = false;
	await page.route(FOUNDRY, (route) => {
		asked++;
		return there ? route.continue() : route.fulfill({ status: 404, body: '' });
	});
	await page.getByRole('button', { name: CHROME.workspaceLauncher }).click();
	await page.getByRole('menuitem', { name: /Foundry/ }).click();
	await expect.poll(() => asked, { timeout: 30_000 }).toBeGreaterThan(1);
	await expect(page.getByText('Loading the Foundry studio…')).toBeVisible();
	there = true;
	await expect(page.getByText('Loading the Foundry studio…')).toBeHidden({ timeout: 30_000 });
	await expect(page.getByText('getting a complete copy')).toHaveCount(0);
	expect(await same(page)).toBe(true);
});

test('words typed a moment before the Studio goes down are in the deck on the page that follows', async ({ page }) => {
	// The save that waits for a pause in typing never comes: only the one the Studio makes on its way down is left.
	await page.addInitScript(() => {
		const real = window.setTimeout.bind(window);
		window.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => ((window as { __noAutosave?: boolean }).__noAutosave && ms === 400 ? 0 : real(fn, ms, ...rest))) as typeof window.setTimeout;
	});
	await gotoStudio(page);
	await page.route(FOUNDRY, (route) => route.fulfill({ status: 404, body: '' }));
	await typeDeck(page, '# First words\n');
	await expect.poll(() => persistedSource(page)).toContain('First words');
	await page.evaluate(() => void ((window as { __noAutosave?: boolean }).__noAutosave = true));
	await typeDeck(page, '# Last words\n');
	expect(await persistedSource(page), 'not saved yet').not.toContain('Last words');
	await page.getByRole('button', { name: CHROME.workspaceLauncher }).click();
	await page.getByRole('menuitem', { name: /Foundry/ }).click();
	await page.getByRole('button', { name: 'Reload' }).click();
	await gotoStudio(page);
	expect(await persistedSource(page)).toContain('Last words');
});
