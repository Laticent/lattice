// Visual regression gate — engine-parity's single-renderer successor.
// Render every committed deck fresh, pixel-diff it against its golden PDF, and fail on unblessed drift.
//
// WHY. While marp existed, tools/engine-parity.mjs rendered every gallery
// through BOTH marp-core and the owned feybon-engine and asserted they
// pixel-match — marp was the external oracle ("correct" = "matches marp").
// Once marp is gone the engine IS canonical, so "diverges from marp" stops
// meaning anything. The gate's nature changes from PARITY (do two renderers
// agree?) to REGRESSION (did our render change from the blessed version?).
// See engineering/decisions/2026-06-12-p4-regression-gate-retire-marp.md.
//
// The goldens are the committed gallery PDFs we already ship for human review
// (lib/layouts/**/<name>.gallery.{light,dark}.pdf — 65 galleries × 2 moods).
// No new image tree. The gate renders each gallery FRESH through the emulator
// (the same path build-galleries.js blesses with), rasterizes both the fresh
// render and the committed golden to pixels, and diffs with a small AA
// tolerance. It NEVER byte-compares PDFs. Two renders on ONE machine ARE now
// byte-identical (lib/core/pdf-timestamps.js pinned the clock, the only thing
// that was churning), but a golden blessed on a DIFFERENT machine is not: Skia
// rasterizes the PDF's photo layer through CPU-dispatched code paths. The tolerance
// absorbs most of that, NOT all of it. The §7.1 spike's 0 px was same-machine-class.
// Measured 2026-11-27, a sandbox drifted 0.10–0.30% of a page from runner-blessed deck
// goldens with no source change. Every content stream and font matched; only the raster
// photo XObjects differed. Chrome 157 (CI's pinned build) and 158 wrote byte-identical
// PDFs, so the browser version was not the cause. Hence the host line every run prints,
// and `--control` (below), which tells that band from a source change on this machine.
//
// PIXELS ARE NOT THE WHOLE GOLDEN. A golden whose pixels did not move is also compared on what it
// SAYS: metadata, XMP, language, font names and each page's words (tools/lib/golden-content.mjs,
// engineering/decisions/2026-12-24-golden-content-drift.md). A change there is DRIFT, promoted the
// same way, so a rename that reaches only the Producer, or a word under the floor, still lands.
//
// GREEN = the committed golden still matches a fresh render (the author blessed
// correctly). RED = unblessed drift — CSS/source changed but a deck's committed
// PDF is stale. The nightly bless bot (tools/golden-bless.mjs) runs this gate with
// `--jobs auto --promote`, which checks every golden and keeps the fresh render of what
// drifted; pull requests no longer commit PDFs (goldens step 3). `--bless` (delegating to
// build-galleries.js / build-bucket-galleries.js for galleries) is for a local look.
//
// Sibling render paths (HARD RULE 1): feybon.js (this gate's render,
// via lib/engine) and dist/feybon-runtime.js (vscode preview / published HTML).
//
// TWO SCOPES (#1379). `galleries` is the light/dark pairs under lib/ described above.
// `decks` is every OTHER committed PDF with a sibling deck — examples/, exemplars/,
// design/, palettes/, the CI baseline — 185 artifacts that had no watcher reading their
// bytes at all. Default is BOTH, because a gate that silently covers a third of the
// committed corpus is the defect this one exists to catch.
//
// Usage:
//   node tools/regression-gate.mjs                      # everything (~50 min, 4 cores, one worker per core)
//   node tools/regression-gate.mjs --scope galleries    # the pre-#1379 run
//   node tools/regression-gate.mjs --scope decks        # the newly-watched 185
//   node tools/regression-gate.mjs --only kpi           # one gallery (layout or bucket)
//   node tools/regression-gate.mjs --only examples/pricing   # one deck golden
//   node tools/regression-gate.mjs --bless              # GALLERIES only (see below)
//   node tools/regression-gate.mjs --scope decks --bless [--only examples/x]
//
// `--bless` with no `--scope` means GALLERIES, deliberately: `npm run bless` is documented
// as re-rendering the gallery goldens, and letting it reach the deck scope made it a
// 35-minute sweep that silently banked unrelated example-PDF drift into your commit. The
// deck bless is opt-in. (The CHECK default stays `all`.)
//   node tools/regression-gate.mjs --json               # machine-readable report
//   node tools/regression-gate.mjs --jobs 1             # one unit at a time (default auto: one worker per core)
//   node tools/regression-gate.mjs --promote            # check, and keep the fresh render of
//                                                       # every golden that drifted (the nightly bless)
//   node tools/regression-gate.mjs --only examples/x --control
//                                                       # re-render each drift at the commit its golden was
//                                                       # rendered from, HERE: "cross-machine band" (passes
//                                                       # only for a nightly bless with unchanged deps;
//                                                       # refused under stale render builds or FEYBON_*),
//                                                       # "source drift" or "unavailable" (fail). ~50 s per
//                                                       # commit tree + two renders per drift, one at a time
//                                                       # (it ignores --jobs); tools/lib/regress-control.mjs
//
// `--jobs N` runs each gallery or deck golden in its own child process, N at a time. Each
// render launches its own browser, so the units are independent; measured 2026-11-08 in the
// 4-core sandbox, four gallery checks took 13 s side by side against 29 s one after another.
// The default is `auto`: one at a time, the full corpus ran past `tools/wait-for.sh`'s 3600 s cap in
// the cloud sandbox; with one worker per core it took 50.5 min (2026-11-29, 4 cores, main dc71bc6).
//
// Exit code is non-zero if any target drifts past tolerance, so it can gate.
// Failure artifacts (before │ after │ overlay montage PDFs) land in
// .scratch/regression/.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBaseTree } from './lib/base-tree.mjs';
import { lastBlessRenderedFrom } from './lib/golden-bless-verdict.mjs';
import { goldenContentDrift, goldenStatus } from './lib/golden-content.mjs';
import {
  FAIL_FRACTION,
  FAIL_FRACTION_MERMAID,
  FUZZ,
  failFractionForDeck,
  failFractionForGallery,
  galleryDecks as galleryDecksAt,
  galleryName,
  goldenForGallery,
  renderDeck,
  renderGallery,
  THEMES,
} from './lib/golden-render.mjs';
import { deckGoldenPdfs, SHOWCASE_MD_RE } from './lib/golden-set.mjs';
import { controlLine, controlPasses, controlVerdict, groupByBlessCommit, hostLine, hostStateRefusals, renderBuildSteps, renderEnvOverrides, resolveSource, staleSteps } from './lib/regress-control.mjs';

