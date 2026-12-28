// Type in one tab, switch away after WAIT ms, and see whether the word survives. END:
//   killed  the other tab is typed in; the first never runs again (iOS drops a stopped tab); the deck is opened afresh
//   look    the same, but nobody types in the other tab
//   back    the person comes back to the first tab after AWAY ms, stays 10 s, then both close
//   reload  the first tab is dropped, and coming back to it loads it again
//   same    both tabs are in view and type a word into the same heading at the same moment
//   close   the person closes the first tab WAIT ms after the last letter; the other tab is typed in
//   order   no second tab yet: a NEW tab starts and is typed in while the first is stopped, then the first wakes
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WORDS = ['SEED', 'TABONE', 'TABTWO'];
const PAGE = `const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible' && !e.closest('[inert]'); const doc = () => [...document.querySelectorAll('.ProseMirror')].find(shown);`;
const LOOK = `${PAGE} const e = document.getElementById('studio-ssr-shell'); const live = document.readyState !== 'loading' && (!e || !!e.dataset.handoff); if (live && !doc()) [...document.querySelectorAll('[aria-label="Compose \\u2014 rich editor"]')].find(shown)?.click(); return live && !!doc() && doc().querySelectorAll('h1,h2').length > 3 ? Math.round(performance.now()) : 0;`;
const COUNT = `${PAGE} const t = doc()?.textContent ?? ''; return ${JSON.stringify([...WORDS, 'The room gets it'])}.map((w) => t.split(w).length - 1).join(',');`;
const SAVED = `return !Object.keys(localStorage).some((k) => k.startsWith('feybon-studio-src-')) && (localStorage.getItem('feybon-studio-boot-src') ?? '').includes('SEED');`;
const until = async (f, ms, what) => { const end = Date.now() + ms; for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`${what}: not in ${ms / 1000} s`); await sleep(100); } };
export async function switchCase(d, { base, wait, end, away }) {
	const out = { steps: [], wait, end };
	const tab = async () => { const h = await d.newTab(); await d.go(h, `${base}/studio/`); return h; };
	const ready = async (h) => { await d.front(h); return until(() => d.run(LOOK), 120000, 'NOT STARTED'); };
	const type = async (n, w) => { await d.run(`${PAGE} const pm = doc(); pm.focus(); const s = getSelection(); s.selectAllChildren(pm.querySelectorAll('h1,h2')[${n}]); s.collapseToEnd(); for (const c of ' ${w}') document.execCommand('insertText', false, c); return 1;`); d.note(`typed ${w}`); };
	const see = async (what) => out.steps.push(`${what} ${await d.run(COUNT).catch(() => 'none')}`);
	try {
		const a = await tab(); out.firstStart = await ready(a); out.dev = await d.sure?.(); await type(2, 'SEED'); await until(() => d.run(SAVED), 60000, 'the first word saved'); await sleep(3000); await d.close(a);
		const p = await tab(); await ready(p); let q = null;
		if (end === 'order') await sleep(+(process.env.SETTLE || 0)); else { await sleep(3000); q = await tab(); await ready(q); await sleep(8000); await d.front(p); await sleep(3000); }
		if (process.env.WARM) { await type(3, 'EARLIER'); await sleep(8000); } // the tab has saved once before the word that matters
		if (end === 'same') { const body = (w) => `${PAGE} const pm = doc(); for (const c of ' ${w}') { pm.focus(); const s = getSelection(); const h = pm.querySelectorAll('h1,h2')[0]; if (c === ' ') { s.selectAllChildren(h); s.collapseToEnd(); } document.execCommand('insertText', false, c); await new Promise((f) => setTimeout(f, 60)); } return 1;`; await d.both([p, q], [body('TABONE'), body('TABTWO')]); d.note('both typed'); await sleep(10000); await see('the first tab shows'); await d.front(q); await see('the other tab shows'); await d.close(p); await d.front(q); await sleep(4000); await d.close(q); const z = await tab(); await ready(z); await sleep(2500); out.final = await d.run(COUNT); await d.close(z); out.ok = out.final === '1,1,1,1'; out.whole = out.final.endsWith(',1'); return out; }
		await type(0, 'TABONE'); await sleep(wait);
		if (end === 'close') await d.leave(p);
		if (end === 'order') { q = await tab(); await ready(q); await see('the new tab starts with'); } else { await d.front(q); await sleep(2500); await see('the other tab shows'); }
		if (end !== 'look') await type(1, 'TABTWO');
		await sleep(8000); await see('later it shows');
		if (end === 'killed' || end === 'look') await d.kill(p);
		else if (end === 'close') { /* gone already */ } else if (end === 'reload') { await sleep(away); await d.drop(p, `${base}/studio/`); await ready(p); await sleep(8000); await see('the first tab, loaded again, shows'); await d.close(p); }
		else { await sleep(end === 'order' ? 0 : away); await d.front(p); await sleep(10000); await see('the first tab, back in front, shows'); await d.close(p); }
		await d.front(q); if (!['killed', 'look', 'close'].includes(end)) { await sleep(4000); await see('the other tab at the end'); } await d.close(q);
		const z = await tab(); await ready(z); await sleep(2500); out.final = await d.run(COUNT); await d.close(z);
		out.ok = out.final === (end === 'look' ? '1,1,0,1' : '1,1,1,1'); out.whole = out.final.endsWith(',1');
	} catch (e) { out.ok = false; out.error = String(e.message || e).slice(0, 200); }
	return out;
}
