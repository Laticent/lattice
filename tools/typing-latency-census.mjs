#!/usr/bin/env node
/**
 * typing-latency-census — where a keystroke's time goes in the real Studio, from the key to the preview changing.
 *
 * WHY: the Studio's edit path was measured once end to end (24 ms from a key to the preview frame's first change,
 * engineering/decisions/2026-10-23-fuoco-owns-preview-state.md), on an 8-slide deck, with no split by stage. Lente's
 * budget (engineering/decisions/2026-12-11-lente-deck-state-machine.md §7) says it may not add to that number, so we
 * need to know what the number is made of, and how it grows with the deck. This drives the production-built Studio,
 * types one character at a time inside a slide in the middle of a deck of N slides, and reports, per key:
 *
 *   key → editor       keydown (the event's own timestamp, so input queueing counts) to CodeMirror's DOM write;
 *   key → patch        keydown to the preview frame's first DOM change for that key (the 24 ms point);
 *   key → runtime pass keydown to the frame's last DOM change within 250 ms of the patch (the runtime's 150 ms debounce, then its pass);
 *   key → settled      keydown to the frame's last DOM change before the next key (later runtime waves included);
 *   key → next frame   keydown to the first animation frame after the patch (about when it is painted);
 *   key → painted      keydown to the first task after the next frame: the wait the author feels for the letter itself;
 *   event timing       the browser's own Event Timing duration for the key (Chromium and Firefox only).
 *
 * In Chromium it also records a CPU profile (CDP Profiler, 100 µs sampling) and splits each key's [key, patch] and
 * [patch, settled] windows into stages by the source file and function each sample's stack ran in, resolved through
 * the build's source maps when present (build with FEYBON_SOURCEMAP=1 in the env of `astro build` if the config
 * honours it; otherwise the minified chunk names are reported). The stage rules are STAGES below.
 *
 * Usage (needs `cd docs && npm run build:e2e && npx astro preview --port 4321` running):
 *   node tools/typing-latency-census.mjs [slides=300] [chromium|firefox|webkit] [label]
 *   env: KEYS=60 (keys per scenario) · GAP=400 (ms between keys, isolated; must exceed the runtime's 150 ms
 *        debounce) · LOAD=0|N (N busy-looping child processes beside the browser) · BASE=http://localhost:4321
 *        EDITOR=source|compose (which editor is typed in, default source) · CPU=1|4 (Chromium's CPU throttle)
 *        PROFILE=1|0 (Chromium only, default 1) · CHROME_PATH (default /opt/pw-browsers/chromium)
 *        SELFTEST=slow100|frozen|busy (the failing arms: 100 ms added to every key; a frame that never reports; a
 *        frame that keeps changing every 50 ms but never shows the typed letter)
 * Writes .scratch/typing-census/<label>.json. On-demand; not a gate.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { galleryDeck, loadDeck, playwright as pw, ROOT, studioPage } from './lib/studio-bench.mjs';


const BASE = process.env.BASE || 'http://localhost:4321';
const N = Number(process.argv[2] || 300);
const ENGINE = process.argv[3] || 'chromium';
const LOAD = Number(process.env.LOAD || 0);
const EDITOR = process.env.EDITOR || 'source';
if (EDITOR !== 'source' && EDITOR !== 'compose') { console.error('EDITOR is source or compose'); process.exit(2); }
const CPU = Number(process.env.CPU || 1);
if (CPU > 1 && ENGINE !== 'chromium') { console.error('CPU throttling is Chromium only'); process.exit(2); }
const SURFACE = EDITOR === 'compose' ? '.ProseMirror' : '.cm-content';
const LABEL = process.argv[4] || `${N}-${ENGINE}${EDITOR === 'compose' ? '-compose' : ''}${CPU > 1 ? `-${CPU}x` : ''}${LOAD ? `-load${LOAD}` : ''}`;
const KEYS = Number(process.env.KEYS || 60);
const GAP = Number(process.env.GAP || 400);
const PROFILE = ENGINE === 'chromium' && process.env.PROFILE !== '0';

// The slide typed in: a plain prose slide in the middle, marked so the harness can find it. The blank line at its end
// matters: a paragraph directly above the `---` break is a heading in Markdown, not a paragraph.
const MARK = 'Census target paragraph';
const DECK = galleryDeck(N, (parts) => { parts[Math.floor(N / 2)] = `\n## The census slide\n\n${MARK} lives here\n`; });

const q = (a, p) => {
  const v = a.filter(Number.isFinite).sort((x, y) => x - y);
  return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * p))] : NaN;
};
const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : null);
const stat = (a) => ({ p50: r1(q(a, 0.5)), p90: r1(q(a, 0.9)), p95: r1(q(a, 0.95)), n: a.filter(Number.isFinite).length });

// ---------------------------------------------------------------------------------------------------------------
// Stage rules: the first rule whose test matches a frame of the sample's stack (leaf first) names the stage. Each
// test sees `src` (the original source path from the source map, or the script URL) and `fn` (the original name).
// ---------------------------------------------------------------------------------------------------------------
export const STAGES = [
  // Pass-through: glue that belongs to whoever called it; the frame above decides.
  ['', (s, f) => /rolldown-runtime|vite\/preload|\(anonymous\)$/.test(s) || /^(Array|Object|String|JSON)\./.test(f || '')],
  ['gc', (_s, f) => f === '(garbage collector)'],
  ['browser (style, layout, paint, parse)', (_s, f) => f === '(program)'],
  ['lente re-index (type, outline)', (s) => /lib\/lente\/|lente-host|deck-outline|@laticent\/lente/.test(s)],
  ['fuoco hub', (s) => /lib\/fuoco\//.test(s)],
  ['filo undo commit', (s) => /studio-filo|lib\/filo|\/filo\//.test(s)],
  // Segno's deck model is re-derived by many readers (the boundary memo), not only the editor.
  ['deck model re-derive (Segno, shared)', (s) => /segno/.test(s)],
  ['editor (Compose: ProseMirror, emit)', (s) => /prosemirror|ComposeView|lib\/compose\/|compose-/.test(s)],
  ['editor (CodeMirror)', (s) => /@codemirror|@lezer|codemirror|components\/studio\/Editor\.tsx/.test(s)],
  ['slide rail', (s) => /SlideRail|deck-lint\.ts|StudioMap/.test(s)],
  ['sanitize', (s) => /purify|sanitiz/i.test(s)],
  ['engine render', (s) => /feybon-playground|playground-engine|lib\/engine\/|markdown-it|katex/.test(s)],
  ['preview render bridge', (s) => /single-slide-render|DeckPreview|frame-scheduler|render-metrics|playground\//.test(s)],
  ['frame runtime', (s) => /lib\/runtime\/|feybon-runtime/.test(s)],
  ['autosave', (s) => /studio-store|use-local-save|deck-vault|vault|yjs|idb/i.test(s)],
  ['lint / coach (main thread)', (s) => /lint-client|lint-worker|\/lint\/|coach/i.test(s)],
  ['react', (s) => /react-dom|node_modules\/scheduler|node_modules\/react\//.test(s)],
  ['studio shell (memos, rail, panes)', (s) => /components\/studio|StudioShell|SlideRail|StudioIsland|deck-lint|components\//.test(s)],
  // Shared helpers (lib/core, docs/src/lib) belong to the stage that called them: pass through to the caller.
  ['', (s) => /lib\/core\/|docs\/src\/lib\/|\/src\/lib\/|^lib\//.test(s)],
];
/** Leaf first: the first frame that a rule claims names the stage (pass-through frames defer to their caller). */
const stageOf = (stack) => {
  const leaf = stack[0];
  if (!leaf) return 'other';
  if (leaf.fn === '(idle)') return 'idle';
  for (const fr of stack) {
    for (const [name, test] of STAGES) {
      if (!test(fr.src || '', fr.fn || '')) continue;
      if (name) return name;
      break;
    }
  }
  return `other: ${path.basename(leaf.src || leaf.fn || '?')}`;
};