const require = createRequire(import.meta.url);
const { pixelDiff, montageTriptych, pngsToPdf } = require('./pixel-check.js');
const { defaultJobs, pool } = require('./lib/pool.js');
const { detectChromeExecutable } = require('../lib/core/chrome-exec.js');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.scratch', 'regression');

// Tolerance mirrors engine-parity's: a per-channel delta within FUZZ is AA
// shimmer, not drift; a page FAILS only if the over-FUZZ pixel count exceeds
// FAIL_FRACTION of the page. The emulator embeds self-hosted fonts so a faithful
// re-render is pixel-identical (0 px) in practice; the tolerance is headroom for
// cross-environment rasterizer AA, not a license for visible change.
// FUZZ = '3%' (≈ channel delta 8 / 255, the engine-parity threshold), now in lib/golden-render.mjs.
// FAIL_FRACTION = 0.0005 (0.05% of the page, ≈ 260 px at 72dpi 960×540), now in lib/golden-render.mjs.
// THE COROLLARY NOBODY HAD WRITTEN DOWN: a real, intended change SMALLER than the
// floor leaves its goldens stale, and neither `--bless` nor `--promote` will promote them —
// the branch below is `if (opts.promote && drifted.length)`, so a sub-floor render is produced and
// discarded. There is no flag to force it, deliberately.
//
// That is not hypothetical. #1821 re-pointed one small mark (a hollow state ring) at a
// different token; MEASURED by diffing two FRESH renders — main's tree against the fix's,
// which isolates the change from any staleness already on main — it moves ~31 deck
// goldens by 0.015–0.055%. Every one is at or under its applicable floor, so the corpus
// kept shipping the old ink and the gate was right to say "ok". Two sat within a hair of
// the flat floor (0.0482%, 0.0467%), which is the case worth knowing about: a host that
// rasterizes a shade differently pushes them over and the nightly reports them on
// somebody else's PR.
//
// Accepted rather than fixed, as a decision: forcing promotion would need a new flag AND
// would bake one host's rasterization into every file it touched, which is the exact
// thing this floor exists to prevent. The human catch is the golden-diff before/after
// comment, which since #1843 covers the deck scope too.
// Mermaid galleries (the chart + diagram buckets) render fine mmdc-produced SVG
// vector/text whose sub-pixel anti-aliasing is NOT bit-identical across machine
// classes: a golden blessed on one machine drifts ~0.4–0.5% on another (e.g. the
// sandbox bless env vs a GitHub CI runner) even with identical Chromium + the
// same embedded fonts — the §7.1 "0px" spike only measured same-machine-class.
// That is below human-visible but above FAIL_FRACTION, so these galleries get a
// wider per-page floor. Real unblessed drift is far larger (a CSS change moves
// 10–100% of a page — see the Step-1 RED test), so the gate stays meaningful; the
// golden-diff before/after comment is the human catch for any subtle intended
// change. Flat-content galleries keep the strict floor. See
// engineering/gotchas.md ("committed render golden doesn't match a fresh render").
// FAIL_FRACTION_MERMAID = 0.01 (1% — ~2× the observed cross-machine AA noise), now in lib/golden-render.mjs.

// Galleries in the chart or diagram bucket are the only ones whose content is
// mmdc-rendered SVG, so they're the only ones that need the wider floor.
const failFractionFor = failFractionForGallery;

// ── Corpus ──────────────────────────────────────────────────────────────────
// Every *.gallery.md under lib/ — per-layout galleries, per-bucket survey
// galleries, and the hand-authored ones outside the components tree
// (build-bucket-galleries.js EXTRA_GALLERIES). Each has a committed
// <base>.gallery.{light,dark}.pdf golden pair.
//
// The walk rooted at `lib/layouts` until 2026-08-03, which is how
// lib/base/_logo's two committed goldens went stale unnoticed: no builder made
// them, no pixel gate watched them, and the overflow ratchet's corpus did not
// reach them either — three blind spots on one path (#1279).
function galleryDecks() {
  return galleryDecksAt(ROOT);
}

// ── The OTHER two thirds of the committed corpus (#1379) ─────────────────────
// The 150 gallery goldens under lib/ (75 decks x 2 moods) were watched by the walk
// above. 185 more committed PDFs — every `examples/` deck and the token-contrast set
// (136 together), all 45 worked exemplars, the two design galleries, the CI baseline deck and the
// palette audit — were watched by NOTHING that reads their bytes.
// `#1279` closed OWNERSHIP (every PDF names a producer and a watcher) and deliberately
// not FRESHNESS, and the `watcher:` those rules named was `overflow:check`, which
// re-renders the markdown to a scratch dir and deletes it. It never opens the committed
// artifact. So an engine change staleified those 185 artifacts and no gate could say so.
//
// This is the same gate, pointed at them. Nothing new was needed — which is the point:
// the machinery for "does the committed PDF still match a fresh render" already existed
// and its corpus simply stopped at `lib/` (HARD RULE #15).
//
// The set is DERIVED from `git ls-files`, never hand-listed, for the reason #1279
// records: a hand-kept list of artifacts is silent by default, and the set of committed
// artifacts drifting from the set any gate knows about IS the defect. A deck golden is
// any committed PDF with a sibling `.md`, minus a short exclusion list — each entry a
// rule from PDF_OWNERSHIP that says, in prose, why re-rendering it is wrong.
//
// THE RULE AND THE EXCLUSIONS NOW LIVE IN `tools/lib/golden-set.mjs`, shared with
// `golden-diff.mjs`. They were duplicated in neither direction before — `golden-diff`
// simply had a NARROWER corpus and nothing said so, which is the §6a seam of
// `2026-08-24-golden-corpus-re-bless.md`. Do not re-inline this list here.

