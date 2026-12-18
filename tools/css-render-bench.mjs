#!/usr/bin/env node
// css-render-bench — what the browser spends on our CSS when it shows a whole deck.
//
// The engine turns Markdown into HTML in milliseconds (`npm run bench`). The slow part is the browser:
// parsing the stylesheet, matching every rule against every element (style recalc), laying out and
// painting. This tool times those four stages, per deck, on the CLI's plain HTML export loaded from
// file:// (so the network is out of the picture), and optionally names the selectors that cost the most.
//
// It is the S0 baseline of the css-architecture line (engineering/decisions/2026-12-05-css-architecture.md):
// every CSS slice on that line must be faster on this tool, with 0 visual diffs.
//
// Usage:
//   node tools/css-render-bench.mjs [deck.md ...] [--runs 7] [--cpu 1|4] [--selectors 25] [--json out.json]
//
//   deck.md     decks to time; default: the five in DEFAULT_DECKS
//   --runs      timed loads per deck, after one warm-up load (default 7); the report is the median
//   --cpu       CPU slowdown through the DevTools protocol; 4 is the phone profile the 12-01 note used
//   --selectors also record Chrome's per-selector stats and print the N most expensive selectors
//   --json      write every run's numbers to a file (outside dist/, e.g. under .scratch/)
//   --clock     wall (default) or thread: thread sums each event's CPU time on the renderer thread, so other
//               processes on a busy machine do not inflate it. Use thread for any A/B.
//   --html      the arguments are prebuilt HTML files, not decks: an A/B. Loads go round-robin (A, B, C, A, B, C…)
//               so drift hits every variant alike; the report adds the quartiles and each variant's change against
//               the first file. Pass the first file twice (a copy) to measure the noise band.
//
// Needs `npm run build` first: the HTML export inlines dist/lattice-min.css.
//
// What it reports, per deck (trace events on the renderer's main thread, durations summed, ms):
//   parse    ParseAuthorStyleSheet (Chrome 158: CSSParserImpl::parseStyleSheet.parse)
//   recalc   UpdateLayoutTree (Chrome 158: Document::recalcStyle + style invalidation): selector matching, cascade
//   layout   Layout
//   paint    PrePaint + Paint
//   css      parse + recalc (what the stylesheet's size and shape decide)
//   ready    navigation start until every web font is loaded and two frames have passed
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The repo's one Playwright lives in the docs workspace (tools/bench-pdf-export.mjs loads it the same way).
const { chromium } = await import(pathToFileURL(path.join(ROOT, 'docs/node_modules/@playwright/test/index.mjs')).href);
const DEFAULT_DECKS = [
  'test/integration/baseline-decks/gallery.md', // 120 slides, every component
  'examples/data-viz-gallery.md', // chart-heavy
  'examples/portrait-roadmap.md', // a non-16:9 shape
  'examples/focus.md', // a typical short deck
  'exemplars/corporate/board-update.md', // a realistic deck
];

const argv = process.argv.slice(2);
const opt = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const valued = new Set(['--runs', '--cpu', '--selectors', '--json', '--clock']);
let decks = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]));
if (decks.length === 0) decks = DEFAULT_DECKS.filter((d) => fs.existsSync(path.join(ROOT, d)));
const RUNS = Number(opt('--runs', 7));
const CPU = Number(opt('--cpu', 1));
const TOP = Number(opt('--selectors', 0));
const JSON_OUT = opt('--json', null);
const CLOCK = opt('--clock', 'wall');
const HTML_AB = argv.includes('--html');
if (!['wall', 'thread'].includes(CLOCK)) throw new Error('--clock is wall or thread');

// Event names moved between Chrome versions; each stage lists the old name and the new (Chrome 158).
const STAGES = {
  parse: ['ParseAuthorStyleSheet', 'CSSParserImpl::parseStyleSheet.parse'],
  recalc: ['UpdateLayoutTree', 'Document::recalcStyle', 'Document::updateStyleInvalidationIfNeeded'],
  layout: ['Layout'],
  paint: ['PrePaint', 'Paint'],
};
const PARSE_NAMES = new Set(STAGES.parse);
const CATEGORIES = ['devtools.timeline', 'blink', 'disabled-by-default-devtools.timeline'];
// Selector stats ('disabled-by-default-blink.debug') slow every match, so only an extra, untimed run records them.
const SELECTOR_STATS = 'disabled-by-default-blink.debug';

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : Number.NaN;
};

function exportHtml(deck, dir) {
  const out = path.join(dir, `${path.basename(deck, '.md')}.html`);
  execFileSync(process.execPath, [path.join(ROOT, 'lattice.js'), path.join(ROOT, deck), out], { cwd: ROOT, env: { ...process.env, LATTICE_CSS_TRIM: 'off' }, stdio: 'ignore' });
  return out;
}

// The renderer main thread is the thread that parsed the stylesheet; sum each stage's complete events there.
function stageTimes(events) {
  const parse = events.find((e) => PARSE_NAMES.has(e.name));
  const tid = parse ? `${parse.pid}:${parse.tid}` : null;
  const out = {};
  for (const [stage, names] of Object.entries(STAGES)) {
    let us = 0;
    for (const e of events) {
      if (e.ph !== 'X' || !names.includes(e.name) || `${e.pid}:${e.tid}` !== tid) continue;
      us += (CLOCK === 'thread' ? e.tdur : e.dur) || 0;
    }
    out[stage] = us / 1000;
  }
  out.css = out.parse + out.recalc;
  return out;
}

