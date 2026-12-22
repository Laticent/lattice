// Engine rendering benchmark — the owned lattice-engine, over time.
//
// Built on tinybench (the runner-agnostic benchmark framework that powers
// `vitest bench`): it handles warmup, sampling, and the statistics (mean, p99,
// relative margin of error) so we don't hand-roll timing. Both tiers drive the
// real lib/playground/index.js path the docs surfaces render through, against the
// SAME workloads.
//
// The jargon gallery (examples/gallery-jargon.md) is the baseline "normal"
// workload per the design brief; "stress" multiplies it to a large deck and
// "charts" exercises the chart bucket's runtime transform. This is a MEASUREMENT
// tool, not part of `npm test` (which must stay fast) — run on demand:
//
//   node test/benchmark/engine-bench.mjs            # render tiers
//   node test/benchmark/engine-bench.mjs --export   # + rasterize/export tier
//   node test/benchmark/engine-bench.mjs --diagrams # + Mermaid diagram-render tier
//   node test/benchmark/engine-bench.mjs --callouts # + picture-callouts placement tier
//   node test/benchmark/engine-bench.mjs --camera   # + slide camera tier (page sheet vs the slide's own)
//   node test/benchmark/engine-bench.mjs --json     # machine-readable dump
//   node test/benchmark/engine-bench.mjs --bless     # write the committed baseline
//   node test/benchmark/engine-bench.mjs --check     # compare vs baseline (variance-aware)
//
// The committed test/benchmark/baseline.json is the durable "before": its diff in
// a perf PR IS the permanent before→after record (HARD RULE #19). --check is
// variance-aware — it never fails inside the noise band, only on a real slowdown.
//
// Marp was retired in P4; the final engine-vs-marp comparison (the owned engine
// rendered 3–5× faster, dated) is recorded in
// engineering/decisions/2026-06-12-p4-regression-gate-retire-marp.md §A. This
// bench now tracks the engine's OWN speed over time — a perf-regression signal,
// not a vs-marp claim.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import { Bench } from 'tinybench';
import { migrateMetaSource } from '../../lib/authoring/meta-migrate.mjs';
import { META_KIT } from '../../lib/cli/migrate-meta.mjs';
import { slideClassValue } from '../../lib/core/class-entries.mjs';
import remoteRef from '../../lib/core/remote-ref.js';
import latticeEngine from '../../lib/engine/index.js';
import { engineThemes } from '../../lib/engine/test-seams.js';
import api from '../../lib/playground/index.js';

// THE MATH MODULE IS FOUND AT RUN TIME, THEN DESTRUCTURED WITH FALLBACKS — deliberately.
//
// `perf-nightly.yml` copies THIS FILE into a worktree of the BASE commit and runs it
// there (`cp test/benchmark/engine-bench.mjs /tmp/base/…`), so the harness must link
// against a tree whose math renderer predates these seams. A named ESM import
// of a CJS export that does not exist fails at LINK time — before any tier runs — so
// the base arm dies, `base-bench.json` is left empty, and the comparator reports
// "NOTHING WAS COMPARED" and files a spurious priority:high perf issue. Found by an
// independent checker; it would have gone red on the first nightly after merge.
//
// WHERE the renderer lives moved too (lib/engine/math.js → lib/plugins/math/math.render.js,
// engineering/decisions/2026-09-27-plugin-system.md), and a base worktree older than that
// move has only the old path — so no static import can name it. The newest path is tried
// first; a tree with neither falls through to the no-memo stubs below.
//
// The stats fallback returns `null` typesets rather than 0. A plausible-looking zero
// would read as "this tree re-typesets nothing" — the exact claim the tier exists to
// make — when the truth is that this tree has no memo to ask. The tier prints `n/a`
// for that case instead.
const requireHere = createRequire(import.meta.url);
function loadMathModule() {
  for (const rel of ['../../lib/plugins/math/math.render.js', '../../lib/engine/math.js']) {
    try {
      return requireHere(rel);
    } catch (_e) {
      /* not in this tree — try the older path */
    }
  }
  return {};
}
const mathModule = loadMathModule();

// The font settle the export injects (lib/core/font-settle.js), found at run time for the same reason as the math
// module: the nightly runs this file inside an older base tree. A tree without it waits on `document.fonts.ready`.
const SETTLE_FONTS_SRC = (() => {
  try {
    return requireHere('../../lib/core/font-settle.js').SETTLE_FONTS_SRC;
  } catch (_e) {
    return '(fonts) => fonts.ready';
  }
})();

const resetMathMemo = mathModule._resetMathMemo ?? (() => {});
const mathMemoStats = mathModule._mathMemoStats ?? (() => ({ entries: 0, bytes: 0, typesets: null }));
const HAS_MATH_MEMO = typeof mathModule._mathMemoStats === 'function';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// TWO TIERS, TWO FLAGS — because they differ by ~6x in cost and used to ride one flag.
//   --export  rasterize tier (screenshot every slide of each deck). ~2 min. Cheap enough to run
//             nightly on both arms of a head-vs-base compare.
//   --print   print re-place tier (rasterize + jsPDF assemble, 3 iterations over a 58-slide deck).
//             ~11 min per arm — on-demand only. Blessed rows live in baseline.printDatasets.
// They shared `--export` until 2026-08-03, and the cost of the pair is exactly why the nightly
// could not afford to pass it — so the export path shipped a coverage claim it did not have.
// Each flag lazily sets up its own puppeteer, so either may be passed alone.
const wantExport = process.argv.includes('--export');
const wantPrint = process.argv.includes('--print');
const wantDiagrams = process.argv.includes('--diagrams');
// --cli  whole-CLI render tier. The ONLY tier that spawns `lattice.js`, and so the
//        only one that can see the export path's `page.goto` waits, the auto-split re-navigation
//        loop, or node boot. (--diagrams also shells out, but to the Mermaid render worker, not
//        to the CLI; every other tier drives `api.render` / `page.setContent` in THIS process.)
//        That is why a change to the CLI's navigation strategy moved no number here at all — the
//        hole HARD RULE #19(c) says to close. ~25 s. Blessed into `cliDatasets`.
const wantCli = process.argv.includes('--cli');
// --sweep  fit-sweep tier (browser). The overflow/legibility probes run over laid-out
//          DOM, so neither the in-process render tier nor the whole-cycle export tier
//          can see them; this is the only thing that measures them. ~30s.
const wantSweep = process.argv.includes('--sweep');
// --callouts  picture-callouts placement tier (browser). The export page places a picture's callouts after layout and on
//             resize; only a real layout can count what that costs. ~10s. Blessed into `calloutDatasets`.
const wantCallouts = process.argv.includes('--callouts');
// --camera  slide camera tier (browser). The bytes of stylesheet each shot carries into its SVG, with the page's whole sheet
//           and with the slide's own rules (`sheet: 'slide'`, lib/core/slide-camera.mjs `slideCss`). ~40 s. Blessed into
//           `cameraDatasets`.
const wantCamera = process.argv.includes('--camera');
const asJson = process.argv.includes('--json');
// `--inline-runs N`: run the inline-span timer N times and keep, per row, the run with the median
// ratio. The nightly passes 5. One run has fat tails (a checker read 1.42 and 3.52 among 66 runs of
// unchanged code that otherwise sat in 2.55-2.86, about 3% of runs), and the nightly compares ONE
// figure per arm with no second pass, where `bench:check` re-runs a row that regressed. About 4 s a run.
const inlineRunsAt = process.argv.indexOf('--inline-runs');
const inlineRuns = inlineRunsAt > 0 ? Math.max(1, Number.parseInt(process.argv[inlineRunsAt + 1], 10) || 1) : 1;
const wantBless = process.argv.includes('--bless');
const wantCheck = process.argv.includes('--check');
const BASELINE = join(ROOT, 'test/benchmark/baseline.json');
const TOLERANCE_PCT = 12; // default variance band; effective band = max(this, baseline RME + current RME)

// Standalone engine for the HTML-only cost line.
const rawEngine = latticeEngine.createEngine();
// The calibration parser — stock markdown-it, no Lattice plugins, so nothing in
// `lib/` can move it.
const calibrationMd = new MarkdownIt();

const registered = new Set();
function registerTheme(palette) {
  for (const rel of ['dist/lattice.css', `themes/${palette}/${palette}.css`]) {
    if (registered.has(rel) || !existsSync(join(ROOT, rel))) continue;
    const css = readFileSync(join(ROOT, rel), 'utf8');
    api.addThemes([css]);
    rawEngine.addThemes([css]);
    registered.add(rel);
  }
}

// ── datasets ──────────────────────────────────────────────────────────────────
const jargon = readFileSync(join(ROOT, 'examples/gallery-jargon.md'), 'utf8');

// Stress = the jargon body repeated to a large deck, keeping one front-matter
// block (split on the `---` slide separators, not the front matter).
function stressDeck(times) {
  const fmEnd = jargon.indexOf('\n---\n', jargon.indexOf('---') + 3);
  return jargon.slice(0, fmEnd) + Array.from({ length: times }, () => jargon.slice(fmEnd)).join('\n');
}

function hubSpokeDeck(tieredCopies) {
  const gallery = readFileSync(join(ROOT, 'lib/plugins/chart-family/kinds/hub-spoke/hub-spoke.gallery.md'), 'utf8');
  // The slide's class through the engine's own reader: the gallery is written in `@meta` records since the meta sweep.
  const tiered = gallery.split('\n---\n').find((s) => { const w = slideClassValue(s).split(/\s+/); return w.includes('hub-spoke') && w.includes('tiered'); });
  if (!tiered) throw new Error('hub-spoke.gallery.md has no tiered slide — the hub-spoke dataset would measure the wrong thing');
  return gallery + Array.from({ length: tieredCopies }, () => `\n---\n${tiered}`).join('');
}

const datasets = [
  { name: 'normal (jargon)', src: jargon, theme: 'crepuscolo' },
  { name: 'charts', src: readFileSync(join(ROOT, 'lib/components/chart/chart.gallery.md'), 'utf8'), theme: 'indaco' },
  // The COMPONENT gallery (16 sections, all 8 variants), not the bucket survey
  // (2 sections) — the bucket holds one component, so the survey carries almost
  // no math. Math is the engine's most render-expensive substance by a wide
  // margin: measured on this deck, KaTeX accounts for ~90% of the render, and
  // ~60% of THAT is not typesetting but carrying the emitted markup through the
  // pipeline's whole-document passes (one matrix expands to ~13KB of HTML).
  // Without this row the two dominant costs of a math deck are invisible.
  { name: 'math', src: readFileSync(join(ROOT, 'lib/components/math/math/math.gallery.md'), 'utf8'), theme: 'indaco' },
  { name: 'stress (jargon x6)', src: stressDeck(6), theme: 'crepuscolo' },
  // hub-spoke's own path: the radial kernel (Trama's radialLayoutKernel), the text fit and
  // the label wrap run on every slide. The component gallery covers every variant once;
  // the tiered slide, the dearest solve (branches, then leaves around each), rides three
  // more times so it carries real weight in the row.
  { name: 'hub-spoke (gallery + tiered x3)', src: hubSpokeDeck(3), theme: 'indaco' },
  // A pasted slide of UNCLOSED raw HTML, the shape a hostile or broken deck brings: 8,000
  // `<div>` lines that never close make an 8,000-deep open-element stack in @laticent/ordito's
  // walk (docs/src/lib/ordito/tags.ts `walkStack`). The walk scanned that stack for each tag and
  // took 0.8 s here, 3.4 s at 16k (followups.d/3051-p9); it skips a scan whose target is not
  // open now. The row holds that path, which no gallery reaches.
  { name: 'unclosed html (div x8000)', src: `---\ntheme: indaco\n---\n\n# Pasted\n\n${'<div>\n'.repeat(8000)}`, theme: 'indaco' },
  // THE SLIDE-METADATA DOOR (engineering/decisions/2026-10-17-meta-record.md §1, §9 step 2): the same deck written with
  // records (`<!-- @meta{class=cards} -->`) instead of directive comments, so the pair says what the door
  // and the token expansion cost against the comments they replace. The claim is "no slower than comments, within the
  // variance band" (HARD RULE #19); the jargon row above is the comment arm, rendered from the same source.
  { name: 'records (jargon, every directive a record)', src: migrateMetaSource(jargon, { kit: META_KIT }).source, theme: 'crepuscolo' },
  // THE STUDIO'S DARK FIRST SLIDE (lib/engine/index.js "THE DARK TWIN"): the default deck in Cuoio dark, as the Studio's
  // focused preview renders it. The prepared row is served from the build-composed Cuoio sheet plus the dark rule, on an
  // engine with no theme registered; the composed row is what that render cost before, the sheet composed from
  // lattice.css, cuoio and cuoio-dark. Each carries its own engine and options, so neither touches the rows above.
  { name: 'preview: cuoio-dark, prepared sheet', src: jargon.replace(/^(theme|size):.*\n/gm, ''), theme: 'cuoio-dark', engine: 'prepared-dark' },
  { name: 'preview: cuoio-dark, composed', src: jargon.replace(/^(theme|size):.*\n/gm, ''), theme: 'cuoio-dark', engine: 'composed-dark' },
];

// The two engines the dark-preview pair renders on (datasets above): one with nothing registered, handed the sheet the
// docs build composes (docs/scripts/sync-playground-assets.mjs), and one with the three themes that sheet stands in for.
const DARK_THEMES = [['lattice', 'dist/lattice.css'], ['cuoio', 'dist/themes/cuoio-min.css'], ['cuoio-dark', 'dist/themes/cuoio-dark-min.css']].map(([name, rel]) => ({ name, css: readFileSync(join(ROOT, rel), 'utf8') }));
const darkEngines = {
  'prepared-dark': { engine: latticeEngine.createEngine(), opts: { preview: true, preparedPreviewCss: { css: (() => {
    const e = latticeEngine.createEngine();
    e.addThemes(DARK_THEMES.slice(0, 2));
    return e.render('# x\n', 'cuoio', { preview: true }).css;
  })() } } },
  'composed-dark': { engine: (() => { const e = latticeEngine.createEngine(); e.addThemes(DARK_THEMES); return e; })(), opts: { preview: true } },
};
/** The engine and options a dataset renders with: its own pair, or the shared engine with none. */
const renderOf = (d) => (d.engine ? darkEngines[d.engine] : { engine: rawEngine, opts: undefined });
// The datasets the BROWSER tiers (export, print) skip.
//
// `stress` because it is the same body six times — 348 slides of rasterize tells
// you nothing 58 slides did not, at six times the wall clock.
//
// `math` because those two tiers measure what CHROMIUM costs — a screenshot cycle
// and a PDF re-place — and math is not the differentiator there: its cost is
// engine-side typesetting and the markup that typesetting emits, which the render
// and edit tiers above measure directly and far more cheaply. Including it would
// add ~11 minutes to a `--print` bless to re-measure a number dominated by the
// rasterizer. If a math-specific EXPORT regression is ever suspected, deleting its
// name from this set is the whole change.
// `hub-spoke` for the same reason as math: its cost is the engine-side solve, which the
// render and edit tiers measure; the rasterizer would only add minutes to a print bless.
// `unclosed html` because its cost is the markup walk, an engine-side pass the render tier measures.
// The dark-preview pair because it measures one preview render path, not a deck the rasterizer would add to.
const EXCLUDED_FROM_BROWSER_TIERS = new Set(['stress (jargon x6)', 'math', 'hub-spoke (gallery + tiered x3)', 'unclosed html (div x8000)', 'preview: cuoio-dark, prepared sheet', 'preview: cuoio-dark, composed']);

// The edit tier's own exclusion, NAMED rather than a second `startsWith('stress')`
// scan. Two different mechanisms answering "which datasets does this tier skip?" in
// one file is how they drift: a future stress-shaped dataset would have been skipped
// by one and not the other, silently. `math` is deliberately NOT here — it is the
// dataset this tier exists for.
const EXCLUDED_FROM_EDIT_TIER = new Set(['stress (jargon x6)', 'preview: cuoio-dark, prepared sheet', 'preview: cuoio-dark, composed']);

for (const d of datasets) {
  if (!d.engine) registerTheme(d.theme);
  const { engine, opts } = renderOf(d);
  const out = engine.render(d.src, d.theme, opts);
  // The prepared row must be served from the sheet, or it times a declined render that composes nothing.
  if (opts?.preparedPreviewCss && !out.css.startsWith(opts.preparedPreviewCss.css)) throw new Error(`bench: ${d.name} was not served from the prepared sheet`);
  d.slides = (out.html.match(/<\/section>/g) || []).length;
}

// ── the fit-sweep tier's own datasets ────────────────────────────────────────
//
// The sweep's cost is driven by ONE thing above all: whether the content probe
// runs. `probeContentClipped` is a text-node walk with a Range rect per node,
// an order of magnitude dearer than the geometry probe, and it fires only on a
// slide where something clips. So a corpus of well-fitting decks measures the
// cheap half and reports a healthy number for a path that is only expensive when
// a deck is in trouble — which is exactly when an author is editing it, watching
// the ring, and generating the mutation bursts that used to re-run this scan
// every frame.
//
// `overflowing` is therefore a first-class dataset, not a curiosity: 40 slides
// deliberately over-stuffed so every one of them clips and every content walk
// runs. It is generated rather than committed because its only job is to be
// over-full — there is nothing to review in it, and a committed deck that must
// STAY broken is a deck someone eventually fixes.
/**
 * CLI-tier decks, chosen for what they make the EXPORT PATH do — not for size.
 *
 * The render performs one `page.goto` up front and one more when the structural split changes
 * the document. So the navigation count is a property of whether a deck splits: 1 or 2. Until
 * Fluid P0 the split and its run adornments each re-navigated, which these rows recorded as 3
 * and 4 navigations; one preprocessor now does both in one string pass
 * (engineering/decisions/2026-10-27-fluid-layout-library.md §12). The two splitting rows differ
 * in how much they split, not in how often they navigate.
 *
 * All three are deliberately MERMAID-FREE. `mmdc` is ~1.9s + ~1.1s per fence even after
 * #1677's batching, which on a diagram deck is most of the render — it would swamp the
 * navigation signal this tier exists to hold still.
 */
const cliDatasets = [
  // No split: initial navigation only.
  { name: 'cli · portrait-roadmap (1 nav)', deck: 'examples/portrait-roadmap.md' },
  // Splits: initial + one re-navigation after the split.
  { name: 'cli · auto-split (2 nav)', deck: 'examples/auto-split.md' },
  // Splits more slides, through the cover-paginate recipe: still initial + one.
  { name: 'cli · cover-paginate (2 nav)', deck: 'examples/cover-paginate.md' },
  // THE LOOK-SCRATCH ROW, and the only dataset anywhere in this file that reaches it.
  //
  // An image set that extracts standalone SVGs under a `--svg-background` differing from
  // the deck's diagram bake mode opens a SECOND page — a scratch document holding the
  // re-rendered Mermaid diagrams in the look's own scheme — and flattens the computed
  // colors out of it. Its `setContent` was the fourth and last navigation wait on this
  // path still on `networkidle0` after #1795 sized the other three, and it sits five
  // conditions deep: `.zip` output → `extractSvg` → a non-`inherit` `--svg-background`
  // → at least one Mermaid diagram → a bake mode that differs from the look. No PDF
  // dataset can reach it, which is exactly the #19(c) case, and is why `renderOnce`
  // above takes an output name and extra args at all.
  //
  // `--no-thumbnails` is not decoration: 8 extra rasters would be pure constant added
  // to a row whose signal is one scratch navigation.
  {
    name: 'cli · imageset look-scratch (svg re-bake)',
    deck: 'examples/mermaid-diagram-surface.md',
    out: 'out.zip',
    args: ['--svg-background', 'dark', '--no-thumbnails'],
  },
  // THE CAPTION-PROJECTION ROW, and the only dataset here that reaches it. `--captions`
  // parses the whole rendered document, sanitizes every slide section and projects each
  // to narration; until 2026-09-20 it did all three in jsdom, three windows per export,
  // one of them per slide. No other row passes the flag, so a regression on that path —
  // or a return to jsdom — would show up nowhere else in this file (HARD RULE #19(c)).
  // Mermaid-free like the three rows above, for the same reason: mmdc would swamp it.
  { name: 'cli · captions (deck projection)', deck: 'examples/read-along-captions.md', args: ['--captions'] },
  // THE COLD-ENGINE ROWS, and the only place node boot + loading the engine is timed with no browser
  // after it. Every CLI one-shot pays this before Chrome starts, and the warm render tier above cannot
  // see it (it imports the engine once). The code plugin cut it by loading highlight.js per language
  // instead of all 192 grammars at require time (engineering/decisions/2026-10-15-code-plugin.md), so
  // there are two decks: one with no fence, which loads no grammar at all, and one with six
  // languages. HARD RULE #19(c). The workload signal is the slide count the render returns.
  { name: 'cli · cold engine, no fences (no browser)', deck: 'examples/portrait-roadmap.md', cold: true },
  { name: 'cli · cold engine, six languages (no browser)', deck: 'examples/code-plugin.md', cold: true },
  // THE EXPORT-TO-MARP ROW, and the only place a Marp bundle is timed. The bundle ships the engine sheet prepared for Marp
  // and the fonts it asks for; reading the 1.2 MB sheet for those on the CSS tokenizer cost about 200 ms an export until
  // the build did it once (tools/build-marp-sheet.js, #3596 D5). HARD RULE #19(c). No browser: the bundle is files. The
  // workload signal is the bundle's file count.
  { name: 'cli · export to Marp (portrait-roadmap)', deck: 'examples/portrait-roadmap.md', marp: true },
];

// A fresh Node process: load the engine and the palette, render the deck once, print its slide count.
const COLD_ENGINE = [
  "const fs = require('node:fs');",
  "const engine = require('./lib/engine/index.js').createEngine();",
  "for (const f of ['dist/lattice.css', 'themes/indaco/indaco.css']) engine.addThemes([fs.readFileSync(f, 'utf8')]);",
  "const html = engine.render(fs.readFileSync(process.argv[1], 'utf8'), 'indaco').html;",
  "process.stdout.write(String((html.match(/<\\/section>/g) || []).length));",
].join('\n');

function overflowingDeck(slides) {
  const body = Array.from({ length: 14 }, (_, j) =>
    `- Item ${j} title\n  - ${'A reasonably long body sentence that will push this slide well past its frame. '.repeat(3)}`).join('\n');
  const one = (i) => `<!-- @meta{layout=checklist} -->\n\n# Slide ${i} with a fairly long headline that keeps going\n\n${body}`;
  return `---\nmarp: true\ntheme: indaco\nform: on\n---\n\n`
    + Array.from({ length: slides }, (_, i) => one(i)).join('\n\n---\n\n') + '\n';
}

const sweepDatasets = [
  { name: 'normal (jargon)', src: jargon, theme: 'crepuscolo' },
  { name: 'charts', src: readFileSync(join(ROOT, 'lib/components/chart/chart.gallery.md'), 'utf8'), theme: 'indaco' },
  { name: 'overflowing (x40)', src: overflowingDeck(40), theme: 'indaco' },
];
for (const d of sweepDatasets) registerTheme(d.theme);

const mean = (task) => task.result.latency.mean; // ms

// ── the CALIBRATION probe ────────────────────────────────────────────────────
//
// The committed baseline used to hold ABSOLUTE milliseconds from whatever machine
// last blessed it, and `bench:check` compared against them directly. Run anywhere
// slower — the cloud sandbox, a loaded laptop, a CI runner — and every dataset read
// as a ~20% regression on a clean tree (#1382). A ratchet that is red by default is
// a ratchet nobody can use: the next person either re-blesses on their own hardware
// (moving the baseline to a number the NEXT person cannot match either) or learns to
// ignore it.
//
// Every run therefore times a fixed probe, and each dataset is ALSO recorded as an
// INDEX (dataset ms ÷ probe ms) — a figure that means roughly the same thing on any
// machine, so the committed file's diff reads as a trend rather than as a record of
// whose laptop ran it.
//
// THE PROBE IS NOT OUR CODE, and that is the design constraint. Normalizing against
// one of our own renders would make an engine-wide optimization invisible — numerator
// and denominator would both fall and the index would not move. It is UPSTREAM
// markdown-it parsing a fixed synthetic document: the dominant cost class of what is
// being measured (regex, string allocation, GC), so it tracks machine speed for this
// workload, while nothing in `lib/` can shift it.
//
// WHAT THE INDEX DOES NOT DO, measured rather than assumed. It corrects for CLOCK
// SPEED, not for CONTENTION. Re-running this check on the blessing machine under six
// spinners on four cores moved the probe +38% and the indices +26/+48/+49% — the
// correction is partial, because a 5ms parse and a 150ms render are not scheduled or
// GC'd alike. And on a QUIET re-run the probe's own ±3% noise moved the indices more
// than the milliseconds moved. So the index is the cross-machine READING; it is not
// what the gate asserts on. `checkBaseline` gates on absolute ms and only when the
// fingerprint says it is comparing like with like — see there.
//
// A markdown-it VERSION BUMP re-scales every index and will read as drift. That is
// correct rather than a flaw, and the response is a re-bless justified in the PR.
const CALIBRATION = 'calibration (markdown-it)';
const CALIBRATION_DOC = Array.from({ length: 200 }, (_, i) => [
  `## Heading ${i}`,
  '',
  `Some **bold** and _emphasised_ prose with \`inline code\` and a [link](https://example.test/${i}).`,
  '',
  `- item ${i} a`,
  `- item ${i} b`,
  '',
  '| a | b |',
  '|---|---|',
  `| ${i} | ${i * 2} |`,
  '',
].join('\n')).join('\n');

// ── render tier ───────────────────────────────────────────────────────────────
async function renderTier() {
  const main = new Bench({ name: 'render', warmup: true, time: 1500, iterations: 8 });
  // The machine-speed probe, timed by the SAME harness under the same warmup and
  // sampling as the datasets — a probe measured differently is not a denominator.
  main.add(CALIBRATION, () => calibrationMd.parse(CALIBRATION_DOC, {}));
  for (const d of datasets) {
    // Clear the per-(theme,size) CSS memo before each timed render so this tier
    // measures the TRUE COLD per-render cost — what a CLI/export one-shot pays, and
    // what a compose regression would surface in. The cache is an INTERACTIVE
    // optimization (repeated renders of the same theme in the live preview); its win
    // is measured browser-side by `npm run perf:frame`, not here, where a warm loop
    // would otherwise report cache-hit speed and hide any cold-compose regression.
    const { engine, opts } = renderOf(d);
    main.add(d.name, () => {
      engineThemes(engine)._cssCache.clear();
      // The math typeset memo (lib/plugins/math/math.render.js) is cleared for the SAME reason
      // and it matters most on the `math` row: leaving it warm would report
      // cache-hit speed on ~90% of that deck's cost and hide any cold regression
      // in KaTeX or in the markup the pipeline carries. Its warm win is the
      // subject of the EDIT tier below, which is where it belongs.
      resetMathMemo();
      return engine.render(d.src, d.theme, opts);
    });
  }
  await main.run();
  console.log('\n=== RENDER · full path (markdown → HTML+CSS) ===');
  console.table(main.table());

  // Interpreted summary: ms + slide throughput.
  const calibration = mean(main.getTask(CALIBRATION));
  console.log('\n=== SUMMARY ===');
  console.log(`calibration probe: ${calibration.toFixed(2)}ms (markdown-it, ${CALIBRATION_DOC.split('\n').length} lines) — the index divisor`);
  console.log(`${'dataset'.padEnd(20)}${'slides'.padStart(7)}${'ms'.padStart(10)}${'index'.padStart(9)}${'slides/s'.padStart(11)}`);
  const summary = [];
  for (const d of datasets) {
    const task = main.getTask(d.name);
    const l = mean(task);
    console.log(
      `${d.name.padEnd(20)}${String(d.slides).padStart(7)}${l.toFixed(1).padStart(10)}${(l / calibration).toFixed(2).padStart(9)}${String(Math.round((d.slides / l) * 1000)).padStart(11)}`,
    );
    summary.push({
      dataset: d.name,
      slides: d.slides,
      ms: l,
      // The MACHINE-RELATIVE figure `--check` actually compares. `ms` rides along
      // for the human reading the baseline diff.
      index: l / calibration,
      slidesPerSec: Math.round((d.slides / l) * 1000),
      rmePct: task.result.latency.rme,
    });
  }
  return { main: main.table(), summary, calibration, calibrationRmePct: main.getTask(CALIBRATION).result.latency.rme };
}

// ── edit tier ─────────────────────────────────────────────────────────────────
//
// WHAT AN AUTHOR PAYS PER KEYSTROKE, which the render tier deliberately cannot
// say. That tier clears every cache to measure a cold one-shot (a CLI export);
// this one measures the opposite regime — the warm re-render the Studio runs on
// every character typed — because they are different costs with different fixes
// and the same deck can improve in one while regressing in the other.
//
// IT GATES ON WORK, NOT ON TIME. `typesets` counts real `katex.renderToString`
// calls per keystroke; it is an integer, identical on every machine, and it
// answers the question that actually matters ("does a keystroke re-typeset math
// that did not change?") without a wall-clock band that would be flaky in the
// merge train. `ms` rides along for the human reading the diff, and is REPORTED
// rather than gated for the same reason the browser tiers' timings are. That is
// the shape `docs/src/lib/preview-work-budget.test.ts` argues for: "the
// regression is not fundamentally a TIME — it is an amount of WORK".
//
// TWO INTERACTIONS, because they fail differently. A SINGLE character is the
// steady state and should re-typeset nothing. A BURST is the case the frame
// scheduler exists to coalesce and the one no harness in this repo measured —
// every existing typing bench (`docs/scripts/frame-bench.mjs`,
// `docs/e2e/studio-preview-perf.spec.ts`) inserts a 700ms settle between keys,
// which is precisely the case coalescing already handles.
//
// `stress` is excluded (it is the same body six times, so its edit behavior is
// `normal`'s), and `normal (jargon)` is kept as the CONTRAST row: a deck with no
// math should show `typesets: 0` and is what makes the math row legible.
const EDIT_BURST = 12;

