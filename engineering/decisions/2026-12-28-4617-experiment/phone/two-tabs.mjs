// #4618 on a phone: tabs on one deck, typing in one while another still opens. `d` is the driver: newTab() -> handle,
// front(handle), go(handle, url), reload(), turn(sideways), close(handle), run(source) -> value of a function body run in the tab in front.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WORDS = ['SEED', 'TABONE', 'TABTWO', 'TABTHREE'];
const PAGE = `
const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible' && !e.closest('[inert]');
const doc = () => [...document.querySelectorAll('.ProseMirror')].find(shown);
const count = (t) => ${JSON.stringify(WORDS)}.map((w) => t.split(w).length - 1).join(',') + (t.split('The room gets it').length === 2 ? '' : ',BODY');
`;
const LOOK = `${PAGE} const e = document.getElementById('studio-ssr-shell'); const live = document.readyState !== 'loading' && (!e || !!e.dataset.handoff);
	if (live && !doc()) [...document.querySelectorAll('[aria-label="Compose \\u2014 rich editor"]')].find(shown)?.click();
	return { ready: live && !!doc() && doc().querySelectorAll('h1,h2').length > 3, w: innerWidth, h: innerHeight, at: Math.round(performance.now()), ua: navigator.userAgent };`;
const CARET = (nth) => `${PAGE} const pm = doc(); pm.focus(); const s = getSelection(); s.selectAllChildren(pm.querySelectorAll('h1,h2')[${nth}]); s.collapseToEnd(); return pm.contains(s.anchorNode);`;
const LETTER = (c) => `document.execCommand('insertText', false, ${JSON.stringify(c)}); return 1;`;
const TEXT = `${PAGE} return [...doc().querySelectorAll('h1,h2,h3,h4,p,li,td,th,pre')].filter((e) => e.isContentEditable).map((e) => e.textContent).join('\\n');`;
const COUNT = `${PAGE} return doc() ? count(doc().textContent) : null;`;
// The deck is in the vault: its own key is gone and the start copy holds the word.
const SAVED = (w) => `const ls = Object.keys(localStorage); return !ls.some((k) => k.startsWith('feybon-studio-src-') && localStorage.getItem(k).includes(${JSON.stringify(w)})) && (localStorage.getItem('feybon-studio-boot-src') ?? '').includes(${JSON.stringify(w)});`;

// A phone held sideways shows the slide alone, with no editor (by design): ready means the deck's slide is drawn.
const SLIDE = `const f = document.querySelector('[aria-label="Live deck preview"] iframe.live'); return innerWidth > innerHeight && !!f?.contentDocument?.querySelector('section')?.textContent.includes('The room gets it');`;

// What the tab in front holds when it did not get where it should: names, counts and times only.
const STATE = `const res = performance.getEntriesByType('resource'), n = performance.getEntriesByType('navigation')[0] || {}, sw = navigator.serviceWorker?.controller; const names = new Set(res.map((r) => r.name));
	const refs = [...document.querySelectorAll('script[src], link[href][rel~="stylesheet"], link[href][rel~="modulepreload"]')].map((e) => e.src || e.href);
	return { path: location.pathname, at: Math.round(performance.now()), doc: document.readyState, seen: document.visibilityState, shell: document.getElementById('studio-ssr-shell') ? 'still there' : 'gone', islandsWaiting: document.querySelectorAll('astro-island[ssr]').length, worker: sw ? sw.state : 'none', answered: Math.round(n.responseEnd || 0), requests: res.length, lastDone: Math.round(Math.max(0, ...res.map((r) => r.responseEnd))), notDone: refs.filter((u) => !names.has(u)).map((u) => u.split('/').pop()).slice(0, 6), editor: document.querySelectorAll('.ProseMirror').length, says: (document.body?.innerText || '').replace(/\\s+/g, ' ').slice(0, 120) };`;

async function until(fn, ms, what) {
	const t0 = Date.now();
	let why = '';
	for (;;) {
		try { const v = await fn(); if (v) return v; } catch (e) { why = String(e.message || e).slice(0, 160); }
		if (Date.now() - t0 > ms) throw new Error(`${what}: not in ${Math.round(ms / 1000)} s ${why}`);
		await sleep(250);
	}
}