// ---------------------------------------------------------------------------------------------------------------
const burners = [];
// A load generator holds one core busy. It is its own tiny program (never this file), and it exits by itself when its
// parent goes away, however the parent ended, so no loop outlives a run.
const BURN = 'const p = process.ppid; for (;;) { for (let i = 0; i < 1e7; i++) Math.sqrt(i); if (process.ppid !== p) process.exit(0); }';
for (let i = 0; i < LOAD; i++) burners.push(spawn(process.execPath, ['-e', BURN], { stdio: 'ignore' }));
const stopBurners = () => { for (const b of burners) b.kill(); };
process.on('exit', stopBurners);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopBurners(); process.exit(130); });

const launchOpts = ENGINE === 'chromium' ? { executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' } : {};
const browser = await pw[ENGINE].launch(launchOpts);
const page = await studioPage(browser);
await page.addInitScript((surface) => {
  const now = () => performance.now();
  const R = (window.__census = { rec: false, keys: [], paint: [], cm: [], fr: [], raf: [], ev: [], lt: [], rs: [] });
  let lastSample = null;
  // The frame's visible letters. Text inside <style> is left out: the runtime adds and removes <style> elements in the
  // body, and their CSS text is not the slide's.
  R.letters = () => {
    let n = 0;
    if (!frDoc) return n;
    const walk = frDoc.createTreeWalker(frDoc.body || frDoc, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const tag = node.parentNode?.nodeName;
      if (tag !== 'STYLE' && tag !== 'style' && tag !== 'SCRIPT') n += node.data.replace(/\s/g, '').length;
    }
    return n;
  };
  window.addEventListener('keydown', (e) => { 
    if (!R.rec) return;
    const i = R.keys.push({ t: e.timeStamp, seen: now(), key: e.key }) - 1;
    // The first task after the next frame's callbacks: that frame's style, layout and paint are done by then.
    requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => { R.paint[i] = now(); }; c.port2.postMessage(0); });
  }, true);
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (R.rec && /^key|^input|^beforeinput/.test(e.name)) R.ev.push({ t: e.startTime, d: e.duration, name: e.name }); })
      .observe({ type: 'event', buffered: true, durationThreshold: 16 });
  } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (R.rec) R.lt.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask' }); } catch {}
  let cmObs = null, frObs = null, frDoc = null;
  const watch = () => {
    const cm = document.querySelector(surface);
    if (cm && !cmObs) { cmObs = new MutationObserver(() => { if (R.rec) R.cm.push(now()); }); cmObs.observe(cm, { subtree: true, childList: true, characterData: true }); }
    const fr = document.querySelector('[aria-label="Live deck preview"] iframe.live');
    let d = null; try { d = fr?.contentDocument; } catch {}
    if (d && d !== frDoc) {
      frObs?.disconnect(); frDoc = d;
      // Each change records how many letters the shown slide holds, so a key's patch is the first change that shows
      // that key's letter, even when it lands after the next key (typing pace at 1,000 slides).
      frObs = new MutationObserver(() => {
        if (R.rec && !R.busyArm) R.fr.push({ t: now(), n: R.letters() });
      });
      frObs.observe(d, { subtree: true, childList: true, characterData: true, attributes: true });
    }
  };
  const tick = () => {
    watch();
    if (R.rec) {
      R.raf.push(now());
      // The renderer's own per-render timings, read without subscribing (a listener turns on extra stats work).
      const s = window.__feybonRenderMetrics?.latest?.();
      if (s && s !== lastSample) { lastSample = s; const { raw, stats, ...rest } = s; R.rs.push({ t: now(), ...rest }); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}, SURFACE);

if (process.env.SELFTEST === 'slow100') {
  // The failing arm: every key pays 100 ms of main-thread work first, so key → patch must read about 100 ms more.
  await page.addInitScript(() => window.addEventListener('keydown', () => { const e = performance.now() + 100; while (performance.now() < e); }, true));
}
if (process.env.SELFTEST === 'busy') {
  // The third arm tests the matcher itself: the frame "changes" every 50 ms but never shows a new letter (real changes
  // are hidden from the record), so key → patch must stay empty rather than match a change that is not the key's.
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const R = window.__census;
    R.busyArm = true;
    setInterval(() => { if (R.rec) R.fr.push({ t: performance.now(), n: R.base ?? 0 }); }, 50);
  });
}
if (process.env.SELFTEST === 'frozen') {
  // The other arm: the frame never reports a change, so key → patch must come back empty, never fast.
  await page.addInitScript(() => { window.MutationObserver = class extends MutationObserver { observe(t, o) { if (t.ownerDocument !== document && t !== document && t.nodeType === 9) return; super.observe(t, o); } }; });
}
await loadDeck(page, BASE, DECK, Math.max(4000, N * 8));

