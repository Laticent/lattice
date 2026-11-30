import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { type FakeDrive, fakeDrive } from '../src/lib/vault/fake-drive.test-helper';

// The fake Drive server's Playwright transport on real engines (storage plan slice S6f; design
// engineering/decisions/2026-11-22-local-first-drive-storage.md §10, slice 6's proof). The unit suite
// (src/lib/vault/fake-drive.test.ts) proves the server's rules over `device.fetch`; only a browser shows that a page's
// own `fetch` reaches it: the CORS headers a page needs to read Location, Range and Retry-After, binary bodies both
// ways, and a dropped network as the page sees one (HARD RULE #23). Playwright answers the CORS preflight itself on
// all three engines (measured 2026-11-30), so the fake never sees one; the first test pins that.
//
// Two browser contexts are two devices on one account, as slice 6's e2e will drive them. The page is a stand-in
// origin this spec serves itself, so nothing here depends on the Studio or its CSP (the CSP is slice 5's §9.2 gate).
// Every wait is on a resolved promise, never a duration (#32).
//
// `webkit-phone` is Linux WebKit at an iPhone's size, NOT iOS: iOS Safari stays UNVERIFIED.

const APP = 'https://app.example.test/';
const API = 'https://www.googleapis.com';

async function device(browser: { newContext(): Promise<BrowserContext> }, drive: FakeDrive, name: string) {
	const ctx = await browser.newContext();
	await ctx.route(APP, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>app</title>' }));
	await drive.device(name).route(ctx);
	const page = await ctx.newPage();
	await page.goto(APP);
	return { ctx, page };
}

type Args = { API: string; token: string; start?: string };
/** Runs a Drive call from inside the page, with the page's own fetch. */
const inPage = <T>(page: Page, fn: (a: Args) => Promise<T>, token: string, start?: string) => page.evaluate(fn, { API, token, start });

test.describe('fake Drive server, from a page @crosswidth @webkit-phone @gecko', () => {
	test('two devices: a binary upload on one arrives through the changes feed on the other', async ({ browser }) => {
		const drive = fakeDrive();
		const token = drive.token();
		const a = await device(browser, drive, 'a');
		const b = await device(browser, drive, 'b');
		const start = await inPage(
			b.page,
			async ({ API, token }) => {
				const r = await fetch(`${API}/drive/v3/changes/startPageToken`, { headers: { Authorization: `Bearer ${token}` } });
				return (await r.json()).startPageToken as string;
			},
			token,
		);
		const id = await inPage(
			a.page,
			async ({ API, token }) => {
				const bytes = new Uint8Array(256).map((_, i) => i); // every byte value, so a text round trip would show
				const head = new TextEncoder().encode(`--B\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name: 'all-bytes.bin' })}\r\n--B\r\nContent-Type: application/octet-stream\r\n\r\n`);
				const tail = new TextEncoder().encode('\r\n--B--');
				// Bytes, not a Blob: Playwright's WebKit drops a Blob body before the route sees it (the Blob test below).
				const body = new Uint8Array([...head, ...bytes, ...tail]);
				const r = await fetch(`${API}/upload/drive/v3/files?uploadType=multipart&fields=id`, {
					method: 'POST',
					headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/related; boundary=B' },
					body,
				});
				if (!r.ok) throw new Error(`upload ${r.status} ${await r.text()}`);
				return (await r.json()).id as string;
			},
			token,
		);
		expect(drive.files()[0]?.bytes).toEqual(new Uint8Array(256).map((_, i) => i));
		const seen = await inPage(
			b.page,
			async ({ API, token, start }) => {
				const h = { Authorization: `Bearer ${token}` };
				const c = await (await fetch(`${API}/drive/v3/changes?pageToken=${start}&fields=changes(fileId,file(name))`, { headers: h })).json();
				const fileId = c.changes[0].fileId as string;
				const bytes = new Uint8Array(await (await fetch(`${API}/drive/v3/files/${fileId}?alt=media`, { headers: h })).arrayBuffer());
				return { id: fileId, name: c.changes[0].file.name as string, bytes: Array.from(bytes) };
			},
			token,
			start,
		);
		expect(seen).toEqual({ id, name: 'all-bytes.bin', bytes: Array.from({ length: 256 }, (_, i) => i) });
		expect(drive.calls.map((c) => `${c.device} ${c.kind} ${c.status}`)).toEqual([
			'b startPageToken 200',
			'a write 200',
			'b changes 200',
			'b download 200',
		]);
		expect(drive.transportErrors).toEqual([]);
		expect(drive.calls.filter((c) => c.method === 'OPTIONS'), 'Playwright answers the preflight itself').toEqual([]);
		await a.ctx.close();
		await b.ctx.close();
	});

	test('a page can read Retry-After on a 429, and Location and Range through a resumable upload', async ({ browser, browserName }) => {
		const drive = fakeDrive();
		const token = drive.token();
		const a = await device(browser, drive, 'a');
		drive.fault({ path: '/drive/v3/about', status: 429, retryAfter: 3 });
		const out = await inPage(
			a.page,
			async ({ API, token }) => {
				const h = { Authorization: `Bearer ${token}` };
				const limited = await fetch(`${API}/drive/v3/about?fields=user`, { headers: h });
				const init = await fetch(`${API}/upload/drive/v3/files?uploadType=resumable`, {
					method: 'POST',
					headers: { ...h, 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': '6' },
					body: JSON.stringify({ name: 'clip.mp4' }),
				});
				const at = init.headers.get('Location') ?? '';
				const put = (range: string, body: Uint8Array<ArrayBuffer>) =>
					fetch(at, { method: 'PUT', headers: { ...h, 'Content-Range': range }, body }).then(
						(r) => [r.status, r.headers.get('Range')],
						(e: Error) => [e.name, null],
					);
				const part = await put('bytes 0-2/6', new Uint8Array([1, 2, 3]));
				const done = await put('bytes 3-5/6', new Uint8Array([4, 5, 6]));
				return { limited: [limited.status, limited.headers.get('Retry-After')], location: at.length > 0, part, done: done[0] };
			},
			token,
		);
		expect(out.limited).toEqual([429, '3']);
		expect(out.location).toBe(true);
		expect(out.done).toBe(200);
		expect(drive.files()[0]).toMatchObject({ name: 'clip.mp4', mimeType: 'video/mp4', bytes: new Uint8Array([1, 2, 3, 4, 5, 6]) });
		if (browserName === 'webkit') {
			// A fidelity gap, pinned so it cannot change silently: Playwright's WebKit cannot fulfill a 3xx, so the 308 that
			// asks for the next chunk never reaches the page. The server still took the chunk; the transport says why.
			expect(out.part).toEqual(['TypeError', null]);
			expect(drive.transportErrors).toEqual([expect.stringContaining('could not deliver 308')]);
		} else {
			expect(out.part).toEqual([308, 'bytes=0-2']);
			expect(drive.transportErrors).toEqual([]);
		}
		await a.ctx.close();
	});

	test('a Blob upload either arrives whole or is refused out loud, never stored as zero bytes', async ({ browser, browserName }) => {
		const drive = fakeDrive();
		const token = drive.token();
		const a = await device(browser, drive, 'a');
		const status = await inPage(
			a.page,
			async ({ API, token }) => {
				const r = await fetch(`${API}/upload/drive/v3/files?uploadType=media`, {
					method: 'POST',
					headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
					body: new Blob([new Uint8Array([137, 80, 78, 71])]),
				});
				return r.status;
			},
			token,
		);
		if (browserName === 'webkit') {
			// The second pinned gap: Playwright's WebKit hands the route no body for a Blob or File.
			expect(status).toBe(400);
			expect(drive.files()).toEqual([]);
			expect(drive.transportErrors).toEqual([expect.stringContaining('drops Blob and File request bodies')]);
		} else {
			expect(status).toBe(200);
			expect(drive.files()[0]?.bytes).toEqual(new Uint8Array([137, 80, 78, 71]));
			expect(drive.transportErrors).toEqual([]);
		}
		await a.ctx.close();
	});

	test('an offline device fails at the network in the page, and the other keeps working', async ({ browser }) => {
		const drive = fakeDrive();
		const token = drive.token();
		const a = await device(browser, drive, 'a');
		const b = await device(browser, drive, 'b');
		const call = (page: Page) =>
			inPage(
				page,
				async ({ API, token }) => {
					try {
						return (await fetch(`${API}/drive/v3/changes/startPageToken`, { headers: { Authorization: `Bearer ${token}` } })).status;
					} catch (e) {
						return (e as Error).name;
					}
				},
				token,
			);
		drive.device('a').offline = true;
		expect(await call(a.page)).toBe('TypeError');
		expect(await call(b.page)).toBe(200);
		drive.device('a').offline = false;
		expect(await call(a.page)).toBe(200);
		expect(drive.calls.map((c) => c.device)).toEqual(['b', 'a']);
		await a.ctx.close();
		await b.ctx.close();
	});
});
