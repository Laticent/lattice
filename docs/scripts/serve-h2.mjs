// Serve a built `dist/` over HTTP/2 with gzip and the Studio host's cache headers, the way production (Cloudflare Pages) does.
//
// WHY THIS EXISTS. `docs/scripts/preview-e2e.mjs` (astro preview) speaks HTTP/1.1, where a browser opens 6 connections per host
// and every extra request queues behind them. On the phone profile (80 ms latency added to each request) that makes the REQUEST COUNT
// the cost: cutting 24 requests moved the first slide by 0.41 s over HTTP/1.1 and by 0.08 s over HTTP/2, and the build a month
// earlier looked 1.0 s faster than the regressed one on HTTP/1.1 and 0.1 s faster on HTTP/2 (engineering/decisions/
// 2026-10-23-startup-bake-off.md E0). A start-up number measured on the wrong protocol rewards the wrong change. Use this server for
// any first-slide comparison; `npm run perf:startup` accepts its https://localhost URLs (the self-signed certificate is trusted for
// localhost only).
//
// THE CERTIFICATE MUST BE TRUSTED, NOT IGNORED. Chromium does not write a response served with a certificate error to its HTTP
// cache, so under `ignoreHTTPSErrors` nothing a page prefetches is reused: the Studio's runtime prefetch (467 KB gzipped) was
// downloaded twice on every load, once by the prefetch and once by the preview frame. This server therefore writes its key's
// SPKI hash to `<tmpdir>/feybon-h2-spki-<port>`, and `startup-bench.mjs` launches Chromium with
// `--ignore-certificate-errors-spki-list`, which makes the certificate VALID for that browser, so caching behaves as it does in
// production.
//
// THE CACHE HEADERS ARE THE STUDIO HOST'S (Cloudflare Pages, https://feybon.studio): `immutable` on what dist/_headers freezes,
// `no-cache` on /sw.js, `max-age=0, must-revalidate` on a page and the web manifest, and Cloudflare's 4-hour default on the rest,
// with an ETag and a 304 on a match. A repeat visit is decided by these: with one max-age on every file, as this server used to
// send, a returning browser took the page itself from its cache and the bench never paid for the page's round trip.
//
// Usage:  node scripts/serve-h2.mjs [dist-dir=dist] [port=4430]
//         URL=https://localhost:4430/studio/ npm run perf:startup
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { immutablePatterns } from './stage-studio-origin.mjs';

const root = path.resolve(process.argv[2] || 'dist');
const port = Number(process.argv[3] || 4430);
if (!fs.existsSync(root)) {
	console.error(`serve-h2: ${root} does not exist; build the docs first`);
	process.exit(1);
}

// A throwaway self-signed certificate for localhost, made fresh each run: nothing is stored in the repo.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-h2-'));
const key = path.join(tmp, 'key.pem');
const cert = path.join(tmp, 'cert.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm', '.md': 'text/markdown', '.txt': 'text/plain', '.xml': 'application/xml', '.ico': 'image/x-icon' };
const COMPRESSIBLE = /text|json|svg|javascript|markdown|wasm|xml/;
const cache = new Map();
const headersFile = path.join(root, '_headers');
const frozen = fs.existsSync(headersFile) ? immutablePatterns(fs.readFileSync(headersFile, 'utf8')) : [];
function cacheControl(pathname, type) {
	if (frozen.some((re) => re.test(pathname))) return 'public, max-age=31536000, immutable';
	if (pathname === '/sw.js') return 'no-cache';
	return type.startsWith('text/html') || pathname.endsWith('.webmanifest') ? 'public, max-age=0, must-revalidate' : 'public, max-age=14400, must-revalidate';
}

const server = http2.createSecureServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert), allowHTTP1: false }, (req, res) => {
	const url = new URL(req.url, 'https://localhost');
	let file = path.join(root, path.normalize(decodeURIComponent(url.pathname)));
	if (!file.startsWith(root)) {
		res.writeHead(403).end();
		return;
	}
	try {
		if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
	} catch {
		if (fs.existsSync(`${file}.html`)) file += '.html';
	}
	if (!fs.existsSync(file)) {
		res.writeHead(404).end();
		return;
	}
	const type = TYPES[path.extname(file)] || 'application/octet-stream';
	let body = cache.get(file);
	if (!body) {
		const raw = fs.readFileSync(file);
		body = COMPRESSIBLE.test(type) ? { gz: true, bytes: zlib.gzipSync(raw) } : { gz: false, bytes: raw };
		body.etag = `"${crypto.createHash('sha256').update(raw).digest('base64url').slice(0, 22)}"`;
		cache.set(file, body);
	}
	// `access-control-allow-origin: *` on everything, as GitHub Pages sends it: the sandboxed (origin `null`) draw frame loads
	// Mermaid's ES modules and the engine's fonts with CORS (docs/astro.config.mjs › drawFrameCors). Without it every diagram
	// failed to draw under this server, so a bench measured a Studio whose diagrams errored out.
	const common = { 'access-control-allow-origin': '*', 'cache-control': cacheControl(url.pathname, type), etag: body.etag };
	if (req.headers['if-none-match'] === body.etag) {
		res.writeHead(304, common).end();
		return;
	}
	res.writeHead(200, { ...common, 'content-type': type, 'content-length': body.bytes.length, ...(body.gz ? { 'content-encoding': 'gzip' } : {}) });
	res.end(body.bytes);
});
// The SPKI hash Chromium's `--ignore-certificate-errors-spki-list` takes: base64 of the SHA-256 of the DER public key.
const spki = crypto.createHash('sha256').update(new crypto.X509Certificate(fs.readFileSync(cert)).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const spkiFile = path.join(os.tmpdir(), `feybon-h2-spki-${port}`);
// Written once the server listens, not before: a waiter that polls for this file (the startup-bench workflow) then never
// connects to a port that is not open yet.
server.listen(port, () => {
	fs.writeFileSync(spkiFile, spki);
	console.log(`serve-h2: ${root} on https://localhost:${port}/ (HTTP/2, gzip); SPKI ${spki} in ${spkiFile}`);
});
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