// THE STUDIO'S BOUNDARY READERS, per keystroke (engineering/decisions/2026-10-22-segno-deck-pipeline.md §The Studio's
// readers derive, not parse). Two of them run on every keystroke beside the outline: the lint's comment scan
// (`scanMetaSource`, which reads `chunkBoundaryLines` of the editor's body) and the preview's `editorSample`, which
// StudioShell rebuilds from trimmed chunks. `parses` counts deck models built FROM NOTHING (`deckModelStats.full`)
// per keystroke, a work count like `typesets`: 2 when each missed the boundary memo and parsed, 0 since a miss derives
// from the nearest held model (`deriveFromNearest`, installed here and in the editors by docs/src/lib/deck-outline/deck-outline.ts; the
// browser's lint core keeps its own reader without it, by the owner's decision of 2026-11-06). Loaded at run time, so a base tree without these modules prints `n/a`, not a crash.
async function studioBoundaryReaders() {
  try {
    const [sb, ms, segno] = await Promise.all([import('../../lib/core/slide-boundaries.mjs'), import('../../lib/core/meta-scan.mjs'), import('@laticent/segno-languages/markdown')]);
    // The memo's deriver (absent in a tree that predates it).
    const dm = await import('../../lib/core/deck-model.mjs');
    if (dm.deriveFromNearest && sb.setBoundaryDeriver) sb.setBoundaryDeriver(dm.deriveFromNearest);
    if (!segno.deckModelStats || !sb.splitSlideChunks || !sb.resetBoundaryMemo) return null;
    // The class editor's per-slide read (`readClassDirective` → `readMetaField` → `commentBlocks`), which the Studio
    // runs for every slide on every keystroke (absent in a tree that predates it).
    const mr = await import('../../lib/core/meta-record.mjs');
    // The drawer's read since record note step 3: `readMetaField`, which on a record slide reads the record it edits.
    const me = await import('../../lib/core/meta-edit.mjs').catch(() => null);
    return { sb, scanMetaSource: ms.scanMetaSource, commentBlocks: mr.commentBlocks ?? null, readMetaField: me?.readMetaField ?? null, stats: segno.deckModelStats };
  } catch {
    return null;
  }
}
function boundaryKeystrokes(readers, src) {
  if (!readers) return { parses: null, deckParses: null, extraLines: null, ms: null, metaMs: null, drawerMs: null };
  const { sb, scanMetaSource, commentBlocks, readMetaField, stats } = readers;
  const classReads = (t) => {
    if (!commentBlocks) return;
    for (const c of sb.splitSlideChunks(t.slice(sb.frontMatterBlockOf(t).length)).chunks) commentBlocks(c);
  };
  const sampleOf = (t) => {
    const fm = sb.frontMatterBlockOf(t);
    return fm + sb.splitSlideChunks(t.slice(fm.length)).chunks.map((c) => c.trim()).join('\n\n---\n\n');
  };
  sb.resetBoundaryMemo();
  let text = src;
  scanMetaSource(text);
  sb.slideBoundaries(sampleOf(text));
  classReads(text);
  const before = stats.full;
  const decksBefore = stats.fullDecks ?? 0;
  const chunksOf = (t) => sb.splitSlideChunks(t.slice(sb.frontMatterBlockOf(t).length)).chunks;
  let extra = 0;
  const times = [];
  const N = 10;
  for (let i = 0; i < N; i++) {
    // A character typed at the end of a line in the deck's middle slide, as an author types.
    const at = text.indexOf('\n', Math.floor(text.length / 2));
    const was = chunksOf(text);
    text = at < 0 ? `${text}x` : `${text.slice(0, at)}x${text.slice(at)}`;
    // The lines of the slide the keystroke changed: what a parse of that slide alone has to read.
    const now = chunksOf(text);
    const k = now.findIndex((c, j) => c !== was[j]);
    const slideLines = k < 0 ? 0 : now[k].split('\n').length - (now[k].endsWith('\n') ? 1 : 0);
    const linesAt = stats.fullLines ?? 0;
    const sample = sampleOf(text);
    const t = process.hrtime.bigint();
    scanMetaSource(text);
    sb.slideBoundaries(sample);
    classReads(text);
    times.push(Number(process.hrtime.bigint() - t) / 1e6);
    // Lines parsed from nothing this keystroke past the edited slide's own (none when nothing was parsed).
    extra += Math.max(0, (stats.fullLines ?? 0) - linesAt - slideLines);
  }
  times.sort((a, b) => a - b);
  const parses = round2((stats.full - before) / N);
  // `deckParses`: parses from nothing of a text holding more than one slide. `extraLines`: lines those parses read past the
  // edited slide's own, per keystroke; 0 means every parse from nothing read only the slide the keystroke changed.
  const deckParses = stats.fullDecks === undefined ? null : round2((stats.fullDecks - decksBefore) / N);
  const extraLines = stats.fullLines === undefined ? null : round2(extra / N);
  // THE RECORD NOTE'S KEYSTROKE BENCH (step 3): the two slide-metadata reads on their own, after the work-counted loop
  // above so they move no `parses`. `metaMs`: `scanMetaSource` over the whole deck, the linter's per-keystroke scan.
  // `drawerMs`: the drawer's `readMetaField(chunk, 'class')` on every slide, which on a record slide reads and parses
  // the record it would edit. Commentary, like every `ms` here: `checkBaseline` never compares them.
  const meta = [];
  const drawer = [];
  for (let i = 0; i < N; i++) {
    const at = text.indexOf('\n', Math.floor(text.length / 2));
    text = at < 0 ? `${text}y` : `${text.slice(0, at)}y${text.slice(at)}`;
    const t0 = process.hrtime.bigint();
    scanMetaSource(text);
    meta.push(Number(process.hrtime.bigint() - t0) / 1e6);
    if (!readMetaField) continue;
    const chunks = sb.splitSlideChunks(text.slice(sb.frontMatterBlockOf(text).length)).chunks;
    const t1 = process.hrtime.bigint();
    for (const c of chunks) readMetaField(c, 'class');
    drawer.push(Number(process.hrtime.bigint() - t1) / 1e6);
  }
  const median = (a) => (a.length ? a.sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
  return { parses, deckParses, extraLines, ms: times[Math.floor(N / 2)], metaMs: median(meta), drawerMs: median(drawer) };
}

async function editTier() {
  const readers = await studioBoundaryReaders();
  const summary = [];
  for (const d of datasets.filter((x) => !EXCLUDED_FROM_EDIT_TIER.has(x.name))) {
    // Prime exactly as an author's session is primed: the deck has been rendered
    // once, so the CSS memo and the math memo hold this deck's entries. Measuring
    // from cold here would re-measure the render tier under another name.
    rawEngine.render(d.src, d.theme);

    // A distinct trailing character per iteration, so no whole-document memo
    // anywhere can hit and every iteration is a genuine re-parse. The edit is an
    // append rather than a mid-document splice because it must be deterministic;
    // the engine re-parses and re-renders the whole document either way, so the
    // work measured is the same.
    const single = [];
    const scans = [];
    let singleTypesets = 0;
    for (let i = 0; i < 15; i++) {
      const src = `${d.src}\n<!-- ${'e'.repeat(i + 1)} -->`;
      const before = mathMemoStats().typesets;
      const t = process.hrtime.bigint();
      rawEngine.render(src, d.theme);
      single.push(Number(process.hrtime.bigint() - t) / 1e6);
      // The Playground's other per-render cost: `renderDeck` scans the theme sheet for remote
      // references (docs/src/playground/deck-render.js `webRefsInCss`). The sheet is the one the
      // Playground hands it (`api.render`'s `css`, rebuilt as a new string each render), so a
      // scan that is not memoized pays full price here on every key.
      const sheet = api.render(src, d.theme).css;
      const ts = process.hrtime.bigint();
      remoteRef.webRefsInCss(sheet);
      scans.push(Number(process.hrtime.bigint() - ts) / 1e6);
      if (i >= 5 && HAS_MATH_MEMO) singleTypesets += mathMemoStats().typesets - before; // skip warmup
    }
    single.sort((a, b) => a - b);
    const singleMs = single[Math.floor(single.length / 2)];
    scans.sort((a, b) => a - b);
    const scanMs = scans[Math.floor(scans.length / 2)];
    const typesetsPerKey = HAS_MATH_MEMO ? singleTypesets / 10 : null;

    // A burst: EDIT_BURST successive edits with no settle between them, the way a
    // fast typist arrives. Reported as a total, because that is the stall.
    const burstBefore = mathMemoStats().typesets;
    const tb = process.hrtime.bigint();
    for (let i = 0; i < EDIT_BURST; i++) rawEngine.render(`${d.src}\n<!-- b${'x'.repeat(i + 1)} -->`, d.theme);
    const burstMs = Number(process.hrtime.bigint() - tb) / 1e6;
    const burstTypesets = HAS_MATH_MEMO ? mathMemoStats().typesets - burstBefore : null;

    const studio = boundaryKeystrokes(readers, d.src);

    summary.push({
      dataset: `edit \u00b7 ${d.name}`,
      slides: d.slides,
      typesets: typesetsPerKey === null ? null : round2(typesetsPerKey),
      ms: singleMs,
      scanMs,
      burstMs,
      burstTypesets,
      parses: studio.parses,
      deckParses: studio.deckParses,
      extraLines: studio.extraLines,
      parseMs: studio.ms,
      metaMs: studio.metaMs,
      drawerMs: studio.drawerMs,
    });
  }

  console.log('\n=== EDIT \u00b7 warm re-render per keystroke ===');
  console.log(`${'dataset'.padEnd(28)}${'ms/key'.padStart(9)}${'scan ms/key'.padStart(13)}${'typesets/key'.padStart(14)}${`burst ${EDIT_BURST} ms`.padStart(13)}${'burst typesets'.padStart(16)}${'parses/key'.padStart(12)}${'bounds ms/key'.padStart(15)}${'meta ms/key'.padStart(13)}${'drawer ms/key'.padStart(15)}${'deck parses/key'.padStart(17)}${'extra lines/key'.padStart(17)}`);
  for (const r of summary) {
    const tps = r.typesets === null ? 'n/a' : r.typesets.toFixed(1);
    const burst = r.burstTypesets === null ? 'n/a' : String(r.burstTypesets);
    const parses = r.parses === null ? 'n/a' : r.parses.toFixed(1);
    const pms = r.parseMs === null ? 'n/a' : r.parseMs.toFixed(2);
    const mms = r.metaMs == null ? 'n/a' : r.metaMs.toFixed(2);
    const dms = r.drawerMs == null ? 'n/a' : r.drawerMs.toFixed(2);
    console.log(
      `${r.dataset.padEnd(28)}${r.ms.toFixed(2).padStart(9)}${r.scanMs.toFixed(2).padStart(13)}${tps.padStart(14)}${r.burstMs.toFixed(1).padStart(13)}${burst.padStart(16)}${parses.padStart(12)}${pms.padStart(15)}${mms.padStart(13)}${dms.padStart(15)}${(r.deckParses == null ? 'n/a' : r.deckParses.toFixed(1)).padStart(17)}${(r.extraLines == null ? 'n/a' : r.extraLines.toFixed(1)).padStart(17)}`,
    );
  }
  return { summary };
}

// ── PICTURE CALLOUTS TIER (lazy puppeteer) ──────────────────────────────────
//
// The export page places a picture's callouts once its fonts are ready, and again on a resize
// (lib/transformers/picture-callouts-place.js, embedded by lattice.js). Each label's size and each
// panel's box come from layout, so a read after a write costs a layout flush. This tier renders
// examples/image-callouts.md through the CLI, opens it at 1440x900, and counts the flushes of one
// page pass (`placeAll`) and of the same lists placed one at a time, the shape before the pass
// was phased (test/helpers/picture-callouts-flushes.js). The second row is re-measured in the
// same run, so the gap is the phasing's share (HARD RULE #19).
//
// IT GATES ON WORK COUNTS, like the flowchart tier: `flushes` is an integer a machine cannot
// move. `ms` (the median of 21 passes) is commentary.
async function calloutsTier() {
  const deck = join(ROOT, 'examples/image-callouts.md');
  if (!existsSync(deck)) return { summary: [] };
  const { default: puppeteer } = await import('puppeteer');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { PICTURE_CALLOUTS_FLUSHES_SRC } = createRequire(import.meta.url)('../helpers/picture-callouts-flushes.js');
  const tmp = mkdtempSync(join(os.tmpdir(), 'lat-bench-callouts-'));
  const out = join(tmp, 'deck.html');
  execFileSync(process.execPath, [join(ROOT, 'lattice.js'), deck, out, '--quiet'], { cwd: ROOT, stdio: 'ignore' });
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const summary = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(`file://${out}`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => document.querySelectorAll('ol.picture-callouts[data-placed]').length === document.querySelectorAll('ol.picture-callouts').length);
    const lists = await page.evaluate(() => document.querySelectorAll('ol.picture-callouts').length);
    const ms = (how) => page.evaluate((h) => {
      const P = globalThis.__latticePictureCallouts;
      const ls = [...document.querySelectorAll('ol.picture-callouts')];
      const t = [];
      for (let i = 0; i < 22; i++) {
        const t0 = performance.now();
        if (h === 'all') P.placeAll(document);
        else for (const l of ls) P.placeList(l);
        if (i) t.push(performance.now() - t0); // the first is the warm-up
      }
      t.sort((a, b) => a - b);
      return t[Math.floor(t.length / 2)];
    }, how);
    for (const [how, dataset] of [['all', `picture callouts · demo deck page (${lists} lists)`], ['each', 'picture callouts · same lists, one at a time']]) {
      const flushes = await page.evaluate(`(${PICTURE_CALLOUTS_FLUSHES_SRC})(${JSON.stringify(how)})`);
      summary.push({ dataset, lists, flushes, ms: await ms(how) });
    }
  } finally {
    await browser.close();
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log('\n=== PICTURE CALLOUTS · layout flushes per placement pass (demo deck, 1440x900) ===');
  console.log(`${'dataset'.padEnd(52)}${'lists'.padStart(6)}${'flushes'.padStart(9)}${'ms'.padStart(9)}`);
  for (const r of summary) console.log(`${r.dataset.padEnd(52)}${String(r.lists).padStart(6)}${String(r.flushes).padStart(9)}${r.ms.toFixed(2).padStart(9)}`);
  return { summary };
}

// ── SLIDE CAMERA TIER (lazy puppeteer) ──────────────────────────────────────
//
// The slide camera (lib/core/slide-camera.mjs) carries a stylesheet into every shot's SVG, and the browser encodes and parses
// it again for each one. With `sheet: 'page'` it is the page's whole sheet; with `sheet: 'slide'` only the rules that can
// reach the slide (`slideCss`). This tier renders the data-viz gallery through the CLI, takes every slide both ways and
// records the SVG bytes of each shot (read off the blob the camera encodes) and the median ms. Both rows are measured in the
// same run, so the gap is the slide sheet's share (HARD RULE #19).
//
// Twice: as the CLI page inlines its sheet, and with that sheet moved into a `blob:` <link>, as a Studio frame links the
// engine's, so the camera reads it through the CSSOM there too (`linkedSheetText`, read once per sheet).
//
// IT GATES ON BYTES, a work count a machine cannot move: more KB for the same slides is a regression. `ms` is commentary. On
// this CLI page the rules are about 330 KB and the faces are filtered either way, so the ms barely move. A Studio frame links
// the whole engine (about 1.5 MB of rules); there a map poster took 172 to 180 ms with the page sheet and 35 to 43 ms with
// the slide's (docs e2e long-task probe, PR #4067).
async function cameraTier() {
  const deck = join(ROOT, 'examples/data-viz-gallery.md');
  const bundle = join(ROOT, 'dist/lattice-pdf-compose-min.js');
  if (!existsSync(deck) || !existsSync(bundle)) return { summary: [] };
  const { default: puppeteer } = await import('puppeteer');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const tmp = mkdtempSync(join(os.tmpdir(), 'lat-bench-camera-'));
  const out = join(tmp, 'deck.html');
  execFileSync(process.execPath, [join(ROOT, 'lattice.js'), deck, out, '--quiet'], { cwd: ROOT, stdio: 'ignore' });
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--allow-file-access-from-files'] });
  const summary = [];
  try {
   for (const linked of [false, true]) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    // The CLI page's own CSP refuses a `blob:` stylesheet; a Studio frame's allows it. Bypassed for the linked arm only.
    if (linked) await page.setBypassCSP(true);
    await page.goto(`file://${out}`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    // THE LINKED ARM: the page's head <style> text moved into one `blob:` <link>, the way a Studio frame links the engine sheet,
    // so the camera reads it through the CSSOM (`linkedSheetText`) as it does in the Studio.
    if (linked) {
      await page.evaluate(async () => {
        const styles = [...document.head.querySelectorAll('style')];
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = URL.createObjectURL(new Blob([styles.map((st) => st.textContent).join('\n')], { type: 'text/css' }));
        const loaded = new Promise((r, j) => {
          link.onload = r;
          link.onerror = () => j(new Error('the linked sheet did not load'));
        });
        document.head.append(link);
        await loaded;
        for (const st of styles) st.remove();
        await document.fonts.ready;
      });
    }
    await page.addScriptTag({ content: readFileSync(bundle, 'utf8') });
    for (const sheet of ['page', 'slide']) {
      const row = await page.evaluate(async (sheet) => {
        let bytes = 0;
        const read = FileReader.prototype.readAsDataURL;
        FileReader.prototype.readAsDataURL = function (blob) {
          if (blob.type === 'image/svg+xml') bytes += blob.size;
          return read.call(this, blob);
        };
        const slides = [...document.querySelectorAll('section[data-lattice-slide]')];
        const ms = [];
        // One warm-up shot first: the first shot of each sheet reads the page source and builds its rule tree.
        await globalThis.LatticePdfCompose.captureSlideCanvas(slides[0], { scale: 0.25, sheet });
        bytes = 0;
        for (const el of slides) {
          const t0 = performance.now();
          const c = await globalThis.LatticePdfCompose.captureSlideCanvas(el, { scale: 0.25, sheet });
          ms.push(performance.now() - t0);
          c.width = 0;
        }
        FileReader.prototype.readAsDataURL = read;
        ms.sort((a, b) => a - b);
        return { slides: slides.length, kb: Math.round(bytes / 1024), ms: ms[Math.floor(ms.length / 2)] };
      }, sheet);
      summary.push({ dataset: `slide camera · data-viz gallery, ${linked ? 'linked, ' : ''}${sheet} sheet`, ...row });
    }
    await page.close();
   }
  } finally {
    await browser.close();
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log('\n=== SLIDE CAMERA · stylesheet carried per shot (data-viz gallery, CLI page) ===');
  console.log(`${'dataset'.padEnd(52)}${'slides'.padStart(7)}${'SVG KB'.padStart(9)}${'ms'.padStart(9)}`);
  for (const r of summary) console.log(`${r.dataset.padEnd(52)}${String(r.slides).padStart(7)}${String(r.kb).padStart(9)}${r.ms.toFixed(1).padStart(9)}`);
  return { summary };
}

// ── GRAPH LAYOUT TIER (the flowchart and the state chart) ───────────────────
//
// (Its rows bless under `flowchartDatasets`, the key it had when it held one chart.)
// The flowchart's browser pass calls Trama's `graphLayoutKernel().layout()` for every chart
// once the page's fonts have loaded (or at a 2 s deadline), once per round of the fit and
// type-floor fixed point, and again on a resize. This tier replays the exact calls one cold
// Chromium load of examples/flowchart.md made (test/benchmark/fixtures/
// flowchart-deck-layouts.json), fit rounds included, through a fresh kernel, the way a
// page does, and a second
// time with a fresh kernel per call, which is the shape before the kernel cached its
// results: the gap between the two rows is the cache's share, re-measured in the same
// run on the same machine (HARD RULE #19).
//
// IT GATES ON WORK COUNTS, like the edit tier: `routed` (full layouts the solver ran),
// `bounded` (dagre-only passes that ruled a direction out) and `hits` (calls answered
// from the cache) are integers a machine cannot move. `ms` is commentary. A tree whose
// kernel predates the counters, or has no fixture, reports NOT COMPARABLE.
async function flowchartTier() {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  // Trama's built kernel (the graph-chart library), or, on a tree from before Trama, the
  // kernel's old home in the chart family, so a base arm cut from an older main still runs.
  const kernelPath = [
    join(ROOT, 'docs/src/lib/trama/dist/index.mjs'),
    join(ROOT, 'lib/plugins/chart-family/shared/graph-layout.js'),
  ].find((p) => existsSync(p));
  if (!kernelPath) return { summary: [] };
  req(join(ROOT, 'lib/core/dagre-layout.js'));
  const dagre = globalThis.__latticeDagre;
  const { graphLayoutKernel } = req(kernelPath);
  if (!graphLayoutKernel().stats) {
    console.log('\n=== GRAPH LAYOUT \u00b7 not comparable (this kernel has no work counters) ===');
    return { summary: [] };
  }
  // BOTH graph charts, since state chart v2: the state chart's rows replay one Chromium render
  // of examples/state-chart-stress.md (14 machines, grid and dagre candidates both). A tree
  // without a fixture (a base arm from before v2) reports only the charts it has.
  const FIXTURES = [
    { file: 'flowchart-deck-layouts.json', page: 'flowchart \u00b7 demo deck page', fresh: 'flowchart \u00b7 same calls, no cache' },
    { file: 'state-chart-deck-layouts.json', page: 'state chart \u00b7 stress deck page', fresh: 'state chart \u00b7 same calls, no cache' },
  ];
  const time = (f, n) => {
    f(); // warm
    const ms = [];
    let st = null;
    for (let i = 0; i < n; i++) {
      const t0 = process.hrtime.bigint();
      st = f();
      ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    ms.sort((a, b) => a - b);
    return { ms: ms[Math.floor(ms.length / 2)], st };
  };
  const summary = [];
  for (const fx of FIXTURES) {
    const fixture = join(ROOT, 'test/benchmark/fixtures', fx.file);
    if (!existsSync(fixture)) continue;
    const { calls } = JSON.parse(readFileSync(fixture, 'utf8'));
    const page = () => {
      const k = graphLayoutKernel();
      for (const c of calls) k.layout(c.model, c.sizes, c.opts, dagre);
      return k.stats;
    };
    const eachFresh = () => {
      const t = { calls: 0, hits: 0, routed: 0, bounded: 0, evals: 0, capped: 0 };
      for (const c of calls) {
        const k = graphLayoutKernel();
        k.layout(c.model, c.sizes, c.opts, dagre);
        for (const x of Object.keys(t)) t[x] += k.stats[x] || 0;
      }
      return t;
    };
    const a = time(page, 5);
    const b = time(eachFresh, 3);
    summary.push(
      { dataset: `${fx.page} (${calls.length} calls)`, slides: calls.length, ...a.st, ms: a.ms },
      { dataset: fx.fresh, slides: calls.length, ...b.st, ms: b.ms },
    );
  }
  console.log('\n=== GRAPH LAYOUT \u00b7 each chart deck\'s browser calls, replayed ===');
  // `evals` (the router's candidate evaluations) and `capped` (routings past its work
  // budget) are commentary: a tree whose kernel predates them prints a dash.
  const n = (v) => (v == null ? '\u2014' : String(v));
  console.log(`${'dataset'.padEnd(40)}${'ms'.padStart(9)}${'routed'.padStart(8)}${'bounded'.padStart(9)}${'hits'.padStart(6)}${'evals'.padStart(9)}${'capped'.padStart(8)}`);
  for (const r of summary) console.log(`${r.dataset.padEnd(40)}${r.ms.toFixed(1).padStart(9)}${String(r.routed).padStart(8)}${String(r.bounded).padStart(9)}${String(r.hits).padStart(6)}${n(r.evals).padStart(9)}${n(r.capped).padStart(8)}`);
  return { summary };
}

// ── COLLAGE PACK TIER (@laticent/mosaico's `tree` strategy) ──────────────────
//
// The collage packer searches every guillotine arrangement of up to six photos, and the live
// path re-packs as photo sizes arrive, so one re-pack has a budget: one 60 Hz frame, 16 ms, for
// six photos (engineering/decisions/2026-10-16-mosaico-layout-library.md §4.5). This tier times
// the note's §3 sets through the collage's own entry point and GATES ON WORK, like the flowchart
// tier: more arrangements kept or more roots scored for the same photos is a regression on any
// machine. `ms` and the budget verdict are printed, never compared.
//
// A base worktree from before mosaico has neither the package nor the `work` counts, and the
// tier reports itself not comparable rather than failing.
const COLLAGE_ASPECTS = [1.5, 0.67, 1, 1.78, 0.75, 2];
const COLLAGE_BUDGET_MS = 16;
async function collageTier() {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const packPath = join(ROOT, 'lib/components/imagery/collage/collage.pack.js');
  const libPath = join(ROOT, 'docs/src/lib/mosaico/dist/index.mjs');
  if (!existsSync(packPath) || !existsSync(libPath)) {
    console.log('\n=== COLLAGE PACK \u00b7 not comparable (no @laticent/mosaico in this tree) ===');
    return { summary: [] };
  }
  const { packCollage, STAGE_ASPECT } = req(packPath);
  const { pack } = req(libPath);
  const summary = [];
  for (const [n, order] of [[4, 'free'], [5, 'free'], [6, 'free'], [6, 'ordered']]) {
    const aspects = COLLAGE_ASPECTS.slice(0, n);
    const opts = { order, stageAspect: STAGE_ASPECT.landscape.beside };
    for (let i = 0; i < 10; i++) packCollage(aspects, opts); // warm
    const ms = [];
    for (let i = 0; i < 40; i++) {
      const t0 = process.hrtime.bigint();
      packCollage(aspects, opts);
      ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    ms.sort((a, b) => a - b);
    // The work counts come from the library call the collage makes, with the collage's gap.
    const { work } = pack(aspects, { aspect: opts.stageAspect }, { order, gap: 0.012 });
    summary.push({
      dataset: `collage pack \u00b7 ${n} photos, ${order}`, photos: n, ...work,
      ms: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)],
    });
  }
  console.log('\n=== COLLAGE PACK \u00b7 one re-pack, the design note \u00a73 photos ===');
  console.log(`${'dataset'.padEnd(36)}${'kept'.padStart(7)}${'scored'.padStart(8)}${'median ms'.padStart(11)}${'p95 ms'.padStart(9)}  budget ${COLLAGE_BUDGET_MS} ms`);
  for (const r of summary) {
    const verdict = r.p95 <= COLLAGE_BUDGET_MS ? 'within' : r.ms <= COLLAGE_BUDGET_MS ? 'median within, p95 over' : 'OVER';
    console.log(`${r.dataset.padEnd(36)}${String(r.arrangements).padStart(7)}${String(r.scored).padStart(8)}${r.ms.toFixed(2).padStart(11)}${r.p95.toFixed(2).padStart(9)}  ${verdict}`);
  }
  return { summary };
}

// ── SLIDE FACTS TIER (the code door's HTML reader, on hostile slides) ────────
//
// `slideFacts` reads one slide's HTML for a code package, and a hostile slide (a 220 KB run of raw
// elements, 40,000 closes that match nothing) must not make it rescan. The unit test holds that ON
// WORK: test/unit/cli/slide-facts.test.js asserts that twice the input costs twice the characters
// read (HARD RULE #32). This tier is where the SPEED goes (#19): it prints the same cases' median
// ms beside the work count. REPORTED, never blessed or gated: the unit test already fails a rescan
// on any machine, and a time here is only the record a later change is compared against.
//
// ITS OWN PROCESS (test/benchmark/slide-facts-timer.mjs): the work count patches `RegExp.prototype.exec`, which turns
// off V8's regex fast paths for the rest of the process it runs in. In this one, it made every later in-process tier pay
// slow regexes; Lente's cold deck-facts row read 8.6 ms here against 3.7 ms in a fresh process. Moving it out removed that
// slowdown; a smaller one (about 1.8x on a regex chain, cause not yet found) remains in this long-lived process.
const SLIDE_FACTS_TIMER = join(ROOT, 'test/benchmark/slide-facts-timer.mjs');
async function slideFactsTier() {
  // A base tree from before the timer (perf-nightly's base arm) has no timer: not comparable, like a tree with no reader.
  if (!existsSync(SLIDE_FACTS_TIMER)) {
    console.log('\n=== SLIDE FACTS · not comparable (no slide-facts timer in this tree) ===');
    return null;
  }
  const { execFileSync } = await import('node:child_process');
  let result;
  try {
    const out = execFileSync(process.execPath, [SLIDE_FACTS_TIMER], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 180_000 });
    result = JSON.parse(out.trim().split('\n').pop());
  } catch (e) {
    // A reader that throws on a hostile slide must not pass quietly: the tier is reported, not gated, but a failure is a
    // failure, so the bench exits nonzero.
    console.log(`\n=== SLIDE FACTS · FAILED: ${String(e.message).split('\n')[0]} ===`);
    process.exitCode = 1;
    return null;
  }
  if (!result.summary) {
    console.log('\n=== SLIDE FACTS · not comparable (no slide-facts reader in this tree) ===');
    return null;
  }
  const { summary } = result;
  console.log('\n=== SLIDE FACTS · the code door\'s reader on hostile slides (reported, not gated) ===');
  console.log(`${'dataset'.padEnd(52)}${'chars'.padStart(9)}${'work'.padStart(10)}${'work/char'.padStart(11)}${'median ms'.padStart(11)}`);
  for (const r of summary) {
    console.log(`${r.dataset.padEnd(52)}${String(r.chars).padStart(9)}${String(r.work).padStart(10)}${(r.work / r.chars).toFixed(2).padStart(11)}${r.ms.toFixed(2).padStart(11)}`);
  }
  return { summary };
}

// ── LENTE GROUP (its own process) ────────────────────────────────────────────
//
// The gates were set from the group run alone, and in this long-lived process, after the tiers before it, its rows read
// 20 to 60% higher: their heap and compiled code, not the code the rows time (test/benchmark/lente-bench.mjs header). It
// runs in a fresh process; its table goes to this output and its result comes back on one tagged line.
const LENTE_BENCH = join(ROOT, 'test/benchmark/lente-bench.mjs');
async function lenteTierOwnProcess() {
  if (!existsSync(LENTE_BENCH)) return null;
  const { spawnSync } = await import('node:child_process');
  // The tag is spelled here, not imported: this process never loads the group's module, so a base tree whose group
  // cannot load still reaches the verdict below as "skipped".
  const LENTE_TIER_TAG = 'LENTE-TIER ';
  const r = spawnSync(process.execPath, [LENTE_BENCH, '--json'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 900_000, maxBuffer: 64 << 20 });
  const lines = String(r.stdout ?? '').split('\n');
  const tagged = lines.findLast((l) => l.startsWith(LENTE_TIER_TAG));
  process.stdout.write(`${lines.filter((l) => !l.startsWith(LENTE_TIER_TAG)).join('\n')}\n`);
  // A group that printed no result measured nothing: that is not a pass (the --check verdict below says so).
  if (!tagged) return { t: { summary: [], skipped: `the Lente group printed no result (exit ${r.status ?? r.signal}${r.error ? `, ${r.error.message}` : ''})` }, over: [] };
  let t;
  try {
    t = JSON.parse(tagged.slice(LENTE_TIER_TAG.length));
  } catch (e) {
    // A line cut short (the child killed at its deadline) measured nothing either.
    return { t: { summary: [], skipped: `the Lente group's result did not parse: ${/** @type {Error} */ (e).message}` }, over: [] };
  }
  return { t, over: (t.summary ?? []).filter((/** @type {{ verdict: string }} */ x) => x.verdict === 'OVER').map((/** @type {{ dataset: string }} */ x) => x.dataset) };
}

// ── SPLIT TIER (Fluid: the structural split, through Fluido's plan) ──────────
//
// `structuralSplit` is the one preprocessor every surface calls, and Fluido's `planSlide` makes its
// decision (engineering/decisions/2026-10-27-fluid-layout-library.md §8 P1). The decision costs
// ~23 ns; the split's real cost is building the pages, about 0.2 ms each. This tier times the whole
// preprocessor on the baseline gallery at the three sizes that split, and GATES ON WORK, like the
// collage tier: the slides split and the pages emitted are deterministic integers, so a moved count
// is a behavior change to review (the per-page record is `npm run split:golden:check`). `ms` is the
// cost record the later Fluid phases are measured against, printed and blessed, not gated.
const SPLIT_SIZES = ['square', 'portrait', 'mobile'];
async function splitTier() {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const fluidoPath = join(ROOT, 'docs/src/lib/fluido/dist/index.mjs');
  if (!existsSync(fluidoPath)) {
    console.log('\n=== SPLIT \u00b7 not comparable (no @laticent/fluido in this tree) ===');
    return { summary: [] };
  }
  const ss = req(join(ROOT, 'lib/engine/structural-split.js'));
  const { loadAll } = req(join(ROOT, 'lib/components/index.js'));
  const { createEngine } = req(join(ROOT, 'lib/engine/index.js'));
  const capacity = ss.splitCapacityFrom(loadAll(join(ROOT, 'lib/components')));
  const engine = createEngine();
  const src = readFileSync(join(ROOT, 'test/integration/baseline-decks/gallery.md'), 'utf8').replace(/\r\n?/g, '\n');
  const summary = [];
  for (const size of SPLIT_SIZES) {
    const md = src.replace(/^(---\n[\s\S]*?)\n---\n/, (_m, fm) => `${fm.replace(/^size:.*$/m, '')}\nsize: ${size}\n---\n`);
    const out = engine.render(md, 'indaco', { preview: true });
    const opts = { deckSource: md, width: out.width, height: out.height, capacity };
    let r;
    for (let i = 0; i < 5; i++) r = ss.structuralSplit(out.html, opts); // warm
    const ms = [];
    for (let i = 0; i < 30; i++) {
      const t0 = process.hrtime.bigint();
      r = ss.structuralSplit(out.html, opts);
      ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    ms.sort((a, b) => a - b);
    const slides = ss.splitTopLevelSections(out.html).length;
    const pages = ss.splitTopLevelSections(r.html).length;
    summary.push({ dataset: `split \u00b7 gallery @${size}`, slides, split: r.changed, pages, ms: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)] });
  }
  console.log('\n=== SPLIT \u00b7 structuralSplit over the baseline gallery ===');
  console.log(`${'dataset'.padEnd(30)}${'slides'.padStart(8)}${'split'.padStart(7)}${'pages'.padStart(7)}${'median ms'.padStart(11)}${'p95 ms'.padStart(9)}${'ms/page'.padStart(9)}`);
  for (const r of summary) {
    console.log(`${r.dataset.padEnd(30)}${String(r.slides).padStart(8)}${String(r.split).padStart(7)}${String(r.pages).padStart(7)}${r.ms.toFixed(2).padStart(11)}${r.p95.toFixed(2).padStart(9)}${(r.ms / r.pages).toFixed(3).padStart(9)}`);
  }
  return { summary };
}

