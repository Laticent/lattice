#!/usr/bin/env node
/**
 * fit-harness — score split policies on real decks, perturbed, at every box and venue.
 *
 * WHY. Fit has been janky for months because each policy was judged on a handful of slides.
 * A rule that looked right on the gallery broke on another deck or size, and a small edit
 * moved the pages. This samples the whole space at once and measures the failure rates
 * directly (engineering/decisions/2026-10-28-fit-everywhere-model.md §3–§4).
 *
 * WHAT IT DOES.
 *   1. Content: every slide of every source deck, plus perturbed copies of each slide that has a
 *      collection (one member more or fewer, text ±10% and ±40%, long words;
 *      tools/lib/fit-harness/perturb.js). The copies ride in the same deck as the original, so a
 *      batch renders in one CLI call.
 *   2. Renders each batch at every box × venue twice: as the CLI exports it (arm `structural`,
 *      today's split) and whole (tools/lib/fit-harness/render-whole.js).
 *   3. Builds the fit-first arms in the page on the whole render (tools/lib/fit-harness/page.js),
 *      and computes `fit-then-structural`: the whole slide when it fits, today's pages otherwise.
 *   4. Scores every arm with ONE oracle, the export's own overflow probes, in the export's own
 *      browser (PUPPETEER_EXECUTABLE_PATH, then CHROME_PATH, then puppeteer's own). Hard rules first (a page the probe rejects; content lost), then
 *      stability, page count, thin pages and timing.
 *
 * MAPPING. A batch slide can render as more than one section (a panes slide at a non-wide box
 * emits one per pane), so the harness renders each batch slide alone with the engine and counts
 * its sections. A batch whose browser section count disagrees with that sum, or whose sections
 * the CLI's own `deckSlideSections` does not all find (broken markup reparents them), is REJECTED
 * and named in the report, never scored by a shifted map.
 *
 *   node tools/fit-harness.js                        # galleries, square + story, laptop + hall
 *   node tools/fit-harness.js --sizes hd,square,portrait,story --venues laptop,conference,hall
 *   node tools/fit-harness.js --corpus all           # galleries + examples
 *   node tools/fit-harness.js --only inventory       # source decks whose path contains this
 *   node tools/fit-harness.js --shard 1/2            # every 2nd source from the 1st (the nightly's legs)
 *   node tools/fit-harness.js --edits none           # authored slides only (the nightly ratchet)
 *   node tools/fit-harness.js --jobs 4 --out .scratch/fit-harness
 *
 * Writes <out>/results.jsonl (one row a line: every slide × arm × box × venue) and <out>/report.md, and prints
 * the report. Exit 0 unless the harness fails (2); with --ratchet, 1 when a count rose and 3 when
 * a cell the baseline scores was not scored this run (ratchet.js).
 */
const fs = require('node:fs');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');
const ratchet = require('./lib/fit-harness/ratchet');
const { fitSources } = require('./lib/fit-harness/sources');
const chains = require('./lib/fit-harness/chains');
const { spawn } = require('node:child_process');
const { pool } = require('./lib/pool');
const { EDITS, slidesOf } = require('./lib/fit-harness/perturb.js');
const { PAGE_SRC } = require('./lib/fit-harness/page.js');
const { FIT_VERDICT_SRC } = require('../lib/core/fit-measure');
const { CLIP_CELL_SELECTOR, IGNORED_CLIP_SELECTOR, IGNORED_BEARER_SELECTOR, PROBE_SRC, CONTENT_CLIPPED_SRC, FRAME_TOLERANCE } = require('../lib/core/overflow-probe');
const { DECK_SLIDES_SRC } = require('../lib/core/deck-slides');
const { createEngine } = require('../lib/engine');

