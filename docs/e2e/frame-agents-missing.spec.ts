import { expect, expectNotice, gotoStudio, noNotice, test } from './studio-fixture';

// The preview frames' agents ride in one fetched file (lib/core/frame-agents.mjs). Before it, they
// were inline and ran whatever else failed to load; a file that 404s after a deploy, or a load the
// browser refuses, must not leave a blank pane or a blank projector (found by the inversion lens on
// #3307). A real 404, not an abort: it is what a stale page meets.
const missing = async (context: import('@playwright/test').BrowserContext) =>
	context.route('**/lattice-frame-agents.js', (r) => r.fulfill({ status: 404, body: 'not found' }));

test('a preview whose agents file is missing still shows its slides @crosswidth @webkit-tablet @gecko', async ({ page, context }) => {
	await missing(context);
	// The Playground's filmstrip (deck-preview.js), the frame that hid its slides until the fit agent ran.
	await page.goto('/playground/');
	const frame = page.frameLocator('iframe[title]').first();
	await expect(frame.locator('.lattice > section').first()).toBeAttached();
	await expect(frame.locator('.lattice')).toHaveCSS('visibility', 'visible');
});

test('a Stage whose agents file is missing shows the deck and tells the presenter @crosswidth @webkit-tablet @gecko', async ({ page, context }) => {
	// On Playwright's clock, so the Stage's 20 s ready deadline can be stepped past rather than slept through (HARD RULE #32).
	await page.clock.install();
	await gotoStudio(page);
	await missing(context);
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog).toBeVisible();
	const launcher = dialog.getByRole('button', { name: 'Stage', exact: true });
	test.skip((await launcher.count()) === 0, 'the Stage is not offered below the md breakpoint');
	const popup = context.waitForEvent('page');
	await launcher.click();
	const stage = await popup;
	// Chromium stops parsing the written document at the failed script and never fires `load`, so there
	// the opener's deadline (stage-window.js AGENTS_DEADLINE_MS, 10 s) is what answers.
	await expect(stage.locator('#latt-stage')).toBeVisible({ timeout: 20_000 });
	// The notice is raised in the Studio, the Stage's opener, so it is in this page's log.
	await expectNotice(page, /could not load its player/, { timeout: 20_000 });
	// The Stage stays open on the unfitted deck, so the console shows the captions and the rail again (#3465).
	await expect(dialog.getByRole('group', { name: /Deck progress/ })).toBeVisible();
	// And says one thing: past the ready deadline, no second notice contradicts the advice to reload.
	await page.clock.runFor(25_000);
	expect(await noNotice(page, /has not started/)).toBe(true);
});