// ── POSITIONAL TIER (a slide picked by its place in the deck, lib/core/positional-css.mjs; plan on #4461, S1) ──────
//
// The rewrite reads a deck's own CSS on the Segno tokenizer and the engine stamps each slide with the classes its place
// earns. IT GATES ON WORK, like the split tier: `rules` (rules rewritten), `predicates` (distinct positions asked) and
// `stamped` (slides that earned a class) are the same on every machine, so a moved one is a behavior change to re-bless
// with the PR saying why. `ms` (median of 30) and `p95` are the cost record, reported, not gated. The gallery rows are
// the price of the pass on a real deck: with no positional rule the pass never runs (bytes unchanged), and with one the
// engine pays one scan of the style blocks and one class swap.
async function positionalTier() {
  const posPath = join(ROOT, 'lib/core/positional-css.mjs');
  if (!existsSync(posPath)) {
    console.log('\n=== POSITIONAL · not comparable (no lib/core/positional-css.mjs in this tree) ===');
    return { summary: [] };
  }
  const { rewritePositional } = await import(posPath);
  const { createEngine } = requireHere('../../lib/engine/index.js');
  const time = (fn, n = 30) => {
    for (let i = 0; i < 5; i++) fn();
    const ms = [];
    for (let i = 0; i < n; i++) {
      const t0 = process.hrtime.bigint();
      fn();
      ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    ms.sort((a, b) => a - b);
    return { ms: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)] };
  };
  const summary = [];
  // The worst case the spike measured: 57 KB of author CSS, 200 positional rules, on a deck of 200 slides.
  const heavy = `${Array.from({ length: 200 }, (_, i) => `section:nth-of-type(${i % 3 ? '2n+1' : i + 1}) h1 .x${i} { color: red; padding: ${i}px }`).join('\n')}\n${'section .filler { margin: 0 }\n'.repeat(1500)}`;
  const r = rewritePositional(heavy);
  const rules = (heavy.match(/nth-of-type/g) || []).length - (r.css.match(/nth-of-type/g) || []).length;
  summary.push({ dataset: 'positional · rewrite 57 KB, 200 rules', rules, predicates: r.predicates.length, stamped: 0, ...time(() => rewritePositional(heavy)) });
  const engine = createEngine();
  const gallery = readFileSync(join(ROOT, 'test/integration/baseline-decks/gallery.md'), 'utf8').replace(/\r\n?/g, '\n');
  const withRule = gallery.replace(/\n---\n/, '\n---\n\n<style>\nsection:nth-of-type(3n+1) h2 { outline: 1px solid } section:last-child { outline: 0 }\n</style>\n\n');
  // The two decks alternate, run for run, so neither row pays for the other's warm-up or garbage collection.
  const decks = [['no rule', gallery], ['two rules', withRule]];
  for (let i = 0; i < 3; i++) for (const [, md] of decks) engine.render(md, 'indaco');
  const runs = decks.map(() => []);
  for (let i = 0; i < 15; i++) {
    decks.forEach(([, md], k) => {
      const t0 = process.hrtime.bigint();
      engine.render(md, 'indaco');
      runs[k].push(Number(process.hrtime.bigint() - t0) / 1e6);
    });
  }
  decks.forEach(([label, md], k) => {
    const html = engine.render(md, 'indaco').html;
    const stamped = (html.match(/<section\b[^>]*class="[^"]*lattice-pos-/g) || []).length;
    const ms = runs[k].sort((a, b) => a - b);
    summary.push({ dataset: `positional · gallery render, ${label}`, rules: label === 'no rule' ? 0 : 2, predicates: label === 'no rule' ? 0 : 2, stamped, ms: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)] });
  });
  console.log('\n=== POSITIONAL · a slide picked by its place, carried as a class ===');
  console.log(`${'dataset'.padEnd(40)}${'rules'.padStart(7)}${'preds'.padStart(7)}${'stamped'.padStart(9)}${'median ms'.padStart(11)}${'p95 ms'.padStart(9)}`);
  for (const x of summary) console.log(`${x.dataset.padEnd(40)}${String(x.rules).padStart(7)}${String(x.predicates).padStart(7)}${String(x.stamped).padStart(9)}${x.ms.toFixed(2).padStart(11)}${x.p95.toFixed(2).padStart(9)}`);
  return { summary };
}

// ── THEME TIER (deriveTheme: the Foundry's theme maker and every derived palette) ──────
//
// `deriveTheme` turns a theme's ten essential colors into its full token set, and the Studio's Foundry runs it on
// every color change. #3562's ramps made it about 5x slower, most of it solving the diverging inks on lifts the
// search then threw away; the fix solves them once. IT GATES ON WORK, like the split tier: `colors` (the
// `oklchToHex` calls the theme modules make; color.js's own helpers convert inside and are not counted) and `tokens` (tokens out) are the same on every machine, so a moved one is a behavior
// change to re-bless with the PR saying why. `ms` (median of 7) and `p95` are the cost record, reported, not gated.
const THEME_ESSENTIALS = {
  light: { bg: '#FBFAF7', bgAlt: '#F1EEE7', textHeading: '#1B1D22', textBody: '#3A3F47', textMuted: '#6B7280', accent: '#2F5D9E', accentSoft: '#E3ECF8', pass: '#1F7A4D', warn: '#B26A00', fail: '#C0392B' },
  dark: { bg: '#14171C', bgAlt: '#1C2027', textHeading: '#F2F4F7', textBody: '#D3D8DF', textMuted: '#9AA3AF', accent: '#7FA8E8', accentSoft: '#22324A', pass: '#5FBF8A', warn: '#E0A040', fail: '#E57368' },
};
async function themeTier() {
  const color = requireHere('../../lib/core/color.js');
  // Count the conversions: wrap the export BEFORE the theme modules load, so their destructured import takes the
  // counted one. Clear any cached theme module first, so a module another tier loaded cannot keep the bare one.
  for (const k of Object.keys(requireHere.cache)) if (/[\\/]lib[\\/]theme[\\/]/.test(k)) delete requireHere.cache[k];
  const bare = color.oklchToHex;
  let colors = 0;
  color.oklchToHex = (...a) => { colors += 1; return bare(...a); };
  let derive;
  try {
    derive = requireHere('../../lib/theme/derive.js');
  } finally {
    color.oklchToHex = bare;
  }
  const { deriveTheme, RAMP_STRATEGIES } = derive;
  const summary = [];
  try {
    for (const [face, essentials] of Object.entries(THEME_ESSENTIALS)) {
      for (const strategy of RAMP_STRATEGIES) {
        colors = 0;
        const out = deriveTheme(essentials, { rampStrategy: strategy });
        const work = colors;
        const tokens = Object.keys(out).length;
        for (let i = 0; i < 2; i++) deriveTheme(essentials, { rampStrategy: strategy }); // warm
        const ms = [];
        for (let i = 0; i < 7; i++) {
          const t0 = process.hrtime.bigint();
          deriveTheme(essentials, { rampStrategy: strategy });
          ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
        }
        ms.sort((a, b) => a - b);
        summary.push({ dataset: `theme · ${face} · ${strategy}`, colors: work, tokens, ms: ms[ms.length >> 1], p95: ms[ms.length - 1] });
      }
    }
  } finally {
    // The theme modules loaded here hold the counting wrapper. Drop them, so a later tier loads clean ones.
    for (const k of Object.keys(requireHere.cache)) if (/[\\/]lib[\\/]theme[\\/]/.test(k)) delete requireHere.cache[k];
  }
  console.log('\n=== THEME · deriveTheme, ten essentials to the full token set ===');
  console.log(`${'dataset'.padEnd(34)}${'colors'.padStart(9)}${'tokens'.padStart(8)}${'median ms'.padStart(11)}${'p95 ms'.padStart(9)}`);
  for (const r of summary) {
    console.log(`${r.dataset.padEnd(34)}${String(r.colors).padStart(9)}${String(r.tokens).padStart(8)}${r.ms.toFixed(1).padStart(11)}${r.p95.toFixed(1).padStart(9)}`);
  }
  return { summary };
}

// ── FILO TIER (the undo history, on the 134 KB deck) ─────────────────────────
//
// docs/src/lib/filo is the Studio's one undo history (engineering/decisions/2026-10-27-filo-undo-history.md).
// Its budget is "no history step over 16 ms on the main thread" (§4.3). Since 2026-11-16 this tier is where
// that budget lives, as a cost record (HARD RULE #19), in Node, on the same deck
// (examples/system-design-foundations.md): docs/e2e/filo-undo.spec.ts still drives every kind of step in three
// browsers and checks each was measured, and logs the slowest without failing on it.
//
// IT GATES ON WORK. Each row's integers (steps recorded, characters a step stores, bytes a stored
// history counts, characters left after narrowing) are the same on every machine, so a moved one is
// a behavior change to re-bless with the PR saying why. `ms` (median) and `p95` are the cost record,
// reported and not gated, as in the split tier. The clock is injected, so typing coalesces the same
// way on every run.
const FILO_DECK = join(ROOT, 'examples/system-design-foundations.md');
function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return { ms: s[s.length >> 1], p95: s[Math.floor(s.length * 0.95)] };
}
function timeRuns(n, fn) {
  const out = [];
  for (let i = 0; i < 3; i++) fn(); // warm
  for (let i = 0; i < n; i++) {
    const t0 = process.hrtime.bigint();
    fn();
    out.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return median(out);
}
async function filoTier() {
  const libPath = join(ROOT, 'docs/src/lib/filo/dist/index.mjs');
  if (!existsSync(libPath) || !existsSync(FILO_DECK)) {
    console.log('\n=== FILO · not comparable (no built @laticent/filo, or no deck, in this tree) ===');
    return { summary: [] };
  }
  const { createRequire } = await import('node:module');
  const filo = createRequire(import.meta.url)(libPath);
  // A tree before slice 5 has no storage: its typing, AI and undo rows still measure.
  const stores = typeof filo.toSnapshot === 'function';
  const deck = readFileSync(FILO_DECK, 'utf8').replace(/\r\n?/g, '\n');
  // An AI apply that edits two distant slides: the trimmed replace spans everything between them.
  const ai = (text) => {
    const l = text.split('\n');
    const a = Math.floor(l.length * 0.1);
    const b = Math.floor(l.length * 0.9);
    l[a] = `${l[a]} (tightened)`;
    l[b] = `${l[b]} (tightened)`;
    return l.join('\n');
  };
  const make = () => {
    let t = 0;
    return { h: new filo.History('bench', deck, { now: () => (t += 100) }), tick: () => (t += 1000) };
  };
  const summary = [];
  // Typing: 200 single characters at one spot, as an author types them.
  {
    const at = deck.indexOf('\n', Math.floor(deck.length / 2));
    let steps = 0;
    const r = timeRuns(20, () => {
      const { h } = make();
      for (let i = 0; i < 200; i++) h.commit({ base: h.head, edits: [{ from: at + i, to: at + i, insert: 'x' }], label: 'Typing', origin: 'markdown' });
      steps = h.state().steps;
    });
    summary.push({ dataset: 'filo · type 200 characters', work: { steps }, ms: r.ms / 200, p95: r.p95 / 200 });
  }
  // A broad commit (an AI apply), then its undo and redo.
  {
    const next = ai(deck);
    let stored = 0;
    const commit = timeRuns(30, () => {
      const { h } = make();
      h.commit({ base: h.head, next, label: 'AI', origin: 'ai' });
      stored = h.size;
    });
    summary.push({ dataset: 'filo · AI apply (two distant slides)', work: { storedChars: stored }, ms: commit.ms, p95: commit.p95 });
    const { h } = make();
    h.commit({ base: h.head, next, label: 'AI', origin: 'ai' });
    const u = timeRuns(30, () => {
      h.undo();
      h.redo();
    });
    summary.push({ dataset: 'filo · undo + redo of it', work: { steps: h.state().steps }, ms: u.ms, p95: u.p95 });
  }
  // A full history (100 steps: typing runs and AI applies), stored and restored, as a reload does.
  if (stores) {
    const { h, tick } = make();
    let text = deck;
    for (let i = 0; i < 100; i++) {
      tick();
      if (i % 10 === 9) {
        text = ai(text);
        h.commit({ base: h.head, next: text, label: 'AI', origin: 'ai' });
      } else {
        const at = text.indexOf('\n', Math.floor((text.length * (i % 9)) / 9) + 1);
        h.commit({ base: h.head, edits: [{ from: at, to: at, insert: ` edit ${i}` }], label: 'Typing', origin: 'markdown' });
        text = h.text;
      }
    }
    let snap = null;
    const take = timeRuns(30, () => {
      snap = filo.toSnapshot(h);
    });
    const bytes = filo.snapshotBytes(snap);
    const restore = timeRuns(10, () => {
      const r = new filo.History('bench', text);
      if (!filo.restoreSnapshot(r, snap)) throw new Error('filo tier: the snapshot did not restore');
    });
    // After a reload the Studio replays the stored history in its worker (`replaySnapshot`), then
    // restores it on the main thread with `verified`, which is the row that holds the 16 ms budget.
    const verify = timeRuns(10, () => {
      if (!filo.replaySnapshot(snap)) throw new Error('filo tier: the snapshot did not replay');
    });
    const restoreMain = timeRuns(30, () => {
      const r = new filo.History('bench', text);
      if (!filo.restoreSnapshot(r, snap, { verified: true })) throw new Error('filo tier: the verified snapshot did not restore');
    });
    summary.push({ dataset: 'filo · snapshot (100 steps)', work: { steps: snap.done.length, bytes }, ms: take.ms, p95: take.p95 });
    summary.push({ dataset: 'filo · verify after reload (worker)', work: { steps: snap.done.length }, ms: verify.ms, p95: verify.p95 });
    summary.push({ dataset: 'filo · restore after reload (main thread)', work: { steps: snap.done.length }, ms: restoreMain.ms, p95: restoreMain.p95 });
    summary.push({ dataset: 'filo · restore, verifying in place (no worker)', work: { steps: snap.done.length }, ms: restore.ms, p95: restore.p95 });
    // What the worker does before a write: narrow the broad steps to the lines that changed.
    let narrowed = null;
    const n = timeRuns(5, () => {
      narrowed = filo.narrowSnapshot(snap);
    });
    summary.push({ dataset: 'filo · narrow broad steps (worker)', work: { bytes, narrowedBytes: filo.snapshotBytes(narrowed) }, ms: n.ms, p95: n.p95 });
  }
  // COMPOSE'S SIDE OF AN UNDO (§4.3): Filo hands Compose the undo's text and Compose applies it as a
  // scoped transaction (`historyTransaction`, docs/src/lib/compose/filo-history.ts). The browser e2e
  // (docs/e2e/filo-compose.spec.ts) asserts the same WORK in Firefox and WebKit; this is the cost
  // record. It gates on what the apply did (slides replaced, characters of source read), which is the
  // same on every machine; the ms are reported. The modules are TypeScript in the docs app, so they are
  // bundled here with esbuild; a tree without the docs app's packages skips these rows.
  {
    const rows = await composeUndoRows(deck);
    if (rows) summary.push(...rows);
  }
  {
    const rows = await studioCommitRows(deck);
    if (rows) summary.push(...rows);
  }
  console.log('\n=== FILO · the undo history on the 134 KB deck (system-design-foundations) ===');
  console.log(`${'dataset'.padEnd(48)}${'work'.padEnd(40)}${'median ms'.padStart(11)}${'p95 ms'.padStart(9)}`);
  for (const r of summary) console.log(`${r.dataset.padEnd(48)}${JSON.stringify(r.work).padEnd(40)}${r.ms.toFixed(3).padStart(11)}${r.p95.toFixed(3).padStart(9)}`);
  return { summary };
}

/**
 * THE STUDIO'S COMMIT (§4.3): the step `filo:commit` measures in the browser. The Studio hands Filo the whole source and
 * the intent that produced it (`commitSource`, docs/src/components/studio/studio-filo.ts), and Filo either applies the
 * editor's edits or trims a replace out of the two texts. The 16 ms budget lived in docs/e2e/filo-undo.spec.ts as a
 * pass/fail assertion and failed on WebKit's 1 ms clock under load; the owner moved it here (2026-11-16), where it is a
 * cost tracked against the baseline (HARD RULE #19), not a verdict. Each run times the commit alone, on a fresh history.
 * The row gates on `storedChars`, the characters the history stores for the step (the same on every machine), so a
 * commit path that starts storing more fails `bench:check`; its milliseconds are reported, as in the rest of the tier.
 * The rows are the steps that e2e drives: a typed word (with the editor's edits), a settings write (no edits, so a
 * trimmed replace), and the whole deck replaced.
 */
async function studioCommitRows(deckText) {
  const docsModules = join(ROOT, 'docs/node_modules');
  if (!existsSync(join(docsModules, 'react'))) {
    console.log('\n(filo · studio commit rows skipped: the docs app has no node_modules in this tree)');
    return null;
  }
  const { build } = await import('esbuild');
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'bench-studio-commit-'));
  try {
    const entry = join(dir, 'entry.ts');
    writeFileSync(entry, "export { commitSource } from '@/components/studio/studio-filo';\nexport { History } from '@/lib/filo';\n");
    const out = join(dir, 'studio-commit.cjs');
    await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, alias: { '@': join(ROOT, 'docs/src') }, nodePaths: [docsModules, join(ROOT, 'node_modules')], logLevel: 'error' });
    const { createRequire } = await import('node:module');
    const m = createRequire(import.meta.url)(out);
    const at = deckText.indexOf('\n', Math.floor(deckText.length / 2));
    const word = ' budget';
    const typed = deckText.slice(0, at) + word + deckText.slice(at);
    const heading = deckText.indexOf('# ');
    const renamed = `${deckText.slice(0, heading)}# Budget deck${deckText.slice(deckText.indexOf('\n', heading))}`;
    const replaced = '# Replaced\n';
    const steps = [
      ['typed word', typed, { label: 'Typing', origin: 'markdown', edits: [{ from: at, to: at, insert: word }] }],
      ['settings write', renamed, { label: 'Rename', origin: 'settings' }],
      ['whole-deck replace', replaced, { label: 'Typing', origin: 'markdown', edits: [{ from: 0, to: deckText.length, insert: replaced }] }],
    ];
    const rows = [];
    for (const [label, next, intent] of steps) {
      const times = [];
      let outcome = '';
      let stored = 0;
      for (let i = 0; i < 33; i++) {
        let t = 0;
        const h = new m.History('bench', deckText, { now: () => (t += 100) });
        const t0 = process.hrtime.bigint();
        outcome = m.commitSource(h, next, { ...intent, text: next, seq: i });
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        if (outcome !== 'committed') throw new Error(`filo tier: the studio commit of ${label} was ${outcome}, not committed`);
        if (h.text !== next) throw new Error(`filo tier: the studio commit of ${label} left the wrong text`);
        stored = h.size;
        if (i >= 3) times.push(ms); // the first three warm the JIT
      }
      const r = median(times);
      rows.push({ dataset: `filo · studio commit: ${label}`, work: { storedChars: stored }, ms: r.ms, p95: r.p95 });
    }
    return rows;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The Compose rows of the Filo tier, or null when the docs app's packages are not installed. */
async function composeUndoRows(deckText) {
  const docsModules = join(ROOT, 'docs/node_modules');
  if (!existsSync(join(docsModules, 'prosemirror-state'))) {
    console.log('\n(filo · compose rows skipped: the docs app has no node_modules in this tree)');
    return null;
  }
  const { build } = await import('esbuild');
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'bench-compose-'));
  try {
    const entry = join(dir, 'entry.ts');
    writeFileSync(
      entry,
      "export { historyTransaction } from '@/lib/compose/filo-history';\n" +
        "export { emitDeck, initBaseline, deckToDoc } from '@/lib/compose/deck-doc';\n" +
        "export { EditorState } from 'prosemirror-state';\n",
    );
    const out = join(dir, 'compose.cjs');
    await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, alias: { '@': join(ROOT, 'docs/src') }, nodePaths: [docsModules, join(ROOT, 'node_modules')], logLevel: 'error' });
    const { createRequire } = await import('node:module');
    const m = createRequire(import.meta.url)(out);
    const doc = m.deckToDoc(deckText);
    const state0 = m.EditorState.create({ doc });
    const rows = [];
    // An undo of one typed word at the end of slide `i`, then its redo, from a fresh baseline each run.
    for (const [label, pick] of [['an early slide', 3], ['the middle slide', -1]]) {
      const base0 = m.initBaseline(state0.doc);
      const probe = { base: base0, text: m.emitDeck(state0.doc, base0) };
      const i = pick < 0 ? probe.base.raws.length >> 1 : pick;
      let at = ((doc.attrs.frontMatter || '').length);
      for (let k = 0; k < i; k++) at += probe.base.raws[k].length + '\n\n---\n\n'.length;
      at += probe.base.raws[i].length;
      const typed = probe.text.slice(0, at) + ' FILOMARK' + probe.text.slice(at);
      // One baseline and one state carried through every run: each run types, then takes it back, so it
      // ends where it began and the next run starts from the same text.
      const { base, text } = probe;
      let st = state0;
      let work = null;
      const r = timeRuns(30, () => {
        // The redo first (the typed state), committed, so the undo applies from it as the Studio's does.
        const redo = m.historyTransaction(st, base, text, typed);
        if (!redo) throw new Error('filo tier: compose redo fell back');
        const s1 = st.apply(redo.tr);
        redo.commit(s1.doc);
        const undo = m.historyTransaction(s1, base, typed, text);
        if (!undo) throw new Error('filo tier: compose undo fell back');
        st = s1.apply(undo.tr);
        undo.commit(st.doc);
        work = { slidesReplaced: undo.removed + redo.removed, scannedChars: undo.scanned + redo.scanned, deckChars: text.length };
      });
      if (m.emitDeck(st.doc, base) !== text) throw new Error('filo tier: compose undo did not restore the deck');
      rows.push({ dataset: `filo · compose undo + redo (${label})`, work, ms: r.ms, p95: r.p95 });
    }
    return rows;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ── TITLES TIER (a title's text and runs, lib/core/title-runs.mjs) ─────────────────────────────────────────────
//
// Every slide title and pane heading is read into its plain text and its runs (engineering/decisions/
// 2026-12-20-title-text-and-runs.md): the lint, the outline, Present's section list, the motion sheet and the change card
// all read it. The titles are a fixed, seeded mix (nine in ten plain words, one in ten with marks, as the repository's
// 20,864 headings are), so the row never moves with the corpus; a salt per pass keeps each read out of the cache, so it
// times the scan. The hostile row is one 10,000-character title of every opener, unclosed. GATED ON WORK: `runs` (runs
// produced) and `scanned` (titles that needed the full scan; the rest are one plain run) are the same on every machine,
// so a moved count is a behavior change to re-bless with the PR saying why; `steps` (the kernel's loop and pairing
// steps) is the work a quadratic regression would multiply. `ms` and `p95` are the cost record.
function seededTitles(n) {
  let seed = 20261220;
  const rnd = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    return seed / 4294967296;
  };
  const words = ['Revenue', 'grew', 'costs', 'faster', 'than', 'planned', 'the', 'pipeline', 'shipped', 'in', 'Q3', 'margin', 'held', 'at', '40%', 'churn', 'fell', 'by', 'half'];
  const marks = [(w) => `*${w}*`, (w) => `~~${w}~~`, (w) => `\`${w}\``, (w) => `<u>${w}</u>`, (w) => `**${w}**`, (w) => `[${w}](https://x.test)`, (w) => `H<sub>${w}</sub>`];
  const out = [];
  for (let i = 0; i < n; i++) {
    const len = 4 + Math.floor(rnd() * 8);
    const ws = [];
    for (let k = 0; k < len; k++) ws.push(words[Math.floor(rnd() * words.length)]);
    if (rnd() < 0.1) {
      const at = Math.floor(rnd() * ws.length);
      ws[at] = marks[Math.floor(rnd() * marks.length)](ws[at]);
    }
    out.push(ws.join(' '));
  }
  return out;
}
async function titlesTier() {
  let kernel;
  try {
    kernel = await import('../../lib/core/title-runs.mjs');
  } catch {
    kernel = null;
  }
  if (!kernel?.titleForms) {
    console.log('\n=== TITLES · not comparable (no title runs in this tree) ===');
    return null;
  }
  const rows = [];
  const time = (name, titles, passes) => {
    let salt = 0;
    // The kernel's own counters (`titleStats`): titles that took the full scan, and the steps its loops took.
    const st = kernel.titleStats;
    const read = () => {
      const p = salt++;
      const scans0 = st?.scans ?? 0;
      const steps0 = st?.steps ?? 0;
      let runs = 0;
      for (const t of titles) runs += kernel.titleForms(`${t} ${p}`).runs.length;
      return { runs, scanned: (st?.scans ?? 0) - scans0, steps: (st?.steps ?? 0) - steps0 };
    };
    const work = read();
    // The filo tier's timer: three warm passes, then the median and p95 of `passes`.
    rows.push({ dataset: name, work: { titles: titles.length, ...work }, ...timeRuns(passes, read) });
  };
  time('titles · 2,000 seeded titles, 1 in 10 marked', seededTitles(2000), 21);
  time('titles · one hostile 10k-character title', ['*_~`<[\\!<!--<?'.repeat(1000)], 21);
  time('titles · one 10k-character nest of open brackets', ['[*a '.repeat(2500)], 21);
  console.log('\n=== TITLES · text and runs, cold ===');
  for (const r of rows) console.log(`${r.dataset.padEnd(48)}${JSON.stringify(r.work).padEnd(44)}${r.ms.toFixed(2).padStart(9)}${r.p95.toFixed(2).padStart(9)}`);
  return { summary: rows };
}