const ROOT = path.join(__dirname, '..');
const argv = process.argv.slice(2);
const flag = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : def; };
const SIZES = flag('sizes', 'square,story').split(',');
const VENUES = flag('venues', 'laptop,hall').split(',');
const JOBS = Number(flag('jobs', '4'));
// --edits none: score the authored slides only, no perturbed copies. The ratchet counts only
// authored slides, so the nightly's verdict is the same at a fraction of the renders; jank and
// the edit-chain report need the edits and read n/a without them.
const EDITS_ON = flag('edits', 'all') !== 'none';
const OUT = path.resolve(ROOT, flag('out', '.scratch/fit-harness'));
const ONLY = flag('only', '');
// --shard i/n: every n-th source deck from the i-th, so n runs split one sweep with no deck twice (fit-nightly.yml's legs).
const SHARD = (() => {
  const v = flag('shard', '');
  if (!v) return null;
  const m = /^(\d+)\/(\d+)$/.exec(v);
  if (!m || +m[1] < 1 || +m[1] > +m[2]) {
    console.error(`fit-harness: --shard takes i/n with 1 <= i <= n, e.g. 1/2 (got ${v})`);
    process.exit(2);
  }
  return { i: +m[1], n: +m[2] };
})();
const CORPUS = flag('corpus', 'galleries');
// Spare room, as a share of the content area, for the margin and hysteresis arms.
const MARGINS = [0.1, 0.2, 0.3];
// Members a page for the packed arms: today's builders, K a page instead of one (render-packed.js).
// Not at hd: the wide box never splits, so a packed render would equal today's.
// --rescore: reuse the renders already in <out>/html (same sources, sizes and venues) and only
// score again, for a change that touches scoring and not rendering.
const RESCORE = argv.includes('--rescore');
// --resume: keep the renders already in <out>/html and render only the missing ones, and keep the
// decks already scored in <out>/rows, so a run the sandbox killed picks up where it stopped. Delete
// any half-written render first. Without --resume the scored rows start over.
const RESUME = argv.includes('--resume');
// --rearm: read <out>/results.jsonl, drop its computed arms and compute them again, then write a
// new report. Seconds instead of a re-score, for a change to the computed arms only. Pass the
// run's own --packs: the packed rows kept are the ones it names.
const REARM = argv.includes('--rearm');
// --ratchet <file>: compare the shipped split's per-component clip, unreadable and lost counts against a
// committed baseline and exit 1 if any rose (tools/lib/fit-harness/ratchet.js). --bless <file>
// writes the current counts as the baseline. Both apply after a run or a --rearm.
const RATCHET = flag('ratchet', '');
const BLESS = flag('bless', '');
const PACKS = flag('packs', '2,3').split(',').map(Number).filter((k) => k > 1);
// --fit-packs: the MEASURED split's packers to bake off (2026-10-28-fit-everywhere-model.md §16).
// Each renders through the real CLI with `--fit-pack <name>` and scores as the arm `measured-<name>`.
const FIT_PACKS = flag('fit-packs', '').split(',').filter((x) => ['greedy', 'balanced', 'knuth-plass'].includes(x));
const FIT_ARMS = [
  { name: 'fit-greedy', policy: { pack: 'greedy' } },
  { name: 'fit-balanced', policy: { pack: 'balanced' } },
];

// Every component gallery, the plugins' kinds included (tools/lib/fit-harness/sources.js).
const sources = () => fitSources(ROOT, { corpus: CORPUS, only: ONLY, shard: SHARD });

const squash = (s) => s.replace(/\s+/g, ' ').trim();

/** One batch deck per source: each slide, then its perturbed copies, with a map of what is where. */
function batch(src) {
  // A markdown ingest: strip the BOM and fold CRLF and lone CR before splitting into slides.
  const raw = fs.readFileSync(src, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n/);
  const keep = fm ? fm[1].split('\n').filter((l) => !/^(size|venue|class)\s*:/.test(l)).join('\n') : '';
  const slides = slidesOf(fm ? raw.slice(fm[0].length) : raw);
  const out = [];
  const map = [];
  slides.forEach((s, k) => {
    out.push(s);
    map.push({ slide: k + 1, variant: 'orig' });
    for (const [name, edit] of EDITS_ON ? Object.entries(EDITS) : []) {
      const v = edit(s);
      // A variant that only moves whitespace changes nothing, and would dilute the jank rate.
      if (v && squash(v) !== squash(s)) { out.push(v); map.push({ slide: k + 1, variant: name }); }
    }
  });
  return { keep, slides: out.map((x) => absolutize(x, path.dirname(src))), map };
}

/** Relative asset references made absolute, so a batch deck can live outside the tracked tree
 *  (beside its source it was swept by repository tests). Galleries mostly use `sample:` refs,
 *  which resolve anywhere. */
