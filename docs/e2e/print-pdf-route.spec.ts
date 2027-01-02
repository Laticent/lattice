// @critical: export a PDF
/**
 * Print on a phone and in Firefox: a real PDF in two taps, never the print dialog (PR #3148).
 *
 * `download.js` `needsPdfToPrint` sends iOS, Android, any Firefox and touch-first devices down the PDF route: those
 * browsers print the TOP page when a hidden frame calls `print()`, so the old route printed one page, a picture of the
 * Studio (2026-06-14-deck-print-styling.md). The unit test pins the routing table against fixed user agents; this drives
 * the real Print button in real Gecko and real WebKit at iPhone size, the engines the routing is about.
 *
 *   tap 1  builds the PDF in the foreground; no frame calls `print()`; the button arms to "Open PDF to print"
 *   tap 2  hands the PDF over (Web Share where it takes files, else a tab); this records the URL instead of leaving
 *          the page, and reads it back: a PDF with one page per slide
 *
 * Desktop Chromium builds the same PDF and opens it in one tap (print-preview-documents.spec.ts drives that route); the
 * tags keep this spec off the desktop project, where no "Open PDF to print" arms.
 */
import { PDFDocument } from 'pdf-lib';
import { expect, gotoStudio, SHARE_EXPORTS, test, typeDeck } from './studio-fixture';

test.describe.configure({ timeout: 240_000 });

const deck = `---
marp: true
palette: indaco
---

## One.

---

## Two.

---

## Three.
`;

test('Print builds a PDF and opens it in two taps, never calling print() @gecko @webkit-phone @journey-8', async ({ page }) => {
	await page.addInitScript(() => {
		const top = window.top as unknown as { __printCalls?: number; __opened?: string[] };
		// Any frame's print() is the route this test rules out: count it rather than open a dialog.
		window.print = () => {
			top.__printCalls = (top.__printCalls ?? 0) + 1;
		};
		if (window.top !== window) return;
		// Tap 2's hand-off, recorded instead of leaving the page: no Web Share with files, so it opens a tab.
		Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true });
		window.open = ((url?: string | URL) => {
			top.__opened = [...(top.__opened ?? []), String(url)];
			return {} as Window;
		}) as typeof window.open;
	});
	await gotoStudio(page);
	await typeDeck(page, deck);
	const dialog = page.getByRole('dialog');
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	await dialog.getByRole('button', { name: SHARE_EXPORTS.print.row }).click();
	await expect(dialog.getByRole('img', { name: 'Print preview slide 1' })).toBeVisible({ timeout: 60_000 });
	// The panel says which route it took: iPhone's share-sheet wording, or the PDF wording everywhere else it applies.
	await expect(dialog.getByText(/On iPhone: tap Print to prepare|Print prepares the PDF; then Open PDF to print it/)).toBeVisible();

	await dialog.getByRole('button', { name: 'Print', exact: true }).click();
	const open = dialog.getByRole('button', { name: 'Open PDF to print', exact: true });
	await expect(open).toBeVisible({ timeout: 180_000 });
	expect(await page.evaluate(() => (window as unknown as { __printCalls?: number }).__printCalls ?? 0), 'no frame called print()').toBe(0);

	await open.click();
	await expect.poll(() => page.evaluate(() => ((window as unknown as { __opened?: string[] }).__opened ?? []).length), { timeout: 30_000 }).toBe(1);
	const pdf = await page.evaluate(async () => {
		const url = (window as unknown as { __opened: string[] }).__opened[0];
		const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
		let bin = '';
		for (const b of bytes) bin += String.fromCharCode(b);
		return { url: url.split(':')[0], b64: btoa(bin) };
	});
	// Read as a PDF, not by searching its bytes: the writer packs its page objects into compressed object streams.
	const bytes = Buffer.from(pdf.b64, 'base64');
	expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
	expect((await PDFDocument.load(bytes)).getPageCount(), 'one page per slide').toBe(3);
	expect(await page.evaluate(() => (window as unknown as { __printCalls?: number }).__printCalls ?? 0), 'still no print()').toBe(0);
});
