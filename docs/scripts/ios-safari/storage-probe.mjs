/**
 * What Safari on iOS keeps of a localStorage entry written just before the page goes away (#4693). A bare page, no Studio:
 * it writes a counter every 50 ms ("tick", as typing does), and an entry on `visibilitychange` to hidden and on `pagehide`,
 * and tells this server what it wrote. Then the app is switched, another tab opens in front, the tab is closed, its web
 * process is killed, or Safari is. A new page reads the entries back.
 *
 *   node storage-probe.mjs            boots an iPhone Simulator (macOS, Xcode 26); ROUNDS=3
 *   ENGINE=webkit node storage-probe.mjs   Playwright's WebKit on Linux: only the arms it can do
 *
 * kept: read back. LOST: the page said it wrote, and it was not there. not seen: neither, so the event did not run, or the
 * page died before it could say so.
 *
 * It reports, and exits 1 only when an arm could not be read. A Simulator is not an iPhone: it has the Mac's memory, disk
 * and CPU, so it never kills a page for memory, and its web processes are not suspended the way a phone's are.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROUNDS = Number(process.env.ROUNDS || 3);
const PORT = Number(process.env.PORT || 4399);
const BASE = `http://localhost:${PORT}`;
const BIG = 400 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const WRITER = `<!doctype html><meta name=viewport content="width=device-width"><title>w</title><h1 id=h></h1><script>
const q = new URLSearchParams(location.search), id = q.get('id'), size = +q.get('size');
const say = (what, n = 0) => navigator.sendBeacon('/said?id=' + id + '&what=' + what + '&n=' + n);
const put = (k, v) => { try { localStorage.setItem('p:' + id + ':' + k, v); return true; } catch (e) { say('error-' + k + '-' + e.name); return false; } };
const pad = 'x'.repeat(size);
if (localStorage.getItem('p:' + id + ':started')) { h.textContent = 'restored'; say('restored'); }
else {
	put('started', '1'); h.textContent = id;
	let n = 0;
	setInterval(() => { if (put('tick', String(++n))) say('tick', n); }, 50);
	addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && put('hidden', n + ' ' + pad)) say('hidden', n); });
	addEventListener('pagehide', () => { if (put('pagehide', n + ' ' + pad)) say('pagehide', n); });
	if (q.get('leave')) setTimeout(() => { location.href = '/other'; }, 2500);
	say('started');
}
</script>`;
const READER = `<!doctype html><title>r</title><script>
const id = new URLSearchParams(location.search).get('id'), g = (k) => localStorage.getItem('p:' + id + ':' + k);
fetch('/read?id=' + id, { method: 'POST', body: JSON.stringify({ started: g('started'), tick: +g('tick'), hidden: g('hidden')?.length ?? 0, pagehide: g('pagehide')?.length ?? 0 }) })
	.then(() => { for (const k of ['tick', 'hidden', 'pagehide']) localStorage.removeItem('p:' + id + ':' + k); document.title = 'read'; });
</script>`;

const said = new Map();
const reads = new Map();
const server = http.createServer((req, res) => {
	const url = new URL(req.url, BASE);
	const id = url.searchParams.get('id');
	if (url.pathname === '/said') {
		const s = said.get(id) ?? {};
		s[url.searchParams.get('what')] = Math.max(s[url.searchParams.get('what')] ?? 0, Number(url.searchParams.get('n')));
		said.set(id, s);
		return res.writeHead(204).end();
	}
	if (url.pathname === '/read') {
		let body = '';
		req.on('data', (d) => { body += d; }).on('end', () => { reads.set(id, JSON.parse(body)); res.writeHead(204).end(); });
		return;
	}
	res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(url.pathname === '/w' ? WRITER : url.pathname === '/r' ? READER : '<!doctype html><title>other</title><h1>another tab</h1>');
});
await new Promise((r) => server.listen(PORT, r));
/** Until `ok()`, at most `ms`: false when it never was. */
async function until(ok, ms) {
	for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return true;
	return ok();
}

const w = (id, size) => `${BASE}/w?id=${id}&size=${size}`;
/** The same page, which leaves by itself for another one after 2.5 s: the control, where both events must be seen. */
const wLeaves = (id, size) => `${w(id, size)}&leave=1`;
const typing = (id) => until(() => (said.get(id)?.tick ?? 0) >= 20, 60_000);

