// Serves one built site per arm. Every port is an origin of its own, so every case starts with empty storage.
// usage: node arms-server.mjs <lag ms> <dir>:<first port>:<count> ...
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const LAG = Number(process.argv[2]);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.wasm': 'application/wasm' };
for (const spec of process.argv.slice(3)) {
	const [dir, first, count] = spec.split(':');
	for (let i = 0; i < Number(count); i++) {
		http.createServer((q, r) => {
			let f = path.join(dir, path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)));
			if (f.endsWith('/')) f += 'index.html';
			fs.readFile(f, (e, d) => setTimeout(() => {
				if (e) { r.writeHead(404); r.end(); return; }
				r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': f.includes('/_astro/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
				r.end(d);
			}, LAG));
		}).listen(Number(first) + i);
	}
}
console.log('serving');
