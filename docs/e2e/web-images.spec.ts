import http from 'node:http';
import { encodeJpeg } from '../src/lib/lastra/jpeg';
import { jpegQuality } from '../src/lib/lastra/read';
import { expect, gotoStudio, livePreview, setEditorContent, shareExport, test } from './studio-fixture';

// ── A deck's web images stay blocked; importing brings each in once (trio follow-up 11; #3581) ──────
//
// The owner's rule (2026-09-25): a deck you did not write shows placeholders, because each web image tells its
// server who opened the deck and when; the exports follow the same choice. Since the Studio carries the site's strict
// policy, the owner's ruling (#3581, 2026-12-11) is that "load them" becomes IMPORT: the picture is fetched ONCE,
// through a sealed frame (lib/packages/image-fetch-shell.mjs), kept in the Library, and the deck points at the copy.
// Driven on the REAL Studio (HARD RULE #23), against a REAL local server standing in for the site, so every assertion
// about "no request" is a network log, not a claim about a string:
//
//   1. BLOCKED — the preview shows the placeholder, the strip names the site, and the server sees nothing. A PDF
//      exported now sees nothing either.
//   2. CONTROL — "Import them" DOES fetch the picture, exactly once, so the empty log above is a refusal, not a probe
//      that could not see. The deck now names the Library copy, and the preview draws it from this browser.
//   3. After the import nothing contacts the site again: not the preview, not an export, not a reload.
//
// A loopback server, not a routed `.invalid` host: a real listener proves the request left the browser.

test.describe.configure({ timeout: 300_000 });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// All three engines (#2387's raise-it-by line): the no-request claim is about what the BROWSER
// fetches, which is engine behavior, so Chromium alone cannot stand for Gecko or WebKit. Two titles,
// per playwright.config.ts: `@gecko` runs on the desktop (Chromium) project AND the gecko one, and
// the `@webkit-tablet` twin runs on WebKit only (the desktop project skips a title naming @webkit).
for (const tag of [' @gecko', ' @webkit-tablet']) {
	test(`a deck’s web images stay blocked until the author imports them, in the preview and the PDF${tag}`, async ({ page }) => {
		const hits: string[] = [];
		const server = http.createServer((req, res) => {
			hits.push(req.url || '');
			res.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' });
			res.end(PNG);
		});
		await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
		const { port } = server.address() as { port: number };
		const origin = `http://127.0.0.1:${port}`;
		// Plus two spellings the markup rewrite cannot reach, a CSS escape (`\\68` is `h`) and an
		// image-set(): only the frame's policy (in the preview) and the capture sweep (in the export)
		// stand between them and this server.
		const deck = `<!-- @meta{layout=content} -->\n\n# A photo from the web\n\n![team photo](${origin}/team.png)\n\n<div style="width:160px;height:40px;background-image:url(\\68ttp://127.0.0.1:${port}/escaped.png)"></div>\n<div style="width:160px;height:40px;background-image:image-set('${origin}/set.png' 1x)"></div>\n\nThe copy around it still renders.`;

		try {
			await gotoStudio(page);
			await setEditorContent(page, deck);
			const notice = page.locator('[data-slot="web-images"]');
			const preview = livePreview(page);

			// 1. BLOCKED.
			await expect(notice).toHaveAttribute('data-state', 'blocked', { timeout: 30_000 });
			await expect(notice).toContainText(`from 127.0.0.1:${port}.`);
			const placeholder = preview.locator(`img[data-lattice-web-src="${origin}/team.png"]`);
			await expect(placeholder).toHaveCount(1, { timeout: 30_000 });
			await expect(preview.locator(`img[src^="${origin}"]`)).toHaveCount(0);
			// The frame's img-src may name the page's OWN origin (a srcdoc frame's 'self' is not the site's origin in Firefox,
			// lib/core/subresource-csp.mjs `fontOrigins`), and nothing else: never the blocked web origin.
			const own = new URL(page.url()).origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
			await expect(preview.locator('meta[http-equiv="Content-Security-Policy"]').first()).toHaveAttribute('content', new RegExp(`img-src 'self' data: blob:(?: ${own})?;`));
			expect(hits, `the blocked preview fetched: ${hits.join(', ')}`).toEqual([]);

			await page.getByRole('button', { name: 'Share', exact: true }).click();
			let download = page.waitForEvent('download', { timeout: 180_000 });
			await shareExport(page, 'pdf');
			await (await download).path();
			expect(hits, `the blocked PDF export fetched: ${hits.join(', ')}`).toEqual([]);
			await page.keyboard.press('Escape');

			// 2. CONTROL: the import fetches the picture once, from the sealed frame, and the deck points at the copy.
			await notice.getByRole('button', { name: /^Import \d+ pictures? from/ }).click();
			await expect.poll(() => hits.filter((h) => h === '/team.png').length, { timeout: 30_000 }).toBe(1);
			await expect(page.getByLabel('Deck source')).toContainText('![team photo](asset:team)', { timeout: 30_000 });
			await expect(preview.locator('img[alt="team photo"][src^="blob:"]')).toHaveCount(1, { timeout: 30_000 });
			await expect(preview.locator(`img[src^="${origin}"]`)).toHaveCount(0);
			const afterImport = hits.length;

			// 3. Nothing contacts the site again: an export, a reload.
			await page.getByRole('button', { name: 'Share', exact: true }).click();
			download = page.waitForEvent('download', { timeout: 180_000 });
			await shareExport(page, 'pdf');
			await (await download).path();
			await page.keyboard.press('Escape');
			await page.reload();
			await expect(livePreview(page).locator('img[alt="team photo"][src^="blob:"]')).toHaveCount(1, { timeout: 60_000 });
			expect(hits.slice(afterImport), 'the deck contacted the site after the import').toEqual([]);
		} finally {
			// `close()` waits for every open connection, and the browser can still hold one to this
		// server (an image it loaded): the nightly's first desktop run spent 290 s here after every
		// step had passed, then timed out. End them first.
		server.closeAllConnections();
		await new Promise((r) => server.close(() => r(null)));
		}
	});
}

