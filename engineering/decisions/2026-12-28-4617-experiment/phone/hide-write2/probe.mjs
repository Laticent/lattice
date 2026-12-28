// Does iOS Safari keep a localStorage write made in the hide event when the page never runs again? No driver: pages are opened in
// ordinary Safari with `simctl openurl`, and tell this server what they saw.
// Page A holds a text in memory and writes it as it hides. Page B opens, which hides A. A's signal makes this script kill every page
// process at once (`kill`) or the whole of Safari (`quit`). Page R, opened after that, reads the record.
import { execFile, execFileSync } from 'node:child_process';
import http from 'node:http';

const PORT = 4711, E = process.env, RUNS = Number(E.RUNS || 10), BUDGET = Number(E.BUDGET_S || 540) * 1000, T0 = Date.now();
const nap = (ms) => new Promise((f) => setTimeout(f, ms));
const sh = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8', timeout: 200000 });
const armed = new Set(); let heard = () => {}; const log = [];
const TEXT = "const text = (n, size) => 'r' + n + ':' + 'x'.repeat(size - 20) + ':' + n;";
const pageA = (n, size, w) => `<!doctype html><title>A ${n}</title><p>A ${n}<script>${TEXT}
let done = false; const go = (e) => { if (done || (e.type === 'visibilitychange' && document.visibilityState !== 'hidden')) return; done = true; const t = performance.now(); let err = '';
 if (${w}) try { localStorage.setItem('r${n}', text(${n}, ${size})); } catch (x) { err = x.name; }
 navigator.sendBeacon('/say?what=hid&n=${n}&by=' + e.type + '&vis=' + document.visibilityState + '&ms=' + (performance.now() - t).toFixed(1) + '&err=' + err); };
document.addEventListener('visibilitychange', go); addEventListener('pagehide', go); window.hideNow = () => { Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); };
fetch('/say?what=ready&n=${n}&vis=' + document.visibilityState);</script>`;
const pageR = (n, size) => `<!doctype html><title>R ${n}</title><p>R ${n}<script>${TEXT}
const v = localStorage.getItem('r${n}'); localStorage.removeItem('r${n}'); fetch('/say?what=read&n=${n}&got=' + (v === null ? 'missing' : v === text(${n}, ${size}) ? 'there' : 'damaged:' + v.length));</script>`;
const server = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), g = Object.fromEntries(u.searchParams);
	if (u.pathname === '/say') { heard({ ...g, at: Date.now() }); r.writeHead(204).end(); return; }
	const html = (t) => r.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(t);
	// Safari may load a killed page again: only the first load of a round's page is live, so it can never write a second time.
	if (u.pathname === '/a') { if (armed.has(g.n)) return html('<p>used'); armed.add(g.n); return html(pageA(+g.n, +g.size, g.w === '1')); }
	if (u.pathname === '/r') return html(pageR(+g.n, +g.size));
	html(`<!doctype html><title>B</title><p>B<script>fetch('/say?what=b')</script>`); }).listen(PORT);
