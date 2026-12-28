// Is the newest text in localStorage before the hide event returns? Read in the same task as the event.
import { createRequire } from 'node:module'; const pw = createRequire('/home/user/feybon/docs/')('playwright'); const nap = (ms) => new Promise((f) => setTimeout(f, ms));
const vis = "const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible' && !e.closest('[inert]'); const doc = () => [...document.querySelectorAll('.ProseMirror')].find(shown);";
for (const B of ['chromium', 'firefox', 'webkit']) { const b = await pw[B].launch(); const got = {};
	for (let r = 0; r < 5; r++) for (const gap of ['same task', 0, 50, 200]) { const c = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' }); const p = await c.newPage(); await p.goto('http://localhost:8801/studio/');
		for (let i = 0; i < 600; i++) { if (await p.evaluate(`(() => {${vis} const e = document.getElementById('studio-ssr-shell'); const live = document.readyState !== 'loading' && (!e || !!e.dataset.handoff); if (live && !doc()) [...document.querySelectorAll('[aria-label="Compose \\u2014 rich editor"]')].find(shown)?.click(); return live && !!doc() && doc().querySelectorAll('h1,h2').length > 3; })()`).catch(() => 0)) break; await nap(100); }
		if (r % 2) await nap(5000); // odd runs: the vault has been read; even runs: right after the start
		const type = `${vis} const pm = doc(); pm.focus(); const s = getSelection(); s.selectAllChildren(pm.querySelectorAll('h1,h2')[1]); s.collapseToEnd(); for (const c of ' LASTWORD') document.execCommand('insertText', false, c);`;
		const hide = `Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); return Object.values({ ...localStorage }).some((v) => v.includes('LASTWORD'));`;
		let ok; if (gap === 'same task') ok = await p.evaluate(`(() => {${type} ${hide}})()`); else { await p.evaluate(`(() => {${type}})()`); if (gap) await nap(gap); ok = await p.evaluate(`(() => {${hide}})()`); }
		const k = `${gap}`; got[k] = [(got[k]?.[0] ?? 0) + (ok ? 1 : 0), (got[k]?.[1] ?? 0) + 1]; await c.close(); }
	console.log(B, JSON.stringify(got)); await b.close(); }