/** Arms: `go(id, size)` leaves the page in the way its name says; `back()` makes the browser ready for a reader page. */
async function simulator() {
	const simctl = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8', timeout: 300_000, stdio: ['ignore', 'pipe', 'pipe'] });
	const all = JSON.parse(simctl('list', 'devices', 'available', '-j')).devices;
	const [runtime, phone] = Object.entries(all).filter(([k]) => k.includes('iOS')).flatMap(([k, ds]) => ds.filter((d) => /^iPhone/.test(d.name)).map((d) => [k, d])).pop();
	console.log(`${phone.name}, ${runtime.split('.').pop()}, ${execFileSync('xcodebuild', ['-version'], { encoding: 'utf8' }).replace(/\n/g, ' ')}`);
	const id = phone.udid;
	if (phone.state !== 'Booted') simctl('boot', id);
	simctl('bootstatus', id, '-b');
	const open = (url) => simctl('openurl', id, url);
	const away = () => simctl('launch', id, 'com.apple.Preferences');
	const kill = () => simctl('terminate', id, 'com.apple.mobilesafari');
	// A Simulator's processes are the Mac's own: the page's process dies as it does when iOS reclaims memory.
	const killPage = () => execFileSync('pkill', ['-9', '-f', 'com.apple.WebKit.WebContent']);
	open(`${BASE}/other`);
	await sleep(15_000);
	const start = async (n, size) => {
		open(w(n, size));
		if (!(await typing(n))) throw new Error('the page never wrote');
	};
	const arm = (leave) => async (n, size) => {
		await start(n, size);
		await leave();
	};
	return {
		arms: {
			'left for another page (control)': async (n, size) => { open(wLeaves(n, size)); await sleep(6000); },
			'app switched, then back': arm(async () => { away(); await sleep(3000); }),
			'another tab in front': arm(async () => { open(`${BASE}/other`); await sleep(2000); }),
			'app switched, Safari killed at once': arm(async () => { away(); kill(); }),
			'app switched, Safari killed 1 s later': arm(async () => { away(); await sleep(1000); kill(); }),
			'app switched, Safari killed 5 s later': arm(async () => { away(); await sleep(5000); kill(); }),
			'app switched, its page process killed 1 s later': arm(async () => { away(); await sleep(1000); killPage(); await sleep(500); }),
			'page process killed while typing': arm(async () => { killPage(); await sleep(500); }),
			'Safari killed while typing': arm(async () => kill()),
		},
		read: (n) => open(`${BASE}/r?id=${n}`),
		end: () => simctl('shutdown', id),
	};
}
/** A tab closed by WebDriver, in Safari's own automation session (its storage is separate, and goes with the session). */
async function closedTab() {
	const driver = process.env.WEBDRIVER_URL;
	const call = async (method, at, body) => {
		const r = await fetch(driver + at, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
		const { value } = await r.json();
		if (!r.ok) throw new Error(`${at}: ${value?.message ?? r.status}`);
		return value;
	};
	// The driver is started just before this script: wait until it answers.
	let up = false;
	for (const end = Date.now() + 60_000; !up && Date.now() < end; ) up = await call('GET', '/status').then(() => true, () => sleep(500).then(() => false));
	if (!up) throw new Error('safaridriver did not answer within 60 s');
	const { sessionId } = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true } } });
	const s = `/session/${sessionId}`;
	const home = await call('GET', `${s}/window`);
	return {
		arms: {
			'tab closed': async (n, size) => {
				const { handle } = await call('POST', `${s}/window/new`, { type: 'tab' });
				await call('POST', `${s}/window`, { handle });
				await call('POST', `${s}/url`, { url: w(n, size) });
				if (!(await typing(n))) throw new Error('the page never wrote');
				await call('DELETE', `${s}/window`);
				await call('POST', `${s}/window`, { handle: home });
			},
		},
		read: (n) => call('POST', `${s}/url`, { url: `${BASE}/r?id=${n}` }),
		end: () => call('DELETE', s),
	};
}
async function playwright() {
	const { createRequire } = await import('node:module');
	const { webkit } = createRequire(import.meta.url)('playwright');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storage-probe-'));
	let ctx = await webkit.launchPersistentContext(dir);
	const pids = (what) => execFileSync('pgrep', ['-f', what], { encoding: 'utf8' }).trim().split('\n').map(Number);
	const start = async (n, size) => {
		const page = await ctx.newPage();
		await page.goto(w(n, size));
		if (!(await typing(n))) throw new Error('the page never wrote');
		return page;
	};
	return {
		arms: {
			'left for another page (control)': async (n, size) => { await (await ctx.newPage()).goto(wLeaves(n, size)); await sleep(4000); },
			'tab closed': async (n, size) => { await (await start(n, size)).close({ runBeforeUnload: true }); await sleep(500); },
			'browser killed while typing': async (n, size) => {
				await start(n, size);
				for (const p of pids(dir)) try { process.kill(p, 'SIGKILL'); } catch {}
				await sleep(1000);
				ctx = await webkit.launchPersistentContext(dir);
			},
		},
		read: async (n) => (await ctx.newPage()).goto(`${BASE}/r?id=${n}`),
		end: () => ctx.close(),
	};
}

const rows = [];
let unread = 0;
async function run({ arms, read, end }) {
	for (const [name, go] of Object.entries(arms))
		for (const size of [100, BIG])
			for (let i = 1; i <= ROUNDS; i++) {
				const n = `${rows.length}-${Date.now().toString(36)}`;
				const row = { arm: name, size: size === BIG ? '400 KB' : 'small', round: i };
				rows.push(row);
				try {
					await go(n, size);
					const s = { ...said.get(n) };
					await read(n);
					if (!(await until(() => reads.has(n), 60_000))) throw new Error('the entries were never read back');
					const r = reads.get(n);
					// The page tells of a write just after it, so the last word can be missing: `kept` above `said` is that.
					const kept = (k) => (r[k] ? 'kept' : s[k] === undefined ? 'not seen' : 'LOST');
					Object.assign(row, { hidden: kept('hidden'), pagehide: kept('pagehide'), said: s.tick, tick: r.tick, lost: `${Math.max(0, s.tick - r.tick) * 50} ms` });
					const errors = Object.keys(s).filter((k) => k.startsWith('error'));
					if (errors.length) row.errors = errors.join(' ');
				} catch (e) {
					unread++;
					row.failed = String(e.message).slice(0, 160);
				}
				console.log(JSON.stringify(row));
			}
	await Promise.resolve(end()).catch(() => {});
}
if (process.env.ENGINE === 'webkit') await run(await playwright());
else {
	if (process.env.WEBDRIVER_URL)
		await closedTab().then(run, (e) => { unread++; console.log(`tab closed: not run, ${e.message}`); });
	await run(await simulator());
}
const out = process.env.ARTIFACT_DIR || 'platform-suite-artifacts';
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'storage-probe.json'), JSON.stringify(rows, null, '\t'));
server.close();
server.closeAllConnections();
console.log(`${rows.length} runs, ${unread} not read`);
process.exit(unread ? 1 : 0);