function absolutize(md, dir) {
  return md
    .replace(/\]\((\.\.?\/[^)\s]+)/g, (_m, p) => `](${path.resolve(dir, p)}`)
    .replace(/\b(src|href)="(\.\.?\/[^"]+)"/g, (_m, a, p) => `${a}="${path.resolve(dir, p)}"`)
    .replace(/url\((['"]?)(\.\.?\/[^)'"]+)\1\)/g, (_m, q, p) => `url(${q}${path.resolve(dir, p)}${q})`);
}

/** Sections each batch slide renders as at one box: the engine, one slide at a time. */
function sectionCounts(engine, keep, slides, size) {
  return slides.map((s) => {
    const md = `---\n${keep ? `${keep}\n` : ''}size: ${size}\n---\n\n${s}\n`;
    return (engine.render(md, 'indaco', { preview: true }).html.match(/<section\b/g) || []).length;
  });
}

function run(cmd, args) {
  return new Promise((resolve) => {
    // LATTICE_CSS_TRIM=off: every arm is scored in the browser, so the CLI's arms render the full sheet as the others do.
    const p = spawn(cmd, args, { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, LATTICE_CSS_TRIM: 'off' } });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve({ code, err }));
  });
}

/** Leaves of the source not found on any page, counted as a multiset of exact strings. */
function lostCount(source, pages) {
  const have = new Map();
  for (const pg of pages) for (const l of pg.leaves) have.set(l, (have.get(l) || 0) + 1);
  let lost = 0;
  for (const l of source) {
    const n = have.get(l) || 0;
    if (n > 0) have.set(l, n - 1); else lost++;
  }
  return lost;
}

async function main() {
  const t0 = Date.now();
  fs.mkdirSync(path.join(OUT, 'html'), { recursive: true });
  fs.mkdirSync(path.join(OUT, 'decks'), { recursive: true });
  const engine = createEngine();
  const srcs = sources();
  const jobs = [];
  const decks = {};
  const temps = [];
  for (const src of srcs) {
    const { keep, slides, map } = batch(src);
    const id = path.relative(ROOT, src).replace(/[/.]/g, '_');
    decks[id] = { src: path.relative(ROOT, src), map, counts: Object.fromEntries(SIZES.map((size) => [size, sectionCounts(engine, keep, slides, size)])) };
    const body = slides.join('\n\n---\n\n');
    for (const size of SIZES) for (const venue of VENUES) {
      const deck = path.join(OUT, 'decks', `${id}-${size}-${venue}.md`);
      if (!RESCORE) {
        fs.writeFileSync(deck, `---\n${keep ? `${keep}\n` : ''}size: ${size}\nvenue: ${venue}\n---\n\n${body}\n`);
        temps.push(deck);
      }
      const key = `${id}@${size}@${venue}`;
      jobs.push({ key, args: ['lattice.js', deck, path.join(OUT, 'html', `${key}-A.html`)] });
      jobs.push({ key, args: ['tools/lib/fit-harness/render-whole.js', deck, path.join(OUT, 'html', `${key}-W.html`)] });
      if (size !== 'hd') for (const k of PACKS) jobs.push({ key, args: ['tools/lib/fit-harness/render-packed.js', String(k), deck, path.join(OUT, 'html', `${key}-P${k}.html`)] });
      for (const fp of FIT_PACKS) jobs.push({ key, args: ['lattice.js', deck, path.join(OUT, 'html', `${key}-M${fp}.html`), '--fit-pack', fp] });
    }
  }
  const problems = [];
  try {
    const todo = RESUME ? jobs.filter((j) => !fs.existsSync(j.args[j.args.length - 1])) : jobs;
    if (!RESCORE) await pool(todo, JOBS, async (j) => { const r = await run(process.execPath, j.args); if (r.code) problems.push(`render failed: ${path.basename(j.args[j.args.length - 1])}`); });
  } finally {
    for (const t of temps) fs.rmSync(t, { force: true });
  }
  const tRender = Date.now();

  // The export's own browser, through the engine's own dependency (puppeteer), so a CI runner
  // needs nothing beyond `npm ci`. Playwright's bundled build flipped a verdict now and then.
  const puppeteer = require('puppeteer');
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_PATH || undefined;
  const browser = await puppeteer.launch({ headless: true, executablePath, args: ['--no-sandbox'] });
  // Components whose manifest excludes `compact`: the clip rescue never applies to them.
  // Every component, the plugins' kinds included (`loadAll`).
  const noCompact = require('../lib/components').loadAll().filter((m) => (m.excludes || []).includes('compact')).map((m) => m.name);
  const cfg = { noCompact, verdictSrc: FIT_VERDICT_SRC, probeSrc: PROBE_SRC, ccSrc: CONTENT_CLIPPED_SRC, slidesSrc: DECK_SLIDES_SRC, clipSel: CLIP_CELL_SELECTOR, ignoreSel: IGNORED_CLIP_SELECTOR, bearerSel: IGNORED_BEARER_SELECTOR, tol: FRAME_TOLERANCE };
  const open = async (file) => {
    const p = await browser.newPage();
    await p.setViewport({ width: 1400, height: 2400 });
    await p.goto(`file://${file}`);
    await p.evaluate(() => document.fonts.ready);
    await new Promise((r) => setTimeout(r, 400));
    await p.evaluate(`${PAGE_SRC}(${JSON.stringify(cfg)})`);
    return p;
  };
  const rows = [];
  const keys = [...new Set(jobs.map((j) => j.key))];
  // Each deck's scored rows are saved as it finishes, so --resume skips the decks a killed run
  // already scored. A run without --resume starts the cache over: its scoring may differ.
  const rowsDir = path.join(OUT, 'rows');
  // The cache is valid only for the scoring code and flags that wrote it: a fingerprint of both
  // sits beside it, and a mismatch clears it, so --resume after a scoring change cannot mix rows.
  const fingerprint = require('node:crypto')
    .createHash('sha256')
    .update([__filename, ...['page.js', 'ratchet.js', 'chains.js'].map((f) => path.join(__dirname, 'lib/fit-harness', f))].map((f) => fs.readFileSync(f, 'utf8')).join('\0'))
    .update(JSON.stringify({ PACKS, MARGINS, EDITS_ON }))
    .digest('hex');
  const stamp = path.join(rowsDir, '.fingerprint');
  if (!RESUME || !fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== fingerprint) fs.rmSync(rowsDir, { recursive: true, force: true });
  fs.mkdirSync(rowsDir, { recursive: true });
  fs.writeFileSync(stamp, fingerprint);
  const allRows = rows;
  await pool(keys, Math.max(1, Math.min(JOBS, 4)), async (key) => {
    const cache = path.join(rowsDir, `${key}.json`);
    if (RESUME && fs.existsSync(cache)) {
      allRows.push(...JSON.parse(fs.readFileSync(cache, 'utf8')));
      process.stdout.write('.');
      return;
    }
    const rows = [];
    const [id, size, venue] = key.split('@');
    const { src, map, counts } = decks[id];
    const A = path.join(OUT, 'html', `${key}-A.html`);
    const W = path.join(OUT, 'html', `${key}-W.html`);
    if (!fs.existsSync(A) || !fs.existsSync(W)) { problems.push(`missing render: ${key}`); return; }
    // W section number (1-based, document order) → batch slide index.
    const owner = [];
    counts[size].forEach((c, i) => { for (let k = 0; k < c; k++) owner.push(i); });

    const pw = await open(W);
    const wInfo = await pw.evaluate((margins) => ({
      check: window.__fit.census(),
      leaves: window.__fit.sections().map((s) => window.__fit.leaves(s)),
      // Per section: does it fit with each margin of spare room (for the margin and hysteresis arms)?
      margin: window.__fit.sections().map((s) => Object.fromEntries(margins.map((m) => [m, window.__fit.fitsWithMargin(s, m)]))),
      // Per section: does it fit whole once `compact` tightens its spacing (the elastic arms)?
      compact: window.__fit.sections().map((s) => window.__fit.compactPage(s)),
    }), MARGINS);
    await pw.close();
    if (!wInfo.check.ok || wInfo.leaves.length !== owner.length) {
      problems.push(`rejected ${key} (whole): ${wInfo.leaves.length} sections, engine says ${owner.length}; deckSlideSections ${wInfo.check.deck} of ${wInfo.check.all}`);
      return;
    }
    // Today's builders: one member a page (structural) and K a page (packed-K).
    const splitArm = async (file, label) => {
      const pa = await open(file);
      const info = await pa.evaluate(() => ({
        check: window.__fit.census(),
        pages: window.__fit.sections().map((s) => ({ run: Number(s.dataset.splitRun || s.dataset.latticeSlide), ...window.__fit.page(s) })),
      }));
      await pa.close();
      if (!info.check.ok) { problems.push(`rejected ${key} (${label}): deckSlideSections ${info.check.deck} of ${info.check.all} — broken markup`); return null; }
      const per = map.map(() => ({ pages: [], how: 'whole', ms: null }));
      for (const pg of info.pages) {
        const i = owner[pg.run - 1];
        if (i === undefined) { problems.push(`unmapped ${label} page in ${key}: run ${pg.run}`); continue; }
        per[i].pages.push(pg);
      }
      for (const r of per) if (r.pages.length > 1) r.how = 'split';
      return per;
    };
    const structuralArm = await splitArm(A, 'structural');
    if (!structuralArm) return;
    const arms = { structural: structuralArm };
    if (size !== 'hd') {
      for (const k of PACKS) {
        const P = path.join(OUT, 'html', `${key}-P${k}.html`);
        if (!fs.existsSync(P)) { problems.push(`missing render: ${key} P${k}`); continue; }
        const per = await splitArm(P, `packed-${k}`);
        if (per) arms[`packed-${k}`] = per;
      }
    }
    for (const fp of FIT_PACKS) {
      const M = path.join(OUT, 'html', `${key}-M${fp}.html`);
      if (!fs.existsSync(M)) { problems.push(`missing render: ${key} M${fp}`); continue; }
      const per = await splitArm(M, `measured-${fp}`);
      if (per) arms[`measured-${fp}`] = per;
    }
    for (const arm of FIT_ARMS) {
      const p = await open(W);
      const built = await p.evaluate((policy) => window.__fit.sections().map((s) => {
        const r = window.__fit.build(s, policy);
        return { pages: r.pages.map((pg) => window.__fit.page(pg)), how: r.how, ms: r.ms };
      }), arm.policy);
      await p.close();
      const per = map.map(() => ({ pages: [], how: 'fits', ms: 0 }));
      built.forEach((b, w) => {
        const r = per[owner[w]];
        r.pages.push(...b.pages);
        r.ms += b.ms;
        if (b.how !== 'fits') r.how = r.how === 'fits' ? b.how : r.how;
      });
      arms[arm.name] = per;
    }
    // A batch slide fits with a margin when every one of its sections does.
    const margin = map.map(() => Object.fromEntries(MARGINS.map((m) => [m, true])));
    wInfo.margin.forEach((mm, w) => { for (const m of MARGINS) if (!mm[m]) margin[owner[w]][m] = false; });
    // The rescue's pages: every section of the batch slide must fit with its spacing tightened.
    const compact = map.map(() => true);
    const compactPages = map.map(() => []);
    wInfo.compact.forEach((pg, w) => {
      if (!pg.ok) compact[owner[w]] = false;
      else compactPages[owner[w]].push({ fits: pg.fits, px: 0, cut: pg.cut, fill: pg.fill });
    });
    const source = map.map(() => []);
    wInfo.leaves.forEach((l, w) => { source[owner[w]].push(...l); });
    map.forEach((meta, i) => {
      for (const [arm, per] of Object.entries(arms)) {
        const r = per[i];
        if (!r.pages.length) { problems.push(`no pages: ${key} ${arm} slide ${meta.slide} ${meta.variant}`); continue; }
        const where = {};
        for (const l of source[i]) if (!(l in where)) where[l] = r.pages.findIndex((pg) => pg.leaves.includes(l));
        rows.push({ src, slide: meta.slide, variant: meta.variant, size, venue, arm, how: r.how, ms: r.ms, lost: lostCount(source[i], r.pages), margin: margin[i], compact: compact[i], compactPages: compact[i] ? compactPages[i] : null,
          pages: r.pages.map((pg) => ({ fits: pg.fits, px: pg.px, cut: pg.cut, fill: pg.fill })), where });
      }
    });
    // Write then rename, so a run killed mid-write leaves no truncated cache file.
    fs.writeFileSync(`${cache}.tmp`, JSON.stringify(rows));
    fs.renameSync(`${cache}.tmp`, cache);
    allRows.push(...rows);
    process.stdout.write('.');
  });
  await browser.close();
  addComputedArms(rows);
  const tScore = Date.now();
  writeRows(path.join(OUT, 'results.jsonl'), rows);
  const report = summarize(rows, { renders: jobs.length, problems, renderS: (tRender - t0) / 1000, scoreS: (tScore - tRender) / 1000, sources: srcs.length });
  fs.writeFileSync(path.join(OUT, 'report.md'), report);
  console.log(`\n${report}`);
  applyRatchet(rows);
}

/** Stability: of the leaves an edit did not touch, the share of pairs whose same-page status flipped. */
function pairFlips(a, b) {
  const shared = Object.keys(a.where).filter((l) => l in b.where && a.where[l] >= 0 && b.where[l] >= 0);
  let pairs = 0;
  let flips = 0;
  for (let i = 0; i < shared.length; i++) for (let j = i + 1; j < shared.length; j++) {
    pairs++;
    const x = shared[i];
    const y = shared[j];
    if ((a.where[x] === a.where[y]) !== (b.where[x] === b.where[y])) flips++;
  }
  return pairs ? flips / pairs : 0;
}

/** The arms computed from the rendered ones (structural, fit-first, packed-K), added to `rows`. */
function addComputedArms(rows) {
  // The hybrid's trigger, computed from the two arms already scored: the whole slide when it
  // fits at its box and venue, today's structural pages otherwise. Packing members per page
  // inside today's builders needs the engine change P2 makes; this arm isolates the trigger.
  const fg = new Map(rows.filter((r) => r.arm === 'fit-greedy').map((r) => [`${r.src}#${r.slide}#${r.variant}#${r.size}#${r.venue}`, r]));
  for (const r of rows.filter((x) => x.arm === 'structural')) {
    const g = fg.get(`${r.src}#${r.slide}#${r.variant}#${r.size}#${r.venue}`);
    if (!g) continue;
    const whole = g.how === 'fits';
    rows.push({ ...(whole ? g : r), arm: 'fit-then-structural', how: whole ? 'fits' : r.how, ms: whole ? g.ms : null });
  }
  // Margin (stateless; what a file can do): whole only when the slide fits with room to spare.
  // Hysteresis (stateful; what a live screen can do): an edit keeps the original's decision unless
  // it must change. A whole slide stays whole until it overflows; a split slide rejoins only with
  // room to spare. Scored on the edit pairs: each variant's decision depends on its original's.
  const byStructural = new Map(rows.filter((r) => r.arm === 'structural').map((r) => [`${r.src}#${r.slide}#${r.variant}#${r.size}#${r.venue}`, r]));
  const greedy = rows.filter((r) => r.arm === 'fit-greedy');
  const greedyOrig = new Map(greedy.filter((r) => r.variant === 'orig').map((r) => [`${r.src}#${r.slide}#${r.size}#${r.venue}`, r]));
  const pick = (g, whole, arm) => {
    const st = byStructural.get(`${g.src}#${g.slide}#${g.variant}#${g.size}#${g.venue}`);
    if (!st) return;
    rows.push({ ...(whole ? g : st), arm, how: whole ? 'fits' : st.how, ms: whole ? g.ms : null });
  };
  for (const m of MARGINS) for (const g of greedy) pick(g, g.how === 'fits' && g.margin[m], `margin-${m * 100}`);
  // Hysteresis with two thresholds: the FIRST decision (the original) keeps a slide whole only with
  // `enter` to spare; after that, a whole slide stays whole until it overflows, and a split slide
  // rejoins only with `exit` to spare. enter = 0 is plain hysteresis.
  const hyst = (enter, exit) => {
    const firstWhole = (g) => g.how === 'fits' && (enter === 0 || g.margin[enter]);
    for (const g of greedy) {
      const o = greedyOrig.get(`${g.src}#${g.slide}#${g.size}#${g.venue}`);
      const fits = g.how === 'fits';
      const whole = g.variant === 'orig' || !o ? firstWhole(g) : firstWhole(o) ? fits : fits && g.margin[exit];
      pick(g, whole, `hysteresis-${enter * 100}-${exit * 100}`);
    }
  };
  // Elastic (stateless): whole when it fits; whole with `compact` spacing when that fits; today's
  // split otherwise. A compact page is one whole page, so it keeps every leaf.
  // The rescue's own pages (one per section, with its fill and any footer-only cut). Rows from a
  // run before the rescue was measured per section fall back to one clean page.
  const compactWhole = (g) => ({ ...g, how: 'fits', pages: g.compactPages ?? [{ fits: true, px: 0, cut: null, fill: null }], lost: 0, where: Object.fromEntries(Object.keys(g.where).map((l) => [l, 0])) });
  const elasticFits = (g) => g.how === 'fits' || g.compact === true;
  const elastic = (g, whole, arm) => {
    if (!whole) return pick(g, false, arm);
    rows.push({ ...(g.how === 'fits' ? g : compactWhole(g)), arm, ms: g.how === 'fits' ? g.ms : null });
  };
  for (const g of greedy) if (g.compact !== undefined) elastic(g, elasticFits(g), 'elastic');
  // elastic-balanced (stateless): whole if it fits; whole and compact if that fits; otherwise the
  // fit-first balanced pages (no member-a-page explosion).
  const balancedBy = new Map(rows.filter((r) => r.arm === 'fit-balanced').map((r) => [`${r.src}#${r.slide}#${r.variant}#${r.size}#${r.venue}`, r]));
  for (const g of greedy) {
    if (g.compact === undefined) continue;
    const b = balancedBy.get(`${g.src}#${g.slide}#${g.variant}#${g.size}#${g.venue}`);
    if (!b) continue;
    if (g.how === 'fits') rows.push({ ...g, arm: 'elastic-balanced' });
    else if (g.compact === true) rows.push({ ...compactWhole(g), arm: 'elastic-balanced', ms: null });
    else rows.push({ ...b, arm: 'elastic-balanced' });
  }
  hyst(0, 0.2);
  hyst(0.1, 0.2);
  hyst(0.2, 0.3);
  // The owner's pick after §11: no entry margin, the 30% rejoin band.
  hyst(0, 0.3);
  // rescue-20-30: the hysteresis-20-30 decision, and `compact` spacing only as a last resort: a
  // slide whose pages would clip (outside the footer) renders whole and compact when that fits.
  // It touches only slides that are broken anyway, so it should not move a working plan.
  const clipsContent = (r) => r.pages.some((p) => !p.fits && p.cut !== 'footer');
  const greedyBy = new Map(greedy.map((g) => [`${g.src}#${g.slide}#${g.variant}#${g.size}#${g.venue}`, g]));
  for (const [trigger, arm] of [['hysteresis-20-30', 'rescue-20-30'], ['hysteresis-0-30', 'rescue-0-30']]) {
    for (const h of rows.filter((r) => r.arm === trigger)) {
      const g = greedyBy.get(`${h.src}#${h.slide}#${h.variant}#${h.size}#${h.venue}`);
      rows.push(g && g.compact === true && clipsContent(h) ? { ...compactWhole(g), arm, ms: null } : { ...h, arm });
    }
  }
  // packed-fit: today's builders with the most members a page that still fits, per slide (one a
  // page when nothing denser fits). hybrid: the hysteresis-10-20 decision on whether to split,
  // and packed-fit pages when it does: the P2 candidate (2026-10-27-fluid-layout-library.md §13.1).
  const k3 = (r) => `${r.src}#${r.slide}#${r.variant}#${r.size}#${r.venue}`;
  const byArm = (arm) => new Map(rows.filter((r) => r.arm === arm).map((r) => [k3(r), r]));
  const packed = PACKS.slice().sort((a, b) => b - a).map((k) => byArm(`packed-${k}`));
  const structural = byArm('structural');
  // A packed render leaves a slide with K or fewer members whole; that is not a split, so a packed
  // row counts only when it splits wherever today's split does.
  const cleanSplit = (r) => r && !r.pages.some((p) => !p.fits && p.cut !== 'footer') && (r.pages.length > 1 || (structural.get(k3(r))?.pages.length ?? 1) === 1);
  const packedFit = new Map();
  // Only where a packed render exists (not at wide boxes, which never split): elsewhere the packed
  // arms would only repeat today's split and the hysteresis arm under another name.
  const packedKeys = new Set(packed.flatMap((m) => [...m.keys()]));
  for (const st of rows.filter((r) => r.arm === 'structural' && packedKeys.has(k3(r)))) {
    const best = packed.map((m) => m.get(k3(st))).find(cleanSplit) || st;
    packedFit.set(k3(st), best);
    rows.push({ ...best, arm: 'packed-fit' });
  }
  // The hybrids, one per hysteresis trigger: `hybrid` and `hybrid-sticky` on 10-20, and
  // `hybrid-sticky-20-30` on the steadier 20-30 trigger.
  const perPage = new Map([[1, byArm('structural')], ...PACKS.map((k) => [k, byArm(`packed-${k}`)])]);
  const ladder = [...perPage.keys()].sort((a, b) => b - a);
  const chosenK = (key) => ladder.find((k) => cleanSplit(perPage.get(k).get(key))) ?? 1;
  for (const [trigger, plain, sticky] of [['hysteresis-10-20', 'hybrid', 'hybrid-sticky'], ['hysteresis-20-30', null, 'hybrid-sticky-20-30']]) {
    const hyb = byArm(trigger);
    if (plain) {
      for (const [k, h] of hyb) {
        if (!packedKeys.has(k)) continue;
        const pf = packedFit.get(k);
        rows.push(h.how === 'fits' || !pf ? { ...h, arm: plain } : { ...pf, arm: plain, ms: null });
      }
    }
    // The sticky hybrid: packing with memory too. An edit keeps the original's members-a-page
    // while that still fits, steps down only when it must, and never steps up on an edit.
    for (const [k, h] of hyb) {
      if (!packedKeys.has(k)) continue;
      if (h.how === 'fits') { rows.push({ ...h, arm: sticky }); continue; }
      const origKey = `${h.src}#${h.slide}#orig#${h.size}#${h.venue}`;
      const start = h.variant === 'orig' ? chosenK(k) : chosenK(origKey);
      const kk = ladder.filter((x) => x <= start).find((x) => cleanSplit(perPage.get(x).get(k))) ?? 1;
      const r = perPage.get(kk).get(k) || perPage.get(1).get(k);
      if (r) rows.push({ ...r, arm: sticky, ms: null });
    }
  }
}

function summarize(rows, run) {
  const q = (xs, k) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(k * (s.length - 1))] : 0; };
  const pct = (x) => `${(100 * x).toFixed(1)}%`;
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  // Clips: a page cut outside the footer. Unreadable: no cut, but crammed or clipped prose (§12),
  // counted apart so the clip count keeps its meaning.
  const clipsContent = (r) => r.pages.some((p) => !p.fits && p.cut !== 'footer' && p.cut !== 'unreadable');
  const unreadableOnly = (r) => !clipsContent(r) && r.pages.some((p) => p.cut === 'unreadable');
  const lines = [];
  lines.push('# Fit harness report', '');
  lines.push(`${run.sources} source decks, ${run.renders} renders. Render ${run.renderS.toFixed(0)} s, score ${run.scoreS.toFixed(0)} s. ${run.problems.length} problem(s)${run.problems.length ? ' (listed at the end)' : ''}.`, '');
  lines.push('**Clips** are slides with a page the export\'s overflow probe rejects for content (a cut that lands only in chrome, such as a long footer line, is counted apart as **footer only**). **Unfixable** of those are slides that clip in BOTH today\'s split (one member a page) and the fit-first arm, so no split policy here fixes them; the rest are the arm\'s own. **Lost** counts slides with a text leaf on no page. **Jank** is the share of ±10% text edits that change the page count; **pair flips** the share of untouched leaf pairs that change pages under a ±1-member edit; **±40% text** how often a large edit changes the page count, which is correct for a fit policy. Pair flips favor today\'s split by construction (one member a page).', '');
  lines.push('| Box | Venue | Arm | Slides | Footer only | Clips | of which unfixable | Unreadable | Lost | Pages | Thin pages | Fill p50 | Jank ±10% | Pair flips ±1 | ±40% text | ms/slide p50 |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  const key = (r) => `${r.src}#${r.slide}#${r.size}#${r.venue}`;
  const origOf = (arm) => new Set(rows.filter((r) => r.arm === arm && r.variant === 'orig' && clipsContent(r)).map(key));
  const sClip = origOf('structural');
  const fClip = origOf('fit-greedy');
  const unfixable = new Set([...sClip].filter((k) => fClip.has(k)));
  const cells = new Map();
  for (const r of rows) {
    const k = `${r.size}|${r.venue}|${r.arm}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(r);
  }
  for (const [k, rs] of [...cells.entries()].sort()) {
    const [size, venue, arm] = k.split('|');
    const orig = rs.filter((r) => r.variant === 'orig');
    const pages = orig.flatMap((r) => r.pages);
    const byKey = new Map(rs.map((r) => [`${r.src}#${r.slide}#${r.variant}`, r]));
    const flips = [];
    const jank = [];
    const big = [];
    for (const o of orig) {
      for (const v of ['add', 'remove']) { const e = byKey.get(`${o.src}#${o.slide}#${v}`); if (e) flips.push(pairFlips(o, e)); }
      for (const v of ['nudgeUp', 'nudgeDown']) { const e = byKey.get(`${o.src}#${o.slide}#${v}`); if (e) jank.push(e.pages.length !== o.pages.length ? 1 : 0); }
      for (const v of ['longer', 'shorter']) { const e = byKey.get(`${o.src}#${o.slide}#${v}`); if (e) big.push(e.pages.length !== o.pages.length ? 1 : 0); }
    }
    const footerOnly = orig.filter((r) => r.pages.some((p) => !p.fits) && !clipsContent(r) && !unreadableOnly(r)).length;
    const clips = orig.filter(clipsContent);
    const unfix = clips.filter((r) => unfixable.has(key(r))).length;
    const ms = orig.map((r) => r.ms).filter((x) => x !== null);
    lines.push(`| ${size} | ${venue} | ${arm} | ${orig.length} | ${footerOnly} | ${clips.length} | ${unfix} | ${orig.filter(unreadableOnly).length} | ${orig.filter((r) => r.lost).length} | ${pages.length} | ${pages.filter((p) => p.fill < 0.4).length} | ${q(pages.map((p) => p.fill), 0.5)} | ${pct(mean(jank))} | ${pct(mean(flips))} | ${pct(mean(big))} | ${ms.length ? q(ms, 0.5) : 'n/a'} |`);
  }
  lines.push('', 'Perturbed slides count toward stability only; the per-cell counts are the original slides. `ms/slide` is the fit-first build in the page; today\'s split runs in the export and is not timed here, and the computed arms reuse the fit-first time, so do not compare it across arms.');
  lines.push('', '**Arms.** `margin-M`: whole only with M of the content cell spare (natural content height; a slide with a drawing or no content cell falls back to plain fit). `hysteresis-E-X`: the authored slide is whole only with E spare; an edit keeps that decision unless it must change, and a split slide rejoins only with X spare. For the stateful arms, jank and pair flips measure edits FROM the authored state. `packed-K`: today\'s builders, K members a page; components with their own split recipe keep their pacing, so their packed rows equal today\'s. `packed-fit`: the most a page that still fits and still splits. `hybrid`: the hysteresis-10-20 decision, packed-fit pages when it splits. `hybrid-sticky`: the same, and an edit keeps its members a page while that fits. `hybrid-sticky-20-30`: the sticky hybrid on the hysteresis-20-30 decision. `elastic`: whole when it fits, whole with the `compact` spacing when that fits, today\'s split otherwise (stateless; no type size changes). `rescue-20-30`: the hysteresis-20-30 decision, with tightened spacing only for a slide that would otherwise clip. `rescue-0-30`: the same on hysteresis-0-30, with no entry margin (the owner\'s pick, §11). The rescue sets each spacing token to 0.75 of the slide\'s own and skips components that exclude `compact`. The packed arms appear only at boxes that split (not 16:9).');
  lines.push('', chains.chainReport(rows));
  if (run.problems.length) lines.push('', '## Problems', '', ...run.problems.map((p) => `- ${p}`));
  return `${lines.join('\n')}\n`;
}