// ── META-MEMO TIER (the slide-metadata memo on a deck of phone photos) ─────────────────
//
// The Studio reads every slide's metadata on every render (`readMetaField`, `readRecord`), through the memo in
// lib/core/meta-memo.mjs. A slide holding a phone photo is megabytes of data URI, past the memo's cap: it used to be
// flat-copied on every read and to evict every other slide, which held Firefox's main thread for up to 29 s
// (docs/e2e/export-photo-size.spec.ts). The deck is also cut into chunks by every reader (`splitSlideChunks`), 35 times
// per edit, which re-split the whole 16 MB text each time. The WORK is `copiedPerKey` (characters the memo copied) and
// `cutsPerKey` (real cuts), the same on every machine, and gated: more is a regression. `ms` is commentary.
async function memoTier() {
  let edit;
  let door;
  let memo;
  let bounds;
  let record;
  try {
    [edit, door, memo, bounds, record] = await Promise.all([import('../../lib/core/meta-edit.mjs'), import('../../lib/core/meta-door.mjs'), import('../../lib/core/meta-memo.mjs'), import('../../lib/core/slide-boundaries.mjs'), import('../../lib/core/meta-record.mjs')]);
  } catch {
    edit = null;
  }
  if (!edit?.readMetaField || !memo?.memoStats || !bounds?.chunkCutCount) {
    console.log('\n=== META-MEMO · not comparable (no memo counters in this tree) ===');
    return null;
  }
  const photo = (k) => `![bg](data:image/jpeg;base64,${String.fromCharCode(65 + k).repeat(5_000_000)})`;
  let slides = [
    '<!-- @meta{layout=title} -->\n\n# Phone photos',
    ...[0, 1, 2].map((k) => `<!-- @meta{layout=image} -->\n\n\`Photo ${k + 1}\`\n\n## A phone photo\n\n${photo(k)}`),
    '<!-- @meta{layout=cards} -->\n\n## Plain\n\n- One\n  - body',
    '## End\n\nText.',
  ];
  // The linter's rules, the editor and the outline each cut the whole deck into chunks: 35 cuts of one deck per edit,
  // counted in Firefox's profile of this deck (`splitSlideChunks`).
  const read = () => {
    const deck = slides.join('\n\n---\n\n');
    for (let k = 0; k < 35; k++) bounds.splitSlideChunks(deck);
    // The class editor asks `commentBlocks` for every slide on every render, each time with a NEW string (a slice of the
    // editor's text), so a remembered photo slide is hashed whole on every ask.
    if (record?.commentBlocks) for (const c of slides) record.commentBlocks(`${c} `.slice(0, -1));
    for (const c of slides) {
      edit.readMetaField(c, 'class');
      for (const m of c.matchAll(/<!--([\s\S]*?)-->/g)) door.readRecord(m[1]);
    }
  };
  // `blocksHeldChars` is what THIS tier adds to `commentBlocks`'s memo, a module-global the edit tier fills first. It reads
  // exactly while nothing here evicts or hits an earlier tier's entry; if an earlier tier ever fills the memo toward its
  // bounds, this column moves with no change to the memo, so re-bless with the PR saying so.
  const heldBefore = record?.blocksStats?.heldChars ?? 0;
  read();
  const N = 10;
  const before = memo.memoStats.copiedChars;
  const cutsBefore = bounds.chunkCutCount();
  const times = [];
  for (let i = 0; i < N; i++) {
    // A character typed on the plain slide, as an author types beside the photos.
    slides = slides.map((c, j) => (j === 4 ? `${c}x` : c));
    const t = process.hrtime.bigint();
    read();
    times.push(Number(process.hrtime.bigint() - t) / 1e6);
  }
  times.sort((a, b) => a - b);
  const summary = [{ dataset: 'meta-memo · 3 phone-photo slides', work: { copiedPerKey: Math.round((memo.memoStats.copiedChars - before) / N), cutsPerKey: (bounds.chunkCutCount() - cutsBefore) / N, ...(record?.blocksStats ? { blocksHeldChars: record.blocksStats.heldChars - heldBefore } : {}) }, ms: times[Math.floor(N / 2)], p95: times[N - 1] }];
  // THE SAME DECK THROUGH ITS WHOLE-DECK READERS: lint-core, review-core and the engine's render, each of which skips a
  // photo's base64 (lib/core/payload-elision.js). The work is the characters each was handed per pass: 16 MB each when a
  // payload reaches them whole.
  const elision = createRequire(import.meta.url)('../../lib/core/payload-elision.js');
  if (elision.readStats?.renderChars !== undefined) {
    const lintCore = createRequire(import.meta.url)('../../lib/authoring/lint-core.js');
    const reviewCore = createRequire(import.meta.url)('../../lib/authoring/review-core.js');
    const { buildVocab } = createRequire(import.meta.url)('../../lib/authoring/lint.js');
    const { createEngine } = createRequire(import.meta.url)('../../lib/engine/index.js');
    const vocab = buildVocab();
    const engine = createEngine();
    const deck = slides.join('\n\n---\n\n');
    const pass = () => {
      lintCore.lintTextWith(deck, vocab);
      reviewCore.reviewText(deck, {});
      engine.render(deck);
    };
    pass();
    const at = { ...elision.readStats };
    const passTimes = [];
    for (let i = 0; i < 5; i++) {
      const t = process.hrtime.bigint();
      pass();
      passTimes.push(Number(process.hrtime.bigint() - t) / 1e6);
    }
    passTimes.sort((a, b) => a - b);
    const per = (k) => Math.round((elision.readStats[k] - at[k]) / 5);
    summary.push({ dataset: 'payload skip · 3 phone-photo slides', work: { lintChars: per('lintChars'), reviewChars: per('reviewChars'), renderChars: per('renderChars') }, ms: passTimes[2], p95: passTimes[4] });
    // THE PICTURE SHORTCUT ON PHOTOS THE RENDER CANNOT SKIP: `![title](data:… "description")` is the record's shortcut on an
    // `image` slide, and its description keeps the line out of the payload skip above, so the engine meets the whole
    // address. The shortcut once wrote it into the record's text for the record reader to parse again (2.5 s against 1.5 s
    // for the same deck as `![bg]`, media-plugins.md §9, 2026-11-16); `recordChars` is the record text the reader was handed per render.
    if (elision.readStats.recordChars !== undefined) {
      const described = [0, 1, 2].map((k) => `<!-- @meta{layout=image} -->\n\n## A phone photo\n\n![Photo ${k + 1}](data:image/jpeg;base64,${String.fromCharCode(65 + k).repeat(3_500_000)} "Taken on a phone")`).join('\n\n---\n\n');
      engine.render(described);
      const rec = { ...elision.readStats };
      const shortcutTimes = [];
      for (let i = 0; i < 5; i++) {
        const t = process.hrtime.bigint();
        engine.render(described);
        shortcutTimes.push(Number(process.hrtime.bigint() - t) / 1e6);
      }
      shortcutTimes.sort((a, b) => a - b);
      const perR = (k) => Math.round((elision.readStats[k] - rec[k]) / 5);
      summary.push({ dataset: 'picture shortcut · 3 described phone photos', work: { recordChars: perR('recordChars'), renderChars: perR('renderChars') }, ms: shortcutTimes[2], p95: shortcutTimes[4] });
    }
  }
  console.log('\n=== META-MEMO · slide-metadata reads per keystroke on a deck of phone photos ===');
  for (const r of summary) console.log(`${r.dataset.padEnd(48)}${JSON.stringify(r.work).padEnd(40)}${r.ms.toFixed(3).padStart(11)}${r.p95.toFixed(3).padStart(9)}`);
  return { summary };
}

// ── CSS-CHECK TIER (Segno's trust levels: `checkCss` and the two gates that call it) ─────────
//
// `checkCss` (lib/core/css-check.js, engineering/decisions/2026-12-02-segno-css-trust-levels.md) runs where CSS comes in:
// the Studio's editor runs `gateCss` on every change to a draft, with no debounce, and the CLI re-gates every installed
// package at every render. Each row times one call on a fresh string (an editor hands one per keystroke, so the one-sheet
// memo in css-scan.js never hits across calls) over the sheets the decision note names: the largest shipped sheet
// (chart-family, the Foundry path, whose bar is 28.5 ms), a palette, the 168 tracked sheets, and a hostile set.
//
// IT GATES ON WORK, like the split tier: `findings` (the findings each row's call returns, summed) is the same on every
// machine, so a moved count is a behavior change to re-bless with the PR saying why. `ms` and `p95` are the cost record.
const CSS_CHECK_HOSTILE = {
  ':is( x 20,000': `section.x ${':is('.repeat(20000)}a${')'.repeat(20000)} {}`,
  'filler 1 MB': `section.x { color: var(--a) }\n${'section.x .a { padding: var(--s); }\n'.repeat(29000)}`,
  'nesting budget': `section.x{${'& a, & b{'.repeat(6)}${'.c{}'.repeat(3000)}${'}'.repeat(7)}`,
};
async function cssCheckTier() {
  const req = createRequire(import.meta.url);
  let checkCss;
  try {
    ({ checkCss } = req(join(ROOT, 'lib/core/css-check.js')));
  } catch {
    console.log('\n=== CSS CHECK · not comparable (no lib/core/css-check.js in this tree) ===');
    return { summary: [] };
  }
  const { gateCss } = req(join(ROOT, 'lib/layout/gate.js'));
  const { gateThemeCss } = req(join(ROOT, 'lib/theme/gate.js'));
  const { execFileSync } = await import('node:child_process');
  const read = (f) => readFileSync(join(ROOT, f), 'utf8');
  const chart = read('lib/plugins/chart-family/chart-family.styles.css');
  const palette = read('themes/indaco/indaco.css');
  const corpus = execFileSync('git', ['ls-files', 'themes/*.css', 'lib/*.css'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').map(read);
  let k = 0;
  // A different string each call, the same work: a trailing comment the checks skip and the count reads as nothing.
  const fresh = (css) => `${css}\n/* ${k++} */`;
  const rows = [
    ['gateCss · chart-family', (c) => gateCss(c, 'chart-family').findings.length, [chart]],
    ['untrusted · chart-family', (c) => checkCss(c, { component: 'chart-family' }).findings.length, [chart]],
    ['trusted · chart-family', (c) => checkCss(c, { trust: 'trusted' }).findings.length, [chart]],
    ['gateThemeCss · indaco', (c) => gateThemeCss(c).findings.length, [palette]],
    [`untrusted · ${corpus.length} sheets`, (c) => checkCss(c, { component: null }).findings.length, corpus],
    [`trusted · ${corpus.length} sheets`, (c) => checkCss(c, { trust: 'trusted' }).findings.length, corpus],
  ];
  for (const [name, css] of Object.entries(CSS_CHECK_HOSTILE)) {
    rows.push([`untrusted · ${name}`, (c) => checkCss(c, { component: 'x' }).findings.length, [css]]);
    rows.push([`trusted · ${name}`, (c) => checkCss(c, { trust: 'trusted' }).findings.length, [css]]);
  }
  const summary = [];
  for (const [name, fn, sheets] of rows) {
    const runs = sheets.length > 1 ? 5 : 15;
    let findings = 0;
    for (const c of sheets) findings += fn(fresh(c));
    const t = timeRuns(runs, () => { for (const c of sheets) fn(fresh(c)); });
    summary.push({ dataset: `css · ${name}`, findings, ms: t.ms, p95: t.p95 });
  }
  console.log('\n=== CSS CHECK · checkCss at each trust level, and the gates that call it ===');
  console.log(`${'dataset'.padEnd(40)}${'findings'.padStart(10)}${'median ms'.padStart(11)}${'p95 ms'.padStart(9)}`);
  for (const r of summary) console.log(`${r.dataset.padEnd(40)}${String(r.findings).padStart(10)}${r.ms.toFixed(2).padStart(11)}${r.p95.toFixed(2).padStart(9)}`);
  return { summary };
}

// ── SQUADRA TIER (the lint-and-fix library: driver, hostile input, compile cost) ─────────
//
// Squadra M1a's HARD RULE #19 record (engineering/decisions/2026-10-26-squadra-lint-library/
// design.md §11.6). Four scenarios, each on a small line language defined here so the tier
// measures the library and nothing Lattice adds:
//   · fix · 50 findings     — the fix driver on one source with 50 fixable findings: passes and
//                             fixes applied are the work (one pass, 50 fixes, where the old
//                             one-fix-per-pass loop took 50 re-lints);
//   · lint · 1 MB one token — hostile input: a 1 MB file of one repeated line, every line visited;
//                             the findings cap (1000) must stop the flood;
//   · select · depth 1000   — a 1000-level tree under a selector mixing child and descendant;
//   · compile · per rule    — the strict compile, which runs every rule on its own examples
//                             (design §8.2): 50 rules, reported per rule.
// It GATES ON WORK, like the split tier: passes, applied, findings and ops are deterministic, so a
// moved count is a behavior change to re-bless with the PR saying why. `ms` is the cost record.
//
// A BASE WORKTREE MAY HAVE NO SQUADRA: the tier reports itself not comparable rather than failing.
async function squadraTier() {
  const distPath = join(ROOT, 'docs/src/lib/squadra/dist/index.mjs');
  if (!existsSync(distPath)) {
    console.log('\n=== SQUADRA · not comparable (no @laticent/squadra in this tree) ===');
    return { summary: [] };
  }
  const sq = await import(distPath);
  // Lines, grouped into units by `===`; the unit count is the shape.
  const lines = {
    id: 'lines', version: '1', kinds: ['doc', 'unit', 'line'],
    parse(source) {
      const units = [];
      let unit = [];
      let unitFrom = 0;
      let pos = 0;
      for (const l of source.text.split('\n')) {
        const end = pos + l.length;
        if (l === '===') { units.push({ kind: 'unit', from: unitFrom, to: pos, kids: unit }); unit = []; unitFrom = end + 1; }
        else if (l) unit.push({ kind: 'line', from: pos, to: end, kids: [] });
        pos = end + 1;
      }
      units.push({ kind: 'unit', from: unitFrom, to: source.text.length, kids: unit });
      return { tree: { kind: 'doc', from: 0, to: source.text.length, kids: units }, errors: [] };
    },
    shape: (tree) => ({ units: tree.kids.length, header: null, inert: [] }),
  };
  const rule = (id) => ({
    id: `bench/${id}`, language: 'lines', severity: 'warning', summary: 'A TODO.', examples: 'todo.md', fixable: true, budget: { ops: 10_000_000 },
    visit: {
      line(node, ctx) {
        const t = ctx.text(node);
        const i = t.indexOf('TODO');
        if (i < 0) return;
        const span = { from: node.from + i, to: node.from + i + 4 };
        ctx.report({ span, message: 'TODO', fixes: [sq.editsFix('done', { op: 'replace', span, text: 'DONE' })] });
      },
    },
  });
  const examples = { 'todo.md': '```t bad\nx ⟦TODO⟧\n```\n```t fixed\nx DONE\n```\n```t good\nx DONE\n```\n' };
  const time = (fn, runs) => {
    for (let i = 0; i < 2; i++) fn();
    const ms = [];
    let out;
    for (let i = 0; i < runs; i++) {
      const t0 = process.hrtime.bigint();
      out = fn();
      ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    ms.sort((a, b) => a - b);
    return { out, ms: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)] };
  };
  const rs = sq.compileRuleset({ name: 'bench', version: '1', languages: [lines], rules: [rule('todo')], examples });
  const summary = [];

  const deck = Array.from({ length: 50 }, (_, i) => `slide ${i}\nTODO item ${i}\nplain line\n`).join('===\n');
  const f = time(() => sq.fix(rs, { path: 'deck', text: deck, language: 'lines' }), 20);
  summary.push({ dataset: 'squadra · fix · 50 findings', passes: f.out.passes, applied: f.out.applied.length, findings: f.out.remaining.length, ops: 0, ms: f.ms, p95: f.p95 });

  const mb = 'TODO\n'.repeat(Math.floor((1 << 20) / 5));
  const l = time(() => sq.lint(rs, [{ path: 'big', text: mb, language: 'lines' }]), 5);
  summary.push({ dataset: 'squadra · lint · 1 MB one token', passes: 0, applied: 0, findings: l.out.findings.length, ops: l.out.stats.perRule['bench/todo'].ops, ms: l.ms, p95: l.p95 });

  // Depth from the text: one nesting level per leading `d`, kinds alternating, so a real rule with
  // real examples can run on a 1000-level tree through lint().
  const deep = {
    id: 'deep', version: '1', kinds: ['doc', 'unit', 'line'],
    parse(source) {
      const depth = /^d*/.exec(source.text)[0].length;
      let n = { kind: 'line', from: 0, to: source.text.length, kids: [] };
      for (let i = 0; i < depth; i++) n = { kind: i % 2 ? 'unit' : 'line', from: 0, to: source.text.length, kids: [n] };
      return { tree: { kind: 'doc', from: 0, to: source.text.length, kids: [n] }, errors: [] };
    },
    shape: () => ({ units: 1, header: null, inert: [] }),
  };
  const deepRule = {
    id: 'bench/deep', language: 'deep', severity: 'info', summary: 'A mixed selector on a deep tree.', examples: 'deep.md', budget: { ops: 1e9 },
    check(root, ctx) {
      const hits = ctx.select(root, 'unit line > unit, > line unit line');
      if (ctx.raw(root).includes('!')) ctx.report({ span: { from: 0, to: 0 }, message: `${hits.length} hits` });
    },
  };
  const deepRs = sq.compileRuleset({ name: 'bench', version: '1', languages: [deep], rules: [deepRule], examples: { 'deep.md': '```d bad\ndddd!\n```\n```d good\ndddd\n```\n' } });
  const d = time(() => sq.lint(deepRs, [{ path: 'deep', text: `${'d'.repeat(1000)}!`, language: 'deep' }]), 5);
  summary.push({ dataset: 'squadra · select · depth 1000', passes: 0, applied: 0, findings: d.out.findings.length, ops: d.out.stats.perRule['bench/deep'].ops, ms: d.ms, p95: d.p95 });

  const many = Array.from({ length: 50 }, (_, i) => rule(`todo-${i}`));
  const c = time(() => sq.compileRuleset({ name: 'bench', version: '1', languages: [lines], rules: many, examples }), 5);
  summary.push({ dataset: 'squadra · compile · per rule', passes: 0, applied: 0, findings: c.out.rules.length, ops: 0, ms: c.ms / many.length, p95: c.p95 / many.length });

  console.log('\n=== SQUADRA · fix driver, hostile input, strict compile ===');
  console.log(`${'dataset'.padEnd(34)}${'passes'.padStart(8)}${'applied'.padStart(9)}${'findings'.padStart(10)}${'ops'.padStart(10)}${'median ms'.padStart(11)}${'p95 ms'.padStart(9)}`);
  for (const r of summary) console.log(`${r.dataset.padEnd(34)}${String(r.passes).padStart(8)}${String(r.applied).padStart(9)}${String(r.findings).padStart(10)}${String(r.ops).padStart(10)}${r.ms.toFixed(3).padStart(11)}${r.p95.toFixed(3).padStart(9)}`);
  return { summary };
}

// ── INLINE-SPAN TIER (the inline-code dispatcher, per span) ──────────────────
//
// Every inline-code span an author writes passes through lib/core/inline-code-directives.js,
// which decides what it is: an escape (`escapedText`), then "does any kind render this?"
// (`dispatches`). That decision costs tens of nanoseconds, and a change to it moves the cost by
// 15-45 ns a span (#2683 changed a pill's parse, #2692 Segno's `isDirective` tag guard). The
// render tier cannot see that: a deck carries a few hundred spans, so 15 ns each is a few
// microseconds against a 100 ms render. This tier times the decision on its own.
//
// IT GATES ON A PAIRED RATIO, NOT ON NANOSECONDS. Between two processes on one machine the same
// spans read anything from 29 to 54 ns (tools/parser-bakeoff/segno.mjs measured it), so a ±12%
// band on absolute time would be red on an unchanged tree. So the tier times two columns in
// short alternating slices — the shipped dispatcher, and the retired pre-Segno kernel
// (tools/parser-bakeoff/reference.mjs `reference.inline`) on the same spans — and reports the
// median of the per-slice ratios. Both halves of a pair run within a few hundred microseconds of
// each other, so the machine's drift cancels. The timing lives in test/benchmark/inline-span-timer.mjs,
// which this tier runs in a process of its own (see below).
//
// THE DENOMINATOR IS FROZEN CODE, for the reason the calibration probe is upstream code: a
// denominator that moved with lib/ would hide the change. The retired kernel lives in
// tools/segno-legacy/, which nothing ships. One part of it is live — it reads state marks
// through lib/core/checks-registry.js `parseInlineState` — and that is the price of reusing it: a
// state-mark change moves both columns. A state mark is 3 characters and a few percent of the
// kernel's time, so the ratio still sees a change to the dispatcher.
//
// THE SPANS ARE A FIXTURE (test/benchmark/fixtures/inline-spans.json), not the live corpus,
// because the corpus grows whenever a deck gains an inline span and every such PR would then
// read as WORKLOAD CHANGED. Regenerate it with
//   node --input-type=module -e "import { readFileSync, writeFileSync } from 'node:fs';
//     import { inputsFor } from './tools/parser-bakeoff/corpus.mjs';
//     const p = 'test/benchmark/fixtures/inline-spans.json'; const f = JSON.parse(readFileSync(p, 'utf8'));
//     f.spans = inputsFor('inline').real; writeFileSync(p, JSON.stringify(f, null, 1) + '\n');"
// and re-bless in the same change.
//
// A BASE WORKTREE MAY HAVE NONE OF THIS: perf-nightly.yml copies only this file into the base
// commit, so the timer is absent there, and the tier reports itself skipped rather than failing.
const INLINE_TIMER = join(ROOT, 'test/benchmark/inline-span-timer.mjs');
const BOOT_TIMER = join(ROOT, 'test/benchmark/engine-boot-timer.mjs');
async function inlineSpanTier(runs = 1) {
  if (runs > 1) {
    const all = [];
    for (let i = 0; i < runs; i++) {
      const r = await inlineSpanTier(1);
      if (r.skipped) return r; // a failed or absent timer is reported as such, not outvoted
      all.push(r.summary);
    }
    const summary = all[0].map((row) => {
      const rows = all.map((s) => s.find((x) => x.dataset === row.dataset)).filter(Boolean).sort((a, b) => a.ratio - b.ratio);
      return { ...rows[rows.length >> 1], runs: rows.length };
    });
    console.log(`  (median of ${runs} runs per row: ${summary.map((r) => r.ratio.toFixed(3)).join(', ')})`);
    return { summary, skipped: null };
  }
  const fixture = join(ROOT, 'test/benchmark/fixtures/inline-spans.json');
  if (!existsSync(fixture) || !existsSync(INLINE_TIMER)) {
    console.log('\n=== INLINE \u00b7 per-span dispatch === skipped: this tree has no inline-span fixture or timer');
    return { summary: [], skipped: 'absent' };
  }
  // A FRESH PROCESS, measured rather than assumed. Run inside this one, after the render tier has
  // called the dispatcher with every shape a deck carries, the ordinary-code ratio read 8.0 on
  // three runs of unchanged code and 6.1 on two: V8's feedback for the dispatcher landed in one of
  // two states, and the 25% between them is twice the band. In its own process it read 5.70-5.83
  // over five runs. The timer prints one JSON line; anything else is a failure to report.
  //
  // `skipped: 'failed'` IS NOT `skipped: 'absent'`, and the difference is the gate. The other tiers
  // skip because a flag was not passed; this one runs on every check, so in a tree that HAS the timer
  // and the fixture, an empty summary means the timer broke (a renamed export, a throw in the
  // dispatcher, a kernel that stopped importing). `checkBaseline` fails that, and `blessBaseline`
  // refuses it; read as "did not run", it would switch the gate off with a green check.
  const { execFileSync } = await import('node:child_process');
  let summary;
  try {
    const out = execFileSync(process.execPath, [INLINE_TIMER, fixture], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 180_000 });
    const result = JSON.parse(out.trim().split('\n').pop());
    if (result.skipped) throw new Error(result.skipped);
    ({ summary } = result);
    if (!summary?.length) throw new Error('the timer reported no rows');
  } catch (e) {
    console.log(`\n=== INLINE \u00b7 per-span dispatch === FAILED: ${String(e.message).split('\n')[0]}`);
    return { summary: [], skipped: 'failed' };
  }
  console.log('\n=== INLINE \u00b7 per-span dispatch (paired slices, own process) ===');
  console.log(`${'dataset'.padEnd(48)}${'spans'.padStart(7)}${'shipped ns'.padStart(12)}${'kernel ns'.padStart(11)}${'ratio'.padStart(8)}`);
  for (const r of summary) {
    console.log(`${r.dataset.padEnd(48)}${String(r.spans).padStart(7)}${r.shippedNs.toFixed(1).padStart(12)}${r.kernelNs.toFixed(1).padStart(11)}${r.ratio.toFixed(3).padStart(8)}`);
  }
  return { summary, skipped: null };
}

// ── BOOT TIER (loading the engine, before the first render) ──────────────────────────────────
//
// Every page that loads the engine pays its module evaluation once, at boot: on mobile /studio/ it is a long task of its
// own (engineering/decisions/2026-12-19-studio-engine-eval.md). The render tiers import the engine once and cannot
// see it, and the CLI tier's cold rows time node's boot and a render with it. This row loads lib/playground/index.js,
// the docs-site engine's entry, in a fresh process per sample (test/benchmark/engine-boot-timer.mjs).
//
// IT GATES ON WORK, like the meta-memo tier: `modules` (source files evaluated at import) and `intl` (Intl formatters
// built at import) are the same on every machine, so more of either is a regression and fewer is a win to re-bless.
// `ms` (median of 5 processes) and `p95` are the cost record. A tree without the timer skips the tier (`perf-nightly.yml`
// runs this file in a worktree of an older base).
async function bootTier() {
  if (!existsSync(BOOT_TIMER)) {
    console.log('\n=== BOOT \u00b7 loading the engine === skipped: this tree has no boot timer');
    return null;
  }
  const { execFileSync } = await import('node:child_process');
  const rows = [];
  try {
    for (let i = 0; i < 5; i++) {
      const out = execFileSync(process.execPath, [BOOT_TIMER], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 60_000 });
      const result = JSON.parse(out.trim().split('\n').pop());
      if (result.skipped) throw new Error(result.skipped);
      rows.push(result.row);
    }
  } catch (e) {
    console.log(`\n=== BOOT \u00b7 loading the engine === FAILED: ${String(e.message).split('\n')[0]}`);
    return null;
  }
  // The work counts do not depend on the run; a spread means the engine's import is not deterministic. Reported as a
  // failed tier, like a timer that broke, rather than thrown: a throw here would end --bless, --check and the nightly.
  if (new Set(rows.map((r) => `${r.modules}/${r.intl}`)).size !== 1) {
    console.log(`\n=== BOOT \u00b7 loading the engine === FAILED: the work counts moved between runs: ${JSON.stringify(rows)}`);
    return null;
  }
  const times = rows.map((r) => r.ms).sort((a, b) => a - b);
  const summary = [{ dataset: 'boot \u00b7 engine import (lib/playground)', work: { modules: rows[0].modules, intl: rows[0].intl }, ms: times[2], p95: times[4] }];
  console.log('\n=== BOOT \u00b7 loading the engine, a fresh process per sample ===');
  for (const r of summary) console.log(`${r.dataset.padEnd(48)}${JSON.stringify(r.work).padEnd(40)}${r.ms.toFixed(1).padStart(11)}${r.p95.toFixed(1).padStart(9)}`);
  return { summary };
}

// ── export / rasterize tier (lazy puppeteer) ──────────────────────────────────
// LOAD AN INLINE BENCH PAGE THE WAY THE REAL EXPORT DOES: `load`, then every font, then the deferred graph draws.
//
// The three browser tiers below build their page with `setContent` from inline HTML that fetches nothing, and they
// used to wait on `networkidle0`. That wait is a quiet period, not a signal, and after `setContent` Chromium does not
// always report it at all (engineering/gotchas/browser-engine.md, "`setContent(…, { waitUntil: 'networkidle0' })`
// times out on a document that fetches nothing"). Each miss cost the full 60 s timeout, swallowed by a `.catch`.
// Measured 2026-12-18: on a 4-core sandbox, 1 cycle in 6 stalled; pinned to one busy core, 8 in 8 did. On the
// nightly's slower runners every cycle stalled, so the engine-perf "Bench — head" step took 28 min instead of 8,
// and the job ran past its 45 min limit (runs 50307881866 and 50318146841).
//
// These are the export's navigation, font and graph-flush steps (`lattice.js`, after its `page.goto`):
//   - `load` covers every resource the page holds;
//   - the font pass is the shared `lib/core/font-settle.js` the export injects too (a no-op on these decks today:
//     the bench CSS declares no `@font-face`);
//   - the graph flush draws the charts the runtime defers, each draw on its own, as the export does.
// The export also waits for lazy media and for plugin figures (`settleDeferredMedia`, `awaitPluginFigures`). None
// of the bench decks has either, so the bench does not wait for them; the `NOT_WAITED_FOR` check throws if a laid-out
// page ever has one, rather than timing placeholders.
//
// With these steps the 145 slides of the three export decks screenshot the same pixels as under `networkidle0`,
// with one exception: the author-mode fit tabs (`.overflow-tab`, `.fixme-tab`: "Overflows", "Likely fix"). They are
// review marks, not slide content, and the runtime's 800 ms backstop sweep stamps them during the cycle, so whether a
// slide is shot before or after it is a little noise in each row.
//
// A failed wait is LOGGED, not thrown. The tier's shot count stays the guard, as before; the warning makes sure a
// stall is never silent again.
// What the export settles and this bench does not, read from the laid-out page (not the HTML string: the inlined
// runtime's own source names the attribute).
const NOT_WAITED_FOR = 'img[loading="lazy"], iframe[loading="lazy"], [data-lattice-settle="pending"]';
async function loadInlinePage(page, html, label) {
  try {
    await page.setContent(html, { waitUntil: 'load', timeout: 60000 });
    await page.evaluate(`(${SETTLE_FONTS_SRC})(document.fonts, 60000)`);
    await page.evaluate(() => {
      for (const draw of Object.values(document.__latticeGraphFlush || {})) {
        try {
          draw();
        } catch (_e) {
          /* that chart keeps its placeholder; the others still draw */
        }
      }
    });
  } catch (e) {
    console.error(`${label}: the page wait failed (${e.message}); screenshotting what laid out`);
  }
  const unsettled = await page.evaluate((sel) => document.querySelector(sel)?.outerHTML.slice(0, 120) ?? null, NOT_WAITED_FOR);
  if (unsettled) throw new Error(`${label}: the page has ${unsettled}, which the bench does not wait for; settle it as lattice.js does`);
}

