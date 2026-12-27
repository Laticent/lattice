// How long the Studio takes to show the CORRECT slide, unobstructed, and to become usable, on the desktop and the throttled
// phone profile, cold and warm (#3644 E0). Also what it costs on the way: long-task time and bytes on the wire.
//
// The profiles are the ones in engineering/decisions/2026-10-22-studio-startup-regression.md § How it was measured. Desktop:
// 1440x900, no throttling. Phone: 390x844, touch, 4x CPU slowdown, 80 ms latency, 6 Mbit/s each way. Every iteration starts in
// a fresh browser context.
//
// WHAT IT TIMES. docs/scripts/startup-probe.mjs is injected before navigation and stamps each milestone in the page's own clock
// (ms since navigation start): host, iframe, dom (any slide), correct (the expected slide, from the newest render), gate (the
// font gate open), fonts (faces loaded), clear (visible and uncovered for two frames), seen (the right slide is visible, drawn by
// the app or as the copy the shell paints before it), workspace (editor and controls usable).
// Then one input: `Next slide`, timed from the pointer event to the NEXT slide being clear. Read the probe's header for the exact
// predicates. `dom` is the old "first slide"; compare builds on `seen`, `clear` and `workspace`.
//
// CASES (CACHE=):
//   cold        one load in a fresh context, service worker blocked
//   reload      cold, wait for the network to go quiet (and SETTLE ms more, if set), then reload in the same tab: the HTTP-cache
//               warm visit. Both loads are recorded, so one iteration yields a cold sample AND a reload sample
//   sw          the same pair with the service worker allowed: the reload is served by the worker when it has taken control
//               (each record says whether the worker controlled the document from its start: `swControlled`)
//   visits      VISITS (5) launches of one browser profile, the browser closed between them: what a returning user gets. The
//               worker is allowed (SW=block for the HTTP cache alone). The profile is on disk, so the HTTP cache, Cache Storage
//               and V8's compiled code all carry over; a Playwright context keeps them in memory and dies with the browser.
//               The phone's latency and bandwidth come from docs/scripts/link-shaper.mjs, a relay in front of the server:
//               DevTools' network throttling reaches the page only, so the worker's own requests would run at full speed.
//               The link also charges the TCP and TLS round trips, so compare visits with visits, not with `cold` or `reload`.
//               The 4x CPU slowdown still reaches the page's main thread only: the worker's thread runs at full speed.
//               Chromium and serve-h2.mjs only: the other engines run no worker on its self-signed certificate
// TIER=full|lite: the Studio's device tier, through its own setting. Not `?tier=`: an address with a query never shows the copy
// saved by the last visit, so `seen` would time another launch. Unset, the page decides, and saves that for the next visit: a
// headless browser without a GPU can come out as `lite`, which loads and prefetches less, so a "desktop" run may not be a normal
// desktop. Each record names the `tier` the page was on about 1 s after `workspace` (empty: not
// decided yet). The summary leaves out a case whose arms differ in it, and names it (exit code 1).
// DECKS (DECKS=): `welcome` (a first visit: no saved state, the newcomer bake may be adopted) and `saved40` (a returning
// author: a 40-slide Cuoio light deck saved at slide 10, seeded into localStorage before the first load). `saved300` and
// `saved1000` are the same deck at 300 and 1,000 slides, still saved at slide 10: how startup grows with deck size.
//
// TIMEOUTS ARE OUTCOMES. A load that does not reach `workspace` by GIVE_UP is kept, with the last thing the probe was waiting
// for, and counts as slower than every completed load in the percentiles. A percentile whose distribution-free 95% interval
// needs more runs than were made is printed as "n/s" (not supported): p95 needs at least 59 runs, p90 at least 29.
//
// Prefer HTTP/2 (`npm run preview:h2`, then URL=https://localhost:4430/studio/): `preview:e2e` is HTTP/1.1 and overstates
// request count.
// Usage (from docs/, against a built dist being served):
//   URL=https://localhost:4430/studio/ npm run perf:startup                         # 5 iterations, phone, welcome, cold
//   PROFILES=desktop,phone DECKS=welcome,saved40 CACHE=reload RUNS=30 OUT=base.jsonl npm run perf:startup
//   ARMS=base=https://localhost:4430/studio/,head=https://localhost:4431/studio/ CACHE=reload RUNS=15 npm run perf:startup
//                       # two builds served side by side (serve-h2.mjs on two ports), alternated in rotated order each round
//   SUMMARY=base.jsonl,head.jsonl npm run perf:startup                              # re-summarize saved records, no browser
//   JSON=1 ... prints the summary as one JSON line.
// Older form, for a route without the Studio's preview host: URL=.../playground/ FRAME='iframe' npm run perf:startup
// (first slide = the frame holds a `.feybon` document; visible = its inline opacity is 1).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';
import { shapeLink } from './link-shaper.mjs';
import { installStartupProbe } from './startup-probe.mjs';

