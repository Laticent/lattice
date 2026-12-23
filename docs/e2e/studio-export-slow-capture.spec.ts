import { execFileSync } from 'node:child_process';
import { expectNotice, noNotice } from './notices';
import { expect, gotoStudio, persistedSource, shareExport, test, typeDeck } from './studio-fixture';

// A SLOW CAPTURE DOCUMENT IS WAITED FOR, NEVER EXPORTED EMPTY.
//
// Every raster export draws the deck in its own capture frame (deck-export.js `createCaptureFrame`). On a page with a
// policy that frame first loads the capture shell (lib/export/capture-frame-shell.mjs) and writes the deck into it. The
// open was raced against a 10 s timer that RESOLVED: on an iPhone whose shell took longer than that (run 49457859984,
// iOS 18.7), the export went on with the frame still blank, found no slides and said "PDF failed: Nothing to export yet."
// The preview pane plays no part: the export never reads it.
//
// The oracle holds the shell back past that old 10 s budget and asks for the artifact: a PDF with the deck's two pages.
// On the old code this test fails with no download: the export gives up on the blank frame and makes no file.
const DECK = '---\npalette: indaco\n---\n\n# Slow shell\n\nThe first slide.\n\n---\n\n# Second\n\nThe second slide.\n';
// Past the old 10 s cap the export still waited a few seconds on fonts and diagrams, so a shell a little over 10 s
// sometimes landed in time: the intermittency the probe saw. 25 s is past every old wait, and well inside the new budget.
const HOLD_MS = 25_000;

test('a PDF export waits for a capture shell slower than 10 s @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	test.setTimeout(240_000);
	let held = 0;
	await page.route('**/lattice-capture-frame.html*', async (route) => {
		held++;
		await new Promise((r) => setTimeout(r, HOLD_MS)); // flaky-ok: the hold IS the stimulus (a slow shell), not a wait; the oracle is the download
		await route.continue();
	});
	await gotoStudio(page);
	await typeDeck(page, DECK);
	await expect.poll(() => persistedSource(page)).toContain('# Second');
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const download = page.waitForEvent('download', { timeout: 200_000 });
	await shareExport(page, 'pdf');
	const file = await (await download).path();
	expect(held, 'the export loaded the capture shell, so the hold applied').toBeGreaterThan(0);
	// pdfinfo (poppler-utils) is required, as in every PDF spec: a missing tool is installed, never skipped (HARD RULE #33).
	expect(execFileSync('pdfinfo', [file]).toString(), 'the PDF has the deck\'s two pages').toMatch(/^Pages:\s+2$/m);
});

// The other arm: a shell that never answers. The export waits its budget (deck-export.js `captureOpenBudget`), then
// fails with the real reason, never with "Nothing to export yet", and makes no file. The e2e build lets the page shorten
// the budget (`__latticeCaptureBudgetMs`), so the arm waits 15 s, still past the 10 s first wait, instead of the full
// minute on each of six engines; the shell is never answered, so the length of the wait changes nothing the oracle reads.
const NEVER_BUDGET_MS = 15_000;

test('a PDF export whose capture shell never loads says so and makes no file @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	test.setTimeout(120_000);
	await page.addInitScript((ms) => {
		(window as unknown as { __latticeCaptureBudgetMs?: number }).__latticeCaptureBudgetMs = ms;
	}, NEVER_BUDGET_MS);
	let held = 0;
	// Never continued: the request stays open until the page closes.
	await page.route('**/lattice-capture-frame.html*', () => { held++; });
	let downloads = 0;
	page.on('download', () => { downloads++; });
	await gotoStudio(page);
	await typeDeck(page, DECK);
	await expect.poll(() => persistedSource(page)).toContain('# Second');
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	await shareExport(page, 'pdf');
	await expectNotice(page, /The export render did not load/, { timeout: 60_000 });
	expect(held, 'the export asked for the capture shell').toBeGreaterThan(0);
	expect(downloads, 'no file was made').toBe(0);
	expect(await noNotice(page, /Nothing to export yet/), 'not the old message').toBe(true);
});