async function exportTier() {
  const { default: puppeteer } = await import('puppeteer');
  const { execSync } = await import('node:child_process');
  let chrome = process.env.CHROME_PATH;
  if (!chrome || !existsSync(chrome)) {
    try {
      chrome = execSync('ls /root/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome 2>/dev/null | sort -V | tail -1', { encoding: 'utf8' }).trim();
    } catch {
      /* default */
    }
  }
  const RUNTIME = readFileSync(join(ROOT, 'dist/lattice-runtime.js'), 'utf8');
  const SLIDE_BOX = '.lattice>section{width:1280px;height:720px}';
  const srcdoc = (html, css) =>
    `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0}${SLIDE_BOX}.lattice>section{display:block;transform:none;margin:0}${css}</style></head><body>${html}<script>${RUNTIME}</script></body></html>`;

  const browser = await puppeteer.launch({ executablePath: chrome || undefined, args: ['--no-sandbox'] });
  try {
    // One full export cycle = render → load → screenshot every slide (what the
    // Drawing Board's html-to-image PDF/PPTX export does, server-side).
    //
    // It RETURNS THE SHOT COUNT, and that is the whole guard. The page wait is deliberately
    // allowed to fail (`loadInlinePage` warns and carries on): killing the tier for a page that
    // is nevertheless laid out would be a false alarm. But a cycle that then screenshots NOTHING
    // is not slow, it is absent — and absent reads as an enormous win. `tools/perf-nightly-compare.mjs` says so in its own words and
    // compensates downstream with a `-90%` WORKLOAD COLLAPSED heuristic, which can only fire
    // where there is a base arm to compare against; a `--bless` would have ratcheted the broken
    // number straight into the committed record with nothing to catch it. So the failure mode
    // stays safe and the COUNT holds the opinion, at the source, for every consumer.
    async function exportOnce(d) {
      const out = api.render(d.src, d.theme);
      const page = await browser.newPage();
      await page.setViewport({ width: 1280, height: 720 });
      await loadInlinePage(page, srcdoc(out.html, out.css), `export · ${d.name}`);
      let shots = 0;
      for (const sec of await page.$$('.lattice > section')) {
        await sec.screenshot({ type: 'png' });
        shots++;
      }
      await page.close();
      return shots;
    }
    // Skip the 481-slide stress deck here — thousands of screenshots would dominate
    // runtime without adding signal; the render tier already covers stress scaling.
    const decks = datasets.filter((x) => !EXCLUDED_FROM_BROWSER_TIERS.has(x.name));

    // One UNTIMED cycle per deck, to record the workload signal and to fail loudly BEFORE the
    // timed loop — the same guard shape the CLI tier uses, for the same reason. The count also
    // belongs in the baseline in place of `d.slides`: that number came from `rawEngine.render`,
    // while THIS tier drives `api.render` and shoots what the browser actually laid out, so the
    // row would otherwise be labeled with a workload a different renderer reported.
    const shot = new Map();
    for (const d of decks) {
      const n = await exportOnce(d);
      if (!n) throw new Error(`export tier · ${d.name}: the cycle screenshotted 0 slides — it measured nothing, which reads as fast`);
      shot.set(d.name, n);
    }

    // Heavy + IO-bound: a few samples is plenty, no warmup.
    // FOUR, not two. Two samples cannot produce a meaningful RME, and the nightly comparator widens
    // its band by the two arms' RME — so a noisy measurement made the gate WEAKER, unboundedly. The
    // 58-slide deck read 82% RME at two iterations, which gave a +/-164 band on which an exact 2x
    // regression reported `ok`. The comparator now caps the widening; this halves the noise that
    // makes the cap bind. Cost: ~96s -> ~190s per arm, which the nightly can afford.
    const bench = new Bench({ name: 'export', warmup: false, time: 1, iterations: 4 });
    for (const d of decks) {
      bench.add(d.name, async () => {
        const n = await exportOnce(d);
        // A cycle that silently loses slides must not read as a win — the CLI tier's guard.
        if (n !== shot.get(d.name)) throw new Error(`${d.name}: slide count moved ${shot.get(d.name)} -> ${n}`);
      });
    }
    await bench.run();
    // tinybench CATCHES a throw from a task and files it on `task.result.error` — it does not
    // abort the run. So both guards above would otherwise surface as a NaN mean that reads like a
    // missing row rather than a failure. Re-raise (same as the CLI and diagram tiers).
    for (const t of bench.tasks) {
      if (t.result?.error) throw new Error(`export tier · ${t.name}: ${t.result.error.message || t.result.error}`);
    }
    console.log('\n=== EXPORT / RASTERIZE · per-deck screenshot cycle ===');
    console.table(bench.table());
    // A `{ main, summary }` shape like the render tier's, and it did NOT have one before. This tier
    // returned a raw `bench.table()` — display rows keyed "Task name" / "Latency avg (ns)" — so
    // `export.summary` was `undefined` and NOTHING could compare it, whatever flag was passed.
    // `rmePct` rides along because these samples are genuinely noisy (the charts deck read ±66% at
    // 2 iterations here) and the nightly widens its band by the two arms' RME rather than pretending
    // a fixed percentage fits a 6-second I/O-bound cycle.
    //
    // The dataset names are PREFIXED, as the print and CLI tiers' are. They used to be the render
    // tier's names verbatim, which is fine while nothing compares them and wrong the moment
    // something does: `checkBaseline` collects regressed dataset NAMES into one list, and `main()`
    // decides what to re-measure by asking whether a name is in the render summary. An export
    // regression on `charts` would have been handed to a second RENDER pass, come back green, and
    // been reported as "not reproduced — machine load, not code".
    const summary = decks.map((d) => ({
      dataset: `export · ${d.name}`,
      slides: shot.get(d.name),
      ms: mean(bench.getTask(d.name)),
      rmePct: bench.getTask(d.name).result.latency.rme,
    }));
    return { main: bench.table(), summary };
  } finally {
    // A throw from either guard must not leave a Chromium behind.
    await browser.close();
  }
}

// ── fit-sweep tier (HARD RULE #19 evidence for the overflow-sweep rework) ─────
//
// The overflow/legibility probes are the one hot path in this repo that NOTHING
// else here measures: they run in a browser, over laid-out DOM, so neither the
// render tier (in-process, no layout) nor the export tier (whole rasterize
// cycles, where a few ms of probing vanishes) can see them. That gap is how a
// whole-document per-frame scan shipped and stayed.
//
// TWO NUMBERS PER DECK, and the PAIR is the point:
//
//   · `scopedMs`   — what a sweep costs now: `lib/core/fit-sweep.js` plans it,
//                    so only the slides in the viewport band that are not
//                    already current this generation get probed.
//   · `unscopedMs` — the same probes over EVERY slide in the document, which is
//                    what the watcher did on every animation frame in which
//                    anything in the document changed.
//
// The ratio between them is the durable before→after record; committing both
// means a future change that quietly re-widens the scope shows up as the two
// converging, not merely as a slower absolute number on a faster machine.
//
// THE DECK IS STACKED AND VIRTUALIZED like the real filmstrip
// (docs/src/playground/deck-preview.js: `content-visibility: auto` +
// `contain-intrinsic-size`), because that is where the cost lived — probing an
// off-screen section reads its descendants and forces exactly the layout the
// virtualization exists to skip. Measured flat, the two numbers converge and the
// bench would report a win that the real surface does not get.
async function sweepTier() {
  const { default: puppeteer } = await import('puppeteer');
  const { execSync } = await import('node:child_process');
  let chrome = process.env.CHROME_PATH;
  if (!chrome || !existsSync(chrome)) {
    try {
      chrome = execSync('ls /root/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome 2>/dev/null | sort -V | tail -1', { encoding: 'utf8' }).trim();
    } catch {
      /* default */
    }
  }
  const RUNTIME = readFileSync(join(ROOT, 'dist/lattice-runtime.js'), 'utf8');
  const probes = await import('../../lib/core/overflow-probe.js');
  const {
    CLIP_CELL_SELECTOR, IGNORED_CLIP_SELECTOR, IGNORED_BEARER_SELECTOR, PROBE_SRC, CONTENT_CLIPPED_SRC,
  } = probes.default ?? probes;

  // Stacked + virtualized, mirroring the filmstrip's own styling.
  const FILMSTRIP = '.lattice>section{width:1280px;height:720px;display:block;'
    + 'content-visibility:auto;contain-intrinsic-size:1280px 720px}';
  const srcdoc = (html, css) =>
    `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0}${css}${FILMSTRIP}</style></head>`
    + `<body>${html}<script>${RUNTIME}</script></body></html>`;

  const browser = await puppeteer.launch({ executablePath: chrome || undefined, args: ['--no-sandbox'] });
  const out = [];
  for (const d of sweepDatasets) {
    // `api.render(src, THEME_STRING)` — the signature is `render(markdown, theme,
    // opts)`, and every other call site in this file passes the string. The first
    // cut of this tier passed `{ theme: d.theme }`, which resolves to no theme at
    // all and returns EMPTY css: every slide measured here was unstyled, with no
    // clip cells, no container queries and a fraction of the real element count.
    // Both arms saw the same DOM so the ratio survived, but the absolute numbers
    // described a deck nobody renders.
    const rendered = api.render(d.src, d.theme);
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    await loadInlinePage(page, srcdoc(rendered.html, rendered.css), `sweep · ${d.name}`);
    // The runtime's own boot sweep, fonts, and content transforms have to land
    // first — measuring through them would time the boot, not the sweep.
    await new Promise((r) => setTimeout(r, 3000));
    const row = await page.evaluate((args) => {
      // `new Function`, not `eval` — same rehydration of a `.toString()`-injected
      // kernel that overflow-probe.js's PROBE_SRC exists for, without tripping the
      // no-eval lint. The sources come from this repo's own module, not the page.
      const probeSectionOverflow = new Function(`return (${args.probeSrc})`)();
      const probeContentClipped = new Function(`return (${args.clipSrc})`)();
      const TOL = 12;
      const all = [...document.querySelectorAll('section[data-lattice-slide]')];
      // The shape the watcher used to run on every frame: every slide, both probes.
      const unscoped = () => {
        const t = performance.now();
        for (const s of all) {
          const r = probeSectionOverflow(s, args.clipSel, TOL, args.ignoreSel);
          if (r.over || r.clipSuspect) probeContentClipped(s, args.ignoreSel, TOL, args.bearerSel);
        }
        return performance.now() - t;
      };
      // How many slides in the deck actually overflow — counted from the UNSCOPED
      // probe, never from `section.overflow`. The scoped sweep only marks what it
      // measured, so reading the class would report "3 overflowing" for a deck
      // where all 40 do, and a bench column that quietly means "…of the ones we
      // looked at" is worse than no column: it is the number a reader would use to
      // judge whether the workload exercises the expensive path at all.
      const overflowing = all.filter((s) => probeSectionOverflow(s, args.clipSel, TOL, args.ignoreSel).over).length;
      // The shape it runs on now. Each call opens a fresh generation, so this
      // measures a real sweep rather than the cache answering instantly.
      const scoped = () => {
        const t = performance.now();
        window.latticeSweep.sweep();
        return performance.now() - t;
      };
      // The COMPLETENESS BACKSTOP's steady-state cost: a whole-document sweep at
      // the CURRENT generation, which is what runs 800ms after the deck goes
      // quiet. The design rests on this being nearly free — it plans every
      // section but the cache skips the ones already measured, so it should cost
      // a rect read per section and no probes. Measured rather than asserted,
      // because if it is NOT free then the band is buying nothing: the deck would
      // pay the whole-document price on every settle anyway.
      // `complete()`, NOT `sweep({ all: true })` — the two differ in exactly the
      // way this measurement exists to expose. `sweep()` invalidates first, so it
      // re-probes every slide and costs the full whole-document price; the idle
      // backstop does not, so the cache skips everything already measured. The
      // first cut of this bench measured the wrong one and reported the backstop
      // at 15.8/11.8/36.9ms — as expensive as the whole-document sweep, which
      // would have meant the band was buying nothing.
      const backstop = () => {
        const t = performance.now();
        window.latticeSweep.complete();
        return performance.now() - t;
      };
      // Warm all three (first touch pays for layout none of them is responsible
      // for), then take the BEST of three — the floor is the reproducible number
      // here; the mean is dominated by whatever else the box is doing.
      unscoped(); scoped(); backstop();
      const best = (fn) => Math.min(fn(), fn(), fn());
      // Ordered so the backstop is measured with every slide already current,
      // which is the steady state it actually runs in.
      const backstopMs = best(backstop);
      const plan = window.latticeSweep.sweep();
      return {
        slides: all.length,
        overflowing,
        unscopedMs: best(unscoped),
        scopedMs: best(scoped),
        backstopMs,
        measured: plan.measure.length,
        offBand: plan.skipped.offBand,
      };
    }, {
      probeSrc: PROBE_SRC,
      clipSrc: CONTENT_CLIPPED_SRC,
      clipSel: CLIP_CELL_SELECTOR,
      ignoreSel: IGNORED_CLIP_SELECTOR,
      bearerSel: IGNORED_BEARER_SELECTOR,
    });
    await page.close();
    out.push({ dataset: d.name, ...row, ratio: row.scopedMs > 0 ? row.unscopedMs / row.scopedMs : Infinity });
  }
  await browser.close();
  console.log('\n=== FIT SWEEP · scoped (now) vs whole-document (before), filmstrip-virtualized ===');
  console.table(out.map((r) => ({
    dataset: r.dataset,
    slides: r.slides,
    overflowing: r.overflowing,
    'whole-doc ms': round2(r.unscopedMs),
    'scoped ms': round2(r.scopedMs),
    'x cheaper': Number.isFinite(r.ratio) ? round2(r.ratio) : '∞',
    'backstop ms': round2(r.backstopMs),
    'probed/skipped': `${r.measured}/${r.offBand}`,
  })));
  return { summary: out };
}

// ── print re-place tier (item 1 of 2026-06-14-deck-print-styling.md) ──────────
// The Print drawer's PDF is a rasterize → assemble split: a paper/orientation change
// re-ASSEMBLES cached slide images (cheap jsPDF geometry) instead of re-RASTERIZING
// them (expensive html-to-image / screenshot). This tier proves the win by timing
// both halves against the same deck:
//   · "print full (raster+assemble)"  — screenshot every slide, then assemble → what a
//     paper change USED to cost (rasterize + assemble on every flip).
//   · "print re-place (assemble)"      — assemble the SAME cached PNGs onto a fresh sheet
//     → what a paper change costs NOW (assemble only, no re-rasterize).
// jsPDF is a docs dependency (browser bundle), so it is resolved from docs/node_modules.
// The assemble mirrors assembleSheetPdf (docs/src/components/studio/export/deck-export.js) —
// duplicated here (not imported) because that module's transitive imports are browser-only.
const PRINT_SAFE_PX = Math.round(9 * (96 / 25.4)); // 9mm @96dpi — matches the kernel
function assembleFromImages(jsPDF, images, geom, sheet) {
  const { pageW, pageH } = sheet;
  const availW = pageW - 2 * PRINT_SAFE_PX;
  const availH = pageH - 2 * PRINT_SAFE_PX;
  const scale = Math.min(Math.min(availW / geom.w, availH / geom.h), 1);
  const w = geom.w * scale;
  const h = geom.h * scale;
  const place = { x: (pageW - w) / 2, y: (pageH - h) / 2, w, h };
  const orientation = pageW >= pageH ? 'landscape' : 'portrait';
  const pdf = new jsPDF({ orientation, unit: 'px', format: [pageW, pageH], compress: true, hotfixes: ['px_scaling'] });
  for (let i = 0; i < images.length; i++) {
    if (i > 0) pdf.addPage([pageW, pageH], orientation);
    pdf.setFillColor(255, 255, 255);
    pdf.rect(0, 0, pageW, pageH, 'F');
    pdf.addImage(images[i], 'PNG', place.x, place.y, place.w, place.h);
  }
  return pdf.output('arraybuffer');
}

async function printTier() {
  const { createRequire } = await import('node:module');
  const req = createRequire(join(ROOT, 'docs/package.json'));
  const { jsPDF } = req('jspdf');
  const { default: puppeteer } = await import('puppeteer');
  const { execSync } = await import('node:child_process');
  let chrome = process.env.CHROME_PATH;
  if (!chrome || !existsSync(chrome)) {
    try {
      chrome = execSync('ls /root/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome 2>/dev/null | sort -V | tail -1', { encoding: 'utf8' }).trim();
    } catch { /* default */ }
  }
  const RUNTIME = readFileSync(join(ROOT, 'dist/lattice-runtime.js'), 'utf8');
  const SLIDE_BOX = '.lattice>section{width:1280px;height:720px}';
  const srcdoc = (html, css) =>
    `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0}${SLIDE_BOX}.lattice>section{display:block;transform:none;margin:0}${css}</style></head><body>${html}<script>${RUNTIME}</script></body></html>`;
  const GEOM = { w: 1280, h: 720 };
  // 16:9 → US Legal landscape (the auto pick); a re-place flip retargets US Letter landscape.
  const LEGAL = { pageW: 1344, pageH: 816 };
  const LETTER = { pageW: 1056, pageH: 816 };

  const browser = await puppeteer.launch({ executablePath: chrome || undefined, args: ['--no-sandbox'] });
  // Rasterize every slide of a deck to a PNG buffer (the expensive, cacheable half).
  async function rasterize(d) {
    const out = api.render(d.src, d.theme);
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    await loadInlinePage(page, srcdoc(out.html, out.css), `print · ${d.name}`);
    const images = [];
    for (const sec of await page.$$('.lattice > section')) images.push(await sec.screenshot({ type: 'png' }));
    await page.close();
    return images;
  }

  const decks = datasets.filter((x) => !EXCLUDED_FROM_BROWSER_TIERS.has(x.name));
  // Pre-rasterize each deck ONCE — the cached images a re-place reuses. (Setup, not timed.)
  const cached = new Map();
  for (const d of decks) cached.set(d.name, await rasterize(d));

  const bench = new Bench({ name: 'print', warmup: false, time: 1, iterations: 3 });
  for (const d of decks) {
    // Full: rasterize + assemble (the old per-flip cost).
    bench.add(`print full (raster+assemble) · ${d.name}`, async () => {
      const images = await rasterize(d);
      assembleFromImages(jsPDF, images, GEOM, LEGAL);
    });
    // Re-place: assemble cached images onto a DIFFERENT sheet — no re-rasterize (the new cost).
    bench.add(`print re-place (assemble) · ${d.name}`, () => {
      assembleFromImages(jsPDF, cached.get(d.name), GEOM, LETTER);
    });
  }
  await bench.run();
  console.log('\n=== PRINT · paper-change: full rebuild vs cached-image re-place ===');
  console.table(bench.table());
  await browser.close();

  const summary = [];
  console.log('\n=== PRINT SUMMARY (re-place should be a fraction of full) ===');
  for (const d of decks) {
    const full = mean(bench.getTask(`print full (raster+assemble) · ${d.name}`));
    const replace = mean(bench.getTask(`print re-place (assemble) · ${d.name}`));
    console.log(`${d.name.padEnd(20)} full ${full.toFixed(1)}ms  re-place ${replace.toFixed(1)}ms  (${Math.round((replace / full) * 100)}% of full)`);
    summary.push({ dataset: `print full · ${d.name}`, slides: cached.get(d.name).length, ms: full, rmePct: bench.getTask(`print full (raster+assemble) · ${d.name}`).result.latency.rme });
    summary.push({ dataset: `print re-place · ${d.name}`, slides: cached.get(d.name).length, ms: replace, rmePct: bench.getTask(`print re-place (assemble) · ${d.name}`).result.latency.rme });
  }
  return { summary };
}