function deckGoldens() {
  return deckGoldenPdfs(ROOT)
    .map((f) => join(ROOT, f.replace(/\.pdf$/, '.md')))
    .sort();
}

// A deck golden's display name, and the `--only` token: the path with its extension
// dropped, relative to the repo. Full paths rather than bare stems because these span
// five directories and `README` alone is ambiguous (examples/README.md and
// exemplars/README.md are both decks). A bare stem is accepted too when unambiguous.
function goldenDeckName(md) {
  return relative(ROOT, md).replace(/\.md$/, '');
}

// The gallery's display name: the basename without .gallery.md. Matches the
// `--only` token build-galleries / build-bucket-galleries accept.
const deckName = galleryName;

const goldenFor = goldenForGallery;

// ── Fresh render (the gate's candidate) ───────────────────────────────────────
// Render a gallery to a TEMP PDF the same way build-galleries blesses the golden:
// emulator + dist/feybon.css + indaco, dark via injectDark.
//
// CRITICAL: the emulator resolves a deck's relative asset paths
// (`![bg](sample-image.svg)`, logo files) against the OUTPUT path's directory,
// not the source markdown's. So the fresh render MUST be written into the
// gallery's own directory — exactly as build-galleries does — or every image/
// logo slide renders blank and false-fails the gate. A `.regr-` dotfile keeps it
// out of the committed tree; the caller cleans it (and the .html sidecar) up.
// For dark, the injected copy is likewise written alongside the source.
function renderFresh(galleryMd, theme) {
  return renderGallery(ROOT, galleryMd, theme);
}

// A deck golden's fresh render. Same asset-resolution constraint as above — the
// emulator resolves a deck's relative paths against the OUTPUT directory, so this must
// be written beside the source or every image and logo slide renders blank (#1406).
//
// The invocation MUST match the producers' exactly — `build-staged-pdfs.js` (the
// pre-commit hook) and `build-exemplar-pdfs.js` both run `[EMULATOR, src, out]` with no
// CSS path and no palette argument, so the deck's own `palette:` front matter decides.
// Passing `THEME_CSS`/`indaco` the way the gallery path does would override the deck's
// theme and false-fail every deck that names another one.
function renderFreshDeck(md) {
  return renderDeck(ROOT, md);
}

// Mermaid is detected per DECK here rather than by directory, because these decks are
// not bucketed: 24 of the 185 deck goldens carry a ```mermaid fence and they are spread
// across the tree. Same reason the galleries need it — mmdc's SVG anti-aliasing is not
// bit-identical across machine classes.
// failFractionForDeck is imported from lib/golden-render.mjs.

// The content compare, run only when no page drifted on pixels: a pixel drift is promoted anyway,
// and the content rides along, so reading both files again would cost time and decide nothing.
// It reads both PDFs; a throw is reported, never taken as "unchanged".
async function contentOf(golden, outPdf, perPage, failFraction) {
  if (goldenStatus({ perPage, failFraction }).status === 'DRIFT') return { drift: [] };
  try {
    return { drift: await goldenContentDrift(golden, outPdf) };
  } catch (err) {
    return { drift: [], error: `content compare failed: ${String(err.message || err).split('\n')[0]}` };
  }
}

// One golden's verdict, as both paths (deck and gallery) reach it: its pixel pages and its content
// (goldenStatus), and the report fields that say so. CONTENT_ERROR when the content compare failed.
async function judgeGolden(golden, outPdf, diff, failFraction) {
  const content = await contentOf(golden, outPdf, diff.perPage, failFraction);
  const judged = goldenStatus({ perPage: diff.perPage, failFraction, contentDrift: content.drift });
  const status = content.error ? 'CONTENT_ERROR' : judged.status;
  const row = {
    status,
    pages: diff.pages,
    worstFraction: diff.perPage.reduce((m, p) => Math.max(m, p.total ? p.pixels / p.total : (p.pixels > 0 ? 1 : 0)), 0),
    drifted: judged.drifted.map((p) => ({ page: p.page, pixels: p.pixels, total: p.total, note: p.note, oldPng: p.oldPng, newPng: p.newPng, diffPng: p.diffPng })),
    ...(content.drift.length ? { contentDrift: content.drift } : {}),
    ...(content.error ? { error: content.error } : {}),
  };
  return { status, row };
}

