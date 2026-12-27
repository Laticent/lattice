// How long each Studio surface FREEZES the page when a person opens it: Share, Present, the slide map, the docked and
// sheet panels, the command palette. `startup-bench.mjs` covers the first slide and `activity-bench.mjs` a session's
// totals; this one opens each surface twice (first open, then again) on a settled page and reports, per open:
//
//   input    the worst Event Timing duration of the opening click (input to next paint, as the browser measures it)
//   longest  the longest main-thread task from the click until the page has been quiet for QUIET ms
//   blocked  the sum of what every task ran past 50 ms in that window
//
// Input is never timed with a message or a timer posted after a frame: that clock reads late when the page is busy.
//
// Serve a production build over HTTP/2 first (`npm run preview:h2`). Usage (from docs/):
//   node scripts/open-bench.mjs                                       # desktop, 4x CPU, 40 list slides, 3 rounds
//   ARMS=base=https://localhost:4430/studio/,new=https://localhost:4431/studio/ ROUNDS=5 node scripts/open-bench.mjs
//   PROFILES=desktop,phone DECKS=list40,list120,mixed40 SURFACES=share,present OUT=open.jsonl node scripts/open-bench.mjs
//   TIER=lite EDITOR_MODE=compose node scripts/open-bench.mjs           # the other device tier, the other editor
//   TRACE=/tmp/share.json SURFACES=share ROUNDS=1 node scripts/open-bench.mjs     # a DevTools trace of the last open
// Arms alternate inside a round, so drift on the machine lands on both.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const list = (v, d) => (v || d).split(',').filter(Boolean);
const ARMS = list(env.ARMS, `here=${env.URL || 'https://localhost:4430/studio/'}`).map((a) => ({ name: a.slice(0, a.indexOf('=')), url: a.slice(a.indexOf('=') + 1) }));
const PROFILES = list(env.PROFILES, 'desktop');
const DECKS = list(env.DECKS, 'list40');
const ROUNDS = Number(env.ROUNDS || 3);
const CPU = Number(env.CPU || 4);
const QUIET = Number(env.QUIET || 1200);
// The Studio picks its device tier itself, and a browser without a GPU can get `lite`: ask for one, and print what ran.
const TIER = env.TIER || 'full';
// The editor mounted beside the preview while the surface opens: `source` (Markdown) or `compose`.
const EDITOR = env.EDITOR_MODE || 'source';
const OUT = env.OUT || '';
const TRACE = env.TRACE || '';

