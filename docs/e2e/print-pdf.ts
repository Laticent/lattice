import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, SHARE_EXPORTS } from './studio-fixture';

// The PDF desktop Print opens. Since #4138 (6111bb2, 2026-12-15) Print builds the designed PDF on the handout grid
// (deck-export.js `buildHandoutPdf`) and opens it with `window.open`; no hidden frame prints an HTML page any more
// (engineering/decisions/2026-06-14-deck-print-styling.md, the superseded note). `recordPrintedPdf` swaps `window.open`
// for a recorder before the Studio loads; `printToPdf` presses Print and saves the PDF it opened to `file`.

/** Call before `gotoStudio`: every `window.open` URL lands on `window.__opened` instead of opening a tab. */
export async function recordPrintedPdf(page: Page): Promise<void> {
	await page.addInitScript(() => {
		if (window.top !== window) return;
		window.open = ((url?: string | URL) => {
			const w = window as unknown as { __opened?: string[] };
			w.__opened = [...(w.__opened ?? []), String(url)];
			return {} as Window;
		}) as typeof window.open;
	});
}

/** Share → Print deck → Print, then save the PDF Print opened. The Share sheet must be closed. */
export async function printToPdf(page: Page, file: string): Promise<void> {
	const opened = () => page.evaluate(() => ((window as unknown as { __opened?: string[] }).__opened ?? []).length);
	const before = await opened();
	const dialog = page.getByRole('dialog');
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	await dialog.getByRole('button', { name: SHARE_EXPORTS.print.row }).click();
	await expect(dialog.getByRole('img', { name: 'Print preview slide 1' })).toBeVisible({ timeout: 60_000 });
	await dialog.getByRole('button', { name: 'Print', exact: true }).click();
	await expect.poll(opened, { message: 'Print opened its PDF', timeout: 150_000 }).toBe(before + 1);
	const b64 = await page.evaluate(async (i) => {
		const url = (window as unknown as { __opened: string[] }).__opened[i];
		const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
		let bin = '';
		for (const b of bytes) bin += String.fromCharCode(b);
		return btoa(bin);
	}, before);
	const bytes = Buffer.from(b64, 'base64');
	expect(bytes.subarray(0, 5).toString('latin1'), 'Print opened a PDF').toBe('%PDF-');
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, bytes);
}