const env = process.env;
const RUNS = Number(env.RUNS || 5);
const GIVE_UP = Number(env.GIVE_UP || 60_000);
// ENGINE=chromium|webkit|firefox. CPU and network throttling are Chromium DevTools features, so the other two run
// unthrottled: compare a build against another build on the same engine, never across engines.
const ENGINE = env.ENGINE || 'chromium';
const list = (v, d) => (v || d).split(',').map((s) => s.trim()).filter(Boolean);
const PROFILE_NAMES = list(env.PROFILES || env.PROFILE, 'phone');
const DECK_NAMES = list(env.DECKS, 'welcome');
const CACHE = env.CACHE || (env.WARM === '1' ? 'reload' : 'cold');
const VISITS = Number(env.VISITS || 5);
const WORKER = env.SW !== 'block';
const INPUT = env.INPUT !== '0';
// SETTLE (ms): with CACHE=reload or sw, wait this long after the cold load before reloading, so work the first visit starts
// in the background (a large saved deck's one-time move into the vault) finishes first and the reload times a later open.
const SETTLE = Math.max(0, Number(env.SETTLE) || 0); // a bad or negative value means no wait
const TIER = env.TIER || null;
if (TIER && !['full', 'lite'].includes(TIER)) throw new Error(`TIER=${TIER}: use full or lite, or leave it out`);
// The Studio's own Full / Lite setting, saved as a user who chose it has it (src/lib/device-tier-keys.ts).
const TIER_SCRIPT = `try { for (const k of ['feybon-device-tier', 'feybon-device-tier-override']) localStorage.setItem(k, '${TIER}'); } catch {}`;
const ARMS = env.ARMS
	? list(env.ARMS).map((a) => {
			const i = a.indexOf('=');
			return { label: a.slice(0, i), url: a.slice(i + 1) };
		})
	: [{ label: env.LABEL || 'build', url: env.URL || 'http://localhost:4321/studio/' }];

const PROFILES = {
	phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, cpu: 4, latency: 80, down: (6 * 1024 * 1024) / 8 },
	desktop: { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, cpu: 1, latency: 0, down: -1 },
};

// WHAT "USABLE" MEANS PER PROFILE. Desktop: the active editor (Compose's ProseMirror or the Source editor's CodeMirror, the
// shell's own focus selector) takes input, and Next slide, Present and Share are hit-testable. Phone: the editor mounts only
// once its pane is chosen, so the bottom bar's Preview and Compose buttons stand in for it.
const WORKSPACE = {
	desktop: { editor: '#studio-pane-editor .cs-host .ProseMirror[contenteditable="true"], #studio-pane-editor .cm-content', controls: ['Next slide', 'Present', 'Share'] },
	phone: { editor: null, controls: ['Preview', 'Compose — rich editor'] },
};

// THE SAVED DECK: 40 slides (or `count`) in five real layouts, every heading numbered so the probe can tell slide 10 from slide 1.
const SAVED_TEMPLATES = [
	(n) => `<!-- @meta{stats} -->\n\n\`Quarter ${n}\`\n\n## Section ${n}: Results at a glance\n\n1. 42%\n   - gross margin\n2. 3.1x\n   - pipeline cover\n3. 18\n   - new logos`,
	(n) => `<!-- @meta{cards-grid} -->\n\n## Section ${n}: Four priorities for the year\n\n- Retain\n  - Keep the top accounts renewing on time.\n- Expand\n  - Grow seats inside the installed base.\n- Enter\n  - Open two adjacent markets.\n- Simplify\n  - Cut the plan count in half.`,
	(n) => `<!-- @meta{split-compare} -->\n\n\`Decision\`\n\n## Section ${n}: Build the platform or buy it.\n\nBoth ship in a year. Only one keeps the roadmap ours.\n\n- Buy\n  - Live in one quarter\n  - Their roadmap, not ours\n- Build\n  - Live in three quarters\n  - We own every change\n\n> Build: the platform is the product.`,
	(n) => `<!-- @meta{list-steps} -->\n\n## Section ${n}: The rollout, in three steps.\n\n1. Pilot\n   - Two teams adopt the new flow for one month.\n2. Measure\n   - Compare cycle time and defects with the baseline.\n3. Scale\n   - Roll out to every team next quarter.`,
	(n) => `## Section ${n}: What we learned\n\n- Customers buy outcomes, not features.\n- A pricing change needs a full quarter to read.\n- Support load tracks onboarding quality.`,
];
export function savedDeck(count = 40) {
	const slides = Array.from({ length: count }, (_, i) => SAVED_TEMPLATES[i % SAVED_TEMPLATES.length](i + 1));
	return `---\npalette: cuoio\ncolor-mode: light\n---\n\n${slides.join('\n\n---\n\n')}\n`;
}
const savedHeading = (n) => /## (.+)/.exec(SAVED_TEMPLATES[(n - 1) % SAVED_TEMPLATES.length](n))[1];
const DECKS = {
	welcome: { seed: null, slideIndex: 0, title: 'You tell the story. The room gets it.', next: 'Spend the evening on the argument, not the slides.' },
	saved40: { seed: savedDeck(), slideIndex: 9, title: savedHeading(10), next: savedHeading(11) },
	saved300: { seed: savedDeck(300), slideIndex: 9, title: savedHeading(10), next: savedHeading(11) },
	saved1000: { seed: savedDeck(1000), slideIndex: 9, title: savedHeading(10), next: savedHeading(11) },
};