// Put the caret at the end of the census paragraph through CodeMirror's own view, so the slide is the one shown.
if (EDITOR === 'compose') {
  await page.getByRole('button', { name: 'Compose — rich editor' }).first().click();
  await page.locator('.ProseMirror p', { hasText: MARK }).first().waitFor({ state: 'attached', timeout: 60000 });
  await page.waitForTimeout(3000);
}
const placed = await page.evaluate((mark) => {
  const pm = document.querySelector('.ProseMirror');
  if (pm) {
    // Compose: focus, then the native selection, which ProseMirror reads as it reads a caret key's.
    const p = [...pm.querySelectorAll('p')].find((x) => x.textContent.includes(mark));
    if (!p) return false;
    p.scrollIntoView({ block: 'center' });
    pm.focus();
    const r = document.createRange();
    r.selectNodeContents(p);
    r.collapse(false);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    return true;
  }
  const cm = document.querySelector('.cm-content');
  const view = (cm?.cmTile || cm?.cmView)?.view;
  if (!view) return false;
  const at = view.state.doc.toString().indexOf(mark);
  if (at < 0) return false;
  const pos = at + mark.length + ' lives here'.length;
  view.focus();
  view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
  return true;
}, MARK);
if (!placed) { console.error('could not place the caret in the editor'); process.exit(2); }
await page.waitForTimeout(2500);
const shown = await page.evaluate(() => {
  const fr = document.querySelector('[aria-label="Live deck preview"] iframe.live');
  return fr?.contentDocument?.querySelector('section')?.textContent?.slice(0, 80) || '';
});
if (!shown.includes('Census')) console.warn(`warning: the preview shows "${shown}", not the census slide`);