/** Fence-aware split of the gallery deck: charts, diagrams, code, math and photos. */
function mixedDeck(n) {
	const src = fs.readFileSync(path.join(HERE, '../../test/integration/baseline-decks/gallery.md'), 'utf8');
	const fm = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/.exec(src)?.[0] ?? '';
	const chunks = [[]];
	let fence = false;
	for (const line of src.slice(fm.length).split('\n')) {
		if (/^\s*(```|~~~)/.test(line)) fence = !fence;
		if (!fence && /^-{3,}\s*$/.test(line)) chunks.push([]);
		else chunks[chunks.length - 1].push(line);
	}
	return `${fm}${chunks.map((c) => c.join('\n').trim()).filter(Boolean).slice(0, n).join('\n\n---\n\n')}\n`;
}
const listDeck = (n) => `---\nmarp: true\ntheme: cuoio\n---\n\n${Array.from({ length: n }, (_, i) => `## Section ${i + 1}: results at a glance\n\n- Revenue rose ${i + 3}% on the quarter\n- Costs held flat for the third period\n- Two regions carried the growth`).join('\n\n---\n\n')}\n`;
function deckSource(name) {
	const m = /^(list|mixed)(\d+)$/.exec(name);
	if (!m) throw new Error(`open-bench: unknown deck ${name} (list<N> or mixed<N>)`);
	return m[1] === 'list' ? listDeck(Number(m[2])) : mixedDeck(Number(m[2]));
}

// Each surface: the control a person presses, and what is on screen once it is open.
const byName = (page, name, exact = true) => page.getByRole('button', { name, exact }).locator('visible=true').first();
const dialog = (page, name) => page.getByRole('dialog', name ? { name } : undefined).locator('visible=true').first();
const SURFACES = {
	share: { press: (p) => byName(p, 'Share'), open: (p) => dialog(p) },
	present: { press: (p) => byName(p, 'Present'), open: (p) => dialog(p, 'Present') },
	map: { press: (p) => byName(p, 'Slide map'), toggle: true },
	palette: { press: (p) => byName(p, /Search or run/, false), open: (p) => p.getByRole('listbox').locator('visible=true').first(), profiles: ['desktop'] },
	history: { press: (p) => byName(p, 'Version history'), open: (p) => dialog(p), profiles: ['desktop'] },
	settings: { press: (p) => byName(p, 'Settings'), open: (p) => dialog(p), profiles: ['desktop'] },
	scope: { press: (p) => byName(p, /^(Deck scope|Slide & deck)$/), toggle: true },
	chat: { press: (p) => byName(p, 'Toggle Chat'), toggle: true },
	library: { press: (p) => byName(p, 'Open Library'), toggle: true, profiles: ['desktop'] },
	menu: { press: (p) => byName(p, 'Menu'), open: (p) => dialog(p), profiles: ['phone'] },
};
const WANTED = list(env.SURFACES, Object.keys(SURFACES).join(','));

const spki = (url) => {
	try {
		return fs.readFileSync(path.join(os.tmpdir(), `feybon-h2-spki-${new URL(url).port}`), 'utf8').trim();
	} catch {
		return '';
	}
};
const spkis = ARMS.map((a) => spki(a.url)).filter(Boolean);
const browser = await chromium.launch({ executablePath: env.CHROME_PATH || undefined, args: spkis.length ? [`--ignore-certificate-errors-spki-list=${spkis.join(',')}`] : [] });

async function openPage(arm, profile, deck) {
	const { defaultBrowserType: _, ...phone } = devices['iPhone 13'];
	const ctx = await browser.newContext({ ...(profile === 'phone' ? phone : { viewport: { width: 1440, height: 900 } }), serviceWorkers: 'block' });
	await ctx.addInitScript(({ md, editMode }) => {
		if (window.top !== window) return;
		if (!localStorage.getItem('bench-seeded')) {
			localStorage.setItem('bench-seeded', '1');
			localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'bench', title: 'Bench', builtin: false }]));
			localStorage.setItem('feybon-studio-welcome-migrated', '1');
			localStorage.setItem('feybon-studio-src-bench', JSON.stringify(md));
			localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'bench', slideIndex: 2 }));
			localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode }));
			localStorage.setItem('feybon-studio-settings-tier', JSON.stringify('advanced'));
		}
		// Kept storage: a browser that refuses raises a one-time notice over the first seconds of the first visit.
		StorageManager.prototype.persisted = StorageManager.prototype.persist = async () => true;
		const NativeWorker = window.Worker;
		window.Worker = class extends NativeWorker {
			constructor(url, options) {
				if (/kokoro-worker/.test(String(url))) throw new Error('bench: the on-device voice is off');
				super(url, options);
			}
		};
		window.__tasks = [];
		window.__inputs = [];
		new PerformanceObserver((l) => {
			for (const e of l.getEntries()) window.__tasks.push({ start: e.startTime, dur: e.duration });
		}).observe({ type: 'longtask' });
		new PerformanceObserver((l) => {
			for (const e of l.getEntries()) if (e.interactionId) window.__inputs.push({ start: e.startTime, dur: e.duration, wait: e.processingStart - e.startTime, name: e.name });
		}).observe({ type: 'event', durationThreshold: 16 });
	}, { md: deckSource(deck), editMode: EDITOR });
	const page = await ctx.newPage();
	const cdp = await ctx.newCDPSession(page);
	const url = new URL(arm.url);
	url.searchParams.set('tier', TIER);
	await page.goto(url.href, { waitUntil: 'load' });
	await page.locator('[aria-label="Live deck preview"] iframe.live').first().waitFor({ state: 'attached', timeout: 120_000 });
	// Boot runs unthrottled and is given time for the idle warm-ups: this measures an open on a settled page.
	await page.waitForTimeout(Number(env.SETTLE || 5000));
	if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
	await page.waitForTimeout(500);
	const tier = await page.evaluate(() => document.documentElement.dataset.deviceTier || 'none');
	if (tier !== TIER) throw new Error(`asked for the ${TIER} tier, got ${tier}`);
	return { ctx, page };
}

/** Until no long task has ended for QUIET ms (and at least QUIET ms have passed since `t0`). */
const settle = (page, t0) => page.waitForFunction(({ t0, q }) => { const last = window.__tasks.reduce((m, t) => Math.max(m, t.start + t.dur), t0); return performance.now() - last > q; }, { t0, q: QUIET }, { polling: 200, timeout: 60_000 });

async function measureOpen(page, surface, profile, traceTo) {
	const s = SURFACES[surface];
	const target = s.press(page);
	await target.waitFor({ state: 'visible', timeout: 10_000 });
	const box = await target.boundingBox();
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	if (traceTo) await browser.startTracing(page, { path: traceTo, categories: ['-*', 'devtools.timeline', 'v8.execute', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.stack', 'disabled-by-default-v8.cpu_profiler', 'blink.user_timing', ...(env.TRACE_CATS ? env.TRACE_CATS.split(',') : [])] });
	if (profile !== 'phone') {
		// The pointer arrives before it presses, as a hand does: a hover warm-up is part of the product.
		await page.mouse.move(x - 40, y + 30);
		await page.mouse.move(x, y);
		await page.waitForTimeout(150);
	}
	const t0 = await page.evaluate(() => {
		window.__tasks.length = 0;
		window.__inputs.length = 0;
		return performance.now();
	});
	if (profile === 'phone') await page.touchscreen.tap(x, y);
	// A hand holds the button about 60 ms, so the press and the click are two tasks, as they are for a person.
	else await page.mouse.click(x, y, { delay: 60 });
	if (s.open) await s.open(page).waitFor({ state: 'visible', timeout: 30_000 });
	await settle(page, t0);
	if (traceTo) await browser.stopTracing();
	const r = await page.evaluate((t0) => ({ tasks: window.__tasks.filter((t) => t.start + t.dur >= t0), inputs: window.__inputs.filter((i) => i.start >= t0) }), t0);
	return {
		input: Math.round(Math.max(0, ...r.inputs.map((i) => i.dur))),
		wait: Math.round(Math.max(0, ...r.inputs.map((i) => i.wait))),
		longest: Math.round(Math.max(0, ...r.tasks.map((t) => t.dur))),
		blocked: Math.round(r.tasks.reduce((sum, t) => sum + Math.max(0, t.dur - 50), 0)),
		tasks: r.tasks.map((t) => Math.round(t.dur)),
	};
}
async function close(page, surface) {
	const s = SURFACES[surface];
	const overlay = s.open ? s.open(page) : dialog(page);
	if (await overlay.isVisible()) {
		await page.keyboard.press('Escape');
		await overlay.waitFor({ state: 'hidden', timeout: 15_000 });
	} else await s.press(page).click();
	await page.waitForTimeout(1500);
}
/** A strip or a column a saved layout already opened is closed first, so the press measured is an open. */
async function startClosed(page, surface) {
	if (!SURFACES[surface].toggle || (await SURFACES[surface].press(page).getAttribute('aria-pressed')) !== 'true') return;
	await SURFACES[surface].press(page).click();
	await page.waitForTimeout(1500);
}

const rows = [];
let failures = 0;
for (let round = 1; round <= ROUNDS; round++)
	for (const profile of PROFILES)
		for (const deck of DECKS)
			for (const surface of WANTED) {
				if (SURFACES[surface].profiles && !SURFACES[surface].profiles.includes(profile)) continue;
				// A fresh page per surface, so one surface's leftovers never land on the next.
				for (const arm of round % 2 ? ARMS : [...ARMS].reverse()) {
					let ctx = null;
					try {
						const opened = await openPage(arm, profile, deck);
						ctx = opened.ctx;
						await startClosed(opened.page, surface);
						for (const open of ['first', 'again']) {
							const m = await measureOpen(opened.page, surface, profile, TRACE && open === (env.TRACE_OPEN || 'first') ? TRACE : '');
							const row = { arm: arm.name, profile, deck, surface, open, round, ...m };
							rows.push(row);
							if (OUT) fs.appendFileSync(OUT, `${JSON.stringify(row)}\n`);
							if (open === 'first') await close(opened.page, surface);
						}
					} catch (e) {
						failures++;
						console.error(`open-bench: ${arm.name} ${profile} ${deck} ${surface} round ${round}: ${String(e?.message || e).split('\n')[0]}`);
						if (env.SHOTS && ctx) await ctx.pages()[0].screenshot({ path: path.join(env.SHOTS, `${arm.name}-${profile}-${surface}.png`) }).catch(() => {});
					} finally {
						await ctx?.close();
					}
				}
			}
await browser.close();

const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const cell = (v) => `${median(v)} (${Math.min(...v)}-${Math.max(...v)})`;
console.log(`\nmedian (min-max) ms, ${ROUNDS} round(s), ${CPU}x CPU, ${TIER} tier, ${EDITOR} editor\n\n| profile | deck | surface | open | arm | input | longest | blocked |\n|---|---|---|---|---|---|---|---|`);
const groups = Map.groupBy(rows, (r) => [r.profile, r.deck, r.surface, r.open, r.arm].join('|'));
for (const [k, g] of [...groups].sort(([a], [b]) => a.localeCompare(b))) console.log(`| ${k.split('|').join(' | ')} | ${cell(g.map((r) => r.input))} | ${cell(g.map((r) => r.longest))} | ${cell(g.map((r) => r.blocked))} |`);
if (failures) {
	console.error(`open-bench: ${failures} open(s) failed`);
	process.exit(1);
}