// Seeds a returning author's state, once per context: the guard keeps a reload from resetting the slide the Studio saved.
function seedScript(md) {
	return `(() => { try {
		if (window.top !== window || localStorage.getItem('bench-seeded')) return;
		localStorage.setItem('bench-seeded', '1');
		localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id: 'bench40', title: 'Section 1: Results at a glance', builtin: false }]));
		localStorage.setItem('feybon-studio-welcome-migrated', '1');
		localStorage.setItem('feybon-studio-src-bench40', JSON.stringify(${JSON.stringify(md)}));
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'bench40', slideIndex: 9 }));
	} catch {} })();`;
}

// serve-h2.mjs writes its certificate's SPKI hash beside the port. Trusting it (rather than ignoring the certificate error) keeps
// Chromium's HTTP cache on, as production has it: under a certificate error nothing is cached, and a prefetch is fetched again by
// the page that uses it (serve-h2.mjs, THE CERTIFICATE MUST BE TRUSTED).
const spkiFor = (url) => {
	const port = /^https:\/\/localhost:(\d+)\//.exec(url)?.[1];
	if (!port) return '';
	try {
		return fs.readFileSync(path.join(os.tmpdir(), `feybon-h2-spki-${port}`), 'utf8').trim();
	} catch {
		return '';
	}
};

// ── Statistics ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Timeouts are +Infinity, so they sort last and a percentile that lands on one reads "timeout".
const sorted = (xs) => [...xs].sort((a, b) => a - b);
const qIndex = (n, q) => Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1));
// Distribution-free 95% interval for the q-quantile from order statistics (normal approximation to the binomial). Null when
// the sample cannot bound it: the upper rank would fall past the last observation.
function quantileCI(xs, q) {
	const n = xs.length;
	const s = sorted(xs);
	const half = 1.96 * Math.sqrt(n * q * (1 - q));
	const lo = Math.floor(n * q - half);
	const hi = Math.ceil(n * q + half);
	if (lo < 1 || hi > n) return null;
	return [s[lo - 1], s[hi - 1]];
}
// The q-quantile is "supported" when a sample of n can bound it from above at 95%: 1 - q^n >= 0.95 (p95: n >= 59).
const supported = (n, q) => 1 - q ** n >= 0.95;
export function stat(xs, q) {
	const n = xs.length;
	if (!n) return { v: null, ci: null, ok: false };
	return { v: sorted(xs)[qIndex(n, q)], ci: quantileCI(xs, q), ok: supported(n, q) };
}

// ── One load ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function measureLoad(page, net, nav) {
	net.reset();
	await nav();
	await page.waitForFunction(() => window.__feybonStartup?.done, null, { polling: 250, timeout: GIVE_UP + 15_000 });
	const s = await page.evaluate(() => {
		const st = window.__feybonStartup;
		const bake = document.querySelector('[aria-label="Live deck preview"]')?.getAttribute('data-feybon-bake') ?? null;
		return { marks: st.marks, why: st.why, timedOut: st.timedOut, longTasks: st.longTasks, bake, swControlled: st.swAtStart, tier: document.documentElement.getAttribute('data-device-tier') };
	});
	if (TIER && s.tier && s.tier !== TIER) throw new Error(`TIER=${TIER} was asked for, but the page ran on ${s.tier}`);
	const end = s.marks.workspace ?? s.marks.clear ?? null;
	const before = end ?? GIVE_UP;
	return {
		outcome: s.timedOut ? 'timeout' : 'ok',
		waitingOn: s.timedOut ? s.why : null,
		marks: s.marks,
		longTaskMsBefore: s.longTasks.filter(([t]) => t < before).reduce((a, [t, d]) => a + Math.min(d, before - t), 0),
		longestTaskAfterMs: end == null ? null : Math.max(0, ...s.longTasks.filter(([t]) => t >= end && t < end + 1000).map(([, d]) => d)),
		wireKiB: Math.round(net.bytesBefore(before) / 1024),
		requests: net.requestsBefore(before),
		bake: s.bake,
		swControlled: s.swControlled,
		tier: s.tier,
	};
}