// `promote: true` re-blesses ONLY what actually drifted, by promoting the fresh render
// this run already produced onto the golden. Two reasons it works that way rather than
// re-rendering the whole scope:
//
//   1. A blanket re-render rewrites every file whose golden was blessed on ANOTHER
//      machine, because Skia rasterizes differently across hosts — 185 rewritten files
//      to land ~20 real changes, burying the review in noise. (Same-machine clock churn
//      no longer contributes: lib/core/pdf-timestamps.js pinned it.)
//   2. The fresh render is already on disk and already rasterized. Promoting it costs
//      one rename; re-rendering costs another full sweep.
//
// A golden whose pixels did not move is then compared on what it SAYS (tools/lib/golden-content.mjs):
// metadata, XMP, language, font names and text. A change there is DRIFT too and is promoted the same
// way, so a rename that only reaches the Producer, or a word too small for the pixel floor, still
// lands. A content compare that cannot read a file reports CONTENT_ERROR: the check cannot vouch.
async function runDeckGolden(md, opts = {}) {
  const name = goldenDeckName(md);
  const golden = md.replace(/\.md$/, '.pdf');
  const failFraction = failFractionForDeck(md);
  const result = { deck: relative(ROOT, md), name, scope: 'deck', themes: {}, fail: false };
  const key = 'golden';
  if (!existsSync(golden)) {
    result.themes[key] = { status: 'NO_GOLDEN' };
    result.fail = true;
    return result;
  }
  let outPdf;
  let cleanup = [];
  try {
    ({ outPdf, cleanup } = renderFreshDeck(md));
  } catch (err) {
    result.themes[key] = { status: 'RENDER_ERROR', error: String(err.message || err) };
    result.fail = true;
    return result;
  }
  // `finally`, because a throw between here and the cleanup (a corrupt golden, a rasterizer
  // failure, a full disk) would otherwise strand a `.regr-*.pdf` beside a committed deck.
  // The .gitignore additions contain the blast radius, but a leak the tool can prevent is
  // not one to leave to a denylist. (HARD RULE #25 checker.)
  let diff;
  let judged;
  try {
    diff = pixelDiff(golden, outPdf, `regr-deck-${name.replace(/[/\\]/g, '_')}`, { fuzz: FUZZ });
    judged = await judgeGolden(golden, outPdf, diff, failFraction);
    // Promote BEFORE cleanup — `outPdf` is one of the paths cleanup removes. pixelDiff has
    // already rasterized both sides into its own tmpDir, so the montage still builds.
    if (opts.promote && judged.status === 'DRIFT') {
      renameSync(outPdf, golden);
      result.blessed = true;
    }
  } finally {
    cleanup.forEach((p) => { try { rmSync(p, { force: true }); } catch { /* ignore */ } });
  }
  result.themes[key] = { ...judged.row, golden: relative(ROOT, golden), tmpDir: diff.tmpDir };
  if (judged.status !== 'ok') result.fail = true;
  return result;
}

// ── Bless (delegate to the existing builders) ─────────────────────────────────
// The bless primitive is build-galleries.js / build-bucket-galleries.js, which
// overwrite the committed goldens in place. A name can be a layout OR a bucket
// (or, with no --only, everything), so try both builders and treat "no such
// target" (exit 2) as "not mine," failing only on a real render error (exit 1).
// A showcase deck (examples/<id>-gallery.md) has no `--only` in its builder, which renders every
// showcase and skips one whose inputs look clean, so a showcase is blessed the way `--promote`
// does it: this gate's own fresh render (byte-identical to the builder's) renamed onto the golden.
function blessShowcases(only) {
  const mine = galleryDecks().filter((md) => SHOWCASE_MD_RE.test(relative(ROOT, md)) && (!only || deckName(md) === only));
  for (const md of mine) {
    for (const theme of THEMES) {
      const { outPdf, cleanup } = renderFresh(md, theme);
      renameSync(outPdf, goldenFor(md, theme));
      for (const p of cleanup) rmSync(p, { force: true });
    }
  }
  return mine.length > 0;
}

function bless(only) {
  if (blessShowcases(only) && only) return true;
  const builders = [
    join(ROOT, 'tools', 'build-galleries.js'),
    join(ROOT, 'tools', 'build-bucket-galleries.js'),
  ];
  let blessed = false;
  for (const builder of builders) {
    const args = [builder, ...(only ? ['--only', only] : [])];
    try {
      execFileSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit' });
      blessed = true;
    } catch (err) {
      // Exit 2 == "no such target in this builder" (a layout name handed to
      // the bucket builder, or vice-versa). Tolerate it; fail on a real render
      // error (exit 1) or anything else.
      if (err.status === 2) continue;
      throw err;
    }
  }
  if (!blessed) throw new Error(`bless: "${only}" is not a known layout, bucket or showcase gallery`);
  return blessed;
}

// ── Per-gallery run ───────────────────────────────────────────────────────────
// `promote: true` does for a gallery what it does for a deck: a mood that drifted keeps this
// run's fresh render as its golden, and a mood that did not is left alone. The fresh render
// is byte-identical to what build-galleries / build-bucket-galleries would write (the same
// emulator call; PDF timestamps are pinned by lib/core/pdf-timestamps.js), so promoting it
// costs a rename where a re-bless cost a second render of both moods.
async function runGallery(galleryMd, opts = {}) {
  const name = deckName(galleryMd);
  const failFraction = failFractionFor(galleryMd);
  const result = { deck: relative(ROOT, galleryMd), name, themes: {}, fail: false };
  for (const theme of THEMES) {
    const golden = goldenFor(galleryMd, theme);
    if (!existsSync(golden)) {
      result.themes[theme] = { status: 'NO_GOLDEN' };
      result.fail = true;
      continue;
    }
    let outPdf;
    let cleanup = [];
    try {
      ({ outPdf, cleanup } = renderFresh(galleryMd, theme));
    } catch (err) {
      result.themes[theme] = { status: 'RENDER_ERROR', error: String(err.message || err) };
      result.fail = true;
      continue;
    }
    // The fresh render lived in the gallery's own dir (for asset resolution); it is removed
    // once rasterized into pixelDiff's tmpDir, or promoted onto the golden first. `finally`,
    // as in runDeckGolden, so a throw cannot strand a `.regr-*.pdf` beside a committed gallery.
    let diff;
    let judged;
    let promoted = false;
    try {
      diff = pixelDiff(golden, outPdf, `regr-${name}-${theme}`, { fuzz: FUZZ });
      // A page fails if its over-fuzz pixel count exceeds FAIL_FRACTION, OR if the
      // page count itself changed (pixels === -1 sentinel from pixelDiff); the golden fails
      // if a page did or its content changed (judgeGolden, as for a deck).
      judged = await judgeGolden(golden, outPdf, diff, failFraction);
      if (opts.promote && judged.status === 'DRIFT') {
        renameSync(outPdf, golden);
        promoted = true;
      }
    } finally {
      cleanup.forEach((p) => { try { rmSync(p, { force: true }); } catch { /* ignore */ } });
    }
    // tmpDir: pixelDiff's rasterized old-/new-/diff- PNGs (montage source).
    const themeResult = { ...judged.row, golden: relative(ROOT, golden), tmpDir: diff.tmpDir };
    if (promoted) themeResult.blessed = true;
    if (judged.status !== 'ok') result.fail = true;
    result.themes[theme] = themeResult;
  }
  // BLESSED, as for a deck, means this run resolved every mood that failed. A gallery with one
  // mood promoted and the other missing its golden is still a failure.
  const failing = Object.values(result.themes).filter((t) => t.status !== 'ok');
  if (failing.length && failing.every((t) => t.blessed)) result.blessed = true;
  return result;
}