// ── DIAGRAM RENDER TIER (--diagrams) ─────────────────────────────────────────
//
// The one path `npm run bench`'s other tiers cannot see. Everything above measures the
// IN-PROCESS engine (`api.render`), and Mermaid is not in-process on the export path —
// it runs in a browser, in a child process, before slide splitting even begins. So a
// change to how diagrams are rendered moved no number here at all, which is exactly the
// hole HARD RULE #19(c) says to close ("extend the harness if no dataset exercises it").
//
// #1674 is why it exists: replacing the per-diagram `mmdc` shell-out with one
// engine-owned page took the 14-fence diagram gallery from ~19s to ~8s end to end. That
// was measured by hand with `time`, which is not a thing a later change can regress
// against.
//
// OPT-IN, like --export and --print, and for the same reason: it boots a real Chromium.
// It is NOT part of `bench:bless`'s committed baseline — the tier is I/O-bound on a
// browser launch and would be the noisiest number in the file. It reports, and the PR
// quotes it.
async function diagramTier() {
  const { fileURLToPath } = await import('node:url');
  const { execFileSync, execSync } = await import('node:child_process');
  // Same resolution the browser tiers use — the worker takes the path as job data
  // rather than launching from an ambient env var, so it has to be found here.
  let chrome = process.env.CHROME_PATH;
  if (!chrome || !existsSync(chrome)) {
    try {
      chrome = execSync('ls /root/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome 2>/dev/null | sort -V | tail -1', { encoding: 'utf8' }).trim();
    } catch {
      /* default */
    }
  }
  const { mkdtempSync, writeFileSync, readFileSync: readF, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const HERE = dirname(fileURLToPath(import.meta.url));
  const REPO = join(HERE, '..', '..');
  const WORKER = join(REPO, 'lib', 'plugins', 'mermaid', 'shared', 'render-worker.js');
  const { engineInitConfig } = await import(`file://${join(REPO, 'lib/plugins/mermaid/shared/init-directive.js')}`)
    .then((m) => m.default || m);

  // The real gallery's fences, which is what the 92%-of-render-time figure was measured
  // on — not a synthetic diagram that would understate a real deck's layout cost.
  const gallery = readFileSync(join(REPO, 'lib/components/diagram/diagram.gallery.md'), 'utf8');
  const fences = [...gallery.matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1].trim());
  const vars = { fontFamily: "'Outfit', system-ui, sans-serif", fontSize: '14px' };

  function renderN(n) {
    const dir = mkdtempSync(join(tmpdir(), 'bench-mmd-'));
    try {
      const jobFile = join(dir, 'job.json');
      const outFile = join(dir, 'out.json');
      writeFileSync(jobFile, JSON.stringify({
        pkgRoot: REPO, chromePath: chrome || undefined, backgroundColor: 'transparent', outFile,
        diagrams: fences.slice(0, n).map((definition) => ({ definition, config: engineInitConfig(vars) })),
      }));
      execFileSync(process.execPath, [WORKER, jobFile], { stdio: ['ignore', 'ignore', 'pipe'] });
      const res = JSON.parse(readF(outFile, 'utf8'));
      const failed = res.results.filter((r) => !r.ok).length;
      if (failed) throw new Error(`${failed} of ${n} diagrams failed to render`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  // 1 and N, because the interesting property is the SLOPE. One browser boot is a fixed
  // cost the old path paid per diagram; the point of the shared page is that the second
  // diagram is nearly free, so `14 / 1` is the number that would regress if a future
  // change went back to a page (or a process) per fence.
  const bench = new Bench({ name: 'diagrams', warmup: false, time: 1, iterations: 3 });
  bench.add('1 diagram (fixed cost: browser boot + bundle parse)', () => renderN(1));
  bench.add(`${fences.length} diagrams (one page, reused)`, () => renderN(fences.length));
  await bench.run();
  console.log('\n=== DIAGRAMS · Mermaid render worker ===');
  console.table(bench.table());

  const one = mean(bench.getTask('1 diagram (fixed cost: browser boot + bundle parse)'));
  const many = mean(bench.getTask(`${fences.length} diagrams (one page, reused)`));
  const marginal = (many - one) / (fences.length - 1);
  console.log(`\nfixed ${one.toFixed(0)}ms · ${fences.length} diagrams ${many.toFixed(0)}ms · marginal ${marginal.toFixed(0)}ms/diagram`);
  console.log(`a page-per-diagram implementation would cost about ${(one * fences.length / 1000).toFixed(1)}s here.`);
  return {
    summary: [
      { dataset: 'diagrams · 1 (fixed)', slides: 1, ms: one },
      { dataset: `diagrams · ${fences.length}`, slides: fences.length, ms: many },
      { dataset: 'diagrams · marginal per diagram', slides: 1, ms: marginal },
    ],
  };
}

// ── WHOLE-CLI RENDER TIER (--cli) ────────────────────────────────────────────
//
// Everything above measures this process: `api.render` in-process, or `page.setContent`
// on engine output in a puppeteer the bench itself launched. None of it spawns
// `lattice.js`, so none of it can observe what the SHIPPED render actually
// costs — node boot, the browser launch the CLI does itself, `page.goto` and whatever
// it waits for, the measured auto-split loop's re-navigations, and the PDF encode.
//
// That gap is not theoretical. The `waitUntil: 'networkidle0'` → `'load'` change on the
// three `page.goto` calls removed ~0.7-1.9s of measured idle per navigation, and a
// before/after `npm run bench` moved by zero, because no dataset here reached the code.
// HARD RULE #19(c) names this case exactly: extend the harness when no dataset
// exercises the optimized path.
//
// OPT-IN, like every tier that boots a real browser — this one boots one per render, so
// it is the most expensive per-iteration tier in the file. Unlike --diagrams it IS
// blessed: #19(b) wants the committed baseline's diff to be the durable before→after
// record, and a report-only tier cannot supply that.
async function cliTier() {
  const { createRequire } = await import('node:module');
  const req = createRequire(join(ROOT, 'package.json'));
  // The canonical page-count oracle (CommonJS, hence createRequire — same shape the
  // print tier uses for jspdf).
  const { pageCount } = req(join(ROOT, 'test/helpers/pdf.js'));
  const { execFileSync, execSync } = await import('node:child_process');
  const { mkdtempSync, readdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  // The image-set row's workload signal. Reading the central-directory entry count off the
  // zip's End Of Central Directory record needs no unzip and no dependency; like the PDF
  // page count it is a number that MOVES when the export starts producing a different
  // amount of work, which is what makes it a re-bless trigger rather than a timing input.
  const zipEntryCount = (file) => {
    const buf = readFileSync(file);
    for (let i = buf.length - 22; i >= 0; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) return buf.readUInt16LE(i + 10);
    }
    throw new Error(`${file}: no zip end-of-central-directory record`);
  };

  // Same resolution the browser tiers use. The emulator reads CHROME_PATH from the
  // environment, so this is passed down rather than handed over as an argument.
  let chrome = process.env.CHROME_PATH;
  if (!chrome || !existsSync(chrome)) {
    try {
      chrome = execSync('ls /root/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome 2>/dev/null | sort -V | tail -1', { encoding: 'utf8' }).trim();
    } catch { /* default */ }
  }
  const EMULATOR = join(ROOT, 'lattice.js');
  const env = { ...process.env, ...(chrome ? { CHROME_PATH: chrome } : {}) };

  // NOT test/helpers/render.js. That helper caches by input hash and would hand back
  // the same file without rendering on iterations 2..N, so the tier would measure
  // fs.statSync. `test/integration/export/pdf-reproducible.test.js` bypasses it for the
  // same reason and says so in its header.
  // `out` and `args` are per-dataset so a row can drive a NON-PDF export. The look-scratch
  // row below needs `.zip` + `--svg-background`, and there is no other way into that code
  // path — see its dataset comment. `pages` is the workload signal: a PDF's page count, or
  // for a zip the number of entries, either of which moving means the row is measuring a
  // different amount of work and must be re-blessed rather than compared.
  function renderOnce({ deck, out: outName = 'out.pdf', args = [], cold = false, marp = false }) {
    if (marp) {
      const dir = mkdtempSync(join(tmpdir(), 'bench-marp-'));
      try {
        execFileSync(process.execPath, [join(ROOT, 'tools/export-marp.js'), join(ROOT, deck), join(dir, 'b'), '--no-agent'], {
          cwd: ROOT, env, stdio: ['ignore', 'ignore', 'pipe'], timeout: 120000,
        });
        return readdirSync(join(dir, 'b'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
    if (cold) {
      const out = execFileSync(process.execPath, ['-e', COLD_ENGINE, join(ROOT, deck)], { cwd: ROOT, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 });
      return Number(out.trim());
    }
    const dir = mkdtempSync(join(tmpdir(), 'bench-cli-'));
    try {
      const out = join(dir, outName);
      execFileSync(process.execPath, [EMULATOR, join(ROOT, deck), out, '-q', ...args], {
        cwd: ROOT, env, stdio: ['ignore', 'ignore', 'pipe'], timeout: 300000,
      });
      if (!existsSync(out)) throw new Error(`${deck}: no ${extname(outName)} produced`);
      return outName.endsWith('.zip') ? zipEntryCount(out) : pageCount(out);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  // One untimed render per deck, to record the workload signal and to fail loudly
  // BEFORE the timed loop — a tier that renders nothing would otherwise read as fast.
  const pages = new Map();
  for (const d of cliDatasets) {
    const n = renderOnce(d);
    if (!n) throw new Error(`${d.deck}: rendered 0 pages`);
    pages.set(d.name, n);
  }

  const bench = new Bench({ name: 'cli', warmup: false, time: 1, iterations: 3 });
  for (const d of cliDatasets) {
    bench.add(d.name, () => {
      const n = renderOnce(d);
      // A render that silently loses pages must not read as a win. Same guard the
      // diagram tier uses for a failed fence.
      if (n !== pages.get(d.name)) throw new Error(`${d.deck}: page count moved ${pages.get(d.name)} -> ${n}`);
    });
  }
  await bench.run();
  // tinybench CATCHES a throw from a task and files it on `task.result.error` — it does
  // not abort the run. So the page-count guard above, and any render failure, would
  // otherwise surface as a NaN mean that reads as a missing row rather than a failure.
  // Re-raise: a tier that failed to render must never be mistaken for a fast one.
  for (const t of bench.tasks) {
    if (t.result?.error) throw new Error(`cli tier · ${t.name}: ${t.result.error.message || t.result.error}`);
  }
  console.log('\n=== CLI · whole `lattice.js` render (node boot + browser + goto + encode) ===');
  console.table(bench.table());

  const summary = [];
  console.log('\n=== CLI SUMMARY ===');
  for (const d of cliDatasets) {
    const task = bench.getTask(d.name);
    const ms = mean(task);
    const slides = pages.get(d.name);
    console.log(`${d.name.padEnd(32)} ${(ms / 1000).toFixed(2)}s  ${slides} pages`);
    summary.push({ dataset: d.name, slides, ms, rmePct: task.result.latency.rme });
  }
  return { summary };
}

// ── baseline (commit) + variance-aware check ──────────────────────────────────
// Wall-clock numbers are machine-relative, so the baseline is a ratchet, not an
// absolute: --bless writes it, --check compares against it but never trips inside
// the variance band — max(tolerancePct, baseline RME + current RME) — only a real,
// out-of-noise slowdown fails. See engineering/workflow/performance.md §Performance.
const round2 = (n) => Math.round(n * 100) / 100;

/**
 * WHICH MACHINE THIS IS, for deciding whether a wall-clock comparison means
 * anything. Node MAJOR only: a patch bump should not invalidate a baseline, while a
 * major one changes V8 and legitimately should.
 */
function machineFingerprint() {
  return {
    node: `v${process.versions.node.split('.')[0]}`,
    platform: `${process.platform}/${process.arch}`,
    cpus: os.cpus().length,
    cpu: (os.cpus()[0]?.model || 'unknown').trim(),
  };
}
/**
 * Are these two runs comparable by WALL CLOCK?
 *
 * The fingerprint alone is not enough, and the reason is visible in this repo's
 * own committed baseline: its CPU reads `Intel(R) Xeon(R) Processor @ 2.80GHz` —
 * the MASKED model string a virtualized host reports. Two different cloud VMs of
 * genuinely different speed compare EQUAL on it, which would hand wall-clock
 * gating to a comparison that cannot support it: red-by-default, back again,
 * now wearing a same-machine authority claim. (And in a CPU-limited container
 * `os.cpus().length` reports the HOST's cores, so resizing the sandbox silently
 * changes the answer in the other direction.)
 *
 * So the CALIBRATION PROBE carries the second half, and this is the job it is
 * actually good at: not normalizing a comparison, but refusing one. If the probe
 * reads more than PROBE_BAND away from what the baseline recorded, the two runs
 * did not come off comparable silicon whatever the model strings say, and the
 * timing drops to reported-not-gated.
 */
const PROBE_BAND = 15; // %

const sameFingerprint = (a, b) => !!a && !!b
  && a.node === b.node && a.platform === b.platform && a.cpus === b.cpus && a.cpu === b.cpu;

function comparableMachine(base, here, probeNow) {
  if (!sameFingerprint(base.blessedOn, here)) return { ok: false, why: 'a different machine' };
  const probeBlessed = base.calibration?.ms;
  if (!probeBlessed || !probeNow) return { ok: false, why: 'no calibration probe to compare' };
  const delta = Math.abs((probeNow - probeBlessed) / probeBlessed) * 100;
  if (delta > PROBE_BAND) {
    return { ok: false, why: `the probe reads ${delta.toFixed(0)}% off the blessed value (band ±${PROBE_BAND}%) — same fingerprint, different speed` };
  }
  return { ok: true, why: '' };
}

// THE PUBLIC NUMBERS (NFR-PERF-003 on the Requirements page): a p95 for each public deck, with the machine and the
// condition it was measured in. The owner's rule (2026-12-19, command center event d3f0207f): "numbers are only
// useful if we spell out the machine they ran on and the condition it was in and the p95 numbers is what we would
// want". The render tier's 8–18 samples a row would make its p95 nearly its maximum, so the bless times these decks
// again in a pass of their own: warmup first and left out, then a fixed count at least MIN_P95_SAMPLES.
// Bless-only, and `bench-record.mjs` is imported here and nowhere else: perf-nightly copies this file alone into an
// older base tree and never blesses.
const PUBLIC_DATASETS = ['normal (jargon)', 'stress (jargon x6)'];
async function publicRenderRecord(render) {
  if (!wantBless) return null;
  const rec = await import('./bench-record.mjs');
  const iterations = rec.MIN_P95_SAMPLES + 10;
  const bench = new Bench({ name: 'public', warmup: true, warmupIterations: 5, time: 0, iterations, retainSamples: true });
  for (const name of PUBLIC_DATASETS) {
    const d = datasets.find((x) => x.name === name);
    const { engine, opts } = renderOf(d);
    bench.add(name, () => {
      engineThemes(engine)._cssCache.clear();
      resetMathMemo();
      return engine.render(d.src, d.theme, opts);
    });
  }
  const loadBefore = rec.loadNow();
  await bench.run();
  const loadAfter = rec.loadNow();
  const rows = {};
  for (const name of PUBLIC_DATASETS) {
    const samples = bench.getTask(name).result.latency.samples || [];
    if (samples.length < rec.MIN_P95_SAMPLES) throw new Error(`public row ${name}: ${samples.length} samples, fewer than ${rec.MIN_P95_SAMPLES}`);
    rows[name] = {
      slides: datasets.find((x) => x.name === name).slides,
      p95Ms: Math.round(rec.percentileNearestRank(samples, 95) * 10) / 10,
      p50Ms: Math.round(rec.percentileNearestRank(samples, 50) * 10) / 10,
      samples: samples.length,
    };
  }
  return {
    method: rec.PERCENTILE_METHOD,
    datasets: rows,
    machine: rec.machineRecord(),
    condition: rec.conditionRecord({ calibrationMs: render.calibration, loadBefore, loadAfter, samples: iterations }),
  };
}

/**
 * @param opts  The browser tiers' summaries, each present only when its flag was passed:
 *   `printSummary`, `sweepSummary`, `cliSummary`, `exportSummary`. An OBJECT rather than
 *   four more positionals — the signature was `(summary, printSummary, render, sweepSummary,
 *   cliSummary)`, with `render` wedged between two summaries, and a fifth tier is one
 *   transposition away from blessing the sweep rows into `printDatasets`.
 */
function blessBaseline(summary, render, opts = {}) {
  const { publicRecord, printSummary = null, sweepSummary = null, cliSummary = null, exportSummary = null, editSummary = null, flowchartSummary = null, calloutsSummary = null, cameraSummary = null, collageSummary = null, splitSummary = null, positionalSummary = null, themeSummary = null, filoSummary = null, memoSummary = null, titlesSummary, bootSummary = null, squadraSummary = null, cssCheckSummary = null, inlineSummary = null, inlineSkipped = null } = opts;
  // A bless restamps `blessedOn` (the render tier always runs), and `tierRows` would carry the prior
  // inline rows forward under that new stamp. `checkInlineRows` gates on the fingerprint alone, so
  // those rows would then gate a machine they were never measured on. Refuse instead.
  if (inlineSkipped === 'failed') {
    console.error('\nRefusing to bless: the inline-span timer failed, and its blessed rows would be re-filed under this machine. Fix the timer first.');
    process.exitCode = 1;
    return;
  }
  if (!summary.length) {
    console.error('\nRefusing to bless an empty baseline — the run produced no datasets.');
    process.exitCode = 1;
    return;
  }
  const out = {};
  for (const s of summary) {
    out[s.dataset] = {
      slides: s.slides,
      // `index` is what `--check` compares — machine-relative, so this file means the
      // same thing on the machine that wrote it and the one that reads it.
      index: round2(s.index),
      // `ms` is the absolute cost on the machine stamped below. It is what the
      // check compares ON THAT MACHINE — the tightest signal available, since the
      // index divides by a second measured quantity whose own noise would only
      // blur the one comparison that gates. `slidesPerSec` is human-only.
      ms: round2(s.ms),
      slidesPerSec: s.slidesPerSec,
      rmePct: round2(s.rmePct),
    };
  }
  const prior = existsSync(BASELINE)
    ? (() => { try { return JSON.parse(readFileSync(BASELINE, 'utf8')); } catch { return null; } })()
    : null;
  // EVERY BROWSER TIER IS BEHIND ITS OWN FLAG, so a bless that did not RUN a tier must
  // PRESERVE its rows rather than silently deleting them. That rule was written out four
  // separate times, once per tier, and a fifth copy is a fifth chance to forget the `else`
  // branch — which would make the next plain `npm run bench:bless` drop the rows.
  // `rows` is null/empty exactly when the tier did not run.
  const tierRows = (rows, key, shape) => (rows?.length
    ? Object.fromEntries(rows.map((s) => [s.dataset, shape(s)]))
    : prior?.[key]);

  const sweepOut = tierRows(sweepSummary, 'sweepDatasets', (s) => ({
    slides: s.slides,
    overflowing: s.overflowing,
    // BOTH numbers, deliberately. `scopedMs` alone would ratchet the current
    // cost; the pair records the SHAPE of the win, so a future change that
    // re-widens the scope shows up as the two converging rather than as a
    // slightly slower absolute number someone attributes to the machine.
    scopedMs: round2(s.scopedMs),
    unscopedMs: round2(s.unscopedMs),
    ratio: round2(s.ratio),
    // The completeness backstop in its steady state. Blessed so a change that
    // makes it expensive — the one thing that would invalidate keeping the
    // band at all — shows up in this file's diff.
    backstopMs: round2(s.backstopMs),
  }));
  const printOut = tierRows(printSummary, 'printDatasets', (s) => ({ slides: s.slides, ms: round2(s.ms), rmePct: round2(s.rmePct) }));
  // No `index` on any of the three browser tiers below: the calibration probe is a
  // markdown-it parse and says nothing about a whole CLI render (node boot + browser
  // launch + PDF encode) or a rasterize cycle, so these rows gate on absolute `ms` on
  // the blessing machine and are merely reported anywhere else.
  const cliOut = tierRows(cliSummary, 'cliDatasets', (s) => ({ slides: s.slides, ms: round2(s.ms), rmePct: round2(s.rmePct) }));
  // THE RASTERIZE TIER, blessed at last. It has had a `{ main, summary }` shape since
  // 2026-08-03 — given one precisely so it could be compared — and until now `main()`
  // handed that summary to the `--json` dump and to nothing else. The nightly
  // (`tools/perf-nightly-compare.mjs`) reads the dump and compares head vs base on one
  // runner, which catches a regression but leaves no durable record: HARD RULE #19(b)
  // wants the committed baseline's DIFF to be the before→after evidence, and an artifact
  // with a 14-day retention is not that. `slides` here is the number of slides actually
  // screenshotted (see the tier), so it is a workload signal this tier can vouch for.
  const exportOut = tierRows(exportSummary, 'exportDatasets', (s) => ({ slides: s.slides, ms: round2(s.ms), rmePct: round2(s.rmePct) }));
  // THE EDIT TIER BLESSES ITS WORK COUNTS, and `ms` only as commentary. `typesets`
  // and `burstTypesets` are integers a machine cannot change, so they gate exactly;
  // the two `ms` fields are what a human reads in the diff to see the size of the
  // win, and `checkBaseline` never compares them.
  // A run with no math memo produces `typesets: null`, which must never be BLESSED —
  // a null in the baseline reads as "no work per keystroke" and permanently disarms
  // the ratchet this tier exists for. Such a run preserves the prior rows instead.
  const editMeasured = editSummary?.length && editSummary.every((s) => s.typesets !== null);
  const editOut = tierRows(editMeasured ? editSummary : null, 'editDatasets', (s) => ({
    slides: s.slides,
    typesets: s.typesets,
    burstTypesets: s.burstTypesets,
    ms: round2(s.ms),
    scanMs: round2(s.scanMs),
    burstMs: round2(s.burstMs),
    ...(s.parses === null ? {} : { parses: s.parses, parseMs: round2(s.parseMs) }),
    ...(s.deckParses == null ? {} : { deckParses: s.deckParses, extraLines: s.extraLines }),
    ...(s.metaMs == null ? {} : { metaMs: round2(s.metaMs) }),
    ...(s.drawerMs == null ? {} : { drawerMs: round2(s.drawerMs) }),
  }));
  // THE FLOWCHART TIER BLESSES ITS WORK COUNTS; `ms` is commentary, as in the edit tier.
  const flowchartOut = tierRows(flowchartSummary?.length ? flowchartSummary : null, 'flowchartDatasets', (s) => ({
    calls: s.calls, routed: s.routed, bounded: s.bounded, hits: s.hits, ms: round2(s.ms),
  }));
  // THE PICTURE CALLOUTS TIER BLESSES ITS WORK COUNTS; `ms` is commentary, as in the flowchart tier.
  const calloutsOut = tierRows(calloutsSummary?.length ? calloutsSummary : null, 'calloutDatasets', (s) => ({
    lists: s.lists, flushes: s.flushes, ms: round2(s.ms),
  }));
  // THE SLIDE CAMERA TIER BLESSES ITS BYTES; `ms` is commentary, as in the flowchart tier.
  const cameraOut = tierRows(cameraSummary?.length ? cameraSummary : null, 'cameraDatasets', (s) => ({
    slides: s.slides, kb: s.kb, ms: round2(s.ms),
  }));
  // THE COLLAGE PACK TIER BLESSES ITS WORK COUNTS; `ms` is commentary, as in the flowchart tier.
  const collageOut = tierRows(collageSummary?.length ? collageSummary : null, 'collageDatasets', (s) => ({
    photos: s.photos, arrangements: s.arrangements, scored: s.scored, ms: round2(s.ms), p95: round2(s.p95),
  }));
  // THE SPLIT TIER BLESSES ITS WORK COUNTS; `ms` is the cost record, as in the collage tier.
  const splitOut = tierRows(splitSummary?.length ? splitSummary : null, 'splitDatasets', (s) => ({
    slides: s.slides, split: s.split, pages: s.pages, ms: round2(s.ms), p95: round2(s.p95),
  }));
  // THE POSITIONAL TIER BLESSES ITS WORK COUNTS; `ms` and `p95` are the cost record, as in the split tier.
  const positionalOut = tierRows(positionalSummary?.length ? positionalSummary : null, 'positionalDatasets', (s) => ({
    rules: s.rules, predicates: s.predicates, stamped: s.stamped, ms: round2(s.ms), p95: round2(s.p95),
  }));
  // THE THEME TIER BLESSES ITS WORK COUNTS; `ms` and `p95` are the cost record, as in the split tier.
  const themeOut = tierRows(themeSummary?.length ? themeSummary : null, 'themeDatasets', (s) => ({
    colors: s.colors, tokens: s.tokens, ms: round2(s.ms), p95: round2(s.p95),
  }));
  // THE FILO TIER BLESSES ITS WORK COUNTS; `ms` and `p95` are the cost record, as in the split tier.
  const filoOut = tierRows(filoSummary?.length ? filoSummary : null, 'filoDatasets', (s) => ({ ...s.work, ms: round2(s.ms), p95: round2(s.p95) }));
  // THE META-MEMO TIER BLESSES ITS WORK COUNT; `ms` is commentary.
  const memoOut = tierRows(memoSummary?.length ? memoSummary : null, 'memoDatasets', (s) => ({ ...s.work, ms: round2(s.ms), p95: round2(s.p95) }));
  // THE BOOT TIER BLESSES ITS WORK COUNTS; `ms` is the cost record, as in the meta-memo tier.
  // THE TITLES TIER BLESSES ITS WORK COUNTS; `ms` is the cost record, as in the meta-memo tier.
  const titlesOut = tierRows(titlesSummary, 'titlesDatasets', (s) => ({ ...s.work, ms: round2(s.ms), p95: round2(s.p95) }));
  const bootOut = tierRows(bootSummary?.length ? bootSummary : null, 'bootDatasets', (s) => ({ ...s.work, ms: round2(s.ms), p95: round2(s.p95) }));
  // THE SQUADRA TIER BLESSES ITS WORK COUNTS; `ms` is the cost record, as in the split tier.
  // THE CSS-CHECK TIER BLESSES ITS WORK COUNT; `ms` and `p95` are the cost record, as in the split tier.
  const cssCheckOut = tierRows(cssCheckSummary?.length ? cssCheckSummary : null, 'cssCheckDatasets', (s) => ({ findings: s.findings, ms: round2(s.ms), p95: round2(s.p95) }));
  const squadraOut = tierRows(squadraSummary?.length ? squadraSummary : null, 'squadraDatasets', (s) => ({
    passes: s.passes, applied: s.applied, findings: s.findings, ops: s.ops, ms: Math.round(s.ms * 1000) / 1000, p95: Math.round(s.p95 * 1000) / 1000,
  }));
  // THE INLINE-SPAN TIER BLESSES ITS PAIRED RATIO, which is what `checkInlineRows` compares; the
  // two ns columns ride along so the diff shows the size of a change in real units.
  const inlineOut = tierRows(inlineSummary, 'inlineDatasets', (s) => ({
    spans: s.spans, ratio: Math.round(s.ratio * 1000) / 1000, shippedNs: round2(s.shippedNs), kernelNs: round2(s.kernelNs),
  }));
  // A BLESS THAT ONLY MEASURED ONE TIER MUST NOT RESTAMP THE OTHERS' MACHINE.
  //
  // `blessedOn` and `calibration` are what `comparableMachine()` matches on, and
  // matching is what makes the render/print bands GATE rather than merely report.
  // A `bench:bless -- --sweep` run rewrote them to whichever box happened to run
  // the sweep tier, which silently demoted the render gate to "reported, not
  // gated" for everyone on the machine class that had blessed it — and left
  // `printDatasets`, preserved byte-identical from the previous bless, filed under
  // a fingerprint they were never measured on. A future run on THAT box would then
  // gate an 11-minute tier against numbers taken on different silicon: a
  // manufactured regression. Caught by the HARD RULE #25 checker.
  //
  // So the fingerprint follows the tier that actually ran. A render-tier bless
  // always runs (it is unconditional in main()), so it owns the stamp; a
  // sweep-only or print-only bless carries the previous one forward with the rows
  // it did not re-measure.
  const measuredRenderTier = !!summary?.length;
  const payload = {
    version: 2,
    note: 'Committed perf baseline for the owned render engine. Refresh with `npm run bench:bless`; '
      + 'compare with `npm run bench:check`. TWO SIGNALS: a moved `slides` count fails on any machine; '
      + 'TIMING gates only when the checking machine matches `blessedOn` AND reads the calibration probe '
      + 'within band — there it compares `ms`, the tightest signal. Anywhere else the timing is REPORTED '
      + 'as `index` (dataset ms ÷ probe ms, which divides clock speed out) and does not gate. '
      + 'See engineering/workflow/performance.md §Performance.',
    tolerancePct: TOLERANCE_PCT,
    // What the indices are relative to. Recorded so a reader can convert an index
    // back to this machine's milliseconds, and so a wildly different probe reading
    // on the checking machine is visible rather than silently folded in.
    calibration: measuredRenderTier || !prior?.calibration ? {
      probe: CALIBRATION,
      ms: round2(render?.calibration ?? 0),
      rmePct: round2(render?.calibrationRmePct ?? 0),
    } : prior.calibration,
    // WHO BLESSED IT — not decoration. `checkBaseline` asserts on wall-clock only
    // when this matches the machine doing the checking, because that is the only
    // case where a millisecond delta is a statement about the CODE.
    blessedOn: measuredRenderTier || !prior?.blessedOn ? machineFingerprint() : prior.blessedOn,
    datasets: out,
    // The public numbers' run: p95 per public deck, the machine and its condition (publicRenderRecord, run on every
    // bless). Descriptive: nothing reads it to decide a comparison.
    publicRun: publicRecord,
    // Print drawer rasterize→assemble split: full-rebuild vs cached-image re-place, per
    // deck. The re-place row being a fraction of full IS the durable record of the paper-
    // change optimization (HARD RULE #19). Blessed via `bench:bless -- --print`.
    ...(printOut ? { printDatasets: printOut } : {}),
    // The overflow/legibility sweep, scoped vs whole-document. The gap between
    // the two rows IS the before→after record for the sweep rework (HARD RULE
    // #19) — the "before" is not a number from an older commit, it is the old
    // SHAPE re-measured on the same page in the same run, so it stays comparable
    // on any machine. Blessed via `bench:bless -- --sweep`.
    ...(sweepOut ? { sweepDatasets: sweepOut } : {}),
    // The whole-CLI render, per deck, keyed by how many navigations the deck drives.
    // This is the ONLY row in the file that moves when the export path's `page.goto`
    // strategy changes, which is the point (HARD RULE #19(c)). Blessed via
    // `bench:bless -- --cli`.
    ...(cliOut ? { cliDatasets: cliOut } : {}),
    // The rasterize cycle, per deck. `slides` is what the browser actually screenshotted,
    // so a row that stopped doing its work fails as a WORKLOAD change before any timing is
    // compared. Blessed via `bench:bless -- --export`.
    ...(exportOut ? { exportDatasets: exportOut } : {}),
    ...(editOut ? { editDatasets: editOut } : {}),
    // The flowchart layout's replayed browser calls: full layouts routed, directions
    // ruled out by dagre alone, and cache hits, per page. Blessed on every bless.
    ...(flowchartOut ? { flowchartDatasets: flowchartOut } : {}),
    ...(calloutsOut ? { calloutDatasets: calloutsOut } : {}),
    ...(cameraOut ? { cameraDatasets: cameraOut } : {}),
    // The collage packer per photo set: arrangements kept and roots scored. Blessed on every bless.
    ...(collageOut ? { collageDatasets: collageOut } : {}),
    // The structural split over the gallery: slides split and pages emitted. Blessed on every bless.
    ...(splitOut ? { splitDatasets: splitOut } : {}),
    ...(positionalOut ? { positionalDatasets: positionalOut } : {}),
    // deriveTheme on a light and a dark essential set, every ramp strategy: work gated, timings recorded.
    ...(themeOut ? { themeDatasets: themeOut } : {}),
    // The undo history on the 134 KB deck: work counts gated, timings recorded. Blessed on every bless.
    ...(filoOut ? { filoDatasets: filoOut } : {}),
    // The slide-metadata memo on a deck of phone photos: characters copied per keystroke gated. Blessed on every bless.
    ...(memoOut ? { memoDatasets: memoOut } : {}),
    // undefined when the tier never ran and the baseline has none: JSON leaves the key out.
    titlesDatasets: titlesOut,
    // Loading the engine: modules evaluated and Intl formatters built at import gated, timings recorded. Blessed on every bless.
    ...(bootOut ? { bootDatasets: bootOut } : {}),
    // Squadra: the fix driver's passes and fixes, hostile-input ops, compile cost. Blessed on every bless.
    ...(squadraOut ? { squadraDatasets: squadraOut } : {}),
    // checkCss at each trust level, and the gates that call it: findings gated, timings recorded. Blessed on every bless.
    ...(cssCheckOut ? { cssCheckDatasets: cssCheckOut } : {}),
    // The inline-code dispatcher per span, as a paired ratio against the retired kernel.
    // Blessed on every bless.
    ...(inlineOut ? { inlineDatasets: inlineOut } : {}),
  };
  writeFileSync(BASELINE, JSON.stringify(payload, null, 2) + '\n');
  // One row per tier that wrote rows, in the order the baseline lists them; a table, not a branch per tier.
  const tierCounts = [
    [summary, 'render'], [printSummary, 'print'], [sweepSummary, 'sweep'], [cliSummary, 'cli'], [exportSummary, 'export'],
    [editSummary, 'edit'], [flowchartSummary, 'flowchart'], [calloutsSummary, 'picture callouts'], [cameraSummary, 'slide camera'],
    [collageSummary, 'collage'], [splitSummary, 'split'], [positionalSummary, 'positional'], [themeSummary, 'theme'], [filoSummary, 'filo'], [memoSummary, 'meta-memo'], [titlesSummary, 'titles'],
    [bootSummary, 'boot'], [squadraSummary, 'squadra'], [cssCheckSummary, 'css-check'], [inlineSummary, 'inline'],
  ];
  const wrote = tierCounts.filter(([rows], i) => i === 0 || rows?.length).map(([rows, name]) => `${rows.length} ${name}`);
  console.log(`\nBlessed baseline → test/benchmark/baseline.json (${wrote.join(' + ')} datasets).`);
}

/**
 * THE INLINE-SPAN CHECK. It compares the paired ratio (see `inlineSpanTier`), and it gates when the
 * machine FINGERPRINT matches the blessing one — not the calibration probe as well, which the
 * render rows need. The probe asks "is this machine running at the speed it was blessed at?", and
 * the ratio has already divided that out: both halves of every pair ran on the same few hundred
 * microseconds of the machine. What the ratio does not divide out is the CPU's design (a
 * different core can favor one column's branches over the other's), which is what the
 * fingerprint guards. Five `bench:check` runs of unchanged code read the two ratios within
 * −1.9%/+1.4% and −5.4%/+0.5%, and a 15-18 ns per-span regression read +27-32%, so the render
 * tier's 12% floor is the band.
 *
 * A second call with `confirming` (a Set of row names) re-checks only those rows and reports
 * nothing about drift; `main()` uses it to confirm a regression on a fresh measurement.
 */
function checkInlineRows(rows, base, here, confirming = null) {
  const out = { regressed: [], drift: false, won: false };
  const comparable = sameFingerprint(base.blessedOn, here);
  const band = base.tolerancePct ?? TOLERANCE_PCT;
  console.log(confirming ? '\n=== INLINE CHECK \u00b7 pass 2 (confirming) ===' : '\n=== INLINE CHECK \u00b7 paired ratio vs committed baseline ===');
  if (!comparable) console.log('  a different machine from the one that blessed it \u2014 the ratio is REPORTED, not gated.');
  console.log(`${'dataset'.padEnd(48)}${'base'.padStart(8)}${'now'.padStart(8)}${'\u0394%'.padStart(8)}${'band'.padStart(8)}  verdict`);
  for (const s2 of rows) {
    if (confirming && !confirming.has(s2.dataset)) continue;
    const b = base.inlineDatasets?.[s2.dataset];
    if (!b) {
      out.drift = true;
      console.log(`${s2.dataset.padEnd(48)}${'\u2014'.padStart(8)}${s2.ratio.toFixed(3).padStart(8)}${'\u2014'.padStart(8)}${'\u2014'.padStart(8)}  NEW (re-bless)`);
      continue;
    }
    if (b.spans !== s2.spans) {
      out.drift = true;
      console.log(`${s2.dataset.padEnd(48)}${String(b.spans).padStart(8)}${String(s2.spans).padStart(8)}${'\u2014'.padStart(8)}${'spans'.padStart(8)}  WORKLOAD CHANGED (re-bless)`);
      continue;
    }
    const deltaPct = ((s2.ratio - b.ratio) / b.ratio) * 100;
    let verdict = 'ok';
    if (deltaPct > band) {
      verdict = comparable ? 'REGRESSION' : 'slower (not gated)';
      if (comparable) out.regressed.push(s2.dataset);
    } else if (deltaPct < -band) {
      verdict = comparable ? 'win' : 'faster (not gated)';
      if (comparable) out.won = true;
    }
    console.log(`${s2.dataset.padEnd(48)}${b.ratio.toFixed(3).padStart(8)}${s2.ratio.toFixed(3).padStart(8)}${((deltaPct >= 0 ? '+' : '') + deltaPct.toFixed(1)).padStart(8)}${('\u00b1' + band.toFixed(0) + '%').padStart(8)}  ${verdict}`);
  }
  if (!confirming) {
    for (const name of Object.keys(base.inlineDatasets ?? {})) {
      if (!rows.some((s2) => s2.dataset === name)) {
        out.drift = true;
        console.log(`${name.padEnd(48)}${'\u2014'.padStart(8)}${'absent'.padStart(8)}${'\u2014'.padStart(8)}${'\u2014'.padStart(8)}  MISSING (re-bless)`);
      }
    }
  }
  return out;
}

/**
 * @param opts  `printSummary` / `sweepSummary` / `cliSummary` / `exportSummary`, each present
 *   only when its flag was passed — an object for the same reason `blessBaseline` takes one.
 * @param opts.confirming  A Set of dataset names. When present this is the SECOND
 *   pass of a two-pass timing check: only those datasets are compared, the
 *   workload/drift sweeps are skipped (pass 1 already settled them), and nothing
 *   sets an exit code — `main()` owns the verdict. See the two-pass note in main().
 */
function checkBaseline(summary, render, opts = {}) {
  const printSummary = opts.printSummary ?? null;
  const sweepSummary = opts.sweepSummary ?? null;
  const cliSummary = opts.cliSummary ?? null;
  const exportSummary = opts.exportSummary ?? null;
  const editSummary = opts.editSummary ?? null;
  const flowchartSummary = opts.flowchartSummary ?? null;
  const calloutsSummary = opts.calloutsSummary ?? null;
  const cameraSummary = opts.cameraSummary ?? null;
  const collageSummary = opts.collageSummary ?? null;
  const splitSummary = opts.splitSummary ?? null;
  const positionalSummary = opts.positionalSummary ?? null;
  const themeSummary = opts.themeSummary ?? null;
  const filoSummary = opts.filoSummary ?? null;
  const memoSummary = opts.memoSummary ?? null;
  const bootSummary = opts.bootSummary ?? null;
  const squadraSummary = opts.squadraSummary ?? null;
  const cssCheckSummary = opts.cssCheckSummary ?? null;
  const inlineSummary = opts.inlineSummary ?? null;
  const inlineSkipped = opts.inlineSkipped ?? null;
  const confirming = opts.confirming ?? null;
  const empty = { regressedDatasets: [], drift: false, won: false };
  if (!existsSync(BASELINE)) {
    console.error('\nNo baseline.json — run `npm run bench:bless` first.');
    process.exitCode = 1;
    return empty;
  }
  if (!summary.length) {
    console.error('\nNo benchmark results — the run produced no datasets (engine broken?).');
    process.exitCode = 1;
    return empty;
  }
  const base = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const tol = base.tolerancePct ?? TOLERANCE_PCT;
  // A version-1 baseline holds only absolute ms. Comparing those across machines is
  // the defect this replaced, so refuse rather than pretend: an unindexed baseline is
  // re-blessed, not reinterpreted.
  if (!(base.version >= 2)) {
    console.error('\nThe committed baseline predates machine-relative indexing (version < 2). '
      + 'Run `npm run bench:bless` and commit it — comparing its absolute milliseconds against '
      + 'this machine is exactly what #1382 removed.');
    process.exitCode = 1;
    return empty;
  }
  // TWO SIGNALS, and the whole point of #1382 is that they are not the same signal.
  //
  //   WORKLOAD — a dataset's slide count moved, or a row is new/missing. Machine-
  //   independent, always a real staleness, and the baseline row it invalidates has
  //   recorded nothing since. FAILS on any machine.
  //
  //   TIMING — a wall-clock delta. Only a statement about the CODE when the two
  //   numbers came off the same hardware. On a different machine it is a statement
  //   about the hardware, which is what made this gate red by default on a clean
  //   tree; there it is REPORTED and does not fail.
  //
  // That is the issue's "scope the gate to a pinned runner" without needing one: the
  // baseline records its own runner and the check self-scopes. It also matches how
  // the gate is actually used — bless, change, re-check — which happens on one
  // machine, where it keeps full teeth.
  const here = machineFingerprint();
  const verdictOnMachine = comparableMachine(base, here, render?.calibration);
  const comparable = verdictOnMachine.ok;
  console.log(confirming ? '\n=== PERF CHECK · pass 2 (confirming) ===' : '\n=== PERF CHECK · current vs committed baseline ===');
  if (base.calibration?.ms && render?.calibration) {
    const ratio = render.calibration / base.calibration.ms;
    console.log(`calibration probe: ${base.calibration.ms.toFixed(2)}ms blessed → ${render.calibration.toFixed(2)}ms here (${ratio.toFixed(2)}×)`);
  }
  if (comparable) {
    console.log(`same machine as the baseline (${here.platform}, ${here.cpus}× ${here.cpu}, node ${here.node}) — wall clock GATES`);
  } else {
    console.log(`blessed on: ${base.blessedOn?.platform ?? '?'}, ${base.blessedOn?.cpus ?? '?'}× ${base.blessedOn?.cpu ?? '?'}, node ${base.blessedOn?.node ?? '?'}`);
    console.log(`running on: ${here.platform}, ${here.cpus}× ${here.cpu}, node ${here.node}`);
    console.log(`NOT COMPARABLE (${verdictOnMachine.why}) — timing is REPORTED, not gated. Bless here first if you want it to gate.`);
  }
  // The two columns must be the two numbers Δ% is computed FROM, or the table reads
  // as arithmetic that does not add up: same-machine gates on wall clock, so
  // printing the index beside a ms delta showed 11.08 → 11.70 labeled +21.0%.
  const unit = comparable ? 'ms' : 'idx';
  console.log(`${'dataset'.padEnd(20)}${`base ${unit}`.padStart(10)}${`now ${unit}`.padStart(10)}${'Δ%'.padStart(8)}${'band'.padStart(8)}  verdict`);
  const regressedDatasets = [];
  let drift = false;
  let won = false;
  for (const s of summary) {
    if (confirming && !confirming.has(s.dataset)) continue;
    const b = base.datasets?.[s.dataset];
    if (!b) {
      drift = true;
      console.log(`${s.dataset.padEnd(20)}${'—'.padStart(10)}${s.ms.toFixed(1).padStart(10)}${'—'.padStart(8)}${'—'.padStart(8)}  NEW (re-bless)`);
      continue;
    }
    // A changed slide count means the workload itself moved — the ms delta would
    // be apples-to-oranges, so flag it as drift rather than compare timings.
    if (b.slides !== s.slides) {
      drift = true;
      console.log(`${s.dataset.padEnd(20)}${String(b.slides).padStart(10)}${String(s.slides).padStart(10)}${'—'.padStart(8)}${'slides'.padStart(8)}  WORKLOAD CHANGED (re-bless)`);
      continue;
    }
    // SAME machine → compare WALL CLOCK. It is the tightest signal available: the
    // index divides by a second measured quantity, so on the one comparison that
    // gates, the probe's own ±3% would only add noise.
    // DIFFERENT machine → compare the INDEX, which at least divides the clock-speed
    // difference out, and report rather than gate.
    const deltaPct = comparable
      ? ((s.ms - b.ms) / b.ms) * 100
      : ((s.index - b.index) / b.index) * 100;
    const band = Math.max(tol, (b.rmePct ?? 0) + (s.rmePct ?? 0)
      + (comparable ? 0 : (base.calibration?.rmePct ?? 0) + (render?.calibrationRmePct ?? 0)));
    let verdict = 'ok';
    if (deltaPct > band) {
      verdict = comparable ? 'REGRESSION' : 'slower (not gated)';
      if (comparable) regressedDatasets.push(s.dataset);
    } else if (deltaPct < -band) {
      verdict = comparable ? 'win' : 'faster (not gated)';
      if (comparable) won = true;
    }
    const sign = deltaPct >= 0 ? '+' : '';
    const [was, now] = comparable ? [b.ms, s.ms] : [b.index, s.index];
    console.log(
      `${s.dataset.padEnd(20)}${was.toFixed(2).padStart(10)}${now.toFixed(2).padStart(10)}${(sign + deltaPct.toFixed(1)).padStart(8)}${('±' + band.toFixed(1) + '%').padStart(8)}  ${verdict}`,
    );
  }
  if (!confirming) {
    for (const name of Object.keys(base.datasets ?? {})) {
      if (!summary.some((s) => s.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(20)}${'—'.padStart(10)}${'absent'.padStart(10)}${'—'.padStart(8)}${'—'.padStart(8)}  MISSING`);
      }
    }
  }

  // THE PRINT TIER, which this check used to bless and never read. `--bless` has always written
  // four `printDatasets` rows (print full / print re-place, for normal and charts) and `--check`
  // looped only `summary` — so the print path could double in cost with a green check, the same
  // blessed-but-never-compared hole the slice/deck baseline had. Only compared when THIS run
  // produced them (`--print`), so a plain `bench:check` is unchanged.
  //
  // IT SAYS PRINT NOW, AND IT MEANS IT. This block was headed `=== EXPORT CHECK ===` and its
  // comment said "the export tier" and "(`--export`)", while every line under it read
  // `printSummary` against `base.printDatasets` — the PRINT tier, fed from `print?.summary` in
  // `main()`. A reader comparing an export change against this output was reading the wrong
  // rows. The label is now the tier.
  //
  // The real `exportTier()` can now be blessed and checked (see the EXPORT CHECK block below);
  // it used to be neither, with `main()` handing its summary to the `--json` dump and nothing
  // else, even though the tier was given a `{ main, summary }` shape precisely so it could be
  // compared. THE RECORD IS NOW WRITTEN: `baseline.json` carries `exportDatasets` as of
  // 2026-08-25, so the block compares like the print and CLI tiers — same-machine only.
  //
  // "SAME MACHINE" IS NOT AUTOMATICALLY "THE MACHINE THAT BLESSED IT", and it is worth
  // knowing which silicon you are on before trusting the timing half. `comparableMachine()`
  // needs the fingerprint AND a probe within PROBE_BAND, and on a `@2.80GHz` sandbox the
  // probe swings ~39% run to run — a bless there stamped 4.94ms and an independent run on
  // the identical fingerprint read 3.78–3.85ms, 22% off, `slower (not gated)` on an
  // unchanged tree. On the `@2.10GHz` class the same probe reads within 2.9% and gates
  // cleanly, which is where these rows were blessed. What holds on ANY machine either way
  // is `slides`, the screenshot count below.
  // See `engineering/decisions/2026-08-25-calibration-probe-anticorrelation.md`.
  //
  // A DELIBERATELY WIDER BAND: these are whole rasterize cycles measured in tens of seconds, and
  // they are far more exposed to machine and I/O noise than an in-process render. 50% catches a
  // doubling — which is the failure worth having — without firing on a slow disk. The export and
  // CLI tiers share it, for the same reason.
  const EXPORT_BAND = 50;

  // A TIER THAT IS NOT YET PART OF THE COMMITTED BASELINE IS NOT DRIFT — and the difference
  // matters, because drift exits 1 on ANY machine. Drift means a blessed row has been recording
  // nothing: something rotted. A tier nobody has blessed has no rows to rot; it has a bless
  // nobody has run yet, and the honest verdict is "not blessed here", not "stale". Failing there
  // would ship a gate that is red the day it lands for anyone who passes the flag on a machine
  // that cannot bless (see `comparableMachine` — a probe out of band). A PARTLY blessed tier
  // still drifts normally, which is what keeps a newly ADDED row (one new dataset among three
  // blessed ones) red until someone blesses it.
  //
  // WHICH TIERS THOSE ARE IS DECLARED, NOT INFERRED, and the first cut got this wrong in a way
  // that opened a hole. It asked the BLOCK — `!block || !Object.keys(block).length` — which
  // cannot tell "never blessed" from "blessed once and since DELETED". Those are opposite
  // states: the second is exactly the "a blessed row nothing ever reads again" rot the MISSING
  // arms below exist to end, and it is reachable without hand-editing, because `blessBaseline`
  // drops all four browser blocks when the existing baseline fails `JSON.parse` (an unresolved
  // merge conflict, a truncated write — a pre-existing behavior). The silent drop was survivable
  // only because the next `bench:check` failed loudly; inferring from the block took that away
  // and made the pair silent end to end. Caught by the HARD RULE #25 checker.
  //
  // So the exception is a NAMED LIST of the tiers this repo has not blessed yet, and everything
  // else keeps failing loudly on an absent block.
  //
  // AN ENTRY DOES NOT RETIRE ITSELF — IT MUST BE REMOVED BY THE BLESS THAT EARNS IT. An earlier
  // note here claimed a stale name was "inert rather than a hole" because `neverBlessed` also
  // tests the block. That is true only while the block EXISTS, which is the one case that needs
  // no protection. Delete the whole block — the `JSON.parse` drop path two paragraphs up does
  // exactly that — and the stale name is what decides: the `!b` arm reads `unblessed` and prints
  // NOT BLESSED instead of setting drift, and the MISSING loop below iterates
  // `Object.keys(base.exportDatasets ?? {})`, which is empty, so it has nothing to report. A
  // stale entry therefore re-opens precisely the silent-drop hole the list was written to close.
  // The other three tiers fail loudly on a dropped block for exactly one reason: they are not
  // named here.
  //
  // The rasterize tier was the last name on the list and is blessed as of 2026-08-25, so the
  // list is empty and every tier now fails loudly on an absent block. Add a name here ONLY for
  // a tier that has never been blessed, and remove it in the same change that first blesses it.
  const TIERS_NOT_YET_BLESSED = new Set([]);
  const neverBlessed = (key) => TIERS_NOT_YET_BLESSED.has(key) && !Object.keys(base[key] ?? {}).length;

  // THE EDIT TIER. Gates on WORK, never on wall clock.
  //
  // `typesets` (real `katex.renderToString` calls per keystroke) and `burstTypesets`
  // are integers produced by the same code path on every machine, so they are
  // compared EXACTLY and gate everywhere — `comparable` is irrelevant to them, which
  // is the point of choosing a work count over a time. The two `ms` columns are
  // printed for the human reading a bless diff and are never compared; an edit-loop
  // wall clock would be exactly the flaky band HARD RULE #19 keeps out of the merge
  // train.
  //
  // A rise in `typesets` is the specific regression this exists to catch: a change
  // that makes a keystroke re-typeset math it did not need to. Note the direction —
  // a FALL is a win and still reports as a re-bless, because a blessed number that
  // no longer describes the code is stale whichever way it moved.
  if (editSummary?.length) {
    console.log('\n=== EDIT CHECK \u00b7 work per keystroke vs committed baseline ===');
    const unblessed = neverBlessed('editDatasets');
    if (unblessed) console.log('  no `editDatasets` in the baseline — REPORTING ONLY; run `npm run bench:bless` to start gating.');
    console.log(`${'dataset'.padEnd(28)}${'base tps'.padStart(10)}${'now tps'.padStart(10)}${'base burst'.padStart(12)}${'now burst'.padStart(11)}  verdict`);
    // A TREE WITH NO MATH MEMO CANNOT BE COMPARED, and it must say so rather than
    // crash or invent a verdict. `typesets` is `null` exactly when `HAS_MATH_MEMO` is
    // false — an older base worktree, which is a tree this harness is DESIGNED to run
    // in (perf-nightly copies it there). The first cut of F1's fix taught the PRINT
    // path about null and left the COMPARISON path alone, so `bench:check` died with
    // `Cannot read properties of null (reading 'toFixed')`, and the verdict it would
    // have computed was `fewer typesets — re-bless to ratchet`, i.e. a tree with no
    // memo at all reporting a perf WIN. Both are worse than reporting nothing.
    const tps = (v) => (v === null || v === undefined ? '  n/a' : v.toFixed(1));
    for (const s2 of editSummary) {
      const b = base.editDatasets?.[s2.dataset];
      if (s2.typesets === null || s2.burstTypesets === null) {
        console.log(`${s2.dataset.padEnd(28)}${tps(b?.typesets).padStart(10)}${'n/a'.padStart(10)}${String(b?.burstTypesets ?? '—').padStart(12)}${'n/a'.padStart(11)}  NOT COMPARABLE (no math memo in this tree)`);
        continue;
      }
      if (!b) {
        if (!unblessed) drift = true;
        console.log(`${s2.dataset.padEnd(28)}${'—'.padStart(10)}${s2.typesets.toFixed(1).padStart(10)}${'—'.padStart(12)}${String(s2.burstTypesets).padStart(11)}  ${unblessed ? 'NOT BLESSED' : 'NEW (re-bless)'}`);
        continue;
      }
      if (b.slides !== s2.slides) {
        drift = true;
        console.log(`${s2.dataset.padEnd(28)}${String(b.slides).padStart(10)}${String(s2.slides).padStart(10)}${'—'.padStart(12)}${'—'.padStart(11)}  SLIDE COUNT CHANGED (re-bless)`);
        continue;
      }
      const tpsMoved = Math.abs((b.typesets ?? 0) - s2.typesets) > 0.005;
      const burstMoved = (b.burstTypesets ?? 0) !== s2.burstTypesets;
      // `parses`: deck models the Studio's boundary readers build from nothing per keystroke. Compared only when both
      // sides have it (a base tree without the readers prints `n/a`); a row blessed before it existed re-blesses.
      const parsesKnown = s2.parses !== null && s2.parses !== undefined;
      const parsesNew = parsesKnown && b.parses === undefined;
      const parsesWorse = parsesKnown && !parsesNew && s2.parses > b.parses + 0.005;
      const parsesMoved = parsesKnown && !parsesNew && Math.abs(s2.parses - b.parses) > 0.005;
      // A baseline number this run could not measure (the readers failed to load) is drift, never a silent pass.
      const parsesLost = !parsesKnown && typeof b.parses === 'number';
      if (parsesNew || parsesLost) drift = true;
      // `deckParses` (a parse from nothing of more than one slide) and `extraLines` (lines such parses read past the edited
      // slide): gated the same way, so a reader that starts re-reading the deck from nothing per keystroke is a regression
      // even while `parses` holds at the one-slide read.
      const wideKnown = s2.deckParses != null && typeof b.deckParses === 'number';
      const wideWorse = wideKnown && (s2.deckParses > b.deckParses + 0.005 || s2.extraLines > b.extraLines + 0.005);
      const wideMoved = wideKnown && (Math.abs(s2.deckParses - b.deckParses) > 0.005 || Math.abs(s2.extraLines - b.extraLines) > 0.005);
      if (s2.deckParses != null && b.deckParses === undefined) drift = true;
      const worse = s2.typesets > (b.typesets ?? 0) + 0.005 || s2.burstTypesets > (b.burstTypesets ?? 0) || parsesWorse || wideWorse;
      const verdict = worse ? (parsesWorse || wideWorse ? 'REGRESSION (more parses from nothing)' : 'REGRESSION (more typesets)')
        : (tpsMoved || burstMoved || parsesMoved || wideMoved) ? 'less work — re-bless to ratchet' : parsesNew ? 'NEW parses column (re-bless)' : parsesLost ? 'parses NOT MEASURED (readers failed to load)' : 'ok';
      if (worse) regressedDatasets.push(s2.dataset);
      if (verdict.startsWith('less work')) won = true;
      console.log(
        `${s2.dataset.padEnd(28)}${(b.typesets ?? 0).toFixed(1).padStart(10)}${s2.typesets.toFixed(1).padStart(10)}${String(b.burstTypesets ?? 0).padStart(12)}${String(s2.burstTypesets).padStart(11)}  ${verdict}`,
      );
    }
    for (const name of Object.keys(base.editDatasets ?? {})) {
      if (!editSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(28)}${'—'.padStart(10)}${'absent'.padStart(10)}${'—'.padStart(12)}${'—'.padStart(11)}  MISSING (re-bless)`);
      }
    }
  }

  // THE FLOWCHART LAYOUT TIER. Gates on WORK, like the edit tier: more full layouts
  // routed, more dagre-only bounds, or fewer cache hits for the same replayed calls is a
  // regression on any machine; `ms` is printed, never compared.
  if (flowchartSummary?.length) {
    console.log('\n=== FLOWCHART CHECK \u00b7 layout work per page vs committed baseline ===');
    console.log(`${'dataset'.padEnd(40)}${'base routed'.padStart(12)}${'now'.padStart(6)}${'base hits'.padStart(11)}${'now'.padStart(6)}  verdict`);
    for (const s2 of flowchartSummary) {
      const b = base.flowchartDatasets?.[s2.dataset];
      if (!b) {
        drift = true;
        console.log(`${s2.dataset.padEnd(40)}${'—'.padStart(12)}${String(s2.routed).padStart(6)}${'—'.padStart(11)}${String(s2.hits).padStart(6)}  NEW (re-bless)`);
        continue;
      }
      if (b.calls !== s2.calls) {
        drift = true;
        console.log(`${s2.dataset.padEnd(40)}${String(b.routed).padStart(12)}${String(s2.routed).padStart(6)}${String(b.hits).padStart(11)}${String(s2.hits).padStart(6)}  CALL COUNT CHANGED (re-bless)`);
        continue;
      }
      const worse = s2.routed > b.routed || s2.bounded > b.bounded || s2.hits < b.hits;
      const moved = s2.routed !== b.routed || s2.bounded !== b.bounded || s2.hits !== b.hits;
      const verdict = worse ? 'REGRESSION (more layout work)' : moved ? 'less work — re-bless to ratchet' : 'ok';
      if (worse) regressedDatasets.push(s2.dataset);
      if (moved && !worse) won = true;
      console.log(`${s2.dataset.padEnd(40)}${String(b.routed).padStart(12)}${String(s2.routed).padStart(6)}${String(b.hits).padStart(11)}${String(s2.hits).padStart(6)}  ${verdict}`);
    }
    for (const name of Object.keys(base.flowchartDatasets ?? {})) {
      if (!flowchartSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(40)}${'—'.padStart(12)}${'absent'.padStart(6)}${'—'.padStart(11)}${'—'.padStart(6)}  MISSING (re-bless)`);
      }
    }
  }

  // THE PICTURE CALLOUTS TIER. Gates on WORK, like the flowchart tier: more layout flushes for the
  // same lists is a regression on any machine; `ms` is printed, never compared. Only compared when
  // THIS run produced it (`--callouts`).
  if (calloutsSummary?.length) {
    console.log('\n=== PICTURE CALLOUTS CHECK \u00b7 layout flushes per pass vs committed baseline ===');
    console.log(`${'dataset'.padEnd(52)}${'base'.padStart(6)}${'now'.padStart(6)}  verdict`);
    for (const s2 of calloutsSummary) {
      const b = base.calloutDatasets?.[s2.dataset];
      if (!b || b.lists !== s2.lists) {
        drift = true;
        console.log(`${s2.dataset.padEnd(52)}${(b ? String(b.flushes) : '—').padStart(6)}${String(s2.flushes).padStart(6)}  ${b ? 'LIST COUNT CHANGED' : 'NEW'} (re-bless)`);
        continue;
      }
      const verdict = s2.flushes > b.flushes ? 'REGRESSION (more layout flushes)' : s2.flushes < b.flushes ? 'less work — re-bless to ratchet' : 'ok';
      if (s2.flushes > b.flushes) regressedDatasets.push(s2.dataset);
      if (s2.flushes < b.flushes) won = true;
      console.log(`${s2.dataset.padEnd(52)}${String(b.flushes).padStart(6)}${String(s2.flushes).padStart(6)}  ${verdict}`);
    }
    for (const name of Object.keys(base.calloutDatasets ?? {})) {
      if (!calloutsSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(52)}${'—'.padStart(6)}${'absent'.padStart(6)}  MISSING (re-bless)`);
      }
    }
  }

  // THE SLIDE CAMERA TIER. Gates on BYTES, like the callouts tier gates on flushes: more stylesheet carried for the same
  // slides is a regression on any machine; `ms` is printed, never compared. Only compared when THIS run produced it (`--camera`).
  if (cameraSummary?.length) {
    console.log('\n=== SLIDE CAMERA CHECK · SVG KB per run vs committed baseline ===');
    console.log(`${'dataset'.padEnd(52)}${'base'.padStart(7)}${'now'.padStart(7)}  verdict`);
    for (const s2 of cameraSummary) {
      const b = base.cameraDatasets?.[s2.dataset];
      if (!b || b.slides !== s2.slides) {
        drift = true;
        console.log(`${s2.dataset.padEnd(52)}${(b ? String(b.kb) : '—').padStart(7)}${String(s2.kb).padStart(7)}  ${b ? 'SLIDE COUNT CHANGED' : 'NEW'} (re-bless)`);
        continue;
      }
      // 1 KB of slack: a picture's encoding can move a few bytes between Chrome builds.
      const verdict = s2.kb > b.kb + 1 ? 'REGRESSION (more stylesheet per shot)' : s2.kb < b.kb - 1 ? 'less work — re-bless to ratchet' : 'ok';
      if (s2.kb > b.kb + 1) regressedDatasets.push(s2.dataset);
      if (s2.kb < b.kb - 1) won = true;
      console.log(`${s2.dataset.padEnd(52)}${String(b.kb).padStart(7)}${String(s2.kb).padStart(7)}  ${verdict}`);
    }
    for (const name of Object.keys(base.cameraDatasets ?? {})) {
      if (!cameraSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(52)}${'—'.padStart(7)}${'absent'.padStart(7)}  MISSING (re-bless)`);
      }
    }
  }

  // THE COLLAGE PACK TIER. Gates on WORK, like the flowchart tier: more arrangements kept or
  // more roots scored for the same photos is a regression on any machine; `ms` is printed only.
  if (collageSummary?.length) {
    console.log('\n=== COLLAGE PACK CHECK \u00b7 search work per photo set vs committed baseline ===');
    console.log(`${'dataset'.padEnd(36)}${'base kept'.padStart(10)}${'now'.padStart(7)}${'base scored'.padStart(12)}${'now'.padStart(7)}  verdict`);
    for (const s2 of collageSummary) {
      const b = base.collageDatasets?.[s2.dataset];
      const row = (bk, bs) => `${s2.dataset.padEnd(36)}${String(bk).padStart(10)}${String(s2.arrangements).padStart(7)}${String(bs).padStart(12)}${String(s2.scored).padStart(7)}`;
      if (!b) {
        drift = true;
        console.log(`${row('\u2014', '\u2014')}  NEW (re-bless)`);
        continue;
      }
      const worse = s2.arrangements > b.arrangements || s2.scored > b.scored;
      const moved = s2.arrangements !== b.arrangements || s2.scored !== b.scored;
      const verdict = worse ? 'REGRESSION (more search work)' : moved ? 'less work \u2014 re-bless to ratchet' : 'ok';
      if (worse) regressedDatasets.push(s2.dataset);
      if (moved && !worse) won = true;
      console.log(`${row(b.arrangements, b.scored)}  ${verdict}`);
    }
    for (const name of Object.keys(base.collageDatasets ?? {})) {
      if (!collageSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(36)}${'\u2014'.padStart(10)}${'absent'.padStart(7)}  MISSING (re-bless)`);
      }
    }
  }

  // THE SPLIT TIER. Gates on WORK: a moved slide or page count is a behavior change, so it is drift
  // to re-bless with the PR saying why (the per-page record is `npm run split:golden:check`).
  if (splitSummary?.length) {
    console.log('\n=== SPLIT CHECK \u00b7 slides split and pages emitted vs committed baseline ===');
    for (const s2 of splitSummary) {
      const b = base.splitDatasets?.[s2.dataset];
      if (!b) {
        drift = true;
        console.log(`${s2.dataset.padEnd(30)}  NEW (re-bless)`);
        continue;
      }
      const moved = b.slides !== s2.slides || b.split !== s2.split || b.pages !== s2.pages;
      if (moved) drift = true;
      console.log(`${s2.dataset.padEnd(30)}  pages ${b.pages} \u2192 ${s2.pages}, split ${b.split} \u2192 ${s2.split}  ${moved ? 'MOVED (re-bless, and say why)' : 'ok'}`);
    }
    for (const name of Object.keys(base.splitDatasets ?? {})) {
      if (!splitSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(30)}  MISSING (re-bless)`);
      }
    }
  }

  // THE POSITIONAL TIER. Gates on WORK, like the split tier: a moved rule, predicate or stamp count is a behavior change
  // of the rewrite or the engine's stamp. Re-bless with the PR saying why.
  if (positionalSummary?.length) {
    console.log('\n=== POSITIONAL CHECK \u00b7 rules, predicates and stamps vs committed baseline ===');
    for (const x of positionalSummary) {
      const b = base.positionalDatasets?.[x.dataset];
      if (!b) {
        drift = true;
        console.log(`${x.dataset.padEnd(40)}  NEW (re-bless)`);
        continue;
      }
      const moved = b.rules !== x.rules || b.predicates !== x.predicates || b.stamped !== x.stamped;
      if (moved) drift = true;
      console.log(`${x.dataset.padEnd(40)}  stamped ${b.stamped} \u2192 ${x.stamped}, predicates ${b.predicates} \u2192 ${x.predicates}  ${moved ? 'MOVED (re-bless, and say why)' : 'ok'}`);
    }
    for (const name of Object.keys(base.positionalDatasets ?? {})) {
      if (!positionalSummary.some((x) => x.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(40)}  MISSING (re-bless)`);
      }
    }
  }

  // THE THEME TIER. Gates on WORK, like the split tier: a moved color or token count is a behavior change of the
  // derivation. Re-bless with the PR saying why.
  if (themeSummary?.length) {
    console.log('\n=== THEME CHECK \u00b7 colors converted and tokens out vs committed baseline ===');
    for (const s2 of themeSummary) {
      const b = base.themeDatasets?.[s2.dataset];
      if (!b) {
        drift = true;
        console.log(`${s2.dataset.padEnd(34)}  NEW (re-bless)`);
        continue;
      }
      const moved = b.colors !== s2.colors || b.tokens !== s2.tokens;
      if (moved) drift = true;
      console.log(`${s2.dataset.padEnd(34)}  colors ${b.colors} \u2192 ${s2.colors}, tokens ${b.tokens} \u2192 ${s2.tokens}  ${moved ? 'MOVED (re-bless, and say why)' : 'ok'}`);
    }
    for (const name of Object.keys(base.themeDatasets ?? {})) {
      if (!themeSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(34)}  MISSING (re-bless)`);
      }
    }
  }

  // THE FILO TIER. Gates on WORK, like the split tier: a moved count is a behavior change of the
  // history (what a step stores, what a stored history weighs, what narrowing saves). Re-bless with
  // the PR saying why.
  if (filoSummary?.length) {
    console.log('\n=== FILO CHECK \u00b7 work counts vs committed baseline ===');
    for (const s2 of filoSummary) {
      const b = base.filoDatasets?.[s2.dataset];
      if (!b) {
        drift = true;
        console.log(`${s2.dataset.padEnd(48)}  NEW (re-bless)`);
        continue;
      }
      const moved = Object.entries(s2.work).filter(([k, v]) => b[k] !== v);
      if (moved.length) drift = true;
      console.log(`${s2.dataset.padEnd(48)}  ${moved.length ? `MOVED ${moved.map(([k, v]) => `${k} ${b[k]} \u2192 ${v}`).join(', ')} (re-bless, and say why)` : 'ok'}`);
    }
    for (const name of Object.keys(base.filoDatasets ?? {})) {
      if (!filoSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(48)}  MISSING (re-bless)`);
      }
    }
  }

  // THE META-MEMO TIER. Gates on WORK: more characters copied per keystroke (a slide over the memo's cap is copied
  // again) or more chunk cuts (a deck cut again for every reader) is a regression; less is a win to re-bless.
  // THE BOOT TIER gates the same way: more modules evaluated or Intl formatters built at import is a regression.
  const checkWork = (title, rows, blessed) => {
    if (!rows?.length) return;
    console.log(`\n=== ${title} ===`);
    for (const s2 of rows) {
      const b = blessed?.[s2.dataset];
      if (!b) {
        drift = true;
        console.log(`${s2.dataset.padEnd(48)}  NEW (re-bless)`);
        continue;
      }
      const cols = Object.entries(s2.work).map(([k, v]) => ({ k, v, b: b[k] }));
      const unblessed = cols.filter((r) => typeof r.b !== 'number');
      const worse = cols.filter((r) => typeof r.b === 'number' && r.v > r.b);
      const less = cols.filter((r) => typeof r.b === 'number' && r.v < r.b);
      if (worse.length) regressedDatasets.push(s2.dataset);
      else if (less.length) won = true;
      if (unblessed.length) drift = true;
      const shown = cols.map((r) => `${r.k} ${r.b ?? '\u2014'} \u2192 ${r.v}`).join(', ');
      console.log(`${s2.dataset.padEnd(48)}  ${shown}  ${worse.length ? 'REGRESSION (more work)' : unblessed.length ? 'NEW column (re-bless)' : less.length ? 'less work \u2014 re-bless to ratchet' : 'ok'}`);
    }
    for (const name of Object.keys(blessed ?? {})) {
      if (!rows.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(48)}  MISSING (re-bless)`);
      }
    }
  };
  checkWork('META-MEMO CHECK \u00b7 work per keystroke vs committed baseline', memoSummary, base.memoDatasets);
  checkWork('TITLES CHECK \u00b7 work per pass vs committed baseline', opts.titlesSummary, base.titlesDatasets);
  checkWork('BOOT CHECK \u00b7 work at engine import vs committed baseline', bootSummary, base.bootDatasets);

  // THE CSS-CHECK TIER. Gates on WORK: the findings each row returns are deterministic, so a moved count is a behavior
  // change of the checks, to re-bless with the PR saying why.
  if (cssCheckSummary?.length) {
    console.log('\n=== CSS CHECK \u00b7 findings vs committed baseline ===');
    for (const s2 of cssCheckSummary) {
      const b = base.cssCheckDatasets?.[s2.dataset];
      if (!b) {
        drift = true;
        console.log(`${s2.dataset.padEnd(40)}  NEW (re-bless)`);
        continue;
      }
      const moved = b.findings !== s2.findings;
      if (moved) drift = true;
      console.log(`${s2.dataset.padEnd(40)}  findings ${b.findings} \u2192 ${s2.findings}  ${moved ? 'MOVED (re-bless, and say why)' : 'ok'}`);
    }
    for (const name of Object.keys(base.cssCheckDatasets ?? {})) {
      if (!cssCheckSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(40)}  MISSING (re-bless)`);
      }
    }
  }

  // THE SQUADRA TIER. Gates on WORK: passes, fixes applied, findings and ops are deterministic, so a
  // moved count is a behavior change to re-bless with the PR saying why; more ops is a regression.
  if (squadraSummary?.length) {
    console.log('\n=== SQUADRA CHECK \u00b7 driver passes, fixes and ops vs committed baseline ===');
    for (const s2 of squadraSummary) {
      const b = base.squadraDatasets?.[s2.dataset];
      if (!b) {
        drift = true;
        console.log(`${s2.dataset.padEnd(34)}  NEW (re-bless)`);
        continue;
      }
      const worse = s2.ops > b.ops || s2.passes > b.passes;
      const moved = b.passes !== s2.passes || b.applied !== s2.applied || b.findings !== s2.findings || b.ops !== s2.ops;
      if (worse) regressedDatasets.push(s2.dataset);
      else if (moved) drift = true;
      console.log(`${s2.dataset.padEnd(34)}  passes ${b.passes} \u2192 ${s2.passes}, applied ${b.applied} \u2192 ${s2.applied}, ops ${b.ops} \u2192 ${s2.ops}  ${worse ? 'REGRESSION (more work)' : moved ? 'MOVED (re-bless, and say why)' : 'ok'}`);
    }
    for (const name of Object.keys(base.squadraDatasets ?? {})) {
      if (!squadraSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(34)}  MISSING (re-bless)`);
      }
    }
  }

  if (inlineSkipped === 'failed') {
    // Drift, not a timing verdict: the rows recorded nothing this run, on any machine.
    drift = true;
    console.log('\n=== INLINE CHECK === the timer FAILED, so every blessed inline row recorded nothing (see the FAILED line above)');
  } else if (inlineSummary?.length) {
    const r = checkInlineRows(inlineSummary, base, here);
    regressedDatasets.push(...r.regressed);
    drift ||= r.drift;
    won ||= r.won;
  }

  // THE RASTERIZE TIER. Only compared when THIS run produced it (`--export`), so a plain
  // `bench:check` is unchanged. Same-machine-only and no calibration index, for the print
  // tier's reasons: the probe is a markdown-it parse and says nothing about the cost of
  // launching Chromium and encoding a few hundred PNGs.
  //
  // THE BAND IS FLAT 50%, NOT WIDENED BY RME, and that is deliberate even though these rows
  // carry an `rmePct`. The nightly comparator widens by the two arms' RME because it has two
  // measurements and no fixed reference; it then has to CAP the widening at 95, because the
  // 58-slide deck read 82% RME and `max(80, 82+82)` is a ±164 band on which an exact doubling
  // reported `ok` — the noisier the measurement, the weaker the gate. Here there is one
  // measurement against a blessed one, so there is nothing to gain from importing that
  // inversion: 50% catches a doubling and the RME is recorded in the file for a reader.
  if (exportSummary?.length) {
    console.log('\n=== EXPORT CHECK · rasterize cycle vs committed baseline ===');
    const unblessed = neverBlessed('exportDatasets');
    if (unblessed) console.log('  no `exportDatasets` in the baseline — REPORTING ONLY; run `npm run bench:bless -- --export` to start gating.');
    for (const s2 of exportSummary) {
      const b = base.exportDatasets?.[s2.dataset];
      if (!b) {
        if (!unblessed) drift = true;
        console.log(`${s2.dataset.padEnd(32)}${'—'.padStart(10)}${(s2.ms / 1000).toFixed(1).padStart(10)}s  ${unblessed ? 'NOT BLESSED' : 'NEW (re-bless)'}`);
        continue;
      }
      // `slides` is the count of slides this run actually SCREENSHOTTED, not a section count
      // another renderer reported — so a cycle that quietly stopped rasterizing fails here, on
      // any machine, before a single millisecond is compared. That failure used to read as a
      // spectacular win (see the tier's own note).
      if (b.slides !== s2.slides) {
        drift = true;
        console.log(`${s2.dataset.padEnd(32)}${String(b.slides).padStart(10)}${String(s2.slides).padStart(10)}   SLIDE COUNT CHANGED (re-bless)`);
        continue;
      }
      const d = ((s2.ms - b.ms) / b.ms) * 100;
      const verdict = d > EXPORT_BAND
        ? (comparable ? 'REGRESSION' : 'slower (not gated)')
        : d < -EXPORT_BAND ? (comparable ? 'win' : 'faster (not gated)') : 'ok';
      if (verdict === 'REGRESSION') regressedDatasets.push(s2.dataset);
      console.log(
        `${s2.dataset.padEnd(32)}${(b.ms / 1000).toFixed(2).padStart(9)}s${(s2.ms / 1000).toFixed(2).padStart(9)}s${((d >= 0 ? '+' : '') + d.toFixed(1)).padStart(8)}${('±' + EXPORT_BAND + '%').padStart(8)}  ${verdict}`,
      );
    }
    // The MISSING mirror the print, sweep and CLI tiers carry — a REMOVED export dataset would
    // otherwise leave a blessed row nothing ever reads again.
    for (const name of Object.keys(base.exportDatasets ?? {})) {
      if (!exportSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(32)}${'—'.padStart(10)}${'absent'.padStart(10)}   MISSING (re-bless)`);
      }
    }
  }

  if (printSummary?.length) {
    console.log('\n=== PRINT CHECK · current vs committed baseline ===');
    const unblessed = neverBlessed('printDatasets');
    if (unblessed) console.log('  no `printDatasets` in the baseline — REPORTING ONLY; run `npm run bench:bless -- --print` to start gating.');
    for (const s of printSummary) {
      const b = base.printDatasets?.[s.dataset];
      if (!b) {
        if (!unblessed) drift = true;
        console.log(`${s.dataset.padEnd(32)}${'—'.padStart(10)}${(s.ms / 1000).toFixed(1).padStart(10)}s  ${unblessed ? 'NOT BLESSED' : 'NEW (re-bless)'}`);
        continue;
      }
      if (b.slides !== s.slides) {
        drift = true;
        console.log(`${s.dataset.padEnd(32)}${String(b.slides).padStart(10)}${String(s.slides).padStart(10)}   WORKLOAD CHANGED (re-bless)`);
        continue;
      }
      // THE SAME MACHINE RULE AS THE RENDER TIER. This tier had no guard, so a
      // 115-second puppeteer baseline — the row most exposed to hardware of
      // anything here — still gated on absolute milliseconds wherever it ran,
      // which made "different machine → reported, not gated" false exactly where
      // it mattered most. These rows carry no calibration index (the probe is a
      // parse, and this tier is I/O-bound raster work it says nothing about), so
      // off-machine they are printed as raw seconds and simply do not gate.
      const d = ((s.ms - b.ms) / b.ms) * 100;
      const verdict = d > EXPORT_BAND
        ? (comparable ? 'REGRESSION' : 'slower (not gated)')
        : d < -EXPORT_BAND ? (comparable ? 'win' : 'faster (not gated)') : 'ok';
      if (verdict === 'REGRESSION') regressedDatasets.push(s.dataset);
      console.log(
        `${s.dataset.padEnd(32)}${(b.ms / 1000).toFixed(1).padStart(9)}s${(s.ms / 1000).toFixed(1).padStart(9)}s${((d >= 0 ? '+' : '') + d.toFixed(1)).padStart(8)}${('±' + EXPORT_BAND + '%').padStart(8)}  ${verdict}`,
      );
    }
    // The mirror of the render tier's MISSING pass, and it was left out of the first cut. A
    // RENAMED print dataset is caught above (`!b` → NEW), but a REMOVED one was not: the loop
    // only walks what this run produced, so dropping a deck from the print tier left its blessed
    // row in baseline.json forever with nothing ever reading it — the exact rot this block exists
    // to end. Only runs when the print tier actually ran, so a plain `bench:check` is unchanged.
    for (const name of Object.keys(base.printDatasets ?? {})) {
      if (!printSummary.some((s) => s.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(32)}${'—'.padStart(10)}${'absent'.padStart(10)}   MISSING (re-bless)`);
      }
    }
  }
  // THE FIT-SWEEP TIER. Only compared when THIS run produced it (`--sweep`), so a
  // plain `bench:check` is unchanged.
  //
  // WHAT GATES HERE IS THE RATIO, NOT THE MILLISECONDS. Absolute browser-probe
  // timings move with the machine like any other wall-clock number, but
  // `unscopedMs / scopedMs` is two measurements of the same page in the same run,
  // so the hardware divides out.
  //
  // AND IT GATES ON A FLOOR, NOT ON A PERCENTAGE OF THE BLESSED VALUE — which the
  // first cut got wrong, in the direction that produces a gate nobody can trust. A
  // ±40% band read `normal (jargon)` at 23.5× when blessed and 13.6× on the very
  // next run of the identical tree, and called it a REGRESSION. Nothing had
  // changed: `scopedMs` there is ~0.4ms, close enough to timer granularity that
  // 0.1ms of jitter is 25% of the reading, and the ratio inherits all of it.
  //
  // The failure actually worth catching is not "the ratio moved". It is "the sweep
  // stopped being scoped" — someone reinstates a whole-document scan, or widens
  // the band until it swallows the deck — and that collapses the ratio toward 1×
  // from anywhere in the 8–24× range these decks blessed at. A floor of 3× catches
  // every version of that and cannot be tripped by jitter on a sub-millisecond
  // measurement. The blessed ratio is still printed beside it, so a genuine drift
  // downward is visible to a reader before it reaches the floor; it just does not
  // fail the run on noise.
  const SWEEP_RATIO_FLOOR = 3;
  if (sweepSummary?.length) {
    console.log('\n=== FIT-SWEEP CHECK · scoped-vs-whole-document ratio ===');
    const unblessed = neverBlessed('sweepDatasets');
    if (unblessed) console.log('  no `sweepDatasets` in the baseline — the 3× floor below still gates; the blessed ratio is what is missing.');
    for (const s of sweepSummary) {
      const b = base.sweepDatasets?.[s.dataset];
      if (!b) {
        if (!unblessed) drift = true;
        console.log(`${s.dataset.padEnd(24)}${'—'.padStart(10)}${round2(s.ratio).toString().padStart(10)}×  ${unblessed ? 'NOT BLESSED' : 'NEW (re-bless)'}`);
        continue;
      }
      if (b.slides !== s.slides || b.overflowing !== s.overflowing) {
        drift = true;
        console.log(`${s.dataset.padEnd(24)}${`${b.slides}/${b.overflowing}`.padStart(10)}${`${s.slides}/${s.overflowing}`.padStart(10)}   WORKLOAD CHANGED (re-bless)`);
        continue;
      }
      const d = ((s.ratio - b.ratio) / b.ratio) * 100;
      const verdict = s.ratio < SWEEP_RATIO_FLOOR ? 'REGRESSION (scope widened)' : 'ok';
      if (verdict.startsWith('REGRESSION')) regressedDatasets.push(`${s.dataset} (sweep)`);
      console.log(
        `${s.dataset.padEnd(24)}${round2(b.ratio).toString().padStart(9)}×${round2(s.ratio).toString().padStart(9)}×`
        + `${((d >= 0 ? '+' : '') + d.toFixed(1)).padStart(8)}${(`floor ${SWEEP_RATIO_FLOOR}×`).padStart(10)}  ${verdict}`,
      );
    }
    for (const name of Object.keys(base.sweepDatasets ?? {})) {
      if (!sweepSummary.some((s) => s.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(24)}${'—'.padStart(10)}${'absent'.padStart(10)}   MISSING (re-bless)`);
      }
    }
  }
  // THE WHOLE-CLI TIER. Only compared when THIS run produced it (`--cli`), so a plain
  // `bench:check` is unchanged.
  //
  // The band is the print tier's, and for the print tier's reason: these are whole
  // multi-second process spawns — node boot, a browser launch, a PDF encode — far more
  // exposed to machine and I/O noise than an in-process render, and measured over only
  // 3 iterations. 50% catches a doubling, which is the failure worth having, without
  // firing on a slow disk. Same-machine-only for the same reason too: these rows carry
  // no calibration index, because a markdown-it parse says nothing about the cost of
  // booting Chromium.
  if (cliSummary?.length) {
    console.log('\n=== CLI CHECK · whole-emulator render vs committed baseline ===');
    const unblessed = neverBlessed('cliDatasets');
    if (unblessed) console.log('  no `cliDatasets` in the baseline — REPORTING ONLY; run `npm run bench:bless -- --cli` to start gating.');
    for (const s2 of cliSummary) {
      const b = base.cliDatasets?.[s2.dataset];
      if (!b) {
        if (!unblessed) drift = true;
        console.log(`${s2.dataset.padEnd(32)}${'—'.padStart(10)}${(s2.ms / 1000).toFixed(1).padStart(10)}s  ${unblessed ? 'NOT BLESSED' : 'NEW (re-bless)'}`);
        continue;
      }
      // `slides` here is the PDF PAGE COUNT, not the engine's section count — so this
      // row doubles as a pagination guard. A change that makes the render measure
      // layout before fonts settle re-paginates an auto-splitting deck, and that fails
      // on ANY machine, ahead of and independent of the timing comparison.
      if (b.slides !== s2.slides) {
        drift = true;
        console.log(`${s2.dataset.padEnd(32)}${String(b.slides).padStart(10)}${String(s2.slides).padStart(10)}   PAGE COUNT CHANGED (re-bless)`);
        continue;
      }
      const d = ((s2.ms - b.ms) / b.ms) * 100;
      const verdict = d > EXPORT_BAND
        ? (comparable ? 'REGRESSION' : 'slower (not gated)')
        : d < -EXPORT_BAND ? (comparable ? 'win' : 'faster (not gated)') : 'ok';
      if (verdict === 'REGRESSION') regressedDatasets.push(s2.dataset);
      console.log(
        `${s2.dataset.padEnd(32)}${(b.ms / 1000).toFixed(2).padStart(9)}s${(s2.ms / 1000).toFixed(2).padStart(9)}s${((d >= 0 ? '+' : '') + d.toFixed(1)).padStart(8)}${('±' + EXPORT_BAND + '%').padStart(8)}  ${verdict}`,
      );
    }
    // The MISSING mirror, as on the print and sweep tiers — a REMOVED cli dataset would
    // otherwise leave a blessed row nothing ever reads again.
    for (const name of Object.keys(base.cliDatasets ?? {})) {
      if (!cliSummary.some((s2) => s2.dataset === name)) {
        drift = true;
        console.log(`${name.padEnd(32)}${'—'.padStart(10)}${'absent'.padStart(10)}   MISSING (re-bless)`);
      }
    }
  }
  // DRIFT FAILS ON ANY MACHINE, and that is the second half of #1382. A slide count
  // is machine-independent, so a moved one is unambiguous staleness — and the row it
  // invalidates has recorded nothing since it moved. It used to exit 0 with a note,
  // which is how `charts` sat blessed at 14 slides against a 15-slide deck for a
  // month with `bench:check` printing the fix every time it ran.
  if (drift) {
    console.error('\nWorkload/dataset set drifted from baseline — the affected rows have been recording nothing. '
      + 'Run `npm run bench:bless` and commit the updated baseline.');
    process.exitCode = 1;
  }
  // A TIMING regression is NOT failed here — `main()` confirms it with a second
  // measurement first (see the two-pass note there). Drift is, because a slide
  // count does not vary run to run.
  if (!regressedDatasets.length && !drift) {
    console.log(won
      ? '\nFaster than baseline (beyond the band) — run `npm run bench:bless` to ratchet the baseline so this win holds.'
      : '\nWithin variance band — no regression.');
  }
  return { regressedDatasets, drift, won };
}