// Bytes on the wire per request, timed in CDP's monotonic clock and placed against the page's navigation start (the main
// document's requestWillBeSent), so "bytes before workspace" uses the same zero as the probe. A worker's own fetches (the
// service worker's precache) happen in another target and are not counted.
function netRecorder(cdp) {
	let navTs = null;
	let done = [];
	let started = [];
	let inflight = 0;
	let lastActivity = Date.now();
	cdp.on('Network.requestWillBeSent', (e) => {
		if (e.type === 'Document' && navTs == null) navTs = e.timestamp;
		started.push(e.timestamp);
		inflight++;
		lastActivity = Date.now();
	});
	const finish = (e, bytes) => {
		done.push([e.timestamp, bytes]);
		inflight = Math.max(0, inflight - 1);
		lastActivity = Date.now();
	};
	cdp.on('Network.loadingFinished', (e) => finish(e, e.encodedDataLength || 0));
	cdp.on('Network.loadingFailed', (e) => finish(e, 0));
	const rel = (ts) => (navTs == null ? Infinity : (ts - navTs) * 1000);
	return {
		reset() {
			navTs = null;
			done = [];
			started = [];
			inflight = 0;
		},
		bytesBefore: (ms) => done.filter(([t]) => rel(t) <= ms).reduce((a, [, b]) => a + b, 0),
		requestsBefore: (ms) => started.filter((t) => rel(t) <= ms).length,
		quietFor: () => (inflight > 0 ? 0 : Date.now() - lastActivity),
	};
}

// The network has been idle for `ms` (warm-ups and prefetches landed in the cache), or `max` passed.
async function waitQuiet(page, net, ms = 1500, max = 20_000) {
	const t0 = Date.now();
	while (Date.now() - t0 < max && net.quietFor() < ms) await page.waitForTimeout(100);
}

// The first input: press Next slide and time the pointer event to the next slide being clear (the probe's predicate, with the
// next slide's heading and index). The input's own delay comes from the Event Timing entry.
async function measureInput(page, deck) {
	const btn = page.locator('[aria-label="Next slide"]:visible').first();
	if (!(await btn.count())) return { outcome: 'no-control' };
	const cfg = { title: deck.next, slideIndex: deck.slideIndex + 1 };
	const watch = page.evaluate(
		(c) =>
			new Promise((resolve) => {
				let first = null;
				let downAt = null;
				addEventListener('pointerdown', (e) => (downAt ??= e.timeStamp), { capture: true, once: true });
				const t0 = performance.now();
				const tick = () => {
					const now = performance.now();
					const r = window.__feybonPreviewReady(c);
					if (r.clear) {
						if (first && first[1] === r.rect) return resolve({ downAt, clearAt: first[0] });
						first = [now, r.rect];
					} else first = null;
					if (now - t0 > 20_000) return resolve({ downAt, clearAt: null, why: r.why });
					requestAnimationFrame(tick);
				};
				requestAnimationFrame(tick);
			}),
		cfg,
	);
	await btn.click();
	const r = await watch;
	// The click is the page's first input, and `first-input` is buffered whatever its duration (plain `event` entries are
	// kept only past 104 ms).
	const ev = await page.evaluate(() => {
		const e = performance.getEntriesByType('first-input')[0] || null;
		return e && { delay: Math.round(e.processingStart - e.startTime), name: e.name };
	});
	if (r.clearAt == null || r.downAt == null) return { outcome: 'timeout', waitingOn: r.why ?? 'no pointerdown' };
	return { outcome: 'ok', inputToClearMs: Math.round(r.clearAt - r.downAt), inputDelayMs: ev?.delay ?? null };
}

// How the browser itself saw the navigation, and how long each file the worker answered took from the worker's start on it to
// its first byte, the worker's own network fetch included when its cache missed, as on the visit that fills it (Resource
// Timing: `workerStart` is 0 for a request no worker handled). `nav` is ms since navigation start.
const readTimings = (page) =>
	page.evaluate(() => {
		const n = performance.getEntriesByType('navigation')[0];
		const served = performance.getEntriesByType('resource').filter((r) => r.workerStart > 0 && r.responseStart > 0);
		const waits = served.map((r) => r.responseStart - r.workerStart).sort((a, b) => a - b);
		return {
			nav: { workerStart: Math.round(n.workerStart), responseStart: Math.round(n.responseStart), responseEnd: Math.round(n.responseEnd) },
			workerFiles: served.length,
			workerMsPerFile: waits.length ? Math.round(waits[waits.length >> 1] * 10) / 10 : null,
		};
	});

