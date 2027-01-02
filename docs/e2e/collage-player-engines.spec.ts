import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, type Page, test } from '@playwright/test';
import { stopped } from './touch-moves';

// The exported player's collage lightbox wheel and digits, in the OTHER two engine families.
// The `@gecko @webkit-tablet` tags are on the TEST TITLES below: playwright.config.ts routes the
// `gecko` and `webkit-tablet` projects by title grep, so a tag in a comment runs nothing there.
//
// `test/integration/export/collage-player.test.js` drives the real export of `examples/collage.md`
// through Puppeteer, which has Chromium only. Its wheel arm ("a plain wheel flick steps the photo
// ... and does not turn the slide behind it") is the one that matters most across engines: the
// player listens for `wheel` on the WINDOW and turns a slide on a decisive flick, and the lightbox
// must stop that event before it gets there (`e.stopPropagation()` in
// `lib/core/collage-lightbox.mjs`). Whether a `wheel` listener on a dialog root reaches a window
// listener the same way, and whether `preventDefault` on it holds, is engine behavior. This spec
// runs the same assertions on the same built file in Firefox and WebKit (#2648 P2).
//
// A CONTROL ARM SITS FIRST. "The deck did not move" proves nothing if the player's wheel listener
// never fires in that engine (it returns early outside Present). So arm 1 wheels the CLOSED deck
// and requires the slide to turn; only then does arm 2's unchanged index mean the lightbox stopped it.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let html = '';

test.beforeAll(async ({ browserName: _engine }, testInfo) => {
	test.setTimeout(300_000);
	const dir = testInfo.outputDir;
	fs.mkdirSync(dir, { recursive: true });
	html = path.join(dir, 'collage.html');
	// Same hand-off as export-subresource-engines.spec.ts: the emulator needs a Chrome binary, and
	// this tier already installs Playwright's.
	const res = spawnSync(process.execPath, [path.join(ROOT, 'feybon.js'), path.join(ROOT, 'examples', 'collage.md'), html, '--player', '-q'], {
		cwd: ROOT,
		encoding: 'utf8',
		timeout: 280_000,
		env: { ...process.env, PUPPETEER_EXECUTABLE_PATH: chromium.executablePath() },
	});
	expect(res.status, `the export itself succeeded — stderr: ${(res.stderr || '').slice(-800)}`).toBe(0);
});

const slideIndex = (page: Page) =>
	page.evaluate(() => [...document.querySelectorAll('.lp-frame')].findIndex((f) => f.classList.contains('lp-active')));
const counter = (page: Page) => page.locator('.collage-lightbox p').nth(1);

async function openCollage(page: Page) {
	await page.goto(`file://${html}`);
	await expect(page.locator('.lp-frame.lp-active')).toHaveCount(1);
	await page.keyboard.press('ArrowRight'); // slide 2 is the first collage
	await expect(page.locator('.lp-active .collage-tile > img').first()).toBeVisible();
	await expect.poll(() => slideIndex(page)).toBe(1);
}

test('a wheel flick turns the closed deck: the control for the lightbox arm @gecko @webkit-tablet', async ({ page }) => {
	await openCollage(page);
	const before = await slideIndex(page);
	await page.mouse.move(400, 300);
	await page.mouse.wheel(0, 240);
	await expect.poll(() => slideIndex(page), { message: 'the player\'s own wheel listener is live in this engine' }).toBe(before + 1);
});

test('the open lightbox takes the wheel and digits and the deck behind does not turn @gecko @webkit-tablet', async ({ page }) => {
	// The player's wheel lock (`wheelBusy`, a 350 ms `setTimeout`) and the lightbox's wheel gate (a timestamp cooldown)
	// both run on the page clock, so the test steps that clock past them instead of sleeping (HARD RULE #32).
	await page.clock.install();
	await openCollage(page);
	const before = await slideIndex(page);
	const n = await page.locator('.lp-active .collage-tile').count();
	expect(n).toBeGreaterThanOrEqual(4);
	await page.locator('.lp-active .collage-tile > img').first().click();
	await expect(page.locator('dialog.collage-lightbox[open]')).toBeVisible();
	await expect(counter(page)).toHaveText(`1 / ${n}`);

	// ONE decisive notch is exactly one step, and it never reaches the window listener that would
	// have turned the slide. A two-notch burst is deliberately NOT sent: whether it counts as one
	// flick or two depends on how fast the engine delivers the second event against the gate's
	// cooldown, and on a loaded runner WebKit delivered them far enough apart to step twice
	// (flaky on run 40002893721). The cooldown itself is pinned in the unit tests
	// (collage-lightbox.test.js, present-transport.test.js).
	await page.mouse.move(400, 300);
	await page.mouse.wheel(0, 120);
	await expect(counter(page)).toHaveText(`2 / ${n}`);
	// A leaked event turns the deck inside the same dispatch; step past the player's 350 ms wheel lock as well, so a
	// turn deferred behind it would have fired by now, on any runner.
	await page.clock.runFor(600);
	expect(await slideIndex(page), 'the deck behind did not turn').toBe(before);

	await page.keyboard.press('3');
	await expect(counter(page)).toHaveText(`3 / ${n}`);
	expect(await slideIndex(page), 'and the deck did not hear the digit').toBe(before);

	// Closing returns the wheel to the deck.
	await page.keyboard.press('Escape');
	await expect(page.locator('.collage-lightbox')).toHaveCount(0);
	// Past every wheel cooldown the lightbox notch could have left armed, before the deck's own notch.
	await page.clock.runFor(600);
	await page.mouse.wheel(0, 240);
	await expect.poll(() => slideIndex(page), { message: 'the wheel is the deck\'s again once the photo closes' }).toBe(before + 1);
});

test('in the exported player a tap that moves a little on a photo button is not stopped; a drag is @gecko @webkit-tablet', async ({ page }) => {
	await openCollage(page);
	await page.locator('.lp-active .collage-tile > img').first().click();
	await expect(page.locator('dialog.collage-lightbox[open]')).toBeVisible();
	for (const name of ['Close photo', 'Previous photo', 'Next photo']) expect(await stopped(page.getByRole('button', { name }), 1, 5, 30, 2), name).toEqual([false, false, true, true]);
});