/** One JSON row a line: a full run's rows outgrow the longest string V8 can build (one
 *  JSON.stringify of them threw RangeError once the elastic arms were added). */
function writeRows(file, rows) {
  const fd = fs.openSync(file, 'w');
  try {
    for (const r of rows) fs.writeSync(fd, `${JSON.stringify(r)}\n`);
  } finally {
    fs.closeSync(fd);
  }
}

function readRows(file) {
  const rows = [];
  let rest = '';
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 24);
  // A chunk can end inside a multi-byte character; the decoder holds it for the next chunk.
  const dec = new StringDecoder('utf8');
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0; ) {
      const lines = (rest + dec.write(buf.subarray(0, n))).split('\n');
      rest = lines.pop();
      for (const l of lines) if (l) rows.push(JSON.parse(l));
    }
  } finally {
    fs.closeSync(fd);
  }
  rest += dec.end();
  if (rest) rows.push(JSON.parse(rest));
  return rows;
}

function applyRatchet(rows) {
  if (!RATCHET && !BLESS) return;
  // Every gallery x box x venue this run was asked to score: a cell with no rows is NOT SCORED,
  // never silently absent (ratchet.js).
  const expected = sources().flatMap((src) => SIZES.flatMap((size) => VENUES.map((venue) => [path.relative(ROOT, src), `${size}@${venue}`])));
  const now = ratchet.tally(rows.filter((r) => SIZES.includes(r.size) && VENUES.includes(r.venue)), expected);
  if (BLESS) {
    // Sorted, so a re-bless diffs only the counts that moved, never the order rows arrived in.
    fs.writeFileSync(BLESS, `${JSON.stringify(ratchet.sortBaseline(now), null, 2)}\n`);
    console.log(`fit ratchet: blessed ${Object.keys(now).length} sources into ${BLESS}`);
  }
  if (RATCHET) {
    // The baseline cells this run was asked for: a baseline source it never walked is NOT SCORED. A source the
    // other shard owns was not asked for (--shard), so it is out of scope, not missing.
    const walked = SHARD ? new Set(sources().map((s) => path.relative(ROOT, s))) : null;
    const inScope = (src, cell) => (!ONLY || src.includes(ONLY)) && (!walked || walked.has(src)) && SIZES.includes(cell.split('@')[0]) && VENUES.includes(cell.split('@')[1]);
    const result = ratchet.compare(JSON.parse(fs.readFileSync(RATCHET, 'utf8')), now, { inScope });
    console.log(ratchet.format(result));
    const code = ratchet.exitCode(result);
    if (code) process.exitCode = code;
  }
}

async function rearm() {
  const file = path.join(OUT, 'results.jsonl');
  const RENDERED = new Set(['structural', 'fit-greedy', 'fit-balanced', ...PACKS.map((k) => `packed-${k}`), ...FIT_PACKS.map((k) => `measured-${k}`)]);
  const rows = readRows(file).filter((r) => RENDERED.has(r.arm));
  addComputedArms(rows);
  writeRows(file, rows);
  const report = summarize(rows, { renders: 0, problems: ['rearmed from an earlier run: its render count, timings and problems are in that run\'s report'], renderS: 0, scoreS: 0, sources: new Set(rows.map((r) => r.src)).size });
  fs.writeFileSync(path.join(OUT, 'report.md'), report);
  console.log(report);
  applyRatchet(rows);
}

(REARM ? rearm() : main()).catch((e) => { console.error(e); process.exit(2); });