let cdp = null;
if (CPU > 1) {
  const throttle = await page.context().newCDPSession(page);
  await throttle.send('Emulation.setCPUThrottlingRate', { rate: CPU });
}
if (PROFILE) {
  cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
}

/** One scenario: KEYS characters at GAP ms, returns the raw in-page record and (Chromium) the profile. */
async function scenario(gap, profiled) {
  await page.evaluate(() => { const R = window.__census; for (const k of ['keys', 'paint', 'cm', 'fr', 'raf', 'ev', 'lt', 'rs']) R[k] = []; R.base = R.letters(); R.rec = true; });
  if (profiled) await cdp.send('Profiler.start');
  // Calibration: a named busy loop whose in-page time we know, to line the profile's clock up with performance.now().
  const cal = profiled ? await page.evaluate(() => {
    // A named declaration (the page's CSP forbids new Function); 20 ms so many 100 µs samples land inside it.
    function __censusCalibrate() { const end = performance.now() + 20; while (performance.now() < end); }
    const t0 = performance.now();
    __censusCalibrate();
    return t0;
  }) : 0;
  // Words, so the line wraps as prose does (one long word overflowed the slide); space keys are left out of the stats.
  const text = 'and the margin held ';
  // Matching a key to its patch counts visible letters, so a key must be a letter or a space: markdown syntax (`*`, `_`,
  // `#`) would render as no letter and shift every later match.
  if (!/^[A-Za-z ]+$/.test(text)) throw new Error('typed text must be letters and spaces');
  for (let i = 0; i < KEYS; i++) { await page.keyboard.type(text[i % text.length]); await page.waitForTimeout(gap); }
  await page.waitForTimeout(600);
  const profile = profiled ? (await cdp.send('Profiler.stop')).profile : null;
  const rec = await page.evaluate(() => { const R = window.__census; R.rec = false; return JSON.parse(JSON.stringify(R)); });
  return { rec, profile, cal };
}