// ── Drift artifact: before │ after │ overlay montage ──────────────────────────
// For each drifted page, montage golden | fresh | the compare overlay side by
// side, then bundle the montages into one PDF per drifted gallery+theme under
// .scratch/regression/. One doc the author/reviewer flips through.
function buildMontage(name, theme, themeResult) {
  const pages = themeResult.drifted.filter((d) => d.page > 0);
  if (!pages.length) return null;
  const dir = themeResult.tmpDir;
  const montages = [];
  for (const d of pages) {
    const m = join(dir, `montage-${String(d.page).padStart(3, '0')}.png`);
    const made = montageTriptych(d, m, { title: `${name} · ${theme} · slide ${d.page}` });
    if (made) montages.push(made);
  }
  return pngsToPdf(montages, join(OUT, `${name}.${theme}.drift.pdf`));
}

// ── One unit of the run ───────────────────────────────────────────────────────
// A gallery's check with its drift montages attached.
async function checkGallery(galleryMd, opts) {
  const r = await runGallery(galleryMd, opts);
  for (const theme of THEMES) {
    const tr = r.themes[theme];
    if (tr?.status === 'DRIFT') {
      const artifact = buildMontage(r.name, theme, tr);
      if (artifact) tr.artifact = relative(ROOT, artifact);
    }
  }
  return r;
}

// A deck golden's check with its drift montage attached.
async function checkDeck(md, opts) {
  const r = await runDeckGolden(md, opts);
  const tr = r.themes.golden;
  if (tr?.status === 'DRIFT') {
    const artifact = buildMontage(r.name.replace(/[/\\]/g, '_'), 'golden', tr);
    if (artifact) tr.artifact = relative(ROOT, artifact);
  }
  // Drop pixelDiff's rasterized PNGs once the montage has been built from them. It
  // never cleans its own tmpDir, which was survivable at 75 galleries and is not at
  // 185 decks: a few sweeps left 502 directories and 1.3GB under /tmp, and the next
  // run of the SAME deck went from 7.7s to ~3 minutes. Measured, after chasing it as
  // a regression in this tool. A DRIFTED deck keeps its directory — the report points
  // reviewers at those PNGs.
  if ((tr?.status !== 'DRIFT' || !tr.drifted.length) && tr?.tmpDir) {
    try { rmSync(tr.tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    tr.tmpDir = undefined;
  }
  return r;
}

// The same unit in a child process of this script, for --jobs. The child writes its rows as
// JSON on stdout. A child that dies without a report becomes a RENDER_ERROR row for each of
// its sources, so a crash is a failure in the report and never a silently missing golden.
function runUnitInChild(u, { promote }) {
  const argv = [fileURLToPath(import.meta.url), '--scope', u.scope, '--only', u.only, '--unit', ...(promote ? ['--promote'] : [])];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, argv, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const failed = (why) => u.mds.map((md) => {
      const gallery = u.scope === 'galleries';
      const themes = Object.fromEntries((gallery ? THEMES : ['golden']).map((k) => [k, { status: 'RENDER_ERROR', error: why }]));
      return { deck: relative(ROOT, md), name: gallery ? deckName(md) : goldenDeckName(md), ...(gallery ? {} : { scope: 'deck' }), themes, fail: true };
    });
    child.on('error', (e) => resolve(failed(String(e.message || e))));
    child.on('close', (code) => {
      try {
        if (code !== 0 && code !== 1) throw new Error(`exited ${code}`);
        resolve(JSON.parse(out).report);
      } catch (e) {
        resolve(failed(`worker ${u.scope} ${u.only}: ${e.message}: ${err.trim().split('\n').slice(-2).join(' | ')}`));
      }
    });
  });
}

// A drifted golden's label: its pixel pages, and what its content changed when no pixel did.
const driftLabel = (tr, blessed) => `${blessed ? 'BLESSED' : 'DRIFT'}(${tr.contentDrift ? `content: ${tr.contentDrift.join('; ')}` : `${tr.drifted.length}pg, worst ${(tr.worstFraction * 100).toFixed(2)}%`})`;

// One line per gallery or deck in the human-readable run.
function printRow(r) {
  if (r.scope === 'deck') {
    const tr = r.themes.golden;
    const s = tr?.status === 'ok' ? 'ok'
      : tr?.status === 'DRIFT'
        ? driftLabel(tr, r.blessed)
        : (tr?.status ?? '?');
    process.stdout.write(`${r.fail && !r.blessed ? '✗' : '✓'} ${r.name.padEnd(46)} ${s}\n`);
    return;
  }
  const parts = THEMES.map((t) => {
    const tr = r.themes[t];
    if (!tr) return `${t}:?`;
    if (tr.status === 'ok') return `${t}:ok`;
    if (tr.status === 'DRIFT') return `${t}:${driftLabel(tr, tr.blessed)}`;
    return `${t}:${tr.status}`;
  });
  process.stdout.write(`${r.fail && !r.blessed ? '✗' : '✓'} ${r.name.padEnd(20)} ${parts.join('  ')}\n`);
}

