import type { BrowserContext, Page } from '@playwright/test';
import { expect, FIRST_PAINT_TIMEOUT, test } from './studio-fixture';

// ── A slide engine that fails to load, on the REAL Studio (PR #3385) ──────────────────────────────────────
//
// The engine's import used to fail silently: the frame scheduler swallowed the rejection, so the preview kept
// its loading skeleton for good. DeckPreview now shows its failure card with Retry (DeckPreview.test.tsx pins
// the logic). This asks what only a browser answers (HARD RULE #23): the card appears in the built Studio, a
// person can actually press Retry, and the engine then LOADS. Retry took no click at first: the Studio's preview
// box is `pointer-events: none` (a swipe surface) and the card inherited it.
//
// The service worker is blocked so the routes below meet the engine's requests: a worker answers them from its
// own cache otherwise. Waits are on signals (the card, the engine global, the frame's reveal), never on a
// duration (#32).
//
// NOT `gotoStudio`. It waits for the preview's first painted slide, and with the engine blocked only the newcomer bake
// can paint one, so this spec would pass only while the bake keeps painting first, and fail with "never painted" if it
// did not. The card is this spec's own signal, so it opens the page and waits for that.

test.use({ serviceWorkers: 'block' });

// A COLD BOOT IS WAITED ON WITH THE STUDIO'S FIRST-PAINT BUDGET, never the 15 s default. Three waits here each cover a
// whole Studio boot: the first card, the card after a reload, and the engine on a newly opened page. Measured on Gecko at
// 8 workers on 4 cores with traces recorded (as the nightly records them), 108 runs: the first card took 10.0 s median and
// 15.9 s at worst, past the default; the reloaded card 11.9 s, the new page's engine 12.6 s at worst. FIRST_PAINT_TIMEOUT
// (45 s) is the suite's budget for one cold boot (studio-fixture.ts). Waits after the boot (Retry's engine 2.2 s at worst,
// its Reload 1.5 s) keep the default.
// A test that boots the Studio up to three times needs three boots' budget, as persistence.spec.ts does for two: the
// two tests below that reload and then open a new page ran 55.7 s and 65.2 s at worst, against the 60 s default.
const THREE_BOOTS = 3 * FIRST_PAINT_TIMEOUT;

// The engine's ENTRY, every attempt included: after a failed import, load-engine.ts asks for `engine.js?retry=N`, a
// URL the browser's module map has not cached. PR #3385 measured a plain re-import replaying the failure with no fetch;
// Playwright 1.65's Chromium, WebKit and Gecko fetch it again, so the first test passes either way (#4684,
// followups.d/4684-p1-engine-retry-url-comment.md).
const ENTRY = '**/esm/engine.js*';
// The entry's SUB-FILES. `?retry=N` renames only the entry, so these keep their URLs; a browser build that keeps a failed
// one recovers only on a reload or in a new tab, which is why a failed Retry makes the card offer both.
const SUB_FILES = '**/esm/chunk-*.js';

const card = (page: Page) => page.locator('[aria-label="Live deck preview"] .nacre-failed').first();
// `false` while a navigation is in flight: Reload replaces the document, and an evaluate that straddles the swap throws
// "Execution context was destroyed" (1 run in 20 on webkit-phone). A poll's next turn reads the new document.
const engineLoaded = (page: Page) =>
	page.evaluate(() => !!(window as { FeybonPlayground?: unknown }).FeybonPlayground).catch(() => false);

/** Open the Studio and wait for the failure card's text; show the preview pane on a phone. */
async function openToCard(page: Page): Promise<void> {
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	// Over a box with no slide: the full card. Over the newcomer bake's slide: a bar that keeps the slide in view.
	// Which one depends on whether the bake has revealed, so either reads true.
	await expect(card(page).locator('.nacre-failed__text')).toHaveText(/the slide engine did not load(; check the connection, then Retry|, so edits will not show here)/i, {
		timeout: FIRST_PAINT_TIMEOUT,
	});
	// The browser's own message (a module URL, wider than a phone) belongs to the console, not the card.
	await expect(card(page).locator('.nacre-failed__text')).not.toContainText('engine.js');
	// A phone opens on the editor pane in some postures; the card lives in the preview. Checked here, once the card is
	// up, because the shell (and its pane switch) has certainly mounted by then.
	const previewTab = page.getByRole('button', { name: 'Preview', exact: true }).first();
	if (!(await card(page).isVisible()) && (await previewTab.isVisible())) await previewTab.click();
}