/** Per-key latencies from the in-page record. */
function perKey(rec, horizon) {
  const out = [];
  const { keys } = rec;
  // The letters the slide held before the first key: the last change seen before it, else the first change's count
  // less one (the first change is the first key's).
  // The letters the slide held when the scenario began, read from the frame itself (never guessed from a later change).
  const base = rec.base;
  // A space shows no new letter (and markdown drops a trailing one), so a space key has no patch to match: it is left out.
  let letters = 0;
  const patches = keys.map((k) => {
    if (!/^\S$/.test(k.key)) return undefined;
    letters++;
    return rec.fr.find((x) => x.t > k.t && x.n >= base + letters);
  });
  for (let i = 0; i < keys.length; i++) {
    const t = keys[i].t;
    const end = keys[i + 1]?.t ?? t + horizon;
    const cm = rec.cm.filter((x) => x > t && x < end);
    const patch = patches[i]?.t;
    // The key's work ends at the next key's patch or the next key itself, whichever is first: the frame takes one small
    // write as a new key arrives, before that key's patch, and it belongs to the new key.
    const until = Math.min(patches[i + 1]?.t ?? Number.POSITIVE_INFINITY, end);
    const settled = patch !== undefined ? (rec.fr.filter((x) => x.t >= patch && x.t < until).at(-1)?.t ?? patch) : undefined;
    const nextFrame = patch !== undefined ? rec.raf.find((x) => x > patch) : undefined;
    // The runtime's first pass: its trailing 150 ms debounce, then the content transforms (the 2026-10-23 note's 175 ms).
    const pass = patch !== undefined ? rec.fr.filter((x) => x.t >= patch && x.t < Math.min(until, patch + 250)).at(-1)?.t : undefined;
    // An Event Timing entry starts at the key's own timestamp; ±4 ms allows for rounding. Misses are counted below.
    const ev = rec.ev.filter((e) => Math.abs(e.t - t) < 4).reduce((m, e) => Math.max(m, e.d), Number.NaN);
    const rs = (patch !== undefined && rec.rs.find((x) => x.t >= patch - 1 && x.t < until)) || {};
    out.push({
      t,
      editor: cm[0] - t,
      painted: rec.paint[i] - t,
      patch: patch - t,
      settled: settled - t,
      runtimePass: pass - t,
      frame: nextFrame - t,
      event: ev,
      seenLag: keys[i].seen - t,
      engine: rs.engineMs,
      sanitize: rs.sanitizeMs,
      renderTotal: rs.totalMs,
      writePath: rs.writePath,
      coalesced: rs.coalesced,
    });
  }
  return out;
}

/** Map each profile sample to its stage, with the stack resolved through source maps when present. */
async function resolver() {
  let SourceMapConsumer = null;
  try { ({ SourceMapConsumer } = createRequire(path.join(ROOT, 'package.json'))('source-map-js')); } catch {}
  const maps = new Map();
  const load = async (url) => {
    if (maps.has(url)) return maps.get(url);
    let m = null;
    try {
      if (SourceMapConsumer && /^https?:/.test(url)) {
        const res = await fetch(`${url}.map`);
        if (res.ok) m = new SourceMapConsumer(await res.json());
      }
    } catch {}
    maps.set(url, m);
    return m;
  };
  return async (cf) => {
    const m = cf.url ? await load(cf.url) : null;
    if (m && cf.lineNumber >= 0) {
      const o = m.originalPositionFor({ line: cf.lineNumber + 1, column: cf.columnNumber });
      if (o?.source) return { src: o.source, fn: o.name || cf.functionName, line: o.line };
    }
    return { src: cf.url || '', fn: cf.functionName, line: cf.lineNumber + 1 };
  };
}

const norm = (src) => src.replace(/^(\.\.\/)+src\//, 'docs/src/').replace(/^(\.\.\/)+lib\//, 'lib/').replace(/^.*?(docs\/src|lib|node_modules)\//, '$1/');

// Each profile node's stack, leaf first, with frames resolved through source maps; cached per node.
function stackReader(profile, resolve) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const cache = new Map();
  return async (id) => {
    if (cache.has(id)) return cache.get(id);
    const st = [];
    for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
      const cf = byId.get(cur).callFrame;
      if (cf.functionName === '(root)') break;
      st.push(await resolve(cf));
    }
    cache.set(id, st);
    return st;
  };
}

// Calibration: the first sample inside __censusCalibrate is at in-page time `cal`. It lands up to one sampling
// interval (about 0.1 ms) after the loop starts. Returns the profile-to-page offset in ms, or null.
async function clockOffset(profile, times, stackOf, cal) {
  for (let i = 0; i < profile.samples.length; i++) {
    const st = await stackOf(profile.samples[i]);
    if (st.some((f) => f.fn === '__censusCalibrate')) return times[i] / 1000 - cal;
  }
  return null;
}

