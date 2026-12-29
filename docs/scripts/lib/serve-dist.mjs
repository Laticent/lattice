// A local static server for a built docs `dist/`, for the scripts that drive a headless browser over
// the built site (check-overflow, check-preview-render, bake-home-slides,
// bake-studio-first-slide). One copy, so the
// path-confinement barrier below is written once.
//
// Confine the resolved path to `dist` so a `..` in the request cannot read outside it
// (js/path-injection, #1958 §3, §7). The path.relative guard is written inline, at the sink, because
// CodeQL reads the barrier there rather than through confined-path.mjs (which carries the same
// check, under test).

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { confinedPath } from './confined-path.mjs';

export const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mjs': 'text/javascript', '.map': 'application/json', '.ico': 'image/x-icon', '.txt': 'text/plain' };

/** Serve `dist` on 127.0.0.1:`port`. A leading `/feybon` (the site's base path) is dropped. `first(req, res)`
 *  sees each request before the files do: it sets headers, or answers the request itself and returns true. */
export function serveDist(dist, port, { first } = {}) {
	return http
		.createServer((req, res) => {
			if (first?.(req, res)) return;
			// A malformed escape (`/%E0%A4%A`) makes decodeURIComponent throw, which left the
			// request unanswered (an uncaught throw in this listener): answer it as the bad request it is.
			let u;
			try {
				u = decodeURIComponent(req.url.split('?')[0]).replace(/^\/feybon(?=\/|$)/, '');
			} catch {
				res.writeHead(400);
				res.end();
				return;
			}
			if (u.endsWith('/')) u += 'index.html';
			if (!path.extname(u)) u += '/index.html';
			const full = path.join(dist, u);
			const rel = path.relative(dist, full);
			if (confinedPath(dist, u) === null || rel.startsWith('..') || path.isAbsolute(rel)) {
				res.writeHead(403);
				res.end();
				return;
			}
			fs.readFile(full, (e, d) => {
				if (e) {
					// A missing file is a 404. Any other read error is the server's, so it says which one: as a 500 with the
					// code, and with one stderr line per failed request. It used to be a silent 404 too, and Chrome reports a module that gets one as
					// `net::ERR_ABORTED`, so a home bake that lost an engine chunk to a read error said only that the chunk
					// "aborted", with nothing to tell a missing file from a failed read (the 🧪 flake desk, PR #3904's build).
					if (e.code === 'ENOENT') {
						res.writeHead(404);
						res.end();
						return;
					}
					console.error(`serve-dist: ${u}: ${e.code ?? e.message}`);
					res.writeHead(500, { 'content-type': 'text/plain', 'x-serve-dist-error': String(e.code ?? 'read') });
					res.end(`serve-dist could not read ${u}: ${e.code ?? e.message}`);
				} else {
					// Every file is public and static, and production (GitHub Pages) sends this header on each one. A draw
					// frame has an opaque origin, so without it every module the frame imports is a blocked CORS fetch: the
					// draw host marks its kind down and the page draws the figure itself, a path production never takes
					// (and the race behind #3817's capture mismatch: a frame built before the failure skips the library
					// preload, one built after carries it).
					res.writeHead(200, { 'content-type': MIME[path.extname(u)] || 'application/octet-stream', 'access-control-allow-origin': '*' });
					res.end(d);
				}
			});
		})
		.listen(port, '127.0.0.1');
}