// One profile, VISITS launches. The browser is closed between them, so nothing in memory carries over. Everything goes through
// the shaped link, on the desktop too (no delay, no cap there), so the bytes counted are the page's and the worker's together.
async function visitSeries(_browser, arm, profileName, deckName) {
	const P = PROFILES[profileName];
	const deck = DECKS[deckName];
	const base = { arm: arm.label, profile: profileName, deck: deckName, engine: ENGINE };
	const link = await shapeLink({ to: Number(new URL(arm.url).port), rttMs: P.latency, bytesPerSec: P.down > 0 ? P.down : Infinity });
	const url = arm.url.replace(/:\d+\//, `:${link.port}/`);
	const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-visits-'));
	const out = [];
	const launch = async (rec, last) => {
		const ctx = await chromium.launchPersistentContext(profileDir, {
			executablePath: env.CHROME_PATH || undefined,
			args: [`--ignore-certificate-errors-spki-list=${spkiFor(arm.url)}`],
			viewport: P.viewport,
			hasTouch: P.hasTouch,
			isMobile: P.isMobile,
			serviceWorkers: WORKER ? 'allow' : 'block',
		});
		try {
			// The Studio asks for more files than the 250 Resource Timing keeps by default.
			await ctx.addInitScript('performance.setResourceTimingBufferSize(5000)');
			const { page, net } = await preparePage(ctx, profileName, deck, { shapeNetwork: false });
			const before = link.bytes();
			// `wireKiB` and `requests` watch the page alone; the link sees the worker too.
			Object.assign(rec, await measureLoad(page, net, () => page.goto(url, { waitUntil: 'commit' })), { wireKiB: null, requests: null });
			rec.linkKiB = Math.round((link.bytes() - before) / 1024);
			Object.assign(rec, await readTimings(page));
			// The input moves to the next slide, and the Studio reopens there: on the last visit only, or every later visit expects the wrong slide.
			if (INPUT && last && rec.outcome === 'ok') rec.input = await measureInput(page, deck);
			// The visit lasts until the link has gone quiet and the worker is installed: a user who opens the Studio stays a while.
			await waitQuiet(page, link);
			await page.waitForTimeout(SETTLE);
			if (WORKER) await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => {}), new Promise((_, no) => setTimeout(() => no(new Error('no active service worker after 15 s')), 15_000))]));
			rec.storageMiB = await page.evaluate(async () => Math.round(((await navigator.storage.estimate()).usage / 1048576) * 10) / 10);
		} finally {
			await ctx.close();
		}
	};
	try {
		let broken = null;
		for (let v = 1; v <= VISITS; v++) {
			const rec = { ...base, visit: `visit ${v}${WORKER ? '' : ' (worker blocked)'}` };
			out.push(rec);
			// A broken visit leaves the profile in an unknown state, so the visits after it are recorded as errors, not skipped.
			if (broken) {
				Object.assign(rec, { outcome: 'error', waitingOn: `visit ${broken} failed` });
				continue;
			}
			try {
				await launch(rec, v === VISITS);
				if (WORKER && v > 1 && !rec.swControlled) throw new Error('the worker did not control the page');
			} catch (e) {
				Object.assign(rec, { outcome: 'error', waitingOn: String(e.message || e).slice(0, 200) });
				broken = v;
			}
		}
	} finally {
		link.close();
		fs.rmSync(profileDir, { recursive: true, force: true });
	}
	return out;
}

// A page with the deck seeded, the probe installed and the profile's throttling on.
async function preparePage(ctx, profileName, deck, { shapeNetwork = true } = {}) {
	const P = PROFILES[profileName];
	if (TIER) await ctx.addInitScript({ content: TIER_SCRIPT });
	if (deck.seed) await ctx.addInitScript({ content: seedScript(deck.seed) });
	const cfg = { title: deck.title, slideIndex: deck.slideIndex, giveUpMs: GIVE_UP, afterMs: 1000, ...WORKSPACE[profileName] };
	await ctx.addInitScript({ content: `(${installStartupProbe.toString()})(${JSON.stringify(cfg)});` });
	const page = await ctx.newPage();
	const cdp = ENGINE === 'chromium' ? await ctx.newCDPSession(page) : null;
	const net = cdp ? netRecorder(cdp) : { reset() {}, bytesBefore: () => null, requestsBefore: () => null, quietFor: () => 1e9 };
	if (cdp) {
		await cdp.send('Network.enable');
		if (shapeNetwork) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: P.latency, downloadThroughput: P.down, uploadThroughput: P.down });
		if (P.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: P.cpu });
	}
	return { page, net };
}

async function iteration(browser, arm, profileName, deckName) {
	const P = PROFILES[profileName];
	const deck = DECKS[deckName];
	const sw = CACHE === 'sw';
	const spki = ENGINE === 'chromium' && spkiFor(arm.url);
	const ctx = await browser.newContext({
		viewport: P.viewport,
		hasTouch: P.hasTouch,
		isMobile: ENGINE === 'firefox' ? undefined : P.isMobile,
		serviceWorkers: sw ? 'allow' : 'block',
		ignoreHTTPSErrors: /^https:\/\/localhost/.test(arm.url) && !spki,
	});
	const { page, net } = await preparePage(ctx, profileName, deck);
	const base = { arm: arm.label, profile: profileName, deck: deckName, engine: ENGINE };
	const out = [];
	try {
		const first = await measureLoad(page, net, () => page.goto(arm.url, { waitUntil: 'commit' }));
		out.push({ ...base, visit: sw ? 'sw-cold' : 'cold', ...first });
		if (CACHE !== 'cold' && first.outcome === 'ok') {
			await waitQuiet(page, net);
			await page.waitForTimeout(SETTLE); // 0 by default: returns at once
			if (sw) await page.evaluate(() => Promise.race([navigator.serviceWorker?.ready, new Promise((r) => setTimeout(r, 15_000))])).catch(() => {});
			const again = await measureLoad(page, net, () => page.reload({ waitUntil: 'commit' }));
			out.push({ ...base, visit: sw ? 'sw-reload' : 'reload', ...again });
		}
		const last = out.at(-1);
		if (INPUT && last.outcome === 'ok') last.input = await measureInput(page, deck);
	} catch (e) {
		out.push({ ...base, visit: out.length ? 'reload' : 'cold', outcome: 'error', waitingOn: String(e.message || e).slice(0, 200) });
	}
	await ctx.close();
	return out;
}

