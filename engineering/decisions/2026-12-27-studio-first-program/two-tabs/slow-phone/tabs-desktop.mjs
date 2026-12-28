// SIZE=desktop (1440x900, no touch) or phone; BROWSER=webkit, chromium or firefox (firefox is written but was never run here: tabs on one site can share a process there, so leave PAUSE unset). Everything else as slow-phone.mjs, which this extends.
// Three tabs on a slow phone: the iPhone Simulator script's own steps (sim-steps.mjs) in Playwright's WebKit at phone size.
// CPU: a cgroup quota shared by all tabs, in percent of one core. LAG: set on the server. STORE: ms added to each vault write and file read.
// PAUSE: when a tab leaves the front it is told it is hidden and, after so many ms, its whole process stops (SIGSTOP) until it is
// in front again. That is a stand-in for iOS suspending a background tab, not iOS itself. A comma list is used in turn; unset = no pause.
import { execFileSync } from 'node:child_process'; 
import fs from 'node:fs'; import { createRequire } from 'node:module';import os from 'node:os'; import path from 'node:path'; 
import { twoTabsCase } from './sim-steps.mjs'; import { switchCase } from './switch-steps3.mjs';

const pw = createRequire('/home/user/feybon/docs/')('playwright'); const B = process.env.BROWSER || 'webkit'; const DESK = process.env.SIZE === 'desktop';
const env = process.env; const nap = (ms) => new Promise((f) => setTimeout(f, ms));
const PAUSES = env.PAUSE ? env.PAUSE.split(',').map(Number) : [null]; const STORE = +(env.STORE || 0); const DUTY = env.DUTY ? env.DUTY.split('/').map(Number) : null; const START = +(env.START || 0);
const kids = (root) => { const L = execFileSync('ps', ['-eo', 'pid,ppid,args'], { maxBuffer: 1 << 26 }).toString().split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean); if (B === 'webkit') return L.filter((x) => /WPEWebProcess/.test(x[3].split(' ')[0]) && x[2] === String(root)).map((x) => +x[1]); const under = new Set([String(root)]); for (let i = 0; i < 6; i++) for (const x of L) if (under.has(x[2])) under.add(x[1]); if (B === 'firefox') return L.filter((x) => under.has(x[1]) && x[3].includes('-contentproc') && /\stab$/.test(x[3].trim())).map((x) => +x[1]); return L.filter((x) => under.has(x[1]) && x[3].includes('--type=renderer') && !x[3].includes('--extension-process')).map((x) => +x[1]); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const watch = ({ STORE }) => {
	if (window.top !== window) return;
	const W = ['SEED', 'TABONE', 'TABTWO', 'TABTHREE']; const n = (t) => W.map((w) => t.split(w).length - 1).join(',');
	const say = (what, t) => { if (/SEED|TABONE|TABTWO|TABTHREE/.test(t)) console.log(`P9 ${Date.now()} ${what} ${n(t)}`); };
	const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { set.call(this, k, v); if (k.startsWith('feybon-studio-typed-')) say('typed-record', String(v)); if (/^feybon-studio-(boot-src|tab-boot-src|src-)/.test(k)) { let base = ''; try { base = ` base=${JSON.parse(v).base ?? '-'}`; } catch {} say(`${this === localStorage ? 'shared' : 'own'}:${k.slice(14)}${base}`, String(v)); } };
	let vis = 'visible'; Object.defineProperty(document, 'visibilityState', { get: () => vis, configurable: true }); Object.defineProperty(document, 'hidden', { get: () => vis === 'hidden', configurable: true });
	window.__vis = (v) => { if (v === vis) return; vis = v; document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); };
	const dec = new TextDecoder(); const bytes = (d, out = [], depth = 0) => { if (!d || depth > 3) return out; if (typeof d === 'string') out.push(d); else if (d instanceof ArrayBuffer || ArrayBuffer.isView(d)) out.push(dec.decode(d)); else if (typeof d === 'object') for (const v of Object.values(d)) bytes(v, out, depth + 1); return out; };
	const post = Worker.prototype.postMessage; Worker.prototype.postMessage = function (m, x) {
		if (!this.__p9 && !(m && typeof m === 'object')) return post.call(this, m, x);
		const t = bytes(m).join(' '); if (/SEED|TABONE|TABTWO|TABTHREE/.test(t) && t.length < 400000) { say(`${t.includes('The room gets it') ? 'deck-file' : 'update-file'}-write`, t); if (!this.__p9) { this.__p9 = 1; this.addEventListener('message', () => console.log(`P9 ${Date.now()} worker-answered`)); } }
		if (!STORE) return post.call(this, m, x); setTimeout(() => post.call(this, m, x), STORE);
	};
	if (STORE && window.FileSystemFileHandle) { const g = FileSystemFileHandle.prototype.getFile; FileSystemFileHandle.prototype.getFile = async function () { await new Promise((f) => setTimeout(f, STORE)); return g.call(this); }; }
};
const KIND = env.KIND || 'three';
for (let r = 0; r < +(env.RUNS || 1); r++) {
	const grace = PAUSES[(r + START) % PAUSES.length]; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p9-wk-')); const cg = `/sys/fs/cgroup/cpu/p9-${process.pid}`; const t0 = Date.now(); const log = []; const ms = () => Date.now() - t0;
	if (env.CPU) { fs.mkdirSync(cg, { recursive: true }); fs.writeFileSync(`${cg}/cpu.cfs_period_us`, '50000'); fs.writeFileSync(`${cg}/cpu.cfs_quota_us`, String(+env.CPU * 500)); }
	const ctx = await pw[B].launchPersistentContext(dir, { ...(B === 'chromium' ? { executablePath: '/opt/pw-browsers/chromium', args: ['--disable-features=BackForwardCache,SpareRendererForSitePerProcess'] } : {}), ...(DESK ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 402, height: 714 }, ...(B === 'firefox' ? {} : { isMobile: true }), hasTouch: true }), deviceScaleFactor: 1, serviceWorkers: 'block' });
	const root = execFileSync('ps', ['-eo', 'pid,args'], { maxBuffer: 1 << 26 }).toString().split('\n').filter((l) => l.includes(dir) && (B === 'webkit' ? /MiniBrowser/.test(l.trim().split(/\s+/)[1]) : !l.includes('--type=') && !l.includes('-contentproc'))).map((l) => +l.trim().split(/\s+/)[0]).sort((x, y) => y - x)[0];
	await ctx.addInitScript(watch, { STORE });
	const seen = new Set(kids(root)); let front = null; let id = 0; const tabs = new Map();
	const own = (t) => { for (const p of kids(root)) if (!seen.has(p)) { seen.add(p); t.pids.push(p); if (env.CPU) fs.writeFileSync(`${cg}/cgroup.procs`, String(p)); } };
	const sig = (t, s) => { for (const p of t.pids) if (alive(p)) process.kill(p, s); }; const wake = (t) => { clearTimeout(t.timer); clearInterval(t.beat); if (t.stopped) { for (const p of t.pids) if (alive(p)) process.kill(p, 'SIGCONT'); t.stopped = false; log.push(`${ms()} ${t.name} resumed`); } };
	const show = async (t) => {
		if (front === t) return; const old = front; front = t; wake(t);
		if (old && !old.gone && grace !== null) { await old.p.evaluate(() => window.__vis?.('hidden')).catch(() => {}); log.push(`${ms()} ${old.name} hidden`); old.timer = setTimeout(() => { for (const p of old.pids) if (alive(p)) process.kill(p, 'SIGSTOP'); old.stopped = true; log.push(`${ms()} ${old.name} paused, processes ${old.pids.length}`); if (DUTY) old.beat = setInterval(() => { sig(old, 'SIGCONT'); setTimeout(() => { if (old.stopped) sig(old, 'SIGSTOP'); }, DUTY[0]); }, DUTY[1]); }, grace); }
		if (grace !== null) { await t.p.evaluate(() => window.__vis?.('visible')).catch(() => {}); log.push(`${ms()} ${t.name} in front`); } await t.p.bringToFront().catch(() => {});
	};
	const run = (body) => front.p.evaluate(`(() => { ${body} })()`);
	const d = {
		run, front: show, shot: async (end = '') => { if (end && env.OUT) await front.p.screenshot({ path: `${env.OUT}/${env.ARM}-${KIND}-${process.pid}-${r}${end}.png` }).catch(() => {}); },
		newTab: async () => { const p = await ctx.newPage(); const t = { p, name: `tab${id++}`, pids: [] }; own(t); p.on('console', (m) => { const s = m.text(); if (s.startsWith('P9 ')) { const [, at, ...w] = s.split(' '); log.push(`${+at - t0} ${t.name} ${w.join(' ')}`); } }); p.on('pageerror', (e) => log.push(`${ms()} ${t.name} error ${e.message.slice(0, 120)}`)); return t; },
		go: async (t, url) => { await show(t); t.p.goto(url, { waitUntil: 'commit', timeout: 180000 }).catch(() => {}); for (let i = 0; i < 100 && !t.p.url().includes('/studio'); i++) await nap(50); own(t); },
		reload: async () => { await run('window.__old = 1; setTimeout(() => location.reload(), 0); return 1;'); for (let i = 0; i < 480; i++) { if (await run('return window.__old !== 1;').catch(() => false)) return; await nap(250); } throw new Error('NOT STARTED: the reload never answered'); },
		close: async (t) => { await show(t); await t.p.close(); t.gone = true; log.push(`${ms()} ${t.name} closed, processes ${t.pids.length}`); front = null; },
		leave: async (t) => { const gone = new Promise((f) => t.p.on('close', f)); await t.p.close({ runBeforeUnload: true }); await Promise.race([gone, nap(5000)]); t.gone = true; log.push(`${ms()} ${t.name} closed by the person`); front = null; },
		both: (hs, bodies) => Promise.all(hs.map((h, i) => h.p.evaluate(`(async () => { ${bodies[i]} })()`))),
		sure: () => front.p.evaluate(() => ({ touch: navigator.maxTouchPoints, ua: navigator.userAgent.slice(0, 60) })),
		note: (w) => log.push(`${ms()} ${front.name} ${w}`),
		kill: async (t) => { clearTimeout(t.timer); clearInterval(t.beat); t.gone = true; for (const p of t.pids) if (alive(p)) process.kill(p, 'SIGKILL'); log.push(`${ms()} ${t.name} dropped`); await nap(500); },
		drop: async (t, url) => { clearTimeout(t.timer); clearInterval(t.beat); for (const p of t.pids) if (alive(p)) process.kill(p, 'SIGKILL'); t.pids = []; t.stopped = false; log.push(`${ms()} ${t.name} dropped, loads again`); await nap(500); { const old = t.p; t.p = null; const np = await old.reload({ waitUntil: "commit", timeout: 15000 }).then(() => old, (e) => { log.push(`${ms()} reload after drop: ${e.message.slice(0, 80)}`); return null; }); if (!np) throw new Error("no reload after a drop"); t.p = old; } own(t); await show(t); },
		turn: async () => { throw new Error('not here'); },
	};
	const out = await Promise.race([KIND === 'switch' ? switchCase(d, { base: `http://localhost:${env.PORT}`, wait: +(env.WAIT || 0), end: env.END || 'killed', away: +(env.AWAY || 30000) }) : twoTabsCase(d, { base: `http://localhost:${env.PORT}`, kind: KIND, startMs: 180000 }), nap(560000).then(() => ({ ok: false, error: 'out of time', steps: [] }))]);
	const cnt = out.final?.split(',').slice(0, KIND === 'switch' ? (env.END === 'look' ? 2 : 3) : 4).map(Number) ?? null;
	const res = !cnt ? 'stopped' : out.ok ? 'right' : [cnt.some((x) => x === 0) && 'lost', cnt.some((x) => x > 1) && 'doubled', !out.whole && 'rest changed'].filter(Boolean).join('+');
	console.log(JSON.stringify({ arm: env.ARM, kind: KIND, end: out.end, wait: out.wait, grace, cpu: env.CPU, duty: env.DUTY, store: STORE, res, b: B, size: DESK ? 'desktop' : 'phone', dev: out.dev, final: out.final, whole: out.whole, first: out.firstStart, second: out.secondStart, secs: Math.round(ms() / 1000), steps: out.steps, error: out.error, log }));
	for (const p of seen) if (alive(p)) process.kill(p, 'SIGCONT'); await ctx.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true }); await nap(300); try { fs.rmdirSync(cg); } catch {}
}
process.exit(0);