/** Press the card's Reload and wait for the NEW document. `waitForLoadState` alone returns at once, because the old
 *  document is already loaded: a read straight after it saw the OLD card, took it for "the failure survived the
 *  reload", and then read a reloaded page that had recovered (nightly 47274639830, webkit-tablet). The main frame's
 *  navigation fires when the new document commits, so the load state after it is the new document's. */
async function pressReload(page: Page): Promise<void> {
	const navigated = page.waitForEvent('framenavigated', (f) => f === page.mainFrame());
	await card(page).getByRole('button', { name: 'Reload' }).click();
	await navigated;
	await page.waitForLoadState('domcontentloaded');
}

/** The engine is in, the card is gone, and the slide shows. The ENGINE is the signal: a card that clears and a
 *  frame already showing the bake read the same before the engine loads as after. */
async function expectRecovered(page: Page): Promise<void> {
	await expect.poll(() => engineLoaded(page)).toBe(true);
	await expect(card(page)).toHaveCount(0);
	await expect
		.poll(() => page.locator('[aria-label="Live deck preview"] iframe.live').first().evaluate((f: HTMLIFrameElement) => f.style.opacity).catch(() => ''))
		.toBe('1');
}

/** Follow the card's advice as a person does: CLOSE this tab, then open the page again. Left open, the old tab keeps
 *  trying the engine on each render, so once the block lifts it loads the engine and paints in the background. Headless
 *  Firefox runs same-site tabs in one content process, so that work starved the new tab: under load (8 workers on 4
 *  cores) each `evaluate` on it took 1 to 4 s and its engine arrived about 15 s after its first poll (line 160 failed 4 runs
 *  in 108 on main). With the old tab open its engine took 10.9 s at worst over 36 untraced runs; closed, 6.5 s. Closing
 *  the tab is the step the card names, and it removes the work. */
async function openAfresh(page: Page, context: BrowserContext): Promise<Page> {
	await page.close();
	const fresh = await context.newPage();
	await fresh.goto('/studio/', { waitUntil: 'domcontentloaded' });
	return fresh;
}

test('@crosswidth @webkit-phone @webkit-tablet @gecko an engine whose entry fails to load shows the failure card, and Retry loads it', async ({ page }) => {
	// THE ENTRY STAYS UNREACHABLE UNTIL THE PRESS. Lifting the block before the click raced the page's own attempts: each
	// surface that renders calls ensureEngine, so a render could retry by itself the moment the block lifted, load the
	// engine and take the card (and its button) away before the click; or the press joined an attempt that started while
	// blocked and failed with it. Gecko failed 4 runs in 20 that way on PR #2988, whose slower page widened the window,
	// and 0 in 25 on main (#32: a signal, not timing). So a request passes only once the page has seen the press: a
	// capture listener marks it before the button's own handler asks for the entry.
	const isEntry = (url: string) => /\/esm\/engine\.js(\?|$)/.test(url);
	let inFlight = 0;
	page.on('request', (r) => {
		if (isEntry(r.url())) inFlight++;
	});
	const settled = (r: { url(): string }) => {
		if (isEntry(r.url())) inFlight--;
	};
	page.on('requestfinished', settled);
	page.on('requestfailed', settled);
	// Until the listener below is in, no press can have happened, so the block answers at once. Asking the page first
	// cost an `evaluate` per request on a page still booting: under load (8 workers on 4 cores) Gecko took 5.1 s to
	// answer one, and the card that waits on the abort came in past its wait (once in 108 runs).
	let armed = false;
	await page.route(ENTRY, async (route) => {
		if (!armed) return route.abort();
		const pressed = await page.evaluate(() => (window as { __retryPressed?: boolean }).__retryPressed === true).catch(() => false);
		return pressed ? route.continue() : route.abort();
	});
	await openToCard(page);
	// No attempt is in flight, so the press starts its own rather than joining one the block dooms.
	await expect.poll(() => inFlight).toBe(0);
	await page.evaluate(() =>
		document.addEventListener(
			'click',
			(e) => {
				if ((e.target as Element | null)?.closest?.('.nacre-failed__retry')) (window as { __retryPressed?: boolean }).__retryPressed = true;
			},
			true,
		),
	);
	armed = true;
	// A real click on Retry (no `force`, so a box that swallows pointer events fails here) imports the entry under a
	// fresh URL, and the engine loads.
	await card(page).getByRole('button', { name: 'Retry' }).click();
	await expectRecovered(page);
});

