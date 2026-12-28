import http from 'node:http'; 
import { createRequire } from 'node:module'; import os from 'node:os'; const pw = createRequire('/home/user/feybon/docs/')('playwright');
const nap = (ms) => new Promise((f) => setTimeout(f, ms)); const until = async (f, ms = 60000) => { const e = Date.now() + ms; while (Date.now() < e) { const v = await f().catch(() => null); if (v) return v; await nap(25); } return null; };
const ip = Object.values(os.networkInterfaces()).flat().find((x) => x.family === 'IPv4' && !x.internal)?.address; const s = http.createServer((_q, r) => { r.setHeader('content-type', 'text/html'); r.end('<p>x'); }).listen(+process.env.P);
const _vis = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible';
const RUNS = +(process.env.RUNS || 3);
for (const B of [process.env.B]) {
	const b = await pw[B].launch();
	for (const h of ['localhost', ip]) { if (!h) { console.log(B, 'no network address'); continue; } const p = await b.newPage(); await p.goto(`http://${h}:${process.env.P}/`); console.log(B, h === ip ? 'plain http, by address' : 'localhost', await p.evaluate(() => ({ secure: isSecureContext, locks: !!navigator.locks?.request, files: !!navigator.storage?.getDirectory }))); await p.close(); }
	for (const how of ['kill', 'ask', 'self']) for (const d of [0, 200]) { let kept = 0, n = 0; const why = [];
		for (let i = 0; i < RUNS; i++) { const c = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' }); try { const o = await c.newPage(); await o.goto('http://localhost:4501/studio/component-catalog.json'); const [p] = await Promise.all([c.waitForEvent('page'), o.evaluate(() => { window.w = window.open('/studio/'); })]);
			const ready = await until(() => p.evaluate(() => { const vis = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible'; const s = document.getElementById('studio-ssr-shell'); if (s && !s.dataset.handedOff && !s.hidden && vis(s)) { } const d = [...document.querySelectorAll('.ProseMirror')].find((e) => vis(e) && !e.closest('[inert]')); if (d) return true; const o = [...document.querySelectorAll('[aria-label="Compose — rich editor"]')].find(vis); o?.click(); return false; })); if (!ready) throw new Error('no editor');
			await nap(5000); const z = await c.newPage(); await z.goto('http://localhost:4501/studio/component-catalog.json'); await p.bringToFront();
			await p.locator('.ProseMirror p:visible').first().click(); await p.keyboard.press('End'); await p.keyboard.type(' SEED'); await nap(4000);
			await p.keyboard.type(' LASTWORD'); await nap(d); if (how === 'kill') await p.close(); else if (how === 'ask') { const g = p.waitForEvent('close', { timeout: 5000 }).catch(() => why.push('did not close')); await p.close({ runBeforeUnload: true }); await g; } else { const g = p.waitForEvent('close', { timeout: 5000 }).catch(() => why.push('did not close')); await o.evaluate(() => window.w.close()); await g; }
			const got = await z.evaluate(() => Object.values({ ...localStorage }).some((v) => v.includes('LASTWORD'))); n++; if (got) kept++; else { await nap(1500); if (await z.evaluate(() => Object.values({ ...localStorage }).some((v) => v.includes('LASTWORD')))) why.push('there 1.5 s later'); } } catch (e) { why.push(e.message.slice(0, 80)); } await c.close(); }
		console.log(B, how, `${d} ms after the last letter: in localStorage ${kept} of ${n}`, why.join('; ')); }
	await b.close(); }
s.close();
