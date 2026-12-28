// The phone half of #4612 in Safari on the iPhone Simulator: main's site beside the PR's, upright first, then sideways. The rule for "clean" is in RULE.md.
import { spawn } from 'node:child_process';import fs from 'node:fs';import path from 'node:path';import { createRequire } from 'node:module';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const PORT = { main: 4331, new: 4332 };
const PREVIEW = 'Live deck preview', PRESENTED = 'Presented slide';
const deck = (p, title, mode = 'light', body = '1. Scope the work\n   - Agree the outcome\n2. Build the core\n   - Ship the first slice\n', layout = '<!-- @meta{layout=list-steps} -->\n\n') => `---\n${p ? `palette: ${p}\n` : ''}color-mode: ${mode}\n---\n\n${layout}## ${title}\n\n${body}`;
const PANES = '### Left\n\nOne.\n\n<!-- @meta{pane=list} -->\n\n### Right\n\n- two\n';
// Panes the page cannot see coming: the word "pane" is written as an entity in the class comment, so only the drawn slide shows them.
const SLIDES = ['Two', 'Three', 'Four'].map((n) => `\n---\n\n## ${n} of the deck\n\n- one\n- two\n`).join('');
export async function runAll(o) {
	const { js, nav, tap, sideways, turnUp, shot, root, dist, out, footprints } = o;
	// A page that stops answering must fail its part by name, not hold the phone until the harness gives up.
	const call = (...a) => { let t; return Promise.race([o.call(...a), new Promise((_, no) => { t = setTimeout(() => no(new Error(`${a[0]}: no answer in 6 minutes`)), 360000); })]).finally(() => clearTimeout(t)); };
	const steps = [], notes = [], t0 = Date.now(); const only = process.env.PARTS ? process.env.PARTS.split(',') : null;
	const min = () => ((Date.now() - t0) / 60000).toFixed(1);
	const say = (s) => { console.log(`  [${min()} min] ${s}`); fs.appendFileSync(path.join(out, 'palettes.log'), `[${min()}] ${s}\n`); };
	const step = (name, pass, detail = '') => { steps.push({ name, pass: !!pass, detail: String(detail) }); say(`${pass ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`); };
	const part = async (id, name, fn) => { if (only && !only.includes(id)) return; say(`== ${id}. ${name}`); try { await fn(); if (process.env.V) say(`after ${id}: ${await call('fpCached')} files kept on ${await js('return location.origin')}`); } catch (e) { step(`${id}: ran to its end`, false, String(e?.message || e).slice(0, 500)); await shot(`fail-${id}`).catch(() => {}); } };
	const url = (arm, p) => `http://localhost:${PORT[arm]}${p}`; const servers = {};
	const ctl = (arm, q) => fetch(url(arm, `/__ctl?${q}`)).then((r) => r.json());
	const start = async (arm) => { if (servers[arm]) return; if (await ctl(arm, 'do=ping').catch(() => null)) throw new Error(`port ${PORT[arm]} is held by another server, which may serve another build`); servers[arm] = spawn(process.execPath, [path.join(path.dirname(new URL(import.meta.url).pathname), 'palettes-server.mjs'), dist[arm], String(PORT[arm])], { stdio: ['ignore', 'inherit', 'inherit'] }); for (let i = 0; i < 100; i++) { if (await ctl(arm, 'do=ping').catch(() => null)) return; await sleep(100); } throw new Error(`no server for ${arm}`); };
	const stop = async (arm) => { servers[arm].kill('SIGKILL'); servers[arm] = null; for (let i = 0; i < 100; i++) { if (!(await ctl(arm, 'do=ping').catch(() => null))) return; await sleep(100); } throw new Error(`the server for ${arm} did not stop`); };
	const settings = JSON.stringify({ posture: 'craft', editMode: 'source' });
	const seed = async (arm, source = null) => { await nav(url(arm, '/404.html')); await call('fpStored', 'feybon-studio-settings', settings); await call('fpStored', 'feybon-studio-phone-pane', null); if (source) await call('fpStored', 'feybon-studio-src-welcome', JSON.stringify(source)); };
	const open = async (arm, source = null) => { await seed(arm, source); await nav(url(arm, '/studio/')); await call('fpReady'); const m = `${arm} ${Date.now()}`; await call('fpMark', m); await call('fpErrors', true); return m; };
	const samePage = async (name, m) => { const p = await call('fpPage'); step(`${name}: the page never reloaded`, p.marker === m, `${p.w}x${p.h}`); };
	const put = async (text, title, where = PREVIEW) => { await call('fpPaste', text); return call('fpLook', where, title); };
	const press = async (re, ms) => { const at = await call('fpAt', re, ms); await tap(at.x, at.y); return at.name; };
	// Two looks at one slide, main's and the PR's. Empty slides and missing fonts are refused, or two blanks would match.
	const same = async (name, a, b, where, title) => {
		const full = a.els > 3 && a.els === b.els && a.fonts > 0 && a.fonts === b.fonts && !!a.accent; const bad = a.styles.map((x, i) => (x === b.styles[i] ? -1 : i)).filter((i) => i >= 0);
		step(`${name}: every style as on main`, full && !bad.length && a.tokens === b.tokens && a.scheme === b.scheme, `${b.els} elements, ${b.fonts} fonts, accent ${b.accent}, ${bad.length} differ${a.els !== b.els || a.fonts !== b.fonts || a.tokens !== b.tokens || a.scheme !== b.scheme ? `; main: ${a.els} elements, ${a.fonts} fonts, ${a.scheme}, ${a.tokens} / new: ${b.scheme}, ${b.tokens}` : ''}`);
		if (bad.length && where) notes.push(`${name}: element ${bad[0]} ${b.styles[bad[0]].split(' ')[0]} now: ${(await call('fpStyleOf', where, title, bad[0])).slice(0, 400)}`);
	};
	const written = (p) => { const m = /--accent:\s*([^;]+);/.exec(fs.readFileSync(path.join(root, 'palettes', p, `${p}.css`), 'utf8'))?.[1].trim(); return m && !/var\(/.test(m) ? m.replace(/\s+/g, '').toLowerCase() : null; };
	const PAL = fs.readdirSync(path.join(root, 'palettes'), { withFileTypes: true }).filter((d) => d.isDirectory() && !/-dark$|^a11y-base$/.test(d.name)).map((d) => d.name);
	const ARMS = ['main', 'new']; const req = createRequire(path.join(root, 'docs/package.json')); const JSZip = req('jszip'); const { PNG } = (() => { try { return req('pngjs'); } catch { return createRequire(path.join(root, 'package.json'))('pngjs'); } })();
	// Saved palettes, brought in through the Library: Brina with another accent, whole, and one whose last rule is never closed.
	const themeZip = async (name, label, broken) => { const css = fs.readFileSync(path.join(root, 'palettes/brina/brina.css'), 'utf8').replace(/@theme brina/, `@theme ${name}`) + `\n:root{--accent:#B0306A}\n${broken ? 'section h2{color:#B0306A' : ''}`; const z = new JSZip(); z.file(`${name}.css`, css); z.file('manifest.json', JSON.stringify({ format: 'feybon-asset/1', kind: 'theme', items: [{ kind: 'theme', name, label, essentials: { bg: '#ffffff', fg: '#101014', accent: '#B0306A' }, css: `${name}.css` }] })); return z.generateAsync({ type: 'base64' }); };
	const pickPalette = async (name) => { await press('^Slide & deck$'); await press('^Choose deck palette$'); await press(`^${name}`); await sleep(600); for (let i = 0; i < 4 && !(await call('fpHas', '^Slide & deck$', 1500) && !(await call('fpHas', '^Choose deck palette$', 300))); i++) await press('^(Close|Done|Close panel|Back to Deck)$', 5000).catch(() => js("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));document.activeElement?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));")); };
	const looks = { main: {}, new: {} };
	await start('main'); await start('new');
	try {
		await turnUp();
		await part('A', 'every palette, light and dark, and back (claims 2 and 5)', async () => {
			for (const arm of ARMS) {
				const m = await open(arm); await put(deck('cuoio', 'Warm up'), 'Warm up'); const sheets = {};
				for (const mode of ['light', 'dark']) for (const p of PAL) { const t = `Visit ${p} ${mode}`; looks[arm][t] = await put(deck(p, t, mode), t); if (p === PAL.at(-1)) say(`${arm}: ${PAL.length} palettes seen in ${mode}`); sheets[`${p} ${mode}`] = looks[arm][t].sheet; if (looks[arm][t].scheme !== mode) step(`${arm} ${t}: its color mode`, false, looks[arm][t].scheme); }
				for (const p of ['cuoio', PAL[0], 'indaco']) { const t = `Again ${p} light`; const l = await put(deck(p, t), t); looks[arm][t] = l; step(`${arm}: ${p} opened again has its own colors`, l.tokens === looks[arm][`Visit ${p} light`].tokens, l.accent); if (arm === 'new') step(`new: ${p} opened again keeps its stylesheet`, l.sheet === sheets[`${p} light`] && /^blob:/.test(l.sheet)); }
				if (arm === 'main') { const t = 'Again indaco light'; const s = await call('fpLook', PREVIEW, t, 10000, true); step('the comparison sees one deliberate difference', s.styles.some((x, i) => x !== looks.main[t].styles[i])); }
				await samePage(arm, m); const e = await call('fpErrors', false); step(`${arm}: no error on the page`, e?.length === 0, (e || []).join(' | ').slice(0, 300));
			}
			for (const t of Object.keys(looks.main)) { await same(t, looks.main[t], looks.new[t]); const p = t.split(' ')[1], w = written(p); if (w) { const got = looks.new[t].accent.replace(/\s+/g, '').toLowerCase(); if (got !== w) step(`${t}: the accent its file names`, false, `${got} for ${w}`); } }
			const kinds = new Set(PAL.map((p) => looks.new[`Visit ${p} light`]?.tokens)).size; step('the palettes differ from each other', kinds === PAL.length, `${kinds} of ${PAL.length}`);
		});
		await part('B', 'the smaller stylesheet, a tap in the picker, and a switch while a palette still loads (claim 5)', async () => {
			const SMALL = 'feybon:packed'; const fresh = async () => { await nav(url('new', '/404.html')); await call('fpForget'); return open('new'); }; let m = await fresh(); const count = async (f) => (await ctl('new', 'do=log')).log.filter((x) => x.endsWith(f)).length; const before = await count('/feybon.packed.css');
			await put(deck('cuoio', 'First'), 'First'); await sleep(3000); step('the first palette does not bring the smaller stylesheet', !(await call('fpHolds', SMALL)));
			await put(deck('onyx', 'Second'), 'Second'); for (let i = 0; i < 60 && !(await call('fpHolds', SMALL)); i++) await sleep(500); step('the second one does', await call('fpHolds', SMALL));
			const third = await put(deck('carta', 'Third'), 'Third'); await sleep(2500); { const n = (await count('/feybon.packed.css')) - before; step('it was asked for once', n === 1, `${n} times`); } await samePage('after the smaller stylesheet', m);
			await ctl('new', 'do=hold&match=/laguna.css'); await call('fpPaste', deck('laguna', 'Held back')); for (let i = 0; i < 60 && !(await ctl('new', 'do=ping')).waiting; i++) await sleep(250); step('Laguna is still loading when the next one is picked', (await ctl('new', 'do=ping')).waiting > 0 && (await call('fpGone', PREVIEW, 'Held back')));
			const later = await put(deck('magnolia', 'Picked later'), 'Picked later'); await ctl('new', 'do=clear'); await sleep(3000); const still = await call('fpLook', PREVIEW, 'Picked later'); step('the later pick wins', still.tokens === later.tokens && later.accent !== third.accent, still.accent);
			await put(deck('', 'Picked by touch'), 'Picked by touch'); await pickPalette('Laguna'); let l; for (let i = 0; i < 40; i++) { l = await call('fpLook', PREVIEW, 'Picked by touch'); if (l.accent === (looks.new['Visit laguna light']?.accent || 'light-dark(#006D77, #5BBDC4)')) break; await sleep(500); } step('Laguna picked by touch shows Laguna', /006D77/i.test(l.accent), l.accent); await samePage('picker', m);
			await ctl('new', 'do=fail&match=/feybon.packed.css'); m = await fresh(); for (const p of ['cuoio', 'indaco', 'onyx']) await put(deck(p, `Without ${p}`), `Without ${p}`); const l2 = await put(deck('indaco', 'Without the smaller one'), 'Without the smaller one'); await sleep(2500); const no = !(await call('fpHolds', SMALL)); step('palettes draw when the smaller stylesheet fails', no && /006FA8/i.test(l2.accent), `${l2.accent}, ${no ? 'it did not arrive' : 'IT ARRIVED'}`); await samePage('failed download', m); await ctl('new', 'do=clear');
		});
		await part('C', 'a saved palette, and panes (claim 4)', async () => {
			const seen = {};
			for (const arm of ARMS) {
				await open(arm); seen[arm] = {}; const s = seen[arm]; s.panes = await put(deck('indaco', 'With panes', 'light', PANES, ''), 'With panes');
				await put(deck('indaco', 'Before panes'), 'Before panes'); await put(deck('carta', 'Before panes 2'), 'Before panes 2'); await sleep(2000); s.panes2 = await put(deck('laguna', 'Panes later', 'light', PANES, ''), 'Panes later'); s.quiet = await put(deck('laguna', 'Not announced', 'light', PANES.replace('@meta{pane=list}', '@meta{ pane = list }'), ''), 'Not announced');
				for (const [n, label, broken] of [['simwhole', 'Simwhole', false], ['simbroken', 'Simbroken', true]]) {
					await press('^Menu$'); await press('^Library$'); await call('fpImport', `${n}.feybon-theme.zip`, await themeZip(n, label, broken)); await call('fpAt', `^Select ${label}$`, 60000); await js("document.activeElement?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))"); await sleep(500); await open(arm);
					await put(deck('', `Saved ${n}`), `Saved ${n}`); await pickPalette(label); for (let i = 0; i < 60; i++) { s[n] = await call('fpLook', PREVIEW, `Saved ${n}`); if (/B0306A/i.test(s[n].accent)) break; await sleep(500); } step(`${arm}: ${label} is on the slide`, /B0306A/i.test(s[n].accent), s[n].accent);
				}
			}
			for (const k of Object.keys(seen.main)) await same(`C ${k}`, seen.main[k], seen.new[k]);
		});
		await part('D', 'the first visit (claims 10 and 11)', async () => {
			for (const arm of ARMS) { await nav(url(arm, '/404.html')); await js('localStorage.clear()'); await nav(url(arm, '/studio/')); const r = await call('fpReady'); const n = await js("const m=window.__feybonRenderMetrics;return JSON.stringify({baked:document.documentElement.dataset.newcomerBake||null,latest:m?.latest?.()}).slice(0,400)"); looks[arm].first = await call('fpLook', PREVIEW, ''); say(`${arm} first visit at ${r.w}x${r.h}: ${n}`); }
			await same('the welcome slide of a first visit', looks.main.first, looks.new.first);
		});
		await part('E', 'Present, with a turn (claim 15)', async () => {
			for (const arm of ARMS) {
				const m = await open(arm, null); await put(deck('indaco', 'One of the deck') + SLIDES, 'Four of the deck'); await press('^Slide 1 '); await call('fpLook', PREVIEW, 'One of the deck');
				await press('^Present$'); const p = await call('fpPresent'); const L = (looks[arm].present = {}); L.one = await call('fpLook', PRESENTED, 'One of the deck'); step(`${arm}: Present opens in Indaco`, p.at === 1 && p.total === 4 && /006FA8/i.test(L.one.accent), `${p.at} of ${p.total}, ${L.one.accent}`);
				const t = await sideways(); step(`${arm}: the phone is turned sideways in Present`, !!t.by, [t.by, ...t.notes].join('; '));
				for (const [i, w] of [[2, 'Two'], [3, 'Three']]) { await press('^Next slide$|^Next$', 20000).catch(async () => { await tap(400, 200); await press('^Next slide$|^Next$'); }); await call('fpPresentAt', i); L[w] = await call('fpLook', PRESENTED, `${w} of the deck`); step(`${arm}: slide ${i}, sideways, in Indaco`, /006FA8/i.test(L[w].accent) && L[w].w > L[w].h, `${L[w].w}x${L[w].h}`); }
				await shot(`present-sideways-${arm}`); await turnUp(); const back = await call('fpLook', PRESENTED, 'Three of the deck'); step(`${arm}: upright again, still in Indaco`, /006FA8/i.test(back.accent) && back.h > back.w); await samePage(`${arm} Present`, m);
			}
			for (const k of ['one', 'Two', 'Three']) await same(`Present ${k}`, looks.main.present[k], looks.new.present[k]);
		});
		const homePlayground = async (way) => {
			const got = {}; for (const arm of ARMS) { await nav(url(arm, '/')); got[arm] = { home: await call('fpFrames', 6, true) }; await nav(url(arm, '/playground/')); got[arm].playground = await call('fpFrames', 1, false); }
			for (const k of ['home', 'playground']) step(`${way}: the ${k}'s previews as on main`, got.main[k].length > 0 && got.main[k].join('\n') === got.new[k].join('\n') && got.new[k].every((x) => / true$/.test(x) && !/: true$/.test(x)), `${got.new[k].length} previews`);
		};
		await part('F', 'the home page and the Playground (claim 12)', () => homePlayground('upright'));
		await part('G', 'the exported webpage (claim 7)', async () => {
			const files = {};
			for (const arm of ['main', 'main again', 'new']) { const a = arm.split(' ')[0]; const m = await open(a); await call('fpHoldFiles'); for (const p of ['cuoio', 'indaco', 'onyx']) await put(deck(p, `Before ${p}`), `Before ${p}`); await put(deck('indaco', 'To export') + SLIDES, 'Four of the deck'); await press('^Share$'); await press('^Webpage \\(\\.html\\)'); await press('^Download webpage', 180000); files[arm] = await call('fpFile', 0); say(`${arm}: ${JSON.stringify(files[arm])}`); await samePage(`${arm} export`, m); }
			step("main's webpage is the same file twice", files.main.hash === files['main again'].hash); step('the webpage is the same file as on main', files.new.hash === files.main.hash && files.new.bytes > 100000, `${files.new.bytes} bytes`);
		});
		await part('H', 'memory after 10 and 20 palettes, read after a low-memory warning (claim 14)', async () => {
			const TEN = ['indaco', 'carta', 'concrete', 'laguna', 'magnolia', 'burgundy', 'carbone', 'brina', 'ardesia', 'atelier']; const got = { main: [], new: [] };
			for (const arm of ['main', 'new', 'new', 'main', 'main', 'new']) {
				// Everything Safari holds for pages, over what it holds on a bare page just before: a process kept from an earlier round is then in both readings.
				const held = async () => { await o.warn(); return [...(await footprints()).values()].reduce((x, y) => x + y, 0); };
				await nav(`http://127.0.0.1:${PORT[arm]}/404.html`); await sleep(3000); const bare = await held(); const m = await open(arm); await put(deck('cuoio', 'Memory'), 'Memory'); const r = {};
				for (let i = 1; i <= 20; i++) { const p = TEN[(i - 1) % 10]; await put(deck(p, `Memory ${i} ${p}`), `Memory ${i} ${p}`); if (i % 10 === 0) r[i] = (await held()) - bare; }
				await samePage(`memory ${arm}`, m); step(`memory ${arm}: read twice`, bare > 0 && r[10] > 50 && r[20] > 50, `${Math.round(r[10])} MB, then ${Math.round(r[20])} MB, over ${Math.round(bare)} on a bare page`); got[arm].push(r);
			}
			for (const n of [10, 20]) { const mid = (a) => got[a].map((r) => r[n]).sort((x, y) => x - y)[1]; const allow = n === 10 ? 1.05 : 1; step(`after ${n} palettes no more memory than main${n === 10 ? ' (5% allowed)' : ''}`, mid('new') <= mid('main') * allow, `main ${Math.round(mid('main'))}, new ${Math.round(mid('new'))} MB, medians of 3`); }
		});
		const offline = async (way) => {
			await start('new'); const src = deck('indaco', 'Kept for offline'); await seed('new', src); await nav(url('new', '/studio/')); await call('fpReady'); await js('return navigator.serviceWorker.ready.then(()=>true)'); await nav(url('new', '/studio/')); await call('fpReady'); let last = -1; for (let i = 0; i < 40; i++) { const n = await call('fpCached'); if (i % 10 === 0) say(`${n} files kept`); if (n === last && n > 10 && i > 6) break; last = n; await sleep(1500); }
			step(`${way} offline: the worker has the page`, (await call('fpPage')).controlled, `${last} files kept`); await stop('new'); step(`${way} offline: the site is really gone`, (await call('fpFetch', '/never-fetched.json?x=1')) === 'failed' || (await call('fpFetch', '/never-fetched.json?x=1')) >= 500);
			await nav(url('new', '/studio/')); const l = await call('fpLook', PREVIEW, 'Kept for offline', 180000); step(`${way} offline: the deck opens in Indaco`, /006FA8/i.test(l.accent) && l.els > 3, `${l.accent}, ${l.w}x${l.h}`);
			if (way === 'upright') { await press('^Present$'); await call('fpPresent'); const q = await call('fpLook', PRESENTED, 'Kept for offline', 120000); step('upright offline: Present opens in Indaco', /006FA8/i.test(q.accent), q.accent); }
			await start('new'); 
			await call('fpStored', 'feybon-docs-palette', 'indaco'); await seed('new', deck('cuoio', 'Cuoio kept')); await nav(url('new', '/studio/')); await call('fpReady'); await sleep(8000); await stop('new'); await nav(url('new', '/studio/')); const c = await call('fpLook', PREVIEW, 'Cuoio kept', 180000); step(`${way} offline: a Cuoio deck on a site set to Indaco opens in Cuoio`, /7A5A10/i.test(c.accent), c.accent); await start('new');
		};
		await part('I', 'offline (claim 6; a phone has no reading view, so the preview and Present)', () => offline('upright'));
		await part('J', 'sideways: six palettes in both modes, panes, a turn after switching, home, Playground, offline', async () => {
			const m = await open('new'); for (const p of ['indaco', 'onyx', 'cuoio', 'laguna']) await put(deck(p, `Turned ${p}`), `Turned ${p}`); const t = await sideways(); step('the phone is turned sideways', !!t.by, [t.by, ...t.notes].join('; ')); const l = await call('fpLook', PREVIEW, 'Turned laguna'); step('the palette picked last is on the sideways slide', /006D77/i.test(l.accent) && l.w > l.h, `${l.accent}, ${l.w}x${l.h}`); await samePage('turned after switching', m);
			const list = ['indaco', 'cuoio', 'onyx', 'laguna', 'burgundy', 'a11y-deuteranopia'].flatMap((p) => ['light', 'dark'].map((x) => [p, x])); const S = { main: {}, new: {} }, pics = { main: {}, new: {} };
			for (const arm of ARMS) for (const [p, x] of [...list, ['indaco', 'panes']]) { const ti = `Sideways ${p} ${x}`; await seed(arm, x === 'panes' ? deck(p, ti, 'light', PANES, '') : deck(p, ti, x)); await nav(url(arm, '/studio/')); S[arm][ti] = await call('fpLook', PREVIEW, ti, 180000); await sleep(3500); pics[arm][ti] = await o.page(`${arm}-${ti.replace(/ /g, '-')}`); say(`${arm}: ${ti}`); }
			for (const ti of Object.keys(S.main)) { await same(ti, S.main[ti], S.new[ti]); const a = PNG.sync.read(pics.main[ti]), b = PNG.sync.read(pics.new[ti]); let n = 0, most = 0; if (a.data.length === b.data.length) for (let i = 0; i < a.data.length; i += 4) { const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])); if (d) n++; most = Math.max(most, d); } step(`${ti}: the picture as on main`, a.data.length === b.data.length && S.new[ti].w > S.new[ti].h && most <= 4 && n <= (a.width * a.height) / 1000, `${n} of ${a.width * a.height} pixels differ, by at most ${most} of 255`); }
			await homePlayground('sideways'); await offline('sideways');
		});
	} catch (e) { step('the run reached its end', false, String(e?.message || e)); } finally { for (const s of Object.values(servers)) s?.kill('SIGKILL'); }
	for (const n of notes) say(`note: ${n}`); const failed = steps.filter((s) => !s.pass); say(`${steps.length - failed.length} of ${steps.length} checks passed${failed.length ? `; FAILED: ${failed.map((s) => s.name).join('; ')}` : ''}`);
	fs.writeFileSync(path.join(out, 'palettes.json'), JSON.stringify({ steps, notes }, null, 1)); return { ok: !failed.length && !only, error: failed.map((s) => s.name).join('; ') || (only ? 'only some parts were asked for' : undefined), steps };
}