let os;
if (E.REHEARSE) os = await (await import(E.REHEARSE)).default(PORT);
else {
	const all = () => Object.entries(JSON.parse(sh('list', 'devices', 'available', '-j')).devices).flatMap(([rt, ds]) => ds.map((d) => ({ ...d, rt }))).filter((d) => /iOS/.test(d.rt) && /^iPhone/.test(d.name));
	let d = all().find((x) => x.state === 'Booted'); const mine = !d; if (!d) { d = all().sort((a, b) => b.rt.localeCompare(a.rt, 'en', { numeric: true }))[0]; sh('boot', d.udid); } sh('bootstatus', d.udid, '-b');
	console.log(`DEVICE ${d.name} ${d.rt.split('.').pop()} ${mine ? 'booted here' : 'already up'}`);
	const pages = () => execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map((l) => l.trim().match(/^(\d+)\s+(.*)$/)).filter((m) => m && /com\.apple\.WebKit\.WebContent/.test(m[2]) && /CoreSimulator|simruntime|RuntimeRoot/.test(m[2])).map((m) => +m[1]);
	os = { open: (url) => new Promise((ok) => execFile('xcrun', ['simctl', 'openurl', d.udid, url], { timeout: 60000 }, (e) => ok(e ? String(e.message).slice(0, 120) : ''))), hide: () => {},
		kill: () => { let n = 0; for (const p of pages()) try { process.kill(p, 'SIGKILL'); n++; } catch {} return n; }, quit: () => { try { sh('terminate', d.udid, 'com.apple.mobilesafari'); return 1; } catch { return 0; } }, end: () => { if (mine) try { sh('shutdown', d.udid); } catch {} } };
}
/** Open a page and wait for what it says; asked again once, since a killed Safari can miss a link. */
const ask = async (path, what, n, ms, act) => { for (let i = 0; i < 2; i++) { let done; const p = new Promise((f) => (done = f)); heard = (v) => { if (v.what === what && (n === undefined || v.n === String(n))) { if (act) v.did = act(v); done(v); } }; const url = `http://localhost:${PORT}${path}`; const o = os.open(url).then((e) => e && log.push(`openurl ${path}: ${e}`)); if (what === 'hid') Promise.resolve(o).then(() => os.hide()); const v = await Promise.race([p, nap(ms)]); await o; if (v) return v; if (what === 'hid') return null; } return null; };
const first = await ask('/b', 'b', undefined, 120000); console.log(`FIRST page ${first ? 'ok' : 'never came'} after ${Math.round((Date.now() - T0) / 1000)} s`);
if (!first) { console.log(log.join('\n')); os.end(); process.exit(1); }
const KB = [1, 100, 400], plan = []; for (let i = 0; i < RUNS; i++) { for (const how of ['kill', 'quit']) for (const kb of KB) plan.push([how, kb, 1]); if (i % 3 === 0) plan.push(['kill', 1, 0], ['quit', 1, 0], ['none', 400, 1]); }
const sum = new Map(); let n = 0;
for (const [how, kb, w] of plan) { if (Date.now() - T0 > BUDGET) { console.log(`NOTE stopped at the time limit after ${n} of ${plan.length} rounds`); break; }
	n++; const size = kb * 1024, name = `${w ? '' : 'NO WRITE '}${how} ${kb} KB`; let res, note = '';
	const a = await ask(`/a?n=${n}&size=${size}&w=${w}`, 'ready', n, 25000);
	if (!a) res = 'no answer (A)'; else { await nap(400);
		const h = await ask('/b', 'hid', n, 25000, (v) => { const c = how === 'none' ? 0 : os[how](); return `${c} after ${Date.now() - v.at} ms`; });
		if (!h) res = 'A never hid'; else { note = `${a.vis} -> ${h.vis} by ${h.by}, write ${h.ms} ms${h.err ? ` ${h.err}` : ''}, killed ${h.did}`; if (how !== 'none' && h.did.startsWith('0 ')) res = 'nothing was killed'; await nap(1200); const r = await ask(`/r?n=${n}&size=${size}`, 'read', n, 30000); res = res ?? r?.got ?? 'no answer (R)'; } }
	const t = sum.get(name) ?? {}; t[res] = (t[res] ?? 0) + 1; sum.set(name, t); console.log(`ROUND ${n} ${name}: ${res} | ${note}`); }
for (const [k, v] of sum) console.log(`TOTAL ${k}: ${JSON.stringify(v)}`); if (log.length) console.log(`NOTE ${log.length} openurl errors, first: ${log[0]}`);
const real = [...sum].filter(([k]) => /^(kill|quit)/.test(k)).flatMap(([, v]) => Object.entries(v)), c = (k) => sum.get(k) ?? {};
const count = (x) => real.filter(([k]) => x(k)).reduce((s, [, m]) => s + m, 0), lost = count((k) => k === 'missing' || k.startsWith('damaged')), kept = count((k) => k === 'there');
const ok = ['NO WRITE kill 1 KB', 'NO WRITE quit 1 KB'].every((k) => c(k).missing && !c(k).there) && c('none 400 KB').there && !c('none 400 KB').missing;
console.log(`VERDICT kept ${kept}, lost ${lost}; controls ${ok ? 'right' : 'WRONG, so no answer'}; ${Math.round((Date.now() - T0) / 1000)} s`); await os.end(); server.close(); process.exit(0);