// ── Summary ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const MILESTONES = ['seen', 'host', 'iframe', 'dom', 'correct', 'gate', 'fonts', 'clear', 'workspace'];
export function summarize(records) {
	const groups = new Map();
	for (const r of records) {
		const k = [r.arm, r.profile, r.deck, r.visit].join(' · ');
		if (!groups.has(k)) groups.set(k, []);
		groups.get(k).push(r);
	}
	const rows = [];
	for (const [key, rs] of groups) {
		const n = rs.length;
		const ok = rs.filter((r) => r.outcome === 'ok');
		// Every attempt counts; a timeout or an error is slower than any completed load.
		// A timed-out load still counts the milestones it reached; the ones it never reached are slower than any that did.
		// A completed load without a milestone was saved before the bench recorded it: no reading, not a slow one.
		const ms = (m) => rs.filter((r) => r.outcome !== 'ok' || r.marks?.[m] != null).map((r) => r.marks?.[m] ?? Infinity);
		const unrecorded = (m) => ok.length > 0 && ok.every((r) => r.marks?.[m] == null);
		const row = { key, n, completed: ok.length };
		for (const m of MILESTONES) row[m] = { p50: stat(unrecorded(m) ? [] : ms(m), 0.5), p90: stat(unrecorded(m) ? [] : ms(m), 0.9), p95: stat(unrecorded(m) ? [] : ms(m), 0.95) };
		const okVals = (f) => ok.map(f).filter((v) => v != null);
		const med = (xs) => (xs.length ? sorted(xs)[qIndex(xs.length, 0.5)] : null);
		row.longTaskMsBefore = med(okVals((r) => r.longTaskMsBefore));
		row.longestTaskAfterMs = med(okVals((r) => r.longestTaskAfterMs));
		row.wireKiB = med(okVals((r) => r.wireKiB));
		row.requests = med(okVals((r) => r.requests));
		row.linkKiB = med(okVals((r) => r.linkKiB));
		row.htmlMs = med(okVals((r) => r.nav?.responseStart));
		row.workerMsPerFile = med(okVals((r) => r.workerMsPerFile));
		row.storageMiB = med(okVals((r) => r.storageMiB));
		const inputs = rs.filter((r) => r.input).map((r) => r.input);
		row.input = inputs.length ? { n: inputs.length, completed: inputs.filter((i) => i.outcome === 'ok').length, p50: stat(inputs.map((i) => (i.outcome === 'ok' ? i.inputToClearMs : Infinity)), 0.5), delayP50: med(inputs.filter((i) => i.inputDelayMs != null).map((i) => i.inputDelayMs)) } : null;
		row.swControlled = rs.filter((r) => r.swControlled).length;
		row.tiers = [...new Set(rs.map((r) => r.tier).filter((t) => t !== undefined))];
		row.bakes = [...new Set(rs.map((r) => r.bake))];
		row.waitingOn = [...new Set(rs.filter((r) => r.outcome !== 'ok').map((r) => r.waitingOn))];
		rows.push(row);
	}
	return rows;
}

const cellOf = (r) => [r.profile, r.deck, r.visit].join(' · ');
/**
 * The cells (profile, deck, visit) where the arms ran on more than one device tier, each with who ran on what: comparing
 * them would measure the tier. A timed-out load counts, since the summary compares it too. A load whose tier is empty does
 * not: the Studio decides after the first slide, and that load was read before it had. One arm alone compares nothing. PURE.
 */
export function tierMismatches(records) {
	const cells = new Map();
	for (const r of records) {
		const cell = cellOf(r);
		if (!cells.has(cell)) cells.set(cell, new Map());
		const arms = cells.get(cell);
		if (!arms.has(r.arm)) arms.set(r.arm, new Set());
		if (r.tier) arms.get(r.arm).add(r.tier);
	}
	const mixed = [...cells].filter(([, arms]) => arms.size > 1 && new Set([...arms.values()].flatMap((t) => [...t])).size > 1);
	return new Map(mixed.map(([cell, arms]) => [cell, [...arms].map(([arm, t]) => `${arm} ${[...t].join('/') || 'undecided'}`).join(', ')]));
}
/** Print the summary, without the cells whose arms ran on different tiers: those are named, and the exit code is 1. */
function report(records) {
	const mixed = tierMismatches(records);
	const rows = summarize(records.filter((r) => !mixed.has(cellOf(r))));
	if (env.JSON) console.log(JSON.stringify(rows));
	else printRows(rows);
	if (!mixed.size) return;
	const said = `startup-bench: left out of the summary, because the arms ran on different device tiers. Pin one with TIER=full or TIER=lite.\n${[...mixed].map(([cell, who]) => `  ${cell}: ${who}`).join('\n')}`;
	console.error(said);
	if (!env.JSON) console.log(`\n${said}`); // the workflow's job page shows only stdout
	process.exitCode = 1;
}

