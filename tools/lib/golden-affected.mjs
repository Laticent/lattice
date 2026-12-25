// WHICH GOLDENS CAN A PULL REQUEST'S DIFF AFFECT? — pure, so it is unit-tested.
//
// Under the bot-blessed design (2026-10-06-goldens-bot-blessed.md §2.2) a PR no longer
// commits PDFs, so `golden-diff` cannot learn what moved from the PDFs the PR changed. It
// learns it from the SOURCES the PR changed instead, renders those goldens fresh, and
// diffs them against the base branch's committed PDFs. This module is the mapping:
//
//   a deck's markdown (with a committed sibling PDF)  → that deck golden
//   a `*.gallery.md`                                  → that gallery, both moods
//   lib/layouts/<bucket>/<name>/**                 → <name>'s gallery + <bucket>'s gallery
//   lib/layouts/<bucket>/<shared, e.g. _x>/**       → every gallery in <bucket>
//   anything shared (engine, CSS, themes, emulator,
//     dependencies, the rest of lib/)                 → every gallery, bucket galleries first
//     (a package.json edit confined to `scripts` and other inert keys is not a dependency
//     change: renderRelevantChanges drops it first)
//   files that cannot change a render                 → nothing
//
// It errs toward rendering MORE: an unknown path under lib/ counts as shared. A deck whose
// only change is a shared input is NOT rendered here; ~200 decks is a nightly budget, not a
// per-PR one, and the nightly bless covers them. The cap bounds the per-PR cost; whatever
// it drops is counted and reported, never silently skipped (HARD RULE #25). The cap counts
// every render, deck or gallery·mood: a PR that edited 130 decks once rendered all 130 with no
// bound and hit the job's 25-minute timeout (#2826). A new deck (a PR's own demo, HARD RULE #9)
// is spent first so its PDF is always linked; edited decks and galleries then split what is left.

// Paths that cannot change how any golden renders.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SHOWCASE_MD_RE } from './golden-set.mjs';

const RENDER_IRRELEVANT = [
  /^lib\/authoring\//, // the deck linter
  /^lib\/diagnostics\//,
  /^lib\/playground\//,
  /\.docs\.md$/, // layout prose (HARD RULE #6), not slides
  /^lib\/README\.md$/,
];

// Paths outside lib/ that DO change renders, for every gallery.
const SHARED_OUTSIDE_LIB = [
  /^palettes\//,
  /^lattice\.js$/,
  /^mermaid-v11-min\.js$/,
  /^package(-lock)?\.json$/, // a dependency bump can move every render
  /^assets\/fonts\//,
  /^tools\/build-css\.js$/,
  /^tools\/build-galleries\.js$/,
  /^tools\/build-bucket-galleries\.js$/,
  /^tools\/lib\/golden-render\.mjs$/,
];

// package.json keys that cannot change a render. A change confined to these is not a
// dependency change: a PR that only adds an npm script must not widen the render to every
// gallery or skip the base render that tells "this PR moved it" from "stale on main" (#2583
// listed 46 changed slides for a one-line `scripts` edit). An ALLOWLIST, not a list of
// dependency fields, so a key nobody thought about (`version`, which lattice.js
// reads; `exports`; `engines`) still counts as a render input — the module errs toward
// rendering more. The lockfile is a separate path and always counts.
const PACKAGE_JSON_INERT_KEYS = new Set([
  'scripts', 'description', 'keywords', 'homepage', 'repository', 'bugs',
  'author', 'contributors', 'funding', 'license', 'files',
]);

/**
 * Does a package.json edit touch anything that can change a render?
 * @param {string|null} baseText  package.json on the base (null: absent there)
 * @param {string|null} headText  package.json on this branch (null: absent here)
 * @returns {boolean} false only when every changed top-level key is inert
 */
export function packageJsonMovesRenders(baseText, headText) {
  let base;
  let head;
  try {
    base = JSON.parse(baseText);
    head = JSON.parse(headText);
  } catch {
    return true; // missing or unparsable on a side: cannot prove it inert
  }
  if (!base || !head || typeof base !== 'object' || typeof head !== 'object') return true;
  for (const key of new Set([...Object.keys(base), ...Object.keys(head)])) {
    if (PACKAGE_JSON_INERT_KEYS.has(key)) continue;
    if (JSON.stringify(base[key]) !== JSON.stringify(head[key])) return true;
  }
  return false;
}

/**
 * The changed-path list golden-diff reasons about: `package.json` drops out when its edit is
 * inert, so neither the render scope nor the dependency-change rule sees it. The caller reads
 * the two texts lazily (`git show` costs a process), hence the thunks.
 * @param {string[]} changed
 * @param {() => string|null} readBase  package.json on the base
 * @param {() => string|null} readHead  package.json on this branch
 */