/** One case on an origin nothing was ever stored on. Returns what each step showed and the count after every tab closed. */
export async function twoTabsCase(d, { base, kind, startMs = 180000 }) {
	const out = { steps: [] };
	const open = [];
	const tab = async () => { const h = await d.newTab(); open.push(h); await d.go(h, `${base}/studio/`); return h; };
	const shut = async (h) => { await d.close(h); open.splice(open.indexOf(h), 1); };
	const editor = async (h, name) => {
		await d.front(h);
		const s = await until(async () => { const v = await d.run(LOOK); return v?.ready && v; }, startMs, `NOT STARTED: ${name}`);
		out.w = s.w; out.h = s.h; out.ua = s.ua;
		return s;
	};
	const type = async (nth, word) => {
		if (!(await d.run(CARET(nth)))) throw new Error('no caret in the deck');
		for (const c of ` ${word}`) await d.run(LETTER(c));
		out.steps.push(`${word} typed ${await d.run(COUNT)}`);
	};
	const want = (n) => WORDS.map((_, i) => (i < n ? 1 : 0)).join(',');
	// Each tab in turn comes to show every word; bounded, and only logged: the count after the last look is what judges.
	const settle = async (tabs, n) => {
		for (const [i, h] of tabs.entries()) {
			await d.front(h);
			const got = await until(async () => (await d.run(COUNT)) === want(n), 20000, 'x').then(() => want(n), () => d.run(COUNT));
			out.steps.push(`tab ${i + 1} shows ${got}`);
		}
		await sleep(3000);
	};
	try {
		const a = await tab();
		out.firstStart = (await editor(a, 'the first visit')).at;
		const original = await d.run(TEXT);
		await type(2, 'SEED');
		await until(() => d.run(SAVED('SEED')), 60000, 'the first line saved in the vault');
		await sleep(1500);
		await shut(a);
		const p = await tab();
		if (kind === 'turned') {
			// Type upright, turn the phone, open the second tab sideways, turn back.
			await editor(p, 'tab 1');
			await type(0, 'TABONE');
			await d.turn(true);
		}
		const q = await tab();
		if (kind === 'turned') {
			await until(() => d.run(SLIDE), startMs, 'NOT STARTED: tab 2 sideways');
			out.steps.push('tab 2 opened sideways and shows the slide');
			await d.shot('-sideways');
			await d.turn(false);
		}
		const r = kind === 'three' ? await tab() : null;
		if (kind !== 'turned') {
			await editor(p, 'tab 1');
			await type(0, 'TABONE');
		}
		out.secondStart = (await editor(q, 'tab 2')).at;
		await type(1, 'TABTWO');
		if (r) { await editor(r, 'tab 3'); await type(3, 'TABTHREE'); }
		await settle(r ? [p, q, r] : [p, q], r ? 4 : 3);
		if (!r) {
			// Reload the first tab once everything is saved, then type in it again.
			await d.front(p);
			await d.reload();
			await editor(p, 'tab 1 after its reload');
			out.steps.push(`after the reload ${await d.run(COUNT)}`);
			await type(3, 'TABTHREE');
			await settle([p, q], 4);
		}
		await d.shot();
		for (const h of [...open]) await shut(h);
		const z = await tab();
		await editor(z, 'the last look');
		await sleep(1500);
		out.final = await d.run(COUNT);
		// The whole deck, not only the words: without them it is, letter for letter, the deck of the first visit.
		const rest = WORDS.reduce((t, w) => t.replace(` ${w}`, ''), await d.run(TEXT));
		out.whole = rest === original;
		if (!out.whole) { let i = 0; while (rest[i] === original[i]) i++; out.steps.push(`first difference at ${i}: ${JSON.stringify(original.slice(Math.max(0, i - 30), i + 50))} became ${JSON.stringify(rest.slice(Math.max(0, i - 30), i + 50))}`); }
		await shut(z);
		out.ok = out.final === want(4) && out.whole;
	} catch (e) {
		out.ok = false;
		out.error = String(e.message || e).slice(0, 300);
		out.error += `; STATE ${JSON.stringify(await d.run(STATE).catch((x) => `no answer: ${String(x.message || x).slice(0, 160)}`))}`;
		await d.shot('-FAIL');
	}
	for (const h of [...open]) await d.close(h).catch(() => {});
	return out;
}