// ── Host + control (--control) ────────────────────────────────────────────────
// The Chrome the renders launch (the resolver lib/core/chrome-exec.js gives the emulator) and
// the CPU. A drift number depends on both, so every run says which it had.
function hostInfo() {
  let chrome = '';
  try {
    const bin = detectChromeExecutable();
    if (bin) chrome = execFileSync(bin, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
  } catch { /* reported as unknown */ }
  const list = cpus();
  return { chrome, cpu: list[0]?.model?.trim() || '', cores: list.length };
}

// The git facts the control's source lookup needs (tools/lib/regress-control.mjs resolveSource).
function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}
function sourceContext() {
  let isShallow = false;
  let cutoffs = new Set();
  try {
    isShallow = git(['rev-parse', '--is-shallow-repository']) === 'true';
  } catch {
    // An old git without the flag: the cut-off file below still says so.
  }
  try {
    const file = git(['rev-parse', '--git-path', 'shallow']);
    const path = isAbsolute(file) ? file : join(ROOT, file);
    if (existsSync(path)) {
      isShallow = true;
      cutoffs = new Set(readFileSync(path, 'utf8').split('\n').filter(Boolean));
    }
  } catch {
    // resolveSource fails closed on a shallow clone with no readable cut-off list.
  }
  // The render inputs the control tree cannot carry: the installed packages, read through the
  // lockfile. Workspace packages are carried: the tree links and builds its own (ownWorkspaces).
  const renderInputs = ['package.json', 'package-lock.json'];
  const blessFrom = (subject) => lastBlessRenderedFrom([{ sha: '', subject }]);
  return { git, cutoffs, isShallow, renderInputs, blessFrom };
}