export function renderRelevantChanges(changed, readBase, readHead) {
  if (!changed.includes('package.json')) return changed;
  if (packageJsonMovesRenders(readBase(), readHead())) return changed;
  return changed.filter((f) => f !== 'package.json');
}

// The per-PR render cap (deck renders plus gallery × mood renders). golden-diff renders at most this many;
// the env GOLDEN_DIFF_RENDER_CAP overrides it there. One constant, so nothing that reasons
// about what a PR rendered can disagree with what it did.
export const DEFAULT_RENDER_CAP = 40;

const LAYOUT_RE = /^lib\/layouts\/([^/]+)\/([^/]+)\//;
// A plugin's kind (lib/plugins/<plugin>/kinds/<name>/…) and a plugin's shared kernel (…/shared/…).
const KIND_RE = /^lib\/plugins\/([^/]+)\/kinds\/([^/]+)\//;
const PLUGIN_SHARED_RE = /^lib\/plugins\/([^/]+)\/shared\//;
const REPO = fileURLToPath(new URL('../../', import.meta.url));

/** The bucket a plugin kind belongs to, from its manifest (the chart kinds are in `chart`). */
function kindBucket(plugin, name) {
  try {
    return JSON.parse(readFileSync(`${REPO}lib/plugins/${plugin}/kinds/${name}/${name}.manifest.json`, 'utf8')).bucket || null;
  } catch {
    return null;
  }
}
const BUCKET_FILE_RE = /^lib\/layouts\/([^/]+)\/[^/]+$/;
// The showcase decks (examples/<id>-gallery.md) survey whole buckets, so whatever reaches a
// bucket's gallery reaches every showcase that surveys that bucket too.
const SHOWCASES = createRequire(import.meta.url)('../build-showcase-galleries.js').SHOWCASES;
const showcasesOf = (bucket) => SHOWCASES.filter((s) => s.buckets.includes(bucket)).map((s) => `examples/${s.id}-gallery.md`);

/**
 * @param {string[]} changed   repo-relative paths the PR changed
 * @param {object}   corpus
 * @param {string[]} corpus.galleries    repo-relative `*.gallery.md` paths and showcase decks (`examples/<id>-gallery.md`)
 * @param {string[]} corpus.deckGoldens  repo-relative committed deck-golden `.pdf` paths
 * @param {number}   [corpus.cap]        max renders (decks + gallery × mood); default 40
 * @param {(md: string) => string|null} [corpus.newDeckPdf]  for a deck markdown with NO
 *        committed PDF yet: the PDF it should produce, or null when it is not a deck.
 *        Pull requests no longer commit PDFs (goldens step 3), so a new deck has none, and
 *        without this it would never be rendered on its PR.
 * @returns {{ galleries: string[], decks: string[], omitted: string[], omittedDecks: string[], scope: 'none'|'targeted'|'shared', reasons: string[] }}
 *   galleries    — `*.gallery.md` to render in both moods (within the cap)
 *   decks        — deck-golden `.pdf` paths to render (within the cap, new decks first)
 *   omitted      — galleries the cap dropped (left to the nightly bless)
 *   omittedDecks — decks the cap dropped (left to the nightly bless)
 */
