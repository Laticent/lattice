// Does iOS Safari keep a localStorage write made in the hide event when the page never runs again?
// A tab holds a text in memory only, and writes it as it hides (visibilitychange or pagehide, whichever is first). It then
// signals this script, which at once kills the tab's process (SIGKILL). Another tab reads the record. `close`: the tab is closed instead.
async function runHideWrite(id) {
	const s = `/session/${id}`;
	const cap = { timeoutMs: 60000 };
	const PORT = 4700;
	const signals = new Map();
	let onSignal = () => {};
	const page = `<!doctype html><title>w</title><p>hide write<script>
window.arm = (key, size) => { const text = key + ':' + 'x'.repeat(size - key.length * 2 - 2) + ':' + key; let done = false; window.mem = key;
	const write = (e) => { if (done || (e.type === 'visibilitychange' && document.visibilityState !== 'hidden')) return; done = true; const t = performance.now(); let err = ''; try { localStorage.setItem(key, text); } catch (x) { err = x.name; }
		navigator.sendBeacon('/hid?key=' + key + '&by=' + e.type + '&ms=' + (performance.now() - t).toFixed(1) + '&err=' + err); };
	document.addEventListener('visibilitychange', write); addEventListener('pagehide', write); return 1; };
</script>`;
	const server = http.createServer((q, r) => {
		const u = new URL(q.url, 'http://x');
		if (u.pathname === '/hid') { const v = { ...Object.fromEntries(u.searchParams), at: Date.now() }; signals.set(v.key, v); onSignal(v); r.writeHead(204); r.end(); return; }
		r.writeHead(200, { 'content-type': 'text/html' }); r.end(page);
	}).listen(PORT);
	const run = async (body) => { const r = await wd('POST', `${s}/execute/sync`, { script: `try { return { v: (() => { ${body} })() }; } catch (e) { return { error: String(e) }; }`, args: [] }, cap); if (r?.error) throw new Error(r.error); return r?.v; };
	const front = (handle) => wd('POST', `${s}/window`, { handle }, cap);
	const fakeHide = process.env.FAKE_HIDE; // the rehearsal's browser sends no hide event by itself
	const PROC = new RegExp(process.env.PROC || 'com\\.apple\\.WebKit\\.WebContent');
	const IN_SIM = new RegExp(process.env.IN_SIM || 'CoreSimulator|simruntime|RuntimeRoot');
	const procs = () => execFileSync('ps', ['-axo', 'pid=,time=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map((l) => l.trim().match(/^(\d+)\s+(\S+)\s+(.*)$/)).filter((m) => m && PROC.test(m[3]) && IN_SIM.test(m[3])).map((m) => ({ pid: Number(m[1]), cpu: m[2].split(/[:-]/).reduce((a, x) => a * 60 + Number(x), 0) }));
	const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
	/** The process of the tab in front: the one that used the processor while its page counted. */
	const pidOfFront = async () => {
		const before = new Map(procs().map((p) => [p.pid, p.cpu]));
		await run('const t = Date.now(); let n = 0; while (Date.now() - t < 1500) n++; return n;');
		const used = procs().map((p) => ({ pid: p.pid, d: p.cpu - (before.get(p.pid) ?? 0) })).sort((a, b) => b.d - a.d);
		return used[0]?.d > 0.7 && !(used[1]?.d > 0.7) ? used[0].pid : null;
	};
	const home = await wd('GET', `${s}/window`);
	await wd('POST', `${s}/url`, { url: `http://localhost:${PORT}/` }, cap);
	const SIZES = [1024, 100 * 1024, 400 * 1024];
	const RUNS = Number(process.env.RUNS || 20);
	const BUDGET = Number(process.env.BUDGET_S || 420) * 1000;
	const t0 = Date.now();
	const tally = new Map();
	const steps = [];
	let n = 0;
	for (let i = 0; i < RUNS; i++) for (const size of SIZES) for (const how of i < Math.ceil(RUNS / 4) ? ['kill', 'close'] : ['kill']) {
		if (Date.now() - t0 > BUDGET) continue;
		const key = `r${++n}`;
		const c = `${how} ${size / 1024} KB`;
		const out = { kept: false, note: '' };
		let w;
		try {
			w = (await wd('POST', `${s}/window/new`, { type: 'tab' }, cap)).handle;
			await front(w);
			await wd('POST', `${s}/url`, { url: `http://localhost:${PORT}/?${key}` }, cap);
			const pid = how === 'kill' ? await pidOfFront() : null;
			if (how === 'kill' && !pid) throw new Error('could not tell which process is the tab');
			await run(`return arm(${JSON.stringify(key)}, ${size});`);
			let gone = null;
			onSignal = (v) => { if (v.key === key && pid) { process.kill(pid, 'SIGKILL'); gone = Date.now() - v.at; } };
			if (fakeHide) await run(`Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' }); setTimeout(() => document.dispatchEvent(new Event('visibilitychange')), 0); return 1;`);
			if (how === 'close') { await wd('DELETE', `${s}/window`, undefined, cap); w = null; }
			await front(home);
			for (let k = 0; k < 40 && !signals.has(key); k++) await sleep(100);
			const sig = signals.get(key);
			if (sig) out.note = `${sig.by}, ${sig.ms} ms${sig.err ? `, ${sig.err}` : ''}`;
			else if (how === 'kill') { out.note = 'no signal'; process.kill(pid, 'SIGKILL'); }
			else out.note = 'no signal';
			if (pid) { for (let k = 0; k < 20 && alive(pid); k++) await sleep(50); out.note += alive(pid) ? ', process STILL ALIVE' : `, killed ${gone ?? '?'} ms after the signal`; }
			const read = `const v = localStorage.getItem(${JSON.stringify(key)}); return v === null ? 'missing' : v.length === ${size} && v.startsWith(${JSON.stringify(`${key}:`)}) && v.endsWith(${JSON.stringify(`:${key}`)}) ? 'whole' : 'cut to ' + v.length;`;
			let got = await run(read);
			const r0 = Date.now();
			while (got !== 'whole' && Date.now() - r0 < 3000) { await sleep(200); got = await run(read); }
			if (got === 'whole') out.note += `, read after ${Date.now() - r0} ms`;
			else { await run('setTimeout(() => location.reload(), 0); return 1;'); await sleep(1500); got = await run(read); out.note += `, ${got} after a reload of the reader`; }
			out.kept = got === 'whole';
			await run(`localStorage.removeItem(${JSON.stringify(key)}); return 1;`);
		} catch (e) { out.note += ` ERROR ${String(e.message || e).slice(0, 200)}`; out.error = true; }
		onSignal = () => {};
		if (w) { await front(w).then(() => wd('DELETE', `${s}/window`, undefined, cap)).catch(() => {}); }
		await front(home).catch(() => {});
		const t = tally.get(c) ?? { kept: 0, of: 0, error: 0 };
		if (out.error) t.error++; else { t.of++; if (out.kept) t.kept++; }
		tally.set(c, t);
		console.log(`WRITE ${out.error ? 'none' : out.kept ? 'kept' : 'LOST'} ${c} | ${out.note}`);
	}
	server.close();
	for (const [c, t] of tally) steps.push({ name: c, pass: t.of > 0 && t.kept === t.of, detail: `kept ${t.kept} of ${t.of}${t.error ? `, ${t.error} not run` : ''}` });
	const ok = steps.length > 0 && steps.every((x) => x.pass);
	console.log(`VERDICT ${ok ? 'KEPT EVERY TIME' : 'NOT EVERY TIME'}: ${steps.map((x) => `${x.name}: ${x.detail}`).join('; ')}`);
	return { ok, error: steps.filter((x) => !x.pass).map((x) => x.name).join('; ') || undefined, steps, ua: await run('return navigator.userAgent;').catch(() => ''), width: await run('return innerWidth;').catch(() => 0) };
}
