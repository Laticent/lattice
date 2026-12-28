// Photographs gallery slides in whatever browser opens http://localhost:4777/?arm=<name>, and notices when the page stops answering.
// node serve.mjs <rounds per arm> <arm>=<bundle> ...   The page drives itself: it posts a line before and after every shot and moves to the
// next arm after each round, so the arms alternate. A page silent for 60 s, and 120 s more, is a FREEZE: `sample` (macOS) saves its stacks, and the
// server asks its caller to open the page again by exiting that wait (see run-ios.sh). Results: results.txt.
import fs from 'node:fs'; import http from 'node:http'; import { execSync } from 'node:child_process';
const [rounds, ...arms] = process.argv.slice(2); const A = arms.map((a) => a.split('=')); const SILENT = +(process.env.SILENT || 60) * 1000;
const PORT = +(process.env.PORT || 4777); const DECKS = fs.readdirSync('.').filter((f) => /^gallery.*\.html$/.test(f)).sort();
const out = (l) => { const s = `${new Date().toISOString().slice(11, 19)} ${l}`; console.log(s); fs.appendFileSync('results.txt', `${s}\n`); };
const tally = Object.fromEntries(A.map(([n]) => [n, { rounds: 0, shots: 0, freezes: 0, errors: 0 }]));
let turn = 0, last = 0, step = '', open = false;
const DRIVER = (arm) => `<script src="/bundle/${arm}"></script><script>(async () => {
const tell = (t) => fetch('/tell', { method: 'POST', body: t }); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = async (u) => { const b = await (await fetch(u)).blob(); return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); };
await tell('open ' + navigator.userAgent); await wait(1500); const all = document.querySelectorAll('section[data-feybon-slide]');
for (let i = ${turn} % 8; i < all.length; i += 8) { await tell('shot ' + (i + 1)); try { const c = await FeybonPdfCompose.captureSlideCanvas(all[i], { scale: 2, face: 'export', toDataUri: read }); c.width = 0; await tell('done ' + (i + 1)); } catch (e) { await tell('error ' + (i + 1) + ' ' + e.message); } }
await tell('round'); await wait(300); location.reload(); })();</script>`;
const now = () => A[turn % A.length][0];
http.createServer((q, r) => {
  if (q.url.startsWith('/bundle/')) { r.setHeader('content-type', 'text/javascript'); return r.end(fs.readFileSync(A.find(([n]) => q.url.endsWith(n))[1])); }
  if (q.url === '/tell') { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { last = Date.now(); step = b; const t = tally[now()]; if (b.startsWith('open')) { open = true; if (!turn) out(b); } if (b.startsWith('done')) t.shots++; if (b.startsWith('error')) { t.errors++; out(`${now()} ${b}`); } if (b === 'round') { t.rounds++; open = false; turn++; out(JSON.stringify(tally)); if (turn >= rounds * A.length) { out(`TOTAL ${JSON.stringify(tally)}`); process.exit(0); } } r.end('ok'); }); return; }
  if (q.url === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); r.setHeader('cache-control', 'no-store'); last = Date.now(); return r.end(fs.readFileSync(DECKS[Math.floor(turn / A.length) % DECKS.length], 'utf8').replace(/<\/body>(?![\s\S]*<\/body>)/, () => `${DRIVER(now())}</body>`)); }
  r.statusCode = 404; r.end();
}).listen(PORT, () => out(`serving, arms ${A.map(([n]) => n)}, ${rounds} rounds each, decks ${DECKS}`));
// A FREEZE is a page silent for SILENT that is still silent GRACE later: a busy Mac comes back, a deadlock does not. (A timer in a worker
// would not tell them apart: WebKit sends a worker's requests through the page's main thread.) `lag` is how late this server's own timer ran.
const GRACE = +(process.env.GRACE || 120) * 1000; let tick = Date.now(), lag = 0, warned = false;
setInterval(() => { lag = Math.max(lag, Date.now() - tick - 2000); tick = Date.now(); if (warned && Date.now() - last < SILENT) { out(`the page came back on its own, so not a freeze (server lag up to ${lag} ms)`); warned = false; }
  if (last && !warned && Date.now() - last >= SILENT) { warned = true; lag = 0; out(`arm ${now()} silent for ${SILENT / 1000} s after "${step}"; waiting ${GRACE / 1000} s more`); }
  if (!last || Date.now() - last < SILENT + GRACE) return; warned = false; const t = tally[now()]; t.freezes += open ? 1 : 0; out(`${open ? 'FREEZE' : 'NO PAGE'} arm ${now()}, last word "${step}", silent ${(SILENT + GRACE) / 1000} s, server lag up to ${lag} ms`);
  if (process.platform === 'darwin') try { for (const p of execSync('pgrep -f com.apple.WebKit.WebContent').toString().trim().split('\n')) execSync(`sample ${p} 3 -file freeze-${turn}-${p}.txt`); } catch (e) { out(`sample failed: ${e.message.slice(0, 120)}`); }
  last = 0; open = false; turn++; fs.writeFileSync('reopen', String(turn));
  if (t.freezes >= 5) { out(`five freezes are answer enough. TOTAL ${JSON.stringify(tally)}`); process.exit(0); } }, 2000);