export function affectedGoldens(changed, { galleries, deckGoldens, cap = DEFAULT_RENDER_CAP, newDeckPdf = () => null }) {
  const gallerySet = new Set(galleries);
  const deckSet = new Set(deckGoldens);
  const wantGalleries = new Set();
  const decks = new Set();
  const newDecks = new Set();
  const reasons = [];
  let shared = false;

  const galleryOf = (bucket, name) => `lib/layouts/${bucket}/${name}/${name}.gallery.md`;
  const bucketGallery = (bucket) => `lib/layouts/${bucket}/${bucket}.gallery.md`;
  const add = (g) => { if (gallerySet.has(g)) wantGalleries.add(g); };
  const addBucket = (bucket) => { add(bucketGallery(bucket)); for (const g of showcasesOf(bucket)) add(g); };

  for (const f of changed) {
    if (RENDER_IRRELEVANT.some((re) => re.test(f))) continue;
    // A gallery the gallery builders render. A `.gallery.md` they do not know (the
    // design-system decks under design/) is a deck, and falls through to the deck checks.
    if ((f.endsWith('.gallery.md') || SHOWCASE_MD_RE.test(f)) && gallerySet.has(f)) {
      add(f);
      continue;
    }
    if (f.endsWith('.md') && deckSet.has(f.replace(/\.md$/, '.pdf'))) {
      decks.add(f.replace(/\.md$/, '.pdf'));
      continue;
    }
    if (f.endsWith('.md')) {
      const pdf = newDeckPdf(f);
      if (pdf) { decks.add(pdf); newDecks.add(pdf); continue; }
    }
    if (f.endsWith('.pdf')) continue; // committed PDFs are golden-diff's other path
    const comp = f.match(LAYOUT_RE);
    if (comp) {
      const [, bucket, dir] = comp;
      if (dir.startsWith('_')) {
        // A bucket-shared directory (e.g. chart/_chart-family): every gallery in the bucket.
        for (const g of galleries) if (g.startsWith(`lib/layouts/${bucket}/`)) add(g);
        for (const g of showcasesOf(bucket)) add(g);
        reasons.push(`${f} is shared by the ${bucket} bucket`);
      } else {
        add(galleryOf(bucket, dir));
        addBucket(bucket);
      }
      continue;
    }
    const kind = f.match(KIND_RE);
    if (kind) {
      const [, plugin, name] = kind;
      add(`lib/plugins/${plugin}/kinds/${name}/${name}.gallery.md`);
      const bucket = kindBucket(plugin, name);
      if (bucket) addBucket(bucket);
      continue;
    }
    // A plugin's shared kernel, when the plugin owns kinds: every gallery of its kinds and their bucket's
    // gallery (what a bucket-shared `_` folder renders). A plugin with no kinds falls through to shared.
    const pluginShared = f.match(PLUGIN_SHARED_RE);
    if (pluginShared && galleries.some((g) => g.startsWith(`lib/plugins/${pluginShared[1]}/kinds/`))) {
      const kinds = galleries.filter((g) => g.startsWith(`lib/plugins/${pluginShared[1]}/kinds/`));
      for (const g of kinds) add(g);
      const buckets = new Set(kinds.map((g) => kindBucket(pluginShared[1], g.split('/')[4])).filter(Boolean));
      for (const b of buckets) addBucket(b);
      reasons.push(`${f} is shared by the ${pluginShared[1]} plugin's kinds`);
      continue;
    }
    const bucketFile = f.match(BUCKET_FILE_RE);
    if (bucketFile) {
      for (const g of galleries) if (g.startsWith(`lib/layouts/${bucketFile[1]}/`)) add(g);
      for (const g of showcasesOf(bucketFile[1])) add(g);
      continue;
    }
    if (f.startsWith('lib/') || SHARED_OUTSIDE_LIB.some((re) => re.test(f))) {
      shared = true;
      if (reasons.length < 5) reasons.push(`${f} is shared by every gallery`);
    }
  }

  if (shared) for (const g of galleries) wantGalleries.add(g);

  // Bucket galleries first: each is one sample slide per layout, so they cover the most
  // layouts per render. Then everything else, alphabetically.
  const isBucket = (g) => /^lib\/layouts\/([^/]+)\/\1\.gallery\.md$/.test(g);
  const ordered = [...wantGalleries].sort((a, b) => Number(isBucket(b)) - Number(isBucket(a)) || a.localeCompare(b));
  const perGallery = 2; // light + dark
  // New decks first, then the decks the PR edited, then galleries, then any edited decks still
  // waiting. An edited deck is a change the author made on purpose; a gallery is a guess about
  // what a shared file reaches. But 130 edited decks must not starve every gallery, so edited
  // decks take at most half of what the new decks leave while any gallery wants a render.
  const budget = Math.max(0, cap);
  const isNew = (d) => newDecks.has(d);
  const deckOrder = [...decks].sort((a, b) => Number(isNew(b)) - Number(isNew(a)) || a.localeCompare(b));
  const keptNew = deckOrder.filter(isNew).slice(0, budget);
  const edited = deckOrder.filter((d) => !isNew(d));
  const room = budget - keptNew.length;
  const firstEdited = edited.slice(0, ordered.length ? Math.floor(room / 2) : room);
  const fit = Math.floor((room - firstEdited.length) / perGallery);
  const keptGalleries = ordered.slice(0, fit);
  const left = room - firstEdited.length - keptGalleries.length * perGallery;
  const keptDecks = new Set([...keptNew, ...edited.slice(0, firstEdited.length + left)]);
  const scope = shared ? 'shared' : ordered.length || decks.size ? 'targeted' : 'none';
  return {
    galleries: keptGalleries,
    decks: [...keptDecks].sort(),
    omitted: ordered.slice(fit),
    omittedDecks: deckOrder.filter((d) => !keptDecks.has(d)),
    scope,
    reasons,
  };
}