// A value the sample cannot support (see quantileCI / supported) prints with a dagger; the header says so.
const fmt = (s) => (s.v == null ? '—' : !Number.isFinite(s.v) ? 'timeout' : `${(s.v / 1000).toFixed(2)}${s.ok ? '' : '†'}`);
const fmtCI = (s) => (s.ci && s.ok ? ` (${s.ci.map((v) => (Number.isFinite(v) ? (v / 1000).toFixed(2) : '∞')).join('–')})` : '');
function printRows(rows) {
	for (const r of rows) {
		console.log(`\n${r.key}   ${r.completed}/${r.n} completed${r.swControlled ? `, ${r.swControlled} served by the worker` : ''}`);
		console.log('  milestone      p50 s (95% CI)        p90     p95     († = too few runs to bound it)');
		for (const m of MILESTONES) console.log(`  ${m.padEnd(12)} ${(fmt(r[m].p50) + fmtCI(r[m].p50)).padEnd(22)} ${fmt(r[m].p90).padEnd(7)} ${fmt(r[m].p95)}`);
		console.log(`  long tasks before ready ${r.longTaskMsBefore} ms · longest in the 1 s after ${r.longestTaskAfterMs} ms${r.wireKiB == null ? '' : ` · wire ${r.wireKiB} KiB in ${r.requests} requests`} (medians)`);
		if (r.input) console.log(`  first input (Next slide → next slide clear) p50 ${fmt(r.input.p50)} s, input delay ${r.input.delayP50} ms (${r.input.completed}/${r.input.n})`);
		if (r.htmlMs != null) console.log(`  page's first byte ${r.htmlMs} ms · worker ${r.workerMsPerFile} ms per file · downloaded ${r.linkKiB} KiB by 1 s after ready, page and worker · storage after ${r.storageMiB} MiB (medians)`);
		if (r.tiers.length) console.log(`  device tier: ${r.tiers.map((t) => t ?? 'not decided yet').join(', ')}`);
		if (r.waitingOn.length) console.log(`  not done: ${r.waitingOn.join(' | ')}`);
		if (r.bakes.some((b) => b != null)) console.log(`  newcomer bake: ${r.bakes.join(', ')}`);
	}
}

// What a reader needs to reproduce the run: the build, the browser, the machine.
async function manifest(browser) {
	const git = (args) => {
		try {
			return execFileSync('git', args, { encoding: 'utf8' }).trim();
		} catch {
			return null;
		}
	};
	return { kind: 'manifest', at: new Date().toISOString(), sha: git(['rev-parse', 'HEAD']), dirty: !!git(['status', '--porcelain', '--untracked-files=no']), arms: ARMS, engine: ENGINE, browser: browser.version(), node: process.version, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, platform: `${os.platform()} ${os.release()}`, runs: RUNS, cache: CACHE, tier: TIER, profiles: PROFILE_NAMES, decks: DECK_NAMES, giveUpMs: GIVE_UP, settleMs: SETTLE, ...(CACHE === 'visits' ? { visits: VISITS, worker: WORKER } : {}) };
}

/** The loads saved by earlier runs, from the SUMMARY files. */
function savedRecords() {
	// SKIP_ROUNDS=0,1: leave out rounds a known disturbance overlapped (a build on the same machine), named in the write-up.
	const skip = new Set(list(env.SKIP_ROUNDS, '').map(Number));
	return list(env.SUMMARY).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind !== 'manifest' && !skip.has(r.round)));
}

/** Open the browser under test. Chromium trusts the certificates of the local servers behind these arms. */
function openBrowser(arms) {
	if (ENGINE !== 'chromium') return { firefox, webkit }[ENGINE].launch();
	const spki = [...new Set(arms.map((a) => spkiFor(a.url)).filter(Boolean))];
	return chromium.launch({ executablePath: env.CHROME_PATH || undefined, args: spki.length ? [`--ignore-certificate-errors-spki-list=${spki.join(',')}`] : [] });
}