// Render one drifting golden here at HEAD and in its source commit's tree, and compare the two: their
// pixels, and what they say (a content drift has to be explained too).
async function controlOne(treeRoot, item) {
  const renderAt = (root) => (item.theme === 'golden'
    ? renderDeck(root, join(root, item.md))
    : renderGallery(root, join(root, item.md), item.theme));
  // Floor 0: both renders run on this machine, where an unchanged source renders identically, so
  // any pixel past FUZZ is a change. The gate's own floor would let a small source change hide
  // under it (the second review of #3589, finding 3).
  const cleanup = [];
  try {
    const head = renderAt(ROOT);
    cleanup.push(...head.cleanup);
    const base = renderAt(treeRoot);
    cleanup.push(...base.cleanup);
    const diff = pixelDiff(base.outPdf, head.outPdf, `regr-control-${item.golden.replace(/[^a-z0-9]+/gi, '_')}`, { fuzz: FUZZ });
    try { rmSync(diff.tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    let content;
    try {
      content = await goldenContentDrift(base.outPdf, head.outPdf);
    } catch (err) {
      return { verdict: 'unavailable', error: `content compare failed: ${String(err.message || err).split('\n')[0]}` };
    }
    return controlVerdict(diff.perPage, 0, content);
  } catch (err) {
    return { verdict: 'unavailable', error: `render failed: ${String(err.message || err).split('\n')[0]}` };
  } finally {
    for (const p of cleanup) { try { rmSync(p, { force: true }); } catch { /* ignore */ } }
  }
}

// The host state hostStateRefusals judges. A store that cannot be read counts as installed.
function hostState() {
  let installed;
  try {
    const home = require('../lib/packages/home.js');
    const root = home.packagesRoot({});
    installed = home.listInstalled(root).map((p) => `${p.type}/${p.name}`);
  } catch (err) {
    installed = [`the store could not be read: ${String(err.message || err).split('\n')[0]}`];
  }
  let untrackedPluginList = false;
  if (existsSync(join(ROOT, 'feybon-plugins.json'))) {
    try {
      git(['ls-files', '--error-unmatch', '--', 'feybon-plugins.json']);
    } catch {
      untrackedPluginList = true;
    }
  }
  return { installed, untrackedPluginList };
}

// Why the control cannot run at all here, or ''. Every render build is `--check`ed in this checkout,
// about 20 s for all of them; nothing is rebuilt, so the drift above and the control's HEAD render
// see the same files.
function controlRefusal() {
  const env = renderEnvOverrides(process.env);
  if (env.length) return `render settings in the environment (${env.join(', ')}) would reach both renders alike; unset them and run again`;
  const host = hostStateRefusals(hostState());
  if (host.length) return `${host.join('; ')}; move them aside and run again`;
  const steps = renderBuildSteps(readdirSync(join(ROOT, 'tools')));
  const stale = staleSteps(steps, (step) => execFileSync(process.execPath, [join('tools', step), '--check'], { cwd: ROOT, stdio: 'ignore' }));
  if (stale.length) return `this checkout's render builds are stale or missing (${stale.join(', ')}); run \`npm run build\` and try again`;
  return '';
}

// The tree's own render builds, made explicitly and then checked: buildBaseTree's general build
// swallows a failed step, and a render bundle missing on BOTH sides would make both renders fall
// back alike (the PDF writer, for one, falls back to Chrome's print) and read as "machine".
function treeWithRenderBuilds(tree) {
  if (tree.error) return tree;
  const steps = renderBuildSteps(readdirSync(join(tree.root, 'tools')));
  const run = (args) => (step) => execFileSync(process.execPath, [join('tools', step), ...args], { cwd: tree.root, stdio: 'ignore' });
  const failed = staleSteps(steps, run([]));
  const stale = failed.length ? failed : staleSteps(steps, run(['--check']));
  return stale.length ? { error: `the source commit's render builds failed or are incomplete (${stale.join(', ')})` } : tree;
}

// Attach a control verdict to every drifting mood in the report. One tree per bless commit.
async function runControl(report) {
  const items = [];
  for (const r of report) {
    for (const [theme, tr] of Object.entries(r.themes)) {
      if (tr.status === 'DRIFT') items.push({ row: r, theme, tr, md: r.deck, golden: tr.golden });
    }
  }
  // Two things this checkout's render carries that the control's tree does not, and that the
  // control would therefore read as "machine": render settings in the environment, and stale
  // gitignored builds (the HEAD render loads this checkout's dist/ and docs/src/lib/*/dist, while
  // the tree builds its own fresh). Either one makes every control unavailable.
  const refusal = controlRefusal();
  if (refusal) {
    for (const item of items) item.tr.control = { sha: '', nightly: false, depsChanged: false, verdict: 'unavailable', error: refusal };
    return items;
  }
  const ctx = sourceContext();
  for (const [key, list] of groupByBlessCommit(items, (g) => JSON.stringify(resolveSource(g, ctx)))) {
    const src = JSON.parse(key);
    const dir = join(OUT, `control-${src.sha ? src.sha.slice(0, 12) : 'none'}`);
    const tree = src.error ? { error: src.error } : treeWithRenderBuilds(buildBaseTree({ repoRoot: ROOT, ref: src.sha, dir, ownWorkspaces: true }));
    for (const item of list) {
      const c = tree.error ? { verdict: 'unavailable', error: tree.error } : await controlOne(tree.root, item);
      // An old tree runs on this checkout's node_modules, so a package it imports may be gone.
      if (c.verdict === 'unavailable' && src.depsChanged) c.error += `; dependencies changed since ${src.sha.slice(0, 8)}, so its tree may import a package this checkout no longer has`;
      item.tr.control = { sha: src.sha || '', nightly: Boolean(src.nightly), depsChanged: Boolean(src.depsChanged), ...c };
    }
    rmSync(dir, { recursive: true, force: true });
  }
  return items;
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const blessMode = args.includes('--bless');
  const onlyIdx = args.indexOf('--only');
  const only = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
  // --promote: a CHECK that also keeps the fresh render of whatever drifted (see runGallery). The
  // nightly bless runs it over the whole corpus, so one render per golden both checks and blesses.
  const promote = args.includes('--promote');
  // --unit: run as one worker of a parallel parent (below). It leaves OUT and report.json alone,
  // because the parent owns them and sibling workers write into OUT at the same time.
  const unit = args.includes('--unit');
  // --control: re-render each drifting golden at the commit that blessed it, on this machine, and
  // say whether the drift is the cross-machine band or a source change (tools/lib/regress-control.mjs).
  const control = args.includes('--control');
  if (control && (promote || blessMode)) {
    process.stderr.write('error: --control is a check; it does not combine with --promote or --bless\n');
    return 2;
  }
  const jobsIdx = args.indexOf('--jobs');
  const jobsArg = jobsIdx >= 0 ? args[jobsIdx + 1] : 'auto';
  const jobs = jobsArg === 'auto' ? defaultJobs() : Number(jobsArg);
  if (!Number.isInteger(jobs) || jobs < 1) {
    process.stderr.write(`error: --jobs must be a whole number of at least 1, or auto (got "${jobsArg}")\n`);
    return 2;
  }

  // SCOPE defaults to `all`, and that is deliberate. This gate's whole subject is that
  // the set of watched artifacts must equal the set of committed ones (#1279, #1379);
  // a default that silently covers a third of them re-creates the defect in a new place.
  // `--scope galleries` restores the pre-#1379 (faster) run when that is what you want.
  const scopeIdx = args.indexOf('--scope');
  // `--bless` with NO explicit scope means GALLERIES, not everything. `npm run bless` is
  // documented as "re-render the gallery goldens", and letting the widened default reach
  // the deck scope turned it into a 35-minute 185-deck sweep that silently rewrote every
  // drifted example PDF into whatever commit you were making — banking unreviewed drift as
  // a side effect of re-blessing one gallery. The CHECK default stays `all`, because a
  // gate that silently covers a third of the corpus is the defect this tool exists to
  // catch; blessing is the direction where a surprise is expensive. (HARD RULE #25 checker.)
  const scope = scopeIdx >= 0 ? args[scopeIdx + 1] : (args.includes('--bless') ? 'galleries' : 'all');
  if (!['all', 'galleries', 'decks'].includes(scope)) {
    process.stderr.write(`error: --scope must be all | galleries | decks (got "${scope}")\n`);
    return 2;
  }
  const wantGalleries = scope === 'all' || scope === 'galleries';
  const wantDecks = scope === 'all' || scope === 'decks';

  // `--only` matches a gallery stem (`kpi`, `chart`) or a deck golden by REPO-RELATIVE PATH
  // (`examples/pricing`, with or without the extension). Deliberately NOT by bare basename:
  // twelve gallery stems collide with deck-golden basenames (`funnel`, `map`, `state-chart`,
  // `pricing`, `scene`, `video`, `inventory` — which matches two at once — `logo-wall`,
  // `q-and-a`, `policy-recommendation`, `cycle`), so `--bless --only pricing` aimed at the
  // gallery would also re-bless `examples/pricing.pdf`. A path is unambiguous by construction.
  // (HARD RULE #25 red team.)
  const matchesOnly = (md) => {
    if (!only) return true;
    const full = goldenDeckName(md);
    return full === only || full === only.replace(/\.md$/, '');
  };

  let galleries = wantGalleries ? galleryDecks() : [];
  if (only) galleries = galleries.filter((d) => deckName(d) === only);
  let goldens = wantDecks ? deckGoldens() : [];
  if (only) goldens = goldens.filter(matchesOnly);

  // The two scopes bless by DIFFERENT primitives, so `--bless` handles each on its own
  // terms rather than picking one:
  //
  //   · GALLERIES delegate to build-galleries / build-bucket-galleries, which overwrite
  //     their goldens outright. Unchanged from before this scope existed. Once blessed
  //     there is nothing left to compare, so they drop out of the run below — otherwise
  //     `--bless` would re-render all 150 and then diff them against themselves.
  //   · DECK GOLDENS fall THROUGH into the comparison with `promote: true`, so only the
  //     ones that actually drifted are rewritten. Blindly re-rendering the scope would
  //     rewrite every file blessed on a different machine — Skia's rasterization is not
  //     bit-identical across hosts — to land a handful of real changes.
  let decks = galleries;
  // The "nothing matched" guard runs BEFORE the bless branch, not after it. With it below,
  // a typo'd `--bless --only zzz` found no gallery to bless and no golden to compare, hit
  // `return 0`, and reported success having refreshed nothing — the worst direction for a
  // bless command to fail, and a regression against main, which threw. (HARD RULE #25.)
  if (!decks.length && !goldens.length) {
    process.stderr.write(only ? `error: nothing named "${only}" in scope "${scope}"\n` : `error: no targets found in scope "${scope}"\n`);
    return 2;
  }

  if (blessMode) {
    if (decks.length) {
      bless(only);
      if (!json) process.stdout.write(`blessed ${only ? `gallery "${only}"` : 'all galleries'} — for a local look; the nightly bless commits PDFs, a PR does not.\n`);
      decks = [];
    }
    // SAY WHAT THE DEFAULT DID NOT DO. The scope defaults above are asymmetric on purpose —
    // check means `all`, bless means `galleries` — and the corpus rots along that seam: an
    // author who lands a shared CSS change and runs `npm run bless` has refreshed 150
    // artifacts and left 199, with nothing in the session saying so. Measured 2026-08-24,
    // the morning after the nightly gate went in: 184 of 199 deck goldens drifted against 12
    // of 150 gallery goldens, and the three most recent blesses (#1777, #1801, #1804) had all
    // taken this default. This line does NOT go and measure the deck drift — that is a
    // multi-hour render, and defeating the narrow default is the one thing the default is
    // for. It just stops the omission being silent.
    // (engineering/decisions/2026-08-24-golden-corpus-re-bless.md §4.)
    if (scopeIdx < 0 && !json) {
      process.stdout.write(
        'NOTE: --bless defaults to GALLERIES. The deck scope (examples/, exemplars/, design/, ' +
          'palettes/, the CI baseline) was NOT touched.\n' +
          '      If your change moves them too: node tools/regression-gate.mjs --scope decks --bless\n',
      );
    }
    if (!goldens.length) return 0;
  }

  if (!unit) rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const host = unit ? null : hostInfo();
  if (host && !json) process.stdout.write(`${hostLine(host)}\n\n`);

  // One unit per gallery NAME (a bucket and a layout can share one: `code`, `math`, …, and
  // `--only` runs both) and one per deck golden. With --jobs above 1, each unit is a child
  // process of this script, so renders and pixel diffs run side by side; with 1, in this process.
  const units = [
    ...[...new Set(decks.map(deckName))].map((name) => ({ scope: 'galleries', only: name, mds: decks.filter((d) => deckName(d) === name) })),
    ...goldens.map((md) => ({ scope: 'decks', only: goldenDeckName(md), mds: [md] })),
  ];
  // One golden after another within a unit, as before: each render launches its own browser.
  const runUnit = async (u) => {
    const rows = [];
    for (const md of u.mds) rows.push(await (u.scope === 'galleries' ? checkGallery(md, { promote }) : checkDeck(md, { promote: promote || blessMode })));
    return rows;
  };
  const parallel = jobs > 1 && units.length > 1;
  const { results } = await pool(units, jobs, async (u) => {
    const rows = parallel ? await runUnitInChild(u, { promote: promote || blessMode }) : await runUnit(u);
    if (!json && !unit) for (const r of rows) printRow(r);
    return rows;
  });
  const report = results.flat();
  // A BLESSED golden is not a failure — the drift was resolved by this very run, so
  // reporting it red (and telling the reader to "re-bless") would be a lie about what
  // just happened, and would give `--bless` a non-zero exit on success.
  let anyFail = report.some((r) => r.fail && !r.blessed);
  if (unit) {
    process.stdout.write(`${JSON.stringify({ report })}\n`);
    return anyFail ? 1 : 0;
  }

  // With --control, a drift the control shows to be the cross-machine band is not a failure.
  // Everything else still is: source drift, a control that could not run, a missing golden.
  let controlled = [];
  if (control && anyFail) {
    if (!json) process.stdout.write('\ncontrol: re-rendering each drift at the commit its golden was rendered from, on this machine…\n');
    controlled = await runControl(report);
    for (const r of report) {
      if (!r.fail || r.blessed) continue;
      r.fail = Object.values(r.themes).some((t) => t.status !== 'ok' && !controlPasses(t.control));
    }
    anyFail = report.some((r) => r.fail && !r.blessed);
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  if (json) {
    process.stdout.write(JSON.stringify({ ok: !anyFail, host, fuzz: FUZZ, failFraction: FAIL_FRACTION, failFractionMermaid: FAIL_FRACTION_MERMAID, report }, null, 2) + '\n');
  } else {
    const failed = report.filter((r) => r.fail && !r.blessed);
    const blessed = report.filter((r) => r.blessed);
    const parts = [];
    if (decks.length) parts.push(`${decks.length} galleries × ${THEMES.length} moods`);
    if (goldens.length) parts.push(`${goldens.length} deck goldens`);
    for (const item of controlled) {
      process.stdout.write(`${item.row.name}${item.theme === 'golden' ? '' : ` (${item.theme})`}\n${controlLine(item.tr.control)}\n`);
    }
    process.stdout.write(`\n${parts.join(' + ')}. `);
    if (blessed.length) process.stdout.write(`${blessed.length} re-blessed (the nightly bless commits PDFs; a PR does not). `);
    const band = controlled.filter((i) => controlPasses(i.tr.control)).length;
    if (band) process.stdout.write(`${band} drift(s) are the cross-machine band (same render as their bless commit here). `);
    process.stdout.write(anyFail ? `${failed.length} DRIFTED: ${failed.map((r) => r.name).join(', ')}\n` : band ? 'No source drift.\n' : 'all match committed goldens.\n');
    if (anyFail) {
      process.stdout.write(`Artifacts: ${relative(ROOT, OUT)}/. Re-bless with: node tools/regression-gate.mjs --bless [--only <name>]\n`);
      if (!control) {
        process.stdout.write(
          'A drift here is not yet evidence of a regression: the goldens were blessed on another machine. ' +
            'Add --control to re-render each one at the commit that blessed it, here, and get a verdict.\n',
        );
      }
    }
  }
  return anyFail ? 1 : 0;
}

// exitCode, not process.exit(): stdout to a pipe is written asynchronously, and exiting at
// once cut a --json report of the whole corpus off at 146,176 bytes (golden-bless.mjs).
process.exitCode = await main();