async function main() {
  const render = await renderTier();
  // Right after the render tier, from the same process state: timed after the other tiers, the same decks read
  // about 36% slower (measured 2026-12-19: p50 167 ms against the tier's 124 ms mean), a tired process, not the engine.
  const publicRecord = await publicRenderRecord(render);
  // In-process and cheap (~2s), so it runs unconditionally like the render tier
  // rather than hiding behind a flag — a warm-path regression should be visible
  // on a plain `npm run bench`.
  const edit = await editTier();
  // In-process too (~5s), and blessed: it is the flowchart layout's HARD RULE #19 record.
  const flow = await flowchartTier();
  // In-process (~3s), and blessed on its work counts: the collage packer's HARD RULE #19 record.
  const collage = await collageTier();
  // In-process (~3s), and blessed on its work counts: the structural split's cost record (Fluid).
  const split = await splitTier();
  // In-process (~5s), and blessed on its work counts: the positional rewrite's HARD RULE #19 record.
  const positionalT = await positionalTier();
  // In-process (~3s), REPORTED only: the code door's HTML reader on hostile slides (its gate is the unit test's work count).
  const slideFactsT = await slideFactsTier();
  // In-process (~15s), and blessed on its work counts: deriveTheme's HARD RULE #19 record.
  const themeT = await themeTier();
  // In-process (~3s), and blessed on its work counts: the undo history's HARD RULE #19 record.
  const filoT = await filoTier();
  // In-process (~1s), and blessed on its work count: the slide-metadata memo's HARD RULE #19 record.
  const memoT = await memoTier();
  // In-process (~1s), and blessed on its work counts: a title's text and runs, HARD RULE #19 record.
  const titlesT = await titlesTier();
  // Fresh processes (~2s), and blessed on its work counts: the engine's boot cost, HARD RULE #19 record.
  const bootT = await bootTier();
  // In-process (~3s), and blessed on its work counts: Squadra's HARD RULE #19 record.
  const squadra = await squadraTier();
  // In-process (~10s), and blessed on its work counts: Segno's CSS trust levels' HARD RULE #19 record.
  const cssCheck = await cssCheckTier();
  // Its own process (~5s), and blessed: the inline-code dispatcher's HARD RULE #19 record.
  const inline = await inlineSpanTier(inlineRuns);
  // Its own process (~60s), GATED on absolute budgets, not the baseline: Lente's keystroke through the deck's Doc
  // (2026-12-11-lente-deck-state-machine.md §7). A base tree without it skips the group.
  const lente = await lenteTierOwnProcess();
  const exp = wantExport ? await exportTier() : null;
  const sweep = wantSweep ? await sweepTier() : null;
  const callouts = wantCallouts ? await calloutsTier() : null;
  const camera = wantCamera ? await cameraTier() : null;
  const print = wantPrint ? await printTier() : null;
  const diagrams = wantDiagrams ? await diagramTier() : null;
  const cli = wantCli ? await cliTier() : null;
  if (wantBless) {
    blessBaseline(render.summary, render, {
      publicRecord,
      printSummary: print?.summary, sweepSummary: sweep?.summary, cliSummary: cli?.summary, exportSummary: exp?.summary, editSummary: edit?.summary, flowchartSummary: flow?.summary, calloutsSummary: callouts?.summary, cameraSummary: camera?.summary, collageSummary: collage?.summary, splitSummary: split?.summary, positionalSummary: positionalT?.summary, themeSummary: themeT?.summary, filoSummary: filoT?.summary, memoSummary: memoT?.summary, titlesSummary: titlesT?.summary, bootSummary: bootT?.summary, squadraSummary: squadra?.summary, cssCheckSummary: cssCheck?.summary, inlineSummary: inline.summary, inlineSkipped: inline.skipped,
    });
  }
  if (wantCheck && lente?.t.skipped) {
    // A group that could not load measured nothing: that is not a pass (a tree that predates it has no module, and
    // `lente` is null then).
    console.error(`\nLente rows skipped: ${lente.t.skipped}.`);
    process.exitCode = 1;
  } else if (wantCheck && lente?.over.length) {
    // §7's gate is a budget, read as the median of five runs' p95 inside the group, so no second pass is owed here.
    console.error(`\nLente over its §7 budget: ${lente.over.join(', ')}.`);
    process.exitCode = 1;
  }
  if (wantCheck && wantBless) {
    console.warn('\n--check skipped: ran with --bless, which would compare the just-written baseline against itself.');
  } else if (wantCheck) {
    // TWO-PASS TIMING. Pass 1 measures; a REGRESSION verdict then earns a second
    // measurement before it is allowed to fail the run, and only a dataset that
    // regresses in BOTH passes exits 1.
    //
    // Why: "same machine" is a hardware fingerprint, and on a shared or virtualized
    // one it does not imply the same machine STATE. Measured on this repo's own
    // cloud sandbox, two runs of an identical tree came in at 65.1ms and 56.3ms for
    // `normal (jargon)` — 15% apart, against a ±12% band — because the first
    // followed a test sweep and the box was still busy. The calibration probe sees
    // some of that (4.59 → 5.10ms) but not all of it: contention hits a 58-slide
    // render harder than a 2200-line parse, so no single divisor rescues one
    // sample. A second sample does. That is the same failure #1382 was filed for —
    // `bench:check` red on a tree nobody had changed — and shipping a gate that
    // reproduces it under load would be the bug in a new costume.
    //
    // Cost is paid only when something already looks red, so a green run is
    // unchanged. Noise is not correlated across passes; a real regression is.
    const pass1 = checkBaseline(render.summary, render, {
      printSummary: print?.summary, sweepSummary: sweep?.summary, cliSummary: cli?.summary, exportSummary: exp?.summary, editSummary: edit?.summary, flowchartSummary: flow?.summary, calloutsSummary: callouts?.summary, cameraSummary: camera?.summary, collageSummary: collage?.summary, splitSummary: split?.summary, positionalSummary: positionalT?.summary, themeSummary: themeT?.summary, filoSummary: filoT?.summary, memoSummary: memoT?.summary, titlesSummary: titlesT?.summary, bootSummary: bootT?.summary, squadraSummary: squadra?.summary, cssCheckSummary: cssCheck?.summary, inlineSummary: inline.summary, inlineSkipped: inline.skipped,
    });
    if (pass1.regressedDatasets.length) {
      // ONLY THE RENDER TIER IS RE-MEASURED. `renderTier()` is what pass 2 runs, and it is
      // the cheap in-process one; the BROWSER tiers are not re-run on a hunch — the print arm
      // is ~11 minutes, the export arm ~3, and the CLI tier spawns a fresh browser per
      // iteration. A regression in any of them stands on pass 1 alone, which their ±50% band
      // (and the sweep's 3× floor) is already sized for.
      //
      // The split is BY NAME, which is why every browser tier prefixes its dataset names
      // (`export · `, `print full · `, `cli · `) and the sweep suffixes `(sweep)`. A tier
      // that reused the render tier's names verbatim would land inside `render.summary`,
      // be handed to a second RENDER pass that of course does not reproduce it, and be
      // reported as "not reproduced — machine load, not code".
      //
      // AND THE SPLIT DECIDES WHETHER PASS 2 RUNS AT ALL. It used to happen after an
      // unconditional `renderTier()`, so a run where ONLY a browser tier regressed spent a
      // second render tier to confirm nothing — announcing "Re-measuring 1 regressed
      // dataset(s)" about a dataset pass 2 then skips, since `confirming` matches no render
      // row. Unreachable while nothing but the render tier could regress on a plain
      // `bench:check`; reachable the moment the export tier gates.
      const renderRegressed = pass1.regressedDatasets.filter((n) => render.summary.some((s) => s.dataset === n));
      // The inline rows are re-measured too: their tier costs ~3s and is as exposed to a busy
      // machine as the render tier, so they earn the same second sample.
      const inlineRegressed = pass1.regressedDatasets.filter((n) => inline.summary.some((s) => s.dataset === n));
      const browserTierRegressed = pass1.regressedDatasets.filter((n) => !renderRegressed.includes(n) && !inlineRegressed.includes(n));
      let confirmedTwice = [...renderRegressed];
      const inlineOnePass = [];
      if (renderRegressed.length) {
        console.log(`\nRe-measuring ${renderRegressed.length} regressed dataset(s) to separate a real slowdown from machine load…`);
        const second = await renderTier();
        const again = checkBaseline(second.summary, second, { confirming: new Set(renderRegressed) });
        confirmedTwice = renderRegressed.filter((n) => again.regressedDatasets.includes(n));
      }
      if (inlineRegressed.length) {
        console.log(`\nRe-measuring ${inlineRegressed.length} regressed inline row(s)\u2026`);
        const second = await inlineSpanTier();
        if (second.skipped) {
          // No second measurement is not a cleared one: the rows stand on pass 1, and say so.
          inlineOnePass.push(...inlineRegressed);
        } else {
          const again = checkInlineRows(second.summary, JSON.parse(readFileSync(BASELINE, 'utf8')), machineFingerprint(), new Set(inlineRegressed));
          confirmedTwice.push(...inlineRegressed.filter((n) => again.regressed.includes(n)));
        }
      }
      const confirmed = [...browserTierRegressed, ...confirmedTwice, ...inlineOnePass];
      const cleared = pass1.regressedDatasets.filter((n) => !confirmed.includes(n));
      if (cleared.length) {
        console.log(`\nNot reproduced on the second pass (machine load, not code): ${cleared.join(', ')}`);
      }
      if (confirmed.length) {
        // NAME THE EVIDENCE EACH ROW RESTS ON. A render row is confirmed on TWO passes; a
        // browser row stands on ONE, because its tier is not re-measured. Reporting the pair
        // under one "confirmed on two passes" banner claimed a second measurement that never
        // happened — and once a browser-tier regression can be the ONLY thing red (which the
        // export tier now makes reachable on a plain `bench:check -- --export`), the whole
        // sentence was untrue.
        const parts = [];
        if (confirmedTwice.length) parts.push(`${confirmedTwice.join(', ')} — confirmed on two passes`);
        if (inlineOnePass.length) parts.push(`${inlineOnePass.join(', ')} — one pass, the inline timer failed on pass 2`);
        // The non-render regressions split again, because they stand on one pass for
        // OPPOSITE reasons and saying "browser tier" about both is simply untrue. A
        // browser tier is not re-measured because it is expensive (print is ~11
        // minutes). The EDIT tier is in-process and costs ~2s — it is not re-measured
        // because it gates on `typesets`, a deterministic integer that cannot vary
        // between two passes on the same tree. Reporting the cheap deterministic one
        // as "a browser tier" misattributes both the cost and the reason.
        // The flowchart tier gates on deterministic counts too, so it reads like the edit tier.
        const countTier = (n) => n.startsWith('edit \u00b7 ') || n.startsWith('flowchart \u00b7 ') || n.startsWith('collage pack \u00b7 ') || n.startsWith('squadra \u00b7 ');
        const editRegressed = browserTierRegressed.filter(countTier);
        const trueBrowserRegressed = browserTierRegressed.filter((n) => !countTier(n));
        if (trueBrowserRegressed.length) parts.push(`${trueBrowserRegressed.join(', ')} — one pass, the browser tiers are not re-measured`);
        if (editRegressed.length) parts.push(`${editRegressed.join(', ')} — one pass; these tiers gate on deterministic work counts, so a second pass cannot differ`);
        console.error(`\nPerf regression beyond the variance band: ${parts.join('; ')}. `
          + 'Investigate, or re-bless if the change is intentional and justified in the PR.');
        process.exitCode = 1;
      } else if (!pass1.drift) {
        console.log('\nWithin variance band — no regression.');
      }
    }
  }
  // `cli` joins the --json dump for symmetry with the other tiers and so a future
  // head-vs-base comparator can read it. It is NOT wired into the nightly today:
  // tools/perf-nightly-compare.mjs has arms for render/export/print/inline only, and
  // perf-nightly.yml invokes `--json --export`, never `--cli`. Wiring it there is a
  // separate change — this line only makes the data available.
  // `edit` joins the dump for the same reason `cli` does — symmetry, and so the
  // nightly (`tools/perf-nightly-compare.mjs`, via `--json`) can see it at all.
  // Without it the nightly paid the tier's ~2s on BOTH arms and discarded the
  // result, leaving the memo's regression guard reachable only when a human typed
  // `npm run bench:check`. The comparator does not read it yet; shipping the data
  // is the half that belongs to this file.
  if (asJson) console.log('\n' + JSON.stringify({ render, edit, flowchart: flow, callouts, camera, collage, split, slideFacts: slideFactsT, theme: themeT, squadra, inline, lente: lente?.t ?? null, export: exp, print, diagrams, cli }, null, 2));
  const missing = [
    !wantExport && '--export (rasterize tier, ~2 min)',
    !wantPrint && '--print (print re-place tier, ~11 min)',
    !wantDiagrams && '--diagrams (Mermaid render worker, ~30 s)',
    !wantCli && '--cli (whole-emulator render, ~25 s)',
    !wantCallouts && '--callouts (picture callouts placement, ~10 s)',
    !wantCamera && '--camera (slide camera, page sheet vs the slide\'s own, ~40 s)',
  ].filter(Boolean);
  console.log('\nDone.' + (missing.length ? ` (pass ${missing.join(' and ')} to time them too.)` : ''));
}

main();