async function main() {
	if (CACHE === 'visits' && !env.SUMMARY && (ENGINE !== 'chromium' || !ARMS.every((a) => spkiFor(a.url)))) throw new Error('CACHE=visits needs ENGINE=chromium and every URL served by scripts/serve-h2.mjs on https://localhost:<port>/');
	if (env.SUMMARY) return report(savedRecords());
	if (env.FRAME) return legacy();
	for (const a of ARMS) if (/^https:\/\/localhost/.test(a.url) && ENGINE === 'chromium' && !spkiFor(a.url)) console.warn(`startup-bench: no SPKI for ${a.url}; ignoring the certificate instead, which turns the HTTP cache off and overstates the load`);
	const browser = await openBrowser(ARMS);
	const out = env.OUT ? fs.createWriteStream(env.OUT, { flags: 'a' }) : null;
	out?.write(`${JSON.stringify(await manifest(browser))}\n`);
	const records = [];
	// Round-robin: each round runs every (profile, deck) cell once per arm, the arm order rotated each round, so machine drift
	// over the run lands on every cell and both arms alike.
	for (let round = 0; round < RUNS; round++) {
		for (const profile of PROFILE_NAMES)
			for (const deck of DECK_NAMES) {
				const arms = ARMS.map((_, i) => ARMS[(i + round) % ARMS.length]);
				for (const arm of arms) {
					const rs = await (CACHE === 'visits' ? visitSeries : iteration)(browser, arm, profile, deck);
					for (const r of rs) {
						r.round = round + Number(env.ROUND0 || 0); // ROUND0: number appended rounds after an earlier file's
						r.at = new Date().toISOString();
						records.push(r);
						out?.write(`${JSON.stringify(r)}\n`);
					}
					if (!env.JSON) process.stderr.write(`round ${round + 1}/${RUNS} ${arm.label} ${profile} ${deck}: ${rs.map((r) => `${r.visit} ${r.outcome === 'ok' ? r.marks.workspace : r.outcome}`).join(', ')}\n`);
				}
			}
	}
	await browser.close();
	out?.end();
	report(records);
}

// ── The older form: any route, a frame selector, first slide and inline-opacity visibility ────────────────────────────────
async function legacy() {
	const URL = ARMS[0].url;
	const FRAME = env.FRAME;
	const P = PROFILES[PROFILE_NAMES[0]];
	const WARM = CACHE !== 'cold';
	const SPKI = spkiFor(URL);
	const median = (xs) => {
		const s = sorted(xs);
		const m = s.length >> 1;
		return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
	};
	const browser = await openBrowser(ARMS.slice(0, 1));
	const poll = async (page, deadline, fn, arg) => {
		while (Date.now() < deadline) {
			if (await page.evaluate(fn, arg).catch(() => false)) return true;
			await new Promise((r) => setTimeout(r, 25));
		}
		return false;
	};
	const runs = [];
	for (let i = 0; i < RUNS; i++) {
		const ctx = await browser.newContext({ viewport: P.viewport, hasTouch: P.hasTouch, isMobile: ENGINE === 'firefox' ? undefined : P.isMobile, serviceWorkers: WARM ? 'allow' : 'block', ignoreHTTPSErrors: /^https:\/\/localhost/.test(URL) && !(ENGINE === 'chromium' && SPKI) });
		const page = await ctx.newPage();
		const cdp = ENGINE === 'chromium' ? await ctx.newCDPSession(page) : null;
		if (cdp) {
			await cdp.send('Network.enable');
			await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: P.latency, downloadThroughput: P.down, uploadThroughput: P.down });
			if (P.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: P.cpu });
		}
		if (WARM) {
			await page.goto(URL, { waitUntil: 'load' });
			await page.waitForTimeout(6000);
		}
		const t0 = Date.now();
		await page.goto(URL, { waitUntil: 'commit' });
		const deadline = t0 + GIVE_UP;
		const first = (await poll(page, deadline, (sel) => !!document.querySelector(sel)?.contentDocument?.querySelector('.feybon'), FRAME)) ? Date.now() - t0 : null;
		const visible = first != null && (await poll(page, deadline, (sel) => { const f = document.querySelector(sel); return !!f && (f.style.opacity === '' || f.style.opacity === '1'); }, FRAME)) ? Date.now() - t0 : null;
		runs.push({ firstSlide: first, visible });
		await ctx.close();
	}
	await browser.close();
	const ok = runs.filter((r) => r.firstSlide != null);
	const summary = { url: URL, profile: PROFILE_NAMES[0], engine: ENGINE, warm: WARM, runs: runs.length, gaveUp: runs.length - ok.length, firstSlideMedianMs: ok.length ? Math.round(median(ok.map((r) => r.firstSlide))) : null, visibleMedianMs: ok.some((r) => r.visible != null) ? Math.round(median(ok.filter((r) => r.visible != null).map((r) => r.visible))) : null, all: runs };
	if (env.JSON) console.log(JSON.stringify(summary));
	else {
		console.log(`${summary.profile} ${URL}`);
		console.log(`first slide  median ${summary.firstSlideMedianMs} ms  (${runs.map((r) => r.firstSlide).join(', ')})`);
		console.log(`visible      median ${summary.visibleMedianMs} ms  (${runs.map((r) => r.visible).join(', ')})`);
		if (summary.gaveUp) console.log(`gave up on ${summary.gaveUp} run(s)`);
	}
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
