// node server.mjs <dist> <port> : a static site with switches. /__ctl?do=hold|fail&match=<text>, /__ctl?do=clear, /__ctl?do=log. Killing it is the way offline.
import fs from 'node:fs';import http from 'node:http';import path from 'node:path';
const [dir, port] = process.argv.slice(2);const root = path.resolve(dir);let hold = null, fail = null, waiting = [], log = [];
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
http.createServer(async (q, s) => {
	const u = new URL(q.url, 'http://x');
	if (u.pathname === '/__ctl') {
		const d = u.searchParams.get('do'), m = u.searchParams.get('match'); if (d === 'hold') hold = m; if (d === 'fail') fail = m;
		if (d === 'clear') { hold = fail = null; for (const w of waiting.splice(0)) w(); }
		return s.end(JSON.stringify({ log: d === 'log' ? log : [], waiting: waiting.length }));
	}
	const p = decodeURIComponent(u.pathname); log.push(p);
	if (hold && p.endsWith(hold)) await new Promise((r) => waiting.push(r));
	if (fail && p.endsWith(fail)) return s.destroy();
	let f = path.join(root, path.normalize(p)); if (p.endsWith('/')) f += 'index.html'; else if (!path.extname(f)) f += '/index.html';
	if (!f.startsWith(root) || !fs.existsSync(f)) return s.writeHead(404, { 'access-control-allow-origin': '*' }).end();
	s.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }); s.end(fs.readFileSync(f));
}).listen(+port, () => console.log(`${dir} on ${port}`));