// Chrome's selector stats ride on UpdateLayoutTree's args when blink.debug is on; sum them per selector.
function selectorStats(events, into) {
  for (const e of events) {
    const timings = e.args?.selector_stats?.selector_timings;
    if (!timings) continue;
    for (const t of timings) {
      const k = t.selector;
      const cur = into.get(k) || { elapsed: 0, attempts: 0, matches: 0, fastRejects: 0 };
      cur.elapsed += t['elapsed (us)'] ?? t.elapsed ?? 0;
      cur.attempts += t.match_attempts || 0;
      cur.matches += t.match_count || 0;
      cur.fastRejects += t.fast_reject_count || 0;
      into.set(k, cur);
    }
  }
}

async function timeOnce(browser, file, selectors) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  if (CPU > 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  }
  await browser.startTracing(page, { categories: selectors ? [...CATEGORIES, SELECTOR_STATS] : CATEGORIES });
  // Selector stats make Chrome time every selector match: the 120-slide gallery takes minutes, not seconds.
  await page.goto(`file://${file}`, { waitUntil: 'load', timeout: selectors ? 600_000 : 60_000 });
  const ready = await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return performance.now();
  });
  const buf = await browser.stopTracing();
  await context.close();
  const events = JSON.parse(buf.toString()).traceEvents;
  if (selectors) selectorStats(events, selectors);
  return { ...stageTimes(events), ready };
}

const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : Number.NaN;
};

// A/B over prebuilt HTML files: round-robin loads, then median, quartiles and change against the first file.
async function abRun(files) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const runs = files.map(() => []);
  try {
    for (const f of files) await timeOnce(browser, path.resolve(f), null); // warm-up
    for (let i = 0; i < RUNS; i++) for (const [k, f] of files.entries()) runs[k].push(await timeOnce(browser, path.resolve(f), null));
  } finally {
    await browser.close();
  }
  const keys = ['parse', 'recalc', 'layout', 'paint', 'css', 'ready'];
  const stat = (rs) => Object.fromEntries(keys.map((k) => [k, { p25: quantile(rs.map((r) => r[k]), 0.25), med: median(rs.map((r) => r[k])), p75: quantile(rs.map((r) => r[k]), 0.75) }]));
  const stats = runs.map(stat);
  console.log(`css-render-bench A/B · cpu ${CPU}x · ${CLOCK} time · ${RUNS} interleaved runs each · median [p25–p75] ms, change vs ${path.basename(files[0])}`);
  for (const [k, f] of files.entries()) {
    console.log(`\n${path.basename(f)}`);
    for (const key of keys) {
      const s = stats[k][key];
      const base = stats[0][key].med;
      const change = k === 0 ? '' : `  ${s.med - base >= 0 ? '+' : ''}${(s.med - base).toFixed(1)} (${(((s.med - base) / base) * 100).toFixed(1)}%)`;
      console.log(`  ${key.padEnd(7)}${s.med.toFixed(1).padStart(9)} [${s.p25.toFixed(1)}–${s.p75.toFixed(1)}]${change}`);
    }
  }
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, `${JSON.stringify({ cpu: CPU, clock: CLOCK, runs: RUNS, files, stats, raw: runs }, null, 1)}\n`);
}
if (HTML_AB) {
  await abRun(decks);
  process.exit(0);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'css-render-bench-'));
// CHROME_PATH is exported by the SessionStart hook and by CI; without it Playwright uses its own download.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const report = { cpu: CPU, runs: RUNS, decks: {} };
const selectors = TOP ? new Map() : null;
try {
  for (const deck of decks) {
    const file = exportHtml(deck, tmp);
    await timeOnce(browser, file, null); // warm-up: disk cache, font decode, JIT
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await timeOnce(browser, file, null));
    if (selectors) await timeOnce(browser, file, selectors); // its timings are inflated; only the selector stats count
    const med = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((r) => r[k]))]));
    report.decks[deck] = { median: med, runs };
  }
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

const fmt = (n) => (Number.isFinite(n) ? n.toFixed(1) : '-').padStart(8);
console.log(`css-render-bench · cpu ${CPU}x · median of ${RUNS} · ms`);
console.log(`${'deck'.padEnd(44)}${['parse', 'recalc', 'layout', 'paint', 'css', 'ready'].map((h) => h.padStart(8)).join('')}`);
for (const [deck, { median: m }] of Object.entries(report.decks)) {
  console.log(`${deck.slice(-44).padEnd(44)}${[m.parse, m.recalc, m.layout, m.paint, m.css, m.ready].map(fmt).join('')}`);
}
if (selectors) {
  const top = [...selectors].sort((a, b) => b[1].elapsed - a[1].elapsed).slice(0, TOP);
  report.selectors = top.map(([selector, s]) => ({ selector, ...s }));
  if (top.length === 0) console.log('\nno selector stats in the trace (this Chromium does not emit them)');
  else {
    console.log(`\nmost expensive selectors (one extra untimed load of each deck, summed; elapsed µs · attempts · matches)`);
    for (const [sel, s] of top) console.log(`${String(Math.round(s.elapsed)).padStart(8)} ${String(s.attempts).padStart(9)} ${String(s.matches).padStart(7)}  ${sel.slice(0, 120)}`);
  }
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, `${JSON.stringify(report, null, 1)}\n`);
