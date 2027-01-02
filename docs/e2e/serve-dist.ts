import { mkdtempSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { stage } from '../scripts/stage-studio-origin.mjs';

// A throwaway static server over the built site, for specs that need a REAL network cut.
// Playwright's context.setOffline() does not stop a controlling service worker's fetches, so
// it passes while the network keeps serving; closing this server is a real connection
// failure the worker must absorb. Shared by pwa.spec.ts and studio-warm-offline.spec.ts.

export const DIST = fileURLToPath(new URL('../dist', import.meta.url));

const MIME: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.webmanifest': 'application/manifest+json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.ico': 'image/x-icon',
	'.woff2': 'font/woff2',
	'.wasm': 'application/wasm',
};

/** Minimal static server over the built site — just enough for the worker to install.
 *  `root`: the built site, or the Studio's own origin staged from it (`stageStudio`).
 *  `editWorker`: changes the service worker's source on its way out, for a test that needs it to misbehave.
 *  `hits` records every request path so a test can PROVE a strategy (cache-first serves
 *  with zero server hits; SWR fires a background revalidation that DOES hit). Responses
 *  are `no-store` so the browser's own HTTP cache can't mask a real network fetch —
 *  Cache Storage ignores Cache-Control, so the service worker still caches + serves.
 *  `probes` records only the requests that carry `PROBE_HEADER`: a test's own fetches, and any network fetch the
 *  worker makes FOR one (it re-sends the page's request, header and all). A page load never sends the header, so a
 *  probe hit is the test's fetch reaching the server and nothing else, whatever the page is still loading.
 *  `host`: answer as https://feybon.studio does (docs/public/_headers): `/_astro/` files are kept for good and a missing file
 *  is a 404 no cache keeps. `gone` names the files that host does not have yet, `page` edits a page on its way out. */
export interface Host {
	gone: (url: URL, req: IncomingMessage) => boolean;
	page?: (html: string, url: URL) => string;
	/** Sends a page itself, in part or late: returns true when it took the answer over. */
	sends?: (res: ServerResponse, body: Buffer, url: URL) => boolean;
	/** False: only the service worker keeps files, so every load of a page goes through it. */
	keeps?: boolean;
	/** Where the host sends a request on to, for one it does not answer itself. */
	redirect?: (url: URL) => string | undefined;
}
export const PROBE_HEADER = 'x-feybon-probe';
export function serveDist(root = DIST, editWorker?: (source: string) => string, host?: Host): Promise<{ server: Server; origin: string; hits: string[]; probes: string[] }> {
	const hits: string[] = [];
	const probes: string[] = [];
	const server = createServer(async (req, res) => {
		try {
			const url = new URL(req.url ?? '/', 'http://localhost');
			const pathname = decodeURIComponent(url.pathname);
			hits.push(pathname);
			if (req.headers[PROBE_HEADER]) probes.push(pathname);
			const elsewhere = host?.redirect?.(url);
			if (elsewhere) return void res.writeHead(302, { location: elsewhere, 'cache-control': 'no-store' }).end();
			if (host?.gone(url, req)) throw new Error('not on this host yet');
			const rel = normalize(pathname).replace(/^([/\\.])+/, '');
			let file = join(root, rel);
			if (pathname.endsWith('/')) file = join(file, 'index.html');
			let body: Buffer;
			try {
				body = await readFile(file);
			} catch {
				body = await readFile(join(root, rel, 'index.html')); // extensionless route
				file = 'index.html';
			}
			if (editWorker && pathname === '/sw.js') body = Buffer.from(editWorker(body.toString('utf8')));
			if (host?.page && pathname.endsWith('/')) body = Buffer.from(host.page(body.toString('utf8'), url));
			const kept = host && host.keeps !== false && pathname.startsWith('/_astro/') ? 'public, max-age=31536000, immutable' : 'no-store';
			// `access-control-allow-origin: *` as the real host sends it (GitHub Pages on everything; docs/public/_headers,
			// preview-e2e.mjs and serve-h2.mjs match it). The sandboxed draw frame has origin `null` and imports Mermaid's
			// module graph from `frames/`, so without the header no diagram draws here even online.
			res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': kept, 'access-control-allow-origin': '*' });
			if (pathname.endsWith('/') && host?.sends?.(res, body, url)) return;
			res.end(body);
		} catch {
			res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('not found');
		}
	});
	// Ephemeral port: no collision with the shared preview server or a future
	// second server-spawning spec; reject (not hang) if listen itself fails.
	// On `localhost`, never 127.0.0.1: the e2e build's policy names `http://localhost:*` as the site's own origin
	// (package.json build:e2e; Gecko must see the origin named), and the specs that stand up ANOTHER site listen on
	// 127.0.0.1, which must stay foreign to the policy. Naming 127.0.0.1 let a stand-in site's pictures load (#4042).
	return new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, 'localhost', () => {
			const address = server.address();
			if (typeof address === 'string' || address === null) return reject(new Error('no port assigned'));
			resolve({ server, origin: `http://localhost:${address.port}`, hits, probes });
		});
	});
}

/** The built site staged as https://feybon.studio serves it, in a folder of its own. */
export function stageStudio(): string {
	const out = mkdtempSync(join(tmpdir(), 'feybon-studio-origin-'));
	stage(DIST, out);
	return out;
}

/** Wait until the page's service worker is running and controls it. The load before that was not the worker's to store. */
export async function workerInControl(page: Page): Promise<void> {
	await page.evaluate(() => navigator.serviceWorker.ready);
	// clients.claim() races the assertion: poll until this page is controlled.
	await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
}

/** Wait until the worker has stopped storing files: it writes each one after the page already has it, and a cut before
 *  the last write leaves that file out. */
export async function workerStoreSettled(page: Page): Promise<void> {
	let last = -1;
	await expect
		.poll(async () => {
			const n = await page.evaluate(async () => {
				const kept = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).length));
				return kept.reduce((a, b) => a + b, 0);
			});
			const settled = n === last;
			last = n;
			return settled;
		}, { intervals: [1000], timeout: 60_000 })
		.toBe(true);
}

/** Send a worker that a test edited a message, and return its answer. */
export function askWorker<T>(page: Page, message: Record<string, string>): Promise<T> {
	return page.evaluate((data) => new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = (event) => resolve(event.data);
		navigator.serviceWorker.controller?.postMessage(data, [port2]);
	}), message) as Promise<T>;
}

/** Cut the network for real: no server at all. */
export async function cutNetwork(server: Server): Promise<void> {
	server.closeAllConnections();
	await new Promise<void>((resolve) => server.close(() => resolve()));
}