// ── A web import follows the picture policy (the owner, 2026-12-12; #3581) ──────────────────────────────
//
// A picture imported from the web arrives with no format choice, so the importer's policy holds it: a JPEG is stored
// at its own quality and never above 90, and at its own size its cleaned original is kept when that is smaller, so a
// file is never made bigger. The site serves a loose (q98) and a tight (q60) JPEG, written by lastra's encoder so
// their quality is exact; the oracle is the stored bytes' quantization table, read on the test's side. "Never above"
// is asserted rather than an exact number, because each engine's encoder writes its own tables.
const photoPixels = (w: number, h: number) => {
	const px = new Uint8Array(w * h * 4);
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
		const i = (y * w + x) * 4;
		px[i] = (x * 0.4 + Math.sin(y / 9) * 40 + 80) & 255;
		px[i + 1] = (y * 0.45 + Math.cos(x / 13) * 30 + 60) & 255;
		px[i + 2] = ((x + y) * 0.2 + ((x * y) % 17) * 3) & 255;
		px[i + 3] = 255;
	}
	return px;
};
for (const tag of [' @gecko', ' @webkit-tablet']) {
	test(`a JPEG imported from the web is stored at its own quality, never above 90, and never bigger${tag}`, async ({ page }) => {
		const px = photoPixels(640, 480);
		const files: Record<string, Buffer> = { '/loose.jpg': Buffer.from(encodeJpeg(px, 640, 480, 98)), '/tight.jpg': Buffer.from(encodeJpeg(px, 640, 480, 60)) };
		expect([jpegQuality(files['/loose.jpg']), jpegQuality(files['/tight.jpg'])], 'positive control: the inputs are q98 and q60').toEqual([98, 60]);
		const server = http.createServer((req, res) => {
			const body = files[req.url || ''];
			if (!body) return void res.writeHead(404).end();
			res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*' });
			res.end(body);
		});
		await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
		const { port } = server.address() as { port: number };
		const origin = `http://127.0.0.1:${port}`;
		try {
			await gotoStudio(page);
			await setEditorContent(page, `<!-- @meta{layout=content} -->\n\n# Two photos\n\n![loose](${origin}/loose.jpg)\n\n![tight](${origin}/tight.jpg)\n`);
			const notice = page.locator('[data-slot="web-images"]');
			await expect(notice).toHaveAttribute('data-state', 'blocked', { timeout: 30_000 });
			await notice.getByRole('button', { name: /^Import \d+ pictures? from/ }).click();
			await expect(page.getByLabel('Deck source')).toContainText('![tight](asset:tight)', { timeout: 30_000 });
			await expect(page.getByLabel('Deck source')).toContainText('![loose](asset:loose)');
			const stored = await page.evaluate(async () => {
				const db: IDBDatabase = await new Promise((res, rej) => {
					const r = indexedDB.open('lattice-workbench');
					r.onsuccess = () => res(r.result);
					r.onerror = () => rej(r.error);
				});
				const rows: { name: string; mime: string }[] = await new Promise((res) => {
					const r = db.transaction('assets').objectStore('assets').index('kind').getAll('image');
					r.onsuccess = () => res(r.result);
				});
				const out: Record<string, { mime: string; bytes: number[] }> = {};
				for (const row of rows) {
					const blob = await (window as unknown as { __latticeRowBlob: (row: unknown) => Promise<Blob> }).__latticeRowBlob(row);
					out[row.name] = { mime: row.mime, bytes: [...new Uint8Array(await blob.arrayBuffer())] };
				}
				return out;
			});
			const q = (b: number[]) => jpegQuality(new Uint8Array(b)) ?? 0;
			// A quality that cannot be read would pass the `<=` checks below as 0: each must be read first.
			expect(jpegQuality(new Uint8Array(stored.loose?.bytes ?? [])), 'the loose copy\'s quality reads').not.toBeNull();
			expect(jpegQuality(new Uint8Array(stored.tight?.bytes ?? [])), 'the tight copy\'s quality reads').not.toBeNull();
			expect(stored.loose?.mime).toBe('image/jpeg');
			expect(q(stored.loose.bytes), 'a loose JPEG comes down to the cap').toBeLessThanOrEqual(90);
			expect(stored.loose.bytes.length, 'and shrinks').toBeLessThan(files['/loose.jpg'].length);
			expect(stored.tight?.mime).toBe('image/jpeg');
			expect(q(stored.tight.bytes), 'a tight JPEG is never raised').toBeLessThanOrEqual(60);
			expect(stored.tight.bytes.length, 'and never made bigger').toBeLessThanOrEqual(files['/tight.jpg'].length);
		} finally {
			server.closeAllConnections();
			await new Promise((r) => server.close(() => r(null)));
		}
	});
}
