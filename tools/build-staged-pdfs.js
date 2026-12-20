#!/usr/bin/env node
/**
 * Which markdown produces a committed PDF, and how to render it.
 *
 * Until goldens rollout step 3 this was the pre-commit `pdf-rebuild` hook, which
 * re-rendered and STAGED the PDF of every staged deck. Pull requests no longer commit
 * PDFs (tools/check-no-pdf-in-pr.mjs; engineering/decisions/2026-10-06-goldens-bot-
 * blessed.md §2.3): the nightly bless bot is their one writer. So this file is now
 *
 *   - the predicate `classify()`: which markdown should have a committed PDF. The bless
 *     bot uses it to find a deck that has none yet and render it;
 *   - `buildFor(files)`: render the PDFs those files produce, in place, and return the
 *     paths. The bot calls it; nothing stages the result except the bot's own commit;
 *   - a local preview: `node tools/build-staged-pdfs.js [file...]` renders the PDFs for
 *     the given files (default: the staged ones) and NEVER stages them. Do not commit
 *     what it writes; `git checkout -- '*.pdf'` puts the committed ones back.
 *
 * Scope — markdown that produces a committed PDF:
 *   examples/<name>.md                          → examples/<name>.pdf
 *   test/integration/baseline-decks/<name>.md   → sibling <name>.pdf
 *   exemplars/<sector>/<name>.md                → sibling <name>.pdf
 *   lib/components/<bucket>/<name>/<name>.gallery.md   (per-component)
 *       → build-galleries.js --only <name>  (light + dark)
 *   lib/components/<bucket>/<bucket>.gallery.md        (bucket survey)
 *       → build-bucket-galleries.js --only <bucket>  (light + dark)
 *
 * NOT in scope: component CSS / transforms / shared CSS / themes / the engine. Those
 * move many PDFs at once; the bless bot's nightly check of the whole corpus finds and
 * re-renders what they moved.
 *
 * Chrome: lattice.js auto-detects the puppeteer-cached binary,
 * so no CHROME_PATH wiring is needed here.
 *
 * Exit codes:
 *   0  every PDF rendered (or nothing to do)
 *   1  a render failed
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync, execFileSync, spawn } = require('node:child_process');
const { pluginKindFolders } = require('../lib/packages/fs.js');

const { EXTRA_NAMES } = require('./build-bucket-galleries');

const ROOT = path.join(__dirname, '..');
const EMULATOR = path.join(ROOT, 'lattice.js');

// Each deck render spawns its own headless Chromium, so cap how many run at
// once — unbounded parallelism across a many-deck commit would exhaust memory.
const DECK_CONCURRENCY = 3;

function stagedFiles() {
  const out = execSync('git diff --cached --name-only --diff-filter=ACMR', {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return out
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

// The consolidated showcase decks (examples/<id>-gallery.md) are GENERATED from
// the manifest set, not rendered as-is — so a staged edit to one, or to any
// chart/math component that feeds it, regenerates the whole showcase.
const { SHOWCASES: SHOWCASE_DEFS } = require('./build-showcase-galleries');
const SHOWCASE_IDS = new Set(SHOWCASE_DEFS.map((s) => s.id));
const SHOWCASE_BUCKETS = new Set(SHOWCASE_DEFS.flatMap((s) => s.buckets));

// Classify a staged path into a build job, or null if it produces no PDF.
function classify(file) {
  // Generated consolidated showcase deck — regenerate from manifests (do NOT
  // render the .md as-is to a single .pdf like a hand-authored deck).
  let m = file.match(/^examples\/([a-z][a-z0-9-]*)-gallery\.md$/);
  if (m && SHOWCASE_IDS.has(m[1])) return { kind: 'showcase', id: m[1] };
  // A change to a component in a showcase's bucket regenerates that showcase
  // (its slide is composed from the manifest.sample). Keyed on the manifest,
  // where `sample` lives.
  m = file.match(/^lib\/components\/([a-z-]+)\/[a-z-]+\/[a-z-]+\.manifest\.json$/);
  if (m && SHOWCASE_BUCKETS.has(m[1])) {
    return { kind: 'showcase', id: SHOWCASE_DEFS.find((s) => s.buckets.includes(m[1])).id };
  }

  // Hand-authored example deck.
  m = file.match(/^examples\/([a-z][a-z0-9-]*)\.md$/);
  if (m) return { kind: 'deck', src: file, out: `examples/${m[1]}.pdf` };

  // Hand-authored example deck in a SUBDIRECTORY (examples/token-contrast/<palette>.md).
  // The rule above is single-level, so the 13 token-contrast decks — each of which
  // ships a committed PDF — could never trigger a rebuild, and their PDFs went stale
  // the moment their markdown was edited.
  //
  // Deliberately NOT guarded on the sibling PDF already existing. That guard looks
  // tempting (it keeps prose like examples/chart-theme-gallery/README.md out) but it
  // is a permanent trap, not a bootstrap cost: a NEW deck has no PDF, so it fails the
  // guard, so the hook never renders one, so it fails the guard forever. The lowercase
  // leading character in the stem already excludes README.md, which is what the guard
  // was really for.
  // examples/chart-theme-gallery/ holds hand-rendered reviewer PDFs, not decks
  // (PDF_OWNERSHIP in tools/check-ownership.js): a note there must not become a golden.
  m = file.match(/^(examples\/[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*)\.md$/);
  if (m && !file.startsWith('examples/chart-theme-gallery/')) return { kind: 'deck', src: file, out: `${m[1]}.pdf` };

  // Design-system demo decks (design/<name>.gallery.md → sibling .pdf). These
  // "live with their owner" rather than under examples/, so tools/preview.js
  // deliberately skips them — but they DO ship a committed PDF, and nothing was
  // rebuilding it.
  m = file.match(/^(design\/[a-z][a-z0-9-]*\.gallery)\.md$/);
  if (m) return { kind: 'deck', src: file, out: `${m[1]}.pdf` };

  // CI baseline deck (lives with the test infra).
  m = file.match(/^(test\/integration\/baseline-decks\/[a-z][a-z0-9-]*)\.md$/);
  if (m) return { kind: 'deck', src: file, out: `${m[1]}.pdf` };

  // Worked exemplar deck (exemplars/<sector>/<name>.md → sibling .pdf).
  // Rendered as-is (the full deck); its committed PDF is the full tier.
  m = file.match(/^(exemplars\/[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*)\.md$/);
  if (m) return { kind: 'deck', src: file, out: `${m[1]}.pdf` };

  // The theme designer's palette audit. Another artifact whose committed PDF had
  // no producer at all — the same class as the logo gallery below, and named by the
  // same card (#1279). It is a ~90-slide sweep, so it is slow to rebuild; that cost
  // lands only when its own markdown is staged, which is the same deal every
  // exemplar already has.
  if (file === 'palettes/palette-audit.md') return { kind: 'deck', src: file, out: 'palettes/palette-audit.pdf' };

  // A hand-authored gallery OUTSIDE lib/components that still ships committed
  // goldens (build-bucket-galleries.js EXTRA_GALLERIES — today lib/base/_logo).
  // These were owned by nothing at all: no builder made them, no pixel gate
  // watched them, and the overflow ratchet's corpus did not reach them, so
  // editing the markdown left two stale PDFs in the tree with no signal (#1279).
  m = file.match(/^lib\/base\/.+\/([a-z][a-z0-9-]*)\.gallery\.md$/);
  if (m && EXTRA_NAMES.includes(m[1])) return { kind: 'bucket', name: m[1] };

  // Component / bucket gallery markdown. Disambiguate by depth:
  //   lib/components/<bucket>/<bucket>.gallery.md       → bucket
  //   lib/components/<bucket>/<name>/<name>.gallery.md  → component
  m = file.match(/^lib\/components\/(.+)\.gallery\.md$/);
  if (m) {
    const segs = m[1].split('/'); // e.g. ["anchor","title","title"] or ["anchor","anchor"]
    const stem = segs[segs.length - 1];
    if (segs.length === 2 && segs[0] === stem) return { kind: 'bucket', name: stem };
    if (segs.length === 3 && segs[1] === stem) return { kind: 'component', name: stem };
  }
  //   lib/plugins/<plugin>/kinds/<name>/<name>.gallery.md → component (a plugin's kind)
  m = file.match(/^lib\/plugins\/[^/]+\/kinds\/([a-z][a-z0-9-]*)\/\1\.gallery\.md$/);
  if (m) return { kind: 'component', name: m[1] };
  return null;
}

// Async single-deck render (one Chromium); resolves to the output path. Uses
// spawn + stdio:'inherit' (not execFile): the render streams progress straight
// to the terminal, and there is no captured-output buffer to overflow — execFile
// would buffer stdout to a 1 MB default and spuriously fail a chatty render.
function buildDeckAsync(job) {
  return new Promise((resolve, reject) => {
    process.stderr.write(`build-staged-pdfs: rendering ${job.out}\n`);
    const child = spawn('node', [EMULATOR, job.src, job.out, '--size', 'deck'], { cwd: ROOT, stdio: 'inherit' });
    child.on('error', (err) => reject(new Error(`${job.out}: ${err.message}`)));
    child.on('close', (code) => {
      if (code === 0) resolve(job.out);
      else reject(new Error(`${job.out}: exited ${code}`));
    });
  });
}

// Render the independent decks concurrently, capped at DECK_CONCURRENCY.
async function buildDecks(decks) {
  const out = [];
  let next = 0;
  async function worker() {
    while (next < decks.length) {
      const job = decks[next++];
      out.push(await buildDeckAsync(job));
    }
  }
  await Promise.all(Array.from({ length: Math.min(DECK_CONCURRENCY, decks.length) }, worker));
  return out;
}

function buildComponent(name) {
  execFileSync('node', [path.join(ROOT, 'tools', 'build-galleries.js'), '--only', name], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  return globGallery(`lib/components/**/${name}/${name}.gallery.{light,dark}.pdf`, name, false);
}

function buildBucket(name) {
  execFileSync('node', [path.join(ROOT, 'tools', 'build-bucket-galleries.js'), '--only', name], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  return [`lib/components/${name}/${name}.gallery.light.pdf`, `lib/components/${name}/${name}.gallery.dark.pdf`];
}

// Resolve a component's light/dark gallery PDFs without a glob dep:
// the per-component gallery sits at lib/components/<bucket>/<name>/.
function globGallery(_pattern, name, _bucket) {
  const base = path.join(ROOT, 'lib', 'components');
  for (const bucket of fs.readdirSync(base)) {
    const dir = path.join(base, bucket, name);
    const light = path.join(dir, `${name}.gallery.light.pdf`);
    if (fs.existsSync(light)) {
      return [
        path.relative(ROOT, light),
        path.relative(ROOT, path.join(dir, `${name}.gallery.dark.pdf`)),
      ];
    }
  }
  const kind = pluginKindFolders(base).find((k) => k.name === name);
  if (kind) {
    const dir = path.join(kind.parent, name);
    return [path.relative(ROOT, path.join(dir, `${name}.gallery.light.pdf`)), path.relative(ROOT, path.join(dir, `${name}.gallery.dark.pdf`))];
  }
  return [];
}

// Render the PDFs that `files` produce, in place. Returns the repo-relative paths written.
// Throws on the first render failure.
async function buildFor(files) {
  const decks = [];
  const components = new Set();
  const buckets = new Set();
  const showcases = new Set();

  for (const f of files) {
    const job = classify(f);
    if (!job) continue;
    if (job.kind === 'deck') decks.push(job);
    else if (job.kind === 'component') components.add(job.name);
    else if (job.kind === 'bucket') buckets.add(job.name);
    else if (job.kind === 'showcase') showcases.add(job.id);
  }

  const rebuilt = [];
  // Decks are independent (distinct outputs) → render concurrently. Component and bucket
  // gallery builds stay serial (the --only tools manage their own shared output).
  rebuilt.push(...(await buildDecks(decks)));
  for (const c of components) {
    process.stderr.write(`build-staged-pdfs: rendering component gallery ${c}\n`);
    rebuilt.push(...buildComponent(c));
  }
  for (const b of buckets) {
    process.stderr.write(`build-staged-pdfs: rendering bucket gallery ${b}\n`);
    rebuilt.push(...buildBucket(b));
  }
  for (const id of showcases) {
    process.stderr.write(`build-staged-pdfs: rendering showcase gallery ${id}\n`);
    execFileSync('node', [path.join(ROOT, 'tools', 'build-showcase-galleries.js')], { cwd: ROOT, stdio: 'inherit' });
    rebuilt.push(`examples/${id}-gallery.md`, `examples/${id}-gallery.light.pdf`, `examples/${id}-gallery.dark.pdf`);
  }
  return rebuilt.filter((p) => fs.existsSync(path.join(ROOT, p)));
}

async function main() {
  const args = process.argv.slice(2);
  const files = args.length ? args : stagedFiles();
  let written;
  try {
    written = await buildFor(files);
  } catch (err) {
    process.stderr.write(`build-staged-pdfs: render failed — ${err.message}\n`);
    process.exit(1);
  }
  if (written.length) {
    process.stderr.write(
      `build-staged-pdfs: rendered ${written.length} file(s) for local preview, NOT staged:\n` +
        written.map((p) => `  ${p}\n`).join('') +
        'Pull requests do not commit PDFs; the nightly bless bot does. Restore them with\n' +
        "  git checkout -- '*.pdf'   (and delete any new ones) before you commit.\n",
    );
  }
}

// Run by hand for a local preview. `require`d by the bless bot (classify, buildFor) and
// by test/unit/tools/staged-pdf-glob.test.js, which keeps classify() covering every deck
// that ships a committed PDF.
if (require.main === module) main();

module.exports = { classify, buildFor };