// The key whose window holds page time `at`, and which half: 'pre' (key → patch) or 'post' (patch → settled).
function windowOf(keys, at) {
  let k = -1;
  for (let j = keys.length - 1; j >= 0; j--) if (keys[j].t <= at) { k = j; break; }
  if (k < 0) return null;
  const key = keys[k];
  if (!Number.isFinite(key.patch)) return null; // a space key, or a key whose patch never came: no window to split
  const endPre = key.t + key.patch;
  const endPost = Number.isFinite(key.settled) ? key.t + key.settled : endPre;
  if (at > endPost + 1) return null;
  return { k, bucket: at <= endPre ? 'pre' : 'post' };
}

const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
const shortSrc = (src) => src.replace(/^.*?(docs\/src|lib|node_modules)\//, '$1/');

// Self time by leaf frame and by file, and inclusive time per app function (our own source, not node_modules):
// each distinct function on the stack counts once.
function attribute(acc, st, dt) {
  const leaf = st.find((f) => f.src && !/^\(/.test(f.fn)) || st[0];
  add(acc.hot, leaf ? `${shortSrc(leaf.src)}:${leaf.line} ${leaf.fn || '(anon)'}` : '?', dt);
  add(acc.files, leaf?.src ? shortSrc(leaf.src) : leaf?.fn || '?', dt);
  const seen = new Set();
  for (const f of st) {
    if (!f.src || /node_modules|^https?:|^\(/.test(f.src) || /^\(/.test(f.fn || '')) continue;
    const w = `${norm(f.src)}:${f.line} ${f.fn || '(anon)'}`;
    if (!seen.has(w)) { seen.add(w); add(acc.incl, w, dt); }
  }
}

async function split(profile, cal, keys) {
  const stackOf = stackReader(profile, await resolver());
  // Sample times, in the profile's microsecond clock.
  const times = []; let t = profile.startTime;
  for (const d of profile.timeDeltas) { t += d; times.push(t); }
  const medianDelta = [...profile.timeDeltas].sort((x, y) => x - y)[profile.timeDeltas.length >> 1] || 100;
  const offset = await clockOffset(profile, times, stackOf, cal);
  if (offset === null) return null;
  const acc = { perKeyStages: keys.map(() => ({ pre: {}, post: {} })), hot: {}, files: {}, incl: {} };
  for (let i = 0; i < profile.samples.length; i++) {
    const at = times[i] / 1000 - offset;
    const win = windowOf(keys, at);
    if (!win) continue;
    const dt = (times[i + 1] !== undefined ? times[i + 1] - times[i] : medianDelta) / 1000;
    const st = await stackOf(profile.samples[i]);
    let stage = stageOf(st);
    if (stage === 'idle') { if (win.bucket === 'post') continue; stage = 'idle (main thread waiting: frame, timer)'; }
    add(acc.perKeyStages[win.k][win.bucket], stage, dt);
    if (win.bucket === 'pre') attribute(acc, st, dt);
  }
  return acc;
}

const LATENCY_ROWS = [
  ['key → editor', 'editor'], ['key → painted', 'painted'], ['key → patch', 'patch'], ['key → next frame', 'frame'], ['key → runtime pass', 'runtimePass'],
  ['key → settled', 'settled'], ['event timing', 'event'], ['keydown seen lag', 'seenLag'], ['renderer: engine', 'engine'],
  ['renderer: sanitize', 'sanitize'], ['renderer: total', 'renderTotal'],
];

// One ranked list (ms per key), printed and kept.
function topList(title, totals, nk, show, keep) {
  const top = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, keep);
  console.log(`  ${title} (ms per key):`);
  for (const [w, ms] of top.slice(0, show)) console.log(`    ${(ms / nk).toFixed(2).padStart(6)}  ${w}`);
  return Object.fromEntries(top.map(([w, ms]) => [w, r1((ms / nk) * 100) / 100]));
}

function stageTable(perKey, bucket) {
  const names = new Set(perKey.flatMap((s) => Object.keys(s[bucket])));
  const tbl = {};
  for (const s of names) tbl[s] = stat(perKey.map((p) => p[bucket][s] || 0));
  const sorted = Object.entries(tbl).sort((a, b) => b[1].p50 - a[1].p50 || b[1].p95 - a[1].p95);
  console.log(`  CPU by stage, ${bucket === 'pre' ? 'key → patch' : 'patch → settled'} (ms per key):`);
  for (const [s, v] of sorted.slice(0, 14)) console.log(`    ${s.padEnd(40)} p50 ${String(v.p50).padStart(6)} · p95 ${String(v.p95).padStart(6)}`);
  return Object.fromEntries(sorted);
}

function stageReport(out, stages, rows) {
  const perKey = stages.perKeyStages.filter((_, i) => Number.isFinite(rows[i].patch));
  const nk = perKey.length;
  for (const bucket of ['pre', 'post']) out[`stages_${bucket}`] = stageTable(perKey, bucket);
  out.hot = topList('hottest frames, key → patch', stages.hot, nk, 12, 25);
  out.files = topList('hottest files (self time), key → patch', stages.files, nk, 12, 20);
  out.inclusive = topList('our functions, inclusive time, key → patch', stages.incl, nk, 25, 40);
}

function summarize(name, rows, stages) {
  const lat = Object.fromEntries(LATENCY_ROWS.map(([label, f]) => [label, stat(rows.map((r) => r[f]))]));
  const paths = {}; for (const r of rows) add(paths, r.writePath || 'none', 1);
  const out = { latency: lat, writePaths: paths };
  console.log(`\n## ${name}  (${N} slides, ${ENGINE}, ${EDITOR}, CPU ${CPU}x, load ${LOAD}, ${rows.length} keys)`);
  console.log(`  render paths: ${JSON.stringify(paths)}`);
  const evMiss = rows.filter((r) => !Number.isFinite(r.event)).length;
  if (evMiss) console.log(`  event timing: ${evMiss} of ${rows.length} keys had no entry (the browser reports only events over 16 ms, or none matched within 4 ms)`);
  for (const [k, v] of Object.entries(lat)) console.log(`  ${k.padEnd(18)} p50 ${String(v.p50).padStart(6)} · p90 ${String(v.p90).padStart(6)} · p95 ${String(v.p95).padStart(6)} ms (n=${v.n})`);
  if (stages) stageReport(out, stages, rows);
  return out;
}

const RESULTS = { slides: N, engine: ENGINE, version: browser.version(), editor: EDITOR, cpu: CPU, load: LOAD, keys: KEYS, gap: GAP, scenarios: {} };
const heap = async () => page.evaluate(() => performance.memory?.usedJSHeapSize / 1e6 || null);
RESULTS.heapStartMB = r1(await heap());
// Latency is timed with no profiler attached (sampling at 100 µs slows the page by about half); the stage split comes
// from a separate profiled run of the isolated scenario, so its stage times read high in absolute terms: use them as
// shares of the key → patch window, and the unprofiled run for the time itself.
const RUNS = [['isolated keys', GAP, false], ['typing pace', 110, false]];
if (PROFILE) RUNS.push(['isolated keys, profiled (stage split)', GAP, true]);
await scenario(GAP, false); // warm-up: the first keys after load pay one-off compiles and caches
for (const [name, gap, profiled] of RUNS) {
  const { rec, profile, cal } = await scenario(gap, profiled);
  const rows = perKey(rec, gap + 600);
  const stages = profile ? await split(profile, cal, rows) : null;
  if (profile) {
    fs.mkdirSync(path.join(ROOT, '.scratch', 'typing-census'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, '.scratch', 'typing-census', `${LABEL}.cpuprofile`), JSON.stringify(profile));
  }
  if (profile && !stages) console.warn('warning: the calibration mark was not sampled; no stage split');
  RESULTS.scenarios[name] = summarize(name, rows, stages);
  RESULTS.scenarios[name].longTasks = { count: rec.lt.length, totalMs: r1(rec.lt.reduce((s, x) => s + x.d, 0)) };
  RESULTS.scenarios[name].raw = { base: rec.base, keys: rec.keys, paint: rec.paint, cm: rec.cm, fr: rec.fr, rs: rec.rs, cal };
  RESULTS.scenarios[name].rows = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? r1(v) : v])));
}
RESULTS.heapEndMB = r1(await heap());
await browser.close();
stopBurners();
fs.mkdirSync(path.join(ROOT, '.scratch', 'typing-census'), { recursive: true });
fs.writeFileSync(path.join(ROOT, '.scratch', 'typing-census', `${LABEL}.json`), JSON.stringify(RESULTS, null, 1));
console.log(`\nwrote .scratch/typing-census/${LABEL}.json`);