// A failed SUB-FILE, the path the card advises. Whether a browser fetches a failed sub-file again on Retry, on a reload or
// only in a new tab depends on the browser's BUILD, not on Feybon: Playwright 1.56's Chromium and Gecko needed a reload
// and its WebKit a new tab, while 1.65's recover a dropped or 503'd sub-file on Retry (Chromium, Gecko) or on a reload
// (WebKit) (PR #3385, measured). So this test asserts the product's promise, which holds on any build:
//   1. The sub-files stay blocked through Retry, so Retry fails on every engine, and the card must then offer Reload and
//      say "reload, or open the page in a new tab".
//   2. With the sub-files reachable, following that advice loads the engine: the reload does, or else a new tab does.
test('@crosswidth @webkit-phone @webkit-tablet @gecko an engine whose sub-file fails offers Reload after a failed Retry, and its advice loads the engine', async ({ page, context }) => {
	test.setTimeout(THREE_BOOTS);
	await page.route(SUB_FILES, (route) => route.abort());
	await openToCard(page);
	await card(page).getByRole('button', { name: 'Retry' }).click();
	await expect(card(page).getByRole('button', { name: 'Reload' })).toBeVisible();
	await expect(card(page).locator('.nacre-failed__text')).toContainText(/still did not load.*reload, or open the page in a new tab/i);
	expect(await engineLoaded(page)).toBe(false);

	await page.unroute(SUB_FILES);
	await pressReload(page);
	// After the reload, the engine loads, or (a build that keeps the failure past a reload) the card is back.
	const failedAgain = card(page).locator('.nacre-failed__text');
	await expect.poll(async () => (await engineLoaded(page)) || (await failedAgain.count()) > 0, { timeout: FIRST_PAINT_TIMEOUT }).toBe(true);
	if (await engineLoaded(page)) {
		const previewTab = page.getByRole('button', { name: 'Preview', exact: true }).first();
		if (!(await page.locator('[aria-label="Live deck preview"] iframe.live').first().isVisible()) && (await previewTab.isVisible())) await previewTab.click();
		await expectRecovered(page);
		return;
	}
	// A build that keeps the failure past a reload: the card says to close the tab and open the page again, with no button;
	// a page the person opens loads it.
	await expect(card(page).locator('.nacre-failed__text')).toContainText(/close this tab and open the page again/i);
	const fresh = await openAfresh(page, context);
	await expect.poll(() => engineLoaded(fresh), { timeout: FIRST_PAINT_TIMEOUT }).toBe(true);
	await expect(card(fresh)).toHaveCount(0);
});

// Real Mobile Safari keeps a failed sub-file failed past a reload, and past a tab the PAGE opens (`window.open`); a tab the
// person opens loads it (the iOS Simulator probe, engine-retry.mjs, PR #3385). No Playwright 1.65 engine keeps it past a
// reload, so this test makes the reload fail by keeping the sub-files blocked through it: the reloaded page must then say
// to close the tab and open the page again, with no button that would fail the same way, and a page opened afresh loads it.
test('@crosswidth @webkit-phone @webkit-tablet @gecko a reload that does not help says to close the tab and open the page again, and a fresh page loads the engine', async ({ page, context }) => {
	test.setTimeout(THREE_BOOTS);
	await page.route(SUB_FILES, (route) => route.abort());
	await openToCard(page);
	await card(page).getByRole('button', { name: 'Retry' }).click();
	await pressReload(page);
	await expect(card(page).locator('.nacre-failed__text')).toContainText(/still did not load after a reload; close this tab and open the page again|still did not load after a reload\. Close this tab and open the page again/i, {
		timeout: FIRST_PAINT_TIMEOUT,
	});
	await expect(card(page).locator('.nacre-failed__retry')).toHaveCount(0);
	expect(await engineLoaded(page)).toBe(false);

	await page.unroute(SUB_FILES);
	const fresh = await openAfresh(page, context);
	await expect.poll(() => engineLoaded(fresh), { timeout: FIRST_PAINT_TIMEOUT }).toBe(true);
	await expect(card(fresh)).toHaveCount(0);
});
