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
// On the old code this test fails with the "Nothing to export yet" toast and no download.
const DECK = '---\ntheme: indaco\n---\n\n# Slow shell\n\nThe first slide.\n\n---\n\n# Second\n\nThe second slide.\n';
const HOLD_MS = 13_000;

test('a PDF export waits for a capture shell slower than 10 s @crosswidth @webkit-phone', async ({ page }) => {
	test.setTimeout(240_000);
	let held = 0;
	await page.route('**/lattice-capture-frame.html*', async (route) => {
		held++;
		// flaky-ok: the hold IS the stimulus (a slow network for the shell), not a wait for work; the oracle is the download.
		await new Promise((r) => setTimeout(r, HOLD_MS));
		await route.continue();
	});
	await gotoStudio(page);
	await typeDeck(page, DECK);
	await expect.poll(() => persistedSource(page)).toContain('# Second');
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const download = page.waitForEvent('download', { timeout: 200_000 });
	await shareExport(page, 'pdf');
	const file = await (await download).createReadStream();
	const chunks: Buffer[] = [];
	for await (const c of file) chunks.push(c as Buffer);
	const pdf = Buffer.concat(chunks).toString('latin1');
	expect(held, 'the export loaded the capture shell, so the hold applied').toBeGreaterThan(0);
	expect(pdf.startsWith('%PDF'), 'the download is a PDF').toBe(true);
	expect(pdf.match(/\/Type\s*\/Page[^s]/g)?.length, 'the PDF has the deck\'s two pages').toBe(2);
});
