#!/usr/bin/env node
/**
 * Ownership / collision guard for the Lattice build.
 *
 * Several Lattice layers intentionally "share shape": every theme defines
 * the same token names, several transformers compose on the same slide
 * class, and every component CSS file scopes its rules under a class. That
 * shared shape is a feature — until two things claim the same name *by
 * accident*, at which point the loser is silently clobbered (last theme
 * wins, last transformer wins, last `<name>.styles.css` of a duplicated
 * name wins). The single-canonical-file build makes those clobbers
 * invisible, so this guard makes them loud instead: it hard-fails the
 * build on any unexpected collision, and forces intentional co-ownership
 * to be declared in an explicit allow-list below.
 *
 * Checks (all hard-fail):
 *   1. Transformer names are unique across the registry.
 *   2. A layout token owned by >1 transformer must be allow-listed in
 *      CO_OWNED_LAYOUTS (the image scrim/asset/text-panel trio is the
 *      one legitimate case today).
 *   3. Component names are unique across buckets (the CSS bundler and the
 *      docs generator both key by name; a duplicate silently drops one).
 *   4. No top-level selector is defined by more than one component's
 *      `<name>.styles.css`. Two files defining the same selector is the
 *      literal clobber: once concatenated into dist/lattice.css, the
 *      later one wins silently. Intentional duplicates go in
 *      SHARED_SELECTORS. (Self-scoping under `.<name>` is encouraged but
 *      not enforced — chart components legitimately restyle generated
 *      mermaid / function-plot SVG classes under `section`.)
 *   5. Every base palette (a theme that `@import 'lattice'`) defines the
 *      core token contract REQUIRED_THEME_TOKENS. Themes deliberately
 *      inherit most engine defaults from lattice.css `:root` and override
 *      selectively; only the core surface tokens are mandatory. A missing
 *      core token means the palette silently renders on engine defaults.
 *   6. Every layout variant a component actually implements — a modifier
 *      class chained onto its root element, or a name in its transform's
 *      dispatch array — is declared in the manifest `variants[]`. An
 *      undeclared variant is invisible: the docs/gallery generator only
 *      surfaces variants[] ∩ variantDocs, so the variant ships with no
 *      docs entry, no gallery slide, and no regression PDF (the drift
 *      that stranded radar/quadrant/word-cloud's variant catalogs).
 *      Structural root classes and documented aliases are escape-hatched
 *      via STRUCTURAL_ROOT_CLASSES / VARIANT_DECL_IGNORE.
 *
 * Usage:
 *   node tools/check-ownership.js            # report; exit 1 on any collision
 *   node tools/check-ownership.js --json     # machine-readable report
 *
 * Pure-ish: reads the manifests, the transformer registry, the component
 * CSS files, and themes/. No writes. Wired into `npm run build` and the
 * pre-commit hook.
 */

const fs = require('node:fs');
const { themeEntries, themePath } = require('../lib/theme/files.js');
const path = require('node:path');
// A repo-relative path with forward slashes on every platform: the allowlists and messages below are written with `/`,
// and `path.relative` returns backslashes on Windows (where it made every sanction look stale, so `npm run build` aborted there).
const relPosix = (from, to) => path.relative(from, to).split(path.sep).join('/');
const { discoverPackages, listFolderPackages } = require('../lib/packages/fs.js');

// ── A WORKING TREE IS NOT A FROZEN TREE ───────────────────────────────────────
//
// Every gate below walks the repo while other processes are writing to it. The one
// that provably does is `tools/check-lint-coverage.js`: it writes a real probe file
// into every directory Biome checks and removes it within the same run, deliberately —
// a probe outside the directory it is probing proves nothing about that directory's
// coverage, and gitignoring the name would make Biome skip it and every directory then
// read as silent. So during a `npm run build` there are transient `.js`/`.ts`/`.mjs`
// files in `lib/`, `docs/src/` and `tools/`, and a walk that `readdirSync`s one and then
// `statSync`s it can lose the race. Measured: a build running alongside `npm test` took
// out seven arms of `check-ownership.test.js`, all of them arms that call `run()` (#2117).
//
// These two are the tolerant primitives for that. They swallow ENOENT and NOTHING else,
// and only for a path the walk itself just listed: a file that EXISTS and cannot be read
// still throws, so no gate loses a tooth. A file that vanished mid-walk was not part of
// the tree the gate is describing.
function statOrNull(p) {
  try {
    return fs.statSync(p);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
function readFileOrNull(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
function readdirOrNull(p) {
  try {
    return fs.readdirSync(p);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

// The probe files themselves, excluded from every listing this file walks. Skipping them
// removes the race BY CONSTRUCTION for the one writer we know about, rather than leaving
// thirteen read sites each hoping to lose it gracefully. The prefix is imported, not
// retyped, so renaming it in the lint-coverage gate cannot silently reopen the hole.
//
// They are not hidden from anyone who needs to see them: a leaked probe still fails
// `npm run lint` on its own `debugger;`, which is the self-announcing property
// check-lint-coverage.js documents and relies on. This only stops a gate from describing
// a file that is being deleted as it reads it.
const { PROBE_PREFIX: LINT_PROBE_PREFIX } = require('./check-lint-coverage.js');
// The same race has a second writer: the gallery builders render a dark-injected copy
// beside each deck as `*.gallery.<theme>.tmp.md` (build-galleries.js,
// build-bucket-galleries.js, build-showcase-galleries.js, and the dark sweep's
// `*.darksweep.tmp.md`) and delete it when the render ends. The pre-commit `pdf-rebuild`
// job runs those builders IN PARALLEL with `affected-tests`, so a walk here listed the
// file and then read it after it was gone (ENOENT in checkTypedGlyphs). Every such file
// is gitignored and none is tracked, so nothing a gate should see ends `.tmp.md`.
const TRANSIENT_RENDER_RE = /\.tmp\.md$/;
const isTransientProbe = (name) => name.startsWith(LINT_PROBE_PREFIX) || TRANSIENT_RENDER_RE.test(name);
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { EXTRA_NAMES, EXTRA_GALLERIES } = require('./build-bucket-galleries');
const manifestSchemas = require('./manifest-schemas'); // the four manifest families + their JSON-Schema gate
const { checkManifestSchemas } = manifestSchemas;
const {
  componentDir, loadAll, manifestBucket, BUCKETS,
  UNIVERSAL_VARIANTS, SEMI_UNIVERSAL_VARIANTS, TAGS, MODIFIER_GROUPS,
} = require('../lib/components');
const { TRANSFORMERS } = require('../lib/transformers/registry');
const { PAIRS: TOKEN_CROSSWALK } = require('../lib/tokens/crosswalk');
const { findHexLiterals } = require('../lib/layout/gate'); // HARD RULE #3 hex matcher (reused, not reinvented)
const { FINISH_REGISTER } = require('../lib/core/resolve-finish'); // skill-freshness: authoritative finish list
const { resolveTokenExpr } = require('../lib/core/resolve-token-expr'); // cat-contrast: the engine's own custom-property evaluator (reused, not reinvented)
const { oklabDistance } = require('../lib/core/color.js'); // cat-contrast: perceptual distance for the ink collapse arm
// changelog fragments: the assembler owns the format — this gate only reports it (reused, not reinvented)
const { fragmentProblems: changelogFragmentProblems } = require('./changelog');
// changesets + the publish set: the formats live in their release modules; these gates only report them
const { changesetProblems } = require('./changesets');
const { publishSetProblems } = require('./release-packages');
const { followupProblems } = require('./followups');
// #1595: the contrast floor a token's value must meet, read off its role-based name.
// One source — the floors live there, not here (reused, not reinvented).
const { contractDrop, contractOf, SANCTIONED_TOKEN_CONTRACTS } = require('../lib/tokens/contracts');
// font-metrics pin: the table and the digests live together, beside what they
// describe — this gate only compares them against the bytes on disk.
const { GLYPH_UPPER, GLYPH_UPPER_FONTS } = require('../lib/plugins/chart-family/shared/svg-label');

const ROOT = path.join(__dirname, '..');
const COMPONENTS_DIR = path.join(ROOT, 'lib', 'components');
const THEMES_DIR = path.join(ROOT, 'themes');
const LIB_DIR = path.join(ROOT, 'lib');
const SKILLS_DIR = path.join(ROOT, 'design', 'skills');
// Layout-specific variants are styled in two places: a component's own
// <name>.styles.css, AND the shared base.modifiers.css (where the cross-
// cutting modifier block lives — e.g. obligation-matrix .pills/.lanes,
// split-panel/cards-stack .mirror). checkVariantDeclaration scans both so a
// variant defined only in base.modifiers can't go undeclared.
const BASE_MODIFIERS_CSS = path.join(ROOT, 'lib', 'base', 'base.modifiers.css');

// ── Allow-lists: declared, intentional shared shape ──────────────────────

// Layout class tokens legitimately owned by more than one transformer.
// The three image transformers compose on the same `image` slide: the
// asset places the <img>, the scrim overlays a gradient, the text-panel
// wraps the prose. They are designed to co-fire — see
// lib/transformers/registry.js and the image component docs.
const CO_OWNED_LAYOUTS = new Set(['image']);

// Top-level selectors that more than one component is allowed to define
// (normalized: whitespace collapsed to single spaces). Each entry is a
// documented, intentional shared rule — without it the duplicate-selector
// check hard-fails. Empty today: no two component files define the same
// selector. Populate only for a deliberate shared treatment.
const SHARED_SELECTORS = new Set([]);

// Class tokens that sit on a component's root element but are NOT
// author-facing layout variants — so checkVariantDeclaration must not
// demand a `variants[]` entry for them. Two legitimate kinds:
//   - the bare-default modifier a layout documents as "this IS the
//     default appearance" (kpi `briefing`),
//   - a preserved legacy spelling that aliases a declared variant
//     (image `left` → `mirror`).
// Keyed by component name → set of ignored root-class tokens. Add an
// entry only with a one-line justification; the default expectation is
// that every root modifier is a declared variant.
const VARIANT_DECL_IGNORE = new Map([
  ['kpi', new Set(['briefing'])],            // bare default appearance, documented as such
  // `heat` is the state-markers FAMILY modifier (base.modifiers.css § heat, base.docs.md), documented once there for
  // every family member; checklist only re-tints its row ground under it so the ground follows the inverted role.
  ['checklist', new Set(['heat'])],
  // `left`: legacy alias of `mirror` (base.modifiers.css). The others are DECK-REGISTER classes
  // (`heading-rule:` → resolve-heading-rule.js, `trim-spectrum:` → resolve-spectrum.js) that the card's divider reads
  // so it follows the deck's and the slide's own settings; they are not image variants.
  // `image-card-5` … `image-card-95` are the in-between backing levels (resolve-image-card.js BACKING_LEVELS):
  // one axis, documented once under `image-card-solid`/`-soft`/`-sheer`/`-clear`. Declaring each would add
  // seventeen identical gallery slides.
  ['image', new Set(['left', 'no-heading-rule', 'trim-spectrum-rainbow', 'trim-spectrum-solid', 'trim-spectrum-duo', 'trim-spectrum-mono', ...require('../lib/core/resolve-image-card.js').BACKING_LEVELS.map((n) => `image-card-${n}`)])],
  ['state-chart', new Set(['horizontal'])],  // documented back-compat alias of `lr inline`
  ['word-cloud', new Set(['canvas'])],        // chart-family-wide surface modifier, not a word-cloud-specific variant
]);

// Class tokens that may appear chained onto a component's root element
// but are shared structural scaffolding, not author-selectable variants.
// `chart-frame` is the wrapper the chart family applies to every chart
// section (section.<chart>.chart-frame); it is engine chrome, present on
// every chart regardless of variant.
// `lat-split-cards` is the cover-cards body marker the auto-split kernel stamps on a
// reshaped (transposed-to-cards) split page — engine chrome, not an author variant, exactly
// parallel to the `lat-split-native` cover-paginate body marker.
// `print` is the deck-wide PRINT canvas mode (a color-mode sibling of dark/light),
// stamped on every section when a deck is exported in print; a `section.print.<component>`
// rule (e.g. journey's print ramp re-resolution) is print-mode chrome, not an author
// variant of that component — exactly like a `section.dark.<component>` override would be.
// `form` is the composition model, stamped by the engine on every non-sovereign section.
// It JOINED this set on 2026-09-20, when `form` / `no-form` left the author vocabulary:
// until then it was an author-selectable chrome modifier, and nine components carry
// `section.<name>.form` rules that the variant-declaration gate would otherwise read as
// nine undeclared variants. It is scaffolding on the same footing as `chart-frame` — an
// author cannot select it, and cannot refuse it.
// `finish` is the backdrop register's compositor class (lib/core/resolve-finish.js stamps
// `finish finish-<name>` on every section of a `finish:` deck). A `section.<component>.finish`
// rule is how a component lets that deck-wide backdrop through its own fills — split-panel and
// split-compare stop flooding their panels over it — which is the register's chrome, not an
// author variant of the component, on the same footing as `print`.
// `lattice-exporting` is the Studio raster's export class: drawing-board-export.js stamps it on
// each section it rasterizes (html-to-image clones only the section), and base.finish.css swaps
// the clear layer's blur for a mask under it. A split panel's own clear layer follows the same
// swap, so `section.split-panel.finish.lattice-exporting` is export chrome, not an author variant.
const STRUCTURAL_ROOT_CLASSES = new Set(['chart-frame', 'lat-split-cards', 'lat-split-native', 'print', 'form', 'finish', 'lattice-exporting']);

// Search tags that legitimately apply to exactly ONE component — a
// genuinely-unique idiom or material with no sibling that shares it
// (`spider` is radar's alone; `formula` is math's alone). Every OTHER tag
// must be used by ≥2 components so the search facets cluster; a new
// singleton is almost always a typo or a tag that should be reused. Add an
// entry here only with that justification. The default expectation is reuse.
const SINGLETON_TAGS = new Set([
  'formula',    // math — typeset equations
  'donut',      // piechart — the donut idiom
  'spider',     // radar — the spider/radar idiom
  'tag-cloud',  // word-cloud — the tag-cloud idiom
  'themes',     // word-cloud — recurring themes/terms
  'definition', // glossary — term definitions
  'states',     // state-chart — state machine states
  'section-break', // divider — section-boundary idiom (was shared with subtopic, merged into divider.light 2026-06-07)
  'masonry',    // collage — the word authors search for a mixed-shape photo wall (the layout is justified, not staggered)
  'mood-board', // collage — the art-director name for the same slide
]);

// Core token contract every base palette must define directly. These are
// the surface tokens the portal and base layout consume without an engine
// fallback; everything else a theme may inherit from lattice.css `:root`.
const REQUIRED_THEME_TOKENS = Object.freeze([
  '--bg', '--bg-alt', '--border',
  // Both halves of the muted tier (#1715). `--muted-mark` is here for the same reason
  // the rest are: 73 engine reads consume it with no engine fallback, so a palette that
  // omits it drops every rule, hairline, grid line and skipped mark it paints.
  '--text-heading', '--text-body', '--text-secondary', '--text-muted', '--muted-mark',
  '--accent', '--accent-soft', '--bg-inverse',
]);

// HARD RULE #4: typography is a CLOSED 12-token, role-named `--fs-*` system
// (engineering/typography.md §1) — never t-shirt sizes (`--fs-md`/`--fs-lg`) or
// any ad-hoc name. `--fs-scale` is the cqi scale base the 12 derive from. A new
// `--fs-*` DECLARATION outside this set is the regression this gate blocks;
// adding a 13th role token is a deliberate act that updates this list + the doc.
// The list lives in lib/core/type-tokens.js, with each token's role, so the Studio's CSS completion
// offers exactly the names this gate accepts.
const CANONICAL_FS_TOKENS = require('../lib/core/type-tokens.js').TYPE_TOKEN_NAMES;

// ── Selector parsing (paren-aware) ────────────────────────────────────────

/** Strip /* *​/ comments. */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Extract the top-level style-rule selector preludes from a stylesheet.
 * Walks character by character tracking brace depth and paren depth so
 * commas and braces inside :is(...) / :where(...) / [attr] don't confuse
 * the scan. Selectors inside @media / @supports blocks are included (they
 * still need to be scoped); the bodies of @keyframes / @font-face are not
 * style rules and are skipped.
 *
 * Returns an array of selector-list strings (one per `{`), each still
 * comma-joined; split with splitTopLevel() for individual selectors.
 */
function topLevelSelectors(css) {
  const clean = stripComments(css);
  const selectors = [];
  let buf = '';
  let paren = 0;
  // Stack of block kinds: 'atSkip' (keyframes/font-face — ignore inner
  // rule preludes) or 'rule'/'atNest' (media/supports — collect inner).
  const stack = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '(') paren++;
    else if (ch === ')') paren--;

    if (paren > 0) {
      buf += ch;
      continue;
    }

    if (ch === '{') {
      const prelude = buf.trim();
      buf = '';
      const insideSkip = stack.includes('atSkip');
      if (prelude.startsWith('@')) {
        const name = prelude.slice(1).split(/[\s({]/)[0].toLowerCase();
        stack.push(name === 'keyframes' || name === 'font-face' ? 'atSkip' : 'atNest');
      } else {
        if (prelude && !insideSkip) selectors.push(prelude);
        stack.push('rule');
      }
    } else if (ch === '}') {
      buf = '';
      stack.pop();
    } else if (ch === ';' && stack[stack.length - 1] !== 'rule') {
      // A declaration terminator outside a rule body (e.g. an @import
      // prelude) — reset the prelude buffer.
      buf = '';
    } else {
      buf += ch;
    }
  }
  return selectors;
}

/** Split a selector list on top-level commas (paren-aware). */
function splitTopLevel(s) {
  const parts = [];
  let depth = 0;
  let bracket = 0;
  let buf = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket--;
    if (ch === ',' && depth === 0 && bracket === 0) {
      parts.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

/** Every `.class` token in a selector. */
function classTokens(selector) {
  return [...selector.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
}

/**
 * `.class` tokens at the top level of a compound selector — i.e. chained
 * directly onto the element, ignoring anything inside a functional
 * pseudo-class like `:not(...)`, `:has(...)`, `:is(...)`. Used to find
 * modifier classes without mistaking a `:not(:has(.foo))` presence check
 * for a modifier.
 */
function topLevelClassTokens(compound) {
  let depth = 0;
  let outside = '';
  for (const ch of compound) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0) outside += ch;
  }
  return classTokens(outside);
}

/**
 * True if `selector` is scoped to component `name`: it references a class
 * token that is either exactly `<name>` or in the component's BEM
 * namespace `<name>-*` (e.g. `gantt` owns `.gantt`, `.gantt-chart`,
 * `.gantt-lane`). Token-exact so `image` does not match `imagery`.
 */
function isScopedTo(selector, name) {
  return classTokens(selector).some((c) => c === name || c.startsWith(`${name}-`));
}

/**
 * Split a complex selector into its compound selectors on the top-level
 * combinators (descendant whitespace, `>`, `+`, `~`), paren- and
 * bracket-aware so `:is(a > b)` / `[attr~="x y"]` stay intact. Each
 * returned string is the run of simple selectors targeting one element.
 */
function splitCompounds(selector) {
  const compounds = [];
  let depth = 0;
  let bracket = 0;
  let buf = '';
  const flush = () => {
    if (buf.trim()) compounds.push(buf.trim());
    buf = '';
  };
  for (const ch of selector) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket--;
    if (depth === 0 && bracket === 0 && (ch === '>' || ch === '+' || ch === '~' || /\s/.test(ch))) {
      flush();
      continue;
    }
    buf += ch;
  }
  flush();
  return compounds;
}

/**
 * Layout-specific modifier class tokens a component's CSS applies to its
 * own root element — i.e. classes chained directly onto `.<name>`
 * (`section.<name>.<modifier>`), excluding the name, its `<name>-*` BEM
 * namespace, and the universal / semi-universal modifier vocabularies.
 * Descendant/structural classes (`.<name> .cell`) and attribute-driven
 * variants (`[data-variant="x"]`) are intentionally not returned here —
 * structural classes are not author modifiers, and attribute variants
 * come from the transform array instead (see transformModifierTokens).
 */
function cssRootModifierTokens(css, name) {
  const universal = new Set([...UNIVERSAL_VARIANTS, ...SEMI_UNIVERSAL_VARIANTS]);
  const mods = new Set();
  for (const list of topLevelSelectors(css)) {
    for (const sel of splitTopLevel(list)) {
      for (const compound of splitCompounds(sel)) {
        // Only classes at the top level of the compound are chained
        // modifiers; classes nested inside `:not(:has(.x))` / `:is(...)`
        // reference descendants or presence conditions, not modifiers.
        const tokens = topLevelClassTokens(compound);
        if (!tokens.includes(name)) continue; // not the component's root element
        for (const t of tokens) {
          if (t === name || t.startsWith(`${name}-`)) continue;
          if (universal.has(t)) continue;
          if (STRUCTURAL_ROOT_CLASSES.has(t)) continue;
          mods.add(t);
        }
      }
    }
  }
  return mods;
}

/** Locate a component's <name>.transform.js across the bucket-nested tree. */
function componentTransformPath(m) {
  const bucket = manifestBucket(m);
  const candidates = [
    path.join(componentDir(m, COMPONENTS_DIR, bucket), `${m.name}.transform.js`),
    path.join(COMPONENTS_DIR, m.name, `${m.name}.transform.js`),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

/**
 * Variant names a transform branches on, read from its
 * `const *_MODIFIERS = [...]` / `*_VARIANTS = [...]` array literals.
 * Source-text scan (no eval) — these arrays are the canonical list a
 * transform dispatches over (e.g. RADAR_MODIFIERS, QUADRANT_MODIFIERS).
 */
function transformModifierTokens(src) {
  const universal = new Set([...UNIVERSAL_VARIANTS, ...SEMI_UNIVERSAL_VARIANTS]);
  const mods = new Set();
  const arrays = src.matchAll(/\b(?:const|let|var)\s+\w*(?:MODIFIERS|VARIANTS)\s*=\s*\[([^\]]*)\]/g);
  for (const arr of arrays) {
    for (const lit of arr[1].matchAll(/['"]([\w-]+)['"]/g)) {
      if (!universal.has(lit[1])) mods.add(lit[1]);
    }
  }
  return mods;
}

/**
 * Cross-check: every layout variant a component actually implements —
 * in its CSS (root-element modifier classes) or its transform (the
 * dispatch array) — must be declared in the manifest `variants[]`, or
 * the docs/gallery generator silently omits it (the radar/quadrant/
 * word-cloud drift class). The inverse (declared-but-unimplemented) is
 * left to manual review; this guard only catches the invisible-variant
 * case. False positives are escape-hatched via VARIANT_DECL_IGNORE.
 */
function checkVariantDeclaration(manifests, errors) {
  const baseModifiersCss = fs.existsSync(BASE_MODIFIERS_CSS)
    ? fs.readFileSync(BASE_MODIFIERS_CSS, 'utf8')
    : '';
  for (const m of manifests) {
    const declared = new Set(Array.isArray(m.variants) ? m.variants : []);
    const ignore = VARIANT_DECL_IGNORE.get(m.name) || new Set();
    const implemented = new Set();

    const cssPath = componentStylesPath(m);
    if (cssPath) {
      for (const t of cssRootModifierTokens(readCssSource(cssPath), m.name)) {
        implemented.add(t);
      }
    }
    // Also scan the shared modifier stylesheet — many layout variants
    // (e.g. obligation-matrix .pills/.lanes) are defined there, not in the
    // component's own CSS, and would otherwise escape the check.
    for (const t of cssRootModifierTokens(baseModifiersCss, m.name)) {
      implemented.add(t);
    }
    const txPath = componentTransformPath(m);
    if (txPath) {
      for (const t of transformModifierTokens(fs.readFileSync(txPath, 'utf8'))) {
        implemented.add(t);
      }
    }

    const missing = [...implemented]
      .filter((v) => !declared.has(v) && !ignore.has(v))
      .sort();
    if (missing.length) {
      errors.push(
        `component "${m.name}" implements variant(s) absent from its manifest "variants": ${missing.join(', ')}. ` +
        `Declare each in "variants" with a matching "variantDocs" entry so the docs/gallery generator surfaces it; ` +
        `if a token is internal structure rather than an author modifier, add it to VARIANT_DECL_IGNORE in tools/check-ownership.js.`,
      );
    }
  }
}

/**
 * Cross-check the search-tag vocabulary CLUSTERS. Per-manifest validity
 * (membership in the controlled vocabulary, the complementary rule, the
 * 3-5 count) is already enforced by validate() at load time; this guard
 * adds the cross-component property that vocabulary alone can't express:
 *
 *   - Every tag used by exactly one component must be allow-listed in
 *     SINGLETON_TAGS. An un-allow-listed singleton is the tag-equivalent
 *     of the invisible-variant drift — a one-off term that fragments
 *     search instead of clustering it (the author searches `roadmap` and
 *     finds nothing because the lone tag was `roadmapping`).
 *   - No vocabulary term may be DEAD (used by zero components). Dead
 *     vocabulary is noise the next author has to wade through; prune it
 *     from TAG_GROUPS or assign it.
 */
function checkTagClustering(manifests, errors) {
  const usage = new Map();
  for (const t of TAGS) usage.set(t, 0);
  for (const m of manifests) {
    if (!Array.isArray(m.tags)) continue;
    for (const t of m.tags) usage.set(t, (usage.get(t) || 0) + 1);
  }
  const singletons = [];
  const dead = [];
  for (const [t, n] of usage) {
    if (n === 0) dead.push(t);
    else if (n === 1 && !SINGLETON_TAGS.has(t)) singletons.push(t);
  }
  if (singletons.length) {
    errors.push(
      `search tag(s) used by exactly one component: ${singletons.sort().join(', ')}. ` +
      `A tag must cluster (≥2 components) so the docs-portal filter groups, not fragments. ` +
      `Reuse the tag on a sibling component, or — if it is genuinely unique to one layout — ` +
      `add it to SINGLETON_TAGS in tools/check-ownership.js with a one-line justification.`,
    );
  }
  if (dead.length) {
    errors.push(
      `tag vocabulary term(s) used by no component: ${dead.sort().join(', ')}. ` +
      `Dead vocabulary is search noise — assign each term to a component or remove it from TAG_GROUPS in lib/components/index.js.`,
    );
  }
}

// ── Theme token parsing ────────────────────────────────────────────────────

function parseThemeTokens(css) {
  const clean = stripComments(css);
  const names = new Set();
  for (const m of clean.matchAll(/(--[\w-]+)\s*:/g)) names.add(m[1]);
  return names;
}

// ── Theme manifests: the ONE scope declaration ─────────────────────────────
//
// `themes/<name>/<name>.manifest.json` declares a palette's IDENTITY and ROLE — never a
// token name and never a token value. That split is the whole design: the manifest
// owns SCOPE (which themes a rule applies to), the code owns CONTRACT (what the
// rule requires). A manifest that listed tokens would be a second copy of the CSS,
// and this repo has already run that experiment — `token-parity.test.js` and
// `theme-scorecard.js` are two hand-written token lists of one contract and they
// drifted (95 vs 91), with `carta` missing from both.
//
// Scope used to be inferred three different, non-nested ways (this function's
// `@import 'lattice'` predicate → 14 files; `checkCatInkDeclared`'s per-file
// `--cat-1-edge` heuristic → 15; `derive-cat-ink.js`'s → 15) plus five hardcoded
// name arrays. `carta` fell out of two of them entirely and was gated by neither.
// Now it is declared once and read everywhere. See
// engineering/decisions/2026-08-09-theme-token-contract.md.

/** Every theme manifest, keyed by name. Throws on malformed JSON — a manifest that
 *  cannot be read is a build failure, not a silently skipped file. */
function listThemeManifests(themesDir = THEMES_DIR) {
  const out = new Map();
  // The package spine owns the enumeration (lib/packages/fs.js), so the theme walks
  // share one idea of what a theme's files are.
  for (const [stem, names] of listFolderPackages('theme', themesDir)) {
    const file = `${stem}.manifest.json`;
    if (!names.includes(file)) continue;
    const p = path.join(themesDir, stem, file);
    let m;
    try {
      m = JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (e) {
      throw new Error(`themes/${stem}/${file} is not valid JSON: ${e.message}`);
    }
    // `null`, an array, or a scalar all parse fine and then blow up as a raw TypeError
    // in whichever gate touches them first. Fail here, where the message names the file.
    if (m === null || typeof m !== 'object' || Array.isArray(m)) {
      throw new Error(`themes/${stem}/${file} must be a JSON object (got ${Array.isArray(m) ? 'an array' : String(m === null ? 'null' : typeof m)}).`);
    }
    out.set(file.replace(/\.manifest\.json$/, ''), m);
  }
  return out;
}

/** Theme CSS files on disk, by name. */
function listThemeFiles(themesDir = THEMES_DIR) {
  const out = new Map();
  for (const [stem, names] of listFolderPackages('theme', themesDir)) {
    if (names.includes(`${stem}.css`)) out.set(stem, fs.readFileSync(path.join(themesDir, stem, `${stem}.css`), 'utf8'));
  }
  return out;
}

/**
 * Base palettes — the themes that declare the full token contract.
 *
 * SCOPE COMES FROM THE MANIFEST (`role: "base"`), not from re-sniffing the CSS.
 * `checkThemeRoles` separately proves every declared role matches what the file
 * actually does, so this stays honest without every caller re-deriving it.
 */
function listBasePalettes() {
  const manifests = listThemeManifests();
  const files = listThemeFiles();
  const out = [];
  for (const [name, m] of manifests) {
    if (m.role !== 'base') continue;
    const css = files.get(name);
    if (css === undefined) continue; // G1 reports the orphan; don't double-fail here
    out.push({ name, tokens: parseThemeTokens(css), manifest: m });
  }
  return out;
}


// ── Checks ──────────────────────────────────────────────────────────────────

/** Surface tokens whose light/dark arms decide whether a palette has two faces. */
const FACE_TOKENS = ['bg', 'bg-alt', 'text-body', 'text-heading', 'border', 'accent'];

/**
 * The palette's own root `color-scheme`, WITH its specificity — which is load-bearing:
 *
 *   `:where(:root) { color-scheme: light }`  a zero-specificity DEFAULT. Every base
 *                                           palette ships one; an author override wins.
 *   `:root { color-scheme: dark }`           a PIN. The `-dark` wrappers use this.
 *   `:root { … }` + `:root:root { … }`       a HARD pin, declared at BOTH (a11y-base: color-vision
 *                                           separation is tuned for one canvas).
 *
 * A pin narrows the palette to one face. A default does not — carbone ships a `dark`
 * default and is dark-only for a different reason: it declares FLAT surface hexes and
 * opts out of `light-dark()` switching entirely (`themes/carbone/carbone.css` says so in its
 * own header), so there is no second face to resolve.
 */
function themeRootScheme(cssText) {
  const css = stripComments(cssText);
  const pin = /^[ \t]*(:root(?::root)*)\s*\{[^}]*color-scheme\s*:\s*([a-z]+)/m.exec(css);
  if (pin) return { mode: pin[2], pinned: true };
  const def = /:where\(:root\)\s*\{[^}]*color-scheme\s*:\s*([a-z]+)/.exec(css);
  if (def) return { mode: def[1], pinned: false };
  return null;
}

/**
 * Split `light-dark(A, B)` into its two arms, PAREN-AWARE.
 *
 * A naive `/light-dark\(\s*([^,]+),\s*([^)]+)\)/` gets both arms wrong the moment one
 * contains a comma or a paren of its own — `light-dark(var(--x), var(--x))` truncates
 * the second arm to `var(--x` and reads as two DIFFERENT arms, which is the exact
 * false-negative this gate exists to prevent (a palette re-tuned to degenerate arms
 * would keep its declared second face and the gate would stay green). Shipped palettes
 * happen to use `light-dark(#hex, var(--scheme-dark-*))`, so the naive form was right
 * only by luck of the arm ordering.
 */
function splitLightDark(value) {
  const open = value.indexOf('light-dark(');
  if (open === -1) return null;
  let depth = 0;
  let comma = -1;
  const start = open + 'light-dark('.length;
  for (let i = start; i < value.length; i += 1) {
    const c = value[i];
    if (c === '(') depth += 1;
    else if (c === ')') {
      if (depth === 0) {
        return comma === -1 ? null : [value.slice(start, comma).trim(), value.slice(comma + 1, i).trim()];
      }
      depth -= 1;
    } else if (c === ',' && depth === 0 && comma === -1) comma = i;
  }
  return null;
}

/** True when any surface token declares a genuinely different light vs dark arm. */
function themeArmsDiffer(cssText) {
  const css = stripComments(cssText);
  for (const t of FACE_TOKENS) {
    // `(?:^|[;{\s])` so `--panel-bg:` can never be read as `--bg:`.
    const m = new RegExp(`(?:^|[;{\\s])--${t}\\s*:\\s*([^;]+);`, 'm').exec(css);
    if (!m) continue;
    const arms = splitLightDark(m[1]);
    if (arms && arms[0] !== arms[1]) return true;
  }
  return false;
}

/** The faces a palette actually has, derived from its CSS — the truth `modes` is checked against. */
function themeActualModes(name, files, manifests, seen = new Set()) {
  if (seen.has(name)) return ['light'];
  seen.add(name);
  const css = files.get(name);
  if (css === undefined) return ['light'];
  const scheme = themeRootScheme(css);
  if (scheme?.pinned) return [scheme.mode];
  if (themeArmsDiffer(css)) return ['light', 'dark'];
  const parent = manifests.get(name)?.extends;
  if (parent && files.has(parent)) return themeActualModes(parent, files, manifests, seen);
  return scheme ? [scheme.mode] : ['light', 'dark'];
}

/**
 * G1 — BIJECTION. Every `themes/*.css` has a manifest and every manifest has a file,
 * and the manifest's `name` matches its filename.
 *
 * This is the gate none of the eight previous theme enumerations could have. `carta`
 * is a shipped base palette that `token-parity.test.js` and `theme-scorecard.js` both
 * omitted from their hardcoded arrays, so neither checked it — for months, silently,
 * because a hardcoded list cannot report what is missing from it. A declared scope can.
 */
function checkThemeManifestCoverage(errors, themesDir = THEMES_DIR) {
  const files = listThemeFiles(themesDir);
  const manifests = listThemeManifests(themesDir);
  for (const name of files.keys()) {
    if (!manifests.has(name)) {
      errors.push(
        `themes/${name}/${name}.css has no manifest. Every theme declares its identity and role in ` +
        `themes/${name}/${name}.manifest.json (schema: themes/theme.schema.json) — that declaration is ` +
        'what every theme gate reads its scope from, so an undeclared palette is an ungated one.',
      );
    }
  }
  for (const [name, m] of manifests) {
    if (!files.has(name)) {
      errors.push(`themes/${name}/${name}.manifest.json has no themes/${name}/${name}.css. Delete the stale manifest or add the palette.`);
      continue;
    }
    if (m.name !== name) {
      errors.push(
        `themes/${name}/${name}.manifest.json declares name "${m.name}" but its filename says "${name}". ` +
        'The name IS the identifier a deck\'s `theme:` resolves to, so the two cannot disagree.',
      );
    }
  }
}

/**
 * G1b — THE MANIFEST MATCHES ITS SCHEMA.
 *
 * `themes/theme.schema.json` is the field reference, and until this gate existed it was
 * decoration: nothing in the repo runs a JSON-Schema validator, so a manifest could
 * omit a required field, misspell an enum value, or carry an unknown key and every gate
 * stayed green. That is not a wash against the hand-maintained lists this replaced — it
 * is worse. Deleting `tier` from `themes/indaco/indaco.manifest.json` drops the DEFAULT palette
 * out of `CURATED`, out of `BUILTIN_PALETTES`, out of the picker, and `StudioShell` then
 * resets every visitor sitting on it — all from one absent JSON field, where the old
 * breakage needed a visible name deleted from an array in a reviewed diff.
 *
 * Enforced FROM the schema file rather than a hand mirror of it, so the schema is the
 * single declaration it claims to be.
 *
 * This used to walk the schema itself, in a deliberate subset — `required`,
 * `additionalProperties`, `enum`, `type`, `pattern`, and the one `if/then/else` — with a
 * note saying to reach for a real validator if it ever needed more. It did: components
 * and the Form frames need `patternProperties` and nested objects, and the walker checked
 * neither, so three component manifests carried undeclared fields two levels down while
 * every gate stayed green. The walk now lives in tools/manifest-schemas.js on top of ajv,
 * shared by all four manifest families, and this stays as the theme family's named entry
 * point — the name is what the theme-contract decision record and its test refer to.
 *
 * NOT called from `run()`: `checkManifestSchemas` already covers the theme family there,
 * and calling both would report every theme shape error twice. This entry point exists so
 * a caller can check the theme family alone, against a fixture directory.
 */
function checkThemeManifestShape(errors, themesDir = THEMES_DIR) {
  const fam = manifestSchemas.family('theme');
  const override = path.resolve(themesDir) === path.resolve(THEMES_DIR) ? null : themesDir;
  manifestSchemas.checkFamily(errors, fam, { dir: override });
}

/**
 * G2 — ROLE AGREES WITH THE FILE. A manifest may not lie about what kind of theme it is.
 *
 * Same shape as `checkAdaptDeclarations`: the manifest declares intent, the gate proves
 * it against the real source. `base` imports the engine and declares the contract;
 * `variant-dark` imports a base and declares no tokens of its own; `derived-variant`
 * imports the theme it names in `extends`.
 */
function checkThemeRoles(errors, themesDir = THEMES_DIR) {
  const files = listThemeFiles(themesDir);
  const manifests = listThemeManifests(themesDir);
  for (const [name, m] of manifests) {
    const cssText = files.get(name);
    if (cssText === undefined) continue; // G1 owns the orphan
    const css = stripComments(cssText);
    // EVERY import, not just the first. Reading only the first let a second
    // `@import 'carbone';` sit under `@import 'lattice';` and pull in an entirely
    // different palette with the gate green — the declaration would be true about the
    // line it named and silent about the one that mattered.
    // `\s*` (not `\s+`) and comment-stripped: the dist palettes ship the import
    // minified as `@import"indaco";`, which the `\s+` form MISSED — this gate would
    // then report a correct theme as declaring `extends` while importing nothing. That
    // divergence is the one the theme-graph work exists to end, so it is fixed here in
    // G2 rather than duplicated into a second gate.
    // See engineering/decisions/2026-08-16-manifest-is-the-theme-contract.md.
    const imports = [...css.matchAll(/@import\s*(['"])([^'"]+)\1\s*;?/g)].map((x) => x[2]);
    // COUNT separately from EXTRACT. The strict backreferenced form above cannot read a
    // mismatched-quote import (`@import "x';`) — correctly, it is not a valid name — but
    // that also made a SECOND such line invisible to the >1 guard below, which is the one
    // thing this block's comment calls load-bearing. Count every theme-name-ish import,
    // `url(…)` excluded, so a smuggled second edge is still reported.
    const importCount = [...css.matchAll(/@import\s*(?!url\()['"]?[^;\n]*;/g)].length;
    const imp = imports[0] ?? null;
    const shown = imports.length ? imports.map((i) => `'${i}'`).join(' + ') : 'nothing';
    const tokens = parseThemeTokens(cssText).size;

    if (imports.length > 1 || importCount > 1) {
      errors.push(
        `theme "${name}" @imports ${shown}. A theme extends exactly one thing — the engine, or one other theme — ` +
        'because that single edge is what `role`/`extends` declares and what every scope decision reads.',
      );
    }

    if (m.role === 'base') {
      if (imp !== 'lattice') {
        errors.push(`theme "${name}" declares role "base" but @imports ${shown} — a base palette extends the engine ('lattice').`);
      }
      if (m.extends !== undefined) {
        errors.push(`theme "${name}" declares role "base" and an \`extends\` — a base palette extends the engine, not another theme. Drop \`extends\`.`);
      }
      if (tokens === 0) {
        errors.push(`theme "${name}" declares role "base" but declares no tokens of its own — a base palette carries the contract, so this is a variant, not a base.`);
      }
    } else {
      if (!m.extends) {
        errors.push(`theme "${name}" declares role "${m.role}" but no \`extends\` — say which theme it builds on.`);
      } else if (imp !== m.extends) {
        errors.push(`theme "${name}" declares \`extends: "${m.extends}"\` but @imports ${shown}. The declaration must match the file.`);
      }
      if (m.role === 'variant-dark' && tokens > 0) {
        errors.push(
          `theme "${name}" declares role "variant-dark" but declares ${tokens} token(s) of its own. ` +
          'A variant-dark is a thin wrapper that only pins the canvas; a file that overrides tokens is a "derived-variant".',
        );
      }
      if (m.role === 'derived-variant' && tokens === 0) {
        errors.push(
          `theme "${name}" declares role "derived-variant" but overrides no tokens. ` +
          'A file that only pins the canvas is a "variant-dark".',
        );
      }
    }

    if (m.family === 'a11y' && m.cvd === undefined && !name.endsWith('-base')) {
      errors.push(`theme "${name}" is in the a11y family but names no \`cvd\` — say which color-vision deficiency it targets, or make it the family's shared base.`);
    }
    // The picker lists base palettes and the CVD palettes; both need a swatch.
    const listed = m.role === 'base' || m.cvd !== undefined;
    if (listed && !m.swatch) {
      errors.push(`theme "${name}" is listed in the palette picker but declares no \`swatch\` — the picker dot is curated data that cannot be derived from the palette.`);
    }
    if (listed && !Number.isInteger(m.order)) {
      errors.push(`theme "${name}" is listed in the palette picker but declares no \`order\` — menu position is curated (the brand group leads with indaco, not alphabetically), so it cannot be derived.`);
    }
    // A base palette's picker group. THEME 1.0 moved `tier` out of the public contract (spec/THEME-1.0.md §5: a
    // reader ignores it), so the schema no longer requires it; Lattice's own catalog still does. Without it, a base
    // palette falls out of CURATED and MORE_THEMES (tools/build-theme-catalog.js), out of the picker, and StudioShell
    // resets every visitor sitting on it, with every gate green.
    if (m.role === 'base' && m.tier === undefined) {
      errors.push(`theme "${name}" is a base palette but declares no \`tier\` — the picker groups base palettes as \`curated\` or \`more\`, and one with neither is listed nowhere.`);
    }
  }

  // Order must be unique WITHIN a group, or the generated catalog's sort is arbitrary
  // and the menu silently reshuffles between builds.
  const groups = new Map();
  for (const [name, m] of manifests) {
    if (!files.has(name)) continue;
    const key = m.cvd ? 'a11y' : (m.role === 'base' ? m.tier : null);
    if (key == null || !Number.isInteger(m.order)) continue;
    if (!groups.has(key)) groups.set(key, new Map());
    const seen = groups.get(key);
    if (seen.has(m.order)) {
      errors.push(`themes "${seen.get(m.order)}" and "${name}" both declare order ${m.order} in the "${key}" picker group — the menu order would be arbitrary.`);
    } else {
      seen.set(m.order, name);
    }
  }
}

// ─── Theme identity: ONE owner, two verified projections ──────────────────
// A palette's name exists in three places — the manifest's `name` field, the
// filename, and the `@theme` directive in the CSS — and until 2026-08-16 NOTHING
// bound them. `checkThemeRoles` keys by filename and never reads `@theme` at all,
// so `themes/foo/foo.css` declaring `@theme bar` would pass every gate and register
// under a name nobody expects. All 32 palettes agreed by discipline alone, and
// design/skills/theme.md already told authors the directive "MUST match the
// filename" — a promise the machine did not keep.
//
// THE MANIFEST OWNS THE NAME. It is already the single declaration of which
// palettes exist (tools/build-theme-catalog.js reads it for the picker, roles,
// swatches). The filename and `@theme` are PROJECTIONS of that owner, and this
// gate is what makes them projections rather than independent copies.
//
// Why `@theme` stays in the source CSS at all, when `@size` did not: the source
// file is the Marp theme the Marp kit and the Export-to-Marp bundle carry (minified, as
// `dist/themes/<name>-min.css`), and Marpit THROWS without the
// directive — where a missing `@size` merely degraded to the default box. Identity
// has to travel with the bytes; geometry did not. The package also exports the source file as
// `@laticent/lattice/themes/<name>.theme.css` (#3776), the form `addThemes` registers.
// See engineering/decisions/2026-08-16-theme-identity-ownership.md.
const THEME_DIRECTIVE_RE = /@theme\s+([A-Za-z0-9_-]+)/;
function checkThemeIdentity(errors, themesDir = THEMES_DIR) {
  const files = listThemeFiles(themesDir);
  const manifests = listThemeManifests(themesDir);

  for (const [fileName, cssText] of files) {
    const declared = THEME_DIRECTIVE_RE.exec(cssText)?.[1];
    if (!declared) {
      errors.push(
        `themes/${fileName}/${fileName}.css declares no \`@theme\`. The file is a published export ` +
        `(\`@laticent/lattice/themes/${fileName}.css\`) that README.md calls a Marp theme file, and ` +
        `Marp throws without the directive. Add \`/* @theme ${fileName} */\` as the first line.`,
      );
      continue;
    }
    if (declared !== fileName) {
      errors.push(
        `themes/${fileName}/${fileName}.css declares \`@theme ${declared}\` — the filename says "${fileName}". ` +
        `A theme registers under the name in the directive, so these disagreeing means the palette ` +
        `loads under a name no picker, manifest, or \`@import\` refers to. Make them match.`,
      );
    }
    const m = manifests.get(fileName);
    if (m && m.name !== undefined && m.name !== fileName) {
      errors.push(
        `themes/${fileName}/${fileName}.manifest.json declares \`"name": "${m.name}"\` — the filename says ` +
        `"${fileName}". The manifest OWNS the theme's name; the filename and \`@theme\` are ` +
        `projections of it, so all three have to agree.`,
      );
    }
  }

  // The engine base is not in themes/, but it is registered by name like any other
  // theme (`@import 'lattice'` resolves against it), so its directive is load-bearing too.
  const baseCss = fs.readFileSync(path.join(ROOT, 'lib', '_theme.css'), 'utf8');
  const baseName = THEME_DIRECTIVE_RE.exec(baseCss)?.[1];
  if (baseName !== 'lattice') {
    errors.push(
      `lib/_theme.css declares \`@theme ${baseName ?? '(nothing)'}\` — it must be \`lattice\`. ` +
      `Every palette says \`@import 'lattice'\`, and that import resolves against this name; ` +
      `change it and all 32 palettes silently collapse to scaffold-only CSS.`,
    );
  }
}

// ─── Package identity: the manifest owns the name, for EVERY kind ──────────
// engineering/decisions/2026-09-23-portable-packages.md §3.2. `checkThemeIdentity`
// above binds a theme's filename, manifest and `@theme`. This generalizes the rule to
// every package kind through the spine (lib/packages/): the manifest's `name` is the
// identity, and the folder name and every role file's `<name>.` prefix are projections
// that must agree with it. Before this, all 71 component folders matched their manifests
// by discipline alone — a renamed folder, or a `kpi.styles.css` left behind by a rename,
// passed every gate.
//
// It also asserts the spine's discovery is COMPLETE against the manifest-schema sweep:
// a package the schema gate knows about but the spine can't see would drop out of the
// generated index silently.
function checkPackageIdentity(errors, { root } = {}) {
  const found = discoverPackages(root ? { root } : {});
  for (const { path: where, result } of found) {
    for (const e of result.errors) errors.push(`${where}: ${e} (package identity — the manifest owns the name)`);
  }
  if (root) return;
  const { family, listFamilyManifests } = require('./manifest-schemas');
  for (const [type, fam] of [['theme', 'theme'], ['component', 'component']]) {
    const swept = listFamilyManifests(family(fam)).length;
    const seen = found.filter((f) => f.type === type).length;
    if (swept !== seen) {
      errors.push(
        `the package spine found ${seen} ${type} package(s) but the manifest-schema sweep found ${swept} — ` +
          'lib/packages/fs.js and tools/manifest-schemas.js disagree about where these live.',
      );
    }
  }
}

// ─── Finish packages ↔ their CSS ───────────────────────────────────────────
// A shipped finish is a package (lib/finishes/<name>/): the register, the Studio's
// catalog, its preset recipes AND its `section.finish-<name>` rule in base.finish.css are
// all generated from it (portable-packages §3.6). The build keeps them equal; this gate
// still binds them by name, so a hand-added rule outside the generated region, or a
// region left stale by a skipped build, fails with a message that names the finish.
const FINISH_CSS = path.join(ROOT, 'lib', 'base', 'base.finish.css');
function checkFinishPackages(errors, { root = ROOT, css = FINISH_CSS } = {}) {
  const pkgs = discoverPackages({ root, types: ['finish'] })
    .filter((f) => f.result.ok)
    .map((f) => f.result.pkg.name);
  const raw = fs.readFileSync(css, 'utf8');
  const rel = relPosix(root, css);
  // The generated region is delimited by two comments, so find it BEFORE comments are stripped.
  const from = raw.indexOf('/* ── BEGIN GENERATED FINISH PRESETS');
  const to = raw.indexOf('/* ── END GENERATED FINISH PRESETS ── */');
  if (from < 0 || to < from) {
    errors.push(`${rel} has lost its generated-region markers, so the finish rules have nowhere to be written. Restore the BEGIN/END GENERATED FINISH PRESETS comments and run \`node tools/build-packages-index.js\`.`);
    return;
  }
  const uncomment = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
  // A rule head is `section.finish-<name> {`, or `section.finish-<name>,` when the rule also names
  // the finish surfaces (finish-generate.js `FINISH_SURFACES`) on the lines after it.
  const rulesIn = (t) => [...uncomment(t).matchAll(/^section\.finish-([a-z][a-z0-9-]*)\s*(?:\{|,\s*section\.finish-\1\s)/gm)].map((m) => m[1]);
  const inside = rulesIn(raw.slice(from, to));
  const outside = rulesIn(raw.slice(0, from) + raw.slice(to));
  for (const name of pkgs) {
    const n = inside.filter((r) => r === name).length;
    if (n === 0) {
      errors.push(`lib/finishes/${name}/ is a finish package, but ${rel} has no \`section.finish-${name} {\` rule in its generated region — the finish would register and render nothing. Run \`node tools/build-packages-index.js\`.`);
    } else if (n > 1) {
      errors.push(`${rel} has ${n} \`section.finish-${name} {\` rules in its generated region; the generator writes one.`);
    }
  }
  for (const name of new Set(inside)) {
    if (!pkgs.includes(name)) {
      errors.push(`${rel} has a \`section.finish-${name}\` preset rule but no lib/finishes/${name}/ package — no deck can name it. Add the package (manifest + recipe) or remove the rule.`);
    }
  }
  // A hand-written preset rule OUTSIDE the region would follow or precede the generated one and
  // silently win or lose by source order; the region's own --check cannot see it.
  for (const name of new Set(outside)) {
    errors.push(`${rel} has a hand-written \`section.finish-${name} {\` rule outside the generated region. A shipped finish's look lives in lib/finishes/${name}/${name}.recipe.json; change the recipe (or the generator) instead.`);
  }
}

// ─── Theme registration passes the name, never searches for it ────────────
// `ThemeStore.add(name, css)` takes identity as an argument. The one-argument
// `add(css)` form recovers it from `@theme` and survives only for external
// consumers of the published `./engine` export and the documented
// `window.LatticePlayground.addThemes` API.
//
// In-repo callers must pass the name, because they all HAVE it — the fetcher
// fetched by name, the Studio serialized with one, a shared payload carries
// `{ name, css }`, the CLI has a path. `theme-fetch.ts` was the clearest case:
// `if (!PG.hasTheme(name)) PG.addThemes([css])` used the name and threw it away on
// the same line, leaving `add` to regex it back out of the sheet.
//
// The searched form is not merely redundant, it is unsafe: a sheet with no
// directive registers NOTHING and returns a `false` no caller checks.
// Roots scanned for theme registrations. A MISSING root is an error, not a silent
// skip: the sanction list already had a staleness check while the root list did
// not, so a renamed directory would have quietly dropped coverage to zero while
// the gate kept reporting OK — the asymmetry exactly backwards.
const THEME_REG_ROOTS = ['lib', 'docs/src', 'tools', 'lattice.js'];
// `test/**` is deliberately OUT of scope: ~30 suites construct engines with bare
// CSS to exercise the legacy path itself, and gating them would mean rewriting the
// tests that PROVE the legacy path still works. Stated here because the omission is
// a real limit on the claim, not an oversight — a new engine host copied from a test
// will use the legacy shape and no gate will say so.
const THEME_REG_EXTS = new Set(['.js', '.mjs', '.ts', '.tsx']);
// Sites that legitimately cannot pass a name. Each needs its justification here;
// the gate also fails on a STALE entry, so the list cannot rot.
const SANCTIONED_UNNAMED_THEME_REGISTRATIONS = [
  {
    file: 'lib/engine/index.js',
    why: 'the engine\'s OWN legacy dispatch — `addThemes` forwards an entry that carries no '
       + '`name`/`css` fields to the one-argument `add`, which is what keeps the published '
       + 'bare-CSS shape working for external consumers.',
  },
  {
    file: 'lattice.js',
    why: 'ONLY under the `--css` / positional layout-CSS override, where the caller substitutes '
       + 'their own engine stylesheet and its identity is genuinely whatever it declares. The '
       + 'DEFAULT path constructs `dist/lattice.css` itself and now passes `{ name: \'lattice\' }`.',
  },
];


/**
 * Does this expression provably evaluate to entries that CARRY A NAME?
 *
 * The first cut of this helper checked only "is it an object literal", which the
 * adversarial trio broke immediately: `...xs.map((c) => ({ css: c }))` and even
 * `...xs.map(() => ({}))` passed. A nameless entry is exactly what sends
 * `ThemeStore.add` back to regexing `@theme` out of a 1.5 MB sheet — the thing this
 * gate exists to prevent — so the gate was certifying its own failure mode.
 *
 * Two further holes it closed: a NESTED map spreads arrays rather than entries, and
 * taking only the FIRST `return` let a later bare-CSS return hide behind an early
 * object literal. Every return is checked now.
 */
function hasNameProperty(node, ts) {
  return node.properties.some((prop) => {
    if (ts.isShorthandPropertyAssignment(prop)) return prop.name.text === 'name';
    if (ts.isPropertyAssignment(prop)) {
      const k = prop.name;
      return (ts.isIdentifier(k) || ts.isStringLiteral(k)) && k.text === 'name';
    }
    // A spread inside the entry (`{ ...entry }`) could carry a name we cannot see;
    // treat it as unknown rather than assume, and let the caller report it.
    return false;
  });
}
/** One entry: an object literal that carries a `name`. */
function producesNamedEntry(node, ts) {
  if (ts.isParenthesizedExpression(node)) return producesNamedEntry(node.expression, ts);
  if (ts.isObjectLiteralExpression(node)) return hasNameProperty(node, ts);
  return false;
}

/**
 * An ARRAY of entries — what a spread must produce.
 *
 * This helper has been wrong three times, each in the same direction: it answered
 * "does SOME path look right" when the question is "can ANY path be wrong". The
 * defects, all found by review rather than by a test, and all now covered by
 * test/unit/tools/theme-registration-gate.test.js:
 *
 *   - it accepted any object literal, so `.map(c => ({ css: c }))` — nameless — passed;
 *   - it conflated one entry with an array of them, so a NESTED map passed;
 *   - it took only the FIRST `return`, so a later bare-CSS return hid behind an
 *     early object literal;
 *   - it ignored a FALL-THROUGH path: `.map(x => { if (x.ok) return {…}; })` yields
 *     `undefined` for the else case, which registers nothing and returns a `false`
 *     nobody checks — the exact silent no-op this gate exists to abolish;
 *   - it ignored `async`, so `.map(async x => ({…}))` produced an array of PROMISES,
 *     carrying neither name nor css, and registered zero themes.
 *
 * So the rule is now conservative by construction: the callback must be plain (not
 * async, not a generator), and either an expression body or a block whose LAST
 * statement is a `return` — a block that can complete without returning is reported,
 * because that is precisely the fall-through case. Anything unproven is reported.
 */
function producesNamedEntryArray(node, ts) {
  if (ts.isParenthesizedExpression(node)) return producesNamedEntryArray(node.expression, ts);
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.length > 0 && node.elements.every((el) => producesNamedEntry(el, ts));
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)
      || node.expression.name.text !== 'map') return false;
  const fn = node.arguments[0];
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) return false;
  // `async` yields Promises; a generator yields an iterator. Neither is an entry.
  if (fn.asteriskToken) return false;
  if (fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) return false;
  if (!ts.isBlock(fn.body)) return producesNamedEntry(fn.body, ts);

  // A block that can finish WITHOUT returning yields `undefined` on that path.
  const last = fn.body.statements[fn.body.statements.length - 1];
  if (!last || !ts.isReturnStatement(last)) return false;

  const returns = [];
  const walk = (n) => {
    // Do not descend into anything that owns its OWN `return`: nested functions,
    // and also object METHODS, accessors and class bodies — attributing those to
    // the callback made the gate fire on correct code.
    if (n !== fn.body && (ts.isArrowFunction(n) || ts.isFunctionExpression(n)
        || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)
        || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n)
        || ts.isClassDeclaration(n) || ts.isClassExpression(n))) return;
    if (ts.isReturnStatement(n)) returns.push(n);
    ts.forEachChild(n, walk);
  };
  walk(fn.body);
  return returns.length > 0 && returns.every((r) => r.expression && producesNamedEntry(r.expression, ts));
}

/**
 * Find theme registrations that hand over a stylesheet without its name.
 *
 * PARSED, NOT SCRUBBED. The first cut of this gate blanked comments and string
 * literals with a hand-rolled character scanner and then regex-matched the result.
 * It was broken in both directions and the adversarial trio proved both:
 *   - A regex literal containing a quote (`/url\((['"]?)fonts/`, which is real code in
 *     docs/src/lib/theme-fetch.ts) opened a phantom string that blanked the following
 *     lines. Reverting a REAL call site in that same file to bare CSS passed the gate
 *     green — the file the decision record cites as "the clearest case".
 *   - An apostrophe in a docblock closed a phantom string, so prose was scanned as
 *     code and the gate fired on files with no violation at all.
 * Roughly 9% of scanned files lost most of their code to the scrubber. A gate with a
 * silent blind spot is worse than no gate, because the invariant is then believed to
 * be machine-held. TypeScript's parser is already a devDependency and handles .js,
 * .mjs, .ts and .tsx — including regex literals, JSX and templates — so the scan is
 * now over a real AST and the scrubber is gone.
 *
 * The text pre-filter is a cost optimization only: a file that never mentions the
 * method cannot contain a call to it, so skipping it cannot cause a miss.
 */
// `root`/`roots`/`sanctions` are injected ONLY so the gate's own test can drive it over a
// scratch tree. That test used to write `tools/__gate-probe-<pid>.mjs` into the REAL tree,
// which is the same self-inflicted hazard `checkPreviewHtmlSinks` documents below: `node
// --test` runs files concurrently, so a probe present for one test is walked by every other
// check scanning the same roots, and a `finally` that a SIGINT skips leaves a file behind.
// Both happened — a leaked probe was picked up by the docs generator and committed into
// `dist/engineering/capabilities.md` as a real tool row (#2117).
function checkThemeRegistrationCallSites(
  errors,
  root = ROOT,
  roots = THEME_REG_ROOTS,
  sanctions = SANCTIONED_UNNAMED_THEME_REGISTRATIONS,
) {
  let ts;
  try {
    ts = require('typescript');
  } catch {
    errors.push(
      'theme-registration gate cannot run: `typescript` is not installed. It is a devDependency ' +
      'and this gate parses real ASTs rather than scrubbing text — run `npm ci`.',
    );
    return;
  }

  const found = [];
  /** The call's argument list, as source text, for the error message. */
  const textOf = (node, src) => {
    const t = src.text.slice(node.getStart(src), node.getEnd()).replace(/\s+/g, ' ');
    return t.length > 60 ? `${t.slice(0, 57)}…` : t;
  };

  const scanFile = (rel, abs) => {
    const raw = readFileOrNull(abs);
    if (raw === null) return; // vanished between the walk and the read
    if (!raw.includes('addThemes') && !raw.includes('.add(')) return; // cannot contain a call
    const src = ts.createSourceFile(abs, raw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const report = (node, why) => {
      const { line } = src.getLineAndCharacterOfPosition(node.getStart(src));
      found.push({ file: rel, line: line + 1, entry: textOf(node, src), why });
    };

    // A parameter of an enclosing function is a legitimate PASS-THROUGH: the facade in
    // lib/playground/index.js forwards its caller's list verbatim and cannot inspect it.
    const isEnclosingParam = (node, name) => {
      for (let p = node.parent; p; p = p.parent) {
        const params = p.parameters;
        if (params?.some((prm) => ts.isIdentifier(prm.name) && prm.name.text === name)) return true;
      }
      return false;
    };

    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        const method = ts.isPropertyAccessExpression(callee) ? callee.name.text
          : ts.isIdentifier(callee) ? callee.text
            : null;

        if (method === 'addThemes') {
          const arg = node.arguments[0];
          if (arg && ts.isArrayLiteralExpression(arg)) {
            for (const el of arg.elements) {
              // A SPREAD must produce an array of named entries; a plain element must
              // BE one. Checking both with one predicate is what let a nested map pass.
              const ok = ts.isSpreadElement(el)
                ? producesNamedEntryArray(el.expression, ts)
                : producesNamedEntry(el, ts);
              if (!ok) report(el, 'array element does not provably carry a `name` — pass `{ name, css }`');
            }
          } else if (arg && !(ts.isIdentifier(arg) && isEnclosingParam(node, arg.text))) {
            // Not an inline array: the previous gate's regex required `addThemes([`, so
            // `const list = [css]; addThemes(list)` evaded it entirely.
            report(arg, 'argument is not an inline array literal, so its shape cannot be checked here');
          }
        }

        // The raw store (lib/engine/themes.js) is reachable inside the engine,
        // so `themes.add(css)` is a third door to the same behavior. Two arguments is the
        // named contract; one is the searched form.
        if (method === 'add' && ts.isPropertyAccessExpression(callee)
            && /themes?$/i.test(callee.expression.getText(src)) && node.arguments.length === 1) {
          report(node.arguments[0], '`themes.add(css)` is the searched form — pass `add(name, css)`');
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(src);
  };

  for (const r of roots) {
    const p = path.join(root, r);
    if (!fs.existsSync(p)) {
      errors.push(
        `theme-registration gate root "${r}" does not exist (tools/check-ownership.js THEME_REG_ROOTS). ` +
        `A renamed or moved root must not silently reduce this gate's coverage — update the list.`,
      );
      continue;
    }
    const walk = (f) => {
      const st = statOrNull(f);
      if (!st) return; // vanished mid-walk — see statOrNull
      if (st.isDirectory()) {
        const entries = readdirOrNull(f);
        if (!entries) return; // the directory went too, between the stat and the read
        for (const e of entries.sort()) {
          if (e === 'node_modules' || e === 'public') continue;
          walk(path.join(f, e));
        }
        return;
      }
      if (!THEME_REG_EXTS.has(path.extname(f)) || f.includes('.generated.')) return;
      if (isTransientProbe(path.basename(f))) return;
      scanFile(relPosix(root, f), f);
    };
    walk(p);
  }

  const stale = [...sanctions];
  for (const f of found) {
    const i = stale.findIndex((s) => s.file === f.file);
    if (i !== -1) { stale.splice(i, 1); continue; }
    errors.push(
      `${f.file}:${f.line}: theme registration hands over a stylesheet without its name — ${f.why} ` +
      `(\`${f.entry}\`). Pass the name you already have: \`addThemes([{ name, css }])\`. The one-argument ` +
      `form recovers the name by regex and, on a sheet with no \`@theme\`, registers nothing while ` +
      `returning a \`false\` nobody checks. If this call site genuinely cannot know the name, add it to ` +
      `SANCTIONED_UNNAMED_THEME_REGISTRATIONS with the reason.`,
    );
  }
  for (const s of stale) {
    errors.push(
      `stale unnamed-theme-registration sanction in tools/check-ownership.js — ${s.file} no longer ` +
      `registers a theme without its name. Remove the entry so the allowlist stays honest.`,
    );
  }
}

/**
 * G3 — `modes` AGREES WITH THE CSS, and `darkCounterpart` points at a real wrapper.
 *
 * This is what makes carbone's dark-only-ness an ASSERTED fact rather than a comment
 * (#1302). If someone gives carbone a light face without updating the manifest — or
 * accidentally degenerates another palette's arms — the gate fires either way.
 */
function checkThemeModes(errors, themesDir = THEMES_DIR) {
  const files = listThemeFiles(themesDir);
  const manifests = listThemeManifests(themesDir);
  for (const [name, m] of manifests) {
    if (!files.has(name)) continue; // G1 owns the orphan
    const actual = themeActualModes(name, files, manifests).slice().sort();
    const declared = (m.modes ?? []).slice().sort();
    if (actual.join(',') !== declared.join(',')) {
      errors.push(
        `theme "${name}" declares modes [${declared.join(', ')}] but its CSS provides [${actual.join(', ')}]. ` +
        'A palette has a face for a mode when its surface tokens resolve to a distinct value there — ' +
        'a `:root` pin narrows to one face, degenerate `light-dark()` arms mean there is only ever one. ' +
        'Fix whichever is wrong; do not just re-declare.',
      );
    }
    if (m.role === 'base') {
      const expected = files.has(`${name}-dark`) ? `${name}-dark` : null;
      const got = m.darkCounterpart ?? null;
      if (got !== expected) {
        errors.push(
          `theme "${name}" declares darkCounterpart ${got === null ? 'null' : `"${got}"`} but ` +
          `${expected === null ? `themes/${name}-dark/${name}-dark.css does not exist` : `themes/${expected}/${expected}.css does`}. ` +
          'The counterpart is declared rather than inferred from the filename so this cannot drift.',
        );
      }
      if (got && manifests.get(got)?.extends !== name) {
        errors.push(`theme "${name}" names "${got}" as its dark counterpart, but that manifest does not \`extends: "${name}"\`.`);
      }
    }
  }
}

function checkTransformerNames(errors) {
  const seen = new Map();
  for (const t of TRANSFORMERS) {
    if (!t.name) {
      errors.push(`transformer with no name: ${JSON.stringify(t.selector || t)}`);
      continue;
    }
    if (seen.has(t.name)) {
      errors.push(`duplicate transformer name "${t.name}" — names must be unique across the registry.`);
    }
    seen.set(t.name, t);
  }
}

function checkLayoutOwnership(errors) {
  const owners = new Map(); // layout token → [transformer names]
  for (const t of TRANSFORMERS) {
    const layouts = Array.isArray(t.layouts) ? t.layouts : [];
    for (const raw of layouts) {
      // Normalize 'image.full' → base token 'image' for co-ownership.
      const token = String(raw).split('.')[0];
      if (!owners.has(token)) owners.set(token, []);
      owners.get(token).push(t.name);
    }
  }
  for (const [token, names] of owners) {
    const distinct = [...new Set(names)];
    if (distinct.length > 1 && !CO_OWNED_LAYOUTS.has(token)) {
      errors.push(
        `layout "${token}" is claimed by multiple transformers (${distinct.join(', ')}). ` +
        `If this co-ownership is intentional, add "${token}" to CO_OWNED_LAYOUTS in tools/check-ownership.js; ` +
        `otherwise one transformer's transform silently clobbers the other.`,
      );
    }
  }
}

function checkComponentNames(manifests, errors) {
  const seen = new Map(); // name → bucket
  for (const m of manifests) {
    const bucket = manifestBucket(m);
    if (seen.has(m.name)) {
      errors.push(
        `duplicate component name "${m.name}" in buckets "${seen.get(m.name)}" and "${bucket}". ` +
        `The CSS bundler and docs generator key by name; a duplicate silently drops one.`,
      );
    }
    seen.set(m.name, bucket);
  }
}

/**
 * Every `related` entry names a component that EXISTS.
 *
 * `checkManifest` (lib/components/index.js) validates a related entry's SHAPE — array,
 * non-empty `name`, non-empty `when` — and cannot check existence, because it sees one
 * manifest in isolation. Nothing else did, so `q-and-a` pointed at `faq` for months: a
 * name that was never a component in this repo (no files were ever deleted for it; the
 * string was introduced with #1627's manifest prose).
 *
 * A dangling name is not a cosmetic typo. `renderPickMd` filters unknown names off the
 * pick surface, which is why that one file stayed clean — but the relation still reaches
 * `<name>.docs.md` as a RELATIVE LINK (`../faq/faq.docs.md`, a 404), the gallery deck's
 * "See also" slide, and `dist/docs/components.json`, which ships into the playground
 * bundle and every exported deck. HARD RULE #6 sends an author to `.docs.md` before they
 * write the slide, so the documentation was routing them to `_class: faq` and an
 * `unknown-class` lint error.
 *
 * Per-component and order-independent, so two concurrent PRs adding components both pass
 * after a mechanical merge (#1547).
 */
function checkRelatedTargets(manifests, errors) {
  const known = new Set(manifests.map((m) => m.name));
  for (const m of manifests) {
    if (!Array.isArray(m.related)) continue;
    for (const entry of m.related) {
      const name = typeof entry === 'string' ? entry : entry?.name;
      if (!name || known.has(name)) continue;
      errors.push(
        `${m.name}: related entry "${name}" is not a component. A dangling relation is ` +
        `rendered as a relative link in ${m.name}.docs.md (a 404), as a "See also" row in ` +
        'the gallery, and in dist/docs/components.json — only the pick surface filters it. ' +
        'Point it at a real component or drop the entry, and fix any prose naming it too.',
      );
    }
  }
}

/** Locate a component's <name>.styles.css across the bucket-nested tree. */
function componentStylesPath(m) {
  const bucket = manifestBucket(m);
  const candidates = [
    path.join(componentDir(m, COMPONENTS_DIR, bucket), `${m.name}.styles.css`),
    path.join(COMPONENTS_DIR, m.name, `${m.name}.styles.css`),
    path.join(COMPONENTS_DIR, m.name, 'styles.css'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function checkComponentCss(manifests, errors) {
  const owners = new Map(); // normalized selector → Set<component name>
  for (const m of manifests) {
    const cssPath = componentStylesPath(m);
    if (!cssPath) continue;
    const css = readCssSource(cssPath);
    const local = new Set();
    for (const list of topLevelSelectors(css)) {
      for (const sel of splitTopLevel(list)) {
        if (!sel) continue;
        local.add(sel.replace(/\s+/g, ' '));
      }
    }
    for (const sel of local) {
      if (!owners.has(sel)) owners.set(sel, new Set());
      owners.get(sel).add(m.name);
    }
  }
  for (const [sel, comps] of owners) {
    if (comps.size > 1 && !SHARED_SELECTORS.has(sel)) {
      errors.push(
        `selector "${sel}" is defined by multiple components (${[...comps].join(', ')}). ` +
        `Concatenated into dist/lattice.css, the later component's rule silently clobbers the earlier. ` +
        `If the shared rule is intentional, add the selector to SHARED_SELECTORS in tools/check-ownership.js.`,
      );
    }
  }
}

// Recursively list every .css file under a directory.
/**
 * A plugin's `vendor/` folder: a third-party library the plugin OWNS a committed copy of
 * (`payload.vendored`, lib/core/payload-path.js — Mermaid's minified build). It is not our
 * source, so no source gate reads it, exactly as none read the repo-root copy it replaced: its
 * integrity is held instead by the SHA-256 the plugin resolver checks against the manifest.
 */
function isVendoredLibraryDir(dir, entry) {
  return entry.isDirectory() && entry.name === 'vendor'
    && path.basename(path.dirname(dir)) === 'plugins' && path.basename(path.dirname(path.dirname(dir))) === 'lib';
}

/**
 * A stylesheet as the gates must see it. A file in build-css.js's NESTED_SOURCES is written
 * with native CSS nesting and shipped flat, so a gate that read its source would see rules
 * whose selector is a bare `&…` and judge the wrong subject: `section.x { &.y { width: 1px } }`
 * hides `section.x.y` from checkSectionBoxOwnership. Every gate reads through here, so it sees
 * the same flat rules the build ships (owner's D4 spike, #3331). Any other file comes back
 * unchanged. For a nested file, a reported line number is in the lowered text.
 */
function readCssSource(file) {
  const text = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, path.resolve(ROOT, file)).split(path.sep).join('/');
  const { NESTED_SOURCES, lowerNesting } = require('./build-css');
  return NESTED_SOURCES.has(rel) ? lowerNesting(text, rel) : text;
}

function listCssFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isVendoredLibraryDir(dir, e)) continue; // a plugin's third-party copy is not our source
    if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listCssFiles(p, out);
    else if (e.name.endsWith('.css')) out.push(p);
  }
  return out;
}

// Post-flip token-tier lint (universal-token canonical flip, ADR §11.5).
// The legacy per-theme vocabulary is retired; this keeps it retired and bans
// the naming anti-pattern that motivated the flip:
//   1. No DECLARATION may reuse a retired name (the crosswalk `old` side) —
//      a regression reintroducing `--c1-light` / `--c-stroke` / `--bg-dark` /
//      `--scale-500` / `--dark-*` fails the build.
//   2. No token NAME may end in a color-scheme word `-light` / `-dark` — that
//      tier-suffix overload (a TIER named like the color-scheme + light-dark())
//      is exactly what the flip eliminated. Color-scheme lives only inside the
//      light-dark() VALUE; `--scheme-dark-*` / `--on-dark-*` carry "dark" as a
//      role PREFIX (they don't end in it), so they pass.
// Comments are stripped first, so historical "(was --bg-dark)" notes don't trip.
const RETIRED_TOKEN_NAMES = new Set(TOKEN_CROSSWALK.map((p) => `--${p.old}`));

/**
 * A palette token declared ONLY above plain `:root` never reaches a packed render.
 *
 * `lib/engine/css.js` packs a theme the way Marpit does, rewriting `:root` onto the
 * slide `<section>` — but the rewrite only touches a `:root` preceded by a combinator
 * or start-of-string, so in `:root:root` the SECOND one survives literally:
 *
 *   :root:root { --x: red }  ->  article.lattice > :where(section):not([\20 root]):root
 *
 * That trailing `:root` needs the `<section>` to be the document root. It never matches.
 * So `(:root){2,}` is INERT on every packed path — the Studio, the docs Playground, the
 * Specimen, and export-to-Marp, whose rewrite is marp-core's own (measured under real
 * marp-cli: a `:root:root`-only trio paints base's `#2D6A3F`, a `:root` one paints the
 * palette's). `engineering/gotchas/marp.md` documents the same class for `:root[…]`.
 *
 * The bump existed because the CLI export used to concatenate the engine bundle AFTER
 * the palette, so a plain `:root` override lost on source order there while every static
 * check passed. #1527 flipped that concat (2026-08-24-palette-cascade-flip.md): the
 * engine sheet loads first now, so plain `:root` wins the export on source order AND
 * packs everywhere else. One declaration reaches all four paths, and the bump became
 * either dead weight (the status trio, declared at both — #1698) or an outright defect
 * (`--panel-edge-mark`, declared ONLY there: base's `var(--accent)` painted instead,
 * which on onyx IS the panel fill — a 1.00:1 edge, #1797).
 *
 * So the contract is now the simple one: declare it at plain `:root`. This gate fails a
 * CUSTOM PROPERTY that appears under a repeated-`:root` selector without also appearing
 * at plain `:root` in the same file.
 *
 * ENVELOPE, stated rather than implied, INCLUDING where it is porous. It matches a
 * selector that is `(:root){2,}` and nothing else, or a comma-separated list with such a
 * part in it. It deliberately does NOT judge `:root.print` / `:root[data-x]` (conditional
 * overrides, a different contract) or `:root :root` (a descendant, inert everywhere and a
 * shape nothing here writes). Two known holes, neither reachable by anything in `themes/`
 * today and both left rather than papered over: a `:root` nested inside an `@media` /
 * `@supports` block counts as an unconditional plain declaration, and a `{` or `}` inside
 * a declaration value (a `url()`, a quoted string) desyncs the brace scan for that block.
 * If a theme ever needs either, this needs a real parser rather than a wider regex.
 *
 * SCOPED TO `--*` PROPERTIES, and the reason is not "custom properties are what we care
 * about". It is that `color-scheme` has a DIFFERENT competitor. `a11y-base` declares its
 * `color-scheme: light` pin at BOTH forms and that pair is permanent: at the document root
 * the thing it must outrank is the deck's own `style:` directive, which the CLI shell emits
 * LAST by construction, so no concat order can help and specificity is the only lever (the
 * CLI's flat sheet keeps `:root:root` as written, and copies only an author's `--*` tokens
 * onto the slides, never `color-scheme` — `lib/export/cli-deck-sheet.js` `packAuthorCss`);
 * on the slides the plain half is what lands, as a DIRECT declaration on the
 * section, beating the injected `:root{color-scheme:MODE}` that every
 * `docs/src/playground/single-slide-render.ts` frame carries — the component reference pages, the
 * Studio, the landing previews — by directness rather than by specificity. Measured on a
 * real page: with `:root:root` alone all four a11y palettes followed that injected dark
 * scheme and painted rgb(0,0,0) where their fixed CVD-safe canvas should be white. (NOT the
 * Playground, which an earlier version of this comment named: its frame injects nothing and
 * its dark mode swaps to a `-dark` theme the a11y palettes do not have.) So this gate must not judge that
 * property, and the exemption is a statement about the competitor, not about the shape.
 * engineering/decisions/2026-08-24-status-trio-single-root.md
 */
const REPEATED_ROOT = /^(?::root){2,}$/;

/**
 * Split a selector list on TOP-LEVEL commas only — a comma inside `:is()`, `:not()`,
 * `:where()` or an attribute value is part of one compound, not a separator.
 */
function selectorParts(sel) {
  const out = [];
  let depth = 0, quote = null, cur = '';
  for (const ch of sel) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

/**
 * A declaration is inert on the packed paths only when NO part of its selector reaches.
 *
 * `ANY part is a repeated :root` was the first cut and it was wrong in the worse direction —
 * a FALSE POSITIVE that blocks a theme whose token demonstrably paints. `:root:root, section`
 * packs to `…:not([\20 root]):root, article.lattice > section`: the first arm never matches,
 * the second one matches every slide. The gate told the author the declaration was inert and
 * "falls back to the engine default", which is the opposite of what the browser does.
 *
 * So: inert iff EVERY top-level part is a repeated `:root`. Anything else — a bare `section`,
 * a class, an `:is()` — is a live arm, and a live arm makes the declaration reach.
 */
const isInertRoot = (sel) => {
  const parts = selectorParts(sel);
  return parts.length > 0 && parts.every((p) => REPEATED_ROOT.test(p));
};
/** Does any top-level part declare at plain `:root`? */
const hasPlainRoot = (sel) => selectorParts(sel).some((p) => p === ':root');

function rootDeclSites(css) {
  const out = { plain: new Set(), overSpecific: new Map() };   // token -> selector
  // Comment-stripped, so a docblock naming these selectors in prose cannot be mistaken
  // for a rule — a live trap: the first cut of the tool that WROTE these blocks matched
  // `:root:root` inside its own explanation.
  const src = stripComments(css);
  // Every rule, then the selector tested WHOLE. An anchor-on-the-previous-`}` form reads
  // fine and silently halves the result: the first match consumes the brace the second
  // one needs, so two adjacent root blocks parse as one. Measured — the predecessor of
  // this scan reported all 18 palettes missing a block every file had.
  for (const m of src.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    // Drop anything up to the last `;` — a theme opens with `@import 'parent';`, which the
    // brace scan otherwise swallows into the next rule's "selector".
    const sel = m[1].replace(/^[\s\S]*;/, '').trim();
    const plain = hasPlainRoot(sel);
    const over = !plain && isInertRoot(sel);
    if (!plain && !over) continue;
    for (const d of m[2].matchAll(/(--[a-z0-9-]+)\s*:/gi)) {
      if (plain) out.plain.add(d[1]);
      else if (!out.overSpecific.has(d[1])) out.overSpecific.set(d[1], sel);
    }
  }
  return out;
}

// `dir` is a parameter ONLY so the two error branches can be driven from a fixture. The
// live-tree call passes nothing. Without it the error paths were untestable, and the first
// cut of their test asserted an empty array nothing wrote to — a test that read as coverage
// and certified the gate instead of exercising it.
function checkPackedRootReach(errors, dir = path.join(ROOT, 'themes')) {
  if (!fs.existsSync(dir)) return;
  for (const f of themeEntries(dir).filter((x) => x.endsWith('.css')).sort()) {
    const { plain, overSpecific } = rootDeclSites(fs.readFileSync(themePath(dir, f), 'utf8'));
    for (const [tok, sel] of overSpecific) {
      if (plain.has(tok)) {
        errors.push(
          `themes/${f}: ${tok} is declared at BOTH \`:root\` and \`${sel}\`. The second is dead `
          + 'weight since #1527 flipped the export concat — plain `:root` now wins the CLI '
          + 'export on source order and packs onto the slide everywhere else. Drop the '
          + `\`${sel}\` copy; two declarations that must be hand-kept in sync is how a palette `
          + 'ends up shipping two different greens depending on the surface.',
        );
        continue;
      }
      errors.push(
        `themes/${f}: ${tok} is declared ONLY at \`${sel}\`, so it is inert on every PACKED `
        + 'path — the Studio, the docs Playground, the Specimen and export-to-Marp all rewrite '
        + '`:root` onto the slide <section> and the repeated `:root` survives literally, where '
        + `it can never match. The slide falls back to the engine default. Declare ${tok} at `
        + 'plain `:root`: since #1527 that reaches the CLI export too.',
      );
    }
  }
}

function checkRetiredTokenNames(errors) {
  const files = [...listCssFiles(LIB_DIR), ...listCssFiles(THEMES_DIR)];
  for (const file of files) {
    const css = stripComments(readCssSource(file));
    const rel = relPosix(ROOT, file);
    const seen = new Set();
    for (const m of css.matchAll(/(--[a-z0-9-]+)\s*:/g)) {
      const name = m[1];
      if (seen.has(name)) continue;
      seen.add(name);
      if (RETIRED_TOKEN_NAMES.has(name)) {
        errors.push(
          `retired token "${name}" is declared in ${rel} — the canonical flip retired it ` +
          `(lib/tokens/crosswalk.js). Use its universal name (see the crosswalk / ADR §7).`,
        );
      } else if (/-(light|dark)$/.test(name)) {
        errors.push(
          `token "${name}" in ${rel} ends in a color-scheme word (-light/-dark) — the retired ` +
          `tier-suffix anti-pattern. Name it for its ROLE; color-scheme lives in the light-dark() value.`,
        );
      }
    }
  }
}

// Pure core for HARD RULE #4: the non-canonical `--fs-*` names DECLARED in a CSS
// string (declarations only — `--fs-x:` — so `var(--fs-h${n})` usages and prose
// never trip it). Comments must already be stripped by the caller.
function nonCanonicalFsTokens(css) {
  const out = [];
  const seen = new Set();
  for (const m of css.matchAll(/(--fs-[a-z0-9-]+)\s*:/g)) {
    const name = m[1];
    if (seen.has(name)) continue;
    seen.add(name);
    if (!CANONICAL_FS_TOKENS.has(name)) out.push(name);
  }
  return out;
}

// Pure core for HARD RULE #20: the NONZERO `margin` declarations in a stylesheet.
// `margin` lives outside the box, so it is invisible to getBoundingClientRect() /
// offsetHeight AND it margin-collapses — both corrupt the height math a measuring
// layout (virtual lists, the Fit Spine) depends on. Space with `padding` (inside the
// box) and `gap` (between flex/grid children), which measure cleanly. An all-zero
// reset (`margin: 0`, `margin: 0 0`) adds no space and so can't distort measurement —
// it is exempt; everything else (lengths, `auto`, negatives) is an offending margin.
// The `(?<![\w.-])` guard keeps `scroll-margin*` from matching (the `-`) AND the `.margin`
// VARIANT-CLASS selector `section.x.margin:is(…)` from reading as a `margin:` property (the
// `.`); the longhand-suffix whitelist keeps `margin-trim` (and any other `margin-*`) out.
// Strip comments first. See engineering/gotchas.md.
const MARGIN_PROP =
  /(?<![\w.-])margin(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?\s*:\s*([^;}{]+)/g;

function offendingMargins(css) {
  const out = [];
  for (const m of css.matchAll(MARGIN_PROP)) {
    const value = m[1].replace(/!important/g, '').trim();
    if (!value) continue;
    const allZero = value.split(/\s+/).every((t) => /^0[a-z%]*$/.test(t));
    if (!allZero) out.push(value);
  }
  return out;
}

// HARD RULE #4 gate — no non-canonical `--fs-*` token may be DECLARED anywhere
// in the engine CSS (engineering/typography.md §1).
function checkTypographyTokens(errors) {
  for (const file of [...listCssFiles(LIB_DIR), ...listCssFiles(THEMES_DIR)]) {
    const css = stripComments(readCssSource(file));
    const rel = relPosix(ROOT, file);
    for (const name of nonCanonicalFsTokens(css)) {
      errors.push(
        `non-canonical typography token "${name}" declared in ${rel} — HARD RULE #4: ` +
        `the 12-token role-named --fs-* system is closed (engineering/typography.md §1). ` +
        `Map it to a role token (e.g. --fs-message / --fs-body-compact), not a t-shirt size.`,
      );
    }
  }
}

// ─── Label-voice font gate ────────────────────────────────────────────────
// `--font-mono` is the CODE voice, and it is the ONE type token the `sketch`
// finish deliberately does not re-point (real `code`/`pre`/math must stay
// unambiguous — lib/base/base.sketch.css). `--font-label` is the LABEL voice,
// and it DEFAULTS to `var(--font-mono)` (lib/base/base.tokens.css) — so the two
// render identically on every theme, and reaching for the wrong one is
// invisible until someone turns the finish on.
//
// That is exactly what happened: 95 label-voice sites pinned `--font-mono`
// directly, so the sketch finish could not reach them and they stayed
// machine-faced on a hand-drawn slide — the running header and footer on EVERY
// slide, the title/closing eyebrow, every card number badge, every BEFORE/AFTER
// chip, every chart legend value. The finish re-points a token; a site that
// names the other token is simply out of its reach, and no test could see it
// because the default render is byte-identical.
//
// So `font-family: var(--font-mono)` in engine CSS is now an enumerated
// privilege, not a default. Budget 0 + the allowlist below. A new, unlisted
// `--font-mono` font-family fails the build; a sanction that no longer matches
// any declaration ALSO fails, so the list can't rot. If a label needs the mono
// FEEL rather than code semantics, re-point `--font-label` in the theme — do
// not pin `--font-mono` at the call site.
//
// Scope note: this gate reads `font-family` declarations only. The token seam
// itself (`--font-label: var(--font-mono)` in base.tokens.css) is a custom-
// property declaration, not a font-family, so it needs no sanction.
// See engineering/decisions/2026-08-12-sketch-label-voice.md.
const LABEL_VOICE_MONO_BUDGET = 0;

// Every `font-family` that may name --font-mono, and why it is code voice and
// not label voice. `file` is repo-relative; `count` is how many declarations in
// that file are sanctioned (several files carry more than one).
const SANCTIONED_MONO_FONTS = [
  {
    file: 'lib/base/base.elements.css',
    selector: 'section code',
    count: 1,
    why: 'the inline `code` chip — literal source the reader may retype. The eyebrow '
       + 'modifier overrides it back to --font-label, so an eyebrow authored as backtick '
       + 'inline-code still rides the label voice.',
  },
  {
    file: 'lib/components/code/code/code.styles.css',
    selector: 'pre > code',
    count: 1,
    why: 'fenced code block.',
  },
  {
    file: 'lib/components/code/compare-code/compare-code.styles.css',
    selector: 'pre > code',
    count: 2,
    why: 'the two fenced code blocks (split + block variants). The COLUMN LABELS above '
       + 'them are label voice and route through --font-label.',
  },
  {
    file: 'lib/plugins/code/code.styles.css',
    selector: 'section :where(pre).lat-code',
    count: 2,
    why: 'the code panel every fenced block sits on, on any slide, and its `@code{title=…}` bar: a '
       + 'file name is text a reader transcribes, so it stays in the code voice.',
  },
  {
    file: 'lib/plugins/mermaid/mermaid.styles.css',
    selector: 'mermaid-error',
    count: 3,
    why: 'the three mermaid-error parts (label, message, detail). An error surface quotes the '
       + 'author\'s own source back at them, so it must stay literal and unambiguous — and it '
       + 'must never read as deck content.',
  },
  {
    file: 'lib/plugins/mermaid/mermaid.styles.css',
    selector: 'data-lattice-settle',
    count: 1,
    why: 'mermaid source that has not rendered yet — still source, briefly visible.',
  },
  {
    file: 'lib/components/math/math/math.styles.css',
    selector: '.matrix',
    count: 1,
    why: 'the matrix variable column — a 4em mono grid whose alignment IS the layout.',
  },
  {
    file: 'lib/plugins/function-plot/function-plot.styles.css',
    selector: 'functionplot',
    count: 1,
    why: 'function-plot error surface: it quotes the author\'s config, which must read as typed. Its axis text takes --chart-text-face, the chart voice.',
  },
  {
    file: 'lib/plugins/math/math.styles.css',
    selector: '.katex-error',
    count: 1,
    why: 'quotes the author\'s own TeX back at them verbatim.',
  },
  {
    file: 'lib/components/connect/wifi/wifi.styles.css',
    selector: '.qr-row dd.qr-mono',
    count: 1,
    why: 'the wifi SSID / password literal. A password must be transcribable without '
       + 'ambiguity (0 vs O, l vs 1), which is a code-voice requirement even though the '
       + 'surrounding slide is prose.',
  },
  {
    file: 'lib/base/base.modifiers.css',
    selector: '-tab',
    count: 3,
    why: 'the three engine diagnostic tabs (overflow-tab / illegible-tab / fixme-tab). '
       + 'These are authoring-time instrument chrome, not deck content — they must read as '
       + 'the engine talking, and must NOT pick up a deck finish.',
  },
];

// Pure core: every `font-family` declaration in a stylesheet whose value names
// --font-mono. Strip comments first (the prose above and in base.sketch.css
// discusses the token by name).
const FONT_FAMILY_PROP = /font-family\s*:\s*([^;}{]+)/g;

// Every `font-family` naming --font-mono, WITH THE SELECTOR it sits under.
//
// The selector is what makes a sanction specific. Keying only on {file, count} —
// the first cut — could not say WHICH declaration was blessed, so a file could
// swap a sanctioned rule for an unsanctioned one and keep its count, and the gate
// would pass. That is the weaker half of the `SANCTIONED_MARGINS` design (which
// pins `value`) applied to a property whose value text is identical everywhere,
// so `value` carries no information here and the selector has to.
//
// The selector is recovered by walking back to the `{` that opens the block and
// then to the previous `}`/`*/`/blank line — the same shape the repo's other
// selector-aware readers use. It is normalized to a single line so a sanction can
// name a stable substring rather than reproducing the whole comma list.
function monoFontFamilies(css) {
  const out = [];
  for (const m of css.matchAll(FONT_FAMILY_PROP)) {
    const value = m[1].replace(/!important/g, '').trim();
    if (!/--font-mono\b/.test(value)) continue;
    const open = css.lastIndexOf('{', m.index);
    let start = 0;
    if (open !== -1) {
      const prev = Math.max(
        css.lastIndexOf('}', open),
        css.lastIndexOf('*/', open),
        css.lastIndexOf('\n\n', open),
      );
      start = prev === -1 ? 0 : prev + 1;
    }
    const selector = (open === -1 ? '' : css.slice(start, open))
      .replace(/\s+/g, ' ')
      .replace(/^[}/*\s]+/, '')
      .trim();
    out.push({ value, selector });
  }
  return out;
}

function checkLabelVoiceFont(errors) {
  const offenses = [];
  for (const file of listCssFiles(LIB_DIR)) {
    const css = stripComments(readCssSource(file));
    const rel = relPosix(ROOT, file);
    for (const hit of monoFontFamilies(css)) offenses.push({ file: rel, ...hit });
  }
  // Consume offenses per sanction by FILE + SELECTOR MATCH, so a sanction names the
  // declaration it blesses rather than just how many that file may have. `count` is
  // kept as the multiplicity (a `:is()` list can legitimately repeat a shape), and a
  // sanction that matches fewer than it claims is reported as stale — the same
  // two-directional contract SANCTIONED_MARGINS has.
  const remaining = [...offenses];
  for (const s of SANCTIONED_MONO_FONTS) {
    let consumed = 0;
    for (let i = remaining.length - 1; i >= 0 && consumed < s.count; i--) {
      if (remaining[i].file !== s.file) continue;
      if (s.selector && !remaining[i].selector.includes(s.selector)) continue;
      remaining.splice(i, 1); consumed++;
    }
    if (consumed < s.count) {
      errors.push(
        `stale --font-mono sanction in tools/check-ownership.js — ${s.file}` +
        (s.selector ? ` / \`${s.selector}\`` : '') +
        ` is sanctioned for ${s.count} \`font-family: var(--font-mono)\` declaration(s) but ` +
        `${consumed} matched. Fix the \`selector\`/\`count\` (or drop the entry) so the ` +
        `allowlist stays honest.`,
      );
    }
  }
  if (remaining.length > LABEL_VOICE_MONO_BUDGET) {
    const top = remaining.slice(0, 5)
      .map((o) => `${o.file} \`${o.selector.slice(0, 70) || '(unknown selector)'}\``).join('; ');
    errors.push(
      `${remaining.length} unsanctioned \`font-family: var(--font-mono)\` declaration(s) in engine ` +
      `CSS (budget is ${LABEL_VOICE_MONO_BUDGET}). --font-mono is the CODE voice and is the one type ` +
      `token the \`sketch\` finish does not re-point, so a label that names it renders machine-faced ` +
      `on a hand-drawn slide — and is invisible on every other theme, because --font-label defaults ` +
      `to var(--font-mono). Use \`var(--font-label)\` for eyebrows, column heads, chips, counters, ` +
      `captions and chart values. If the text is genuinely code, data-to-transcribe, or engine ` +
      `diagnostic chrome, add it to SANCTIONED_MONO_FONTS with a justification. Offending: ${top}.`,
    );
  }
}

// HARD RULE #20 — ZERO nonzero `margin` declarations in the engine layout CSS (lib/).
// margin sits outside the box, so it is invisible to getBoundingClientRect()/offsetHeight
// and it margin-collapses — both corrupt the height math a measuring layout (the overflow
// probe, autosplit, the Fit Spine) depends on. Space with `gap`/`padding`, which measure
// cleanly. This is no longer an exceed-only ratchet: the layout budget is 0, and the only
// margins allowed are the explicitly enumerated SANCTIONED list below — each provably the
// one answer. A new, unlisted margin fails the build; a sanction that no longer matches
// any declaration ALSO fails (so the allowlist can't rot). Adding a sanction requires a
// PR justification, never a silent edit.
//
// 271 → 39 → 12 → 0: the component sweep (#551) cleared lib/components; the independent
// slices + contract-tier retirement (#557, #563) cleared base.modifiers/chart-family/
// forms/contracts; the stage-flow keystone (2026-06-27-stage-flow-no-margins.md) moved the
// base typographic rhythm (h2–h6/p `margin-bottom`, the hr centering, the eyebrow / KEY-
// INSIGHT / below-note / display-math riders) onto the `.cell-stage` `gap` + `padding`.
// What remains is the single irreducible flex auto-push, sanctioned here.
const LAYOUT_MARGIN_BUDGET = 0;

// The enumerated allowlist. Each entry is a margin that is provably the only answer; the
// gate subtracts one matching declaration per entry. `file` is repo-relative; `value` is
// the trimmed declaration value (post-`!important`-strip) to match.
const SANCTIONED_MARGINS = [
  {
    file: 'lib/components/inventory/checklist/checklist.styles.css',
    value: 'auto',
    why: 'irreducible flex auto-push: shoves a row\'s trailing pill to the row end in a flex '
       + 'row whose label is an ANONYMOUS text run (it cannot take `flex:1`, and '
       + '`justify-content:space-between` would scatter a multi-item label). Horizontal-only '
       + '(never touches height math) and a single-item end-shove has no `gap`/`padding` '
       + 'equivalent. Moved here from the universal trailing-code rule when that rule was '
       + 'removed; checklist is the one component that still needs the push.',
  },
  {
    file: 'lib/plugins/pills/pills.styles.css',
    value: '0.22em',
    why: 'outer breathing room for an INLINE PILL (`.lat-pill[data-shape]`). Padding is not '
       + 'an alternative — measured on one pill, `padding-inline:1.2em` grew the CHROME from '
       + '58.9px to 73.3px and produced 0px of outside space; it enlarges the box rather than '
       + 'separating it from the words. TWO no-margin alternatives were built and measured, '
       + 'and this justification is narrower than an earlier draft claimed as a result. (1) A '
       + 'transparent `border-inline` with `background-clip:padding-box` FAILS: the border '
       + 'enters the box, so the pill went 35.6px to 41.6px tall — re-introducing the line-box '
       + 'growth this rule exists to prevent — and `aspect-ratio` counts it, inflating the '
       + 'circle 45x36 to 50x50 and the diamond 39x36 to 58x58. (2) Painting the chrome on a '
       + '`::before` and using the element box as a spacer DOES work for the unclipped '
       + 'capsule, and does not generalise: `circle`, `diamond` and both chevrons carry '
       + '`clip-path`/`aspect-ratio` on the ELEMENT, so outer padding lands inside the clip '
       + 'and each shape would need its paint model restructured onto the pseudo-element. '
       + 'Margin is therefore the only mechanism that behaves uniformly across all eight '
       + 'shapes without a per-shape rewrite — which is a narrower claim than "the only '
       + 'mechanism", and is the honest one. Horizontal-only: horizontal margins never '
       + 'collapse, and block height measured 27.6px with and without. No vertical margin OR '
       + 'padding — these are atomic inline boxes, so block padding enters the line box '
       + '(measured 75.6px to 82px on a three-line paragraph whose leading was ~25px; on '
       + 'looser leading the line absorbs it, so the effect is leading-dependent).',
  },
  {
    file: 'lib/plugins/checks/checks.styles.css',
    value: '0.22em',
    why: 'the same horizontal breathing room for an INLINE CHECK (`.lat-state`; moved here from '
       + 'base.modifiers.css with the rest of the check\'s drawing, unchanged), which '
       + 'needs its own entry because this allowlist consumes one declaration per entry. On '
       + 'the disc the case against padding is plainer than on the pill: the box is a fixed '
       + '1em square with `box-sizing:border-box`, so `padding-inline` shrinks the CIRCLE '
       + 'rather than moving it off the text, and a transparent border inflates it (measured '
       + 'with the pill above). The `::before` alternative is unavailable here for a second '
       + 'reason — `.lat-state::after` already carries the mark mask, and the ring is a '
       + '`box-shadow` on the element, so the paint model has no spare layer. Horizontal-only, '
       + 'same as above.'
  },
];

// ─── Section-box ownership gate ───────────────────────────────────────────
// The slide box belongs to the DECK, not to a component. The geometry has one
// source: the `size:` front-matter directive resolves through resolveSize() to
// a named `@size` (hd 1280x720, square 1080x1080, …), which every render path
// then pins onto the section — the engine scaffold as `article.lattice > section`
// (lib/engine/css.js), the PDF/HTML export as
// `section[data-lattice-slide] { width/height !important }`
// (lattice.js), the live preview via its own frame CSS. A component
// that also sizes the section element is a second, competing source of truth
// for a value the deck already decided, and the paths do NOT agree on who wins.
//
// That is not a theoretical hazard. `section.premise { height: 100% }` shipped
// in #1207. The export was unharmed only because the emulator's rule carries
// `!important`. In the live Playground it resolved against `article.lattice`, whose
// inline height the preview's fit() routine sets to the height of the WHOLE
// FILMSTRIP — so the section became as tall as every slide stacked together.
// Measured on the real Playground at 390px: section 2517px === .lattice 2517px,
// against ~667px of actual content. lib/runtime/index.js stampOrientation() then
// read that 1280x2517 box (aspect 0.51) as portrait and applied the portrait
// type scale (--fs-h1 9.05x vs landscape 5x) to a landscape slide. Every CI gate
// stayed green: golden-diff compares PDFs, and the PDF was correct.
//
// Note the percentage did NOT degenerate to content height — it resolved
// against a perfectly definite containing block that simply was not the slide.
// That is why "it looked fine in the export" proves nothing here.
//
// Vertical placement inside the slide is `align-items` / `justify-content` /
// `padding`, never a section-level box. A descendant may size itself freely
// (`section.foo .card { height: 100% }` is fine) — this guards only the section
// element itself.
//
// Logical properties are included because `block-size` IS `height`; omitting
// them would leave a synonym-shaped hole. `aspect-ratio` is included because it
// re-derives one axis from the other, which is the same defect by another name.
const SECTION_BOX_PROPS = [
  'height', 'min-height', 'max-height',
  'width', 'min-width', 'max-width',
  'block-size', 'min-block-size', 'max-block-size',
  'inline-size', 'min-inline-size', 'max-inline-size',
  'aspect-ratio', 'contain-intrinsic-size', 'zoom',
];
// Directories whose CSS can style a section. `lib/base/base.modifiers.css` is a
// documented second home for component variants (see checkVariantDeclaration,
// which scans it for the same reason), and a theme is `packTheme`-scoped to the
// same cascade position — both could set a section box and neither is under
// lib/components.
const SECTION_BOX_ROOTS = [
  path.join(LIB_DIR, 'components'),
  path.join(LIB_DIR, 'base'),
  path.join(LIB_DIR, 'forms'),
  // A plugin's stylesheet is bundled with the rest: the chart frame (the chart family plugin's
  // `styles`) holds 70 `section.chart-frame` rules.
  path.join(LIB_DIR, 'plugins'),
  path.join(ROOT, 'themes'),
];

/**
 * Every rule in `css` whose selector list targets the SECTION element itself.
 *
 * A brace-tracking scan, not a regex over the whole sheet: the first cut of this
 * gate used `/(^|\})\s*(section…)\{([^{}]*)\}/g`, which CONSUMED the `}` it
 * anchored on, so the rule immediately after any match was never inspected —
 * two adjacent `section.foo { … }` rules meant the second was invisible, and
 * that is the single most common way this defect is written. It also could not
 * see inside `@media`/`@container`, could not handle nested braces, and was
 * case-sensitive against a case-insensitive language. Exported for unit tests.
 */
function sectionBoxOffenses(css) {
  const src = stripComments(css);
  const out = [];
  let selStart = 0;
  const stack = [];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') {
      const prelude = src.slice(selStart, i).trim();
      stack.push(prelude);
      selStart = i + 1;
      continue;
    }
    if (ch !== '}') continue;
    const prelude = stack.pop() || '';
    // Declarations of THIS block are everything since the last brace, minus any
    // nested blocks — nested content was already consumed by its own `}`.
    const body = src.slice(selStart, i);
    selStart = i + 1;
    if (prelude.startsWith('@')) continue; // at-rule prelude — its children were scanned
    if (!targetsSectionElement(prelude)) continue;
    for (const prop of SECTION_BOX_PROPS) {
      // `(^|;)` so `max-height` never matches the `height` probe, and `-`
      // excluded before the prop so `--card-height` / `padding-block` are safe.
      const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;}]+)`, 'i');
      const d = body.match(re);
      if (d) out.push({ selector: prelude.replace(/\s+/g, ' '), decl: `${prop}: ${d[1].trim()}` });
    }
  }
  return out;
}

/**
 * True when a selector LIST contains at least one compound that ends at the
 * `section` element — `section`, `section.foo`, `SECTION.foo:hover`,
 * `:is(section.a, section.b)` — but not one that descends past it
 * (`section.foo .card`, `section.foo > *`, `section.foo::before`).
 *
 * A bare `section` counts, and is the WORST case rather than an edge case: a
 * theme is packTheme-scoped to `article.lattice > section`, exactly the scaffold's
 * own specificity but emitted after it, so it would silently re-box every slide
 * in every deck.
 */
// Split on `sep` only at paren depth 0, so the commas inside `:is(ul, ol)` or
// `:not(.a, .b)` do not split the selector they qualify. Naive splitting is what
// made the first cut of this gate report `section.foo:not(:has(.x)) > p::before`
// as a section-box rule — it tore the `:not(` open and read the `section.foo`
// fragment as a whole selector.
function splitSelectorParts(str, sep) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of str) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth === 0 && sep.includes(ch)) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * True when a selector list's SUBJECT — the last compound of any selector in it —
 * is an element `matches()` accepts. Recurses into an `:is()`/`:where()` grouping
 * standing alone as that compound, so `> :is(td, th)` is not a free pass, and
 * skips pseudo-ELEMENT subjects (a generated box, not the element's own).
 */
function subjectTargetsElement(selectorList, matches) {
  for (const sel of splitSelectorParts(selectorList, ',')) {
    const compounds = splitSelectorParts(sel, ' \t\n>+~');
    const last = compounds[compounds.length - 1];
    if (!last) continue;
    if (/::/.test(last.replace(/\([^)]*\)/g, ''))) continue;
    const el = /^([a-z][\w-]*)/i.exec(last);
    if (el && matches(el[1].toLowerCase())) return true;
    const grouped = last.match(/^:(?:is|where)\((.*)\)$/i);
    if (grouped && subjectTargetsElement(grouped[1], matches)) return true;
  }
  return false;
}

function targetsSectionElement(selectorList) {
  return subjectTargetsElement(selectorList, (el) => el === 'section');
}

// Budget is a hard zero outside this allowlist. A new exception is a reviewed
// entry here with its justification — the way SANCTIONED_MARGINS / SANCTIONED_HEX
// work — never an edit to the detector. The gate also fails on a STALE entry, so
// the list cannot rot.
const SANCTIONED_SECTION_BOXES = [
  // The fluid viewer's whole mechanism is to UNPIN the section from the authored
  // fixed px box so the runtime re-derives orientation from a viewport-filling
  // box (engineering/decisions/2026-06-21-fluid-box-viewer-design.md). This is a
  // VIEW MODE redefining the deck's own geometry, not a component competing with
  // it — and it is inert by construction: every rule is gated on
  // `:root[data-lattice-view="fluid"]`, which only the fluid viewer sets, so no
  // normal deck, gallery, or export render ever matches it.
  { file: 'lib/base/base.fluid-view.css', decl: 'height: 100dvh !important' },
  { file: 'lib/base/base.fluid-view.css', decl: 'min-height: 100svh' },
  {
    file: 'lib/base/base.fluid-view.css',
    decl: 'width: min(100%, 100dvh * var(--fill-max-aspect)) !important',
  },
];

function checkSectionBoxOwnership(errors) {
  const offenses = [];
  for (const root of SECTION_BOX_ROOTS) {
    if (!fs.existsSync(root)) continue;
    for (const file of listCssFiles(root)) {
      const rel = relPosix(ROOT, file);
      for (const o of sectionBoxOffenses(readCssSource(file))) {
        offenses.push({ file: rel, ...o });
      }
    }
  }
  const remaining = [];
  const staleSanctions = [...SANCTIONED_SECTION_BOXES];
  for (const o of offenses) {
    const i = staleSanctions.findIndex((s) => s.file === o.file && s.decl === o.decl);
    if (i === -1) remaining.push(o);
    else staleSanctions.splice(i, 1);
  }
  for (const o of remaining) {
    errors.push(
      `${o.file}: \`${o.selector}\` sets \`${o.decl}\` on the SECTION element. The slide box belongs ` +
      `to the deck — the \`size:\` directive resolves to a named \`@size\` and each render path pins ` +
      `it onto the section itself. A component-level box is a competing source of truth, and the paths ` +
      `disagree on who wins: the export survives only because lattice.js uses \`!important\`, ` +
      `while in the live Playground a percentage resolves against \`article.lattice\` — whose height is the ` +
      `whole FILMSTRIP — so the slide silently stops clipping and the runtime then mis-stamps ` +
      `data-orientation from the wrong aspect (#1207). Invisible to golden-diff, which only compares ` +
      `PDFs. Place content with align-items/justify-content/padding, or scope the size to a descendant.`,
    );
  }
  for (const s of staleSanctions) {
    errors.push(
      `stale section-box sanction in tools/check-ownership.js — \`${s.decl}\` in ${s.file} is no ` +
      `longer present. Remove the SANCTIONED_SECTION_BOXES entry so the allowlist stays honest.`,
    );
  }
}

// ─── Size-registry ownership gate ─────────────────────────────────────────
// The engine owns the page box (lib/core/sizes.js). No SOURCE stylesheet
// declares `@size`, and every MARP-FACING ARTIFACT carries the full table.
//
// Until 2026-08-16 the registry lived in a `/* @theme … */` comment that the
// engine regexed back out — a round trip that cost 33 byte-identical copies
// across `themes/*.css` + `lib/_theme.css`, a 34th in the Theme Studio
// serializer, and a names-only duplicate in the browser-safe linter, which
// could not read a CSS comment at all. Geometry moved into a module every one
// of those consumers imports, and `tools/build-css.js stampSizeDirectives()`
// writes the `@size` block into dist/ for the one consumer that genuinely reads
// it from a stylesheet: Marp. See
// engineering/decisions/2026-08-16-size-registry-ownership.md.
//
// BOTH DIRECTIONS, deliberately. A one-way check would let the move rot from
// either end: a reintroduced table in a theme is a second source of truth the
// renderer now ignores (so it would be silently inert, the #1218 failure shape),
// and a dropped stamp is a silently wrong page size in every exported deck —
// invisible to every in-repo render, since nothing here reads geometry from CSS
// any more.
const SIZE_DECL_RE = /@size\s+[A-Za-z0-9:_-]+\s+\S+\s+\S+/;
// Source roots that must be free of `@size` declarations. (Prose mentioning
// "the mobile @size" in a comment is fine — the regex wants a full declaration.)
const SIZE_FREE_ROOTS = ['themes', 'lib'];
// Marp-facing artifacts that MUST carry the stamped table. `dist/marp-kit` is
// built on demand (`npm run marp-kit:build`), so it is checked when present.
const SIZE_STAMPED_ARTIFACTS = [
  'dist/lattice.css',
  'dist/lattice-min.css',
  'dist/marp-kit/lattice-min.css',
];
function checkSizeRegistryOwnership(errors) {
  const { SIZES } = require('../lib/core/sizes');
  const { parseSizes } = require('../lib/engine/css');
  const registered = Object.keys(SIZES);

  for (const root of SIZE_FREE_ROOTS) {
    const dir = path.join(ROOT, root);
    if (!fs.existsSync(dir)) continue;
    for (const file of listCssFiles(dir)) {
      if (!SIZE_DECL_RE.test(readCssSource(file))) continue;
      errors.push(
        `${relPosix(ROOT, file)}: declares \`@size\`. Geometry belongs to the engine's registry ` +
        `(lib/core/sizes.js), not to a stylesheet — the renderer resolves \`size:\` against the ` +
        `registry and would IGNORE this table, so it is a second source of truth that is silently ` +
        `inert. Add or edit the canvas in lib/core/sizes.js; the build stamps the \`@size\` block ` +
        `into the Marp-facing artifacts for you. See ` +
        `engineering/decisions/2026-08-16-size-registry-ownership.md.`,
      );
    }
  }

  // Every dist/themes/*-min.css too — the Export-to-Marp bundle ships whichever
  // palette the deck uses, so a stamp that only reached the base is a half-fix.
  const distThemes = path.join(ROOT, 'dist', 'themes');
  const artifacts = [...SIZE_STAMPED_ARTIFACTS];
  if (fs.existsSync(distThemes)) {
    for (const f of fs.readdirSync(distThemes).sort()) {
      if (f.endsWith('-min.css')) artifacts.push(`dist/themes/${f}`);
    }
  }
  for (const rel of artifacts) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    // Read the artifact with the ENGINE's own `@size` parser, not a fresh regex —
    // the check then fails on exactly what Marp would fail to read (HARD RULE #1).
    const stamped = parseSizes(readCssSource(file));
    const missing = registered.filter((name) => {
      const got = stamped.get(name);
      return !got || got.width !== SIZES[name].width || got.height !== SIZES[name].height;
    });
    if (missing.length) {
      errors.push(
        `${rel}: the Marp \`@size\` stamp is missing or has drifted for: ${missing.join(', ')}. ` +
        `marp-cli and the Marp for VS Code extension read the page geometry out of the theme ` +
        `comment and only ever see dist/, so an unstamped artifact exports every deck at the wrong ` +
        `page size — and no in-repo render would notice, because the engine reads its registry ` +
        `instead. Re-run \`npm run css:build\` (and \`npm run marp-kit:build\`); the stamp lives in ` +
        `tools/build-css.js stampSizeDirectives().`,
      );
    }
  }
}

// ── The section's own `cq*` units must be ANCHORED to the slide ───────────────
// A `container-type: size` element cannot query ITSELF, so a bare `cqi`/`cqh` in a
// declaration that lands on the `<section>` falls back to the initial containing
// block. In the export the ICB happens to BE the slide box (the emulator sets the
// viewport to it), so the value is right by luck; in every browser host the ICB is
// the HOST VIEWPORT, so the slide's own geometry silently tracks whatever iframe it
// is previewed in. That is not a cosmetic drift: the docs-site Playground scales a
// filmstrip iframe to the pane while the Studio pins its iframe to the slide box, so
// the SAME deck laid out differently in the two surfaces and they disagreed about
// which slides overflow (measured: a 17px swing in stage height between a 900px pane
// and a phone's 355px one, and 2 of the 117 gallery slides changing verdict on pane
// width alone). Descendants and pseudo-elements are fine — their `cq*` resolves
// against the section — so this is exactly the section-subject case, which is what
// `targetsSectionElement` already identifies for the section-box gate.
//
// The fix is always the same shape: `calc(var(--_sec-1cqi, 1cqi) * N)` (or
// `--_sec-1cqh` on the height axis). Those stamps are written per-section by
// lib/runtime/index.js `patchSectionGeometry` from the real slide box, and the bare
// fallback keeps the export path byte-identical. Budget 0 + an allowlist, same shape
// as the margin / hex / layer gates. See engineering/gotchas.md "A slide's own
// padding changes when the preview pane is resized".
const SECTION_CQ_BUDGET = 0;

// Reviewed exceptions, each with its justification. A stale entry fails too, so the
// list cannot rot.
// EMPTY, and that is the achieved state, not an aspiration: every section-own
// `cq*` in the engine is anchored. The fluid VIEW MODE, which legitimately
// re-derives the slide box from the viewport, needs no entry — it does its work
// with `dvh`/`svh` on the box itself, not with a section-own `cq*`.
const SANCTIONED_SECTION_CQ = [];

// `cq*` lengths in a declaration, ignoring the anchored form (`var(--_sec-1cq*, 1cq*)`,
// whose bare fallback is the intended export path) and custom-property declarations
// (a token is not itself applied to the section; its CONSUMER is, and that consumer is
// what this gate sees).
function sectionCqOffenses(css) {
  const src = stripComments(css);
  const out = [];
  let selStart = 0;
  const stack = [];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') {
      // With native nesting, the text before a nested block is `decls; selector` —
      // everything up to the LAST `;` belongs to the ENCLOSING rule and would
      // otherwise be swallowed with the prelude and never scanned.
      const chunk = src.slice(selStart, i);
      const cut = chunk.lastIndexOf(';');
      const owner = sectionOwner(stack);
      if (cut !== -1 && owner) scanDecls(chunk.slice(0, cut), owner, out);
      stack.push((cut === -1 ? chunk : chunk.slice(cut + 1)).trim());
      selStart = i + 1;
      continue;
    }
    if (ch !== '}') continue;
    const prelude = stack.pop() || '';
    const body = src.slice(selStart, i);
    selStart = i + 1;
    // An at-rule NESTED INSIDE a section rule (`section.a { @media print { … } }`)
    // still applies to the section — walk out to the nearest real selector rather
    // than skipping, which is how `padding: 5cqi` hid inside an `@media` block.
    const owner = prelude.startsWith('@') ? sectionOwner(stack) : (targetsSectionElement(prelude) ? prelude : null);
    if (!owner) continue;
    for (const o of scanDecls(body, owner)) out.push(o);
  }
  return out;
}

// The two stamps that exist (lib/runtime/index.js `patchSectionGeometry`). Anything
// else — `cqb`, `cqw`, `cqmin`, `cqmax` — has no anchor to route through and is
// always an offense; `var(--_sec-1cqb, 1cqb)` LOOKS anchored and silently is not.
const ANCHORED_AXES = ['cqi', 'cqh'];

/**
 * Does this declaration VALUE carry a container-query length that will resolve against
 * the ICB? Shared by both arms so they cannot drift.
 *
 * Case-insensitive, because CSS units are (`5CQI` is a valid leak, and the sibling
 * section-box gate's header records case-sensitivity as a defect it already fixed
 * once). Strings and `url()` are stripped first — `url("img-5cqi.png")` is not a
 * length. The ANCHORED form is stripped too, with a fallback naming the SAME axis:
 * `var(--_sec-1cqh, 1cqi)` would measure height in preview and width in export.
 */
function bareCqIn(value) {
  let v = value
    .replace(/url\([^)]*\)/gi, '')
    .replace(/"[^"]*"|'[^']*'/g, '');
  for (const unit of ANCHORED_AXES) {
    v = v.replace(new RegExp(`var\\(\\s*--_sec-1${unit}\\s*,\\s*1${unit}\\s*\\)`, 'gi'), '');
  }
  // A reference with no fallback is a different (missing-fallback) bug, not a bare unit.
  v = v.replace(/var\(\s*--_sec-1cq[a-z]+\s*\)/gi, '');
  return /[\d.]cq[a-z]+\b/i.test(v);
}

// The nearest enclosing rule that targets the section itself, skipping at-rule
// preludes (`@media`, `@container`, `@supports`) and native-nesting `&` levels —
// declarations inside those still land on the section.
function sectionOwner(stack) {
  for (let i = stack.length - 1; i >= 0; i--) {
    const s = stack[i];
    if (!s || s.startsWith('@') || /^&/.test(s)) continue;
    return targetsSectionElement(s) ? s : null;
  }
  return null;
}

// Scan one rule body's declarations. Split out so both the plain path and the
// nested-block path (declarations sitting BEFORE a nested `{`) use it — a nested
// rule used to swallow everything declared above it in the same block.
function scanDecls(body, prelude, out = []) {
  for (const raw of body.split(';')) {
    const decl = raw.trim();
    // A custom property is not applied to anything by itself — its CONSUMER is, and
    // that consumer is what this scan sees. (One exception matters and is checked
    // separately below: a token declared ONLY at `:root` cannot be anchored at all,
    // because `var()` substitutes on `html`, where the stamp does not exist.)
    if (!decl || decl.startsWith('--')) continue;
    if (bareCqIn(decl)) {
      out.push({ selector: prelude.replace(/\s+/g, ' ').slice(0, 70), decl: decl.replace(/\s+/g, ' ') });
    }
  }
  return out;
}

/**
 * The other half, and the one that bit hardest: a custom property whose value routes
 * through `var(--_sec-1cq*)` but which is declared ONLY in a rule that does not match
 * the section. `var()` is substituted at computed-value time on the element the
 * declaration APPLIES to — for a `:root` rule that is `html`, where the stamp does not
 * exist — so the fallback is baked into the inherited value and the token still
 * resolves against the ICB. It LOOKS anchored and is not.
 *
 * This is not hypothetical: this gate's own first version shipped exactly that, and it
 * passed every other check. The `--sp-*` scale gets it right by declaring on
 * `:root, section` so the section copy re-substitutes per slide; that duplication is
 * load-bearing, not decoration. A token also declared in a section-subject rule
 * anywhere in the same file is fine — that copy is the one that does the work.
 */
function rootOnlyAnchorOffenses(css) {
  const src = stripComments(css);
  const decls = []; // { prop, sel, sectionSubject }
  let selStart = 0;
  const stack = [];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') { stack.push(src.slice(selStart, i).trim()); selStart = i + 1; continue; }
    if (ch !== '}') continue;
    const prelude = stack.pop() || '';
    const body = src.slice(selStart, i);
    selStart = i + 1;
    if (prelude.startsWith('@')) continue;
    for (const raw of body.split(';')) {
      const m = /^\s*(--[a-z0-9-]+)\s*:\s*([\s\S]+)$/i.exec(raw);
      if (!m || !/var\(\s*--_sec-1cq[a-z]+/.test(m[2])) continue;
      decls.push({ prop: m[1], sel: prelude.replace(/\s+/g, ' ').slice(0, 70), onSection: targetsSectionElement(prelude) });
    }
  }
  const anchoredSomewhere = new Set(decls.filter((d) => d.onSection).map((d) => d.prop));
  return decls.filter((d) => !d.onSection && !anchoredSomewhere.has(d.prop));
}

/**
 * The arm that actually covers the reported bug's SHAPE. A bare `cq*` reaches the
 * section's own box through a TOKEN more often than it is written there directly:
 *
 *   :root { --frame-inset-y: 1.875cqi }
 *   section.form { --footer-reserve: calc(var(--frame-inset-y) + …);
 *                  padding-bottom: var(--footer-reserve) }
 *
 * Neither declaration trips a literal-unit scan — the consumer holds no `cq` token,
 * and the declaration site is a custom property. That is #1243 itself, and it is also
 * `section.compact`'s `--sp-*` overrides and `--tone-rail`, both of which survived the
 * first version of this gate while it reported "budget 0, achieved".
 *
 * So: seed the set with every token a SECTION-SUBJECT rule uses in a real property,
 * close it over token→token references (a length resolves where it is USED, so the
 * whole chain lands on the section), and flag any declaration of a token in that set
 * whose value carries a bare `cq*`. Tokens consumed only by descendants or pseudo-
 * elements are NOT in the set — their `cq*` resolves against the section already, and
 * "anchoring" one would move it 11% (border box vs content box).
 */
function sectionOwnTokenLeaks(files) {
  const declsByToken = new Map(); // token → [{ file, value }]
  const seed = new Set();
  const refs = (v) => [...v.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1]);
  for (const { file, css } of files) {
    const src = stripComments(css);
    let selStart = 0;
    const stack = [];
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch === '{') { stack.push(src.slice(selStart, i).trim()); selStart = i + 1; continue; }
      if (ch !== '}') continue;
      const prelude = stack.pop() || '';
      const body = src.slice(selStart, i);
      selStart = i + 1;
      if (prelude.startsWith('@')) continue;
      const onSection = targetsSectionElement(prelude);
      for (const raw of body.split(';')) {
        const m = /^\s*(--[a-z0-9-]+)\s*:\s*([\s\S]+)$/.exec(raw);
        if (m) {
          if (!declsByToken.has(m[1])) declsByToken.set(m[1], []);
          declsByToken.get(m[1]).push({ file, value: m[2].replace(/\s+/g, ' ').trim() });
          continue;
        }
        if (onSection) for (const t of refs(raw)) seed.add(t);
      }
    }
  }
  // Transitive closure: a token used by a section-own property drags in whatever its
  // own value references — the bare unit can sit any number of hops up the chain.
  const queue = [...seed];
  while (queue.length) {
    for (const d of declsByToken.get(queue.pop()) || []) {
      for (const t of refs(d.value)) if (!seed.has(t)) { seed.add(t); queue.push(t); }
    }
  }
  const out = [];
  for (const token of seed) {
    for (const d of declsByToken.get(token) || []) {
      if (bareCqIn(d.value)) out.push({ file: d.file, token, value: d.value.slice(0, 60) });
    }
  }
  return out;
}

// Wider than SECTION_BOX_ROOTS on purpose: `section.compact`'s spacing overrides live
// in lib/shared and the scaffold's berths in lib/integrations, both outside the
// section-BOX gate's roots — and both leaked. This gate walks all engine CSS.
const SECTION_CQ_ROOTS = [LIB_DIR, path.join(ROOT, 'themes')];

function checkSectionCqAnchoring(errors) {
  const offenses = [];
  for (const root of SECTION_CQ_ROOTS) {
    if (!fs.existsSync(root)) continue;
    for (const file of listCssFiles(root)) {
      const rel = relPosix(ROOT, file);
      for (const o of sectionCqOffenses(readCssSource(file))) offenses.push({ file: rel, ...o });
    }
  }
  const remaining = [];
  const staleSanctions = [...SANCTIONED_SECTION_CQ];
  for (const o of offenses) {
    const i = staleSanctions.findIndex((s) => s.file === o.file && o.decl.startsWith(s.decl));
    if (i === -1) remaining.push(o);
    else staleSanctions.splice(i, 1);
  }
  if (remaining.length > SECTION_CQ_BUDGET) {
    const top = remaining.slice(0, 6).map((o) => `${o.file} \`${o.selector}\` → ${o.decl}`).join('; ');
    errors.push(
      `${remaining.length} bare container-query unit(s) in declarations that land on the SECTION element ` +
      `(budget ${SECTION_CQ_BUDGET}). A \`container-type: size\` element cannot query itself, so these resolve ` +
      `against the ICB — the HOST VIEWPORT in a browser preview — and the slide's own geometry then tracks the ` +
      `preview pane instead of the slide (the Playground/Studio overflow disagreement). Anchor to the slide: ` +
      `\`calc(var(--_sec-1cqi, 1cqi) * N)\`, or \`--_sec-1cqh\` on the height axis. Offending: ${top}.`,
    );
  }
  for (const s of staleSanctions) {
    errors.push(
      `stale section-cq sanction in tools/check-ownership.js — \`${s.decl}\` in ${s.file} is no longer ` +
      `present. Remove the SANCTIONED_SECTION_CQ entry so the allowlist stays honest.`,
    );
  }
  // …and the anchored form that cannot work: declared only where the stamp isn't.
  const rootOnly = [];
  for (const root of SECTION_CQ_ROOTS) {
    if (!fs.existsSync(root)) continue;
    for (const file of listCssFiles(root)) {
      const rel = relPosix(ROOT, file);
      for (const o of rootOnlyAnchorOffenses(readCssSource(file))) rootOnly.push({ file: rel, ...o });
    }
  }
  // …and the shape that reaches the section's own box through a TOKEN.
  const cssFiles = [];
  for (const root of SECTION_CQ_ROOTS) {
    if (!fs.existsSync(root)) continue;
    for (const file of listCssFiles(root)) {
      cssFiles.push({ file: relPosix(ROOT, file), css: readCssSource(file) });
    }
  }
  const tokenLeaks = sectionOwnTokenLeaks(cssFiles);
  if (tokenLeaks.length) {
    const top = tokenLeaks.slice(0, 6).map((o) => `${o.file} ${o.token}: ${o.value}`).join('; ');
    errors.push(
      `${tokenLeaks.length} token(s) carrying a bare container-query unit reach the SECTION'S OWN box ` +
      `through a var() chain. A length resolves where it is USED, so the whole chain lands on the section, ` +
      `where \`container-type: size\` sends it to the ICB — the host viewport in a browser. This is the shape ` +
      `#1243 was: \`:root{--frame-inset-y:1.875cqi}\` → \`--footer-reserve\` → \`section.form{padding-bottom}\`, ` +
      `where neither declaration holds a literal unit next to a section selector. Anchor the token ` +
      `(\`calc(N * var(--_sec-1cqi, 1cqi))\`) — note this is only correct because a SECTION-OWN consumer ` +
      `exists; a token read only by descendants must stay bare. Offending: ${top}.`,
    );
  }
  if (rootOnly.length) {
    const top = rootOnly.slice(0, 6).map((o) => `${o.file} \`${o.sel}\` → ${o.prop}`).join('; ');
    errors.push(
      `${rootOnly.length} token(s) route through \`var(--_sec-1cq*)\` but are declared ONLY where the stamp ` +
      `does not exist. \`var()\` is substituted on the element the declaration APPLIES to — for a \`:root\` rule ` +
      `that is \`html\` — so the fallback is baked into the inherited value and the token still resolves against ` +
      `the ICB. It reads as anchored and is not. Declare it on \`:root, section\` (like the --sp-* scale) so the ` +
      `section copy re-substitutes the stamp per slide. Offending: ${top}.`,
    );
  }
}

// HARD RULE #20 gate — keep `margin` out of the engine's layout CSS; space with
// `gap`/`padding`, which measure cleanly (engineering/gotchas.md). Layout budget 0 +
// the SANCTIONED allowlist above.
/**
 * A multi-layer `background:` shorthand may not contain a `var()`. Budget 0 (#1528).
 *
 * One undefined `var()` invalidates the WHOLE declaration at computed-value time, and the
 * property then takes its INITIAL value — it does NOT fall back to an earlier rule that set
 * the same property. So in `background: var(--spectrum) top / 100% 1px no-repeat, var(--bg)`
 * a missing ribbon token took the CANVAS with it: measured in Chromium 131, a `_class: dark`
 * slide rendered white with its near-white headline invisible on it.
 *
 * WHY THIS RULE AND NOT A TOKEN LIST. The first cut of this guard enumerated the tokens it
 * considered droppable (`--spectrum*`, `--sp-fill-*`, `--accent`) and the ones it considered
 * load-bearing (`--bg`, `--code-bg`, …). Two independent adversarial passes defeated it four
 * ways, each with a rule a reasonable author would write:
 *   · a single layer naming BOTH a droppable and a surface token (the `color-mix(… var(--accent)
 *     …, var(--bg-alt))` idiom, live in roadmap.styles.css) collapsed the two indices and the
 *     second layer's canvas was never considered;
 *   · `BACKGROUND:` — CSS property names are case-insensitive, the scan was not;
 *   · a droppable token outside the list (there are 107 theme tokens with no engine `:root`
 *     default: `--cat-N-pale`, `--pass`/`--warn`/`--fail`, `--diagram-*`, `--brand-alt`, …);
 *   · a surface token outside the list (`--accent-soft`, `--tag-bg`, `--pass-bg`, …).
 * All four lose the canvas in real Chromium. The structural rule needs no judgment about
 * which layer is load-bearing, has no list to rot, and subsumes every one of them.
 *
 * It is also reachable TODAY: after #1528, `lib/**` contains exactly ONE multi-layer
 * `background:` shorthand and it reads no `var()` at all (an all-literal rgba stack), so the
 * budget is 0 with an empty allowlist rather than a ratchet.
 *
 * A SINGLE-layer `background: var(--x)` is fine and deliberately not matched: an invalid
 * declaration there costs exactly the decoration it was painting, which is the correct
 * degradation. The hazard is only ever one layer taking another down with it.
 */
const SANCTIONED_BACKGROUND_LAYERS = [];

/** Split a `background` value on its TOP-LEVEL commas — the layer separators. */
function backgroundLayers(value) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) { out.push(value.slice(start, i)); start = i + 1; }
  }
  out.push(value.slice(start));
  return out;
}

/** Every multi-layer `background:` shorthand in `css` that reads a `var()`, with its line. */
function varInMultiLayerBackground(css) {
  const s = stripComments(css);
  const out = [];
  // `i` flag: CSS property names are case-insensitive, so `BACKGROUND:` is the same
  // declaration. Omitting it was one of the four evasions found by the trio.
  for (const m of s.matchAll(/(^|[;{])\s*background\s*:([^;}]*)/gi)) {
    const layers = backgroundLayers(m[2]);
    if (layers.length > 1 && layers.some((l) => /var\(/.test(l))) {
      out.push({ line: s.slice(0, m.index).split('\n').length, value: m[2].trim() });
    }
  }
  return out;
}

function checkBackgroundLayerVars(errors) {
  const offenders = [];
  for (const file of listCssFiles(LIB_DIR)) {
    const rel = relPosix(ROOT, file);
    for (const hit of varInMultiLayerBackground(readCssSource(file))) {
      offenders.push({ file: rel, line: hit.line, value: hit.value });
    }
  }
  const remaining = [...offenders];
  const stale = [];
  for (const s of SANCTIONED_BACKGROUND_LAYERS) {
    const i = remaining.findIndex((o) => o.file === s.file && o.value.includes(s.value));
    if (i === -1) stale.push(s);
    else remaining.splice(i, 1);
  }
  if (remaining.length) {
    const top = remaining.slice(0, 4).map((o) => `${o.file}:${o.line}`).join(', ');
    errors.push(
      `${remaining.length} multi-layer \`background:\` shorthand(s) in engine CSS read a var() ` +
      `(budget 0). One undefined var() invalidates the WHOLE declaration and the property falls to ` +
      'its INITIAL value, so a missing theme token takes the OTHER layers with it — that is how a ' +
      '`_class: dark` slide rendered white with an invisible headline (#1528). Split into ' +
      '`background-color:` + `background-image:` longhands so a miss costs only the layer that ' +
      `named the token. Offending: ${top}. If a shorthand is provably the only answer, add it to ` +
      'SANCTIONED_BACKGROUND_LAYERS in tools/check-ownership.js with its justification.',
    );
  }
  for (const s of stale) {
    errors.push(
      `stale background-layer sanction in tools/check-ownership.js — \`${s.value}\` in ${s.file} is ` +
      'no longer present. Remove the SANCTIONED_BACKGROUND_LAYERS entry so the allowlist stays honest.',
    );
  }
}

function checkMarginDiscipline(errors) {
  // Collect every offending (file, value) across lib/.
  const offenses = [];
  for (const file of listCssFiles(LIB_DIR)) {
    const css = stripComments(readCssSource(file));
    const rel = relPosix(ROOT, file);
    for (const value of offendingMargins(css)) offenses.push({ file: rel, value });
  }
  // Consume one offense per sanction (by file + value); track sanctions that match nothing.
  const remaining = [...offenses];
  const staleSanctions = [];
  for (const s of SANCTIONED_MARGINS) {
    const i = remaining.findIndex((o) => o.file === s.file && o.value.trim() === s.value);
    if (i === -1) staleSanctions.push(s);
    else remaining.splice(i, 1);
  }
  if (remaining.length > LAYOUT_MARGIN_BUDGET) {
    const byFile = {};
    for (const o of remaining) byFile[o.file] = (byFile[o.file] || 0) + 1;
    const top = Object.entries(byFile).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([f, n]) => `${f} (${n})`).join(', ');
    errors.push(
      `${remaining.length} unsanctioned nonzero margin declaration(s) in engine CSS ` +
      `(HARD RULE #20: layout budget is 0). margin is invisible to measurement and margin-collapses — ` +
      `space with \`gap\`/\`padding\` instead (engineering/gotchas.md). If a margin is provably the only ` +
      `answer, add it to SANCTIONED_MARGINS in tools/check-ownership.js with a justification. Offending: ${top}.`,
    );
  }
  for (const s of staleSanctions) {
    errors.push(
      `stale margin sanction in tools/check-ownership.js — \`${s.value}\` in ${s.file} is no longer ` +
      `present (HARD RULE #20). Remove the SANCTIONED_MARGINS entry so the allowlist stays honest.`,
    );
  }
}

// ─── `!important` only with evidence (HARD RULE #36) ──────────────────────────
// THE RULE: precedence comes from structure (each layer sets its own named slot, one placing rule reads a var()
// fallback chain: engineering/decisions/2026-12-05-css-architecture.md §4.1), never from force. `!important` is
// allowed only where evidence shows it is the ONLY viable option, and every file that holds one is listed below
// WITH that reason; an entry without a reason fails the gate. Two lists:
//   IMPORTANT_EXEMPT  sheets whose force is proven necessary: they override markup we do not write (an inline
//                     style beats every rule but `!important`), or another sheet's `!important` we do not own.
//                     The count is not budgeted there; the reason is.
//   IMPORTANT_BUDGET  everything else that holds `!important` today: legacy force, held by a RATCHET. Each file may
//                     hold at most its count, a file not listed holds none, and a file below its count fails until
//                     the count is lowered, so it only falls.
// Adding to either list, or raising a count, needs the evidence (a measurement or a decision note showing slots,
// specificity and attributes cannot do it) and the owner's word, in the PR. The chart finishes reached 558 (413 when
// css-architecture §2.2 counted them) because kernels painted inline and every layer wrote one property on one
// element (§2.3); css-architecture §9, slices S4 onward, removes them.
const IMPORTANT_EXEMPT = [
  { match: /^lib\/plugins\/mermaid\//, why: 'Mermaid writes paint and sizing as inline styles in its SVG; only !important beats an inline style (mermaid.styles.css header, engineering/mermaid.md)' },
  { match: /^lib\/plugins\/function-plot\//, why: 'function-plot writes some trace paint as inline styles; only !important beats them (function-plot.styles.css header)' },
  { match: /\/vendor\//, why: 'third-party files copied verbatim (KaTeX, Font Awesome); we do not edit vendored code' },
];
const FINISH_LEGACY = 'legacy force against the chart finish, retired by the slot model, slices S4 onward (css-architecture §4.1, §9)';
const UNPROVEN = 'legacy, never shown to be the only option: remove it, or justify it with evidence and move it to IMPORTANT_EXEMPT';
const IMPORTANT_BUDGET = {
  'lib/plugins/chart-family/chart-family.styles.generated.css': { n: 558, why: FINISH_LEGACY },
  'themes/a11y-base/a11y-base.css': { n: 53, why: `${FINISH_LEGACY}: its textures must beat the finish's paint` },
  'lib/base/base.print-textures.css': { n: 50, why: `${FINISH_LEGACY}: print textures must beat the finish's paint` },
  'lib/base/base.focus.css': { n: 5, why: `${FINISH_LEGACY}: the Guide's focus ring must beat the finish's stroke (#2905)` },
  'lib/base/base.modifiers.css': { n: 11, why: UNPROVEN },
  'lib/base/base.fluid-view.css': { n: 7, why: UNPROVEN },
  'lib/plugins/chart-family/chart-family.styles.css': { n: 4, why: UNPROVEN },
  'lib/components/imagery/image/image.styles.css': { n: 1, why: UNPROVEN },
  'lib/plugins/callout/callout.styles.css': { n: 1, why: "overrides the Mermaid plugin's own `!important` legend ink (callout.styles.css, the note above it); only !important beats !important" },
};

/**
 * `!important` declarations in one CSS source. One pass that knows comments and quoted strings, so neither a
 * comment that mentions it nor a `/*` inside a string (`content:"/*"`) changes the count. PURE.
 */
function countImportant(css) {
  let n = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? css.length : end + 1;
    } else if (c === '"' || c === "'") {
      for (i++; i < css.length && css[i] !== c; i++) if (css[i] === '\\') i++;
    } else if (c === '!') {
      const m = /^!\s*important\b/i.exec(css.slice(i, i + 40));
      if (m) n++;
    }
  }
  return n;
}

function checkImportantBudget(errors) {
  const over = [];
  const slack = [];
  const seen = new Set();
  // Engine CSS and the themes: an accessibility palette is a layer too (#36 bar 2).
  for (const file of [...listCssFiles(LIB_DIR), ...listCssFiles(THEMES_DIR)]) {
    const rel = relPosix(ROOT, file);
    if (IMPORTANT_EXEMPT.some((e) => e.match.test(rel))) continue;
    const n = countImportant(readCssSource(file));
    const budget = IMPORTANT_BUDGET[rel]?.n ?? 0;
    if (rel in IMPORTANT_BUDGET) seen.add(rel);
    if (n > budget) over.push(`${rel} (${n}, budget ${budget})`);
    else if (n < budget) slack.push(`${rel} (${n}, budget ${budget})`);
  }
  if (over.length) {
    errors.push(
      `internal \`!important\` over budget (HARD RULE #36): ${over.join(', ')}. Precedence comes from structure: ` +
      'a layer sets its own named slot and one placing rule reads a var() fallback chain ' +
      '(engineering/decisions/2026-12-05-css-architecture.md §4.1). `!important` needs evidence that it is the only ' +
      'viable option, written beside it in IMPORTANT_EXEMPT or IMPORTANT_BUDGET (tools/check-ownership.js), and the ' +
      "owner's word in the PR.",
    );
  }
  if (slack.length) {
    errors.push(
      `internal \`!important\` fell below budget (HARD RULE #36, a ratchet): ${slack.join(', ')}. ` +
      'Lower the IMPORTANT_BUDGET entry in tools/check-ownership.js to the new count (delete it at 0), so it cannot creep back.',
    );
  }
  for (const [rel, entry] of Object.entries(IMPORTANT_BUDGET)) {
    if (!entry?.why || entry.why.trim().length < 20) errors.push(`IMPORTANT_BUDGET entry ${rel} carries no reason (HARD RULE #36): write why its !important is the only option, or remove it.`);
  }
  for (const e of IMPORTANT_EXEMPT) {
    if (!e.why || e.why.trim().length < 20) errors.push(`IMPORTANT_EXEMPT entry ${e.match} carries no reason (HARD RULE #36): write the evidence that !important is the only option there.`);
  }
  for (const rel of Object.keys(IMPORTANT_BUDGET)) {
    if (!seen.has(rel)) errors.push(`stale IMPORTANT_BUDGET entry in tools/check-ownership.js: ${rel} no longer exists (HARD RULE #36). Remove it.`);
  }
}

// ─── One reading size (typography.md §7, "One reading size") ──────────────────
// THE RULE: every component's reading text — rows, card bodies, table cells, captions —
// reads at `--fs-body`, and the venue scales that one role. Record:
// engineering/decisions/2026-09-29-one-reading-size-per-venue.md.
//
// WHY A GATE. The audit that proves it (`npm run audit:reading-size`) renders every
// component at four venues, takes minutes and is on demand. Before the one-size change,
// components picked `--fs-message` for list rows and `--fs-body-compact` for tables, and
// nothing noticed three reading sizes on one slide. A new rule reaching for either role
// is how that comes back, so a static count catches it at `build:check`.
//
// WHAT IS COUNTED: every `var(--fs-message` and `var(--fs-body-compact` in engine CSS
// under lib/ (a `font-size`, a `font` shorthand or a custom property aliasing the role),
// comments stripped, `*.tokens.css` excluded (token files declare the roles; a component
// tokens file aliasing one, `--x: var(--fs-message)`, would slip past, and none does today).
// Those two roles are legitimate for display
// text, lead lines, chart keys, labels, code and support lines (the note's §4 exceptions
// E1–E7), so each file's count is sanctioned WITH that reason. The gate fails both ways:
// a count above its sanction (a new use to justify) and a count below it (a stale entry).
const SANCTIONED_READING_ROLE = [
  { file: 'lib/base/base.modifiers.css', role: 'message', count: 1, why: 'the eyebrow/subtitle line under a heading (label chrome, not reading text)' },
  { file: 'lib/base/base.modifiers.css', role: 'body-compact', count: 4, why: 'the note a split page carries under its cards (E7 support line)' },
  { file: 'lib/forms/cell/pane/pane.css', role: 'body-compact', count: 1, why: 'the subtitle line under a pane title (label chrome, like a slide subtitle)' },
  { file: 'lib/components/anchor/closing/closing.styles.css', role: 'message', count: 2, why: 'E1 display component' },
  { file: 'lib/components/anchor/divider/divider.styles.css', role: 'message', count: 1, why: 'E1 display component' },
  { file: 'lib/components/anchor/title/title.styles.css', role: 'message', count: 1, why: 'E1 display component' },
  { file: 'lib/components/anchor/topic/topic.styles.css', role: 'message', count: 2, why: 'E1 display component (lead line; `topic fact` headline)' },
  { file: 'lib/components/anchor/topic/topic.styles.css', role: 'body-compact', count: 1, why: 'E1 display component: a tile track past six tiles steps its labels down' },
  { file: 'lib/plugins/chart-family/kinds/flowchart/flowchart.styles.css', role: 'body-compact', count: 1, why: 'E4 chart text' },
  { file: 'lib/plugins/chart-family/kinds/journey/journey.styles.css', role: 'body-compact', count: 3, why: 'E4 chart keys (legends)' },
  { file: 'lib/plugins/chart-family/kinds/matrix-grid/matrix-grid.styles.css', role: 'body-compact', count: 3, why: 'E4 chart text (grid cells are a chart, not a table)' },
  { file: 'lib/plugins/chart-family/kinds/roadmap/roadmap.styles.css', role: 'body-compact', count: 1, why: 'E4 chart key (the legend)' },
  { file: 'lib/plugins/chart-family/kinds/timeline-list/timeline-list.styles.css', role: 'body-compact', count: 1, why: 'E7 support line (a milestone\'s description under its --fs-body title)' },
  { file: 'lib/components/code/code/code.styles.css', role: 'body-compact', count: 1, why: 'code keeps --fs-body-compact: a code line cannot wrap (owner, 2026-09-29)' },
  { file: 'lib/plugins/code/code.styles.css', role: 'body-compact', count: 1, why: 'the code panel every fence sits on reads at the code layout\'s own step: a code line cannot wrap (owner, 2026-09-29), and a block should read the same size on any slide (code-plugin note §5)' },
  { file: 'lib/components/code/compare-code/compare-code.styles.css', role: 'body-compact', count: 2, why: 'code keeps --fs-body-compact (owner, 2026-09-29)' },
  { file: 'lib/components/comparison/pricing/pricing.styles.css', role: 'message', count: 1, why: 'the tier name, a card title (features read at --fs-body)' },
  { file: 'lib/components/comparison/table/table.styles.css', role: 'body-compact', count: 1, why: 'the field label in a table split into cards (label chrome)' },
  { file: 'lib/components/connect/_qr-card/qr-general.css', role: 'body-compact', count: 1, why: 'E6 fixed card (a QR caption)' },
  { file: 'lib/components/connect/contact/contact.styles.css', role: 'body-compact', count: 1, why: 'E6 fixed card' },
  { file: 'lib/components/imagery/image/image.styles.css', role: 'message', count: 1, why: 'E2 display register (`image statement`)' },
  { file: 'lib/components/imagery/scene/scene.styles.css', role: 'message', count: 2, why: 'E3 one lead caption; the live-preview play control' },
  { file: 'lib/components/imagery/video/video.styles.css', role: 'message', count: 1, why: 'E3 one lead line (`video companion`)' },
  { file: 'lib/components/inventory/agenda/agenda.styles.css', role: 'body-compact', count: 1, why: 'the time chip beside an agenda row (label chrome)' },
  { file: 'lib/components/inventory/inventory/inventory.styles.css', role: 'message', count: 5, why: 'E3 one lead line: the callout band and pull line of each variant' },
  { file: 'lib/components/inventory/list-tabular/list-tabular.styles.css', role: 'body-compact', count: 1, why: 'the `metric` pill (label chrome)' },
  { file: 'lib/components/inventory/list/list.styles.css', role: 'body-compact', count: 1, why: 'E7 support line (a row\'s detail line)' },
  { file: 'lib/components/inventory/q-and-a/q-and-a.styles.css', role: 'message', count: 1, why: 'E2 display register (`q-and-a solo`)' },
  { file: 'lib/components/inventory/team-profile/team-profile.styles.css', role: 'body-compact', count: 1, why: 'the lead person\'s role line (E7 support line)' },
  { file: 'lib/components/legal/obligation-matrix/obligation-matrix.styles.css', role: 'body-compact', count: 1, why: 'E5 label board' },
  { file: 'lib/components/legal/policy-recommendation/policy-recommendation.styles.css', role: 'message', count: 2, why: 'E3 one lead line: the impact line and the quote' },
  { file: 'lib/components/statement/big-number/big-number.styles.css', role: 'message', count: 1, why: 'E1 display component' },
  { file: 'lib/components/statement/content/content.styles.css', role: 'body-compact', count: 1, why: 'E7 support line (sub-bullets)' },
  { file: 'lib/components/statement/premise/premise.styles.css', role: 'message', count: 1, why: 'E3 one lead line (the premise lead)' },
  { file: 'lib/components/statement/quote/quote.styles.css', role: 'message', count: 1, why: 'E1 display component' },
  { file: 'lib/components/statement/split-panel/split-panel.styles.css', role: 'message', count: 3, why: 'E3 one lead line: the claim, its pull-quote cite and proof lead' },
  { file: 'lib/components/statement/split-panel/split-panel.styles.css', role: 'body-compact', count: 1, why: 'E7 support line (`proof` / `capstone` supporting lines)' },
];
const READING_ROLES = ['message', 'body-compact'];

/** `{ message, 'body-compact' }` use counts in one stylesheet, comments stripped. */
function readingRoleCountsIn(css) {
  const bare = stripComments(css);
  const out = {};
  for (const r of READING_ROLES) {
    const n = (bare.match(new RegExp(`var\\(\\s*--fs-${r}(?![\\w-])`, 'g')) || []).length;
    if (n) out[r] = n;
  }
  return out;
}

/** Errors for `counts` (`[{ file, role, n }]`) judged against `sanctions`. */
function readingRoleFindings(counts, sanctions) {
  const errors = [];
  const key = (f, r) => `${f}\u0000${r}`;
  const have = new Map(counts.map((c) => [key(c.file, c.role), c.n]));
  const allowed = new Map(sanctions.map((s) => [key(s.file, s.role), s]));
  for (const c of counts) {
    const s = allowed.get(key(c.file, c.role));
    if (!s || c.n > s.count) {
      errors.push(
        `${c.file} sets text in \`--fs-${c.role}\` ${c.n} time(s), ${s ? `${s.count} sanctioned` : 'none sanctioned'}. ` +
        'Reading text reads at `--fs-body`, the one reading size (typography.md §7). If this is display text, a ' +
        'lead line, a chart key, a label, code or a support line, add or raise its SANCTIONED_READING_ROLE entry ' +
        'in tools/check-ownership.js with the exception it falls under (the decision note\'s §4).',
      );
    }
  }
  for (const s of sanctions) {
    const n = have.get(key(s.file, s.role)) || 0;
    if (n < s.count) {
      errors.push(
        `stale reading-role sanction in tools/check-ownership.js — ${s.file} uses \`--fs-${s.role}\` ${n} time(s), ` +
        `${s.count} sanctioned. Lower or remove the SANCTIONED_READING_ROLE entry so the allowlist stays honest.`,
      );
    }
  }
  return errors;
}

function checkReadingRole(errors) {
  const counts = [];
  for (const file of listCssFiles(LIB_DIR)) {
    if (file.endsWith('.tokens.css')) continue;
    const rel = relPosix(ROOT, file);
    for (const [role, n] of Object.entries(readingRoleCountsIn(readCssSource(file)))) counts.push({ file: rel, role, n });
  }
  errors.push(...readingRoleFindings(counts, SANCTIONED_READING_ROLE));
}

// ─── No hand-rolled pill (pills plugin note, engineering/decisions/2026-10-17-pills-plugin.md §4.4) ──
// THE RULE: the pills plugin owns the pill's rendering AND styling, so no stylesheet outside
// `lib/plugins/pills/` reads a `--pill-*` or `--lat-pill-*` token. A component that wants a pill
// authors one (`{…}` in backticks) and passes color/size/case through the `--lat-pill-*` interface
// properties the plugin documents; reading the plugin's own tokens is how a second pill got
// painted by hand fifteen times. Token FILES (`*.tokens.css`, where `--pill-*` is defined) and
// generated CSS (its source is counted) are exempt.
//
// WHAT IS COUNTED: every `var(--pill-…)` / `var(--lat-pill-…)` per stylesheet under lib/,
// comments stripped. The allowlist is the measured starting point and only shrinks: each entry
// names why the read still exists, and the commit that removes the site lowers or deletes it.
// The gate fails both ways, like the reading-role gate: a count above its entry (a new hand-rolled
// read) and an entry above its count (stale).
// Empty since the checks migration (engineering/decisions/2026-10-18-checks.md §17): verdict-grid's
// `.badge` and obligation-matrix's `.pills` were the last two hand-rolled pills, and both now
// ask the pill plugin for a pill holding a check.
const SANCTIONED_PILL_READS = [
  {
    file: 'lib/components/legal/statute-stack/statute-stack.styles.css',
    count: 1,
    // The header's line box must be exactly one pill tall, or a floated status pill sits off the
    // label's center (measured 1.5px high on a 16:9 card; 0.23px under the old flex row). The
    // height is the plugin's own `1em + 2 * --pill-pad-y + 2px`; copying 0.3em instead would drift
    // silently the day the plugin's padding changes. A read, never a write: the plugin still
    // draws the pill.
    why: 'statute-stack header line box = one pill height, so a floated pill shares the label center',
  },
];

/** `var(--pill-*)` / `var(--lat-pill-*)` reads in one stylesheet, comments stripped. */
function pillReadsIn(css) {
  return (stripComments(css).match(/var\(\s*--(?:lat-)?pill-[a-z0-9-]+/g) || []).length;
}

/** Errors for `counts` (`[{ file, n }]`) judged against `sanctions`. */
function handRolledPillFindings(counts, sanctions) {
  const errors = [];
  const have = new Map(counts.map((c) => [c.file, c.n]));
  const allowed = new Map(sanctions.map((s) => [s.file, s]));
  for (const c of counts) {
    const s = allowed.get(c.file);
    if (!s || c.n > s.count) {
      errors.push(
        `${c.file} reads a \`--pill-*\` token ${c.n} time(s), ${s ? `${s.count} sanctioned` : 'none sanctioned'}. ` +
        'The pills plugin owns the pill: author `{…}` in backticks and pass color/size/case through ' +
        '`--lat-pill-edge` / `-bg` / `-ink` / `-scale`. If a read is provably needed, add or raise its ' +
        'SANCTIONED_PILL_READS entry in tools/check-ownership.js with the reason.',
      );
    }
  }
  for (const s of sanctions) {
    const n = have.get(s.file) || 0;
    if (n < s.count) {
      errors.push(
        `stale pill-read sanction in tools/check-ownership.js — ${s.file} reads a \`--pill-*\` token ${n} time(s), ` +
        `${s.count} sanctioned. Lower or remove the SANCTIONED_PILL_READS entry so the allowlist stays honest.`,
      );
    }
  }
  return errors;
}

function checkHandRolledPills(errors) {
  const counts = [];
  for (const file of listCssFiles(LIB_DIR)) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (rel.startsWith('lib/plugins/pills/') || rel.endsWith('.tokens.css') || rel.endsWith('.generated.css')) continue;
    const n = pillReadsIn(readCssSource(file));
    if (n) counts.push({ file: rel, n });
  }
  errors.push(...handRolledPillFindings(counts, SANCTIONED_PILL_READS));
}

// ─── One type size per deck (typography.md §7, "One size across modifiers") ──
// THE RULE: a type role's size is set by the deck's venue, and no per-slide class changes
// it. Spacing, chrome and color may change per slide; the size of `--fs-body`, `--fs-h2`
// and the rest may not. Record: engineering/decisions/2026-09-25-font-scale-fit.md,
// Amendment 2026-09-27 (P2).
//
// WHY A GATE. A venue renders every slide of a deck at one fixed scale (the automatic
// step-down was retired on 2026-09-27), and the owner's direction is that type size never
// differs from slide to slide. A modifier that sets its own font size breaks that from the other side: a
// `compact` q-and-a slide dropped its questions from `--fs-message` to `--fs-body` and its
// answers to `--fs-body-compact`, so that one slide read smaller than its neighbors, which
// is the per-slide shrink the fixed venue size exists to prevent. Nothing caught it; a grep does.
//
// TWO ARMS, and what each deliberately leaves alone:
//
//   A. A TYPE-ROLE TOKEN (`--fs-*`, and `--venue-meta-lift`, the label lift) is declared
//      only on `:root` / `section` in a `*.tokens.css` file or by a venue / scale rung rule
//      (`section.venue-*`, `section.scale-*`) — the classes whose whole job is the size. Any
//      other rule that redeclares one changes a role's size on the slides it matches.
//      THE ONE CARVE-OUT, stated rather than hidden: a rung is the explicit magnitude ask,
//      and an author CAN put it on one slide (`_class: scale-xl` is a documented spot
//      directive, typography.md §7), which then differs in size from its neighbors. That is
//      the case the owner ruled on: a `lint:deck` warning rather than a gate
//      (lint-core `spot-scale`), so this gate exempts every rung.
//
//   B. A CROSS-COMPONENT MODIFIER (a token in a MODIFIER_GROUPS group other than `aliases`,
//      which rename component variants) never sets a type size — `font-size`, the `font`
//      shorthand, or a custom property named as a size or aliasing a role — on a slide's
//      content. It composes with every component, so a size it set would be a per-slide
//      shrink wherever it is used. A rule on the modifier that is also that component's OWN
//      declared variant is a layout choice (`divider.light`), not this. Pseudo-elements are
//      chrome (the state stamps, a drawn mark) and are left alone, as are classes inside
//      `:not()`, which exclude rather than apply.
//
// NOT covered: a COMPONENT'S OWN variant assigning its elements to type roles
// (`list.principles` sets its rows in `--fs-emphasis`). That is a different layout of the
// component, and the role it picks still has one size per deck. The dense-cell step
// (`--fs-body-compact` in tables and ledgers) is a role, not a modifier, for the same reason.
//
// KNOWN LIMITS (none present in lib/ or themes/ when this landed): a modifier applied to a
// descendant rather than the rule's subject (`section.x .compact p`), `transform: scale()`, a
// size alias written as a calc or with a fallback (`calc(var(--fs-body) * .8)`). Native CSS
// nesting is not a limit: a nested source (build-css.js NESTED_SOURCES) is read flat, through
// readCssSource.
//
// Budget 0, and SANCTIONED_TYPE_SIZE_MODIFIERS for the provably size-neutral: each entry
// carries its reason, and a stale one fails, as #20 / #22 / #26 do.
const TYPE_SIZE_MODIFIER_BUDGET = 0;
// Matched by file + modifier; `count` is how many declarations the entry covers, and a count
// that no longer matches exactly (fewer OR more) fails, so the list cannot rot or quietly grow.
const SANCTIONED_TYPE_SIZE_MODIFIERS = [
  {
    file: 'lib/plugins/chart-family/kinds/kanban/kanban.styles.css',
    modifier: 'dark',
    count: 1,
    why: 'Size-neutral. `:is(section.kanban, figure.kanban).dark .kanban-size` shares one rule with the bare `.kanban-size` selector, so the chip is `--fs-meta` on both canvases; the arm exists only to outrank an earlier dark treatment of the chip.',
  },
  {
    file: 'lib/base/base.sketch.css',
    modifier: 'sketch',
    count: 1,
    why: 'Size-neutral, and a deck-wide drawing. `section:is(.sketch, .sketch-headings).split-panel .panel-right :is(p, li, strong)` holds --fs-body, the size split-panel.styles.css already gives those right-panel lines (:145, :147, :197), so it changes no size; it outranks the hand face\'s own sizing. The gate sees it since `sketch` joined MODIFIER_GROUPS through lib/base/base.manifest.json (the `drawing` group, W5 of 2026-11-19-deterministic-authoring-audit.md).',
  },
  {
    file: 'lib/base/base.sketch.css',
    modifier: 'sketch-headings',
    count: 1,
    why: 'The same rule as the `sketch` entry above: since Q5 (2026-11-28) `drawing: sketch-headings` stamps one class, so every sketch rule names both classes, and the gate sees the second one.',
  },
];

/** Every style rule in a stylesheet as { selector, decls: [{ prop, value }] }. Quote- and
 * paren-aware, so a `{` inside `content: "{"` or `:is(...)` does not open a block. Rules
 * inside @media / @supports are included; @keyframes and @font-face bodies are not. */
function styleRulesWithDecls(css) {
  const clean = stripComments(css);
  const rules = [];
  const stack = [];
  let buf = '';
  let paren = 0;
  let quote = null;
  let body = null;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quote) {
      if (ch === '\\') { buf += ch + (clean[i + 1] || ''); i++; continue; }
      if (ch === quote) quote = null;
      buf += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; buf += ch; continue; }
    if (ch === '(') paren++;
    else if (ch === ')') paren--;
    if (paren > 0) { buf += ch; continue; }
    if (ch === '{') {
      const prelude = buf.trim();
      buf = '';
      if (prelude.startsWith('@')) {
        const name = prelude.slice(1).split(/[\s({]/)[0].toLowerCase();
        stack.push(name === 'keyframes' || name === 'font-face' ? 'atSkip' : 'atNest');
      } else {
        stack.push('rule');
        body = stack.includes('atSkip') ? null : { selector: prelude, decls: [] };
      }
    } else if (ch === '}') {
      const kind = stack.pop();
      if (kind === 'rule' && body) {
        for (const d of splitDecls(buf)) body.decls.push(d);
        rules.push(body);
      }
      body = null;
      buf = '';
    } else if (ch === ';' && stack[stack.length - 1] !== 'rule') {
      buf = '';
    } else {
      buf += ch;
    }
  }
  return rules;
}

function splitDecls(text) {
  const out = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  const push = () => {
    const i = cur.indexOf(':');
    if (i > 0) out.push({ prop: cur.slice(0, i).trim().toLowerCase(), value: cur.slice(i + 1).trim() });
    cur = '';
  };
  for (const ch of text) {
    if (quote) { if (ch === quote) quote = null; cur += ch; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ';' && depth === 0) { push(); continue; }
    cur += ch;
  }
  if (cur.trim()) push();
  return out;
}

/** The classes a selector APPLIES in its first compound (the element the rule is keyed on,
 * normally the section), counting `:is()` / `:where()` arms and skipping `:not()`. */
function subjectClasses(selector) {
  // The first compound ends at the first top-level combinator.
  let depth = 0;
  let end = selector.length;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (depth === 0 && /[\s>+~]/.test(ch)) { end = i; break; }
  }
  let compound = selector.slice(0, end);
  // Drop every :not(...) — paren-aware — so an excluded class is never read as applied.
  for (let at = compound.indexOf(':not('); at >= 0; at = compound.indexOf(':not(')) {
    let d = 0;
    let j = at + 4;
    for (; j < compound.length; j++) {
      if (compound[j] === '(') d++;
      else if (compound[j] === ')' && --d === 0) break;
    }
    compound = compound.slice(0, at) + compound.slice(j + 1);
  }
  return [...compound.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
}

const TYPE_ROLE_TOKEN = /^--(fs-[a-z0-9-]+|venue-meta-lift|venue-compact-lift)$/;
// A rung is `section.venue-*` / `section.scale-*`, and (handheld venues, fit-everywhere-model.md §18)
// a venue rung narrowed to shape families, `section.venue-x:where([data-family="…"], …)`, or a
// family's DEFAULT venue, `section:where([data-family="…"]):not(.venue-…, …)`, which applies only
// where the slide names no venue. The family part is in :where() so it adds no weight; nothing
// else may follow it, so a rung cannot smuggle in a component or a modifier. The default's :not()
// may also name `.chart-frame` and then `.keeps-laptop`, and only those: a chart keeps laptop until
// charts reflow for a phone (owner, 2026-11-13; fit-everywhere-model.md §21), and so do code and math
// slides (owner, 2026-11-16, §25; lib/core/resolve-venue.js `laptopKeepingToken`). Excluding a class
// only narrows where the default applies, so it cannot raise any slide's size.
const FAMILY_WHERE = String.raw`:where\(\[data-family="[a-z]+"\](?:,\s*\[data-family="[a-z]+"\])*\)`;
const RUNG_RULE = new RegExp(String.raw`^section(?:\.(?:venue|scale)-[a-z0-9]+(?:${FAMILY_WHERE})?|${FAMILY_WHERE}:not\(\.venue-[a-z0-9]+(?:,\s*\.venue-[a-z0-9]+)*(?:,\s*\.chart-frame)?(?:,\s*\.keeps-laptop)?\))$`);
const isPseudoElement = (sel) => /::?(before|after|marker|placeholder)\b/.test(sel);

/** The type-size context the gate reads: component names, each component's own variant
 * tokens, and the cross-component modifier tokens. */
function typeSizeContext() {
  const manifests = loadAll();
  return {
    components: new Set(manifests.map((m) => m.name)),
    ownVariants: new Map(manifests.map((m) => [m.name, new Set((m.variants || []).flatMap((v) => String(v).split(/\s+/)))])),
    crossComponent: new Set(MODIFIER_GROUPS.filter((g) => g.name !== 'aliases').flatMap((g) => g.tokens)),
  };
}

/** The per-slide type-size changes in one stylesheet. Pure (css in, offenses out), so the
 * two arms are unit-tested on fixtures (test/unit/tools/type-size-modifiers.test.js). */
function typeSizeOffensesIn(css, rel, ctx) {
  const { components, ownVariants, crossComponent } = ctx;
  const isTokens = rel.endsWith('.tokens.css');
  const offenses = [];
  for (const rule of styleRulesWithDecls(css)) {
    for (const selector of splitTopLevel(rule.selector)) {
      const classes = subjectClasses(selector);
      const comps = classes.filter((c) => components.has(c));
      for (const { prop, value } of rule.decls) {
        if (TYPE_ROLE_TOKEN.test(prop)) {
          if ((isTokens && !classes.length) || RUNG_RULE.test(selector.trim())) continue;
          offenses.push({ arm: 'A', file: rel, selector, modifier: null, decl: `${prop}: ${value}` });
          continue;
        }
        // A custom property is a size when it is NAMED as one (`--list-row-fs`) or is a bare
        // alias of a role (`--qa-index: var(--fs-body)`). A spacing calc that merely reads a
        // role (`--footer-reserve: calc(... + var(--fs-meta) + ...)`) is spacing.
        const sizes = prop === 'font-size' || prop === 'font' || prop === 'zoom' || prop === 'scale'
          || (prop.startsWith('--') && (/-fs$|-font-size$/.test(prop) || /^var\(\s*--fs-[a-z0-9-]+\s*\)$/.test(value)));
        if (!sizes || isPseudoElement(selector)) continue;
        for (const mod of classes.filter((c) => crossComponent.has(c) && !components.has(c))) {
          if (comps.some((c) => ownVariants.get(c)?.has(mod))) continue;
          offenses.push({ arm: 'B', file: rel, selector, modifier: mod, decl: `${prop}: ${value}` });
        }
      }
    }
  }
  return offenses;
}

function typeSizeModifierOffenses() {
  const ctx = typeSizeContext();
  const offenses = [];
  for (const file of [...listCssFiles(LIB_DIR), ...listCssFiles(THEMES_DIR)]) {
    offenses.push(...typeSizeOffensesIn(readCssSource(file), relPosix(ROOT, file), ctx));
  }
  return offenses;
}

/** Consume sanctions against offenses: `remaining` is what no sanction covers, `stale` every
 * sanction whose count no longer matches exactly. Keyed on file + modifier, not selector, so
 * swapping one sanctioned declaration for another in the same file keeps the count — review
 * catches that; the count catches growth and removal. */
function applyTypeSizeSanctions(offenses, sanctions) {
  const remaining = [...offenses];
  const stale = [];
  for (const s of sanctions) {
    const hits = remaining.filter((o) => o.file === s.file && o.modifier === s.modifier);
    if (hits.length !== s.count) stale.push({ ...s, found: hits.length });
    for (const h of hits) remaining.splice(remaining.indexOf(h), 1);
  }
  return { remaining, stale };
}

function checkTypeSizeModifiers(errors) {
  const { remaining, stale } = applyTypeSizeSanctions(typeSizeModifierOffenses(), SANCTIONED_TYPE_SIZE_MODIFIERS);
  if (remaining.length > TYPE_SIZE_MODIFIER_BUDGET) {
    const list = remaining.slice(0, 6).map((o) => `${o.file}: \`${o.selector.replace(/\s+/g, ' ')}\` sets \`${o.decl}\`${o.modifier ? ` under \`${o.modifier}\`` : ''}`).join('; ');
    errors.push(
      `${remaining.length} per-slide type-size change(s) in engine CSS — one type size per deck ` +
      '(engineering/typography.md §7): a modifier may change spacing, chrome and color, never a type role\'s size, ' +
      'and a role token is declared only in a *.tokens.css file or a venue / scale rung. Change the spacing instead, ' +
      `or, if the rule is provably size-neutral, add it to SANCTIONED_TYPE_SIZE_MODIFIERS with its reason. Offending: ${list}.`,
    );
  }
  for (const s of stale) {
    errors.push(
      `type-size sanction out of date in tools/check-ownership.js — \`${s.modifier}\` in ${s.file} covers ${s.count} ` +
      `declaration(s) and ${s.found} match now. Update the count if the change is deliberate, or remove the ` +
      'SANCTIONED_TYPE_SIZE_MODIFIERS entry once the size change is gone, so the allowlist stays honest.',
    );
  }
}

// ─── Stage-inset ownership (Forms inset rule, design/forms.md §6.1, #1598) ──
// THE RULE: the stage owns the outer inset; a body owns only the spacing between
// its own elements. HARD RULE #20 already fixes WHAT to space with (`padding` and
// `gap`, never `margin`); this fixes WHICH BOX the outer inset belongs to.
//
// WHAT THIS GATE CATCHES, and why it is a grep and not a render. A body re-derives
// the frame inset in a shape that reads as SIZING: it takes the container's own
// width in container units and subtracts a spacing token —
// `width: calc(100cqi - 2 * var(--sp-2xl))`. That is not a width, it is an inset
// wearing a width's clothes, and it is invisible as a defect because the box it
// produces looks deliberate: the chart is centered, it is inside the frame, and
// nothing overflows. It cost 128px per side on every chart (frame + calc + the
// body's own padding = 192 against prose's 64) and 64px on every diagram, for
// years, and #680 costed the chart's inline debt at HALF the real number because
// the calc reads as sizing rather than as spacing.
//
// It is measurable — a rendered body's border box should equal its stage's content
// box — and `tools/check-chart-fit.js` DOES assert exactly that on a real render at
// three sizes. This gate is the cheap half of the pair: it runs browser-free inside
// `build:check`, on EVERY component (not just the charts a fixture happens to
// cover), and it fires the moment the shape is typed rather than after a 3-render
// sweep somebody has to remember to run.
//
// TWO CHECKS, because the defect has two natural spellings and they need different
// scopes:
//
//   (a) REPO-WIDE — a container-unit SUBTRACTION on a sizing property. There is no
//       legitimate reason to compute "my container's width, less some spacing"
//       inside a frame whose inset is already `--frame-x`; the container-unit
//       basis is what makes it an inset rather than a size.
//
//   (b) BODY SHEETS ONLY — `padding` (or a `padding-*` longhand) on a rule whose
//       subject is a known BODY element: `.chart-body`, a drawn plugin figure
//       (`[data-lattice-figure]`, or the Mermaid plugin's own `.mermaid` / `.mermaid-svg`).
//       This is the easiest wrong move of all — "inset the chart a bit more" is
//       spelled `padding` by anyone who has not read design/forms.md §6.1 — and
//       (a) cannot see it, because a container-unit subtraction in `padding` is
//       spacing that says so and is the rule's OWN idiom. Two exits, both from the
//       rule's second clause rather than bolted on: a selector naming `.canvas`
//       (the chart's glass panel PAINTS a surface, so it earns an internal inset)
//       and a selector naming `figure` (the Read·Article projection is not a Form
//       — it re-hosts a body with no `.cell-stage` above it, so there is no stage
//       there to own anything).
//
// KNOWN HOLES, stated rather than implied. (a) cannot see a pre-evaluated fraction
// (`width: 90cqi` is the same defect with the arithmetic already done — and the
// comment this change deleted literally taught that spelling), and (b) only knows
// the three body classes named below. Both are covered by the RENDER assertion in
// check-chart-fit.js, which measures the box chain instead of reading the CSS.
// That is why the pair exists; neither half is sufficient alone.
//
// Budget 0 + a sanction list, failing BOTH ways like SANCTIONED_MARGINS: an
// unlisted offender fails, and a listed sanction that no longer matches fails too,
// so the allowlist cannot rot into a silent pass.
const SANCTIONED_STAGE_INSETS = [
  // This list was empty while check (b) ran on the inline axis only. Widening it
  // back to BOTH axes (the block pair's retirement — a body's block padding is not
  // a clip margin after all) brings back the one entry it briefly carried, and this
  // time the entry is correct rather than incidental: it is a seam, and a seam that
  // provably cannot be spelled any other way.
  {
    file: 'lib/plugins/mermaid/mermaid.styles.css',
    prop: 'padding-bottom',
    value: 'var(--sp-sm) (on `[data-lattice-figure]:has(+ .mermaid-error)`)',
    why: 'The gap between a failed diagram and the parser-error block beneath it. It '
      + 'cannot be a `margin-top` on the error block — HARD RULE #20, and that block is '
      + 'bordered and filled, so a margin there bleeds its fill and cannot be measured. It '
      + 'cannot be the container\'s `gap` either: the container is the stage, whose gap is '
      + 'one value shared by every seam in the column, so expressing it there moves other '
      + 'seams to fix this one. So it lands on the diagram container (which paints no '
      + 'background) as the previous sibling — spacing between two of the container\'s own '
      + 'children, which is the half of the rule a box IS allowed to own, wearing a '
      + 'padding\'s clothes only because the sibling it spaces cannot carry it.',
  },
];

// The body elements the Forms inset rule governs — the boxes that dock in a stage
// cell. Adding one here is how a newly-migrated component joins check (b). A drawn
// plugin figure is found by the host's MARKER, `[data-lattice-figure]` (plugin-system
// phase D), which is what engine CSS outside lib/plugins selects it by; the plugin's own
// output classes stay listed for its own stylesheet.
const INSET_BODY_SELECTORS = ['.chart-body', '.mermaid-svg', '.mermaid', '[data-lattice-figure]'];

/**
 * Blank out `var(--name)` references, keeping the parens balanced and the length
 * stable. Load-bearing: a token NAME contains hyphens, so a naive "is there a `-`
 * after 100cqi" test fires on the entirely legitimate
 * `calc(100cqi * var(--canvas-scale))`. Only an operator hyphen should count.
 */
function blankVarRefs(value) {
  return value.replace(/var\(\s*--[\w-]+/g, (m) => `var(${'x'.repeat(m.length - 4)}`);
}

// The INLINE-axis sizing properties, plus custom properties (a `--w:` holding the
// shape and a `width: var(--w)` reading it is the same defect, one indirection
// away). Deliberately NOT the block axis: `height: calc(100cqh - var(--masthead-h))`
// is an ordinary "fill the container minus a reserved band", which is not what this
// rule is about — the outer inset is an INLINE concern, and firing on the block axis
// would push legitimate code into the allowlist, which is how an allowlist rots.
const INLINE_SIZE_PROPS =
  /^(?:width|min-width|max-width|inline-size|min-inline-size|max-inline-size|flex-basis|--[\w-]+)$/;

/**
 * (a) A full-container basis, less a SPACING TOKEN, on an inline sizing property:
 * `calc(100cqi - 2 * var(--sp-2xl))` and its spellings. Three conjuncts, each one
 * narrowing a false-positive class the trio found:
 *   · basis `100cq[iw]` or `100%` — the whole of the container, not a fraction;
 *   · a subtraction inside a math function (`calc`/`min`/`max`/`clamp`);
 *   · the subtrahend names a SPACING token (`--sp-*`) or a FRAME token — which is
 *     what makes it an inset rather than arithmetic. `max-width: calc(100cqi - 2px)`
 *     is a hairline correction, not a re-derived frame inset, and must not fire.
 * The cost of that last conjunct is stated in the KNOWN HOLES note above: a
 * hard-coded `calc(100cqi - 128px)` escapes (a) and is left to the render assertion.
 */
function offendingStageInsets(css) {
  const out = [];
  // Declaration values only (after `:`, up to `;`/`}`), so a selector or an
  // at-rule preamble can never trip it.
  const DECL = /(^|[;{])\s*(--[\w-]+|[a-zA-Z-]+)\s*:\s*([^;{}]*)/g;
  // The WHOLE container, and the very next operator is a subtraction. Both halves
  // are load-bearing: `calc(100% / 3 - 2 * var(--sp-md) / 3)` is an N-up track
  // width (a FRACTION of the container, less its share of the gaps) and appears
  // legitimately in pricing and cards-grid — matching a bare `100%` anywhere in the
  // expression fired on all five of them.
  const BASIS = /(?:calc|min|max|clamp)\([^;]*(?:\b100cq(?:[iw]|min|max)\b|(?<![\d.])100%)\s*-\s/;
  const SPACING = /var\(\s*--(?:sp-|frame-)/;
  let m = DECL.exec(css);
  while (m !== null) {
    const [, , prop, value] = m;
    // Only SIZING properties: a container-unit subtraction in `padding`/`gap`/
    // `translate` is spacing that says so, and is check (b)'s business, not (a)'s.
    if (INLINE_SIZE_PROPS.test(prop)) {
      // `var(--name)` refs are blanked first: a token NAME contains hyphens, so an
      // unguarded operator test fires on `calc(100cqi * var(--canvas-scale))`.
      // A DIVISION means a track width, not an inset: `calc((100% - 2 * var(--sp-lg))
      // / 3)` is math's 3-up column (the container, less its gaps, split three ways).
      // A re-derived frame inset never divides — it subtracts and stops.
      const probe = blankVarRefs(value);
      if (BASIS.test(probe) && SPACING.test(value) && !probe.includes('/')) {
        out.push({ prop, value: value.trim().replace(/\s+/g, ' ') });
      }
    }
    m = DECL.exec(css);
  }
  return out;
}

/**
 * (b) `padding` on a body element's own rule. Walks (selector, block) pairs so the
 * exits can key on the SELECTOR — `.canvas` (the body paints a panel there) and
 * `figure` (the Read·Article projection, which has no stage) — rather than on a
 * file path, which would exempt whole sheets instead of the cases that earn it.
 */
function offendingBodyPadding(css) {
  const out = [];
  const RULE = /([^{}]+)\{([^{}]*)\}/g;
  let m = RULE.exec(css);
  while (m !== null) {
    const selector = m[1].trim().replace(/\s+/g, ' ');
    const block = m[2];
    // The rule's SUBJECT (its last compound), not any ancestor in the selector:
    // `section.chart-frame .chart-body { padding }` offends, `.chart-body p {}`
    // does not — that padding belongs to the `p`. Functional pseudos are emptied
    // first so a class named only INSIDE one (`.mermaid:has(+ .mermaid-error)`)
    // does not read as the subject, and classes are compared WHOLE — substring
    // matching made `.mermaid` swallow `.mermaid-error`, a painted box that earns
    // its padding, and `.mermaid-error-detail` with it.
    let subject = selector.split(',')[0].trim();
    let prev;
    do { prev = subject; subject = subject.replace(/:(?:is|where|not|has)\([^()]*\)/g, ''); }
    while (subject !== prev);
    subject = subject.split(/[\s>+~]+/).filter(Boolean).pop() || '';
    const subjectClasses = new Set([...subject.matchAll(/\.([\w-]+)/g)].map((c) => c[1]));
    const subjectAttrs = new Set([...subject.matchAll(/\[([\w-]+)/g)].map((a) => a[1]));
    const subjectsBody = INSET_BODY_SELECTORS.some((sel) => (sel.startsWith('[')
      ? subjectAttrs.has(sel.slice(1, -1))
      : subjectClasses.has(sel.slice(1))));
    // `figure` the ELEMENT, not the word: `[data-lattice-figure]` names a body, not the projection.
    if (subjectsBody && !/\.canvas|(?<![\w-])figure(?![\w-])/.test(selector)) {
      for (const d of block.split(';')) {
        const [prop, ...rest] = d.split(':');
        const value = rest.join(':').trim();
        // BOTH AXES, as of the block pair's retirement. This used to be INLINE
        // only, on the reading that a body's BLOCK padding is a CLIP MARGIN — the
        // slack a chart paints into — because removing it clipped nine decks
        // (#1598 §7). That experiment MOVED the padding to the stage, which is a
        // different change with the opposite sign: the body is `flex: 1`, so its
        // border box is the stage either way, and moving the padding out collapses
        // the CLIP box onto the layout box while zeroing it grows the CONTENT box
        // and leaves the clip boundary where it was. Re-measured zeroed rather than
        // moved: `overflow:check` over all 268 decks came back identical to
        // baseline, and `check-chart-fit` went 3 clips to 1 — the padding was
        // CAUSING overflow on the bodies pinned to natural height, not absorbing it.
        // The exits are unchanged and are the whole of the exception: a body that
        // PAINTS a surface (`.canvas`) or has no stage to own anything (the
        // Read·Article `figure` projection) earns its own padding. See the
        // `--chart-panel-y` note in chart-family.styles.css.
        if (/^\s*padding(?:-(?:inline|block|top|right|bottom|left))?(?:-(?:start|end))?\s*$/.test(prop)
          && value && !/^0(?:px|em|rem|%)?$/.test(value)) {
          out.push({ prop: prop.trim(), value: `${value} (on \`${selector}\`)` });
        }
      }
    }
    m = RULE.exec(css);
  }
  return out;
}

function checkStageInsetOwnership(errors) {
  const offenses = [];
  for (const file of listCssFiles(LIB_DIR)) {
    const css = stripComments(readCssSource(file));
    const rel = relPosix(ROOT, file);
    for (const o of offendingStageInsets(css)) offenses.push({ file: rel, ...o });
    for (const o of offendingBodyPadding(css)) offenses.push({ file: rel, ...o });
  }
  // A sanction with no stated reason is a waiver, not a record — the error text and
  // design/forms.md §6.1 both promise "with its justification", so require it.
  for (const s of SANCTIONED_STAGE_INSETS) {
    if (!s.why?.trim()) {
      errors.push(
        `SANCTIONED_STAGE_INSETS entry for ${s.file} (${s.prop}) has no \`why\` — a sanction ` +
        'without a stated justification is a silent waiver. Add one or delete the entry.',
      );
    }
  }
  const remaining = [...offenses];
  const stale = [];
  for (const s of SANCTIONED_STAGE_INSETS) {
    const i = remaining.findIndex((o) => o.file === s.file && o.prop === s.prop && o.value === s.value);
    if (i === -1) stale.push(s);
    else remaining.splice(i, 1);
  }
  if (remaining.length) {
    const top = remaining.slice(0, 5).map((o) => `${o.file} (${o.prop}: ${o.value})`).join(', ');
    errors.push(
      `${remaining.length} container-width inset(s) in engine CSS (budget 0). ` +
      '`calc(100cq* − <spacing>)` on a sizing property is an OUTER INSET wearing a width\'s ' +
      'clothes: the frame already insets the body once via --frame-x, so this re-derives it a ' +
      'second time and the figure pays twice (design/forms.md §6.1 — the stage owns the outer ' +
      'inset, a body owns only the spacing between its own elements). Fill the box that already ' +
      'carries the inset (`width: 100%`) and put any component-specific inset on the STAGE CELL ' +
      `(\`section.<x> > .cell-stage { padding: … }\`). Offending: ${top}. If a container-width ` +
      'subtraction is provably the only answer, add it to SANCTIONED_STAGE_INSETS in ' +
      'tools/check-ownership.js with its justification.',
    );
  }
  for (const s of stale) {
    errors.push(
      `stale stage-inset sanction in tools/check-ownership.js — \`${s.value}\` in ${s.file} is no ` +
      'longer present. Remove the SANCTIONED_STAGE_INSETS entry so the allowlist stays honest.',
    );
  }
}

// ── The slide's DEPTH axis: every layering decision names a plane ─────────────────
// A slide is a small stack of named planes (`--z-canvas` … `--z-alarm`,
// base.tokens.css § depth axis), and this gate is what keeps the engine on them.
// Before the model, engine CSS ran on 50 hand-picked integers over an ad-hoc ladder
// (-1, 0, 1, 2, 3, 50, 100, 2147483000): a Tile whose manifest declared plane 1
// (atmosphere) sat at `z-index: -1` and painted UNDER the finish field it is defined
// to sit above, and `citation-card.styles.css` carries a comment recording the same
// bug found and patched independently. Two authors, two local fixes, no shared rule.
//
// WHAT THIS GATE CHECKS — the half of the model that is decidable from CSS text:
//
//   1. NO MAGIC INTEGERS. Any `z-index` outside the LOCAL BAND 0–9 must be a `--z-*`
//      token. The band is what an occupant's internals get (a rail behind a node is
//      `z-index: 1`); it is safe because the band sits BETWEEN `--z-atmosphere` (-1) and
//      `--z-chrome` (30) by arithmetic — NOT because anything isolates it. Anything reaching
//      beyond the band is claiming a slide-scale position and has to name which one.
//      (An earlier version of this note said the stage must not isolate because doing so made
//      the print path rasterize a hairline. That was a `pdftoppm` artifact, not a PDF fact —
//      see the decision note § The wash that was a rasterizer. Whether the stage should
//      isolate is now an open design question, not a settled prohibition.)
//
//   2. NO DECORATIVE OR PHANTOM TOKENS, both directions: a plane token nothing reads is
//      an error, and so is a `var(--z-…)` the scale does not define — the latter because
//      an undefined custom property makes the whole declaration invalid at compute time,
//      so the element silently falls back to `z-index: auto`. That is the flat behavior
//      the model exists to remove, wearing a token's clothes.
//
// AND WHAT IT DELIBERATELY DOES NOT CHECK: whether a given element sits on the RIGHT
// plane. That needs to know which elements are direct children of a `section`, and
// deciding that from CSS text alone does not work — the removed gate tried it, abandoned
// it at "38 candidates, nearly all false positives", and a rebuilt version here fired on
// `.state-chart-edges`, `.scene-control` and `.panel-eyebrow`, none of which is a section
// child. So that half is EMPIRICAL and lives in
// test/integration/invariants/slide-planes.test.js: render a corpus of decks, walk every
// real direct child of every section, and assert its computed z-index is a plane value.
// That asks the DOM instead of modeling it, and it needs no enumeration at all — the
// same division of labor the gate this replaced arrived at for its own derived check.
//
// WHAT REPLACED WHAT. This gate stands where `checkFinishChromeExclusions` did. That
// one kept base.finish.css's `:where(header, footer, img.deck-logo, …)` exclusion list
// honest — the list that stopped a blanket `position: relative` from dragging
// out-of-flow chrome into flow (2026-08-04-finish-stacking-displaces-frame-chrome.md).
// Planes deleted the blanket rule, so the list and its gate went with it.
//
// A PARTING LESSON FROM ITS REMOVAL, which is why check 1 strips comments first: that
// gate located its subject with `css.indexOf('section.finish > *:not(.backdrop, :where(')`
// on the RAW file. When the rule was deleted and quoted in the comment explaining the
// deletion, the gate found the quote, parsed the comment as its exclusion list, and
// passed — certifying a rule that no longer existed, which is precisely the outcome its
// own error message was written to prevent. A gate must not be able to read its own
// obituary as its subject. engineering/decisions/2026-08-12-slide-plane-model.md.

// Files whose z-index values are NOT slide layering and are out of scope:
//   · base.tokens.css — where the scale itself is defined.
//   · the fluid-view toggle reads `--z-viewer`, which is a DOCUMENT-level value, not a
//     slide plane; it is a token either way, so check 1 passes it without an exemption.
const Z_PLANE_TOKENS_FILE = path.join(LIB_DIR, 'base', 'base.tokens.css');
const Z_LOCAL_BAND_MAX = 9;


/** The `--z-*` plane tokens defined in base.tokens.css, in declaration order.
 *  The `@property` prelude is `--z-name {`, not `--z-name:`, so the descriptor block is
 *  invisible to this pattern by construction — that is what `registeredPlaneTokens()`
 *  below is for, and why the two are cross-checked. */
function definedPlaneTokens() {
  const css = stripComments(fs.readFileSync(Z_PLANE_TOKENS_FILE, 'utf8'));
  return [...css.matchAll(/(--z-[a-z0-9-]+)\s*:\s*(-?\d+)\s*;/g)].map((m) => ({ name: m[1], value: Number(m[2]) }));
}

/** The `--z-*` planes REGISTERED with `@property`, as {name, initial}. */
function registeredPlaneTokens() {
  const css = stripComments(fs.readFileSync(Z_PLANE_TOKENS_FILE, 'utf8'));
  const out = [];
  for (const m of css.matchAll(/@property\s+(--z-[a-z0-9-]+)\s*\{([^}]*)\}/g)) {
    const body = m[2];
    const initial = /initial-value\s*:\s*(-?\d+)/.exec(body);
    const syntax = /syntax\s*:\s*["']([^"']+)["']/.exec(body);
    const inherits = /inherits\s*:\s*(true|false)/.exec(body);
    out.push({
      name: m[1],
      initial: initial ? Number(initial[1]) : null,
      syntax: syntax ? syntax[1].trim() : null,
      inherits: inherits ? inherits[1] === 'true' : null,
    });
  }
  return out;
}

/**
 * Every `z-index` declaration in engine CSS, with its selector and whether it uses a
 * token. Comments are stripped FIRST — see the obituary note above.
 * Returns [{ file, selector, raw, token, value }].
 */
function collectZIndexDeclarations() {
  const out = [];
  for (const file of listCssFiles(LIB_DIR)) {
    const rel = relPosix(ROOT, file);
    const css = stripComments(readCssSource(file));
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = ruleRe.exec(css))) {
      const selector = m[1].trim().replace(/\s+/g, ' ');
      for (const d of m[2].matchAll(/(^|[;\s])z-index\s*:\s*([^;}]+)/g)) {
        const raw = d[2].trim().replace(/\s*!important$/, '');
        const token = /^var\(\s*(--z-[a-z0-9-]+)/.exec(raw);
        out.push({
          file: rel,
          selector,
          raw,
          token: token ? token[1] : null,
          value: /^-?\d+$/.test(raw) ? Number(raw) : null,
        });
      }
    }
  }
  return out;
}

function checkZPlanes(errors) {
  const tokens = definedPlaneTokens();
  const byName = new Map(tokens.map((t) => [t.name, t.value]));
  const decls = collectZIndexDeclarations().filter((d) => !d.file.endsWith('base.tokens.css'));

  // ── 1 · no magic integers outside the local band ─────────────────────────────────
  // UNREADABLE values are errors, not passes. `value` is null for anything that is not a
  // bare integer and `token` is null for anything that is not a `var(--z-*)`, so a value in
  // any third syntax — `calc(30 + 25)`, `var(--lift)`, a keyword — used to satisfy both
  // filters and sail through. That is not hypothetical: the adversarial pass landed
  // `z-index: var(--lift)` at 9999 and `z-index: calc(30 + 25)` (above --z-alarm) inside a
  // component and the gate reported zero errors. It matters more here than it would in a
  // model that isolates: containment in this engine is ARITHMETIC — the 0–9 band sits
  // between atmosphere and chrome and nothing isolates it — so this gate IS the containment,
  // and a gate that reads one syntax out of three is not one.
  for (const d of decls) {
    if (d.value !== null || d.token !== null) continue;
    errors.push(
      `${d.file}: \`${d.selector}\` declares \`z-index: ${d.raw}\`, which this gate cannot ` +
      'read. A slide-scale z-index must be a `--z-*` plane token and a local one must be a bare ' +
      `integer in 0–${Z_LOCAL_BAND_MAX}; a \`calc()\`, an indirect custom property, or a keyword ` +
      'is neither, so nothing can check where it lands. Write the plane, or the band.',
    );
  }

  const magic = decls.filter((d) => d.value !== null && (d.value < 0 || d.value > Z_LOCAL_BAND_MAX));
  for (const d of magic) {
    errors.push(
      `${d.file}: \`${d.selector}\` declares \`z-index: ${d.raw}\`. If this element renders ` +
      `INSIDE a component or a Tile, use the local band 0–${Z_LOCAL_BAND_MAX} — it already sits ` +
      'between `--z-atmosphere` and `--z-chrome`, so it needs no token and no isolation. Only an ' +
      'element that can be a DIRECT CHILD of `section` names a plane, with a `--z-*` token ' +
      '(base.tokens.css § depth axis) — reaching for one from inside a component is how the ' +
      'citation-card glyph ended up sunk behind an opaque canvas.',
    );
  }

  // ── 2 · no decorative tokens, and none pointing at a plane that does not exist ──
  const used = new Set(decls.map((d) => d.token).filter(Boolean));
  for (const t of tokens) {
    if (!used.has(t.name)) {
      errors.push(
        `stale plane token in lib/base/base.tokens.css — \`${t.name}\` is defined but no engine ` +
        'CSS reads it. A plane nothing paints on is a name pretending to be a model; remove it, ' +
        'or land the rule that uses it in the same change.',
      );
    }
  }
  // ── 3 · every plane is REGISTERED, and its fallback agrees with its declaration ──
  // `@property` is what stops a bad value silently becoming `z-index: auto`. It is also a
  // SECOND source of truth for every plane's number, and the two are written a dozen lines
  // apart. Nothing else in the toolchain reads the descriptor block: this function's own
  // `definedPlaneTokens()` regex cannot match `--z-name {`, and check-css-values.js skips
  // descriptor at-rules whole. So a typo in `syntax:`, a dropped `initial-value:`, or a
  // drifted number silently unregisters the property or points the fallback at the wrong
  // plane — with zero gate failures and zero pixel change until it reaches the one surface
  // where it matters (the packed Studio path, where `packTheme` moves `:root` onto the
  // section and `initial-value` becomes the live fallback).
  const registered = new Map(registeredPlaneTokens().map((r) => [r.name, r]));
  for (const t of tokens) {
    const r = registered.get(t.name);
    if (!r) {
      errors.push(
        `lib/base/base.tokens.css: \`${t.name}\` is declared but not registered with ` +
        '`@property`. An unregistered plane accepts any value, so `--z-canvas: auto` from a ' +
        'deck or theme flattens it to `z-index: auto` instead of being rejected. Add ' +
        `\`@property ${t.name} { syntax: "<integer>"; inherits: true; initial-value: ${t.value}; }\`.`,
      );
      continue;
    }
    if (r.syntax !== '<integer>') {
      errors.push(
        `lib/base/base.tokens.css: \`@property ${t.name}\` declares \`syntax: "${r.syntax}"\`. ` +
        'A plane is an integer; any other syntax lets a non-integer through, which is the ' +
        'flattening this registration exists to prevent.',
      );
    }
    if (r.inherits !== true) {
      errors.push(
        `lib/base/base.tokens.css: \`@property ${t.name}\` declares \`inherits: ${r.inherits}\`. ` +
        'A plane must inherit. The scale is declared on `:root, section`, and every element that ' +
        'reads a plane is a DESCENDANT of the section — a non-inheriting registration would hand ' +
        'them the initial value instead of the declared one, which is the same flattening the ' +
        'registration exists to prevent. It is also the one descriptor the fallback reasoning in ' +
        'base.tokens.css argues from at length, so a silent flip there makes that comment false.',
      );
    }
    if (r.initial !== t.value) {
      errors.push(
        `lib/base/base.tokens.css: \`@property ${t.name}\` has \`initial-value: ${r.initial}\` ` +
        `but the token is declared \`${t.value}\`. These are the same plane written twice; when ` +
        'they disagree, an invalid value falls back to a DIFFERENT plane than the one every ' +
        'other rule reads. Keep them identical.',
      );
    }
  }
  for (const r of registered.keys()) {
    if (!byName.has(r)) {
      errors.push(
        `lib/base/base.tokens.css: \`@property ${r}\` registers a plane the scale does not ` +
        'declare. A registration with no declaration supplies a fallback for a plane nothing ' +
        'paints on — remove it, or land the declaration in the same change.',
      );
    }
  }

  for (const d of decls) {
    if (d.token && !byName.has(d.token)) {
      errors.push(
        `${d.file}: \`${d.selector}\` reads \`${d.token}\`, which base.tokens.css does not define. ` +
        'A `var()` on an undefined custom property makes the whole declaration invalid at compute ' +
        'time, so the element silently falls back to `z-index: auto` — the flat behavior the plane ' +
        'model exists to remove, wearing a token\'s clothes.',
      );
    }
  }

}

// ── HARD RULE #26: cascade layers stay INERT — engine CSS admits no layer blocks ──
// The bundle emits a 7-name `@layer` order (build-css.js LAYER_DECLARATION) but NO
// rule is wrapped in a layer: plain SOURCE ORDER decides the cascade. Wrapping even
// one file in `@layer` while the rest stay unlayered springs the rule-3 trap
// (unlayered beats layered regardless of specificity) → the layered rule silently
// loses; Phase 3.5b broke 100% of canary pages this way. Full activation is VETOED
// while export-to-Marp ships marp-core's unlayered scaffold Lattice cannot wrap
// (engineering/decisions/2026-06-18-layer-activation-scope.md, R-PATH). So the
// invariant is: engine CSS admits NO layer blocks. Budget 0 + an (empty) allowlist,
// same shape as #20/#3 — a new block fails; a sanction matching nothing ALSO fails.
// Scans lib/ source AND the built dist bundle (catches vendored KaTeX + JS-generated
// blocks the lib walk never sees), matching named + anonymous `@layer{}` and
// `@import … layer()` — the three ways a layered rule actually reaches a browser.
const { OUTPUT: LATTICE_BUNDLE, LAYER_DECLARATION } = require('./build-css');
const BUILD_CSS_SRC = path.join(ROOT, 'tools', 'build-css.js');

// The canonical layer order (names only). The gate asserts LAYER_DECLARATION parses
// to exactly this — a silent reorder/rename fails the build. Single source of the
// STRING is build-css.js; this is the pinned assertion target.
const CANONICAL_LAYER_ORDER = [
  'base', 'root', 'scaffold', 'components', 'semi-universal', 'universal', 'diagram-overrides',
];

// Stable sentinel the bundle must emit adjacent to the declaration so a dist reader
// learns the layers are inert (Part B). Kept in sync with build-css.js LAYER_INERT_NOTE.
// ── Math renderer parity (HARD RULE #1 — one source of truth across render paths) ──
//
// Lattice typesets with KaTeX; marp-core typesets with MathJax. A deck taken
// through export-to-Marp or the copy-and-go kit therefore arrives with a
// DIFFERENT DOM for the same `$$…$$`, and the two structures map 1:1:
//
//   .katex-display  ↔  mjx-container[display="true"]
//   .katex          ↔  mjx-container
//
// Engine CSS must name both halves or the layout silently engages on one surface
// and not the other — which is exactly how it shipped: every math hero equation
// was gated on `p:has(> .katex-display)`, matched nothing on a MathJax render,
// and the kit's own math slide came out a postage stamp in 45% dead space. The
// component was then fixed and `base.modifiers.css` was NOT, so a `$$…$$` on any
// non-math slide lost its vertical rhythm on the same surface — the same bug,
// one file away, inside the same change.
//
// So the pairing is a gate, not a comment: any engine CSS selector naming a
// `.katex*` class must carry its `mjx-container` counterpart.
const SANCTIONED_KATEX_ONLY = [
  {
    file: 'lib/components/math/math/math.styles.css',
    selector: 'section.math:where([data-family="square"], [data-family="tall"], [data-family="strip"]) .katex-display > .katex',
    why:
      'KaTeX-only by design. It lifts KaTeX\'s own `white-space: nowrap` on display math so an equation '
      + 'wraps at the slide\'s real width off 16:9, at the safe points `breakableTex` leaves (owner, '
      + '2026-11-06). The wrap is between KaTeX\'s inline `.base` groups; marp-core\'s MathJax emits one '
      + 'SVG per equation, which no white-space rule can break, so a mjx- half would match a box with '
      + 'nothing to wrap. The display SIZE is paired: `--math-display` reaches both through every '
      + 'variant\'s `:is(.katex-display > .katex, mjx-container[display="true"] > svg)` rule.',
  },
  {
    file: 'lib/components/math/math/math.styles.css',
    selector: 'section.math.form.compare > .cell-stage .katex .katex-mathml',
    why:
      'KaTeX-only by design. This pins KaTeX\'s hidden MathML alternative out of the '
      + 'multicol fragmentation flow. marp-core\'s MathJax emits a bare <mjx-container> '
      + 'around an inline <svg> and NO assistive MathML at all, so there is no '
      + 'counterpart node to pin — a mjx- half would match nothing. The absence is an '
      + 'accessibility gap recorded in lib/export/marp-fidelity.js, not a layout one. '
      + 'Re-scoped from `section.math.compare` when compare moved onto the Form frame: '
      + 'the multicol is `.cell-stage` now, not the section, so the pin follows it. It '
      + 'survives the migration because it has nothing to do with the `column-span` '
      + 'spanner that migration removed — ANY multicol counts an absolutely-positioned '
      + 'descendant as fragmentable content, and still grows the spurious empty column '
      + '(1280 -> 1872 scrollWidth, measured).',
  },
  {
    file: 'lib/plugins/math/math.styles.css',
    selector: '.katex-error',
    why:
      'KaTeX-only by design: it styles the span KaTeX writes for a formula it could not parse, '
      + 'whose color the math plugin sets through KaTeX\'s `errorColor` option. marp-core\'s '
      + 'MathJax draws its own error box (an SVG `merror` node, colored by MathJax), so there is '
      + 'no HTML node to pair and a `mjx-` half would match nothing. Replaces the math '
      + 'component\'s dead `.math-error` rule, which no code emitted.',
  },
];

/**
 * Selectors in engine CSS that name a `.katex*` class without a MathJax counterpart.
 *
 * Reuses `topLevelSelectors` + `splitTopLevel` rather than its own regex (HARD
 * RULE #15). The first cut matched `([^{}]+)\{[^{}]*\}`, which had two holes a
 * reviewer caught: it never descended into `@media` / `@supports` / `@container`,
 * so a KaTeX-only rule nested in one would bypass the gate entirely, and it
 * treated a whole selector LIST as one string, so `a .katex, b mjx-container`
 * passed on the strength of a counterpart that applies to a different element.
 * Neither is reachable in today's corpus — but a gate exists to bind the author
 * who has not written the rule yet, and both holes are exactly the drift it is
 * here to stop.
 *
 * Checked PER SELECTOR, so the pairing must be inside one selector — `:is(.katex,
 * mjx-container)`, the form the whole engine uses. A comma list that pairs across
 * two selectors is rejected on purpose: it is indistinguishable, without resolving
 * the elements, from two unrelated selectors that happen to share a rule body.
 */
function katexOnlySelectors(css) {
  const out = [];
  for (const rule of topLevelSelectors(css)) {
    for (const part of splitTopLevel(rule)) {
      const selector = part.trim().replace(/\s+/g, ' ');
      if (!selector) continue;
      if (!/\.katex[\w-]*/.test(selector)) continue;
      if (/mjx-container/.test(selector)) continue;
      out.push(selector);
    }
  }
  return out;
}

function checkMathRendererParity(errors) {
  const offenses = [];
  for (const file of listCssFiles(LIB_DIR)) {
    const rel = relPosix(ROOT, file);
    for (const selector of katexOnlySelectors(readCssSource(file))) {
      offenses.push({ file: rel, selector });
    }
  }
  const remaining = [...offenses];
  const stale = [];
  for (const s of SANCTIONED_KATEX_ONLY) {
    const i = remaining.findIndex((o) => o.file === s.file && o.selector === s.selector);
    if (i === -1) stale.push(s);
    else remaining.splice(i, 1);
  }
  if (remaining.length) {
    const top = remaining.slice(0, 5).map((o) => `${o.file}: \`${o.selector}\``).join('; ');
    errors.push(
      `${remaining.length} engine CSS selector(s) style KaTeX without a MathJax counterpart. `
      + 'Lattice renders KaTeX, marp-core renders MathJax, so a rule naming only `.katex` / '
      + '`.katex-display` engages on one surface and silently does nothing on the other. Pair it: '
      + '`.katex-display` ↔ `mjx-container[display="true"]`, `.katex` ↔ `mjx-container` '
      + '(see lib/components/math/math/math.styles.css). If a rule is deliberately KaTeX-only, '
      + `add it to SANCTIONED_KATEX_ONLY in tools/check-ownership.js with the reason. Offending: ${top}.`,
    );
  }
  for (const s of stale) {
    errors.push(
      `stale SANCTIONED_KATEX_ONLY entry: ${s.file} \`${s.selector}\` no longer exists. `
      + 'Remove it so the allowlist cannot rot.',
    );
  }
}

const LAYER_INERT_SENTINEL = 'LATTICE-LAYERS-INERT';

const LAYER_BLOCK_BUDGET = 0;

// Empty by design: engine CSS layers nothing today. Activating layers is a
// coordinated full-bundle pass (per the R-PATH doc) that would add entries here
// WITH justification, never a silent file wrap. Each entry: {file, why}.
const SANCTIONED_LAYER_BLOCKS = [];

// Pure, testable: the layer-block openers + `@import … layer` statements in a
// stylesheet (comments stripped, case-insensitive). Named `@layer x {`, anonymous
// `@layer {`, and `@import … layer(…)` all count; the harmless statement form
// `@layer a, b, c;` (a `;` before any `{`) does NOT, and a file named "layer.css"
// in an `@import` url can't false-positive (the url is stripped before the test).
function layerBlocksIn(css) {
  // Strip comments AND string literals up front, so an `@layer`/`layer` token
  // inside a comment or a `content: "…"` value can't false-positive — a real
  // layer block or `@import` is never inside a string. The url() strip then
  // stops a file literally named `layer.css` in an `@import` from matching.
  const clean = stripComments(css).replace(/"[^"]*"|'[^']*'/g, '""');
  const hits = [];
  for (const m of clean.matchAll(/@layer\b[^;{]*\{/gi)) hits.push(m[0].replace(/\s+/g, ' ').trim());
  for (const m of clean.matchAll(/@import\b[^;]*;/gi)) {
    const bare = m[0].replace(/url\([^)]*\)/gi, '');
    if (/\blayer\b/i.test(bare)) hits.push(m[0].replace(/\s+/g, ' ').trim());
  }
  return hits;
}

// HARD RULE #26 gate — no partial/isolated layering in engine CSS.
function checkCascadeLayers(errors) {
  // 1. Footgun guard — no layer block in engine CSS source OR the built bundle.
  const offenses = [];
  for (const file of listCssFiles(LIB_DIR)) {
    const rel = relPosix(ROOT, file);
    for (const opener of layerBlocksIn(readCssSource(file))) offenses.push({ file: rel, opener });
  }
  if (fs.existsSync(LATTICE_BUNDLE)) {
    // Backstop for openers from non-lib sources (vendored KaTeX, JS-generated
    // blocks); a lib opener mirrored into dist is attributed to its lib file, not
    // double-counted.
    const libOpeners = new Set(offenses.map((o) => o.opener));
    const rel = relPosix(ROOT, LATTICE_BUNDLE);
    for (const opener of layerBlocksIn(fs.readFileSync(LATTICE_BUNDLE, 'utf8'))) {
      if (!libOpeners.has(opener)) offenses.push({ file: rel, opener });
    }
  }
  const remaining = [...offenses];
  const staleSanctions = [];
  for (const s of SANCTIONED_LAYER_BLOCKS) {
    const i = remaining.findIndex((o) => o.file === s.file);
    if (i === -1) staleSanctions.push(s);
    else remaining.splice(i, 1);
  }
  if (remaining.length > LAYER_BLOCK_BUDGET) {
    const top = remaining.slice(0, 5).map((o) => `${o.file}: \`${o.opener}\``).join('; ');
    errors.push(
      `${remaining.length} cascade-layer block(s) in engine CSS (HARD RULE #26: budget 0). ` +
      `Wrapping a rule in @layer while the rest stay unlayered springs the rule-3 trap — the ` +
      `layered rule silently loses regardless of specificity (engineering/cascade.md). Engine CSS ` +
      `layers nothing; full activation is a coordinated pass, not a file wrap. Offending: ${top}.`,
    );
  }
  for (const s of staleSanctions) {
    errors.push(
      `stale layer-block sanction in tools/check-ownership.js — ${s.file} no longer has a ` +
      `@layer block (HARD RULE #26). Remove the SANCTIONED_LAYER_BLOCKS entry so the allowlist stays honest.`,
    );
  }
  // 2. Order pin — the emitted declaration must parse to CANONICAL_LAYER_ORDER.
  const m = /@layer\s+([^;{]+);/i.exec(LAYER_DECLARATION);
  const declared = m ? m[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
  if (declared.join(' | ') !== CANONICAL_LAYER_ORDER.join(' | ')) {
    errors.push(
      `the @layer declaration order in tools/build-css.js drifted from CANONICAL_LAYER_ORDER ` +
      `(HARD RULE #26): declared [${declared.join(', ')}] vs canonical [${CANONICAL_LAYER_ORDER.join(', ')}]. ` +
      `Update CANONICAL_LAYER_ORDER only with a reviewed reason.`,
    );
  }
  // 3. Inert-note sentinel — build-css.js must emit the reader-facing warning
  //    adjacent to the declaration (source-checked so minification can't strip it).
  if (!fs.readFileSync(BUILD_CSS_SRC, 'utf8').includes(LAYER_INERT_SENTINEL)) {
    errors.push(
      `the '${LAYER_INERT_SENTINEL}' inert-note sentinel is missing from tools/build-css.js ` +
      `(HARD RULE #26). The bundle must warn a dist reader that the @layer order is inert; ` +
      `restore the LAYER_INERT_NOTE emission adjacent to LAYER_DECLARATION.`,
    );
  }
}

// HARD RULE #3 — NO hex color literals in the engine's LAYOUT CSS; always `var(--token)`.
// A hardcoded hex can't follow the palette (it's the same color in every theme + color
// mode) and dodges the WCAG-AA contract the tokens carry. The hex gate (`lib/layout/gate.js`
// `findHexLiterals`) already runs on the Layout-Studio authoring path; this extends it to the
// SHIPPED layout CSS (lib/), the surface checkMarginDiscipline walks. Budget 0 + an enumerated
// SANCTIONED list, same shape as #20: a new unlisted hex fails; a sanction matching nothing
// ALSO fails (the allowlist can't rot).
//
// Two principled exemptions (NOT counted): (1) token-DEFINITION files (`*.tokens.css`) where
// `--token: #hex` legitimately lives, and (2) hex that sits inside a `var(--token, …#hex…)`
// FALLBACK — that IS "use `var(--token)`", with a default; the chart-family hue tokens
// (`var(--cat-1, light-dark(#…, #…))`) are all of this form. `themes/*.css` are the
// palettes themselves (the hex source) and are out of scope entirely (lib/ only, like #20).
const LAYOUT_HEX_BUDGET = 0;

// The enumerated allowlist — each a FIXED color that is provably not theme-able. `{file, hex,
// count, why}`; the gate consumes `count` matching occurrences (case-insensitive) per entry.
const SANCTIONED_HEX = [
  {
    file: 'lib/base/base.modifiers.css', hex: '#d4351c', count: 2,
    why: 'overflow-warning ring + tab fill — a FIXED danger red, deliberately NOT a theme token '
       + 'so the authoring alarm reads identically loud in every palette and color mode '
       + '(documented at the declaration, base.modifiers.css "OVERFLOW WARNING").',
  },
  {
    file: 'lib/base/base.modifiers.css', hex: '#fff', count: 2,
    why: 'overflow-tab + type-floor-tab label ink — fixed white on the fixed authoring fills; same exception.',
  },
  {
    file: 'lib/base/base.modifiers.css', hex: '#f0e442', count: 2,
    why: 'FIX-ME culprit outline + tab fill — the third authoring alarm, in Okabe-Ito CVD-safe '
       + 'yellow so it stays distinguishable from the overflow red and the type-floor amber when a '
       + 'slide earns more than one at once. Same fixed-color exception as those two: an authoring '
       + 'alarm must read identically loud in every palette and color mode. Inherited from the JS '
       + 'overlay this replaced, which used the identical hue (documented at the declaration, '
       + 'base.modifiers.css "THE FIX-ME SIGNAL").',
  },
  {
    file: 'lib/base/base.modifiers.css', hex: '#1a1300', count: 1,
    why: 'FIX-ME tab label ink — near-black on the fixed yellow chip (~15.8:1); same exception.',
  },
  {
    file: 'lib/base/base.modifiers.css', hex: '#b8730a', count: 2,
    why: 'TYPE-FLOOR warning ring + tab fill (§8 rule 8) — the same fixed-authoring-alarm exception '
       + 'as the overflow red above, in amber so the two signals stay distinguishable: the box FITS, '
       + 'the figure has scaled its own labels below the legibility floor (1% of slide height, '
       + 'preset-invariant), and the fix is a '
       + 'simpler figure rather than less content (documented at the declaration, base.modifiers.css '
       + '"The TYPE-FLOOR ring").',
  },
];

// Offset-preserving comment strip (mirrors lib/layout/gate.js): blanks comment bytes but keeps
// indices stable so findHexLiterals' offsets align for the var()-containment check below.
function stripCommentsKeepOffsets(css) {
  return String(css || '').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

// Is the hex at `idx` inside a `var( … )` call (i.e. a token fallback default)? Walk back to the
// nearest `var(` and check the parens are still open at `idx` — `var(--x, light-dark(#hex,…))`
// reads depth ≥ 1 at the hex, a bare `background: #hex` reads depth 0.
function hexInsideVar(css, idx) {
  const v = css.lastIndexOf('var(', idx);
  if (v === -1) return false;
  let depth = 0;
  for (let i = v; i < idx; i++) {
    if (css[i] === '(') depth++;
    else if (css[i] === ')') depth--;
  }
  return depth > 0;
}

// HARD RULE #3 gate — keep raw hex out of the engine's layout CSS; use `var(--token)`. Budget 0
// + the SANCTIONED allowlist above; `*.tokens.css` and `var(…)` fallback defaults are exempt.
function checkHexLiterals(errors) {
  const offenses = []; // { file, hex } (hex lower-cased)
  for (const file of listCssFiles(LIB_DIR)) {
    if (/\.tokens\.css$/.test(file)) continue; // token-definition layer — hex is the point
    const rel = relPosix(ROOT, file);
    const css = stripCommentsKeepOffsets(readCssSource(file));
    for (const hit of findHexLiterals(css)) {
      if (hexInsideVar(css, hit.index)) continue; // `var(--token, #fallback)` — compliant
      offenses.push({ file: rel, hex: hit.hex.toLowerCase() });
    }
  }
  const remaining = [...offenses];
  const staleSanctions = [];
  for (const s of SANCTIONED_HEX) {
    const want = s.hex.toLowerCase();
    let consumed = 0;
    for (let n = 0; n < s.count; n++) {
      const i = remaining.findIndex((o) => o.file === s.file && o.hex === want);
      if (i === -1) break;
      remaining.splice(i, 1);
      consumed++;
    }
    if (consumed < s.count) staleSanctions.push({ ...s, consumed });
  }
  if (remaining.length > LAYOUT_HEX_BUDGET) {
    const byFile = {};
    for (const o of remaining) byFile[o.file] = (byFile[o.file] || 0) + 1;
    const top = Object.entries(byFile).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([f, n]) => `${f} (${n})`).join(', ');
    errors.push(
      `${remaining.length} unsanctioned hex color literal(s) in engine layout CSS ` +
      `(HARD RULE #3: always \`var(--token)\` so color follows the palette + keeps WCAG AA). ` +
      `Replace with the matching token, or — if the color is provably fixed (not theme-able) — ` +
      `add it to SANCTIONED_HEX in tools/check-ownership.js with a justification. Offending: ${top}.`,
    );
  }
  for (const s of staleSanctions) {
    errors.push(
      `stale hex sanction in tools/check-ownership.js — \`${s.hex}\` ×${s.count} in ${s.file} now ` +
      `matches only ${s.consumed} (HARD RULE #3). Update the SANCTIONED_HEX count so the allowlist stays honest.`,
    );
  }
}

// The repo-wide text walk. Born as the US-English ratchet's scan; that ratchet is
// gone (the backlog is swept to zero and HARD RULE #21 is discipline now), and
// checkTypedGlyphs is the remaining consumer.

const US_TEXT_EXTS = new Set(['.md', '.js', '.mjs', '.ts', '.tsx', '.css', '.json', '.yml', '.yaml', '.html', '.astro']);
// backlog.d/ is the generated mirror of the issue queue (tools/sync-backlog.js): its words are
// issue text, an EXTERNAL string under HARD RULE #21, and no one in a PR can edit them. Walking
// it would let one British spelling in an issue body turn the nightly sync PR red, and a red
// sync PR is exactly how the mirror froze for three weeks in August (sync-backlog.yml).
const US_SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'coverage', '.scratch', 'backlog.d']);

// Repo-wide text files. Walks from ROOT, skips
// generated/vendor trees and the dated engineering/decisions/ records.
function listRepoTextFiles(dir = ROOT, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isVendoredLibraryDir(dir, e)) continue; // a plugin's third-party copy is not our source
    if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
    const p = path.join(dir, e.name);
    const rel = relPosix(ROOT, p);
    // The emulator writes an .html sibling beside every PDF it renders
    // (lattice.js:2752, unconditional — no flag suppresses it), and
    // examples/**/*.html is gitignored (.gitignore:56-57). Same local-only
    // false-red class as playground/v below: a clean checkout and CI never have
    // these; any tree that previewed an example deck does, at ~375 hits for one
    // 70-slide deck — a large share of what this walk returns for no reason. Matched on the
    // PATH, not a directory name — examples/ must stay in scope so the .md decks
    // are still counted.
    //
    // The sibling-.md test at the bottom of this walk already catches the
    // ordinary case, and does so today (measured 2026-08-25: rendering
    // examples/a11y.md leaves examples/a11y.html behind and check:ownership
    // still exits 0). This rule is deliberately redundant with it, because it
    // does not depend on the deck's .md surviving beside its render — a renamed
    // or deleted deck strands the sidecar, and an explicit
    // `npx lattice <deck> examples/x.html` never had a sibling at all.
    if (/^examples[/\\].*\.html$/.test(rel)) continue;
    if (e.isDirectory()) {
      if (US_SKIP_DIRS.has(e.name)) continue;
      // Hidden dirs (.git/.vscode/.claude) are skipped; .github is kept because its
      // workflow and template text is house prose. `.claude/**` was briefly added here
      // for the US-English scan and reverted with it: the only surviving consumer is
      // checkTypedGlyphs, and isGlyphDeck rejects all 22 `.claude` files (none is under
      // GLYPH_DECK_ROOTS, ends `.gallery.md`, or declares `marp: true`), so the branch
      // was measurably dead — a widening no gate could act on.
      if (e.name.startsWith('.') && e.name !== '.github') continue;
      if (rel === 'engineering/decisions') continue; // historical records
      // Gitignored build artifacts the docs dev/build stages into public/ —
      // duplicates of already-counted sources. A clean checkout doesn't have
      // them, so counting them made the gate red on any tree that had merely
      // RUN the docs site while CI stayed green (observed: 1351 → 1517 with
      // the artifacts present).
      // See engineering/decisions/2026-07-02-website-copy-positioning.md §8.5.
      if (rel === 'docs/public/playground/v') continue;
      // Its sibling, and a stronger case: `playground/hljs/` is 156 minified
      // highlight.js grammars (tools/build-hljs-languages.js), gitignored like
      // `v/` above. The hits in there are third-party LANGUAGE KEYWORDS, not
      // prose anyone here writes — Erlang's `behavior`, GML's `color`,
      // Mercury's `initialise`/`finalise`, pgsql's `analyse`: 6 in total, which
      // are third-party keywords no migration here could rename. (The US-English
      // ratchet that once counted them is gone; the walk now serves HARD RULE #29.)
      if (rel === 'docs/public/playground/hljs') continue;
      // And `playground/fmt/`: the code formatter's browser build
      // (tools/build-code-format.js), gitignored, minified Prettier/ruff/sql-formatter
      // chunks. Their words are third-party identifiers (a formatter's own option
      // names, a DOM property), which no one here can rename.
      if (rel === 'docs/public/playground/fmt') continue;
      // Same class, different producer: `release/` is the gitignored output of
      // a release run (tools/release.js). `notes-v<x.y.z>.md` is a verbatim
      // copy of a CHANGELOG section, so counting it double-charges a source that is
      // already represented once. That fired for real: the release aborted on its
      // own notes file, mid-run, after the version was already bumped.
      // Matched by path, not by name — `test/unit/release/` stays in scope.
      if (rel === 'release') continue;
      // Playwright's gitignored run outputs (docs/.gitignore): the HTML report
      // vendors Playwright's own viewer JS (which carries British spellings we
      // don't author) and test-results holds failure snapshots of app copy.
      // Same local-only false-red class as playground/v above — a clean
      // checkout/CI never has them; any tree that RAN `npm run test:e2e` does.
      if (rel === 'docs/playwright-report' || rel === 'docs/test-results') continue;
      listRepoTextFiles(p, out);
    } else if (
      US_TEXT_EXTS.has(path.extname(e.name)) &&
      !e.name.startsWith('.') && // hidden files (.c8rc.json, …) aren't house prose
      !/(?:[.-]min|\.generated)\.[a-z]+$/.test(e.name) && // minified / generated bundles
      // Emulator HTML sidecars are transient, gitignored render artifacts — the
      // emulator writes a `<name>.html` next to every `<name>.pdf` it renders
      // (gallery sidecars like `<name>.gallery.{light,dark}.html`, and the
      // sidecar next to a committed `examples/<deck>.pdf`). The committed sibling
      // is the .pdf (binary, uncounted); the .html is NEVER house prose. The
      // pre-commit pdf-rebuild step renders decks in parallel with this scan, so a
      // sidecar can flicker into existence mid-walk and spuriously fail the budget
      // (a flaky local-only failure CI never sees on its clean checkout). Skip them.
      !/\.gallery\.(light|dark)\.html$/.test(e.name) &&
      // Deck render sidecars more broadly — the emulator writes <name>.html next to
      // EVERY <name>.pdf it renders (examples/, baseline-decks/, exemplars/), and the
      // nightly bless (and any local render) regenerates them; the committed artifact is the .pdf.
      // Skip any .html that has a sibling .md of the same basename (a deck render
      // sidecar, never house prose) — same transient-flicker reason as galleries.
      !(path.extname(e.name) === '.html' && fs.existsSync(p.replace(/\.html$/, '.md')))
    ) {
      out.push(p);
    }
  }
  return out;
}

// HARD RULE #29 ratchet — the frozen ceiling of typed shape glyphs across the DECKS
// we ship. EXCEED-only: a new one fails the build,
// the remaining backlog is burned down by lowering this. Target zero.
// Re-measure with a temporary `= 0` — the failure message prints the live total.
//
// TARGET REACHED, and the number means something narrower than it looks: zero of
// the CURATED table in lib/core/shape-glyphs.js, not zero typed shapes. The
// backlog measured 182 across 39 decks when the gate went in (re-measured against
// origin/main with this exact kernel — an earlier "198" came from a broader draft
// scope and was wrong), and every one was converted in the same change.
//
// Pinned to the MEASURED number, never above it — a budget with slack is not a
// ratchet, it is a hole, and #1852 showed exactly how five new entries walk
// through 29 units of one. At zero this is no longer a burn-down; it is a floor,
// and the next typed glyph ON THE TABLE fails the build. A shape the table does
// not carry is not caught by either surface; add the row first.
const TYPED_GLYPH_BUDGET = 0;

// ══════════════════════════════════════════════════════════════════════════
// HARD RULE #29 — typed glyphs never reach a rendered surface.
// ══════════════════════════════════════════════════════════════════════════
// A "shape glyph" is a character doing the job of a drawing: ✓ ✗ → ❯ ● ⚠. The
// curated table, the reasons, and the per-glyph advice all live in ONE kernel
// (lib/core/shape-glyphs.js) shared with the authoring linter — HARD RULE #1.
//
// TWO ARMS, and they are deliberately not the same shape, because the two
// surfaces have different owners:
//
//   ENGINE (budget 0) — our own stylesheets and the JS that writes strings
//   into rendered markup. We own these, so a typed glyph is a defect with a
//   named fix: paint the `--icon-*` / `--mark-*` mask. Zero, with an
//   allowlist that must stay live.
//
//   DECKS (exceed-only ratchet) — markdown someone authored. The house style
//   is to use the state markers and let the engine draw, and the committed
//   decks are being migrated to it; but the AUTHORING rule is coaching, not
//   enforcement ("we warn, we coach"). So the gate holds the line on OUR
//   decks — the examples, exemplars, galleries and fixtures we ship as the
//   reference for how to write one — and the lint rule handles everybody
//   else's with a warning.
//
// A `*.docs.md` is prose ABOUT a component, never projected, so it is out of
// scope; so is `engineering/decisions/**`, which is a dated archive.
const { shapeGlyphRe, stripFencedCode, shapeGlyphAdvice } = require('../lib/core/shape-glyphs.js');

// The deck ROOTS the authoring linter itself walks (tools/lint-deck.js
// `discoverDecks`). Kept in step deliberately: the gate and `lint:deck --all`
// disagreeing about what counts as a deck is how a file ends up governed by
// neither, which is exactly what happened — examples/split-envelope.md carries
// no `marp: true` (Lattice is the engine; the key is optional), so a
// front-matter-only test skipped it while the linter warned on it.
const GLYPH_DECK_ROOTS = Object.freeze([
  'examples/', 'exemplars/', 'test/integration/baseline-decks/',
]);

function isGlyphDeck(rel, text) {
  if (!rel.endsWith('.md')) return false;
  if (rel.endsWith('.docs.md')) return false; // prose ABOUT a component, never projected
  if (rel.startsWith('engineering/decisions/')) return false; // a dated archive
  // Two halves, and each catches what the other misses. The ROOTS are the
  // linter's; the front-matter half then picks up a deck that lives outside them
  // (test/fixtures/*, themes/palette-audit.md) and declares itself. A path list
  // alone would also have swept in design/design-system.md and design/forms.md —
  // 79 glyphs of reference PROSE, not slides — which is why there is no
  // `design/` root here.
  if (GLYPH_DECK_ROOTS.some((r) => rel.startsWith(r))) return true;
  if (rel.endsWith('.gallery.md')) return true;
  return /^---\r?\n[\s\S]*?\bmarp:\s*true/m.test(text.slice(0, 400));
}

// Decks whose typed glyphs are the POINT — converting them deletes what the
// deck is for. The gate fails on a STALE entry (a listed deck that no longer
// carries a glyph), so this list cannot rot into permission nobody needs.
const SANCTIONED_GLYPH_DECKS = Object.freeze([
  {
    file: 'examples/speech-symbols.md',
    why: 'The arrows and marks are FIXTURES: the deck proves the read-aloud lexicon ' +
      'pronounces them (lib/core/../cadenza symbols). Converting them deletes the thing under test.',
  },
  {
    file: 'test/fixtures/glyph-sub-fallback-labels.md',
    why: 'The fixture for glyph SUBSTITUTION and font fallback — the exact failure mode ' +
      'HARD RULE #29 exists to prevent. It must keep typing the glyphs to keep measuring them.',
  },
  {
    file: 'examples/gantt-component-redesign.md',
    why: 'Documents the RETIRED gantt span delimiter by showing it: "`Q1 → Q2` errors with a ' +
      '`..` fix". The glyph is quoted as the wrong input, inside code ticks.',
  },
]);

// Engine files whose typed glyphs are load-bearing and must NOT become masks.
// Each entry names the file and the measurement that settled it.
const SANCTIONED_GLYPH_CHROME = Object.freeze([
  {
    file: 'themes/a11y-base/a11y-base.css',
    why: 'The GRAYSCALE-SAFE SHAPE CHANNEL for color-blind readers, and a mask cannot ' +
      'carry it. Three measured properties are load-bearing and all three are lost by a ' +
      'background-image: (1) `content: <string> / <alt>` with an EMPTY alt is the only ' +
      'mechanism that actually keeps the shape out of the accessibility tree — `speak: ' +
      'never` and `speak: none` were both measured over CDP Accessibility.getFullAXTree ' +
      'and neither works; (2) the glyph keeps sized with the type, which a fixed-box mask ' +
      'does not; (3) each declaration is DOUBLED as a cross-engine pair, because an engine ' +
      'that cannot parse the alt form drops the whole declaration and the shape vanishes ' +
      'for exactly the readers it exists for. See the docblock above the rules.',
  },
  {
    file: 'lib/base/base.print-textures.css',
    why: 'The print mode\'s half of the same grayscale shape channel, same idiom, same ' +
      'reasons — a toner-only page has no color to fall back on.',
  },
]);

// Our own stylesheets — the surface where a typed glyph is unambiguously a
// defect, because we own the declaration and an icon token is right there.
//
// Engine JS is deliberately NOT gated. Distinguishing a string bound for the
// DOM from a console.warn, a `--help` banner, an AI prompt or a trailing
// comment needs to parse the module, and a heuristic that cannot tell them
// apart cries wolf until somebody switches the gate off — this draft did
// exactly that, flagging a Symbol() sentinel's comment and a prompt string.
// The two JS sites that genuinely wrote a glyph into rendered markup
// (chart-family's axis arrows, state-chart's transition chips) were moved into
// CSS chrome, and test/unit/core/shape-glyphs.test.js pins them there by name.
function listEngineGlyphSurfaces() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (e.name.endsWith('.css') && !/(?:[.-]min|\.generated)\.[a-z]+$/.test(e.name)) out.push(p);
    }
  };
  walk(LIB_DIR);
  walk(THEMES_DIR);
  return out;
}

// A CSS `content:` value is the one way our stylesheets put a character into
// the rendered document. Comments are stripped FIRST: a docblock explaining a
// `content:` rule is documentation of this very rule, and matching it made the
// gate report four files that declare nothing (math, content, split-panel,
// cycle's prose). Escaped codepoints (\\2713) and literal characters are the
// same thing to the renderer, so the value is decoded before matching.
const CSS_COMMENT_RE = /\/\*[\s\S]*?\*\//g;
// `(?<![\w-])` so a CUSTOM PROPERTY named `--content:` is not scanned as if it
// were the `content` property — it is an author's own variable and may hold
// anything. (Two narrower holes remain and are known: a `;` or `}` INSIDE a
// quoted content string ends the match early. Neither is live in this tree, and
// closing them needs a real value parser rather than a wider regex.)
const CSS_CONTENT_RE = /(?<![\w-])content\s*:\s*([^;}]*)/g;

/**
 * Decode CSS `\XXXXXX` escapes in a declaration value so an escaped glyph and a
 * literal one look the same to the scanner.
 *
 * The `{1,6}` is greedy and CSS puts no separator between an escape and a
 * following hex-range character, so `content:"\2192abc"` parses as a SIX-digit
 * escape well past U+10FFFF. Unguarded, String.fromCodePoint threw a RangeError
 * that aborted check-ownership entirely — the whole build:check and the pre-push
 * hook — with a stack naming neither the file nor the rule. An out-of-range
 * escape is left as written: it is a malformed escape, not a shape glyph, and
 * this is not the gate that should be reporting it.
 *
 * Exported for the unit test; the crash is the reason it has a name at all.
 */
function decodeCssEscapes(value) {
  return String(value).replace(/\\([0-9a-fA-F]{1,6})\s?/g, (whole, hex) => {
    const cp = parseInt(hex, 16);
    return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : whole;
  });
}

/**
 * THE L0 ROUTER'S SIZE BUDGET (#1896).
 *
 * `CLAUDE.md` is the one surface every session pays UNCONDITIONALLY — it is resident
 * before any tool call — and it was the only file in the context-tiering system with no
 * budget at all. `2026-08-17-context-index-tiering.md` set <=10k tokens for a read-whole
 * INDEX and three were fixed under it; the router that carries that rule is over it and is
 * not an index, so it was out of scope by construction.
 *
 * WHY A CEILING AND NOT A TRIM. #1897's bake-off measured a step function at the READ
 * BOUNDARY, not a linear token cost: the full catalog costs 18x the pick surface because it
 * takes 10-12 paginated reads against 1. `CLAUDE.md` sits on the cheap side of that boundary
 * in the strongest way available — zero reads — so both trimming options priced on #1896
 * convert resident text into an EXTRA read. Routing the canonical-doc table is the clearest
 * case and is actively wrong: that table is what tells you which doc to open. So the file is
 * allowed to be this size; what is gated is unbounded growth.
 *
 * IT MEASURES TOKENS, because a proxy could not be made honest. This gate first counted
 * BYTES against a calibrated bytes-per-token ratio, on the argument that `ROW_CAP` in
 * `build-capabilities.js` and `build-decisions-index.js` already cap a token-motivated
 * budget with a character count. The ratio was genuinely stable — 0.072% across five
 * revisions of this file — but NOTHING could check that it stayed stable: a composition
 * check was written and broken in one attempt (fill the headroom with a code fence and the
 * file is 5% more tokens than the gate reports, with the check green). The honest options
 * were an unguarded proxy or the real measurement, and the owner chose the measurement.
 *
 * WHAT IT COSTS, measured rather than estimated: `gpt-tokenizer` is 30 MB installed
 * (27.2 MB unpacked, 1,537 files) because it ships every encoding in both CJS and ESM.
 * Requiring the o200k_base encoding alone costs ~175 ms and +70 MB RSS (43 -> 113 MB; the
 * 113 is the whole process, not the delta), and encoding this file ~30 ms — ~200 ms
 * attributed in a live run. That is why the require is INSIDE the function: `tools/check-ownership.js` is
 * loaded at module scope by several test files, and none of them should pay for a tokenizer
 * they do not use.
 *
 * THE NUMBER. 16,500 tokens, the owner's +10% headroom, against 15,117 today (59,050 bytes)
 * — 1,383 tokens of room. One rule the size of #22 (1,288 tokens) or #29 (1,164) fits
 * without a trade; a second does not. Zero slack was rejected on purpose: `US_ENGLISH_BUDGET`
 * was a burn-down toward zero and this file is ALLOWED to be its size, so a zero-slack gate
 * would be the "a bad gate is a permanent tax" case from CLAUDE.md's own second filter.
 *
 * The figure moves under you. `9504fde` added 290 bytes to this file while the PR that
 * introduced this gate was open, and three published measurements went stale during one
 * session. That is the argument for the gate, and the reason it now derives the number at
 * run time rather than carrying a calibration somebody has to re-check.
 *
 * RE-SET 2026-11-27 (owner, D3 A on #3575; `2026-11-27-claude-md-index.md`). CLAUDE.md became a
 * 3,757-token index: each HARD RULE is a one-line anchor, and the full text moved word for word
 * to `engineering/hard-rules.md` and `engineering/operating-mode.md`. The owner chose that trade
 * over the "zero reads" argument above, because every session AND every subagent pays the
 * resident text, while a rule's section is one `sed -n` of a median 282 tokens. The ceiling is
 * the index plus the owner's usual +20% headroom: 4,500. Growth past it means rule text is
 * creeping back into the index; it belongs in the pointed-to doc.
 */
const ROUTER_FILE = 'CLAUDE.md';
const ROUTER_TOKEN_CEILING = 4500;

/** The router's exact o200k_base token count. Requires the tokenizer lazily — see above. */
function routerTokenCount(text) {
  const { encode } = require('gpt-tokenizer/encoding/o200k_base');
  return encode(text).length;
}

function checkRouterBudget(errors) {
  const file = path.join(ROOT, ROUTER_FILE);
  if (!fs.existsSync(file)) return; // nothing to judge; not this gate's failure to report
  const text = readCssSource(file);
  const tokens = routerTokenCount(text);
  if (tokens <= ROUTER_TOKEN_CEILING) return;
  errors.push(
    `${ROUTER_FILE} is ${tokens} o200k_base tokens (${Buffer.byteLength(text)} bytes), over the ` +
    `${ROUTER_TOKEN_CEILING}-token ceiling (#1896, re-set on #3575). Every session and every ` +
    'subagent pays this file unconditionally, before any tool call. CLAUDE.md is an index: put the ' +
    'rule text in the pointed-to doc (engineering/hard-rules.md, engineering/operating-mode.md) and ' +
    'keep a one-line anchor here. Raise the ceiling in the PR WITH the trade it buys, and only on ' +
    "the owner's word. ROUTER_TOKEN_CEILING is in tools/check-ownership.js.",
  );
}

function checkTypedGlyphs(errors) {
  // ── ENGINE ARM (budget 0) ──────────────────────────────────────────────
  const chromeExempt = new Map(SANCTIONED_GLYPH_CHROME.map((s) => [s.file, s]));
  const chromeSeen = new Set();
  const engineHits = [];
  for (const file of listEngineGlyphSurfaces()) {
    const rel = relPosix(ROOT, file);
    // Blank comments rather than delete them, so a hit's line number still
    // points at the real line in the file on disk.
    const text = readCssSource(file)
      .replace(CSS_COMMENT_RE, (c) => c.replace(/[^\n]/g, ' '));
    const hits = [];
    let m;
    const re = new RegExp(CSS_CONTENT_RE.source, 'g');
    while ((m = re.exec(text)) !== null) {
      const decoded = decodeCssEscapes(m[1]);
      for (const g of decoded.match(shapeGlyphRe()) || []) {
        hits.push({ glyph: g, line: text.slice(0, m.index).split('\n').length });
      }
    }
    if (!hits.length) continue;
    if (chromeExempt.has(rel)) { chromeSeen.add(rel); continue; }
    engineHits.push({ rel, hits });
  }

  for (const { rel, hits } of engineHits) {
    const first = hits[0];
    errors.push(
      `${rel}:${first.line} types a shape glyph into rendered output (${hits.length} in this file, ` +
      `HARD RULE #29 — typed glyphs never reach a rendered surface). ` +
      `${shapeGlyphAdvice(first.glyph, 'engine')} ` +
      `The icon tokens are in lib/base/base.tokens.css; the mask idiom is the --mark-* block ` +
      `beside them. If the glyph is genuinely load-bearing, add the file to ` +
      `SANCTIONED_GLYPH_CHROME in tools/check-ownership.js with the measurement that settled it.`,
    );
  }
  for (const s of SANCTIONED_GLYPH_CHROME) {
    if (!chromeSeen.has(s.file)) {
      errors.push(
        `SANCTIONED_GLYPH_CHROME lists ${s.file}, but it no longer types a shape glyph — ` +
        `remove the entry (HARD RULE #29; a stale sanction is permission nobody is using).`,
      );
    }
  }

  // ── DECK ARM (exceed-only ratchet) ─────────────────────────────────────
  const sanctioned = new Map(SANCTIONED_GLYPH_DECKS.map((s) => [s.file, s]));
  const sanctionSeen = new Set();
  let total = 0;
  const byFile = [];
  for (const file of listRepoTextFiles()) {
    const rel = relPosix(ROOT, file);
    const text = readCssSource(file);
    if (!isGlyphDeck(rel, text)) continue;
    // A glyph inside a ``` fence is quoted material (two decks quote the CLI's
    // own ⚠ overflow warning verbatim), not slide chrome. See stripFencedCode.
    const n = (stripFencedCode(text).match(shapeGlyphRe()) || []).length;
    if (!n) continue;
    if (sanctioned.has(rel)) { sanctionSeen.add(rel); continue; }
    total += n;
    byFile.push([rel, n]);
  }
  for (const s of SANCTIONED_GLYPH_DECKS) {
    if (!sanctionSeen.has(s.file)) {
      errors.push(
        `SANCTIONED_GLYPH_DECKS lists ${s.file}, but it no longer carries a typed glyph — ` +
        `remove the entry (HARD RULE #29; a stale sanction is permission nobody is using).`,
      );
    }
  }
  if (total > TYPED_GLYPH_BUDGET) {
    byFile.sort((a, b) => b[1] - a[1]);
    const top = byFile.slice(0, 5).map(([f, n]) => `${f} (${n})`).join(', ');
    errors.push(
      `typed shape glyphs in shipped decks rose to ${total}, above the budget of ` +
      `${TYPED_GLYPH_BUDGET} (HARD RULE #29). A typed ✓ / → / ❯ is not drawn by us: the deck's ` +
      `type family has no glyph for it, so every machine substitutes a different font, a color ` +
      `emoji, or a hollow box. Write the state marker (\`[x]\` \`[-]\` \`[ ]\` \`[/]\`) or the word, ` +
      `and let the engine draw — \`npm run lint:deck -- <file>\` names the fix per glyph. As the ` +
      `backlog drops, lower TYPED_GLYPH_BUDGET in tools/check-ownership.js. Heaviest: ${top}.`,
    );
  }
}

function checkThemeTokenParity(errors) {
  const palettes = listBasePalettes();
  if (!palettes.length) {
    errors.push('no base palettes found (no manifest declares `role: "base"`) — cannot verify theme token contract.');
    return;
  }
  for (const p of palettes) {
    const missing = REQUIRED_THEME_TOKENS.filter((t) => !p.tokens.has(t));
    if (missing.length) {
      errors.push(
        `theme "${p.name}" is missing ${missing.length} core token(s): ${missing.join(', ')}. ` +
        `Every base palette must define the core surface tokens directly — define them in themes/${p.name}/${p.name}.css.`,
      );
    }
  }
}

// ── The NO-SAFE-DEFAULT contract (#1457) ──────────────────────────────────────
//
// `lib/theme/derive.js`'s REQUIRED_TOKENS is what the Studio's generator promises
// to emit. It shipped 21 tokens short, and the shortfall was invisible to every
// theme gate in this file for one structural reason: THEY ALL SCAN `themes/`, and
// a generated theme never lands there. It lands in a browser, in an asset bundle,
// in someone's export.
//
// So the omission surfaced as a render bug instead. Measured on the export CLI:
// `--mermaid-container` / `--mermaid-container-edge` are read through
// `lib/plugins/mermaid/shared/mermaid-theme-map.js`, whose PDF-path reader warns and substitutes a
// BLACK SENTINEL that ships — solid black subgraph boxes on 5 of 8 slides of
// examples/containment-tier.md. `--spectrum` is read bare inside `background:`
// shorthands, so a miss invalidates the whole declaration at computed-value time
// and `section.dark` / `.divider` lost their canvas entirely, painting near-white
// text on white paper.
//
// The old fix was to widen the list by hand, which is how it got short in the
// first place. This gate computes the obligation instead:
//
//   a THEME token          — declared at :root by at least one shipped palette,
//                            i.e. part of the vocabulary a theme is expected to own
//   with NO ENGINE DEFAULT — see WHAT COUNTS AS A DEFAULT below
//   read with NO FALLBACK  — a bare `var(--x)` in lib/**.css, or an entry in the
//                            Mermaid map (whose reader has no fallback parameter at
//                            all — a miss IS the sentinel)
//   ⟹ must be in REQUIRED_TOKENS.
//
// WHAT COUNTS AS A DEFAULT DEPENDS ON WHO IS READING, and collapsing that
// distinction produces a false positive the engine's own comment invites. The
// engine defaults `--spectrum-quiet` on `section {}` — the slide root, matched by
// every slide. `base.variants.css` USED to say "a theme may override
// `--spectrum-quiet`"; that invitation was false and has been corrected (#1546) —
// `section` is a descendant of `:root`, so the engine's declaration wins on every
// slide and a theme's `:root` value reaches nothing. The distinction this arm draws
// survives the correction unchanged, and is if anything better founded by it: a
// `:root`-only model would demand a contract row for a token that IS defaulted, and
// `--spectrum-quiet` is defaulted precisely because the `section` declaration is the
// one that reaches the read. So:
//
//   read through CSS `var()`     a declaration on `:root` OR on the bare `section`
//                                slide root is a real default — the cascade reaches
//                                every slide either way.
//   read through the Mermaid map ONLY `:root` counts. That reader is not CSS: the
//                                export path's `parsePaletteVars` scans `:root`
//                                blocks out of the palette TEXT, so a `section`
//                                declaration is invisible to it and the miss still
//                                becomes the black sentinel.
//
// There is deliberately no allowlist. A token caught here has two honest exits and
// both are cheap: derive it (add the contract row), or give the read its
// `var(--x, <fallback>)` — which is the same choice `--cat-N-text` already made,
// and why that family does not appear here despite having no :root default.
const NO_SAFE_DEFAULT_MAP_READERS = ['lib/plugins/mermaid/shared/mermaid-theme-map.js'];

/**
 * `{ selector, body }` rule blocks, brace-aware, comments stripped — RECURSING
 * THROUGH AT-RULES. A `:root` default wrapped in `@media`, `@supports`, `@layer` or
 * `@container` is still a default, and the first cut only read top level: wrapping
 * `base.tokens.css` in `@layer tokens { … }` produced 15 false positives on a gate
 * with no allowlist, and HARD RULE #26 says a coordinated layer-activation pass is
 * anticipated. `@keyframes` is skipped — its `from`/`to`/percent preludes are not
 * selectors.
 *
 * `body` is the block's own text with any NESTED rule removed, so a declaration
 * inside `section { &.dark { … } }` is not harvested as the outer selector's.
 */
function cssRuleBlocks(css, { _depth = 0 } = {}) {
  const s = stripComments(css);
  const out = [];
  let depth = 0;
  let start = 0;
  let prelude = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{') {
      if (depth === 0) { prelude = s.slice(start, i).trim().replace(/\s+/g, ' '); start = i + 1; }
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const body = s.slice(start, i);
        if (prelude.startsWith('@')) {
          const name = prelude.slice(1).split(/[\s({]/)[0].toLowerCase();
          // A conditional/grouping at-rule wraps real rules — descend. Keyframes do not.
          if (name !== 'keyframes' && name !== 'font-face' && _depth < 6) {
            out.push(...cssRuleBlocks(body, { _depth: _depth + 1 }));
          }
        } else {
          out.push({ selector: prelude, body });
        }
        start = i + 1;
      }
    }
  }
  return out;
}

/** A block body with every NESTED rule stripped, so only its own declarations remain. */
function ownDeclarations(body) {
  let out = '';
  let depth = 0;
  for (const ch of body) {
    if (ch === '{') { depth++; continue; }
    if (ch === '}') { depth--; continue; }
    if (depth === 0) out += ch;
  }
  return out;
}

/**
 * True for a selector that applies UNCONDITIONALLY at the document root — the only
 * kind that is a default for the Mermaid map's reader. `:root:root` (a11y-base's
 * specificity hard pin) and `:where(:root)` (a zero-specificity default) both
 * qualify; `:root.print` does not, because it waits for a class. One part of a
 * selector LIST is enough: `:root, section { … }` declares at the root.
 */
function isUnconditionalRoot(selector) {
  return splitTopLevel(selector).some((part) => {
    const bare = part.trim().replace(/:(?:where|is)\(\s*:root\s*\)/g, ':root');
    return /^(:root)+$/.test(bare);
  });
}

/**
 * True for a selector that applies unconditionally to EVERY SLIDE — `:root`, or the
 * bare `section` slide root. A declaration here is a real default for anything read
 * through CSS (every slide is a `section`, and slide content inherits from it), but
 * NOT for the Mermaid map, whose reader parses `:root` blocks out of the palette
 * text and never sees a `section` rule. `section.print` does not qualify: it waits
 * for a band.
 */
function isSlideRoot(selector) {
  if (isUnconditionalRoot(selector)) return true;
  return splitTopLevel(selector).some((part) => {
    const bare = part.trim().replace(/:(?:where|is)\(\s*section\s*\)/g, 'section');
    return bare === 'section';
  });
}

/** Custom-property names declared under `accept`-ed selectors in one stylesheet. */
function scopedTokens(css, accept) {
  const names = new Set();
  for (const { selector, body } of cssRuleBlocks(css)) {
    if (!accept(selector)) continue;
    for (const m of ownDeclarations(body).matchAll(/(?:^|[;{])\s*--([\w-]+)\s*:/g)) names.add(m[1]);
  }
  return names;
}

/** Custom-property names declared under an unconditional `:root` in one stylesheet. */
function rootScopedTokens(css) {
  return scopedTokens(css, isUnconditionalRoot);
}

/** Custom-property names declared at `:root` OR on the bare `section` slide root. */
function slideScopedTokens(css) {
  return scopedTokens(css, isSlideRoot);
}

/**
 * The enclosing rule prelude for every byte offset in `css`, as sorted
 * `{ start, end, selector }` ranges. Offsets are preserved (comments are BLANKED,
 * not removed), so a range can be matched against a `RegExp.index` from the same
 * text. At-rules contribute their inner rules, not themselves.
 */
function ruleRanges(css, from = 0, out = [], depth = 0) {
  let d = 0;
  let start = 0;
  let prelude = '';
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      if (d === 0) { prelude = css.slice(start, i).trim().replace(/\s+/g, ' '); start = i + 1; }
      d++;
    } else if (ch === '}') {
      d--;
      if (d === 0) {
        if (prelude.startsWith('@')) {
          const name = prelude.slice(1).split(/[\s({]/)[0].toLowerCase();
          if (name !== 'keyframes' && name !== 'font-face' && depth < 6) {
            ruleRanges(css.slice(start, i), from + start, out, depth + 1);
          }
        } else {
          out.push({ start: from + start, end: from + i, selector: prelude });
        }
        start = i + 1;
      }
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * True for a `:root` block the EXPORT PATH actually parses. `parsePaletteVars`
 * (lattice.js) matches `/:root\s*\{/`, so `:root` must sit immediately
 * before the brace: `:root {` and `:root:root {` qualify, `:root, section {` and
 * `:where(:root) {` do NOT — the reader never sees them. The gate used to treat all
 * four as equivalent, which is MORE PERMISSIVE THAN THE READER IT MODELS: 12 tokens
 * in `base.tokens.css`'s `:root, section` block are already counted as `:root`
 * defaults and are invisible to the export. None is a map token today; adding a
 * `--c-*` or `--diagram-*` there would have been excused by the gate and
 * black-sentinelled by the export.
 */
function isExportParsedRoot(selector) {
  return /(^|[\s,])(:root)+\s*$/.test(String(selector).trim());
}

/**
 * Every `var(--name)` read in `css` that carries NO SAFE fallback, as
 * `name → [{ where, kind, rootRead }, …]`.
 *
 * Comments are blanked with `stripCommentsKeepOffsets`, NOT deleted: deleting them
 * removes their newlines too, so every reported line number came out shifted by the
 * comment volume above it. The first cut of this arm did exactly that, and the wrong
 * number was copied out of its output into a decision record before anyone read the
 * file it pointed at.
 *
 * `rootRead` records whether the read is made INSIDE an unconditional `:root` block,
 * because that decides which defaults can rescue it. Custom properties resolve on
 * the element that USES them, and `:root` is `html` — an ANCESTOR of `section` — so
 * a `section { --x: … }` default never reaches a `var(--x)` read inside a `:root`
 * rule. `--spectrum` and `--spectrum-vertical` are read exactly there
 * (`base.variants.css`'s `--sp-fill-rainbow-*`), so deciding this per TOKEN rather
 * than per READ would have let one `section` declaration excuse the very tokens
 * whose absence loses the canvas. Verified in Chromium: with the default on
 * `section` and the read at `:root`, the whole `background` shorthand computes to
 * `none`.
 *
 * A fallback is only as safe as what it RESOLVES to, which is not a syntactic
 * property. `var(--x, )` and `var(--x, var(--never-declared))` are invalid at
 * computed-value time — the exact failure this gate exists to prevent — while
 * `var(--cat-1-texture, var(--cat-1-pale))` is completely safe because `--cat-1-pale`
 * is itself contract-guaranteed. So each read carries its fallback CHAIN and the
 * chain is resolved in `noSafeDefaultTokens`, where the contract and the engine
 * defaults are in scope. A chain ending in a literal is safe outright and is not
 * recorded at all.
 */

/** The matching `)` for the `(` at `open`, or -1. */
function matchParen(s, open) {
  let d = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') d++;
    else if (s[i] === ')' && --d === 0) return i;
  }
  return -1;
}

/**
 * Parse the inside of a `var(…)` → `{ token, chain, endsLiteral }`. `chain` is the
 * fallback tokens in order; `endsLiteral` is true when the chain bottoms out in
 * anything that is not another bare `var()`.
 */
function parseVarChain(inner) {
  const m = String(inner).match(/^\s*--([\w-]+)\s*(?:,([\s\S]*))?$/);
  if (!m) return null;
  const rest = (m[2] ?? '').trim();
  if (m[2] === undefined) return { token: m[1], chain: [], endsLiteral: false };
  if (!rest) return { token: m[1], chain: [], endsLiteral: false }; // `var(--x, )`
  if (rest.startsWith('var(')) {
    const close = matchParen(rest, 3);
    const nested = close === -1 ? null : parseVarChain(rest.slice(4, close));
    if (nested) return { token: m[1], chain: [nested.token, ...nested.chain], endsLiteral: nested.endsLiteral };
  }
  return { token: m[1], chain: [], endsLiteral: true };
}

function bareVarReads(css, label, into = new Map()) {
  const s = stripCommentsKeepOffsets(css);
  const ranges = ruleRanges(s);
  const selectorAt = (idx) => {
    for (const r of ranges) if (idx >= r.start && idx < r.end) return r.selector;
    return null; // outside any rule — a bare declaration list; treat as root-scoped
  };
  for (let i = s.indexOf('var('); i !== -1; i = s.indexOf('var(', i + 1)) {
    const close = matchParen(s, i + 3);
    if (close === -1) continue;
    const parsed = parseVarChain(s.slice(i + 4, close));
    if (!parsed) continue;
    const line = s.slice(0, i).split('\n').length;
    const selector = selectorAt(i);
    if (!into.has(parsed.token)) into.set(parsed.token, []);
    // A chain terminating in a LITERAL is recorded, flagged, NOT skipped. It always
    // resolves, so `noSafeDefaultTokens` still treats it as rescued and the main gate's
    // behavior is unchanged — but the #1545 LEDGER has to see it, because
    // `var(--x, var(--y, transparent))` is a cheap-exit fallback pointing at --y, and
    // skipping it let a sanctioned token be silently re-pointed at a different-contract
    // token with the gate green (found by the adversarial trio, HARD RULE #25).
    into.get(parsed.token).push({
      where: `${label}:${line}`,
      kind: 'css',
      rootRead: selector === null || isUnconditionalRoot(selector),
      chain: parsed.chain,
      endsLiteral: parsed.endsLiteral,
    });
  }
  return into;
}

/**
 * Every token the token→Mermaid map reads. Sourced from the map's OWN
 * `diagramThemeTokens()`, which the module documents as being "for gates that audit
 * coverage", rather than re-scraped with a `{ var: '…' }` regex (HARD RULE #15).
 *
 * STATED HONESTLY: the regex was not producing a wrong answer. Both extractions
 * return the same 38 tokens today, because every `joinVars` name also appears as a
 * `var:` entry elsewhere in the map — an earlier version of this comment claimed the
 * regex "missed joinVars entries", and it did not. The switch buys robustness, not a
 * bug fix: a `joinVars`-only token, a nested entry, or Biome reformatting a quote
 * would each have blinded the regex silently, and this arm is the ONLY path into the
 * gate for `--mermaid-container` / `--mermaid-container-edge`, which have no bare CSS read at
 * all.
 */
function mermaidMapTokenReads(tokens, label, into = new Map()) {
  for (const name of tokens) {
    if (!into.has(name)) into.set(name, []);
    into.get(name).push({ where: label, kind: 'map' });
  }
  return into;
}

/**
 * The tokens with no safe default that are read without one. Pure, so the gate can
 * be bitten with synthetic input instead of only asserted empty over the shipped
 * tree.
 *
 * THE DECISION IS PER READ, not per token, because which defaults can rescue a read
 * depends on where the read is:
 *
 *   a MAP read            only an export-parsed `:root` block rescues it — that
 *                         reader scans the palette TEXT with `/:root\s*\{/`, so a
 *                         `section` rule, a `:root, section` list and a
 *                         `:where(:root)` wrapper are all invisible to it.
 *   a CSS read at :root   only a `:root` default rescues it. `section { --x }` is
 *                         set on a DESCENDANT of `:root`, so it cannot reach a
 *                         `var(--x)` written inside a `:root` rule.
 *   any other CSS read    `:root` or the bare `section` slide root both rescue it.
 *
 * One unrescued read is enough to report the token.
 */
function noSafeDefaultTokens({ themeTokens, rootDefaults, slideDefaults, mapDefaults, bareReads, contract }) {
  const defaulted = (name, read) => {
    if (read.kind === 'map') return (mapDefaults ?? rootDefaults).has(name);
    if (read.rootRead) return rootDefaults.has(name);
    return slideDefaults.has(name);
  };
  // A read is rescued by a default the reader can reach — on the token itself, or on
  // any token its fallback chain falls through to. A chain token that is CONTRACT
  // -guaranteed rescues it too: every theme emits it, so the chain always resolves.
  // `endsLiteral` reads are recorded now (so the #1545 ledger can compare their chain), and
  // a chain bottoming out in a literal ALWAYS resolves — so it is rescued here, exactly as
  // it was when such reads were skipped outright. The main gate's population is unchanged.
  const rescued = (name, read) =>
    defaulted(name, read) || read.endsLiteral === true
    || (read.chain ?? []).some((c) => contract.has(c) || defaulted(c, read));
  return [...bareReads.keys()]
    .filter((t) => {
      if (!themeTokens.has(t) || contract.has(t)) return false;
      return bareReads.get(t).some((r) => !rescued(t, r));
    })
    .sort();
}

/**
 * The tokens that take `checkNoSafeDefaultTokens`'s SECOND exit — a theme token, absent
 * from `REQUIRED_TOKENS`, whose every read is rescued ONLY by a `var()` fallback.
 *
 * WHY THIS LIST EXISTS (#1545). The gate offers two honest exits when it fires: derive
 * the token (an hour of color work) or give the read a fallback (ten seconds). The second
 * is HARD-RULE-#3-legal and permanently removes the token from the gate's view, because a
 * read with a resolving fallback is not reported by design. That is the exact construction
 * that produced the defect the gate exists to prevent: `--cat-N-text` carried a fallback at
 * every read, was gated by `checkCatInkFallback`, and was STILL missing from the generator
 * for a year — degrading onto `--cat-N-edge`, a value repaired to the 3:1 GRAPHICAL floor
 * and then painted as label text needing 4.5:1. Measured in
 * 2026-08-10-no-safe-default-token-contract.md: 176 of 200 sampled `brand-mono` themes
 * carried a sub-AA label that way.
 *
 * So this is NOT an allowlist for shipping broken — the gate's no-allowlist stance on the
 * DERIVE exit is deliberate and unchanged. It is a ledger for the CHEAP exit, so taking it
 * is a recorded decision rather than a silent one. Fails BOTH ways, like SANCTIONED_MARGINS
 * / SANCTIONED_HEX: an unlisted token is an error, and a listed token that no longer takes
 * the exit is a stale entry that must be removed.
 *
 * The bar for an entry: say what the fallback LANDS ON and why that value carries the same
 * contract the read needs. `--cat-N-text`'s did not — that is the whole lesson.
 */
const SANCTIONED_FALLBACK_READS = [
  {
    token: 'ramp-ink',
    fallback: 'chart-cat-1-ink',
    why:
      'a sequential ramp\'s EDGE ink (the line etch draws round a heatmap cell or a map region), OPTIONAL by design: a ' +
      'palette names one only when its ramp rides a hue other than its first category (carbone names its green, #3360 ' +
      'D2). Without one the read lands on the first category\'s own ink, which is the edge every ramp drew before the ' +
      'hook existed. The ramp\'s FILLS read no hook: they are the theme\'s curated --seq-N (THEME 1.0 §4.1).',
  },
  ...Array.from({ length: 8 }, (_, i) => ({
    token: `chart-cat${i + 1}-ink`,
    fallback: `cat-${i + 1}-text`,
    why:
      'a category\'s hue as TEXT on the slide. A palette that curates a chart cycle commits it (tools/derive-chart-cat-ink.js, ' +
      'AA on --bg and --bg-alt); one that does not (a Studio theme, an outside one) lands on --cat-N-text, the same job by the ' +
      'same solver against the same two surfaces (tools/derive-cat-ink.js, lib/theme/derive.js), and since token system T4 ' +
      '(#3562) the same hue (cat-ramps.test.js, one hue per slot). So the fallback carries the read\'s full 4.5:1 contract. ' +
      'It replaced a color-mix toward the heading ink (T5). T6 folds the two names into one.',
  })),
  // (`on-seq-N` left this ledger when THEME 1.0 required it, spec/THEME-1.0.md §4.1: a required token is not a fallback-only read.)
  {
    token: 'risk-critical-step-ink',
    fallback: 'on-fail-mark',
    why:
      'the risk matrix critical key number, read only where relative color is missing (Safari 17.5-17.x, Firefox ' +
      '120-127). The step ink is OPTIONAL by design: a palette names one only when its one curated ink does not clear ' +
      'its darker dark-face critical band (the a11y palettes name black). Without one the read lands on --on-fail-mark, ' +
      'the fail ink, which is the same text-on-the-fail-fill contract and the exact ink main painted this number with, ' +
      'so a palette that does not name one keeps its behavior. Held by chart-finish-css.test.js (4.5:1 on both faces of every ' +
      'a11y palette).',
  },
  ...Array.from({ length: 12 }, (_, i) => ({
    token: `cat-${i + 1}-texture`,
    fallback: `cat-${i + 1}-pale`,
    why:
      'the texture channel is OPTIONAL by design: a texture is redundant encoding layered ' +
      'over a categorical fill, so falling back to that slot\'s own fill is the un-textured ' +
      'rendering, which is exactly what a non-texture theme should look like. The fallback ' +
      'lands on a CONTRACT token with the same role, not on a different one — unlike ' +
      '--cat-N-text, which fell onto a value repaired to the 3:1 graphical floor and was then ' +
      'painted as 4.5:1 label text. Whether a GENERATED theme should carry a texture channel ' +
      'at all is a live design question, not a defect in this fallback: only four pattern ' +
      'sets exist and each bakes a literal gray/concrete ramp in lib/core/accessibility-' +
      'textures.js, so a derived theme cannot point at one without gray chips that contradict ' +
      'its own --cat-N-pale. Tracked in #1562; see engineering/textures.md.',
  })),
  {
    token: 'spectrum-solid',
    fallback: 'field-accent',
    why:
      'a per-theme OVERRIDE, not a required slot. `--spectrum-solid` exists only so a theme ' +
      'whose accent is too near-black to read as a bar (onyx, concrete) can name a different ' +
      'hue for the solid spectrum style; every other theme wants the ink that reads on the ' +
      'frame\'s field. That is `--field-accent` (base.finish.css): `--accent` on every ordinary ' +
      'slide, and the on-accent / on-tint ink on the six split covers that paint the accent or ' +
      'a category tint (#2305), where an accent bar is accent on accent. The fallback IS the ' +
      'intended value for the common case, so a theme omitting it is correct rather than degraded.',
  },
  {
    token: 'on-bg-inverse-muted',
    fallback: 'text-muted',
    why:
      'a per-theme OVERRIDE, not a required slot. The header, footer and page number on a dark ' +
      'bookend panel (title, closing, divider; base.modifiers.css) read it before --text-muted, ' +
      'which on those panels resolves to the theme\'s dark-scheme muted ink. That ink is the ' +
      'right chrome ink wherever the panel is near-black, which is every theme but indaco; indaco ' +
      'paints brand navy and names its own lift. The fallback carries the SAME contract the read ' +
      'needs, and that is gated rather than asserted: test/unit/palette/contrast.test.js pins the ' +
      'bookend rule that reads this token, and holds the chrome ink it names (this token, else ' +
      '--text-muted in the dark scheme) to 4.5:1 on ' +
      '--bg-inverse for every theme in both modes, so a theme that omits the token while its ' +
      'muted ink fails on its panel turns that test red (found 2026-11-09 by tools/type-voice-audit.mjs).',
  },
];

/**
 * Tokens whose reads are ALL rescued, and where at least one read is rescued ONLY by a
 * fallback chain rather than by an engine default — i.e. the ones sitting in the gate's
 * blind spot because someone took (or inherited) the cheap exit.
 *
 * Deliberately narrower than the issue's own population. #1545 counts "declared by shipped
 * palettes, absent from REQUIRED_TOKENS, and read only with fallbacks", which is 17 tokens
 * and reproduces exactly. This adds one term — that NO engine default rescues the read —
 * which drops the ones whose fallback is incidental (the three --marp-slide-*-color) and
 * leaves 13. A token the engine also defaults is not taking this exit at all: its reads
 * resolve whether or not anyone wrote a fallback, so a ledger row for it would carry no
 * decision.
 *
 * --code-inline WAS in that dropped set and no longer is, which is worth recording
 * because the change looks like a regression and is the opposite. Its engine default
 * (`--code-inline: var(--accent)` in base.tokens.css) was deleted on 2026-08-17: on the
 * CLI path that default was concatenated AFTER the palette and beat every theme's own,
 * deeper value, shipping a 4.36:1 chip on a card. The token is now in REQUIRED_TOKENS and
 * derived, so it leaves this population by the front door — contract membership — rather
 * than by an engine default rescuing a read nobody audited.
 *
 * EVERY via-chain read is returned, not just the first. The ledger checks each one against
 * the fallback it claims, and a divergent chain on read #12 of 19 is exactly the silent
 * drift this exists to catch.
 */
function fallbackOnlyTokens({ themeTokens, rootDefaults, slideDefaults, mapDefaults, bareReads, contract }) {
  const defaulted = (name, read) => {
    if (read.kind === 'map') return (mapDefaults ?? rootDefaults).has(name);
    if (read.rootRead) return rootDefaults.has(name);
    return slideDefaults.has(name);
  };
  // Taking the cheap exit means the fallback routes through ANOTHER TOKEN — that is the
  // shape that can silently drift onto a different contract, which is what --cat-N-text did.
  // A chain through a token counts even when it bottoms out in a literal
  // (`var(--x, var(--y, transparent))`), because the re-point to --y is the risk and the
  // literal tail merely hid it from the scanner (found by the red team).
  //
  // A fallback that is an inline EXPRESSION with no token hop — `var(--x, #ccc)`, or
  // `var(--chart-cat1-ink, color-mix(… var(--text-heading)))` — is deliberately NOT in this
  // population. There is no second token for it to drift onto: the fallback is the value,
  // written at the read. Requiring a ledger row for it would tax the safest form of the
  // pattern and say nothing a reviewer could act on.
  const rescuedByChain = (read) =>
    (read.chain ?? []).some((c) => contract.has(c) || defaulted(c, read))
    || (read.endsLiteral === true && (read.chain ?? []).length > 0);
  const out = [];
  for (const token of [...bareReads.keys()].sort()) {
    if (!themeTokens.has(token) || contract.has(token)) continue;
    const reads = bareReads.get(token);
    // An unrescued read means the gate itself fires; that is the loud path, not this one.
    if (reads.some((r) => !defaulted(token, r) && !rescuedByChain(r))) continue;
    const viaChain = reads.filter((r) => !defaulted(token, r) && rescuedByChain(r));
    if (viaChain.length) {
      out.push({
        token,
        where: viaChain[0].where,
        chain: viaChain[0].chain ?? [],
        reads: viaChain.map((r) => ({ where: r.where, chain: r.chain ?? [] })),
      });
    }
  }
  return out;
}

function checkNoSafeDefaultTokens(errors, { themesDir = THEMES_DIR, libDir = LIB_DIR } = {}) {
  const declared = themesDir === THEMES_DIR ? listThemeManifests() : null;
  const themeFiles = declared
    ? [...declared.keys()].sort().map((n) => path.join(themesDir, n, `${n}.css`)).filter((f) => fs.existsSync(f))
    : themeEntries(themesDir).filter((f) => f.endsWith('.css')).sort().map((f) => themePath(themesDir, f));
  if (!themeFiles.length) {
    errors.push('checkNoSafeDefaultTokens found no palettes to read the theme token vocabulary from — the contract is unverifiable.');
    return;
  }
  const themeTokens = new Set();
  for (const f of themeFiles) for (const t of rootScopedTokens(fs.readFileSync(f, 'utf8'))) themeTokens.add(t);

  const rootDefaults = new Set();
  const slideDefaults = new Set();
  const mapDefaults = new Set();
  const bareReads = new Map();
  let cssFiles = 0;
  for (const f of listCssFiles(libDir)) {
    const css = fs.readFileSync(f, 'utf8');
    cssFiles += 1;
    for (const t of rootScopedTokens(css)) rootDefaults.add(t);
    for (const t of slideScopedTokens(css)) slideDefaults.add(t);
    for (const t of scopedTokens(css, isExportParsedRoot)) mapDefaults.add(t);
    bareVarReads(css, relPosix(ROOT, f), bareReads);
  }
  let mapTokens = 0;
  for (const rel of NO_SAFE_DEFAULT_MAP_READERS) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) {
      errors.push(`checkNoSafeDefaultTokens expected a token-map reader at ${rel} and it is gone — either restore it or drop it from NO_SAFE_DEFAULT_MAP_READERS.`);
      continue;
    }
    let tokens;
    try {
      tokens = require(full).diagramThemeTokens();
    } catch (err) {
      // An uncaught throw here takes EVERY gate in this file down with a raw
      // TypeError. Name the contract that broke instead.
      errors.push(`checkNoSafeDefaultTokens could not read the token list from ${rel} — it must export \`diagramThemeTokens()\` returning the palette tokens its map reads (${err.message}).`);
      continue;
    }
    if (!Array.isArray(tokens) || !tokens.length) {
      errors.push(`checkNoSafeDefaultTokens got no tokens from ${rel}'s diagramThemeTokens(). That arm is the ONLY path into this gate for --mermaid-container and --mermaid-container-edge (they have no bare CSS read at all), so an empty list silently drops the two tokens whose absence paints black boxes.`);
      continue;
    }
    mapTokens += tokens.length;
    mermaidMapTokenReads(tokens, rel, bareReads);
  }
  // FAIL LOUD ON AN EMPTY SCAN. Each input is an intersection term, so any of them
  // coming back empty makes the gate report clean — the failure mode where a gate is
  // also a claim. A regex change, a moved directory, or a renamed export must read
  // as broken here, not as green.
  if (!themeTokens.size || !rootDefaults.size || !bareReads.size || !cssFiles || !mapTokens) {
    errors.push(
      'checkNoSafeDefaultTokens scanned successfully but came back with an empty input set ' +
      `(theme tokens ${themeTokens.size}, engine :root defaults ${rootDefaults.size}, bare reads ${bareReads.size}, ` +
      `lib CSS files ${cssFiles}, map tokens ${mapTokens}) — every one of those is an intersection term, so an ` +
      'empty one silently makes this gate pass. Something moved or stopped parsing; fix the scan rather than ' +
      'trusting the green.',
    );
    return;
  }

  const contract = new Set(require('../lib/theme/derive.js').requiredTokenList());
  const missing = noSafeDefaultTokens({ themeTokens, rootDefaults, slideDefaults, mapDefaults, bareReads, contract });
  if (missing.length) {
    const shown = missing.slice(0, 6).map((t) => `--${t} (${bareReads.get(t)[0].where})`).join(', ');
    errors.push(
      `${missing.length} token(s) have NO SAFE DEFAULT — shipped palettes declare them, lib/ reads them with no ` +
      `var() fallback, and the engine declares no default those reads can reach — yet REQUIRED_TOKENS in ` +
      `lib/theme/derive.js does not promise them: ${shown}${missing.length > 6 ? `, +${missing.length - 6} more` : ''}. ` +
      'A theme generated outside this repo (the Studio) therefore ships without them, and a miss does not degrade: ' +
      'the Mermaid map substitutes a black sentinel that renders, and a bare read inside a `background:` shorthand ' +
      'invalidates the whole declaration. Either derive the token in deriveTheme and add it to REQUIRED_TOKENS, or ' +
      'give every read a `var(--x, <fallback>)` that terminates in a literal. There is no allowlist — and note ' +
      'which exit you are taking: the fallback exit is what --cat-N-text already does, and it is exactly how the ' +
      'ink tier went missing from the generator for a year without any gate noticing.',
    );
  }

  // ── The SECOND exit, made auditable (#1545) ────────────────────────────────
  // Taking the cheap exit is legitimate; taking it SILENTLY is what let the ink tier sit
  // outside the contract for a year. Every token now in that blind spot must carry a
  // justification here, and a justification that no longer describes reality must go.
  //
  // Scoped to the REAL palettes: the ledger is a global constant describing the shipped
  // tree, so comparing it against a synthetic `themesDir` would emit a stale error per
  // entry for every token that dir happens not to declare. That seam exists so the gate
  // can be bitten with synthetic input; keep it usable.
  if (themesDir !== THEMES_DIR) return;

  const fallbackOnly = fallbackOnlyTokens({ themeTokens, rootDefaults, slideDefaults, mapDefaults, bareReads, contract });
  const sanctioned = new Map(SANCTIONED_FALLBACK_READS.map((s) => [s.token, s]));
  if (sanctioned.size !== SANCTIONED_FALLBACK_READS.length) {
    const seen = new Set();
    const dupes = new Set();
    for (const { token } of SANCTIONED_FALLBACK_READS) {
      if (seen.has(token)) dupes.add(token);
      seen.add(token);
    }
    errors.push(`duplicate SANCTIONED_FALLBACK_READS entries in tools/check-ownership.js: ${[...dupes].map((t) => `--${t}`).join(', ')}. One row per token, or the justifications can disagree with each other.`);
  }
  const unlisted = fallbackOnly.filter((f) => !sanctioned.has(f.token));
  if (unlisted.length) {
    const shown = unlisted.slice(0, 6).map((f) => `--${f.token} (${f.where} → ${f.chain.map((c) => `--${c}`).join(' → ') || 'literal'})`).join(', ');
    errors.push(
      `${unlisted.length} theme token(s) are outside REQUIRED_TOKENS and invisible to the no-safe-default gate ` +
      `because every read carries a var() fallback, with no record of that being a decision: ${shown}` +
      `${unlisted.length > 6 ? `, +${unlisted.length - 6} more` : ''}. That is the gate's CHEAP exit, and it is ` +
      'the exact construction that produced the defect the gate exists to prevent — --cat-N-text had a fallback at ' +
      'every read and was still missing from the generator for a year, degrading onto a value repaired to the 3:1 ' +
      'graphical floor and then painted as 4.5:1 label text. Either derive the token, or add it to ' +
      'SANCTIONED_FALLBACK_READS in tools/check-ownership.js saying what the fallback LANDS ON and why that value ' +
      'carries the same contract the read needs (a record, not a waiver — same idiom as SANCTIONED_MARGINS/#20 and ' +
      'SANCTIONED_PREVIEW_BUILDERS/#22).',
    );
  }

  // A sanction goes wrong in TWO ways, and only one of them is the token disappearing.
  // The other is the token still being fallback-only while the fallback it claims has
  // changed underneath it — re-point `var(--cat-1-texture, var(--cat-1-pale))` at
  // `--cat-1-edge` and every other arm here stays green (the chain still resolves, the
  // token is still fallback-only) while the recorded justification, which says in as many
  // words that it lands on the same-role token and NOT on a mark, becomes false. That is
  // the --cat-N-text construction exactly, so the `fallback` field is CHECKED, not just
  // recorded, on EVERY via-chain read rather than the first.
  const byToken = new Map(fallbackOnly.map((f) => [f.token, f]));
  const stale = [];
  for (const s of SANCTIONED_FALLBACK_READS) {
    const live = byToken.get(s.token);
    if (!live) { stale.push(`--${s.token}`); continue; }
    const wrong = live.reads.filter((r) => (r.chain[0] ?? null) !== s.fallback);
    if (wrong.length) {
      const shown = wrong.slice(0, 3).map((r) => `${r.where} → ${r.chain.length ? `--${r.chain[0]}` : 'literal'}`).join(', ');
      errors.push(
        `SANCTIONED_FALLBACK_READS says --${s.token} falls back to --${s.fallback}, but ${wrong.length} of ` +
        `${live.reads.length} read(s) fall back to something else: ${shown}${wrong.length > 3 ? ', …' : ''}. ` +
        'Either restore the fallback, or rewrite the entry — a justification that names the wrong target is how ' +
        '--cat-N-text degraded onto the 3:1 graphical floor while every gate stayed green.',
      );
    }
  }
  if (stale.length) {
    errors.push(
      `${stale.length} stale fallback sanction(s) in tools/check-ownership.js — ${stale.join(', ')} no longer reach ` +
      'the gate through a fallback-only read (derived, reads changed, or the palettes stopped declaring them). ' +
      'Remove the SANCTIONED_FALLBACK_READS entries so the ledger stays honest.',
    );
  }
}

// Derived from the manifest schema (the contract's source of truth) — was a hand-mirror.
const ADAPT_MODES = new Set(require('../lib/components/manifest.schema.json').properties.adapt.properties.mode.enum);

/**
 * Carousel strategies that RESHAPE a member for the box, and therefore count as
 * `adapt.mode: "reflow"` on their own. Deliberately a short allowlist, not
 * "any `split.strategy`".
 *
 * The first cut accepted any strategy at all, and an independent checker showed
 * what that bought: 15 of 49 reflow-declaring components carry SOME strategy, so
 * all 15 auto-passed regardless of what they shipped — including `premise`, which
 * gained `cover-paginate` in the same change. Delete `premise`'s entire family
 * reflow block, the exact state this gate exists to make impossible, and the gate
 * stayed green. A gate that cannot catch the defect that motivated it is worse
 * than no gate, because it is also a claim.
 *
 * The line is whether the recipe changes a member's STRUCTURE for the box or
 * merely distributes members across pages:
 *   · cover-cards TRANSPOSES a table row into a card with the column headers as
 *     labeled fields — a wide read-across table cannot paginate out of
 *     HORIZONTAL overflow, so the shape itself has to change. That is a reflow.
 *   · cover-paginate (premise, glossary, q-and-a, authority-chain,
 *     regulatory-update, statute-stack) puts a cover in front and splits the run.
 *     Every page renders the SAME composition as the unsplit slide. Useful, not a
 *     reflow — those components must show a real mechanism of their own.
 * Add a strategy here only with the transposition it performs written down.
 */
const RESHAPE_STRATEGIES = new Set(['cover-cards']);

/**
 * The count of chart row schemas whose transform still parses a row's spans with a reader of its own, not through the row
 * schema (`segno.row.rows.native`; lib/core/chart-rows.js `takeRecord`). Phase 2 of the chart authoring model moved them over
 * one by one and the count is 0: every chart with a row schema reads its record through `takeRecord`; phase 4 deletes the
 * bridge and the old-form branches. A ratchet, both ways: a chart that gains a row schema without `native` raises the count,
 * and the number can only rise on purpose. A chart marked `native` must read through `takeRecord` in its kernel, so the flag
 * cannot be decorative. (engineering/decisions/2026-10-14-chart-authoring-uniform-model.md §10; followups.d/2690-p1-chart-model-phase-2-reader.md)
 */
const PRIVATE_ROW_READER_BUDGET = 0;

function checkNativeRowReaders(manifests, errors, readKernel = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8'), budget = PRIVATE_ROW_READER_BUDGET) {
  let privateReaders = 0;
  for (const m of manifests) {
    const slot = m.segno?.row ?? m.segno?.cell;
    if (!slot?.rows) continue;
    if (slot.rows.native !== true) { privateReaders++; continue; }
    const rel = kernelModuleRel(manifestBucket(m), m.name);
    let src = '';
    try { src = readKernel(rel); } catch { /* reported below */ }
    if (!/\btakeRecord\(/.test(stripCodeComments(src))) { // a call, not a mention in a comment
      errors.push(`${m.name}: its row schema says \`native: true\`, but ${rel} never calls takeRecord, so the transform does not read the record through the row schema. Read it there, or drop the flag.`);
    }
  }
  if (privateReaders !== budget) {
    errors.push(
      `${privateReaders} chart row schemas read their rows with a private reader (no \`rows.native\`), and PRIVATE_ROW_READER_BUDGET in ` +
      `tools/check-ownership.js is ${budget}. ${privateReaders > budget ? 'A new row schema should read through takeRecord and chart-rows.js recordFields, and set `rows.native`.' : 'A chart moved to the shared reader: lower the budget to the new count in the same change.'}`);
  }
}


/**
 * Cross-check the adaptivity DECLARATION (manifest `adapt.mode`) against reality,
 * so the manifest can never silently drift from the code (the jank this replaces —
 * 7 charts that reflowed but declared nothing, with no gate to catch it). See
 * engineering/decisions/2026-06-20-adaptive-manifest-contract.md. Deterministic —
 * no rendering. Four rules:
 *
 *   1. COMPLETE   — every component declares a valid `adapt.mode`.
 *   2. ANTI-DRIFT — a component whose own CSS carries `@container … aspect-ratio`
 *      (the canonical box-local reflow signal) MUST be `reflow`. This is the
 *      enforceable core: CSS reflow can't masquerade as native. (JS/transform/
 *      mermaid reflowers have no such marker; they are author-declared `reflow`
 *      and render-backed by their transforms — out of this static gate's reach by
 *      design, documented in the decision doc.)
 *   3. CONSISTENT — `single-orientation` ⟺ the `orientation` field lists exactly
 *      one orientation; `native` must support BOTH (it adapts by scaling, so it
 *      can't be orientation-restricted).
 *   4. SANE       — `native` must NOT carry a `[data-family=…]` reflow rule (the
 *      contrapositive of rule 2, stated for a clear message).
 */
function checkAdaptDeclarations(manifests, errors) {
  // The family stamp the engine writes from the deck geometry (lib/adaptive/
  // families.js). This REPLACED `@container … aspect-ratio` in #1218 — a container
  // query measures the section's content box, which drifts off the deck aspect, so
  // the whole square tier was silently inert. Matching the attribute (not the
  // at-rule) is what keeps this gate seeing real reflow.
  const FAMILY_REFLOW = /\[data-family\s*=/;
  // The TEXT-ROOM rule (lib/base/base.elements.css, beside `container-name: lattice`): a width
  // query on the slide in `em` of its body size, which reflows by the characters a line holds.
  // It is not the retired aspect-ratio query: a width in `em` is exactly the content-box
  // measure #1218 found unsuitable for SHAPE and is the right one for TEXT. A component that
  // moved its family rules onto it still ships per-box layouts, so it counts as CSS reflow
  // (engineering/decisions/2026-10-28-fit-everywhere-model.md §13).
  const TEXT_ROOM_REFLOW = /@container\s+lattice\s*\(\s*width\s*</;
  // The shared chart-frame CSS carries a family reflow rule that restructures
  // `.chart-body` on tall boxes for EVERY chart-frame member — so a chart's reflow
  // can live there, not in its own styles.css. The anti-drift rule must see it, or a
  // chart could declare `native` while inheriting reflow (the false-negative the
  // maker-checker caught). Union it in for chart-bucket components, the way
  // checkVariantDeclaration unions base.modifiers.
  const chartFamilyCss = (() => {
    const p = path.join(ROOT, 'lib', 'plugins', 'chart-family', 'chart-family.styles.css');
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  })();
  for (const m of manifests) {
    const mode = m.adapt?.mode;
    if (!mode || !ADAPT_MODES.has(mode)) {
      errors.push(
        `${m.name}: missing/invalid adapt.mode (got ${JSON.stringify(mode)}). ` +
        `Declare one of: ${[...ADAPT_MODES].join(', ')}. See engineering/decisions/2026-06-20-adaptive-manifest-contract.md.`,
      );
      continue;
    }
    const cssPath = componentStylesPath(m);
    // COMMENT-STRIPPED. Every one of these tests asks "does this stylesheet carry a
    // reflow RULE", and a `[data-family="tall"]` quoted in prose is not one — these
    // files are heavily commented, and several comments quote the idiom precisely
    // because it is the thing being explained. Raw text would let a component keep
    // its `reflow` promise on the strength of a code sample in a comment.
    // `familyReflowingComponents` in check-family-tiers.js already did this; the two
    // gates were answering the same question different ways.
    const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
    let css = cssPath ? stripComments(readCssSource(cssPath)) : '';
    if (manifestBucket(m) === 'chart') css += `\n${stripComments(chartFamilyCss)}`;
    const hasContainerReflow = FAMILY_REFLOW.test(css) || TEXT_ROOM_REFLOW.test(css);
    // orientation defaults to BOTH when omitted (the manifest's documented default).
    const orientation = Array.isArray(m.orientation) ? m.orientation : ['landscape', 'portrait'];

    if (hasContainerReflow && mode !== 'reflow') {
      errors.push(
        `${m.name}: declares adapt.mode "${mode}" but its CSS uses \`[data-family=…]\` ` +
        `or a text-room \`@container lattice (width < …)\` rule (box reflow) — must be "reflow". ` +
        `Fix the manifest or remove the rule.`,
      );
    }
    // …AND THE OTHER DIRECTION. The check above only ever caught CSS-without-a-
    // declaration; a manifest could claim `reflow` and ship NO reflow rule at all and
    // this gate stayed silent. Six components were in exactly that state — `premise`
    // rendered its landscape `1fr auto` split in a 980px-wide fluid box, so the lede
    // column wrapped one word per line and each ladder row's `10.9375cqi` name column
    // truncated "Remember" to "R…". The manifest is the machine-readable contract the
    // docs and authoring agents read, so an unkept promise there is worse than an
    // undeclared behavior: it actively tells a consumer the component adapts.
    //
    // ALL THREE mechanisms the schema recognizes, not just the CSS one. `reflow` is
    // defined as "ships DISTINCT per-family structural layouts (via `[data-family=…]`
    // CSS, a `*.transform.js` that branches geometry on orientation, or the mermaid
    // reorient)". A CSS-only check is a FALSE POSITIVE machine: `diagram` carries no
    // layout CSS at all and reflows through `lib/plugins/mermaid/shared/reorient.js`,
    // which rewrites a flowchart's direction token LR→TB on a portrait box. Checking
    // only for `[data-family=]` would have demanded it re-declare itself `native`,
    // i.e. the gate would have driven a TRUE declaration into a false one.
    //
    // `[data-orientation]` counts as CSS reflow too — it is the older deck-wide stamp
    // and several components legitimately still use it (portrait ∪ square is exactly
    // the square ∪ tall ∪ strip set, so the two spellings select the same slides).
    const ORIENTATION_REFLOW = /\[data-orientation\s*=/;
    const cssReflow = hasContainerReflow || ORIENTATION_REFLOW.test(css);
    // A sibling transform that branches on the box (`*.transform.js` next to the
    // manifest), or a mermaid-bearing component, which the shared reorient covers.
    const dir = cssPath ? path.dirname(cssPath) : null;
    // Comment-stripped for the same reason as the CSS above — and note this arm
    // currently admits NO component that the CSS test would not already admit. It
    // is here because the schema names it as a mechanism, so a future transform
    // that branches geometry on the box must not be rejected; but it is untested
    // surface, and it is the loosest of the four. Tighten it before relying on it.
    const jsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const transformReflow = dir && fs.existsSync(dir)
      && fs.readdirSync(dir).filter((f) => f.endsWith('.transform.js')).some((f) => (
        /orientation|data-family|familyFor|portrait|reorient/.test(jsComments(fs.readFileSync(path.join(dir, f), 'utf8')))
      ));
    // STRUCTURAL, not a substring of the manifest. A first cut tested the whole
    // manifest JSON for /mermaid/i and quietly excused `video`, `image`, `scene`,
    // `journey` and `state-chart` — every one of which mentions Mermaid only in
    // PROSE ("reach for a Mermaid graph instead when…"). What actually makes the
    // reorient apply is the component authoring a mermaid FENCE, so test that.
    const mermaidReflow = /```\s*mermaid/i.test(`${m.skeleton || ''}\n${m.sample || ''}`);
    // A carousel RESHAPE recipe is the fourth mechanism, and it is box-conditional by
    // construction: auto-split is skipped outright on a landscape @size
    // (lattice.js `AUTOSPLIT_APPLIES`), so a `split.strategy` fires only on
    // square/tall/strip. `table` is the case — a wide read-across table cannot
    // paginate out of HORIZONTAL overflow, so `cover-cards` transposes each row into a
    // card with the column headers as labeled fields. That is "the box is
    // restructured, not just scaled" as squarely as any CSS rule; it simply keys on the
    // class carousel.js adds rather than on `[data-family]`. Verified it needs no CSS
    // tier as well: all five variants render at `size: mobile` with zero overflow, so
    // the native table degrades gracefully when the reshape does not run.
    const splitReflow = RESHAPE_STRATEGIES.has(m.split?.strategy);
    // A pane HOST is the fifth mechanism: on a square, portrait, story or mobile size the pane
    // carve (lib/core/panes.js `installPaneSplit`) turns its two panes into one slide each, and at
    // landscape a pairing that does not fit re-orients or splits the same way. The restructure is
    // engine-side, keyed on the manifest's `hosts: panes`, so the host ships no CSS or transform
    // of its own for it.
    const paneReflow = m.hosts === 'panes';
    if (mode === 'reflow' && !cssReflow && !transformReflow && !mermaidReflow && !splitReflow && !paneReflow) {
      errors.push(
        `${m.name}: declares adapt.mode "reflow" but ships NONE of the reflow mechanisms — ` +
        `no \`[data-family=…]\`/\`[data-orientation=…]\`/text-room \`@container lattice (width < …)\` CSS, no orientation-branching ` +
        `*.transform.js, no mermaid reorient, no carousel \`split.strategy\` reshape. ` +
        `It has one composition and paints it in every ` +
        `box, while the manifest tells authoring agents it adapts. Either ship the reflow, or ` +
        `declare the mode it actually has ("native" / "single-orientation"). See ` +
        `engineering/decisions/2026-06-20-adaptive-manifest-contract.md.`,
      );
    }
    if (mode === 'single-orientation' && orientation.length !== 1) {
      errors.push(
        `${m.name}: adapt.mode "single-orientation" requires the \`orientation\` field to list ` +
        `exactly one orientation (got [${orientation.join(', ')}]).`,
      );
    }
    if (mode === 'native' && orientation.length !== 2) {
      errors.push(
        `${m.name}: adapt.mode "native" must support BOTH orientations (it adapts by scaling), ` +
        `but \`orientation\` is [${orientation.join(', ')}]. Use "single-orientation" if it is deliberately one.`,
      );
    }
  }
}

// Every component must declare its layout-solver intent — `adapt.priority`, the
// slots/roles in importance order (what leads, what sheds first). The Fit Spine's
// solver chooses collapse / shed / split by READING this, never by inferring from
// content, so undeclared intent is a build error, not a silent default (the §4
// Munger inversion: a solver that guesses is worse than the overflow ring). The §6
// backfill brought all 52 components to coverage; this gate keeps it from
// regressing. `keepTogether` / `droppable` stay advisory (declared-or-justified-
// empty) — only `priority` is universally required. See
// engineering/decisions/2026-06-22-solver-intent-backfill.md.
function checkSolverIntentDeclared(manifests, errors) {
  for (const m of manifests) {
    const p = m.adapt?.priority;
    const ok = Array.isArray(p) && p.length > 0 && p.every((s) => typeof s === 'string' && s.length > 0);
    if (!ok) {
      errors.push(
        `${m.name}: missing adapt.priority — the layout solver refuses to act on undeclared ` +
        `intent (Fit Spine §4/§6). Declare slots/roles in importance order, highest first. ` +
        `See engineering/decisions/2026-06-22-solver-intent-backfill.md.`,
      );
    }
  }
}

// Every VISUALIZATION declares what its picture is drawn with — the `render`
// field (`svg` | `hybrid` | `html`) plus a `renderNote` justifying it. This is the
// COVERAGE half of the declare-derive-gate contract: it is static, so it lives in
// the browser-free `build:check` and fails the moment a visualization ships
// without the pair, or ships a note that only restates the enum. The TRUTH half —
// does the declaration match the rendered export — needs a real browser and lives
// in tools/check-render-nature.js (`npm run check:render-nature`).
//
// Two directions, because both silences are bad. A visualization that declares
// NOTHING leaves the question the field exists to answer unanswered. A
// NON-visualization that declares it anyway is worse: check-render-nature only
// derives the visualization family, so a stray `render` elsewhere would be exactly
// the ungated assertion this whole mechanism exists to prevent.
//
// See engineering/decisions/2026-07-27-render-nature-declaration.md.
const RENDER_NATURES = new Set(require('../lib/components/manifest.schema.json').properties.render.enum);
const RENDER_BUCKETS = new Set(['chart', 'diagram']);
// The substance floor. Read from the schema so the two can never disagree — and
// enforced HERE because nothing else enforces it: the manifest loader's only
// schema-derived check is on key NAMES, so `"minLength": 40` was decoration
// until this line existed. A floor is what actually kills the vacuous note; the
// pattern below only catches the handful of phrasings that clear it by padding.
const RENDER_NOTE_MIN = require('../lib/components/manifest.schema.json').properties.renderNote.minLength;
// A note that only names its own enum value explains nothing.
const EMPTY_NOTE = /^(it |this )?(component |layout )?(is |renders |renders as |draws |uses )?(pure |plain |all )?(svg|html|hybrid)\b[\s.]*$/i;

function checkRenderNature(manifests, errors) {
  for (const m of manifests) {
    const isViz = RENDER_BUCKETS.has(manifestBucket(m));
    const declared = m.render;
    const note = typeof m.renderNote === 'string' ? m.renderNote.trim() : '';

    if (!isViz) {
      if (declared !== undefined || m.renderNote !== undefined) {
        errors.push(
          `${m.name}: declares \`render\`/\`renderNote\` but is not a visualization (bucket ` +
          `"${manifestBucket(m)}", not chart/diagram). check-render-nature.js only derives the ` +
          `visualization family, so a declaration here would never be checked. Remove it.`,
        );
      }
      continue;
    }
    if (!RENDER_NATURES.has(declared)) {
      errors.push(
        `${m.name}: missing/invalid \`render\` (got ${JSON.stringify(declared)}). Every visualization ` +
        `declares what its picture is drawn with: ${[...RENDER_NATURES].join(' | ')}. ` +
        `Run \`npm run check:render-nature -- --report\` to see what it actually renders.`,
      );
    }
    if (!note) {
      errors.push(
        `${m.name}: declares \`render: ${JSON.stringify(declared)}\` with no \`renderNote\` — the field ` +
        `states the shape, the note states why. Name what each side is made of and what forced it.`,
      );
    } else if (note.length < RENDER_NOTE_MIN || EMPTY_NOTE.test(note)) {
      errors.push(
        `${m.name}: \`renderNote\` says nothing beyond \`render\` (${JSON.stringify(note)}; ` +
        `${note.length} chars, floor is ${RENDER_NOTE_MIN}). Say what forced the choice — a shared ` +
        `coordinate system, a measured box, arbitrary rotation, text that must stay selectable.`,
      );
    } else if (declared === 'hybrid' && !(/\bsvg\b/i.test(note) && /\bhtml\b/i.test(note))) {
      // BOTH words, not either. The seam is the entire value of the hybrid
      // verdict, and a one-sided note is worse than useless — "every visible part
      // is drawn as SVG" alongside `render: "hybrid"` is self-contradictory, and
      // an `||` here would have waved it through.
      errors.push(
        `${m.name}: \`render: "hybrid"\` but its \`renderNote\` names only one side ` +
        `(needs to say what is SVG *and* what is HTML). That boundary is the whole point of the ` +
        `hybrid value — an author needs to know which half animates and which half an SVG export ` +
        `leaves behind.`,
      );
    }
  }
}

// A chart's `kernel.figureClass` is a claim about the kernel's OUTPUT — the class
// on the figure root it emits — and the chart-frame wrap believes it: BODY_RE is
// built from the declared set, so a declaration that does not match what the
// kernel writes means the wrap never finds the body and the chart renders
// full-bleed, with no eyebrow, subtitle or caption. That is a slide that looks
// wrong rather than a build that goes red, which is exactly the silent failure
// the manifest block replaced (it was a literal alternation in chart-family.js
// before, with the same failure mode and four hand edits instead of one).
//
// Moving the declaration next to its kernel did not close it — only tying the two
// together does. So: the declared class must appear, as a class-attribute string,
// in the kernel's own source. Text matching, deliberately: deriving it would mean
// running each kernel over synthetic input and reading the root class back, which
// only tells you about the input you thought of. What text matching cannot see is
// a class ASSEMBLED at runtime (`'tempo-' + kind + '-strip'`); no kernel does
// that, and the arm below fails loudly if one starts, which is the right way to
// find out.
//
// It also enforces the two facts the `kernel` block does not declare: the kernel is at
// `<name>/<name>.transform.js` and exports `transformSection`. Since phase F the plugin that
// offers the slot declares both, once, for every filler (its `role` and `entry`).
// engineering/decisions/2026-09-01-manifest-driven-chart-dispatch.md.
// The bucket, the module role and the entrypoint are the chart family plugin's `kernel` slot
// (lib/plugins/chart-family, plugin-system §5 phase F), read from the plugin registry's data —
// never a second hand-kept bucket list beside the loader's.
const KERNEL_SLOT = require('../lib/plugins/extension-points.generated.json').kernel || null;
const KERNEL_BUCKETS_GATED = new Set(KERNEL_SLOT ? [KERNEL_SLOT.bucket] : []);
const kernelModuleRel = (bucket, name) => path.relative(ROOT, path.join(componentDir(name, COMPONENTS_DIR, bucket), `${name}.${KERNEL_SLOT.role}.js`));

function checkChartKernels(manifests, errors) {
  for (const m of manifests) {
    if (!m.kernel) continue;
    const bucket = manifestBucket(m);
    if (!KERNEL_BUCKETS_GATED.has(bucket)) continue;  // the loader already rejected it
    const rel = kernelModuleRel(bucket, m.name);
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      errors.push(
        `${m.name}: declares a \`kernel\` block but ${rel} does not exist. The dispatch ` +
        `registry requires that path by convention — the block is what makes the chart render.`);
      continue;
    }
    const src = fs.readFileSync(abs, 'utf8');
    // The export, not the declaration: `function transformSection(…)` is what a
    // kernel that FORGOT to export it still has. Match the shapes an export takes
    // — a shorthand or keyed entry inside `module.exports = { … }`, or a direct
    // `exports.transformSection =`.
    const exportsBlock = src.match(/module\.exports\s*=\s*\{[\s\S]*?\}\s*;/);
    const entry = KERNEL_SLOT.entry;
    const exported = new RegExp(`\\bexports\\.${entry}\\s*=`).test(src)
      || (exportsBlock && new RegExp(`(^|[{,\\s])${entry}\\s*(?:[,:}]|$)`, 'm').test(exportsBlock[0]));
    if (!exported) {
      errors.push(
        `${rel}: does not export \`${entry}\` — the family's one entrypoint. ` +
        `The generated registry would put \`undefined\` in the dispatch table and every ` +
        `${m.name} slide would throw at render time.`);
    }
    const declared = m.kernel.figureClass;
    if (typeof declared !== 'string') continue;  // the loader reports the shape error
    if (!src.includes(`class="${declared}"`)) {
      errors.push(
        `${m.name}: \`kernel.figureClass\` is "${declared}" but ${rel} never writes ` +
        `\`class="${declared}"\`. The chart-frame wrap builds its body matcher from the ` +
        `declaration, so a mismatch renders the figure UNFRAMED — full-bleed, no eyebrow, ` +
        `no subtitle, no caption — with every test still green. Make the two agree.`);
    }
  }
}

// `kernel.marks` — every DATA MARK a chart kernel paints, declared in the
// manifest instead of inferred at runtime.
//
// WHY A GATE AND NOT A CONVENTION. A chart FINISH is a stylesheet, so everything
// it may do to a member is decided by three facts per mark: how the mark takes
// paint, what its body encodes, and whether it carries text. Those facts lived in
// a hand-written table in the finish prototype, and the table was wrong every
// time anybody checked it — `funnel-band` declared text-bearing when 0 of 5 bands
// carry any text (the labels sit in the LEFT GUTTER), which is the whole reason
// funnel rendered byte-identical under all three finishes; `cell-filled` carrying
// no slot, collapsing six categories to one hue. A class that is inferred is a
// class that can be inferred wrongly, and the render is where it shows.
//
// WHAT THIS ARM CAN AND CANNOT SEE, stated plainly because the last session was
// burned twice by a gate that measured less than it appeared to:
//
//   IT CAN see that a declared class is one the transform actually WRITES. That
//   is the `figureClass` check's own shape, and it is what stops a rename from
//   leaving a stale row behind — a finish rule against a class nothing emits is
//   a silent no-op, which is exactly how a member comes to look untouched.
//
//   IT CAN see that every `data-paint` / `data-encodes` VALUE the transform
//   stamps is one the manifest declares somewhere. A transform stamping
//   `presence` against a manifest that only knows `hue` is a real contradiction
//   and this catches it.
//
//   IT CANNOT tie a stamped value to the specific element it lands on (that
//   needs the DOM, not the source), and it CANNOT check `bears` at all —
//   bearing is geometry. Both are measured off a real render by
//   `node tools/chart-language-census.js --check`, which is the arm that fails
//   on a wrong `bears`. Do not read a green build:check as either.
// FINDING A CLASS IN A TRANSFORM IS NOT A `class="…"` MATCH, and assuming it was
// is the first thing this gate got wrong. A transform computes its class list:
// bar.transform.js writes
//
//     const cls = shape.diverging ? `bar-mark ${…}` : 'bar-mark';
//
// and interpolates `cls` later, so `bar-mark` never appears next to the word
// `class` anywhere in the file. A `class=` matcher reported every real mark in
// the family as missing.
//
// So the test is: does the class appear as a WHOLE TOKEN inside a STRING LITERAL.
// String-literal, because a class named only in a comment is a stale row wearing
// a citation — which is the case this gate exists to fail on. Whole-token,
// because `bar-mark` must not be found inside `bar-marks` (the <g> CONTAINER, a
// different element with a different job).
const COMMENTS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const STRING_LITERALS = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
function writesClass(src, cls) {
  const token = new RegExp(`(?:^|[^-\\w])${cls}(?![-\\w])`);
  const code = src.replace(COMMENTS, ' ');
  for (const lit of code.match(STRING_LITERALS) || []) {
    if (token.test(lit)) return true;
  }
  return false;
}

// A MARK IS NOT ALWAYS WRITTEN BY ITS OWN MEMBER'S TRANSFORM, and assuming it
// was is the second thing this gate got wrong. Two shapes break it, both real:
//
//   `matrix-grid.transform.js` writes no cell at all. `cell-filled` /
//   `cell-outlined` / `cell-empty` are stamped at MARKDOWN-PARSE time by
//   `lib/core/matrix-grid-cells.js`, through the `matrixGridCells` plugin — the
//   transform's own header says so and then does not emit them.
//
//   `chart-key-swatch` comes from the shared `chart-family/shared/legend-svg-key.js` and is
//   emitted inside six different members' sections, and `chart-status` is a
//   family class two members reuse. (An earlier revision named
//   `gantt-legend-swatch` as the second example. That was wrong — gantt writes it
//   in its own transform, at gantt.transform.js:586 — and the same false claim
//   reached the decision record. The widening is still warranted; one of the two
//   examples given for it was not.)
//
// So the search widens: the member's own transform first, then every `lib/**.js`
// outside `dist/`. That is a weaker test than "this member writes it" and the
// weakness is worth naming — a class one member emits would satisfy another
// member's declaration. It still catches the failure this exists for, which is a
// class NOBODY writes: a rename that left a row behind, or a row invented from
// memory. The per-member tie is made on the render instead, where a mark's
// section is a fact rather than an inference
// (`node tools/chart-language-census.js --check`).
let LIB_SOURCES = null;
function libSources() {
  if (LIB_SOURCES) return LIB_SOURCES;
  LIB_SOURCES = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(abs); }
      else if (e.name.endsWith('.js') || e.name.endsWith('.mjs')) LIB_SOURCES.push(abs);
    }
  };
  walk(path.join(ROOT, 'lib'));
  return LIB_SOURCES;
}

function checkChartMarks(manifests, errors) {
  // A STAMP IS NOT ALWAYS A LITERAL, and the first cut of this only matched one.
  // `scatter.transform.js` now writes
  //
  //     data-encodes="${bubbles ? 'layered' : 'hue'}"
  //
  // because a translucent bubble and an opaque dot encode differently — and the
  // literal-only matcher saw NOTHING there, so static coverage of the stamp went
  // DOWN on the very member this contract was fixing. Match the literal form and
  // the values inside an interpolation, and take every quoted token out of the
  // latter: a ternary stamps either arm depending on the datum, so both have to
  // be declared.
  const STAMP_RE = /data-(paint|encodes)=\\?["'](?:([a-z-]+)|\$\{([^}]*)\})/g;
  const QUOTED = /['"`]([a-z-]+)['"`]/g;
  for (const m of manifests) {
    if (!m.kernel || !Array.isArray(m.kernel.marks)) continue;  // the loader reports a missing block
    const bucket = manifestBucket(m);
    if (!KERNEL_BUCKETS_GATED.has(bucket)) continue;
    const rel = kernelModuleRel(bucket, m.name);
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;  // checkChartKernels reports the missing kernel
    const src = fs.readFileSync(abs, 'utf8');
    for (const mark of m.kernel.marks) {
      if (typeof mark.class !== 'string') continue;  // the loader reports the shape error
      if (writesClass(src, mark.class)) continue;
      if (libSources().some((f) => writesClass(fs.readFileSync(f, 'utf8'), mark.class))) continue;
      errors.push(
        `${m.name}: \`kernel.marks\` declares the class "${mark.class}" but nothing under lib/ ` +
        `writes it — not ${rel}, not the shared kernels. A finish rule against a class nothing ` +
        `emits is a silent no-op: the member renders identically under every finish and no test ` +
        `goes red. Either the class was renamed and this row is stale, or the row names ` +
        `furniture rather than a mark.`);
    }
    // Every value the transform stamps has to be one this manifest knows. This
    // is a SET check over one file, not a per-element one: the source cannot say
    // which element a stamp lands on. The render-side check does that.
    const paints = new Set(m.kernel.marks.map((x) => x.paint));
    const encodings = new Set(m.kernel.marks.map((x) => x.encodes));
    for (const [, key, literal, interpolated] of src.matchAll(STAMP_RE)) {
      const declared = key === 'paint' ? paints : encodings;
      const values = literal
        ? [literal]
        : [...String(interpolated).matchAll(QUOTED)].map((q) => q[1]);
      for (const value of values) {
      if (!declared.has(value)) {
        errors.push(
          `${rel}: stamps \`data-${key}="${value}"\` but no mark in ${m.name}'s ` +
          `\`kernel.marks\` declares ${key} "${value}" (declared: ${[...declared].join(', ')}). ` +
          `The attribute is what a finish selects on and the manifest is what decides what the ` +
          `finish may do — the two disagreeing means one of them is describing a mark that ` +
          `is not there.`);
      }
      }
    }
  }
}

/**
 * A DECLARED HANDLE THAT NOTHING RENDERS — the `slots` failure, refused in advance.
 *
 * `handles` declares the RENDERED part a narrated sentence can name and the token that names
 * it, and the Guide points with it (docs/src/components/studio/present-guide.ts). `slots` is the
 * cautionary tale: it declares a selector too, nothing that renders reads it, and 25% of its
 * selectors stopped matching the DOM years ago without a single test going red.
 *
 * So every class named here has to be one something under lib/ actually writes — the same check
 * `checkChartMarks` already makes for `kernel.marks[].class`, for the same reason. A renamed
 * class fails the build instead of silently un-pointing a component.
 *
 * WHAT IT CANNOT SEE, stated rather than implied: this is a text match over the sources, so it
 * proves the class is WRITTEN somewhere, not that the `part` element ever contains the `names`
 * element at render time. The render-side half is the census test
 * (test/unit/components/guide-handles.test.js), which loads the real DOM.
 */
function checkGuideHandles(manifests, errors) {
  const CLASSES = /\.([A-Za-z_][-\w]*)/g;
  for (const m of manifests) {
    if (!Array.isArray(m.handles)) continue;
    for (const h of m.handles) {
      for (const [field, selector] of [['part', h.part], ['names', h.names]]) {
        if (typeof selector !== 'string') continue;  // the loader reports the shape error
        // A CLASS-FREE SELECTOR IS ALLOWED, and the split is deliberate. `tbody > tr` names
        // structure a transform cannot rename; `.person-name` names a class it can, and did.
        // This gate covers the second; the render-side census (test/unit/components/
        // guide-handles.test.js) covers both by resolving every row against the real DOM.
        const classes = [...selector.matchAll(CLASSES)].map((x) => x[1]);
        for (const cls of classes) {
          if (libSources().some((f) => writesClass(fs.readFileSync(f, 'utf8'), cls))) continue;
          errors.push(
            `${m.name}: \`handles[].${field}\` names the class "${cls}" but nothing under lib/ ` +
            `writes it. The Guide resolves this selector against the live slide, so a class no ` +
            `transform emits means the component silently stops getting a handle — the cue lands ` +
            `on the whole part again and no test goes red. Either the class was renamed and this ` +
            `row is stale, or the row describes the markdown an author writes rather than what ` +
            `the transform renders (that is \`slots\`, and it is not this).`);
        }
      }
      if (h.part && h.names && h.part === h.names) {
        errors.push(
          `${m.name}: \`handles[]\` declares part and names as the same selector ("${h.part}"). ` +
          `The point of the row is that the naming token is a DIFFERENT, smaller element than ` +
          `the part — a row where they are equal buys nothing the existing chain did not.`);
      }
    }
    if (!m.handles.length) {
      errors.push(`${m.name}: \`handles\` is present but empty. Omit the block instead — an empty one reads as "declared, none found".`);
    }
  }
}

/**
 * THE MARK IDENTITY LEDGER — `data-label` / `data-value`, which nothing enforced.
 *
 * The Guide's mark tier (#2244) matches a spoken sentence against a mark's own declared identity:
 * a funnel band says `data-label="Visitors" data-value="12,000"`, the cue says "Visitors: twelve
 * thousand", and `toSpokenText` joins them. That took `funnel` from 15.8% of its cues resolving
 * to 89.1%.
 *
 * It rests entirely on a CONVENTION. Every chart transform that has marks emits the attributes, a handful of
 * per-component unit tests assert them, and nothing cross-cutting checks that the set holds — so
 * a transform that drops `data-label` in a refactor degrades every gesture on that chart and no
 * test goes red. A silent degradation is the failure mode this repo spends its gates on.
 *
 * The ledger is a CENSUS rather than a rule, because there is no rule to write: whether a chart's
 * marks can carry a label is a property of the chart, not something a gate can derive. So the set
 * is pinned, and it fails three ways — a listed file that stopped writing the attribute, a file
 * that started writing one without being listed, and a listed file that no longer exists. The
 * third is what keeps the list from rotting into decoration.
 *
 * WHAT IT CANNOT SEE, stated so the coverage claim is not read wider than it is. `writesMarkIdentity`
 * knows two spellings — the attribute inside a string literal, and `dataset.label` — so a transform
 * that builds the attribute name by concatenation, or stamps it through a helper that takes the key
 * as an argument, is invisible to it. It is also a per-FILE census: it cannot say the attribute
 * lands on a mark rather than on furniture. The render-side half of that question is
 * `checkChartMarks` and the per-component tests, not this.
 */
const SANCTIONED_MARK_IDENTITY = [
  // path under lib/, does it write data-label, does it write data-value.
  //
  // DERIVED FROM WHAT THE CODE WRITES, not from what it mentions. The first cut of this list was
  // built with a raw substring search and carried three rows that were COMMENTS —
  // `chart-family/shared/label-drops.js`, `chart-family/shared/svg-label.js` and `word-cloud.transform.js`
  // each merely name `data-label` in prose. Two more named a DIFFERENT attribute whose name starts
  // the same way — `lib/plugins/chart-family/chart-family.dispatch.js` writes `data-label-drops`, `journey.transform.js`
  // writes `data-label-len`. All five are out; `writesMarkIdentity` strips comments and bounds the
  // attribute name, so none can come back. Thirteen files wrote a mark identity then, not
  // eighteen. (`word-cloud.transform.js` has since started writing one for real — its words
  // are the Guide's targets — so it is listed below on its own merits, not as a comment.)
  // Twenty rows as of the 2026-09-24 accessibility pass, which gave every chart's marks a name;
  // twenty-four after its second round, which named the marks the rewritten narrations of line,
  // journey, roadmap `horizons` and matrix-grid open their sentences with.
  // collage names each tile by its photo's alt text, so a narrated sentence that opens with the alt
  // lands the Present Guide's pointer on that photo (projection: lib/transformers/prose-projection.mjs
  // `speakCollage`). It declares no value.
  ['components/imagery/collage/collage.transform.js', true, false],
  ['plugins/chart-family/kinds/bar/bar.transform.js', true, true],
  ['plugins/chart-family/kinds/bullet/bullet.transform.js', true, true],
  // The shared category-axis emitter: a category's label names the column or row a data-series
  // sentence is about ("Q1 2025: …"). Declares no value, so a mark that corroborates outranks it.
  ['plugins/chart-family/shared/cartesian.js', true, false],
  ['plugins/chart-family/kinds/funnel/funnel.transform.js', true, true],
  // A tower names each layer, and each reinsurer's share as `Layer · Reinsurer` with its percentage.
  ['plugins/chart-family/kinds/tower/tower.transform.js', true, true],
  // A risk matrix names each risk on its marker, with its likelihood and impact.
  ['plugins/chart-family/kinds/risk-matrix/risk-matrix.transform.js', true, true],
  // A histogram names each band (its label, or its range) with its value.
  ['plugins/chart-family/kinds/histogram/histogram.transform.js', true, true],
  // An EP curve names each dot by its return period, with its loss, and each curve by its name.
  ['plugins/chart-family/kinds/ep-curve/ep-curve.transform.js', true, true],
  ['plugins/chart-family/kinds/gantt/gantt.transform.js', true, true],
  ['plugins/chart-family/kinds/heatmap/heatmap.transform.js', true, true],
  // A hub-spoke names its hub, every satellite, and (tiered) every branch and leaf — each
  // sentence of `narrateHubSpoke` opens with one — and a node carries its printed value.
  ['plugins/chart-family/kinds/hub-spoke/hub-spoke.transform.js', true, true],
  // A journey's stage and step — each sentence of `narrateJourneyMood` opens with one. The mood is
  // said as a score ("scores four"), and a step carries no value attribute to corroborate it.
  ['plugins/chart-family/kinds/journey/journey.transform.js', true, false],
  // The three flow charts label their row / card / column / milestone — the thing each sentence of
  // their narrator (`narrateProgress` · `narrateKanban` · `narrateTimelineList`) leads with. Only
  // progress has a number to corroborate; a card and a date have none.
  ['plugins/chart-family/kinds/kanban/kanban.transform.js', true, false],
  // A line names its SERIES on the line and its CATEGORY on each dot, with the dot's value: the
  // narration reads a series point by point, and the value is what tells one quarter's dots apart.
  ['plugins/chart-family/kinds/line/line.transform.js', true, true],
  ['plugins/chart-family/kinds/map/map.transform.js', true, true],
  ['plugins/chart-family/kinds/piechart/piechart.transform.js', true, true],
  ['plugins/chart-family/kinds/progress/progress.transform.js', true, true],
  ['plugins/chart-family/kinds/quadrant/quadrant.transform.js', true, false],
  // A radar polygon is named by its series; its values are per SPOKE, so there is no one value.
  ['plugins/chart-family/kinds/radar/radar.transform.js', true, false],
  // roadmap `horizons`: a card's head (its horizon) and each bet in it (`narrateRoadmapHorizons`).
  ['plugins/chart-family/kinds/roadmap/roadmap.transform.js', true, false],
  ['plugins/chart-family/kinds/scatter/scatter.transform.js', true, false],
  ['plugins/chart-family/kinds/slope/slope.transform.js', true, true],
  ['plugins/chart-family/kinds/stacked-bar/stacked-bar.transform.js', true, true],
  ['plugins/chart-family/kinds/state-chart/state-chart.transform.js', true, true],
  // The state chart, like the flowchart, names each state on its harness tile and on the tile the
  // pass paints; its status is the value.
  ['plugins/chart-family/kinds/state-chart/state-chart.layout.js', true, true],
  // The flowchart names each shape twice: on the harness tile the server emits (what shows before
  // the browser pass, or where it cannot run) and on the shape the pass paints. No value: a shape's
  // status paints it rather than being a quantity a sentence could corroborate.
  ['plugins/chart-family/kinds/flowchart/flowchart.transform.js', true, false],
  ['plugins/chart-family/kinds/flowchart/flowchart.layout.js', true, false],
  ['plugins/chart-family/kinds/timeline-list/timeline-list.transform.js', true, false],
  ['plugins/chart-family/kinds/waterfall/waterfall.transform.js', true, true],
  // A word with detail (a `>` description or nested bullets, #2690) also carries its weight as
  // `data-value`, so the reveal popover shows the number beside the word as on every other chart.
  ['plugins/chart-family/kinds/word-cloud/word-cloud.transform.js', true, true],
  // The player bundle is GENERATED from lib/export; it replays a deck's own attributes rather
  // than authoring them, so it is listed to keep the census total honest, not as an emitter.
  ['export/anima-player-bundle.generated.mjs', false, true],
  // The chart-reveal player bundle is GENERATED from lib/runtime/chart-reveal (tools/build-chart-reveal-player.js);
  // it carries the model's READS of a mark's label and value, listed for the census total, not as an emitter.
  ['export/chart-reveal-player-bundle.generated.mjs', true, true],
  // matrix-grid's filled cell, named by its own label ("Junior") — written here rather than in the
  // component because both render paths (markdown-it and the live DOM) build cells through it.
  ['core/matrix-grid-cells.js', true, false],
  // The fluid viewer's chart READERS (lib/runtime/chart-readers/, one per kind) READ a chart's labels and
  // values back off its exported marks, so lib/runtime/chart-redraw.js can redraw it with the kernel. A
  // reader names the attributes only to read them; the marks the redraw puts into the page are the
  // kernel's, rebuilt from the exported ones, so no reader authors an identity of its own. (journey and
  // roadmap read their source from text and do not name either attribute.)
  // The redraw's check-before-trust (`said`) READS each mark's label and value to compare a pane chart's
  // redrawn data with its exported data; it writes neither.
  ['runtime/chart-redraw.js', true, true],
  // The chart REVEAL model (engineering/decisions/2026-11-16-cenno-popover-library.md §7) READS a mark's
  // label and value to title its detail card, in the Studio and the exported player. It names the
  // attributes only to read them and authors no identity: the card says what the mark already says.
  ['runtime/chart-reveal/model.mjs', true, true],
  ['runtime/chart-readers/gantt.js', true, false],
  ['runtime/chart-readers/histogram.js', true, true],
  ['runtime/chart-readers/quadrant.js', true, false],
  ['runtime/chart-readers/radar.js', true, false],
  ['runtime/chart-readers/risk-matrix.js', true, false],
  ['runtime/chart-readers/scatter.js', true, false],
  ['runtime/chart-readers/word-cloud.js', true, false],
  ['runtime/chart-readers/bar.js', true, true],
  ['runtime/chart-readers/bullet.js', true, true],
  ['runtime/chart-readers/ep-curve.js', true, true],
  ['runtime/chart-readers/funnel.js', true, true],
  ['runtime/chart-readers/heatmap.js', false, true],
  ['runtime/chart-readers/hub-spoke.js', true, true],
  ['runtime/chart-readers/line.js', true, true],
  ['runtime/chart-readers/map.js', true, true],
  ['runtime/chart-readers/piechart.js', true, true],
  ['runtime/chart-readers/slope.js', true, false],
  ['runtime/chart-readers/tower.js', true, true],
  ['runtime/chart-readers/waterfall.js', true, true],
];

/**
 * Does this source actually WRITE the attribute, as opposed to mentioning it?
 *
 * A raw `src.includes('data-label')` was the first cut and it fired on a COMMENT — a docblock
 * under lib/ that merely names the attribute reddened `build:check` with a message that was
 * factually false, and a gate that cries wolf is one somebody switches off. So this strips
 * comments the way `writesClass` does, and looks in the two places the attribute can be written:
 * a string literal (`data-label="…"`, the markup path every transform takes) and the DOM property
 * form (`dataset.label`), which the substring test missed entirely.
 */
function writesMarkIdentity(src, key) {
  // COMMENTS STRIPPED, THEN A PLAIN SEARCH OF THE CODE — deliberately not `writesClass`'s
  // literal-scoped match. A transform writes the attribute inside a NESTED template
  // (bar.transform.js:576 puts `data-value` in a `${…}` arm of an outer template), and a regex
  // that pairs backticks cannot see inside one, so literal-scoping reported four real emitters as
  // silent. Stripping comments removes the false positive that mattered — a docblock that merely
  // NAMES the attribute reddening the build — and nothing else here needs the narrower match.
  // A READ IS NOT A WRITE. `readAttr(tag, 'data-label')` (@laticent/ordito, the engine's one
  // attribute reader) takes a member's declared name off markup another file already wrote:
  // relationship.js names a split's next page that way. Booking it as an emitter would put a
  // reader in a ledger whose third failure mode then holds it to keep "writing". So a
  // `readAttr(…, 'data-<key>')` call leaves the code before the search; any other spelling of the
  // attribute in the same file still counts.
  const code = src.replace(COMMENTS, ' ')
    .replace(new RegExp(`\\breadAttr\\s*\\([^()]*,\\s*(['"\`])data-${key}\\1\\s*\\)`, 'g'), ' ');
  // BOUNDED, because `data-label` is a PREFIX of `data-label-drops` — a different attribute that
  // label-drops.js really does write, and an unbounded search would book it as a mark identity.
  if (new RegExp(`data-${key}(?![-\\w])`).test(code)) return true;
  // The DOM-property spelling, which a substring search for the attribute never sees.
  return new RegExp(`\\bdataset\\s*\\.\\s*${key}\\b|\\bdataset\\s*\\[\\s*['"\`]${key}['"\`]`).test(code);
}

function checkMarkIdentity(errors) {
  const listed = new Map(SANCTIONED_MARK_IDENTITY.map(([rel, label, value]) => [rel, { label, value }]));
  const seen = new Set();
  for (const abs of libSources()) {
    const rel = relPosix(path.join(ROOT, 'lib'), abs);
    const src = fs.readFileSync(abs, 'utf8');
    const writes = { label: writesMarkIdentity(src, 'label'), value: writesMarkIdentity(src, 'value') };
    if (!writes.label && !writes.value) continue;
    seen.add(rel);
    const row = listed.get(rel);
    if (!row) {
      errors.push(
        `lib/${rel}: writes ${[writes.label && '`data-label`', writes.value && '`data-value`'].filter(Boolean).join(' / ')} ` +
        `but is not in SANCTIONED_MARK_IDENTITY (tools/check-ownership.js). The Guide's mark tier ` +
        `matches a spoken sentence against those attributes, so the set of files that write them ` +
        `is a contract, not an implementation detail — add the row with what it emits.`);
      continue;
    }
    for (const key of ['label', 'value']) {
      if (row[key] && !writes[key]) {
        errors.push(
          `lib/${rel}: SANCTIONED_MARK_IDENTITY says it writes \`data-${key}\` and it no longer ` +
          `does. That is not a cleanup: the Guide points at a chart mark by reading that ` +
          `attribute, so dropping it makes every cue on this chart hide, silently. Restore it, ` +
          `or change the row and say in the PR what now carries the mark's identity.`);
      }
      if (!row[key] && writes[key]) {
        errors.push(
          `lib/${rel}: writes \`data-${key}\` but its SANCTIONED_MARK_IDENTITY row says it does ` +
          `not. Update the row — the census is what makes a later removal visible.`);
      }
    }
  }
  for (const rel of listed.keys()) {
    if (seen.has(rel)) continue;
    errors.push(
      `SANCTIONED_MARK_IDENTITY lists lib/${rel}, which writes neither \`data-label\` nor ` +
      `\`data-value\` (or no longer exists). A stale entry is a gate certifying something that ` +
      `is not there — drop the row.`);
  }
}

// Every chart declares HOW its visual travels off the slide.
//
// This is the arm that turns the whole class of silent roster omissions into a build
// failure. Before the `projection` block, adding a chart meant remembering six
// unrelated hand-maintained lists, and NOT ONE of them went red: omit the chart-token
// roster and `color-mix(var(--chart-cat-N-hue) …)` resolved to nothing, so every fill
// rendered black; omit the clean-SVG roster and vector export silently downgraded to
// PNG. The declaration replaced the lists, but a declaration you can forget is just a
// roster with better manners — so forgetting it has to be loud.
//
// SCOPED TO THE BUCKETS WHOSE MEMBERS ALWAYS HAVE A RENDERED VISUAL, and required
// rather than optional there, because for those there is always a right answer. A
// `statement` or `inventory` component may legitimately have none, which is why the
// block stays optional elsewhere (the loader validates its SHAPE for everyone).
//
// It was chart-only in the first cut, and a checker found the hole: drop a component
// into `diagram/` or `imagery/` with no block and `build:check` passes, but the
// component is absent from MEDIA_COMPONENTS and Read·Article hands it the generic
// projection instead of a captioned <figure>. That is the same silent capability loss
// this whole change exists to end, one bucket over. `math` is here for the same reason
// — its body is a typeset equation, which is a rendered visual by any reading.
//
// `none` is a legal answer and deliberately so. `matrix-grid` has no static re-host
// producer today — its CSS already carries the `figure.matrix-grid` half, but nothing
// projects into it — and declaring that fact is honest where omitting it was invisible.
// The point is not that every chart re-hosts; it is that every chart SAYS.
//
// See engineering/decisions/2026-09-13-projected-rosters.md.
const PROJECTION_REQUIRED_BUCKETS = new Set(['chart', 'diagram', 'imagery', 'math']);

function checkProjectionCoverage(manifests, errors) {
  for (const m of manifests) {
    if (!PROJECTION_REQUIRED_BUCKETS.has(manifestBucket(m))) continue;
    const figure = m.projection?.figure;
    if (typeof figure === 'string') continue;  // the loader validated the value itself
    errors.push(
      `${m.name}: ${manifestBucket(m)}-bucket component with no \`projection.figure\`. Declare how its ` +
      `visual re-hosts off the slide — svg | flow | spatial | placeholder | bare — or ` +
      `\`none\` if it genuinely has no static re-host. Without it the chart is absent from ` +
      `every projected catalog at once: black fills in the prose projection, no standalone ` +
      `SVG extraction, and a vector export that silently degrades to PNG. ` +
      `See lib/components/manifest.schema.json \`projection\`.`);
  }
}

// HARD RULE #22 — untrusted slide HTML reaches a preview frame ONLY through
// `sanitizeSlideHtml`. The docs-site Studio renders untrusted markdown (shared /
// AI-generated decks + component skeletons) into a SAME-ORIGIN, un-sandboxed
// `srcdoc` iframe; un-sanitized engine HTML there is XSS → OpenRouter-key theft
// (#616). A frame BUILDER is any docs/src module that assembles a live preview
// document — recognized by the split runtime-`<script>` injection idiom
// (`'<scr' + 'ipt`) every builder uses — and each MUST call `sanitizeSlideHtml`
// on the slide HTML before it goes in. (Files that only ASSIGN a builder's output
// to `.srcdoc` — e.g. drawing-board-present/export — carry no marker and need no
// entry; the sanitize happened in the builder they call.) Allowlist + anti-rot,
// same shape as #3/#20: a NEW builder not listed fails (forces the sanitize call),
// a listed builder that drops the call fails, and a stale entry fails.
const PREVIEW_BUILDER_MARKER = /['"]<scr['"]\s*\+\s*['"]ipt/;
const SANITIZE_CALL = /sanitizeSlideHtml\s*\(/;

// A preview builder assembles ONE document out of TWO caller-influenced strings, and
// until 2026-08-17 this gate only knew about the second:
//
//     '…<style id="lattice-theme">' + themeCss + '</style></head><body>' + slideHtml
//                                     ^ STYLE_SINK_MARKER                  ^ SANITIZE_CALL
//
// The stylesheet channel is a script-execution path in its own right. A `<style>`
// element's content is HTML RAWTEXT, which ends at the first `</style` and knows nothing
// about CSS comments or strings — so a `</style>` carried in theme CSS ends the element
// and everything after it is parsed as MARKUP in the live, same-origin, un-sandboxed
// frame, no matter how well the slide HTML beside it was sanitized. Measured in Chromium
// 131: `</style>` alone runs script; closing the CSS comment with `*​/` alone does not.
// A theme's `description` reaches this string model-populated (Foundry seeds it from
// the reply), so the input is untrusted by construction.
//
// The gate therefore checks BOTH channels, and they are independent: a builder with no
// `<style>` element owes nothing here, and one that has both owes both calls. See
// engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md.
const STYLE_SINK_MARKER = /<style[\s>]/i;
const SANITIZE_STYLE_CALL = /sanitizeStyleText\s*\(/;

// DISCOVERY for the stylesheet channel, and it is deliberately NOT the runtime-`<script>`
// idiom the markup arm keys on. That idiom marks a live PREVIEW frame; it has no causal
// relation to "assembles a document containing untrusted CSS", and keying on it missed
// `share-export.ts` — whose `buildSelfContainedDoc` embeds the same composed sheet in the
// same `<style>` shape, into a file that is DOWNLOADED AND SHARED. That one has a real
// author→recipient split, where the preview frame is mostly self-XSS. Found by a
// Munger-inversion pass on the first cut of this gate.
//
// The honest marker for the class is "assembles a whole HTML document". Measured over
// `docs/src`: it selects exactly five files, all of them real document assemblers, with
// no false positives — where a looser "embeds a `<style>` with an interpolation" marker
// selects 22, most of them our own font/chart CSS.
const DOC_ASSEMBLER_MARKER = /<!doctype html/i;
// The roots the STYLESHEET arm walks — every SHIPPED surface that assembles a whole
// HTML document a human then opens. A root is a directory or a single file.
//
// It shipped as `docs/src` alone, and that was half the class: the CLI export pipeline
// assembles the same document from the same caller CSS (`lattice.js`'s `htmlDoc`
// scaffold takes a `--css` layout sheet and a theme file, both caller-supplied by
// construction) and was not scanned at ALL, so the same breakout could recur there in
// silence. Measured over the repo, the marker selects 2 files outside `docs/src` under
// these roots — both genuine — where a whole-repo walk selects 14, the other 12 being
// `dist/` build products, frozen decision-doc probes, a bench, and local measurement tools
// that never reach a recipient. So the line is drawn at "ships", not at "exists":
// (An earlier draft of this comment said 13/11 — that figure quietly excluded `.test.mjs`,
// which this walk does not. Corrected here as well as in the note, because this comment is
// what the next person maintaining the gate actually reads.)
//
//   · `dist/` is GENERATED from these very files, and HARD RULE #2 forbids hand-editing
//     it — a gate demanding a fix there would demand the one fix that is never allowed.
//     `listSourceFiles` skips it, and no root names it.
//   · `tools/` and `test/` build documents to MEASURE something on this machine; nothing
//     they emit is handed to anyone.
//
// Widening this set widens HARD RULE #22. Its test pins the set by value, so it cannot
// move without saying so out loud.
const DOC_STYLE_SINK_ROOTS = ['docs/src', 'lib/export', 'lattice.js'];
// A document assembler that legitimately does not call the sanitizer, with the reason.
// Same anti-rot shape as the other allowlists: a stale entry fails.
//
// EMPTY BY DESIGN. Its one entry was `docs/src/playground/player-core.generated.js`,
// excused because "the fix belongs at its generator" and that generator is the export
// pipeline, which wants export sign-off rather than a silent edit. The generator
// (`lib/export/player-core.mjs`) is guarded as of the change that added the export roots
// above, so the bundle inherits the call and the entry became a sanction for a fix that
// had already landed — exactly the stale lie this list's rot check exists to catch.
const SANCTIONED_STYLE_SINK_EXEMPT = [];
const SANCTIONED_PREVIEW_BUILDERS = [
  { file: 'docs/src/playground/deck-preview.js', why: 'buildSrcdoc + renderDeck (the latter also sanitizes the patchSections innerHTML path); the theme/component CSS bakes into the document <style>.' },
  { file: 'docs/src/playground/single-slide-render.ts', why: 'srcdoc() — landing islands / specimens / the Studio\'s single-slide preview; themeStyleContent() is the one place theme + author CSS is baked, and the RESTYLE fast path re-swaps it. All three markup sinks (write / patch / restyle) go through sanitizeOnce(), a bounded LRU keyed on the WHOLE input string that skips a repeat DOMPurify pass over bytes already sanitized — the same bargain renderDeck\'s per-section cache makes, and not a widening of what reaches the frame unsanitized.' },
  { file: 'docs/src/components/studio/present/stage-window.js', why: 'buildStageDoc — the Studio\'s Stage window AND rehearsal stage; embeds the deck\'s composed CSS in the stage <style>. Under `standalone` the same document is a top-level window the audience reads, so the stylesheet channel matters there most.' },
];

// ── HARD RULE #22, the POST-SANITIZE INJECTION shape (#1246) ────────────────────
//
// The other three arms of #22 all guard the moment a preview DOCUMENT is assembled.
// `lib/runtime` runs INSIDE that document and writes more markup into it, after every
// one of those guards has already run — so the sanitizer is one step too early for
// anything the runtime injects, and no existing gate can see it: `checkPreviewHtmlSinks`
// asks whether a builder CALLS `sanitizeSlideHtml`, and the builder does.
//
// This is a CENSUS, not a guard requirement, and the difference is deliberate. The
// dangerous sink here takes SVG back from a third-party renderer (Mermaid), and
// re-sanitizing it is not available: measured through the real `createSlideSanitizer`,
// DOMPurify deletes `<foreignObject>` and `<style>` — which is every htmlLabels node
// label and every diagram's generated styling. What actually contains the payload is
// Mermaid's own `securityLevel: 'strict'` (a Mermaid SECURE KEY, so a deck's `%%{init}%%`
// cannot opt back out), and that is a behavioral property of a floating dependency
// rather than of this repo. So the durable requirement is the one #1246's acceptance
// criteria asked for: a NEW render path cannot inject post-sanitize DOM without someone
// writing down where its markup comes from.
//
// `sink` is the receiver expression plus the operation, and `count` pins how many times
// it appears — because the file-scoped shape every other #22 arm uses would certify a
// SECOND injection point hiding behind an already-legitimate one (#1731 §9.8, finding 7,
// in a different channel). A stale entry fails too, so the list cannot rot.
// Browser passes outside lib/runtime that write markup after the sanitizer ran. Both graph
// charts now write through Trama's one pipeline (below): the state chart moved onto it in
// state chart v2, which closed followups.d/2385-p2-state-chart-pass-census.md.
//
// Trama's pipeline (docs/src/lib/trama/pipeline.ts) is the one graph-chart writer: it writes
// whatever an ADAPTER paints, so each adapter that calls it owns sanitizing its model, and a
// new adapter is a new provenance to write down here (2026-09-27-trama-graph-chart-library.md).
const RUNTIME_MARKUP_EXTRA_FILES = [
  'docs/src/lib/trama/pipeline.ts',
  // The collage lightbox copies a photo's source and alt text into the parent document, or into the
  // exported player. Both files write text, attributes and an image source only, and the core
  // allowlists the source (http, https, blob, data:image/). Listed so a later `innerHTML` is caught
  // (spec 2026-10-11-collage-component.md §5.4a).
  'docs/src/playground/collage-host.js',
  'lib/core/collage-lightbox.mjs',
  // The code block's copy buttons are drawn into a slide after the preview builder sanitized it, and
  // copy the block's text as HTML. Both files build elements with createElement and read the copied
  // HTML back with `outerHTML`; nothing is parsed from a string. Listed so a later `innerHTML` is
  // caught (engineering/decisions/2026-10-15-code-plugin.md §9.7).
  'docs/src/playground/code-copy-host.js',
  'lib/core/code-copy.mjs',
];
const SANCTIONED_RUNTIME_MARKUP_SINKS = [
  {
    file: 'lib/plugins/video/shared/video-marp-dom.js',
    sink: 'tpl.innerHTML',
    count: 1,
    provenance:
      'OURS — the video plugin\'s own figure (`figureHtml`, lib/plugins/video/video.inline.js, the markup the engine draws), parsed into ' +
      'a DETACHED <template> and put in the place of a lone `@video{…}` span on a Marp render. Its input is a record that came from the ' +
      'deck\'s MARKDOWN (marp-cli\'s config engine, lib/plugins/video/shared/video-marp-engine.js, or the saved deck file in the VS Code ' +
      'preview), never from the page: a span is drawn only when its text is a record the Markdown holds, outside `[data-lattice-plugin]` ' +
      '(spec/LPM.md §10). `read` parses it with Segno and matches the PARSED host against the provider table; `figureHtml` escapes every ' +
      'author string (`esc`/`escAttr`) and writes the address only as the provider row\'s own watch URL. Pinned by ' +
      'test/unit/plugins/video-marp-records.test.js and test/integration/export/marp-kit-video.test.js.',
  },
  {
    file: 'lib/runtime/video-card.js',
    sink: 'section.innerHTML',
    count: 1,
    provenance:
      'OURS — `composeVideoCard`: the `video` layout\'s own composer (`renderSection`, video.transform.js, the engine\'s HTML-pass call) ' +
      're-run over a Marp slide that just gained a figure, so the card is built the way the engine builds it. The figure is NOT in the ' +
      'string: it is swapped for a placeholder that carries no author text (only the provider watch URL, percent-encoded by the URL ' +
      'parser), and the drawn figure node is moved back in after, so a browser that leaves `<` raw in a serialized attribute cannot turn ' +
      'a record\'s title into markup (red team, 2026-11-10; pinned by test/unit/plugins/video-marp-records.test.js "a title that would ' +
      'end the figure early stays text", which yields two live <img> with the old re-serializing compose). The rest of the string is ' +
      'the slide\'s own markup as the host wrote it, which the composer only regroups; it finds the figure through `maskPluginSubtrees`.',
  },
  {
    file: 'lib/runtime/index.js',
    sink: 'tpl.innerHTML',
    count: 1,
    provenance:
      'THE HOST\'S OWN MARKUP, put back: `restoreRawRecordSlides` re-inserts a VS Code preview slide exactly as the preview wrote it ' +
      '(its `outerHTML`, taken before any runtime write, `rememberRawRecordSlides`) when the saved deck\'s `@video` records arrive after ' +
      'the slide was laid out, so the card is composed over the host\'s markup as on every other path. Only a slide holding a `@video{` ' +
      'span, only in that preview (its <meta> in <head>), only when the runtime has since stamped it. Nothing is added to the markup; ' +
      'it is the same string the host already put in this document.',
  },
  {
    file: 'lib/runtime/chart-redraw.js',
    sink: 'tpl.innerHTML',
    count: 1,
    provenance:
      'OURS — the chart family\'s own kernel output (lib/transformers/chart-frame.js `transformChartSection`, the call the engine made ' +
      'at export), parsed into a DETACHED <template> and moved into the chart body. Its input is a source list REBUILT from the exported ' +
      'chart\'s marks: every value read off the page is a decoded string (an attribute via `dataset`, a key label\'s text), and each is ' +
      'escaped (`esc`) before it enters the list, so a label such as `<img onerror>` reaches the kernel as text and leaves it as text. A ' +
      'mark\'s note is never re-serialized: the exported <template class="chart-detail"> NODE is moved into the new drawing. Runs only in ' +
      'the --fluid viewer, on charts it snapshotted at boot. Pinned by test/unit/runtime/chart-redraw.test.js "a forged label redraws as ' +
      'text, not markup" (engineering/decisions/2026-11-03-responsive-tables.md §"Charts redraw on demand").',
  },
  {
    file: 'docs/src/lib/trama/pipeline.ts',
    sink: 'svg.innerHTML',
    count: 1,
    provenance:
      'OURS — Trama writes the markup its adapter paints (and the same string again when a live layout ' +
      'holds the last drawing). Two adapters call it: the flowchart ' +
      '(lib/plugins/chart-family/kinds/flowchart/flowchart.layout.js), painting from `data-fc-model`, and the state ' +
      'chart (lib/plugins/chart-family/kinds/state-chart/state-chart.layout.js), painting from `data-sc-model`. A deck ' +
      'can FORGE either attribute in raw HTML and the slide sanitizer keeps it (DOMPurify keeps data-*), so ' +
      'neither adapter trusts any of it: its sanitizeModel rebuilds every structural field from a closed set ' +
      'or an integer range and drops the rest, and every author string is escaped where it is painted. ' +
      'A node\'s ICON (`icon=`, lib/plugins/chart-family/shared/graph-icons.js) is read back out of the ' +
      'HARNESS, which a deck can forge as well: Trama\'s `drawing` rebuilds it from six shape elements and ' +
      'their geometry attributes, each value checked against the characters geometry is written in and ' +
      'every number in it bounded at 1e4, inside a wrapper that clips two units past the icon grid, and ' +
      'keeps nothing else (no other element, style, href, event or paint). ' +
      'Pinned by test/unit/components/flowchart.test.js "a forged model cannot inject markup", ' +
      'test/unit/components/state-chart.test.js "a forged model paints nothing outside the painter\'s vocabulary" ' +
      'and test/unit/components/graph-icons.test.js "a forged harness cannot inject markup" and ' +
      '"the cases the red team probed are pinned".',
  },
  {
    file: 'lib/plugins/host-browser.mjs',
    sink: 'target.innerHTML',
    count: 1,
    provenance:
      'THIRD PARTY, SANITIZED BEFORE IT ARRIVES — the drawing a page\'s DRAW HOST answers, written into a plugin\'s placeholder by ' +
      '`ctx.drawInto(target, job)`, the ONE writer for every plugin that draws in a draw frame (a plugin\'s hydrate never assigns markup ' +
      'itself, so a new such plugin adds no entry here). Only the Studio and Playground previews offer a host ' +
      '(docs/src/lib/preview-draw-host.ts); every other surface has none and never reaches this line. The host runs the plugin\'s library in a ' +
      'sandboxed draw frame (an opaque origin: no storage, no network, no reach into the Studio; lib/packages/draw-frame-core.mjs) and ' +
      'sanitizes what the frame returns BEFORE it answers, because the runtime has no sanitizer to run it here: through the plugin\'s own ' +
      '`finish` (which receives the slide and diagram sanitizers) or, for a plugin with none, through `sanitizeSlideHtml` ' +
      '(docs/src/lib/preview-draw-host-impl.ts `drawKind`). So the string written is a sanitizer\'s output, and the guard is those calls in the host: ' +
      'its tests (docs/src/lib/preview-draw-host.test.ts "a plot\'s drawing is sanitized before the runtime sees it", ' +
      'preview-draw-host.generic.test.ts "gives a kind with no host half the safe default") fail if either stops. A host that answered ' +
      'unsanitized markup would be a new undeclared sink in the host, which this census would not see: do not add one without sanitizing there.',
  },
  // Mermaid's two entries MOVED with its diagram pass, verbatim, from lib/runtime/index.js into the
  // plugin (phase D's browser half, `render.exec.hydrate: "pass"`): same sinks, same counts, same
  // provenance — the pass still runs inside the preview frame, after the builder sanitized.
  {
    file: 'lib/plugins/mermaid/mermaid.hydrate.js',
    sink: 'target.innerHTML',
    count: 4,
    provenance:
      'THIRD PARTY (2 of 4) — the SVG mermaid.render() returns, injected on the fresh-render path and ' +
      'again on the mermaidSvgCache replay of the same string. Contained by securityLevel:\'strict\', ' +
      'pinned behaviorally in docs/e2e/mermaid-post-sanitize.spec.ts, NOT by a sanitizer: DOMPurify ' +
      'strips <foreignObject> and <style>, i.e. every node label and all diagram styling. The other TWO ' +
      'are empty-string CLEARS, which parse no markup: attachError\'s, before it rebuilds the block from ' +
      'text nodes, and resetFenceAfterFailure\'s, which drops a HELD SVG (the previous source\'s ink, put ' +
      'there by adoptOutgoingDiagrams) on the two failure paths that return a fence to `pending` without ' +
      'passing through attachError. Both write the literal \'\', so neither can carry a payload; they are ' +
      'counted because this arm matches the receiver expression, not the value. ' +
      'The SVG pair stayed at TWO through the same-task replay (2026-09-05-diagram-fence-flash.md), ' +
      'and that is the fact worth pinning: the replay runs from a MutationObserver microtask as well ' +
      'as from the debounced walk, but both call ONE `settleFenceFromCache`, so a second caller added ' +
      'no second place that parses the string. A future caller must reuse that helper for this count ' +
      'to hold — writing `job.target.innerHTML` inline would read to this text matcher as a new, ' +
      'undeclared sink.',
  },
  // The Mermaid plugin's RENDER WORKER, found by the plugin walk since its kernels moved into
  // lib/plugins/mermaid/shared/ (#2509 P5; it lived in lib/integrations/mermaid/, outside this
  // census, with the same two writes). It is NOT a preview-frame sink: the census matches it
  // because every lib/plugins file is walked, and the declaration says where it really runs.
  {
    file: 'lib/plugins/mermaid/shared/render-worker.js',
    sink: 'container.innerHTML',
    count: 2,
    provenance:
      'THIRD PARTY (1 of 2) — the SVG mermaid.render() returns, written into `#container` of the CLI ' +
      "bake's OWN headless Chromium page: mermaid-cli's render page (the plugin's copy, vendor/render-page/" +
      "index.html, with the FontAwesome stylesheet mmdc 12 links) plus the Mermaid library, " +
      'given one diagram definition and an init config of ' +
      'palette-derived theme variables, so it can read the drawn SVG back out. It never runs in the ' +
      'preview frame or any document a reader opens; the SVG it reads out reaches the deck as the ' +
      "bake's output, which the export path's HARD RULE #22 arms already cover. Contained by " +
      "securityLevel:'strict' in the init config (shared/init-directive.js). The other write is an " +
      'empty-string CLEAR before each render, which parses nothing.',
  },
  {
    file: 'lib/plugins/mermaid/mermaid.hydrate.js',
    sink: 'errEl.innerHTML',
    count: 1,
    provenance: 'OURS — clears the themed diagram error block to the empty string before it is rebuilt from text nodes.',
  },
  // `li.innerHTML` and `td.innerHTML` USED TO BE HERE, declared "OURS — already-sanitized
  // text". That reasoning was WRONG and the census said so in writing, which is the exact
  // failure a provenance census exists to prevent: both read their label from
  // `element.textContent`, which DECODES entities, so markup the sanitizer had deliberately
  // left inert came back live and `innerHTML` re-parsed it. Demonstrated on the real
  // Playground (`top.__pwned = 1`). They are now built with `document.createElement` +
  // `textContent` (`badgeSpan` in lib/runtime/index.js), so there is no sink to declare.
  // Do NOT re-add an entry here to "cover" a reinstated innerHTML — fix the sink instead.
  {
    file: 'lib/runtime/index.js',
    sink: 'document.body.insertAdjacentHTML',
    count: 1,
    provenance:
      'OURS — texturePatternDefs(), an <svg><defs> of categorical texture patterns built entirely from ' +
      "this repo's literal ramps and geometries in lib/core/accessibility-textures.js. No caller-supplied " +
      'string reaches the markup. Since #1863 the document DOES choose WHICH of the eight sets are built: ' +
      'texturePrefixesReferencedIn() scans the page CSS for `url(#<prefix>-N)` and returns matches from a ' +
      'CLOSED list of eight literal prefixes. Document text therefore selects among our fixed strings, ' +
      'and can never become one — an unrecognized id selects nothing rather than being echoed.',
  },
];

// ─── D11: the host writes every provider attribute (record note §5.7, step 3) ───────────────
// A data provider (a plugin, the `meta` record) DECLARES typed fields; the HOST validates each value and writes the
// `data-*` attribute itself, so no provider can emit an attribute the host did not check
// (engineering/decisions/2026-10-17-meta-record.md §5.7, D11). Two shapes break that, and this gate finds both:
//
//   1. A COMPUTED attribute name: `attrSet(`data-${key}`, …)` / `setAttribute('data-' + key, …)` anywhere under lib/.
//      A name built from data is a door for any key a record or a plugin can name. The one sanctioned writer is the
//      host's apply step; each entry carries its justification, and an entry with no writer left fails as stale.
//   2. A PLUGIN writing a slide-metadata attribute by name (`setAttribute('data-footer', …)`, `attrSet('data-focus',
//      …)`): the field belongs to `meta`, and only the host's apply step writes it. Budget 0, no allowlist. (A plugin
//      writing such a name into its OWN markup string, as the code block's `data-focus-style` on its `<pre>`, is not an
//      attribute write on the slide and is not matched.)
const SANCTIONED_PROVIDER_ATTRIBUTE_WRITERS = [
  {
    file: 'lib/engine/slides.js',
    why: 'THE host apply step (`lattice_directives_apply`): writes `data-<key>` for each APPLIED_DIRECTIVES key only, ' +
      'after the internal reader validated every value by type (lib/core/meta-internal.mjs `readInternal`).',
  },
];
// A computed name in every write shape the review found passing (#3136): a call (`attrSet`, `setAttribute`, `attrJoin`,
// `toggleAttribute`, `setAttributeNS(ns, …)`), markdown-it's `attrPush([name, v])`, and `dataset[name] = v`.
const COMPUTED_DATA_ATTR = /\b(?:(?:attrSet|setAttribute|attrJoin|toggleAttribute)\(\s*|setAttributeNS\(\s*[^,()]+,\s*|attrPush\(\s*\[\s*)(?:`data-\$\{|['"]data-['"]\s*\+)|\bdataset\[\s*(?![\s'"`])[^\]]+\]\s*=(?!=)/g;

/** Problems for one source file's text: computed writers outside the allowlist, and a plugin's literal meta writes. */
function providerAttributeProblems(rel, code, metaAttrs, sanctioned) {
  const out = [];
  const lineOf = (i) => code.slice(0, i).split('\n').length;
  for (const m of code.matchAll(COMPUTED_DATA_ATTR)) {
    if (!sanctioned.has(rel)) out.push(`D11 (record note §5.7): ${rel}:${lineOf(m.index)} writes a data-* attribute whose NAME is computed; only the host's apply step may (SANCTIONED_PROVIDER_ATTRIBUTE_WRITERS, with its justification)`);
  }
  if (rel.startsWith('lib/plugins/')) {
    const literal = new RegExp(`\\b(?:(?:attrSet|setAttribute|attrJoin|toggleAttribute)\\(\\s*|setAttributeNS\\(\\s*[^,()]+,\\s*|attrPush\\(\\s*\\[\\s*)['"\`]data-(${metaAttrs.join('|')})['"\`]`, 'g');
    for (const m of code.matchAll(literal)) out.push(`D11 (record note §5.7): plugin file ${rel}:${lineOf(m.index)} writes \`data-${m[1]}\`, a slide-metadata attribute; declare the field and let the host's apply step write it`);
    // `el.dataset.focusStyle = v` / `el.dataset['focus-style'] = v` is the same attribute (#3136).
    const camel = new Map(metaAttrs.map((a) => [a.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase()), a]));
    for (const m of code.matchAll(/\bdataset(?:\.([A-Za-z]\w*)|\[\s*['"`]([\w-]+)['"`]\s*\])\s*=(?!=)/g)) {
      const attr = m[1] ? camel.get(m[1]) : metaAttrs.includes(m[2]) ? m[2] : camel.get(m[2]);
      if (attr) out.push(`D11 (record note §5.7): plugin file ${rel}:${lineOf(m.index)} writes \`data-${attr}\` through \`dataset\`, a slide-metadata attribute; declare the field and let the host's apply step write it`);
    }
  }
  return out;
}

/** @param {string[]} errors  @param {{root?: string, sanctioned?: Array<{file: string}>}} [opts] (tests) */
function checkProviderAttributeWriters(errors, opts = {}) {
  const root = opts.root || ROOT;
  const entries = opts.sanctioned || SANCTIONED_PROVIDER_ATTRIBUTE_WRITERS;
  const sanctioned = new Set(entries.map((e) => e.file));
  const { APPLIED_KEYS, kebab } = require('../lib/core/meta-keys.mjs');
  const metaAttrs = [...APPLIED_KEYS].map(kebab);
  const used = new Set();
  for (const file of listSourceFiles(path.join(root, 'lib'))) {
    const rel = relPosix(root, file);
    if (!/\.[cm]?js$/.test(rel) || /\.generated\.[cm]?js$/.test(rel) || /\.test\.[cm]?js$/.test(rel)) continue;
    const code = stripCodeComments(readCssSource(file));
    if (sanctioned.has(rel) && COMPUTED_DATA_ATTR.test(code)) used.add(rel);
    COMPUTED_DATA_ATTR.lastIndex = 0;
    for (const p of providerAttributeProblems(rel, code, metaAttrs, sanctioned)) errors.push(p);
  }
  for (const e of entries) if (!used.has(e.file)) errors.push(`D11: SANCTIONED_PROVIDER_ATTRIBUTE_WRITERS names ${e.file}, which no longer writes a computed data-* attribute; remove the stale entry`);
}

function listSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isVendoredLibraryDir(dir, e)) continue; // a plugin's third-party copy is not our source
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    // Any DOT-prefixed entry, generalizing the `.astro` special case this replaces. Hidden
    // directories in a source tree are caches and staging areas, never source: `.astro`,
    // and the `.dist.tmp-<pid>` a library builder writes while it works. A gate that walked
    // into the latter died on a `.d.ts` mid-write (#2117), which is not a defect in the tree
    // it is describing.
    if (e.name.startsWith('.')) continue;
    if (isTransientProbe(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listSourceFiles(p, out);
    else if (/\.(?:js|ts|tsx|mjs|cjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

// ── Fixed e2e sleeps are sanctioned, one entry per (file, duration) ─────────────
// A fixed `page.waitForTimeout(n)` in the e2e suite is a bet that a loaded CI box finishes
// inside an interval somebody guessed. On a NIGHTLY suite, losing that bet produces a red
// indistinguishable from a real failure (#1526). Some are still correct — an assertion whose
// pass condition is "and then nothing else happened" cannot be polled, and the tick of a
// hand-rolled polling loop is not a settle at all — so this is an ALLOWLIST, not a ban.
//
// WHY A GATE AND NOT A SWEEP. #1564 judged 21 of them, one at a time, and that judgment cost
// a measurement pass, a checker and an inversion. Nothing protected it: new sleeps land from
// unrelated feature PRs at about the rate a sweep removes them — `gallery-preview-budget`
// added 11 the same week #1526 was filed and was never counted in it. Left ungated, the count
// returns and, worse, the ABSENCE of a justification stays ambiguous between "judged and
// kept" and "nobody ever looked". This list makes that difference explicit and checkable.
//
// COUNTS ARE OF WAITS, NOT OF `waitForTimeout(` MATCHES. #1526 recorded back-gesture as "14"
// because that is the grep. Its `settle` is ONE declaration called 23 times, so the file's
// real figure is 24. A gate that counted text would certify that file as nearly clean while
// 23 fixed waits sat behind one helper — so a sleep that is the whole body of a named
// single-expression helper is counted at its CALL SITES, recorded here as `via`.
//
// Three ways to fail, and the last two are the point:
//   · an UNLISTED (file, duration) — a new sleep nobody justified;
//   · a STALE entry whose sleep is gone — the allowlist rotting into fiction;
//   · a COUNT that drifted — e.g. a 24th `settle(page)` call, which no text grep would see.
const SANCTIONED_E2E_SLEEPS = [
];

// Extensions Playwright's default testMatch admits. NOT `listSourceFiles`, which omits
// `.mts`/`.cts`/`.jsx` — widening that shared walker would change what other gates scan.
const E2E_EXTS = /\.(?:[cm]?[jt]sx?)$/;

function listE2EFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
    if (e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listE2EFiles(p, out);
    else if (E2E_EXTS.test(e.name)) out.push(p);
  }
  return out;
}

/**
 * Census of FIXED WAITS under an e2e directory, grouped by (file, argument).
 *
 * PARSED, not grepped, and deliberately so. Two hand-rolled attempts got this wrong in ways
 * that mattered: a `\d+`-only regex silently missed `waitForTimeout(SETTLE_STEP_MS)`, and a
 * hand-written comment/string blanker read the three backticks inside the regex literal
 * `/^\s*(```|~~~)/` (studio-preview-perf.spec.ts:72) as a template literal and swallowed the
 * rest of that file — hiding four real sleeps with the build green. A JS lexer written in
 * regex is a false-pass generator; the compiler already has one.
 *
 * THE CONTRACT:
 *  · comments and string/template literals cannot be miscounted — the parser never sees them
 *    as code, and a sleep quoted in prose is not a call expression;
 *  · the argument may be any expression; a non-numeric one is keyed by its TEXT
 *    (`SETTLE_STEP_MS`), so renaming a literal to a constant does not escape the ledger;
 *  · a sleep that is the ENTIRE body of a named function — `const f = … =>`, `function f()`,
 *    async or not, concise body or a single-statement block — counts once per REFERENCE to
 *    that name, recorded as `via`. Bodies that merely CONTAIN a sleep among other work are
 *    not helpers and count once, which is why `readHeaderSettled` counts 1;
 *  · an EXPORTED sleep helper is counted across every file in the directory;
 *  · NOT modeled, and therefore counted as one: runtime multiplicity (a sleep inside a
 *    loop). Tests pin that as a known limit.
 */
function e2eSleepCensus(dir) {
  let ts;
  try {
    ts = require('typescript');
  } catch {
    throw new Error('checkE2ESleeps needs the `typescript` devDependency to parse the e2e suite');
  }
  const files = listE2EFiles(dir);
  const parsed = files.map((f) => ({
    file: f,
    rel: relPosix(ROOT, f),
    sf: ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true),
  }));

  // FAIL LOUD ON A FILE WE COULD NOT PARSE. `createSourceFile` is error-TOLERANT: it recovers
  // from a syntax error and hands back a partial tree without throwing, so a malformed spec
  // silently contributes zero sleeps and the ledger shrinks with the build green. That is the
  // third time this census has been able to miss a real sleep quietly (a `\d+`-only regex, a
  // hand-rolled string blanker, and this), so the parse result is now checked rather than
  // trusted. A gate that cannot see a file must say so, not certify it.
  const unparsable = parsed.filter((x) => (x.sf.parseDiagnostics || []).length > 0);
  if (unparsable.length) {
    const names = unparsable.map((x) => x.rel).join(', ');
    throw new Error(
      `checkE2ESleeps could not parse ${unparsable.length} e2e file(s): ${names}. ` +
      'A parse failure makes the sleep census silently incomplete, so it is an error rather ' +
      'than a smaller inventory. Fix the syntax (or narrow E2E_EXTS if the file is not a spec).',
    );
  }

  const eachNode = (node, fn) => { fn(node); node.forEachChild((c) => eachNode(c, fn)); };

  /**
   * References to `name`, excluding its own declaration and import/export specifiers.
   *
   * `member` flips which side counts. A free helper is referenced bare (`settle(p)`), so a
   * `.settle` property access is somebody else's symbol and must NOT count. An object-property
   * or class-method helper is the opposite: every call site IS `h.settle(p)`, so excluding
   * property accesses reported 1 for a helper called N times — a `via` that implied call-site
   * counting which never happened.
   *
   * KNOWN LIMIT, shared by both modes: this is textual identifier matching with no scope or
   * import resolution, so a shadowed local of the same name, or a same-named symbol in a file
   * that never imports the helper, inflates the count. That direction fails LOUD (a drifted
   * count), which is why it is tolerated rather than solved with a type checker.
   */
  const refCount = (name, sf, member = false) => {
    let n = 0;
    eachNode(sf, (node) => {
      if (!ts.isIdentifier(node) || node.text !== name) return;
      const p = node.parent;
      if (!p) return;
      if ((ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isParameter(p)
        || ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p)) && p.name === node) return;
      if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p) || ts.isImportClause(p)) return;
      const isMemberRef = ts.isPropertyAccessExpression(p) && p.name === node;
      if (member ? !isMemberRef : isMemberRef) return;
      n++;
    });
    return n;
  };

  /** The named function whose ENTIRE body is this call, if any. */
  const sleepHelperFor = (call) => {
    let body = call.parent && ts.isAwaitExpression(call.parent) ? call.parent : call;
    // `(p) => (p.waitForTimeout(650))` is a concise body too; the ParenthesizedExpression broke
    // the identity check and silently reported 1 where the truth was N.
    while (body.parent && ts.isParenthesizedExpression(body.parent)) body = body.parent;
    const outer = body.parent;
    if (!outer) return null;
    let fnNode = null;
    if (ts.isArrowFunction(outer) && outer.body === body) fnNode = outer; // concise body
    else if ((ts.isExpressionStatement(outer) || ts.isReturnStatement(outer)) && outer.parent
      && ts.isBlock(outer.parent) && outer.parent.statements.length === 1) {
      const fn = outer.parent.parent;
      if (fn && (ts.isArrowFunction(fn) || ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)
        || ts.isMethodDeclaration(fn))) fnNode = fn;
    }
    if (!fnNode) return null;
    if (ts.isMethodDeclaration(fnNode) && ts.isIdentifier(fnNode.name)) {
      return { name: fnNode.name.text, exported: false, member: true };
    }
    if (ts.isFunctionDeclaration(fnNode) && fnNode.name) {
      return { name: fnNode.name.text, exported: !!fnNode.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) };
    }
    const decl = fnNode.parent;
    if (decl && ts.isPropertyAssignment(decl) && ts.isIdentifier(decl.name)) {
      return { name: decl.name.text, exported: false, member: true }; // `{ settle: (p) => … }`
    }
    if (decl && ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name)) {
      const stmt = decl.parent?.parent;
      return { name: decl.name.text, exported: !!(stmt && ts.canHaveModifiers(stmt) && ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) };
    }
    return null;
  };

  const rows = new Map();
  for (const { rel, sf } of parsed) {
    eachNode(sf, (node) => {
      if (!ts.isCallExpression(node)) return;
      const callee = node.expression;
      // `page['waitForTimeout'](500)` is an ElementAccessExpression: neither a property access
      // nor a bare identifier. Omitting it was a TOTAL bypass — the call produced no row at all
      // and needed no sanction.
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text
        : ts.isIdentifier(callee) ? callee.text
        : ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression)
          ? callee.argumentExpression.text
          : null;
      if (name !== 'waitForTimeout') return;

      const arg = node.arguments[0];
      const numeric = arg && ts.isNumericLiteral(arg);
      const key = arg ? (numeric ? String(Number(arg.text.replace(/_/g, ''))) : arg.getText(sf).trim()) : '(none)';

      const helper = sleepHelperFor(node);
      let count = 1;
      let via;
      if (helper) {
        const scope = helper.exported ? parsed : parsed.filter((x) => x.sf === sf);
        // No -1: refCount already excludes the declaration's own name node.
        const refs = scope.reduce((a, x) => a + refCount(helper.name, x.sf, helper.member), 0);
        if (refs > 0) { count = refs; via = helper.name; }
      }

      const rowKey = `${rel}|${key}`;
      const cur = rows.get(rowKey) || { file: rel, ms: numeric ? Number(key) : key, count: 0, via: undefined };
      cur.count += count;
      if (via) cur.via = via;
      rows.set(rowKey, cur);
    });
  }
  return [...rows.values()].sort((a, b) => a.file.localeCompare(b.file) || String(a.ms).localeCompare(String(b.ms)));
}

/** `1200` reads as `1200ms`; a non-numeric argument reads as the expression it actually is. */
function fmtSleep(ms) {
  return typeof ms === 'number' ? `${ms}ms` : `\`${ms}\``;
}

function checkE2ESleeps(errors, e2eDir = path.join(ROOT, 'docs', 'e2e'), sanctions = SANCTIONED_E2E_SLEEPS) {
  const census = e2eSleepCensus(e2eDir);
  // NUL as the separator, not `|`: a sleep argument is arbitrary expression TEXT, so
  // `waitForTimeout(a || b)` puts pipes inside the key and a printable separator could both
  // collide and mangle the message on the way out.
  const keyOf = (file, ms) => `${file}\u0000${ms}`;

  // A duplicate (file, ms) pair would be last-wins in the lookup below AND both entries would
  // be marked seen — so the loser is neither enforced nor reported stale. Name it, building the
  // message from the entry's own fields rather than by unpicking the key.
  const firstSeen = new Map();
  for (const s of sanctions) {
    const k = keyOf(s.file, s.ms);
    if (firstSeen.has(k)) {
      errors.push(
        `duplicate SANCTIONED_E2E_SLEEPS entries for ${s.file} @ ${fmtSleep(s.ms)} — ` +
        'one silently shadows the other; merge them.',
      );
    } else {
      firstSeen.set(k, s);
    }
  }
  const listed = firstSeen;
  const seen = new Set();

  for (const row of census) {
    const key = keyOf(row.file, row.ms);
    const s = listed.get(key);
    if (!s) {
      seen.add(key);
      errors.push(
        `${row.file} has ${row.count} unsanctioned fixed wait(s) of ${fmtSleep(row.ms)} ` +
        `(the #1526 sweep, gated by #1575). A fixed sleep on the nightly suite is a bet a loaded box ` +
        `finishes inside a guessed interval — name the signal it waits for and poll it bounded, or ` +
        `if the expected outcome is "nothing changes" keep it and add an entry to ` +
        `SANCTIONED_E2E_SLEEPS in tools/check-ownership.js saying why.`,
      );
      continue;
    }
    seen.add(key);
    if (s.count !== row.count) {
      errors.push(
        `${row.file} now has ${row.count} fixed wait(s) of ${fmtSleep(row.ms)}, but SANCTIONED_E2E_SLEEPS ` +
        `records ${s.count}` + (row.via ? ` (counted at the call sites of \`${row.via}\`)` : '') +
        `. Judge the new one and update the entry — a drifting count is how 23 waits hid behind ` +
        `one helper while #1526 recorded the file as "14".`,
      );
    }
  }

  for (const s of sanctions) {
    if (!seen.has(keyOf(s.file, s.ms))) {
      errors.push(
        `stale e2e-sleep sanction in tools/check-ownership.js — ${s.file} no longer has a ` +
        `${fmtSleep(s.ms)} fixed wait (#1575). Remove the SANCTIONED_E2E_SLEEPS entry so the allowlist ` +
        `stays honest.`,
      );
    }
  }
}

// ── A notice says what happened, in one short sentence (the owner, 2026-12-07) ─────────────────
//
// The owner: "the toast also are very verbose which is an antipattern". A notice is one sentence of about
// 60 characters saying what happened ("PDF ready.", "Chat compacted."). Costs, counts, file paths and how-to
// belong in the panel the action came from, or behind a "Details" action. This gate fails a LITERAL message
// passed to `notify`, `notifyAction` or `notifySticky` (docs/src/lib/notify.ts) whose fixed text runs past
// NOTICE_COPY_LIMIT. A template's `${…}` parts are not counted: a name or a number is the reader's own
// content, and the fixed words around it are what grows. A message built elsewhere and passed as a variable
// (`notify(out.note)`) is out of reach, as is the `description` line under it.
const NOTICE_COPY_LIMIT = 60;
const NOTICE_CALL_RE = /\b(notify|notifyAction|notifySticky)\s*\(\s*/g;

/** The fixed text of the string or template literal starting at `text[i]`, or null when none starts there. */
function noticeLiteralAt(text, i) {
  const q = text[i];
  if (q !== '"' && q !== "'" && q !== '`') return null;
  let out = '';
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') { out += text[j + 1] ?? ''; j++; continue; }
    if (c === q) return out;
    if (q === '`' && c === '$' && text[j + 1] === '{') {
      // Skip the interpolation, braces balanced: `${a ? 'x' : ''}` and `${f({ k })}` both close at their own brace.
      let depth = 0;
      for (j += 1; j < text.length; j++) {
        if (text[j] === '{') depth++;
        else if (text[j] === '}' && --depth === 0) break;
      }
      continue;
    }
    if (q !== '`' && c === '\n') return null;
    out += c;
  }
  return null;
}

/** Every literal notice message in one source text: `{ line, fn, message }`, message being its fixed text. PURE. */
function noticeCopyCensus(text) {
  const rows = [];
  NOTICE_CALL_RE.lastIndex = 0;
  let m;
  while ((m = NOTICE_CALL_RE.exec(text)) !== null) {
    const at = m.index + m[0].length;
    const message = noticeLiteralAt(text, at);
    if (message == null) continue;
    rows.push({ line: text.slice(0, m.index).split('\n').length, fn: m[1], message });
  }
  return rows;
}

function listNoticeSources(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'test') continue;
      listNoticeSources(p, out);
    } else if (/\.(tsx?|jsx?|mjs)$/.test(e.name) && !/\.(test|spec)\.|\.generated\.|\.d\.ts$/.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

function checkNoticeCopy(errors, srcDir = path.join(ROOT, 'docs', 'src'), limit = NOTICE_COPY_LIMIT) {
  for (const file of listNoticeSources(srcDir)) {
    const rel = relPosix(ROOT, file);
    // readCssSource, like every gate read here (test/unit/cli/css-nesting.test.js); a TS file passes through as is.
    for (const row of noticeCopyCensus(readCssSource(file))) {
      if (row.message.length <= limit) continue;
      errors.push(
        `${rel}:${row.line} ${row.fn}() says ${row.message.length} characters, over the ${limit}-character notice ` +
        `limit: "${row.message}". Say what happened in one sentence ("PDF ready.", "Chat compacted."), and move ` +
        `costs, counts, paths and how-to to the panel the action came from or behind a "Details" action ` +
        `(owner, 2026-12-07; NOTICE_COPY_LIMIT in tools/check-ownership.js).`,
      );
    }
  }
}

// ── The preview's diagram SCOPE KEY invariant (#1332 step 3) ────────────────────
//
// `lib/plugins/mermaid/shared/diagram-scope.js` keys the preview's Mermaid palette on a section's CLASS
// LIST plus its inline style, so two sections agreeing on both share one resolved
// palette — that grouping is what keeps the cost at one build per band instead of one
// per slide. It is sound only while every declaration of a diagram token comes from
// `:root` or a `section` + class compound. A token declared from a POSITIONAL selector
// (`section:nth-of-type(3)`), an ATTRIBUTE selector, `:has()`, or a container query
// would let two same-classed sections resolve differently and share a key anyway — and
// the failure mode is one slide reading another slide's ink, which is the #1326 bug.
//
// That invariant used to live in a comment saying "no theme does this". This gates it,
// because the codebase already declares custom properties from attribute selectors on
// sections (`section[data-orientation=portrait]`, `section.form[data-family=tall]`, …)
// — none of them a diagram token today, so the idiom is one edit away from the hazard.
//
// Scope: the TRANSITIVE closure of every token `diagramThemeTokens()` reads — a token
// that feeds a diagram token through `var()` sets it just as effectively.
// `:root`, or `section` plus any number of CLASS qualifiers — including a functional
// pseudo-class whose own argument is class-only (`section.dark:not(.print)`, which every
// texture pin uses and which the class-list scope key covers exactly). What is REJECTED
// is a qualifier the key cannot see: a positional pseudo-class, an attribute selector, a
// `:has()`, or a descendant/sibling combinator.
// A REPEATED `:root` is admitted, because it cannot vary per slide — the axis THIS check
// guards. It matches the same single element and carries no qualifier the class-list key
// can miss, so two same-classed slides can never resolve different palettes through it.
//
// It is NOT merely a specificity bump, and an earlier version of this comment said it was.
// `lib/engine/css.js` packs a theme the way Marpit does, rewriting a `:root` that follows a
// combinator; the SECOND `:root` in `:root:root` follows neither, so it survives literally
// onto the `<section>` — where `:root` cannot match. The doubled form is therefore INERT on
// every slide. It is live only at the document root, through the written arm a FLAT sheet
// keeps (the CLI export and the Studio's Webpage player), which is what content outside a
// slide and a root-level `color-scheme` read.
// `engineering/gotchas/marp.md` documents the same class for `:root[…]`.
//
// It is admitted here on the per-slide axis alone, and it is not a form anything should be
// WRITING any more: since #1527 flipped the export concat, plain `:root` wins there too, and
// `checkPackedRootReach` above fails a theme token declared only above plain `:root` (that
// inertness was a live 1.00:1 defect, #1797). This check is the wrong place to enforce that
// — rejecting the shape outright would forbid a selector that is merely useless rather than
// per-slide-variant, which is not the trade this check is about. The rejected shapes are
// unchanged: positional pseudo-class, attribute selector, `:has()`, descendant / sibling
// combinator.
const CLASS_OR_CLASS_ONLY_PSEUDO = String.raw`(?:\.[\w-]+|:(?:not|is|where)\((?:\s*\.[\w-]+\s*,?)+\))`;
const DIAGRAM_SCOPE_SAFE_SELECTOR = new RegExp(`^(?:(?::root)+|section${CLASS_OR_CLASS_ONLY_PSEUDO}*)$`);

function diagramTokenClosure() {
  const { diagramThemeTokens } = require('../lib/plugins/mermaid/shared/mermaid-theme-map');
  // SOURCES, not just the built bundle: `dist/lattice.css` is generated, so scanning it
  // alone lets a violation in `lib/**.css` pass on a stale tree. The bundle is kept in the
  // list because it also carries the base-layer defaults the closure walks through.
  const files = [path.join(ROOT, 'dist', 'lattice.css')];
  const cssDirs = [path.join(ROOT, 'themes'), path.join(ROOT, 'lib')];
  const collect = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
      if (e.name === 'node_modules' || e.name === 'dist') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) collect(p);
      else if (e.name.endsWith('.css')) files.push(p);
    }
  };
  for (const d of cssDirs) collect(d);
  const sources = files.filter((f) => fs.existsSync(f)).map((f) => ({ f, css: stripComments(fs.readFileSync(f, 'utf8')) }));
  // token -> every token named by a var() inside any of its declared values.
  const feeds = new Map();
  for (const { css } of sources) {
    for (const m of css.matchAll(/--([\w-]+)\s*:\s*([^;{}]+)/g)) {
      const deps = [...m[2].matchAll(/var\(\s*--([\w-]+)/g)].map((d) => d[1]);
      if (!feeds.has(m[1])) feeds.set(m[1], new Set());
      for (const d of deps) feeds.get(m[1]).add(d);
    }
  }
  const closure = new Set(diagramThemeTokens());
  const queue = [...closure];
  while (queue.length) {
    for (const dep of feeds.get(queue.pop()) || []) {
      if (!closure.has(dep)) { closure.add(dep); queue.push(dep); }
    }
  }
  return { closure, sources };
}

function checkDiagramScopeSelectors(errors) {
  let closure;
  let sources;
  try {
    ({ closure, sources } = diagramTokenClosure());
  } catch (e) {
    errors.push(`checkDiagramScopeSelectors could not build the diagram token closure: ${e.message}`);
    return;
  }
  for (const { f, css } of sources) {
    const rel = relPosix(ROOT, f);
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const declared = [...rule[2].matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]).filter((t) => closure.has(t));
      if (!declared.length) continue;
      // Drop anything up to the last at-statement terminator: a prelude captured by the
      // brace regex can trail an `@import 'a11y-base';` from the line above it.
      const prelude = rule[1].replace(/^[\s\S]*;/, '');
      if (prelude.trim().startsWith('@')) continue; // an at-rule prelude, not a selector
      for (const sel of prelude.split(',').map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
        if (DIAGRAM_SCOPE_SAFE_SELECTOR.test(sel)) continue;
        errors.push(
          `${rel} declares diagram token(s) ${declared.map((t) => `--${t}`).join(', ')} from the selector ` +
          `"${sel}", which is not \`:root\` or a \`section\` + class compound. The preview keys its ` +
          `Mermaid palette on a section's CLASS LIST (lib/plugins/mermaid/shared/diagram-scope.js, #1332 step 3), so a token ` +
          `set by a positional / attribute / :has() / container selector lets two same-classed slides ` +
          `resolve DIFFERENT palettes and still share one — i.e. one slide renders with another slide's ` +
          `baked ink (#1326). Move the declaration onto a class compound, or change the scope key to ` +
          `cover this axis.`,
        );
      }
    }
  }
}

// ── #1358 — a class-attribute regex must carry a LEFT BOUNDARY ───────────────
//
// A Lattice `<section>` carries BOTH attributes, in this order:
//
//   <section id="1" data-class="content" class="content no-note form" …>
//
// `data-class` is the RAW `_class:` directive payload (mirrored from marp-core);
// `class` is the RESOLVED list, with the deck-wide `class:` register, `form`, the
// default component, `finish-*` and `mode-*` merged in. A bare `/class="([^"]*)"/`
// matches LEFTMOST — so it reads the raw payload, and every token the engine added
// is invisible. It fails in the worst direction: a plausible class list that renders,
// on exactly the slides that name their own `_class:`.
//
// That shipped twice before anyone noticed (#1358): below-note promoted a trailing
// paragraph on `class: no-note` + `_class: content`, and `wrapImageText` skipped the
// `.image-text` panel on `class: image` + `_class: dark` — the second a silent
// divergence from the DOM path, which reads `className` and is right for free.
// The fix is one shared reader (`readClassAttr`, docs/src/lib/ordito/section-walk.ts); this gate
// is what stops the idiom growing back.
//
// KEYED ON AN UNAMBIGUOUS REGEX SHAPE, not on the string `class="`: the trigger is a
// `class` attribute match followed by a CAPTURE CONSTRUCT (an optional group opener, then a
// character class or `.`, then a quantifier). That is a pattern and never literal markup, so
// the hundreds of `<div class="…">` template strings in this repo cannot false-positive.
//
// The trigger and the guard set below are BOTH wider than the first cut, which an adversarial
// review walked straight through. It missed `[^"]+` (one character), `(.*?)`, `([\w -]*)`, and
// the `class\s*=\s*"` spelling that `lib/transformers/pill-tag.js` actually ships; and it
// ACCEPTED `\s*class=` / `\s?class=` — zero-width quantifiers, i.e. no guard at all, and the
// single likeliest thing to write after being told "add a leading `\s`" — while REJECTING
// `(?:^|\s)class=` and `(?<!-)class=`, both strictly correct. A ratchet that passes the bug
// and blocks the fix is worse than no ratchet, because the decision doc cites its existence
// as the reason the idiom cannot grow back.
//
// COVERAGE BOUNDARY, stated plainly, in two parts.
//   SPELLING: this catches regex reads. `split('class="')`, a `new RegExp` built from a
//   VARIABLE, and a DOM `getAttribute` are all out of reach.
//   SCOPE: `lib`, `docs/src`, `docs/scripts`, `tools` and the root emulator, at
//   `.js/.ts/.tsx/.mjs/.cjs/.astro`. `test/**` is excluded (tests assert payloads, not render
//   behavior) and so is generated `dist/**`.
// The load-bearing guarantee is `readClassAttr` being the one reader; this is the ratchet
// that keeps new code pointed at it.
const CLASS_ATTR_REGEX = /class(?:\\?s\*)?=(?:\\?s\*)?"(?:\((?:\?:)?)?(?:\[[^\]]*\]|\.)[*+?]/g;
// A guard is anything that pins the match to a real attribute BOUNDARY. `\b` is NOT one —
// the `-`→`c` transition inside `data-class` is a word boundary, which is the whole trap.
// Written to survive a regex LITERAL (`\s`) and a `new RegExp` template (`\\s`) alike:
//   • a whitespace atom, optionally `+` — but NEVER `*` or `?`, which are zero-width and
//     therefore not guards at all;
//   • a character class containing one, same quantifier rule;
//   • an alternation that pins start-of-string or whitespace — `(?:^|\s)`, `(^|\s)`,
//     `(?:\s|^)` — which is the STRICTEST correct form, since it also handles a bare
//     attribute string;
//   • a negative lookbehind that excludes `-`, in any spelling: `(?<!-)`, `(?<![-\w])`,
//     `(?<![\w-])`;
//   • a literal trailing `-`, i.e. the pattern deliberately targets `data-class` or some
//     other `*-class` attribute.
const CLASS_ATTR_GUARD = new RegExp(`(?:${[
  '\\\\{1,2}s\\+?',
  '\\[[^\\]]*\\\\{1,2}s[^\\]]*\\]\\+?',
  '\\((?:\\?:)?(?:\\^\\|\\\\{1,2}s|\\\\{1,2}s\\|\\^)\\)',
  '\\(\\?<!(?:-|\\[[^\\]]*-[^\\]]*\\])\\)',
  '-',
].map((a) => `(?:${a})`).join('|')})$`);
// Files that legitimately keep an unguarded form, with the reason. Empty today, and
// the gate fails on a STALE entry so it cannot rot into a blanket exemption.
const SANCTIONED_CLASS_ATTR_READS = [];

// ── Front-matter scalar readers ───────────────────────────────────────────────
//
// A front-matter VALUE is cleaned in exactly one place: `frontMatterScalar`
// (lib/core/front-matter-key.js). The idiom below — strip a leading quote, strip a
// trailing quote — is what a hand-rolled reader looks like, and every copy of it was a
// reader that answered differently from the engine. The one that shipped:
// `theme: cuoio  # brand` kept the comment as part of the palette name, so the deck
// silently fell back to the default while Export-to-Marp (real YAML) rendered cuoio.
// Two decks from one source, which is #1416's whole failure class.
//
// Deliberately keyed on the CLEANING idiom, not on "a regex mentioning a key name":
// the latter cannot be told apart from the dozens of legitimate `^key:` matchers that
// only need to LOCATE a line (`paceLine`, `deckClassRefusals*`, the linter's finders).
// Locating a line is fine. Deciding what its value MEANS is what must be shared.
const FM_SCALAR_IDIOM = /\.replace\(\s*\/\^\['"\]\/\s*,\s*''\s*\)/g;
// The SECOND shape, and the one that actually shipped the defect: a front-matter key/value
// pattern that captures the value and anchors to `$`. Eleven `resolve-*` kernels carried it
// (`/^[ \t]*finish:[ \t]*["']?([A-Za-z0-9_-]+)["']?[ \t]*$/m`). The anchor is the bug — a
// trailing YAML comment makes the WHOLE pattern fail, so the register silently resolves to
// nothing while the engine's own parse reads the value fine. Gated separately from the
// cleaning idiom because a kernel can carry this one without carrying that one, which is
// exactly how eleven of them passed a gate written only for the first shape.
const FM_ANCHORED_VALUE = /\/\^\[ \\t\]\*[A-Za-z-]+:\[ \\t\]\*\[["'\\]*\]\?\(\[[^\]]+\]\+\)/g;
// The reader that OWNS the rule, plus mirrors that cannot import it, each with a reason.
// The gate fails on a STALE entry too, so a mirror that gets routed through the shared
// rule cannot leave its exemption behind to cover the next hand-rolled one.
const SANCTIONED_FM_SCALAR_READERS = [
  {
    file: 'lib/core/front-matter-key.js',
    why: 'defines frontMatterScalar — this IS the shared rule',
  },
  {
    file: 'lib/core/resolve-pace.mjs',
    why:
      'ESM the docs site imports directly; Rollup will not resolve named exports off a CJS '
      + 'file outside its root, so requiring front-matter-key.js fails `astro build` while '
      + 'passing vitest and tsc. Sync-gated instead by `front-matter-scalar-parity` in '
      + 'test/unit/core/pace-names.test.js, which drives both over the same shapes.',
  },
  {
    file: 'lib/core/delivery-names.mjs',
    why:
      'Same ESM/Rollup constraint as resolve-pace.mjs — the docs site imports it directly '
      + '(the Studio settings menu via docs/src/lib/delivery-names.js, PresentOverlay via '
      + 'resolve-delivery.mjs, which re-exports this parse). Sync-gated by '
      + '`delivery-parse-parity` in test/unit/core/delivery-names.test.js, which drives this '
      + 'parse and lint-core\'s frontMatterScalar-based rule over the same lines.',
  },
  {
    file: 'lib/core/glossary-auto.mjs',
    why:
      'Same ESM/Rollup constraint as resolve-pace.mjs — the docs site imports it directly '
      + 'in render-engine.ts. Mirrors the rule inline and is covered by the same '
      + '`front-matter-scalar-parity` test.',
  },
  {
    file: 'lib/core/resolve-bookends.mjs',
    why:
      'Same ESM/Rollup constraint as resolve-pace.mjs — the docs site imports it directly '
      + '(PresentOverlay and narration-bake via docs/src/lib/resolve-bookends.js). Sync-gated by '
      + '`front-matter-scalar-parity` in test/unit/core/resolve-bookends.test.js, which drives '
      + 'this parse and frontMatterScalar over the same shapes.',
  },
];

function checkFrontMatterReaders(errors) {
  const sanctioned = new Map(SANCTIONED_FM_SCALAR_READERS.map((s) => [s.file, s]));
  const seen = new Set();
  const roots = [
    path.join(ROOT, 'lib'),
    path.join(ROOT, 'docs', 'src'),
    path.join(ROOT, 'docs', 'scripts'),
    path.join(ROOT, 'tools'),
  ];
  const files = [
    ...roots.flatMap((d) => listClassAttrFiles(d)),
    ...[path.join(ROOT, 'lattice.js')].filter((f) => fs.existsSync(f)),
  ];
  for (const file of files) {
    const rel = relPosix(ROOT, file);
    // Tests assert the rule's OUTPUT (and one deliberately writes the idiom down to prove
    // the mirror matches), so they are not readers in the sense this gate polices.
    if (/\.test\.(?:[tj]sx?|mjs|cjs)$/.test(rel)) continue;
    const src = readCssSource(file);
    const spans = commentSpans(src);
    const inProse = (i) => spans.some(([a, b]) => i >= a && i < b); // prose may name the pattern
    let flagged = false;
    for (const [re, what, fix] of [
      [FM_SCALAR_IDIOM, 'hand-rolls a front-matter scalar (strip-leading-quote / strip-trailing-quote)',
        '`frontMatterScalar`'],
      [FM_ANCHORED_VALUE, 'reads a front-matter value with a `$`-anchored pattern, so a trailing YAML comment makes the whole match fail',
        '`frontMatterValue` / `frontMatterName`'],
    ]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(src))) {
        if (inProse(m.index)) continue;
        seen.add(rel);
        if (sanctioned.has(rel)) { flagged = true; break; }
        errors.push(
          `${rel}:${src.slice(0, m.index).split('\n').length} ${what}. That is how a reader ends `
          + `up disagreeing with the engine — \`theme: cuoio  # brand\` resolved to no known `
          + `palette on the CLI/export path while the engine's own parse read \`cuoio\`. Read it `
          + `with ${fix} (lib/core/front-matter-key.js), or add this file to `
          + `SANCTIONED_FM_SCALAR_READERS in tools/check-ownership.js with the reason it cannot.`,
        );
        flagged = true;
        break;
      }
      if (flagged) break;
    }
  }
  for (const s of SANCTIONED_FM_SCALAR_READERS) {
    if (!seen.has(s.file)) {
      errors.push(
        `stale front-matter-reader sanction in tools/check-ownership.js — ${s.file} no longer `
        + `hand-rolls a front-matter scalar. Remove the SANCTIONED_FM_SCALAR_READERS entry so `
        + `the allowlist cannot rot into a blanket exemption.`,
      );
    }
  }
}

// ── The LF ingest-boundary list is a GATE, not a comment (#1349 → #1357 → #1388, #1524) ──
//
// A Windows-authored deck exported in the WRONG PALETTE because ONE front-matter reader of
// ~55 lacked a `\r?`. The repair was not "add `\r?` to that reader" — fifty-odd readers each
// independently remembering it is a design that guarantees the next one forgets. Author text
// is made canonical at an INGEST instead: LF endings, no leading BOM, so no reader downstream
// has to care (`engineering/decisions/2026-08-04-line-endings-lf-boundaries.md`).
//
// WHAT THAT TRADE ACTUALLY BUYS, and why this file has to police it. Centralizing converts N
// redundant partial guarantees into ONE guarantee plus a list that must stay true — so the
// value of the whole design is exactly the accuracy of the boundary list. That list rotted
// TWICE inside #1357 itself (`.gitattributes` said "two others" when there were six; the
// shared helper claimed to be "the ONE function in docs/src" while `deck-source.ts` had been
// doing byte-identical work since #1170), and both times a human caught it, not a machine.
//
// Then it rotted a third time, in the way that matters most: the note's `## What shipped`
// section said this gate existed. It did not. Nine places cited `checkLineEndingBoundaries` /
// `SANCTIONED_EOL_BOUNDARIES` as shipped and load-bearing — CLAUDE.md's doc-index row that
// tells every agent what to do when adding a markdown ingest, `.gitattributes`, the changelog
// and four source comments — while `build:check` ran nothing, because there was nothing to
// run. #1388 (`export-marp` is an unlisted boundary: a BOM'd deck exports in the wrong
// palette) is #1349 recurring one file over, and it reasoned that "the gate cannot see it"
// because the file was missing from the list. The real reason was that the list was fiction.
// #1524 is that finding; this is the gate.
//
// A `## What shipped` heading is a claim, and nothing in the tree checks it.
//
// THE SIX ARMS. Each one is a way the list can become a lie, and each has been watched fail:
//   1. a listed boundary that STOPPED normalizing (the guarantee silently withdrawn);
//   2. a listed boundary whose FILE IS GONE — a stale entry, so the list cannot rot;
//   3. a listed boundary whose normalization COUNT moved, where the count is load-bearing
//      (the engine has two public doors, and #1357 measured what happens when only one of
//      them normalizes: `geometry()` reported 1280x720 while `render()` used 960x720 on the
//      same lone-CR deck — a host fit-scaling against a box the render does not use);
//   4. an UNLISTED normalizer — a second implementation of the fold outside the list, which
//      is precisely what makes the list untrustworthy rather than merely incomplete. This arm
//      is what found `lib/core/boundary-parser.mjs`, a tenth boundary nobody had written down;
//   5. `\r?\n` used to NORMALIZE where a boundary needs `\r\n?`. The first covers Windows CRLF
//      *and* classic-Mac lone CR at identical cost; a reader-style `\r?\n` structurally cannot
//      match a lone CR, because there is no `\n` to anchor on. Not academic: a lone-CR deck
//      mis-SPLIT into slides, so it produced a different page count, not just a palette.
//   6. an ingest that never normalizes AT ALL — a `utf8` read whose front-matter anchor is
//      `^---` followed by a literal newline. Arms 1-5 all key on a fold that EXISTS, so none
//      of them can fail on the shape the whole policy was built for: #1349 and #1388 were both
//      readers with NO fold. An independent checker ran that probe against this gate and found
//      it green over `tools/export-chart-svg.js`, a user-facing CLI reading an author's deck
//      raw. See the arm's own block below for why it is narrow.
//
// Arm 4 keys on the RAW fold idiom, never on a call to the shared helper — delegating to
// `normalizeSourceText` is the behavior this design wants, so flagging its callers would
// punish the right answer. A file that folds line endings for some purpose OTHER than making
// an ingest canonical belongs in SANCTIONED_EOL_NON_BOUNDARIES with its reason, and that list
// is stale-checked too.

// `.replace(/\r\n?/g, …)` — the canonical fold. Matched as source text, so the pattern below
// is doubly escaped: `\\r` here is the two characters a backslash-r occupies in the file.
//
// WIDER THAN THE ONE SPELLING THE TREE HAPPENS TO USE, deliberately, because this pattern does
// two jobs that pull in opposite directions: arm 4 uses it to FIND folds (too narrow = a real
// second normalizer slips past) and arm 1 uses it to CONFIRM one (too narrow = a listed
// boundary that switched to an equivalent spelling is reported as having stopped normalizing,
// which blocks a PR on correct code). `replaceAll` is the one a maker reaches for without
// thinking; `split(/\r\n?/).join('\n')` is the same fold written as a partition.
const EOL_FOLD_IDIOM = /(?:\.replace(?:All)?\(\s*\/\\r\\n\?\/[gimsuy]*\s*,|\.split\(\s*\/\\r\\n\?\/[gimsuy]*\s*\))/g;
// `.replace(/^\uFEFF/, …)` — the BOM strip that rides with it. A BOM is what Notepad,
// PowerShell `>` and Visual Studio emit ALONGSIDE CRLF, and it defeats the same `^---` anchor:
// a BOM'd deck declaring `theme: cuoio` exported in `indaco`, lost its `size:`, and rendered
// its own front matter as a visible extra slide. It also diverged BY PATH — `Blob.text()`
// strips a BOM during the UTF-8 decode, `fs.readFileSync(p, 'utf8')` does not — so the same
// file rendered correctly in the Studio and wrong through the CLI.
// Both spellings count: the literal BOM character (what the first eight boundaries carry) and
// the `\\uFEFF` escape. The literal is house style but it is an INVISIBLE character in the
// source, so an editor or a careless paste can drop it and leave the line looking identical —
// the escape is the legible form and this gate will not punish a boundary for choosing it.
const EOL_BOM_STRIP = /\.replace\(\s*\/\^(?:\uFEFF|\\uFEFF)\/\s*,/g;
// A fold in the WRONG DIRECTION, used as a normalization: `\r?\n` or `\r\n` where a boundary
// needs `\r\n?`. BOTH are caught, and the second is the one that was missed first: `\r\n`
// carries the identical defect — no `\n` to anchor a lone CR on — while looking nothing like
// the spelling the rule names, and four live sites were folding that way, unlisted and silent
// (`tier-filter.js`, the two index builders, `changelog.js`).
//
// Deliberately narrow in the other axis: it requires the replacement to be a bare newline, so a
// reader's `\r?\n` inside a front-matter pattern (`/^---\r?\n/`) and an escaper that folds
// newlines into a `\n` LITERAL (`contact.transform.js`'s vCard writer) are both left alone.
// Only a fold that claims to canonicalize is caught.
const EOL_WRONG_FOLD = /\.replace(?:All)?\(\s*\/(?:\\r\?\\n|\\r\\n)\/[gimsuy]*\s*,\s*(['"`])\\n\1/g;

// Arm 6's two halves. `EOL_UTF8_READ` is any `utf8` text read; `EOL_STRICT_FM_ANCHOR` is a
// front-matter anchor followed by a LITERAL newline and nothing else — `/^---\n/`,
// `startsWith('---\n')`. That narrowness is the whole design of this arm.
//
// The first cut matched any `/^---` not followed by `\r`, and it was WRONG in a way worth
// keeping written down: it fired on four SLIDE-SEPARATOR splits (`/^---\s*$/m`,
// `/^---[ \t]*$/gm`) over repo-committed gallery decks. Those are not the #1349 shape at all —
// `\s` matches `\r`, and `$` under `/m` matches before a CRLF too, so both already tolerate the
// endings this rule is about. Flagging them would have taught the next reader that the arm is
// noise. What #1349 actually was is an anchor that admits exactly one byte after the fence.
const EOL_UTF8_READ = /readFileSync\s*\([^)]*['"]utf-?8['"]|\.text\(\)|readFile\s*\([^)]*['"]utf-?8['"]/;
const EOL_STRICT_FM_ANCHOR = /\/\^---\\n|startsWith\(\s*['"`]---\\n/g;

const EOL_BOUNDARY_ROOTS = ['lib', 'tools', 'docs/src', 'docs/scripts'];
const EOL_BOUNDARY_FILES = ['lattice.js'];

/**
 * The authoritative boundary list. `expect` defaults to the full ingest idiom — BOM strip AND
 * `\r\n?` fold — because a boundary owes both; `.gitattributes` is not JavaScript and declares
 * its own. `count` is optional and pins how many normalization sites the file must carry, for
 * the files where more than one is load-bearing.
 */
const SANCTIONED_EOL_BOUNDARIES = [
  {
    file: '.gitattributes',
    expect: /^\*\s+text=auto\s+eol=lf\s*$/m,
    why: 'the GIT boundary. `text=auto eol=lf` pins the working tree, so a Windows clone checks '
       + 'out LF and cannot commit CRLF back. Everything below is a RUNTIME boundary; this one '
       + 'is why the tree itself stays clean.',
  },
  {
    file: 'lib/engine/index.js',
    count: 1,
    why: 'prepareSource — the ONE preamble render(), geometry(), paneOrientations() and the _tokens() test '
       + 'seam all call, so every door parses front matter alike (#1357 measured the divergence when '
       + 'only render() normalized) and runs the source hooks (a door that skipped them would leave '
       + 'slide-metadata records inert there). One fold, not one per door: a door added later calls '
       + 'prepareSource or reads the deck wrongly, and test/unit/engine/source-doors.test.js drives every door.',
  },
  {
    file: 'lattice.js',
    why: 'readFileOrDie — the CLI\'s only door for author text, and the one that actually fixes '
       + '#1349. The emulator calls resolve-palette on raw file text OUTSIDE the engine\'s '
       + 'render(), so nothing downstream could rescue it.',
  },
  {
    file: 'lib/cli/gallery-gate.js',
    why: 'galleryRemoteRefs — the CLI half of the package gallery gate reads a component\'s '
       + 'gallery.md straight out of a stranger\'s zip or folder. It must read it as the export '
       + 'will: the CLI folds line endings before Mermaid, so a CRLF fence the fence walker '
       + 'cannot match raw is still drawn. Unfolded, a CRLF gallery hid a remote Mermaid image '
       + 'from the gate (HARD RULE #22). lib/ has no shared fold to call; the Studio half calls '
       + 'normalizeSourceText.',
  },
  {
    file: 'tools/chart-finish-divergence.js',
    why: 'reads an author-supplied deck to map slide index to member name, anchoring on `^---`. '
       + 'It also re-emits that text with a <style> prefix for the emulator, so a CRLF deck '
       + 'would be measured with its front matter parsed as body and every variant compared in '
       + 'the default palette — a silently wrong divergence table rather than an error.',
  },
  {
    file: 'tools/split-pages-golden.js',
    why: 'rewrites each gallery\'s front matter to set `size:` before rendering. A CRLF or BOM '
       + 'gallery would keep its authored size, so the golden would record the wrong family and '
       + 'pass while the split under test never ran at that size.',
  },
  {
    file: 'tools/fit-harness.js',
    why: 'splits each source deck into slides on `---` lines and rewrites its front matter to set '
       + '`size:` and `venue:`. A CRLF or lone-CR gallery would mis-split into the wrong slides, '
       + 'and a BOM would hide the front matter, so the harness would score the wrong box.',
  },
  {
    file: 'tools/preset-gate.js',
    why: 'readText — writes a preset recipe into the corpus deck\'s front matter before every '
       + 'render of the deck-preset judging gate. A BOM or CRLF in a recipe or the corpus would '
       + 'hide the front matter, so every row would render the default look and the gate would '
       + 'pass or fail a preset nobody chose.',
  },
  {
    file: 'lib/cli/lint-deck.js',
    why: 'the file read behind `lattice lint` and `npm run lint:deck` (it moved out of tools/ so the '
       + 'published CLI ships it). Without it a Windows author got DIFFERENT LINT ADVICE for identical '
       + 'content — the lint is a reader like any other.',
  },
  {
    file: 'tools/score-variance.js',
    why: 'readDeck — the corpus sweep\'s only door for author text. It scores every committed '
       + 'deck through the SAME lint + review + scorecard path `tools/lint-deck.js` and the '
       + 'Studio Coach run, so an unnormalized read would give a CRLF deck a different GRADE '
       + 'than the identical content in LF, and the tool exists to publish figures that other '
       + 'documents quote. A measurement instrument that reports differently by encoding is '
       + 'worse than no instrument.',
  },
  {
    file: 'lib/authoring/code-format/fmt-cli.mjs',
    why: 'formatDeck — `lattice fmt` reads an author\'s deck, folds CRLF to LF and strips the BOM so '
       + 'the planner reads it as the engine does, then puts both back on write: a formatter must not '
       + 'rewrite a file\'s line endings, only its code blocks.',
  },
  {
    file: 'lib/authoring/meta-migrate.mjs',
    why: 'migrateMetaDeck — the one whole-deck meta migration (`lattice migrate meta`, `lint:deck --fix`, the Studio\'s '
       + '`legacy-directive-comment` quick fix) reads an author\'s deck, folds CRLF to LF and strips the BOM so the '
       + 'kernel reads it as the engine does (it refuses anything else), then puts both back on write: a codemod must not '
       + 'rewrite a file\'s line endings, only its directive comments.',
  },
  {
    file: 'tools/export-marp.js',
    why: 'the deck read in exportMarp(). #1388: this ingest was never normalized, so a BOM\'d or '
       + 'CRLF deck exported to a Marp bundle in the wrong palette — #1349 recurring one file '
       + 'over, at the ninth ingest, because the gate that was supposed to catch it did not exist.',
  },
  {
    file: 'tools/vscode-harness/kit-deck.mjs',
    why: 'the deck read that turns a repo deck into a kit deck for the VS Code harness. It rewrites `theme:` in '
       + 'the front matter it anchors on `^---`, so a BOM\'d or CRLF deck would keep its own palette and reach the '
       + 'preview unstyled: the harness would then measure the wrong surface.',
  },
  {
    file: 'tools/export-chart-svg.js',
    why: 'the deck read in main(). The TENTH ingest, and the one that proves arm 6 earns its '
       + 'place: it had no fold for the other five arms to inspect, so it was invisible to them '
       + 'while `frontmatterTheme` anchored on `/^---\\n/` — stricter than the reader #1349 was '
       + 'about. A BOM\'d or Windows-saved `theme: cuoio` deck exported every chart SVG in the '
       + 'default palette.',
  },
  {
    file: 'lib/core/resolve-palette.js',
    why: 'normalizes its own input rather than growing another `\\r?`. Belt-and-braces now that '
       + 'the read boundaries normalize, and kept because this is the reader #1349 was actually '
       + 'about — a `\\r?\\n` pattern here is what the whole policy exists to make unnecessary.',
  },
  {
    file: 'lib/core/boundary-parser.mjs',
    why: 'normalizeSource() — the boundary path\'s door. Found by arm 4 while writing this gate: '
       + 'a TENTH boundary that no prose list named. Spelled identically to the engine\'s line '
       + 'rather than imported, because the dependency runs lib/engine -> lib/core; '
       + 'test/unit/core/boundary-parser.test.js pins the two spellings together.',
  },
  {
    file: 'docs/src/lib/segno-languages/deck.ts',
    why: 'ingest() — S0 of the Segno deck pipeline, the deck model\'s door (2026-10-22-segno-deck-pipeline.md '
       + '§The design: "no later stage normalizes again"). It strips the BOM and folds \\r\\n and a lone \\r, '
       + 'as the engine does. A zero-dependency package, so it cannot import normalizeSourceText; '
       + 'docs/src/lib/segno-languages/deck.test.ts pins what it folds and what it leaves (U+2028).',
  },
  {
    file: 'docs/src/lib/normalize-source-text.ts',
    why: 'the shared `docs/src` helper — the ONE raw implementation in the docs site. Every other '
       + 'docs/src ingest (StudioShell\'s file open, studio-store\'s session merge, '
       + 'asset-bundle\'s zip read, compose/deck-source) DELEGATES to it, which is why those are '
       + 'not listed here: arm 4 flags a second implementation, never a caller of the first.',
  },
  {
    file: 'tools/agent-pack-eval.mjs',
    why: 'deckFrom() — a model reply is external input and models emit CRLF; it tests `^---` to '
       + 'decide whether the reply IS the deck, so a BOM or CR would send a whole deck through the '
       + 'fence search instead. The nightly agent-pack eval judges what this returns.',
  },
  {
    file: 'docs/src/components/studio/ai/mastro-edits.js',
    why: 'parseEdits — a model reply is external input and models emit CRLF. Carries the pattern '
       + 'inline rather than importing the helper: this is plain JS loaded directly by '
       + '`node --test`, so it cannot import a `.ts` file.',
  },
  {
    file: 'lib/exemplars/tier-filter.js',
    why: 'splitDeck() — takes deck source and decides whether it HAS front matter by testing '
       + '`^---`, so a BOM defeats that anchor exactly as a CRLF does and the whole frontmatter '
       + 'block reads as body. Found by arm 5 (it was folding `\\r\\n`, which cannot match a '
       + 'lone CR) and had no BOM strip at all.',
  },
  {
    file: 'lib/layout/ai.js',
    why: 'coerceComponent — a generated component skeleton is markdown spliced into deck source, '
       + 'so a trailing `\\r` arrives as part of a card title.',
  },
  {
    file: 'tools/check-chart-fit.js',
    why: '`--style` — the same shape as check-jank.js below, and for the same reason: a '
       + 'stylesheet handed on the command line is spliced into the fixture deck as a YAML '
       + 'BLOCK SCALAR, where a CR rides to the end of every injected line and a BOM lands '
       + 'mid-document. Here the flag IS the gate\'s falsifiability lever — the control run '
       + 'that proves it can still go red — so a silently different deck would make the '
       + 'control prove nothing while reporting that it had.',
  },
  {
    file: 'tools/check-jank.js',
    why: '`--style` — a user\'s stylesheet, spliced into the sweep deck as a YAML BLOCK SCALAR. '
       + 'The damage shape is the block scalar rather than a defeated `^---` anchor (the deck '
       + 'itself is generated, so it is LF by construction): a CR rides to the end of every '
       + 'injected line and a BOM lands mid-document, and the deck that comes out is not the '
       + 'one the operator wrote. A measurement rig fed a silently different deck reports '
       + 'numbers for a render nobody asked for.',
  },
];

/**
 * Folds that are NOT ingest boundaries. Recorded rather than ignored, so arm 4 stays a real
 * question ("is this a boundary?") instead of a blanket exemption. Stale entries fail.
 */
const SANCTIONED_EOL_NON_BOUNDARIES = [
  {
    file: 'tools/changesets.js',
    why: 'reads `.changeset/*.md`, which are committed text (LF by .gitattributes), and is itself the gate for them: '
       + '`changesetProblems` REJECTS a CR or a BOM by name before it parses, so normalizing at the read would hide the '
       + 'very bytes it reports. `parseChangeset` also strips both before anchoring on `^---`, for its other callers.',
  },
  {
    file: 'tools/platform-harness.js',
    why: 'folds a PR COMMENT the warm harness reads as a command (`/harness sh` and its bash fence): a comment typed on '
       + 'Windows arrives CRLF, and a CR left in the script makes bash read `ls\\r`. It reads no markdown source and '
       + 'writes nothing back; the folded text only becomes a shell script.',
  },
  {
    file: 'lib/core/meta-edit.mjs',
    why: 'folds a line break inside ONE FIELD VALUE the Studio hands the structured edit (typed in a text box), '
       + 'so the field is written on a single line: a raw CR would end the record\'s value and drop every field in it. '
       + 'It reads no markdown source and writes only that value.',
  },
  {
    file: 'tools/skill-index.js',
    why: 'reads only the repo-committed `design/skills/*.md` files, which `.gitattributes` keeps LF, to '
       + 'build the skill index. It still strips a BOM and folds CRLF before anchoring on `^---`, so a '
       + 'skill saved on Windows fails loudly as "no front matter" only if the block is truly absent.',
  },
  {
    file: 'tools/build-design-kit.mjs',
    why: 'reads only repo-committed text (`design/kit/src/*.md`, `design/skills/*.md`, the canonical docs a skill '
       + 'includes), which `.gitattributes` keeps LF, to assemble the design kit. Like skill-index.js it still strips '
       + 'a BOM and folds CRLF at the read, so a file saved on Windows assembles the same.',
  },
  {
    file: 'tools/make-og-card.js',
    why: 'reads two repo-committed exemplar decks (`exemplars/**/*.md`, LF by .gitattributes) to pull one slide '
       + 'each into the site\'s share card. Like skill-index.js it strips a BOM and folds CRLF before anchoring on '
       + '`^---`, so a deck saved on Windows still yields its slide.',
  },
  {
    file: 'tools/build-kit-repos.mjs',
    why: 'reads only the agent kit\'s built deck skills (`dist/agent-kit/skills/*.md`, copied from the LF '
       + '`design/skills/*.md`) to rewrite their front matter for the Laticent/skills plugin. Like '
       + 'build-design-kit.mjs it strips a BOM and folds CRLF before anchoring on `^---`.',
  },
  {
    file: 'tools/check-html-ref-spans.mjs',
    why: 'folds CR to LF inside the attribute values it COMPARES, to undo what a spec parser\'s input stream '
       + 'does before tokenizing (parse5 builds `a\\nb` from `a\\rb`), so the platform-parser differential '
       + 'compares like with like. It reads repo-committed decks (and seeded fuzz inputs) and writes nothing; an on-demand diagnostic.',
  },
  {
    file: 'tools/squadra/corpus.js',
    why: 'the corpora the Squadra diffs (tools/squadra-reference-diff.js, the lint-core rewrite\'s reference diff) '
       + 'COMPARE, not author input it renders: the lint unit tests\' own inputs, recorded while they run, and the '
       + 'tracked decks they are spliced into. It folds them as `lint:deck --fix` folds a deck at its read, so the frozen '
       + 'lint-core and the new ruleset see the same text; an on-demand diagnostic that writes a report, never a deck.',
  },
  {
    file: 'tools/squadra-fix-diff.js',
    why: 'folds the sources it COMPARES, not author input it renders: the lint unit tests\' own '
       + 'inputs (recorded while they run) and the REPO-COMMITTED tracked decks, which `.gitattributes` '
       + 'keeps LF. It does what `lint:deck --fix` does at its read so both loops see the same text; '
       + 'an on-demand diagnostic that writes a report, never a deck.',
  },
  {
    file: 'tools/conformance-render.js',
    why: 'reads REPO-COMMITTED, generated `lib/components/**/*.gallery.md`, not author text. '
       + '`.gitattributes` guarantees LF in the working tree, so the BOM/CR fold is tolerance for '
       + 'a locally CRLF-saved file; the front matter it strips is the gallery\'s own, and the '
       + 'deck it builds is rendered by the engine, which normalizes its own input.',
  },
  {
    file: 'tools/chart-finish-reach.mjs',
    why: 'reads the REPO-COMMITTED `lib/components/chart/chart.gallery.md`, not author text. '
       + '`.gitattributes` guarantees LF in the working tree, and the one anchor it uses strips the '
       + 'gallery\'s own front matter so a `theme:` / `color-mode:` block can be prepended; the deck '
       + 'it writes is rendered by the engine, which normalizes its own input. An on-demand '
       + 'diagnostic, so a CRLF-saved gallery would misreport its own run, never a deck.',
  },
  {
    file: 'tools/build-capabilities.js',
    why: 'reads REPO-COMMITTED `tools/script-docs/*.md` description files, not author text. '
       + '`.gitattributes` guarantees LF in the working tree, so the BOM/CR fold is tolerance '
       + 'for a locally CRLF-saved file; nothing downstream of it decides a palette or a slide '
       + 'count. Same shape as the decisions and gotchas indexes below.',
  },
  {
    file: 'tools/build-decisions-index.js',
    why: 'reads REPO-COMMITTED notes, not author text. `.gitattributes` (`* text=auto eol=lf`, '
       + 'the first boundary in the list above) already guarantees LF in the working tree on '
       + 'every platform, so this fold is tolerance for a locally CRLF-saved note and nothing '
       + 'downstream of it decides a palette or a slide count. A BOM here breaks the index build '
       + 'loudly rather than producing a silently wrong artifact.',
  },
  {
    file: 'tools/build-gotchas-index.js',
    why: 'same shape as the decisions index above — repo-committed markdown behind '
       + '`.gitattributes`, folded for tolerance rather than to make author text canonical.',
  },
  {
    file: 'docs/src/components/playground/PlaygroundApp.tsx',
    why: 'a COMPARISON fold, not an ingest. The '
       + 'Playground asks ONE question with it: has the author edited the deck since Explore '
       + 'handed it to the editor? CodeMirror stores a document with its own line separator, '
       + 'so a source that arrived CRLF comes back LF and raw equality reports an edit nobody '
       + 'made, silently dropping a plan walk and stripping the ?c=/?s= params. Neither string '
       + 'is written back and nothing downstream of the answer decides a palette or a slide '
       + 'count. It strips no BOM because there is no document '
       + 'here whose front matter a BOM could defeat — the deck that IS ingested goes through '
       + 'the editor and the engine, both already boundaries.',
  },
  {
    file: 'tools/verify-narrated-player.mjs',
    why: 'reads ONE repo-committed demo deck (examples/ltt-timing-track.md) behind '
       + '`.gitattributes`, to export it narrated as the export sign-off artifact. The fold is '
       + 'tolerance for a locally CRLF-saved copy; the verifier asserts on what it renders, so a '
       + 'wrong palette would fail its own mode check loudly rather than ship anywhere.',
  },
  {
    file: 'tools/spike-video-export.mjs',
    why: 'the LTT step-3 measuring spike (engineering/decisions/2026-09-25-video-export.md). It '
       + 'reads one deck (the repo-committed test/fixtures/q3-board-review.md by default) to pull '
       + 'its inline captions, and hands the SOURCE to buildPlayerHtml, which is the boundary. The '
       + 'fold is tolerance for a CRLF-saved --deck; the spike asserts on the MP4 it writes, so a '
       + 'wrong read fails its own checks loudly rather than shipping anywhere.',
  },
  {
    file: 'lib/core/note-grammar.mjs',
    why: 'folds inside ONE NOTE BODY (`dedent`), to find the indentation its lines share, so a note written indented '
       + 'inside its comment reads flush. The body is a comment\'s text, already cut out of a document; the fold '
       + 'shapes the note a person reads and writes nothing back. It strips no BOM because there is no document '
       + 'here whose front matter a BOM could defeat (engineering/decisions/2026-11-20-four-notes.md).',
  },
  {
    file: 'lib/cli/migrate-notes.mjs',
    why: 'a ROUND TRIP, not an ingest: `lattice migrate notes` reads a deck, folds it to LF and drops its BOM so the '
       + 'codemod scans one shape, then writes the rewritten deck back with the file\'s OWN line endings and BOM. '
       + 'Nothing it folds reaches the engine or another reader; a deck it does not change is left byte for byte.',
  },
];

function checkLineEndingBoundaries(
  errors,
  sanctions = SANCTIONED_EOL_BOUNDARIES,
  exempt = SANCTIONED_EOL_NON_BOUNDARIES,
  root = ROOT,
) {
  const countMatches = (src, re) => {
    re.lastIndex = 0;
    let n = 0;
    while (re.exec(src)) n += 1;
    return n;
  };

  // ── Arms 1–3: every listed boundary still normalizes, still exists, still counts ──
  for (const s of sanctions) {
    const abs = path.join(root, s.file);
    if (!fs.existsSync(abs)) {
      errors.push(
        `stale line-ending sanction in tools/check-ownership.js — ${s.file} no longer exists. `
        + `Remove the SANCTIONED_EOL_BOUNDARIES entry so the boundary list stays honest; a list `
        + `that names a file nobody ships is how the last one rotted `
        + `(engineering/decisions/2026-08-04-line-endings-lf-boundaries.md).`,
      );
      continue;
    }
    const src = fs.readFileSync(abs, 'utf8');
    if (s.expect) {
      // A `/g` here would carry `lastIndex` between calls — this function runs once per
      // `build:check` AND four times per test file in the same process, so the second call
      // would resume mid-file and report a boundary as broken at random.
      if (s.expect.global || s.expect.sticky) {
        errors.push(
          `SANCTIONED_EOL_BOUNDARIES entry for ${s.file} declares a stateful \`expect\` regex `
          + `(\`g\`/\`y\` flag). Drop the flag — .test() on a global regex advances lastIndex, so `
          + `repeat calls in one process would report this boundary as broken at random.`,
        );
        continue;
      }
      if (!s.expect.test(src)) {
        errors.push(
          `${s.file} is a sanctioned line-ending boundary but no longer matches its declared `
          + `normalization (${s.expect}). Restore it or remove the SANCTIONED_EOL_BOUNDARIES entry.`,
        );
      }
      continue;
    }
    const folds = countMatches(src, EOL_FOLD_IDIOM);
    const boms = countMatches(src, EOL_BOM_STRIP);
    if (folds === 0 || boms === 0) {
      errors.push(
        `${s.file} is a sanctioned line-ending boundary but no longer normalizes author text `
        + `(fold sites: ${folds}, BOM strips: ${boms}; both must be nonzero). An ingest owes BOTH `
        + `\`.replace(/^\\uFEFF/, '')\` and \`.replace(/\\r\\n?/g, '\\n')\` — a BOM defeats the `
        + `\`^---\` front-matter anchor exactly like a CRLF does, and it is worse: it also diverges `
        + `BY PATH, because Blob.text() strips one during the UTF-8 decode and fs.readFileSync does `
        + `not. Restore the normalization, or remove the entry if this stopped being an ingest.`,
      );
      continue;
    }
    // BOTH halves are pinned, not just the fold. Pinning only the fold left the exact hole the
    // count exists to close, one channel over: a refactor could drop `render()`'s BOM strip while
    // `geometry()` kept its own, and the gate stayed green on 2 folds + 1 BOM strip. The BOM is
    // the half this file's own comment calls the worse one, because it also diverges BY PATH.
    for (const [what, got] of [['fold', folds], ['BOM-strip', boms]]) {
      if (s.count != null && got !== s.count) {
        errors.push(
          `${s.file} declares ${s.count} line-ending normalization site(s) in `
          + `SANCTIONED_EOL_BOUNDARIES but carries ${got} ${what}(s). The count is pinned because `
          + `this file has more than one door and they must agree — normalizing only one of the `
          + `engine's two public doors made geometry() report 1280x720 while render() used `
          + `960x720 on the same lone-CR deck (#1357). Normalize the new door too, or update the `
          + `count with the reason.`,
        );
      }
    }
  }

  // ── Arms 4–5: nothing folds line endings outside the list, and nobody folds it backwards ──
  const listed = new Set(sanctions.map((s) => s.file));
  const excused = new Map(exempt.map((e) => [e.file, e]));
  const seenExempt = new Set();
  const files = [
    ...EOL_BOUNDARY_ROOTS.flatMap((d) => listClassAttrFiles(path.join(root, d))),
    ...EOL_BOUNDARY_FILES.map((f) => path.join(root, f)).filter((f) => fs.existsSync(f)),
  ];
  for (const file of files) {
    const rel = relPosix(root, file);
    // Tests assert the rule's OUTPUT and one deliberately writes both spellings down to prove
    // they differ, so they are not boundaries in the sense this gate polices. Generated bundles
    // inline their sources' folds and are regenerated from them, never hand-edited (#2).
    if (/\.test\.(?:[tj]sx?|mjs|cjs)$/.test(rel) || /\.generated\.[a-z]+$/.test(rel)) continue;
    const src = readCssSource(file);
    const spans = commentSpans(src);
    const inProse = (i) => spans.some(([a, b]) => i >= a && i < b); // prose may name the pattern
    const lineOf = (i) => src.slice(0, i).split('\n').length;
    const firstLive = (re) => {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(src))) if (!inProse(m.index)) return m.index;
      return -1;
    };

    // A file both lists excuse is answered ONCE, before any arm runs. The first cut ran arm 5
    // ahead of this and never consulted `excused` at all, so a legitimate comparison-fold
    // written `\r?\n` red-lit `build:check` for everyone with NO legal remedy: listing it as a
    // non-boundary added a bogus stale-sanction error on top, and the fix its message implied
    // (switch to `\r\n?`) simply moved the failure to arm 4. A gate a maker cannot satisfy is
    // worse than no gate, because the only way past it is to edit the gate.
    if (excused.has(rel)) {
      if (firstLive(EOL_FOLD_IDIOM) !== -1 || firstLive(EOL_WRONG_FOLD) !== -1) seenExempt.add(rel);
      continue;
    }

    EOL_WRONG_FOLD.lastIndex = 0;
    let w;
    while ((w = EOL_WRONG_FOLD.exec(src))) {
      if (inProse(w.index)) continue;
      errors.push(
        `${rel}:${lineOf(w.index)} normalizes line endings with a pattern that cannot match a `
        + `lone CR (\`\\r?\\n\` or \`\\r\\n\`) where a boundary needs \`\\r\\n?\`. The last covers `
        + `Windows CRLF AND classic-Mac lone CR at identical cost; the other two structurally `
        + `CANNOT match a lone CR, because there is no \`\\n\` to anchor on. A lone-CR deck `
        + `mis-SPLIT into slides — a different page count, not just a different palette. Spell it `
        + `\`\\r\\n?\`, then declare the site: SANCTIONED_EOL_BOUNDARIES if it is a markdown `
        + `ingest (strip the BOM too), SANCTIONED_EOL_NON_BOUNDARIES with its reason if it is not `
        + `(engineering/decisions/2026-08-04-line-endings-lf-boundaries.md).`,
      );
    }

    if (listed.has(rel)) continue;
    const fold = firstLive(EOL_FOLD_IDIOM);
    if (fold !== -1) {
      errors.push(
        `${rel}:${lineOf(fold)} folds line endings to LF but is not in `
        + `SANCTIONED_EOL_BOUNDARIES. A second implementation of the fold outside the list is what `
        + `makes the list untrustworthy rather than merely incomplete — the whole design is "one `
        + `guarantee plus a list that must stay true". If this is a markdown INGEST, strip the BOM `
        + `too and add it to SANCTIONED_EOL_BOUNDARIES with its justification (in docs/src, call `
        + `normalizeSourceText instead unless the file cannot import TypeScript). If it folds for `
        + `some other reason, add it to SANCTIONED_EOL_NON_BOUNDARIES saying which.`,
      );
      continue;
    }

    // ── Arm 6: an ingest that never normalizes AT ALL ─────────────────────────────────
    // The other five arms all key on a fold that EXISTS — they police how it is spelled and
    // whether it is written down. None of them can see the defect the whole policy was built
    // for: #1349 was a reader with NO normalization, and #1388 was the same thing one file
    // over. A gate that only inspects existing folds certifies a tree in which the next
    // unnormalized ingest is invisible, which is how `tools/export-chart-svg.js` sat in `tools/`
    // reading a deck raw and anchoring on `/^---\n/` — stricter than the reader #1349 was
    // about — while every doc in the repo said the loop was closed.
    //
    // The signal is deliberately conjunctive and cheap: the file READS text (`utf8`) and
    // ANCHORS FRONT MATTER on `^---` without tolerating a `\r`. Either half alone is common and
    // harmless; together they are a front-matter parse over bytes nobody canonicalized, which is
    // exactly the #1349 shape. It cannot catch every unnormalized ingest — one that parses front
    // matter some other way still slips — so this narrows the blind spot rather than closing it,
    // and the docblock above says so rather than claiming otherwise.
    // This file is where the pattern is WRITTEN DOWN in order to be searched for, which is the
    // same reason `commentSpans` exists three arms up. It reads no author text.
    if (rel === 'tools/check-ownership.js') continue;
    if (EOL_UTF8_READ.test(src) && firstLive(EOL_STRICT_FM_ANCHOR) !== -1) {
      const at = firstLive(EOL_STRICT_FM_ANCHOR);
      errors.push(
        `${rel}${at === -1 ? '' : `:${lineOf(at)}`} reads text as utf8 and anchors front matter on `
        + `\`^---\` without normalizing line endings first. That is #1349 exactly: a BOM or a CRLF `
        + `defeats the \`^---\` anchor, so the front matter is read as BODY and the deck exports in `
        + `the DEFAULT palette, silently. Normalize at the read — \`.replace(/^\\uFEFF/, '')\` then `
        + `\`.replace(/\\r\\n?/g, '\\n')\` — and add the file to SANCTIONED_EOL_BOUNDARIES. If it `
        + `only ever sees repo-committed text (LF by .gitattributes), say so in `
        + `SANCTIONED_EOL_NON_BOUNDARIES instead.`,
      );
    }
  }
  for (const e of exempt) {
    if (!seenExempt.has(e.file)) {
      errors.push(
        `stale line-ending non-boundary sanction in tools/check-ownership.js — ${e.file} no longer `
        + `folds line endings. Remove the SANCTIONED_EOL_NON_BOUNDARIES entry so the exemption list `
        + `cannot rot into a blanket waiver.`,
      );
    }
  }
}

// Comment SPANS, not comment LINES. The line-based first cut skipped any line whose leading
// text began `*`, which a continuation line of a multi-line expression also does — so a live
// matcher could be parked past the gate by putting it after `  * factor;`. Spans are anchored
// at line start (`^[ \t]*`), so a `/*` inside a string literal cannot open a bogus span that
// swallows real code. Prose still gets to write the bad pattern down, which this file and
// `section-walk.js`'s docblock both need in order to explain it.
function commentSpans(src) {
  const spans = [];
  for (const re of [/^[ \t]*\/\*[\s\S]*?\*\//gm, /^[ \t]*\/\/.*$/gm]) {
    let m;
    while ((m = re.exec(src))) spans.push([m.index, m.index + m[0].length]);
  }
  return spans;
}

const CLASS_ATTR_EXTS = /\.(?:js|ts|tsx|mjs|cjs|astro)$/;
function listClassAttrFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isVendoredLibraryDir(dir, e)) continue; // a plugin's third-party copy is not our source
    if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue; // hidden = cache/staging, never source
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listClassAttrFiles(p, out);
    else if (CLASS_ATTR_EXTS.test(e.name)) out.push(p);
  }
  return out;
}

function classAttrOffenses(dirs = {}) {
  const roots = dirs.roots || [
    path.join(ROOT, 'lib'),
    path.join(ROOT, 'docs', 'src'),
    path.join(ROOT, 'docs', 'scripts'),
    path.join(ROOT, 'tools'),
  ];
  // The root emulator only — there is no root `lattice-runtime.js` (the runtime's source is
  // `lib/runtime/**`, already covered by the `lib` root), and naming a file that does not
  // exist reads as a coverage claim the gate does not honor.
  const extra = dirs.files || [path.join(ROOT, 'lattice.js')];
  const files = [...roots.flatMap((d) => listClassAttrFiles(d)), ...extra.filter((f) => fs.existsSync(f))];
  const out = [];
  for (const file of files) {
    const rel = relPosix(ROOT, file);
    if (/\.test\.(?:[tj]sx?|mjs|cjs)$/.test(rel)) continue; // tests assert payloads, not render behavior
    const src = readCssSource(file);
    const spans = commentSpans(src);
    CLASS_ATTR_REGEX.lastIndex = 0;
    let m;
    while ((m = CLASS_ATTR_REGEX.exec(src))) {
      const before = src.slice(Math.max(0, m.index - 24), m.index);
      if (CLASS_ATTR_GUARD.test(before)) continue;
      if (spans.some(([a, b]) => m.index >= a && m.index < b)) continue;
      out.push({ file: rel, line: src.slice(0, m.index).split('\n').length, snippet: m[0] });
    }
  }
  return out;
}

function checkClassAttrReads(errors) {
  const sanctioned = new Map(SANCTIONED_CLASS_ATTR_READS.map((s) => [s.file, s]));
  const seen = new Set();
  for (const o of classAttrOffenses()) {
    seen.add(o.file);
    if (sanctioned.has(o.file)) continue;
    errors.push(
      `${o.file}:${o.line} matches a class attribute with no left boundary (\`${o.snippet}…\`) — it will read ` +
      `\`data-class="<raw _class: payload>"\` instead of the RESOLVED class list, which is #1358. Read it with ` +
      `\`readClassAttr\` (docs/src/lib/ordito/section-walk.ts), or guard the pattern with a leading \`\\s\`. ` +
      `\`\\b\` is not a guard: the boundary inside \`data-class\` is a word boundary.`,
    );
  }
  for (const s of SANCTIONED_CLASS_ATTR_READS) {
    if (!seen.has(s.file)) {
      errors.push(
        `stale class-attribute sanction in tools/check-ownership.js — ${s.file} no longer matches a class ` +
        `attribute unguarded (#1358). Remove the SANCTIONED_CLASS_ATTR_READS entry so the allowlist stays honest.`,
      );
    }
  }
}

// `root`/`sanctions` are injected ONLY so the gate's own test can drive it over a scratch
// tree. Writing probe files into the real `docs/src` — the first shape of that test — is a
// self-inflicted red build: `node --test` runs files concurrently, so a probe present for
// one test is seen by every other check scanning the same tree, and a crash between write
// and cleanup leaves a file that fails `build:check` outright. It did exactly that once.
function checkPreviewHtmlSinks(errors, sanctions = SANCTIONED_PREVIEW_BUILDERS, root = ROOT, exempt = SANCTIONED_STYLE_SINK_EXEMPT) {
  const DOCS_SRC = path.join(root, 'docs', 'src');
  const sanctioned = new Map(sanctions.map((s) => [s.file, s]));
  const seen = new Set();
  for (const file of listSourceFiles(DOCS_SRC)) {
    const rel = relPosix(root, file);
    if (rel.endsWith('.test.ts') || rel.endsWith('.test.js')) continue; // tests assert payloads, not preview frames
    const src = readCssSource(file);
    if (!PREVIEW_BUILDER_MARKER.test(src)) continue;
    seen.add(rel);
    if (!sanctioned.has(rel)) {
      errors.push(
        `${rel} builds a live preview frame (injects the runtime <script>) but is not a sanctioned ` +
        `preview builder (HARD RULE #22). Untrusted engine HTML in a same-origin srcdoc is XSS / ` +
        `OpenRouter-key theft (#616) — sanitize the slide HTML via sanitizeSlideHtml ` +
        `(lib/core/sanitize-slide-html.js, re-exported by docs/src/lib/sanitize-slide-html.js) before it enters the frame, then add this file to ` +
        `SANCTIONED_PREVIEW_BUILDERS in tools/check-ownership.js with a justification.`,
      );
      continue;
    }
    if (!SANITIZE_CALL.test(src)) {
      errors.push(
        `${rel} is a sanctioned preview builder but no longer calls sanitizeSlideHtml (HARD RULE #22) — ` +
        `restore the call or its srcdoc reopens the #616 XSS hole.`,
      );
    }
  }
  for (const s of sanctions) {
    if (!seen.has(s.file)) {
      errors.push(
        `stale preview-builder sanction in tools/check-ownership.js — ${s.file} no longer builds a ` +
        `preview frame (HARD RULE #22). Remove the SANCTIONED_PREVIEW_BUILDERS entry so the allowlist stays honest.`,
      );
    }
  }
  checkDocumentStyleSinks(errors, exempt, root);
  checkCssTreeRewrapSinks(errors, root);
}

/**
 * HARD RULE #22, STYLESHEET channel — every `docs/src` module that assembles a WHOLE HTML
 * document containing caller CSS must run that CSS through `sanitizeStyleText`.
 *
 * Discovery is by document assembly, NOT by the preview-builder marker, and that is the
 * whole point: the runtime-`<script>` idiom marks a live preview frame and has no causal
 * relation to "embeds untrusted CSS". Keying the stylesheet arm on it missed
 * `share-export.ts`, whose `buildSelfContainedDoc` puts the same composed sheet in the same
 * `<style>` shape into a file that is DOWNLOADED AND SHARED — the one path here with a real
 * author-to-recipient split, where a preview frame is mostly self-XSS.
 *
 * A `<style>`'s content is HTML RAWTEXT: it ends at the first `</style`, inside a CSS
 * comment or string just the same, and the remainder is parsed as markup.
 *
 * Scope is `DOC_STYLE_SINK_ROOTS` — the docs site AND the CLI export pipeline. See that
 * constant for why the roots stop where they do.
 */
function checkDocumentStyleSinks(errors, exempt = SANCTIONED_STYLE_SINK_EXEMPT, root = ROOT) {
  const excused = new Map(exempt.map((e) => [e.file, e]));
  const seen = new Set();
  // A root is a directory to walk or a single file to read; `lattice.js` is the
  // latter, and resolving it by `listSourceFiles` would silently scan nothing.
  const files = [];
  for (const r of DOC_STYLE_SINK_ROOTS) {
    const abs = path.join(root, r);
    if (!fs.existsSync(abs)) continue;
    if (fs.statSync(abs).isDirectory()) listSourceFiles(abs, files);
    else files.push(abs);
  }
  for (const file of files) {
    // Compare and REPORT in posix form: the allowlist and the tests are written with `/`,
    // and `path.relative` hands back `\` on Windows. The markup arm above is deliberately
    // left as it was — its non-normalization is pre-existing and off this change's path
    // (HARD RULE #18), and it is inert on every platform CI runs.
    const rel = relPosix(root, file);
    if (rel.endsWith('.test.ts') || rel.endsWith('.test.js')) continue;
    const src = readCssSource(file);
    if (!DOC_ASSEMBLER_MARKER.test(src) || !STYLE_SINK_MARKER.test(src)) continue;
    seen.add(rel);
    if (excused.has(rel)) continue;
    if (!SANITIZE_STYLE_CALL.test(src)) {
      errors.push(
        `${rel} assembles a complete HTML document with a <style> element but does not call ` +
        `sanitizeStyleText (HARD RULE #22, stylesheet channel). A <style>'s content is HTML RAWTEXT — ` +
        `a \`</style>\` carried in theme or author CSS ends the element even from inside a CSS comment ` +
        `or string, and everything after it is parsed as markup. In a same-origin preview frame that is ` +
        `script execution and OpenRouter-key theft (#616, HARD RULE #24); in a downloaded export it is ` +
        `the same, aimed at whoever opens the file. Pass the stylesheet through sanitizeStyleText ` +
        `(lib/core/sanitize-style-text.mjs), or add this file to SANCTIONED_STYLE_SINK_EXEMPT with a reason.`,
      );
    }
  }
  for (const e of exempt) {
    if (!seen.has(e.file)) {
      errors.push(
        `stale style-sink exemption in tools/check-ownership.js — ${e.file} no longer assembles a ` +
        `document with a <style> element (HARD RULE #22). Remove the SANCTIONED_STYLE_SINK_EXEMPT entry ` +
        `so the allowlist stays honest.`,
      );
    }
  }
}

/**
 * HARD RULE #22, STYLESHEET channel, THIRD shape — the css-tree RE-WRAP.
 *
 * `checkDocumentStyleSinks` keys on document assembly, which structurally cannot see a
 * module that assembles no document and instead takes CSS back OUT of one, runs it through
 * `prunePlayerCss` / `prunePlayerFontFaces`, and puts it back in a FRESH `<style>` element.
 * That round trip is a css-tree parse→generate, and css-tree normalizes the escape into a
 * live terminator again:
 *
 *     IN   section::after{content:"<\/style>"}
 *     OUT  section::after{content:"</style>"}
 *
 * So whatever guarded the document upstream is undone at the re-wrap, and the re-wrap owes
 * the call itself. There used to be two such sites, twins: the CLI's (`lattice.js`) and the
 * browser's (`player-prune-browser.ts`, whose output `share-export.ts` mounts in a
 * same-origin frame and then hands to a recipient). The first cut of this work guarded one
 * of the two, and a red-team pass drove the other to a real cross-origin fetch from the
 * shipped artifact — which is exactly the kind of one-twin fix a gate exists to stop
 * happening a third time. Since 2026-10-16 both hosts call one kernel,
 * `lib/export/player-prune.js` `prunePlayerHtml`, which owns the only re-wrap.
 *
 * Scope is `DOC_STYLE_SINK_ROOTS`, and the marker is the MECHANISM: a file that calls a
 * prune AND rebuilds a `<style>` element. A prune consumer that only reads sizes owes
 * nothing, and a `<style>` re-wrap with no prune is the document guard's business, not
 * this one's.
 *
 * PER SITE, not per file — and that difference is the whole point of adding a check rather
 * than widening an existing one. Every other arm of #22 is satisfied by one call anywhere
 * in the file (§5 of the governing note lists that weakness; §4b finding 7 is a second
 * unguarded sink hiding behind a guarded one). Both re-wrap files rebuild TWO elements and
 * call the guard elsewhere besides, so a file-scoped rule here would have certified either
 * twin with its CSS re-wrap stripped — measured, not assumed. Each `<style…>` rebuild
 * therefore has to carry the call between its own opener and its own closer.
 *
 * Returns the discovered files, so its test can assert the known two are still found
 * rather than trusting a green run over an empty set.
 *
 * WHAT IT CANNOT SEE — stated here because the other two arms state theirs (§5, §9.5 of the
 * governing note) and an undeclared envelope is how a gate gets trusted past its worth. All
 * measured against THIS implementation, all SILENT while genuinely re-wrapping pruned CSS:
 *
 *   · the `<style>` opener and closer hoisted into constants (`const OPEN = '<style>'`), so
 *     the element never appears next to the value. Nothing short of a parser sees this one;
 *   · the prune in one module and the re-wrap in another (taint is tracked per file);
 *   · more than 400 characters between the opener and the closer;
 *   · the prune imported under an alias (`import { prunePlayerCss as prune }`);
 *   · the same code in a `.astro` file — `listSourceFiles` takes only js/ts/tsx/mjs/cjs;
 *   · a guard applied to the WRONG tainted value inside one interpolation.
 *
 * Shapes it DOES catch, listed because an earlier proximity-based cut missed all of them:
 * `replaceAll`, `split().join()`, slice-concatenation, a replacer carrying a long comment,
 * a one-level alias of the prune result, a second tainted value beside a guarded one, and a
 * `sanitizeStyleText(` that appears only inside a comment. It also no longer fires on
 * correctly-guarded code that hoists the sanitized value into a local first.
 *
 * What it buys is that the shape both real twins use cannot lose its guard silently, and
 * that a new re-wrap written any ordinary way is caught. That is worth having and is not the
 * same as coverage — the durable defense for these sites is the guard census in
 * `test/unit/export/style-guard-census.test.js`, which pins the call count by value.
 */
function checkCssTreeRewrapSinks(errors, root = ROOT) {
  const PRUNE_CALL = /\bprunePlayer(?:Css|FontFaces)\s*\(/;
  // One `<style…>` rebuild: the opener, then everything up to the matching closer. Both
  // the template-literal (`${…}`) and the concatenation (`' + x + '`) forms land here.
  const REWRAP_SITE = /<style[^>]*>((?:(?!<\/style)[\s\S]){0,400}?)<\/style/gi;
  // Names that HOLD pruned CSS: assigned straight from a prune, plus one level of aliasing
  // (`cssResult = pruned` is the real shape in both twins). Tracking the VALUE is what makes
  // this precise, and it replaced a proximity heuristic — "is there a `.replace(` within 160
  // characters" — that was wrong in both directions: it missed a re-wrap done with
  // `replaceAll`/`split().join()`/slice-concat, or one whose replacer carried a comment (the
  // most likely accidental shape in a codebase that comments inside callbacks), and it fired
  // on correctly-guarded code that hoisted the sanitized value into a local first.
  const TAINT_FROM_PRUNE = /(?:const|let|var)?\s*\b([A-Za-z_$][\w$]*)\s*=\s*[^;\n]*\bprunePlayer(?:Css|FontFaces)\s*\(/g;
  const ALIAS_OF = (name) => new RegExp(`(?:const|let|var)?\\s*\\b([A-Za-z_$][\\w$]*)\\s*=\\s*[^;\\n]*\\b${name}\\b`, 'g');
  // A name is CLEAN once it is assigned from the guard: `const safe = sanitizeStyleText(x)`.
  const CLEANED = /(?:const|let|var)?\s*\b([A-Za-z_$][\w$]*)\s*=\s*sanitizeStyleText\s*\(/g;
  const files = [];
  for (const r of DOC_STYLE_SINK_ROOTS) {
    const abs = path.join(root, r);
    if (!fs.existsSync(abs)) continue;
    if (fs.statSync(abs).isDirectory()) listSourceFiles(abs, files);
    else files.push(abs);
  }
  const seen = [];
  for (const file of files) {
    const rel = relPosix(root, file);
    if (/\.test\.[cm]?[jt]s$/.test(rel)) continue;
    const src = readCssSource(file);
    if (!PRUNE_CALL.test(src)) continue;
    // Which locals hold pruned CSS, and which have been through the guard.
    const tainted = new Set([...src.matchAll(TAINT_FROM_PRUNE)].map((x) => x[1]));
    for (const base of [...tainted]) {
      for (const a of src.matchAll(ALIAS_OF(base))) if (a[1] !== base) tainted.add(a[1]);
    }
    const cleaned = new Set([...src.matchAll(CLEANED)].map((x) => x[1]));
    for (const c of cleaned) tainted.delete(c);
    if (!tainted.size) continue;
    const mentionsTaint = (text) => [...tainted].some((n) => new RegExp(`\\b${n}\\b`).test(text));
    let found = false;
    for (const m of src.matchAll(REWRAP_SITE)) {
      const body = m[1];
      // A literal body (no interpolation, no concatenation) is our own static CSS.
      if (!/\$\{|['"`]\s*\+|\+\s*['"`]/.test(body)) continue;
      // Only elements built out of PRUNED CSS are this check's business. `lattice.js`'s
      // base64 font block is a fixed manifest in the same file and must stay out.
      if (!mentionsTaint(body)) continue;
      found = true;
      // EVERY interpolation carrying a tainted value must carry the call, not just one
      // somewhere in the body. "Somewhere in the body" is satisfied by a second, guarded
      // value sitting beside an unguarded one — and by a `sanitizeStyleText(` written inside
      // a COMMENT. Both were measured passing an earlier cut of this check while the pruned
      // CSS went out raw.
      const interpolations = body.match(/\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g) || [];
      const carriers = interpolations.filter(mentionsTaint);
      if (carriers.length && carriers.every((x) => SANITIZE_STYLE_CALL.test(x))) continue;
      // Concatenation form (`'<style>' + x + '</style>'`) has no `${…}` to inspect, so it
      // falls back to the whole body — weaker, and stated as such in the docblock.
      if (!carriers.length && SANITIZE_STYLE_CALL.test(body)) continue;
      errors.push(
        `${rel} rebuilds a <style> element from css-tree-pruned CSS without sanitizeStyleText ` +
        `(HARD RULE #22, stylesheet channel): \`${m[0].slice(0, 70).replace(/\s+/g, ' ')}…\`. ` +
        `css-tree's parse→generate normalizes \`<\\/style\` back into a live element terminator, ` +
        `so the guard applied where the document was assembled is undone here — and the result ` +
        `is downloaded by a recipient. Re-sanitize the pruned CSS at THIS re-wrap; a call ` +
        `elsewhere in the file does not cover it.`,
      );
    }
    if (found) seen.push(rel);
  }
  return seen;
}


/**
 * THE PLUGIN MIGRATION RATCHET — the old mechanisms the plugin system replaces may only shrink
 * (engineering/decisions/2026-09-27-plugin-system.md §7).
 *
 * This repo's record is systems built beside the thing they replace and never finished, which
 * leaves two idioms where there was one. So each phase that moves an integration onto the plugin
 * host deletes what it replaces IN THE SAME PR, and this gate counts what is left:
 *
 *   fenceWrappers       assignments to a `fence` property (`rules.fence =`, `r['fence'] =`) —
 *                       markdown-it's fence renderer, whatever the receiver is called — anywhere under lib/, docs/src or the emulator, except
 *                       the host's one table in lib/plugins/host.js. Each is a fence renderer that
 *                       wraps the previous one, so registration order decides who wins and
 *                       nothing checks it. The host's fence table replaced them (phase B: 0).
 *   pluginTokenNames    a plugin's token type (`math_block`, …) written in CODE outside
 *                       lib/plugins — a consumer hand-naming a plugin's output instead of reading
 *                       the registry. Derived from the generated grammar, so a new plugin's
 *                       tokens are covered the day it lands.
 *   drawnFenceClasses   `language-<fence>` written in CODE outside lib/plugins, for a fence a
 *                       browser runtime draws from its code block (`drawn.generated.mjs` —
 *                       Mermaid's). Each is a roster that finds the plugin's figures by naming
 *                       it — a wait selector, a "needs the library" probe, a bake gate — where
 *                       the registry should answer (lib/plugins/drawn-probe.mjs). Phase D moved
 *                       Mermaid onto the host and left 18; its browser half took them to 0.
 *   drawnLibraryUrls    `<plugin>Url` (`mermaidUrl`) written outside lib/plugins, for a plugin a
 *                       browser runtime draws: a library address threaded by hand through pages
 *                       and frame builders, where the host's `payload` loads it.
 *   drawnSettleStates   `data-<plugin>-state` / `data-<plugin>-final` (and their `dataset`
 *                       spellings) outside lib/plugins, in code AND CSS: a private settle state
 *                       beside the host's one `data-lattice-settle`, which no capture that reads
 *                       the host's barrier can see.
 *   runtimePluginNames  the name of a plugin with a browser half (`mermaid`, `functionPlot`,
 *                       `function-plot`, any case) in lib/runtime CODE: the runtime doing a plugin's
 *                       work by hand where it should drive the plugin through the registry
 *                       (`PASSES`, `HYDRATORS`). Phase D's browser half moved Mermaid's diagram
 *                       pass into lib/plugins/mermaid/mermaid.hydrate.js and took this from 139 to 0.
 *   pluginAssetsOutside a plugin's stylesheet (`.css`) or highlight grammar (`*.hljs.js`) living in
 *                       lib/integrations/<plugin>/, where the engine installs it by hand, instead of
 *                       in the plugin (`styles`, `highlight`). Phase D's browser half: 2 → 0. It
 *                       looks only there, under those two name shapes — the shape this repo grew;
 *                       it is not a census of every file that styles a plugin.
 *   bakeContextByName   one plugin's bake record read BY NAME (`contexts.get('mermaid')`) outside
 *                       lib/plugins, where the host's generic hook (`state.rebake`) should answer.
 *                       Phase D's browser half: 1 → 0. (The bake's SERVICES are held generic at
 *                       run time instead: `bakeDeck` refuses any not in BAKE_SERVICES.)
 *   drawnFigureClasses  a drawn plugin's OWN output class (`render.figureClasses` in its manifest:
 *                       Mermaid's `.mermaid`, `.mermaid-svg`) used as a SELECTOR outside lib/plugins
 *                       — in code, CSS, or a component manifest — where the host's
 *                       `[data-lattice-figure]` marker, which every drawn plugin's pass and bake
 *                       write, should answer. Phase D's last consumers: 36 → 0. ENVELOPE: it counts
 *                       the selector shape (`.mermaid` after a selector boundary — a quote, space,
 *                       comma, paren, bracket, combinator or brace — or after a tag name); a JS property read
 *                       such as `window.mermaid` is not a selector and is not counted. It also counts
 *                       `[class~=mermaid]`, `[x].mermaid`, and the DOM's class APIs
 *                       (`classList.contains('mermaid')`, `className === 'mermaid-svg'`), which are the
 *                       plugin's own idiom INSIDE lib/plugins and a consumer's outside it. NOT counted,
 *                       because each reads the same as a JS property access: a class after `)`
 *                       (`:is(.a).mermaid` — `(globalThis as T).mermaid` is the same text), after
 *                       another class (`.x.mermaid` — `s.props.mermaid`) or after the tag `a`
 *                       (`a.mermaid` — `if (a.mermaid)`). Scans lib,
 *                       tools, themes, docs/src, docs/scripts and the emulator; tests are exempt.
 *
 * Over budget fails: something re-grew the old way. UNDER budget fails too, naming the new
 * count, so the budget ratchets down in the PR that earned it and can never silently rot upward
 * again.
 */
const PLUGIN_MIGRATION_BUDGET = Object.freeze({ fenceWrappers: 0, pluginTokenNames: 0, drawnFenceClasses: 0, drawnLibraryUrls: 0, drawnSettleStates: 0, runtimePluginNames: 0, pluginAssetsOutside: 0, bakeContextByName: 0, drawnFigureClasses: 0, adapterReadsVoice: 0 });

/**
 * THE DESIGN-VOICE ARM (`adapterReadsVoice`, #3666 S5; engineering/decisions/2026-11-29-studio-reaches-plugins-through-
 * the-contract.md §5, §8.7). A plugin that hands a third-party library its theme reads type and color through the
 * host's design voice (`ctx.voice`, lib/plugins/host-voice.js), never on its own. This counts, in a LIBRARY ADAPTER's
 * own JavaScript (a plugin whose manifest brings a `payload` or a `vendor` library: today mermaid, function-plot and
 * math), the seven shapes of working one out alone:
 *
 *   getComputedStyle      a live read of the page's cascade
 *   getPropertyValue(     a custom property read off a declaration
 *   '--token'             a token NAME as a string, `'--' + name` or a `--${name}` template (the key of a read); `var(--x)` is NOT counted:
 *                         a CSS reference the page resolves is palette-blind, which is the point
 *   a font-family literal `font-family: Outfit` / `fontFamily: 'Outfit'`; a `var()`, `inherit` or a template is not
 *   a font size           `font-size: 14px` (px, pt or rem), `fontSize: '14px'`, `fontSize: 14`, `el.style.fontSize = '14px'`,
 *                         `fontSize: { literal: '14px' }`, `…TextSize: { literal: '18px' }`
 *   a font attribute      `.attr('font-size', 12)`, `setProperty('font-family', …)`, `style('font-size', …)`
 *
 *   ctx.token(            a read through the host's raw token reader, which hands back any token by name
 *
 * ENVELOPE. A regex count catches the shapes code is written in, not deliberate obfuscation: a name assembled from
 * pieces (`'-'+'-fs'`, `String.fromCharCode`) or a method looked up by a string passes. It is a ratchet on habit, not a
 * sandbox; review and the plugin's own tests hold the rest. Comments are blanked first. `vendor/`, generated files and tests are out. A read that is LAYOUT
 * MEASUREMENT rather than voice (a box's size, a stage's reset, a hidden tooltip a library measures in) is listed in
 * SANCTIONED_VOICE_READS with its reason and a count, held exactly like the budget. Mermaid's colors are not counted
 * as voice here: its 166-key map names tokens without `--` and reads them through the host's reader, which is the
 * contract (#3562 put Mermaid's colors on core tokens). The chart family draws its own SVG with `var()` references and
 * is not a library adapter; its face comes from the voice too (shared/chart-phone.js), outside this count.
 */
const SANCTIONED_VOICE_READS = Object.freeze({
  'lib/plugins/mermaid/mermaid.draw-shim.mjs': {
    count: 5,
    why: 'not voice: four `getPropertyValue` reads of @font-face DESCRIPTORS (family, weight, style, src), to ship the files a '
      + 'diagram\'s faces need to the draw frame; and the base style of Mermaid\'s own hover tooltip (`font-size:12px`), '
      + 'invisible (opacity 0) and never in an export, whose look the diagram\'s sheet then overrides',
  },
  'lib/plugins/mermaid/mermaid.narrate.js': {
    count: 3,
    why: 'not voice: Mermaid\'s own link syntax, which the narrator parses out of a fence body: the sequence arrow `--x` and '
      + 'the class connector `--o` (aggregation), twice. They are arrowheads in diagram source, never a token name, and '
      + 'nothing reads the page\'s style (moved from lib/core/chart-narration.js with the narrate role, #3666 S8)',
  },
});

function adapterVoiceReads(root = ROOT, sanctions = SANCTIONED_VOICE_READS) {
  const SIZE = String.raw`\d+(?:\.\d+)?(?:px|pt|rem)`;
  const PATTERNS = [
    ['getComputedStyle', /\bgetComputedStyle\b/g],
    ['getPropertyValue', /\.getPropertyValue\s*\(/g],
    // A plugin setting or clearing its OWN property for its stylesheet (`setProperty('--fp-scale', k)`) is a write, not a read.
    ['token string', /(?<!(?:set|remove)Property\(\s*)(['"`])--[a-z][\w-]*\1|(['"`])--\2\s*\+|`--\$\{/g],
    ['font-family literal', /font-family\s*:\s*(?!\s*(?:var\(|inherit\b|initial\b|unset\b|\$\{))['"A-Za-z]|fontFamily\s*[:=]\s*(['"`])(?!\s*var\()[^'"`]/g],
    ['px font size', new RegExp(`font-size\\s*:\\s*${SIZE}|fontSize\\s*[:=]\\s*['"\`]?${SIZE}|fontSize\\s*:\\s*\\d|(?:[fF]ontSize|TextSize)\\s*:\\s*\\{\\s*literal\\s*:\\s*['"\`]${SIZE}`, 'g')],
    // A token read through the host's raw reader (`ctx.token(el, name)`, lib/plugins/host-browser.mjs): the red team's
    // bypass on #3829 — a template name got past the token-string shapes. An adapter reads `ctx.voice` instead.
    ['host token read', /\bctx\s*\.\s*token\s*\(/g],
    // A face or size handed to an element or a d3 selection by NAME: `.attr('font-size', 12)`, `setProperty('font-family', …)`.
    ['font attribute', /\b(?:attr|style|setAttribute|setProperty)\(\s*(['"`])font-(?:size|family)\1/g],
  ];
  const adapters = listPluginManifests(root).filter((m) => m.payload || m.vendor).map((m) => m.name);
  const hits = [];
  const perFile = new Map();
  for (const name of adapters) {
    const files = [];
    listSourceFiles(path.join(root, 'lib', 'plugins', name), files);
    for (const file of files) {
      const rel = relPosix(root, file);
      if (/(^|\/)vendor\//.test(rel) || /\.generated\.[cm]?[jt]s$/.test(rel) || /\.test\.[cm]?[jt]s$/.test(rel) || !/\.[cm]?js$/.test(rel) || !fs.existsSync(file)) continue;
      const code = stripCodeComments(readCssSource(file));
      for (const [label, re] of PATTERNS) {
        for (const m of code.matchAll(re)) {
          perFile.set(rel, (perFile.get(rel) || 0) + 1);
          hits.push(`${rel}: ${label} \`${m[0].trim()}\``);
        }
      }
    }
  }
  // A sanctioned file's reads are measurement, held at their count: more is a new read, fewer means lower the sanction.
  const errors = [];
  for (const [rel, { count, why }] of Object.entries(sanctions)) {
    const n = perFile.get(rel) || 0;
    if (!why) errors.push(`adapterReadsVoice: the sanction for ${rel} carries no reason`);
    if (n !== count) errors.push(`adapterReadsVoice: ${rel} has ${n} layout read(s), and SANCTIONED_VOICE_READS holds ${count}. ${n > count ? 'A new read goes through ctx.voice (lib/plugins/host-voice.js), or is measurement with its reason added here.' : 'Lower the sanction to the count.'}`);
  }
  const counted = hits.filter((h) => !Object.hasOwn(sanctions, h.slice(0, h.indexOf(':'))));
  return { adapterReadsVoice: counted.length, voiceHits: counted, voiceSanctionErrors: errors };
}

function pluginMigrationCounts(root = ROOT) {
  // EVERY override of markdown-it's fence renderer outside the host's one table, anywhere a render
  // path lives — not just plugins.js, and in either spelling (`rules.fence =`, `rules['fence'] =`).
  // The first cut read one file with one pattern, so a wrapper re-grown in lib/engine, or written
  // with brackets, passed (HARD RULE #25 inversion lens). Tests are out: they install wrappers on
  // their own parsers on purpose.
  // Keyed on the PROPERTY, whatever the receiver is called: `const r = md.renderer.rules;
  // r.fence = …` is the same wrapper. Nothing else in the tree assigns a `fence` property.
  const FENCE_OVERRIDE = /(?:\.\s*fence|\[\s*(['"`])fence\1\s*\])\s*=(?!=)/g;
  const fenceFiles = [];
  for (const dir of ['lib', 'docs/src']) listSourceFiles(path.join(root, dir), fenceFiles);
  fenceFiles.push(path.join(root, 'lattice.js'));
  let fenceWrappers = 0;
  for (const file of fenceFiles) {
    const rel = relPosix(root, file);
    if (rel === 'lib/plugins/host.js' || /\.test\.[cm]?[jt]s$/.test(rel) || /\.generated\.[cm]?[jt]s$/.test(rel)) continue;
    if (!/\.(?:[cm]?js|ts|tsx)$/.test(rel) || !fs.existsSync(file)) continue;
    fenceWrappers += (stripCodeComments(readCssSource(file)).match(FENCE_OVERRIDE) || []).length;
  }

  // The token names come from the registry's DATA, never from the generated file's text: a
  // pattern tied to the generator's indentation would match nothing after a reformat and pass
  // with nothing checked (found by the HARD RULE #25 checker). A tree that has plugins with syntax
  // but yields no token names is a failure, not a pass.
  const grammarFile = path.join(root, 'lib/plugins/grammar.generated.mjs');
  const grammar = fs.existsSync(grammarFile) ? require(grammarFile).PLUGIN_GRAMMAR : [];
  const tokens = grammar.flatMap((p) => Object.keys(p.syntax || {}));
  const declared = listPluginManifests(root).some((m) => Object.keys(m.contributes?.syntax || {}).length);
  if (declared && !tokens.length) throw new Error('plugin migration: plugins declare syntax, but lib/plugins/grammar.generated.mjs yields no token names — run node tools/build-plugin-registry.js');
  const hits = [];
  if (tokens.length) {
    const re = new RegExp(`\\b(?:${tokens.join('|')})\\b`, 'g');
    const files = [];
    for (const dir of ['lib', 'tools', 'docs/src']) listSourceFiles(path.join(root, dir), files);
    files.push(path.join(root, 'lattice.js'));
    for (const file of files) {
      const rel = relPosix(root, file);
      if (rel.startsWith('lib/plugins/') || rel === 'tools/check-ownership.js') continue;
      if (/\.generated\.[cm]?[jt]s$/.test(rel) || /\.test\.[cm]?[jt]s$/.test(rel)) continue;
      if (!/\.(?:[cm]?js|ts|tsx)$/.test(rel) || !fs.existsSync(file)) continue;
      const code = stripCodeComments(readCssSource(file)).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of code.matchAll(re)) hits.push(`${rel}: ${m[0]}`);
    }
  }
  // The runtime-drawn code fences, from the registry's data for the same reason as the tokens.
  const drawnFile = path.join(root, 'lib/plugins/drawn.generated.mjs');
  const drawn = fs.existsSync(drawnFile) ? require(drawnFile).RUNTIME_DRAWN_FENCES : [];
  const drawnHits = [];
  if (drawn.length) {
    const re = new RegExp(`\\blanguage-(?:${drawn.join('|')})(?![\\w-])`, 'g');
    const files = [];
    for (const dir of ['lib', 'tools', 'docs/src']) listSourceFiles(path.join(root, dir), files);
    files.push(path.join(root, 'lattice.js'));
    for (const file of files) {
      const rel = relPosix(root, file);
      if (rel.startsWith('lib/plugins/') || rel === 'tools/check-ownership.js') continue;
      if (/\.generated\.[cm]?[jt]s$/.test(rel) || /\.test\.[cm]?[jt]sx?$/.test(rel)) continue;
      if (!/\.(?:[cm]?js|ts|tsx)$/.test(rel) || !fs.existsSync(file)) continue;
      const code = stripCodeComments(readCssSource(file)).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of code.matchAll(re)) drawnHits.push(`${rel}: ${m[0]}`);
    }
  }
  // The two OTHER hand idioms a runtime-drawn plugin's browser half grew before the host could
  // answer for it (phase D's browser half): a hand-threaded library URL (`mermaidUrl`, where the
  // host's `payload` should load the library) and a private settle state (`data-mermaid-state`,
  // `dataset.mermaidState`, `data-mermaid-final`, where the host's `data-lattice-settle` is the
  // one state every capture reads). Named per runtime-drawn PLUGIN, from the same registry data,
  // and counted in CSS too: a stylesheet keyed on the private state is a reader of it.
  const drawnPlugins = fs.existsSync(drawnFile) ? Object.keys(require(drawnFile).RUNTIME_DRAWN || {}) : [];
  const urlHits = [];
  const stateHits = [];
  if (drawnPlugins.length) {
    const camel = (n) => n.replace(/-([a-z])/g, (_m, c) => c.toUpperCase());
    const urlRe = new RegExp(`\\b(?:${drawnPlugins.map(camel).join('|')})Url\\b`, 'g');
    const stateRe = new RegExp(`data-(?:${drawnPlugins.join('|')})-(?:state|final)\\b|\\b(?:${drawnPlugins.map(camel).join('|')})(?:State|Final)\\b`, 'g');
    const files = [];
    for (const dir of ['lib', 'tools', 'docs/src', 'docs/scripts']) listFilesByExt(path.join(root, dir), ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.astro', '.css'], files);
    files.push(path.join(root, 'lattice.js'));
    for (const file of files) {
      const rel = relPosix(root, file);
      if (rel.startsWith('lib/plugins/') || rel === 'tools/check-ownership.js') continue;
      if (/\.generated\.[cm]?[jt]s$/.test(rel) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel) || /(^|\/)dist\//.test(rel)) continue;
      if (!fs.existsSync(file)) continue;
      // Full-line `//` comments FIRST, then block comments: a line comment that quotes a glob
      // (`// themes/*.css`) would otherwise open a "block" that swallows code up to the next
      // `*/` (measured: it hid index.astro's URL from this count).
      const code = readCssSource(file).split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l)).join('\n').replace(/\/\*[\s\S]*?\*\//g, ' ');
      for (const m of code.matchAll(urlRe)) urlHits.push(`${rel}: ${m[0]}`);
      for (const m of code.matchAll(stateRe)) stateHits.push(`${rel}: ${m[0]}`);
    }
  }
  // The plugin names, from the manifests' DATA (the same reason as the tokens): every plugin for the
  // asset and bake-record arms, and the ones with a browser half (a `hydrate`, or a `render.exec.hydrate`) for the
  // runtime arm — a plugin with no browser half has nothing the runtime could do for it by hand, and
  // `math` would match `Math.round` everywhere.
  const manifests = listPluginManifests(root);
  const allNames = manifests.map((m) => m.name);
  if (!allNames.length) throw new Error('plugin migration: lib/plugins holds no manifest — the ratchet would check nothing');
  const variants = (n) => [n, n.replace(/-/g, ''), n.replace(/-([a-z])/g, (_m, c) => c.toUpperCase())];
  const reEscape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const browserNames = manifests.filter((m) => m.contributes?.hydrate || m.render?.exec?.hydrate).map((m) => m.name);
  const runtimeHits = [];
  if (browserNames.length) {
    const re = new RegExp([...new Set(browserNames.flatMap(variants))].map(reEscape).join('|'), 'gi');
    const files = [];
    listSourceFiles(path.join(root, 'lib', 'runtime'), files);
    for (const file of files) {
      const rel = relPosix(root, file);
      if (/\.generated\.[cm]?[jt]s$/.test(rel) || !/\.[cm]?js$/.test(rel) || !fs.existsSync(file)) continue;
      const code = readCssSource(file).split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l)).join('\n').replace(/\/\*[\s\S]*?\*\//g, ' ');
      for (const m of stripCodeComments(code).matchAll(re)) runtimeHits.push(`${rel}: ${m[0]}`);
    }
  }
  const assetHits = [];
  for (const name of allNames) {
    const dir = path.join(root, 'lib', 'integrations', name);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) if (/\.css$|\.hljs\.js$/.test(f)) assetHits.push(`lib/integrations/${name}/${f}`);
  }
  const bakeHits = [];
  {
    // Anchored on a bake-CONTEXTS receiver (`contexts`, `BAKE_CONTEXTS`, `bakeContexts`), so an
    // unrelated `searchParams.get('math')` never trips it. A tripwire for this one idiom: a
    // `.get(name)` through a variable, or a `.find()` over the values, is not counted.
    const re = new RegExp(`\\b\\w*contexts\\s*\\.get\\(\\s*(['"\`])(?:${allNames.map(reEscape).join('|')})\\1\\s*\\)`, 'gi');
    const files = [path.join(root, 'lattice.js')];
    for (const dir of ['lib', 'tools']) listSourceFiles(path.join(root, dir), files);
    for (const file of files) {
      const rel = relPosix(root, file);
      if (rel.startsWith('lib/plugins/') || rel === 'tools/check-ownership.js') continue;
      if (/\.generated\.[cm]?[jt]s$/.test(rel) || /\.test\.[cm]?[jt]s$/.test(rel) || !/\.[cm]?js$/.test(rel) || !fs.existsSync(file)) continue;
      for (const m of stripCodeComments(readCssSource(file)).matchAll(re)) bakeHits.push(`${rel}: ${m[0]}`);
    }
  }
  // A drawn plugin's own figure classes, from its manifest's `render.figureClasses`, used as a
  // SELECTOR outside lib/plugins (see the doc block for the envelope).
  const figureClasses = [...new Set(manifests.flatMap((m) => m.render?.figureClasses || []))];
  const figureHits = [];
  if (figureClasses.length) {
    const alt = figureClasses.map(reEscape).sort((a, b) => b.length - a.length).join('|');
    // Four shapes: a class selector (`.mermaid` after a selector boundary, a tag, or `]`), an
    // attribute selector on the class (`[class~=mermaid]`), and the DOM's
    // two class APIs (`classList.contains('mermaid')`, `className === 'mermaid-svg'`).
    const re = new RegExp([
      `(?:^|[\\s'"\`,(>+~*:{}\\[\\]]|\\b(?:div|pre|span|section|svg|figure|img))\\.(?:${alt})(?![\\w-])`,
      `\\[class[~*^|$]?=\\s*["']?(?:${alt})(?![\\w-])`,
      `classList\\.(?:contains|add|remove|toggle)\\(\\s*["'\`](?:${alt})["'\`]`,
      `className\\s*(?:===?|!==?)\\s*["'\`](?:${alt})["'\`]`,
    ].join('|'), 'gm');
    const files = [];
    for (const dir of ['lib', 'tools', 'themes', 'docs/src', 'docs/scripts']) listFilesByExt(path.join(root, dir), ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.astro', '.css', '.json'], files);
    files.push(path.join(root, 'lattice.js'));
    for (const file of files) {
      const rel = relPosix(root, file);
      if (rel.startsWith('lib/plugins/') || rel === 'tools/check-ownership.js') continue;
      if (/\.generated\.[cm]?[jt]s(?:on)?$/.test(rel) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel) || /(^|\/)dist\//.test(rel)) continue;
      // A component manifest is the one JSON that carries selectors; every other JSON is data.
      if (rel.endsWith('.json') && !/\.manifest\.json$/.test(rel)) continue;
      if (!fs.existsSync(file)) continue;
      // Full-line `//` comments, then block comments — the url arm's order, for its reason. (Blanking
      // ` * …` lines too was tried and blanked every ` */`, so one comment swallowed the file.)
      const code = readCssSource(file).split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l)).join('\n').replace(/\/\*[\s\S]*?\*\//g, ' ');
      for (const m of code.matchAll(re)) figureHits.push(`${rel}: ${m[0].trim()}`);
    }
  }
  return {
    fenceWrappers, pluginTokenNames: hits.length, hits,
    drawnFenceClasses: drawnHits.length, drawnHits,
    drawnLibraryUrls: urlHits.length, urlHits,
    drawnSettleStates: stateHits.length, stateHits,
    runtimePluginNames: runtimeHits.length, runtimeHits,
    pluginAssetsOutside: assetHits.length, assetHits,
    bakeContextByName: bakeHits.length, bakeHits,
    drawnFigureClasses: figureHits.length, figureHits,
    ...adapterVoiceReads(root),
  };
}

function listPluginManifests(root) {
  const dir = path.join(root, 'lib', 'plugins');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('_'))
    .flatMap((e) => fs.readdirSync(path.join(dir, e.name)).filter((f) => f.endsWith('.manifest.json'))
      .map((f) => JSON.parse(fs.readFileSync(path.join(dir, e.name, f), 'utf8'))));
}

function checkPluginMigration(errors, budget = PLUGIN_MIGRATION_BUDGET, root = ROOT) {
  let counts;
  try {
    counts = pluginMigrationCounts(root);
  } catch (e) {
    errors.push(e.message);
    return;
  }
  for (const [key, allowed] of Object.entries(budget)) {
    const n = counts[key];
    if (n > allowed) {
      const list = { pluginTokenNames: counts.hits, runtimePluginNames: counts.runtimeHits, pluginAssetsOutside: counts.assetHits, bakeContextByName: counts.bakeHits, drawnFigureClasses: counts.figureHits, adapterReadsVoice: counts.voiceHits }[key];
      const detail = list ? ` — ${list.slice(0, 12).join('; ')}${list.length > 12 ? '; …' : ''}` : '';
      errors.push(`plugin migration: ${key} is ${n}, over its budget of ${allowed}${detail}. The plugin system replaces this mechanism; extend the plugin host (lib/plugins/) instead of the old path (engineering/decisions/2026-09-27-plugin-system.md §7).`);
    } else if (n < allowed) {
      errors.push(`plugin migration: ${key} is ${n}, under its budget of ${allowed}. Lower PLUGIN_MIGRATION_BUDGET.${key} to ${n} in tools/check-ownership.js — the ratchet only moves down.`);
    }
  }
  errors.push(...(counts.voiceSanctionErrors || []));
  if (root === ROOT) errors.push(...studioNamesFindings(studioPluginNameCounts(root), readStudioNamesBaseline()));
}

/**
 * THE STUDIO-NAMES RATCHET (`studioNamesPlugin`, the plugin migration's tenth arm) — the Studio and the site reach a
 * plugin only through the plugin contract (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md
 * §3): a surface reads lib/plugins/studio.generated.mjs and the host's markup, and never names a plugin in its own code.
 *
 * WHAT IT COUNTS. Every occurrence of a plugin's name in CODE (comments are not code) under docs/src/{components,lib,
 * pages,playground} and lib/core (pages since #3666 S3). The vocabulary is read from the manifests, never a hand list: for every plugin that brings a
 * fence or a library (`fences`, `payload`, `vendor`), its name, its fence names and aliases, the npm packages it vendors
 * (`katex`), and its payload's global. Each name is counted in five spellings: as itself (`'mermaid'`, `data-lang=mermaid`,
 * `/anima/`), as a camelCase prefix (`katexUrl`), inside a camelCase word (`ensureKatex`, `bindAnima`), in
 * CONSTANT_CASE (`KATEX_VOCABULARY`) and in snake_case (`render_mermaid`, `function_plot`, #3666 S8). A name that is
 * also a component's (`math`, lib/components/math) is left out of the vocabulary: its compound spellings were measured
 * on 2026-12-06 and about one hit in nine named the component or MathML (`mathMemberSplit`, `htmlAndMathml`), so the
 * plugin is counted through the library it vendors (`katex`) instead.
 *
 * ENVELOPE. Not counted: a name right after a Markdown fence opener (```mermaid in a sample deck is authored content, not a
 * surface choosing a plugin), a name after `layout=` (that names a COMPONENT, lib/components/math, not the plugin), a
 * capitalized name that is a JavaScript global (`Math.round`), and the catalog files below, whose job is to describe
 * plugins to people or to the model. Plugins whose names are ordinary words and that bring no fence or library (`code`,
 * `image`, `pills`, the inline kinds) are outside the vocabulary: no static count can tell `'image'` the media kind from
 * `'image'` the plugin. Tests, generated files and vendored `dist/` builds are exempt.
 *
 * KNOWN LIMITS: in JSX text a URL's `//` reads as a line comment, so a name after it on that line is not counted; and the
 * scan reads script and `.astro` files under its roots, not CSS (docs/src/styles).
 *
 * THE BASELINE is per occurrence: tools/studio-plugin-names-baseline.json holds each file's count per name, and the gate
 * holds every count EXACTLY. A new name in any file fails; so does a count the baseline holds that the code no longer
 * reaches, so the baseline moves down in the PR that earned it. It reaches empty by the line's last PR (#3666, S7).
 */
const STUDIO_NAMES_BASELINE_FILE = path.join(ROOT, 'tools', 'studio-plugin-names-baseline.json');
const STUDIO_NAMES_DIRS = Object.freeze(['docs/src/components', 'docs/src/lib', 'docs/src/pages', 'docs/src/playground', 'lib/core']);
/** Files whose job is to describe plugins to people or to the model: catalogs and copy (the note §2.2). */
const STUDIO_NAMES_CATALOGS = Object.freeze({
  'docs/src/lib/nav.mjs': 'the site navigation: one link per plugin page',
  'docs/src/lib/mastro-knowledge.js': "the model's knowledge text, which teaches it each fence",
  'docs/src/pages/features.astro': 'the features page: copy that tells people what each plugin draws',
  'docs/src/pages/plugins/index.astro': 'the Plugins hub: one card per plugin, its name and what it does',
  'docs/src/components/studio/plugin-copy.ts': 'the Studio\'s copy that names a plugin\'s library to people (the export panel, a theme bundle\'s README), imported so the surfaces spell no name',
  'docs/src/components/proto/ChatFiguresBakeoff.tsx': 'a measurement page (docs/src/pages/proto/chat-figures.astro, driven by tools/chat-figures-bakeoff.mjs) whose sample decks name each fence kind as the data it measures',
});

/** The names the ratchet counts, from the manifests (see the doc block). */
function studioPluginVocabulary(root = ROOT) {
  const names = new Set();
  for (const m of listPluginManifests(root)) {
    const fences = m.contributes?.fences || {};
    if (!Object.keys(fences).length && !m.payload && !m.vendor) continue;
    names.add(m.name);
    for (const [tag, d] of Object.entries(fences)) {
      names.add(tag);
      for (const a of d.aliases || []) names.add(a.name);
    }
    for (const lib of [...Object.values(m.vendor || {}), ...Object.values(m.payload || {})]) {
      const pkg = /^npm:((?:@[^/]+\/)?[^/]+)/.exec(lib.from || '')?.[1];
      if (pkg) names.add(pkg.replace(/^@[^/]+\//, ''));
      if (lib.global) names.add(lib.global);
    }
  }
  // A name that is also a COMPONENT (`math`, lib/components/math) is ambiguous in text: `section.math` is the layout. It is
  // left out; the plugin is still counted through its library's name (`katex`).
  const components = new Set();
  const compRoot = path.join(root, 'lib', 'components');
  if (fs.existsSync(compRoot)) {
    for (const b of fs.readdirSync(compRoot, { withFileTypes: true })) {
      if (b.isDirectory()) for (const c of fs.readdirSync(path.join(compRoot, b.name), { withFileTypes: true })) if (c.isDirectory()) components.add(c.name);
    }
  }
  return [...names].filter((n) => /^[A-Za-z][A-Za-z0-9-]*$/.test(n) && !components.has(n)).sort();
}

/** Code with every comment blanked to spaces: TypeScript's scanner for script files, so a `//` inside a string survives. */
function studioCodeOnly(text, rel) {
  if (rel.endsWith('.astro')) return text.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l)).join('\n');
  const ts = require('typescript');
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, rel.endsWith('.tsx') ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, text);
  const out = text.split('');
  const depth = []; // open `${` counts, one per template the scanner is inside
  let kind;
  let prev = ts.SyntaxKind.Unknown;
  while ((kind = scanner.scan()) !== ts.SyntaxKind.EndOfFileToken) {
    if (kind === ts.SyntaxKind.SingleLineCommentTrivia || kind === ts.SyntaxKind.MultiLineCommentTrivia) {
      for (let i = scanner.getTokenPos(); i < scanner.getTextPos(); i++) if (out[i] !== '\n') out[i] = ' ';
      continue;
    }
    // A `/` where an expression starts is a regex literal: rescan it, so its body is not read as a comment or a string.
    if ((kind === ts.SyntaxKind.SlashToken || kind === ts.SyntaxKind.SlashEqualsToken) && !/Identifier|Literal|CloseParen|CloseBracket|CloseBrace|Keyword/.test(ts.SyntaxKind[prev])) kind = scanner.reScanSlashToken();
    // A template's `}` resumes the template: rescan it, so the template's text is not read as code.
    if (kind === ts.SyntaxKind.CloseBraceToken && depth.length && depth[depth.length - 1] === 0) {
      depth.pop();
      kind = scanner.reScanTemplateToken(false);
      if (kind === ts.SyntaxKind.TemplateMiddle) depth.push(0);
    } else if (kind === ts.SyntaxKind.TemplateHead) depth.push(0);
    else if (kind === ts.SyntaxKind.OpenBraceToken && depth.length) depth[depth.length - 1]++;
    else if (kind === ts.SyntaxKind.CloseBraceToken && depth.length) depth[depth.length - 1]--;
    if (!/Trivia$/.test(ts.SyntaxKind[kind])) prev = kind;
  }
  return out.join('');
}

/** `{ <file>: { <name>: count } }`: every counted occurrence under the four roots. */
/** `text` with every `// BEGIN GENERATED` … `// END GENERATED` region blanked to spaces, newlines kept (a linear scan). */
// The regions a build writes from the manifests, by file: only these are blanked before counting, so
// wrapping hand-written code in GENERATED markers anywhere else cannot hide a name from the ratchet.
const GENERATED_REGIONS = Object.freeze({ 'lib/core/content-policy.js': ['PLUGIN SCRIPT NAMES', 'PLUGIN SCRIPT PATHS'] });

function blankGeneratedRegions(text, rel) {
  let out = text;
  for (const label of GENERATED_REGIONS[rel] || []) {
    const a = out.indexOf(`// BEGIN GENERATED ${label}\n`);
    const b = out.indexOf(`// END GENERATED ${label}\n`);
    if (a === -1 || b < a) continue;
    out = out.slice(0, a) + out.slice(a, b).replace(/[^\n]/g, ' ') + out.slice(b);
  }
  return out;
}

function studioPluginNameCounts(root = ROOT) {
  const vocabulary = studioPluginVocabulary(root);
  if (!vocabulary.length) throw new Error('studioNamesPlugin: no plugin brings a fence or a library, so the ratchet would check nothing');
  const reEscape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const flat = (n) => n.replace(/-([a-z])/g, (_m, c) => c.toUpperCase());
  const cap = (n) => flat(n).replace(/^./, (c) => c.toUpperCase());
  const upper = (n) => flat(n).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
  // One KEY per spelling family, so `function-plot`, `functionPlot` and `functionplot` count once, under one name.
  const keyOf = (n) => n.replace(/-/g, '').toLowerCase();
  const groups = new Map();
  for (const n of vocabulary) {
    const k = keyOf(n);
    if (!groups.has(k)) groups.set(k, { name: n, spellings: new Set() });
    const g = groups.get(k);
    if (n.length > g.name.length || (n.length === g.name.length && n < g.name)) g.name = n; // the hyphenated spelling names it
    g.spellings.add(n);
  }
  const alt = (xs) => [...new Set(xs)].map(reEscape).sort((a, b) => b.length - a.length).join('|');
  const patterns = [...groups.values()].map(({ name, spellings }) => {
    const all = [...spellings];
    const camels = all.map((n) => flat(n).replace(/^./, (c) => c.toLowerCase()));
    const words = all.map(cap);
    // A capitalized name that is a JavaScript global (`Math`) reads as that global, never as the plugin.
    const loneWords = words.filter((w) => typeof globalThis[w] === 'undefined');
    const re = new RegExp([
      `(?<![\\w$-])(?:${alt(all)})(?![\\w-])`,
      `(?<![\\w$])(?:${alt(camels)})(?=[A-Z0-9_$])`,
      `(?<=[a-z0-9_$])(?:${alt(words)})(?![a-z])`,
      `(?<![A-Za-z0-9])(?:${alt(all.map(upper))})(?![A-Za-z])`,
      // snake_case: an underscore is a separator, so `render_mermaid` and `has_katex_css` count, and a hyphenated
      // name written with underscores (`function_plot`) too. The first shape treats `_` as a word character.
      `(?<![A-Za-z0-9$-])(?:${alt([...all, ...all.map((n) => n.replace(/-/g, '_'))])})(?![A-Za-z0-9-])`,
      ...(loneWords.length ? [`(?<![\\w$-])(?:${alt(loneWords)})(?![\\w-])`] : []),
    ].join('|'), 'y');
    return { name, re };
  });
  const byKey = new Map([...groups.entries()].map(([k], i) => [k, patterns[i]]));
  // A cheap first pass: a file with no spelling of any name in it, in any case, is not scanned.
  // Every place ANY spelling of any name could start (any case, `-` or `_` between letters): the candidates the
  // shape patterns below are tried at, sticky, so the lookbehinds run at a few hundred places, not at every character.
  const anyAlt = [...groups.values()].flatMap((g) => [...g.spellings]).sort((a, b) => b.length - a.length).map((n) => n.replace(/-/g, '').split('').map(reEscape).join('[-_]?')).join('|');
  const any = new RegExp(anyAlt, 'i');
  const candidates = new RegExp(anyAlt, 'gi');
  const files = [];
  for (const dir of STUDIO_NAMES_DIRS) listFilesByExt(path.join(root, dir), ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.astro'], files);
  const counts = {};
  for (const file of files.sort()) {
    const rel = relPosix(root, file);
    if (Object.hasOwn(STUDIO_NAMES_CATALOGS, rel)) continue;
    if (/\.generated\.[cm]?[jt]s$/.test(rel) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel) || /\.d\.ts$/.test(rel) || /(^|\/)(?:dist|__tests__|fixtures)\//.test(rel)) continue;
    const text = readCssSource(file); // a script comes back raw: the helper lowers only nested CSS
    if (!any.test(text)) continue;
    // A GENERATED region (`// BEGIN GENERATED …` to `// END GENERATED …`) is written from the manifests by a build tool whose
    // `--check` refuses a hand edit, like a `.generated` file: blanked, so data the registry writes into a require-free
    // leaf (lib/core/content-policy.js's vendored-script allowlist) is not counted as a surface naming a plugin.
    const code = studioCodeOnly(blankGeneratedRegions(text, rel), rel);
    for (const m of code.matchAll(candidates)) {
      const pattern = byKey.get(m[0].replace(/[-_]/g, '').toLowerCase());
      if (!pattern) continue;
      pattern.re.lastIndex = m.index;
      if (!pattern.re.test(code)) continue;
      const before = code.slice(Math.max(0, m.index - 12), m.index);
      if (/(?:`{3,}|~{3,}|(?:\\`){3,})[^\S\n]*$/.test(before) || /(?:\blayout=|@meta\{)$/.test(before)) continue;
      const row = (counts[rel] ??= {});
      row[pattern.name] = (row[pattern.name] || 0) + 1;
    }
  }
  return counts;
}

/** The arm's verdict: every count held exactly to the baseline. Pure, so its tests hand it both sides. */
function studioNamesFindings(counts, baseline) {
  const errors = [];
  for (const file of [...new Set([...Object.keys(counts), ...Object.keys(baseline)])].sort()) {
    const got = counts[file] || {};
    const want = baseline[file] || {};
    for (const name of [...new Set([...Object.keys(got), ...Object.keys(want)])].sort()) {
      const g = got[name] || 0;
      const w = want[name] || 0;
      if (g > w) {
        errors.push(
          `plugin migration: studioNamesPlugin — ${file} names the \`${name}\` plugin ${g} time(s), where the baseline allows ${w}. ` +
          'The Studio reaches a plugin through the contract: read lib/plugins/studio.generated.mjs or the host\'s markup ' +
          '(`data-lattice-figure`, `data-lattice-hydrate`), and add a manifest field when a surface needs something the table ' +
          'lacks (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3).',
        );
      } else if (g < w) {
        errors.push(`plugin migration: studioNamesPlugin — ${file} names \`${name}\` ${g} time(s), and the baseline says ${w}. Lower it in tools/studio-plugin-names-baseline.json (\`npm run studio-names:bless\`): the ratchet only moves down.`);
      }
    }
  }
  return errors;
}

function readStudioNamesBaseline(baselineFile = STUDIO_NAMES_BASELINE_FILE) {
  return fs.existsSync(baselineFile) ? JSON.parse(fs.readFileSync(baselineFile, 'utf8')).files || {} : {};
}

// ── G1: plugin and component code never reaches the network, storage or our key ─────────────
// The principle (npm-plugin threat model, engineering/decisions/2026-10-16-npm-plugin-threat-model.md
// §4): a plugin takes data in and returns markup out. It never calls AI, never reads storage, and
// loads nothing but its own deck's files and author-supplied URLs. Checked by hand on 2026-10-16
// and enforced by nothing until this gate (owner decision 1, 2026-10-18, after the cost was
// measured: 33 ms as a regex, about 0.4 s parsed, against a 35 s build:check).
//
// It walks every source file under `lib/plugins`, `lib/components` and `lib/runtime`, parses it
// with acorn, and fires on an identifier (a call, a read, or a property such as `window.fetch`) or an
// exact string from PURITY_NAMES. A TRIPWIRE for an in-tree contributor adding `fetch` by accident,
// not a defense: `globalThis['fe' + 'tch']` passes, and the note says so. A hit stays only with a
// SANCTIONED_PURITY_HITS entry carrying its justification and the exact count, so a second use
// beside a sanctioned one fires; an entry whose hit is gone fails as stale.
const PURITY_ROOTS = ['lib/plugins', 'lib/components', 'lib/runtime'];
const PURITY_NAMES = Object.freeze(['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'importScripts', 'sendBeacon', 'localStorage', 'sessionStorage', 'indexedDB', 'OPEN_ROUTER_KEY', 'lattice-db-or-key']);
/** The names above that a STRING is checked for (a key name is data, the others are code). */
const PURITY_STRINGS = new Set(['OPEN_ROUTER_KEY', 'lattice-db-or-key']);
/** @type {Array<{ file: string, name: string, count: number, justification: string }>} */
const SANCTIONED_PURITY_HITS = [
  {
    file: 'lib/runtime/index.js',
    name: 'fetch',
    count: 2,
    justification:
      'the runtime fetches the deck\u2019s OWN markdown to read front matter, in the viewer\u2019s page: the `.md` beside an `.html` (`mdUrl`), or, in VS Code\u2019s Markdown preview, the deck file the preview\u2019s own base URL names, re-read while the preview is visible because a save does not re-render it (`readDeckText`, engineering/decisions/2026-11-03-marp-bundle-live-front-matter.md). The `typeof fetch` guard and the one call in `readDeckText` are the two uses. No stored data or key reaches it (note \u00a74, checked 2026-10-16).',
  },
];

function purityHits(src) {
  let ast;
  try {
    ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
  } catch {
    try {
      ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true });
    } catch {
      return null;
    }
  }
  const names = new Set(PURITY_NAMES);
  const hits = new Map();
  const stack = [ast];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== 'object') continue;
    if (Array.isArray(n)) {
      stack.push(...n);
      continue;
    }
    // A shorthand property (`{ fetch }`) holds the same node as key and value: count it once.
    if (n.type === 'Property' && n.shorthand) {
      stack.push(n.value);
      continue;
    }
    // An object key or a method name DEFINES a name (`{ fetch: 1 }`, `fetch() {}`); it uses nothing.
    if ((n.type === 'Property' || n.type === 'MethodDefinition' || n.type === 'PropertyDefinition') && !n.computed && n.key?.type === 'Identifier') {
      if (n.value) stack.push(n.value);
      continue;
    }
    let name = null;
    if (n.type === 'Identifier') name = n.name;
    // A string is a use when it names one of our keys (data), or when it is a computed member key:
    // `window['fetch']`, ``globalThis[`fetch`]``. Any other string is prose.
    else if (n.type === 'Literal' && typeof n.value === 'string' && PURITY_STRINGS.has(n.value)) name = n.value;
    else if (n.type === 'MemberExpression' && n.computed) {
      const k = n.property;
      const text = k.type === 'Literal' && typeof k.value === 'string' ? k.value : k.type === 'TemplateLiteral' && !k.expressions.length ? k.quasis[0].value.cooked : null;
      if (text !== null && names.has(text) && !PURITY_STRINGS.has(text)) hits.set(text, (hits.get(text) ?? 0) + 1);
    }
    if (name && names.has(name)) hits.set(name, (hits.get(name) ?? 0) + 1);
    for (const k of Object.keys(n)) if (k !== 'type' && n[k] && typeof n[k] === 'object') stack.push(n[k]);
  }
  return hits;
}

/**
 * @param {string[]} errors
 * @param {typeof SANCTIONED_PURITY_HITS} [sanctions]  injectable so a probe needs no committed entry
 * @param {string} [root]  injectable so probes live in a temp tree
 */
function checkPluginPurity(errors, sanctions = SANCTIONED_PURITY_HITS, root = ROOT) {
  const sanctioned = new Map(sanctions.map((s) => [`${s.file}\0${s.name}`, s]));
  const seen = new Set();
  for (const s of sanctions) {
    if (!String(s.justification ?? '').trim()) errors.push(`purity sanction ${s.file} ${s.name} in tools/check-ownership.js has no justification (G1): say why this use is safe, or remove it.`);
  }
  for (const base of PURITY_ROOTS) {
    for (const file of listSourceFiles(path.join(root, base))) {
      if (!/\.(?:m?js|cjs)$/.test(file) || /\.test\./.test(path.basename(file))) continue;
      const rel = path.relative(root, file).split(path.sep).join('/');
      const hits = purityHits(readCssSource(file));
      if (!hits) {
        errors.push(`${rel} does not parse, so the purity gate (G1) cannot read it: fix the syntax error.`);
        continue;
      }
      for (const [name, count] of hits) {
        const key = `${rel}\0${name}`;
        const s = sanctioned.get(key);
        if (!s) {
          errors.push(
            `${rel} uses \`${name}\` (${count}x), which plugin and component code must not (G1, threat model \u00a74): ` +
              `a plugin takes data in and returns markup out, with no network, storage or key. Remove it, or add a ` +
              `SANCTIONED_PURITY_HITS entry in tools/check-ownership.js with the justification and count.`,
          );
          continue;
        }
        seen.add(key);
        if (s.count !== count) {
          errors.push(`${rel} uses \`${name}\` ${count}x but its purity sanction allows ${s.count} (G1): a use moved. Review the new one, then update the count with its justification.`);
        }
      }
    }
  }
  for (const s of sanctions) {
    if (!seen.has(`${s.file}\0${s.name}`)) {
      errors.push(`stale purity sanction in tools/check-ownership.js \u2014 ${s.file} no longer uses \`${s.name}\` (G1). Remove the SANCTIONED_PURITY_HITS entry so the allowlist stays honest.`);
    }
  }
}

/**
 * HARD RULE #22, FOURTH shape — POST-SANITIZE INJECTION inside the preview frame (#1246).
 *
 * See `SANCTIONED_RUNTIME_MARKUP_SINKS` for why this is a census of PROVENANCE rather than
 * a demand for a sanitize call. In short: the sink that matters takes SVG back from a
 * third-party renderer, and re-sanitizing it deletes the diagram (measured — DOMPurify
 * drops `<foreignObject>` and `<style>`). What is enforceable, and what #1246's acceptance
 * criteria actually asked for, is that a new injection point cannot land silently.
 *
 * WHAT IT CANNOT SEE — stated here because the other three arms state their envelopes, and
 * an undeclared envelope is how a gate gets trusted past its worth. All of these write
 * markup into the live frame while staying silent:
 *
 *   · a sink reached through a variable holding the property name
 *     (`el[prop] = s`, `const k = 'innerHTML'`), and a BRACKET-INDEXED receiver
 *     (`nodes[i].innerHTML = s`) — the receiver pattern is dotted names only;
 *   · `document.createElement` + `appendChild` of a parsed fragment — no string sink at all,
 *     which is a legitimate and SAFER shape, but also an unmonitored one;
 *   · `DOMParser`/`Range` obtained under an alias whose receiver name differs from the
 *     declared one (the census keys on the receiver TEXT, so `r2.createContextualFragment`
 *     is simply a new, undeclared sink — it fires, which is the safe direction);
 *   · anything in `lib/runtime/*.generated.js`, which is build output;
 *   · a sink in a module OUTSIDE `lib/runtime` that the frame imports.
 *
 * The last one is the real scope boundary and it is deliberate: `lib/runtime` is the code
 * that runs inside the preview frame, downstream of every sanitize the other arms enforce.
 * Widening to all of `lib` would census hundreds of Node-side sites with no frame at all.
 *
 * Comments are stripped before matching — a sink named only in a comment satisfying a text
 * matcher is a MEASURED evasion in this repo (#1731 §9.8), not a hypothetical.
 *
 * @param {string[]} errors    collected error strings
 * @param {Array}    sanctions the census (injectable, so probes need no committed entry)
 * @param {string}   root      repo root (injectable, so probes live in a temp tree)
 */
function checkRuntimeMarkupSinks(errors, sanctions = SANCTIONED_RUNTIME_MARKUP_SINKS, root = ROOT) {
  // A RECEIVER is a dotted chain that may end in a call or an index, because that is how people
  // actually write this: `document.querySelector('.x').innerHTML`, `nodes[0].innerHTML`,
  // `new DOMParser().parseFromString(…)`. The first cut matched dotted identifiers ONLY, so the
  // single most idiomatic shape in the whole class passed silently.
  const RECEIVER = String.raw`[\w$]+(?:\([^()]*\)|\[[^\][]*\]|\.[\w$]+)*`;
  // `(?:\+)?=(?!=)` so a `+=` APPEND counts — a plain markup append, invisible to the first cut —
  // while `==` / `===` / `!=` stay reads.
  const ASSIGN = new RegExp(`(${RECEIVER})\\.(innerHTML|outerHTML|srcdoc)\\s*(?:\\+)?=(?!=)`, 'g');
  const CALL = new RegExp(
    `(${RECEIVER})\\.(insertAdjacentHTML|createContextualFragment|setHTMLUnsafe|setHTML|parseFromString|writeln|write)\\s*\\(`,
    'g',
  );
  // `setAttribute('srcdoc', …)` is the same sink as `.srcdoc =`, spelled so that no property
  // assignment appears at all.
  const SET_ATTR = new RegExp(`(${RECEIVER})\\.setAttribute\\s*\\(\\s*['"\`](srcdoc)['"\`]`, 'gi');
  const dir = path.join(root, 'lib', 'runtime');
  const found = new Map(); // `${rel} ${sink}` -> count
  const files = [];
  if (fs.existsSync(dir)) listSourceFiles(dir, files);
  // A component's BROWSER PASS writes markup into the same document from outside lib/runtime
  // (the runtime imports it, and the emulator serializes it). Listed by name rather than found,
  // because nothing distinguishes a browser pass from the transform code beside it.
  for (const rel of RUNTIME_MARKUP_EXTRA_FILES) {
    const abs = path.join(root, rel);
    if (fs.existsSync(abs)) files.push(abs);
  }
  // Every PLUGIN is found, not listed: a plugin's `hydrate` writes markup into the preview frame
  // after the builder sanitized it — the fourth shape of HARD RULE #22 — and moving an inflater
  // out of lib/runtime into lib/plugins must never take it out of this census
  // (engineering/decisions/2026-09-27-plugin-system.md §4.7).
  const pluginsDir = path.join(root, 'lib', 'plugins');
  if (fs.existsSync(pluginsDir)) listSourceFiles(pluginsDir, files);
  for (const file of files) {
    const rel = relPosix(root, file);
    if (/\.generated\.[cm]?js$/.test(rel) || /\.test\.[cm]?[jt]s$/.test(rel)) continue;
    // REUSE the repo's conservative stripper (HARD RULE #15) rather than a local regex. The first
    // cut used `/(^|[^:])\/\/.*$/gm`, which truncates any line holding `//` inside a STRING or a
    // REGEX LITERAL — hiding a real sink written beside a protocol-relative URL, and drifting a
    // committed count for a reason nobody could see. `stripCodeComments` removes only FULL-LINE
    // `//` comments, so a TRAILING comment mentioning a sink can still be counted; that is the
    // SAFE direction (the author declares it) and it is stated in the envelope above.
    const code = stripCodeComments(readCssSource(file));
    for (const re of [ASSIGN, CALL, SET_ATTR]) {
      for (const m of code.matchAll(re)) {
        // `document.write` parses markup; `stream.write` / `logger.write` do not. The receiver's
        // last segment must END in `document`, so `contentDocument.write` and
        // `ownerDocument.write` — both real sinks the first cut dropped — count. Anything else is
        // DISCARDED rather than becoming an entry: a deliberate false negative, because `.write(`
        // is far too common on streams to make every one of them a census row. (The first cut's
        // comment claimed the opposite of what its code did.)
        if ((m[2] === 'write' || m[2] === 'writeln') && !/(^|\.)[\w$]*document$/i.test(m[1])) continue;
        const sink = `${m[1]}.${m[2].toLowerCase() === 'srcdoc' && /setAttribute/i.test(m[0]) ? 'setAttribute(srcdoc)' : m[2]}`;
        const key = `${rel} ${sink}`;
        found.set(key, (found.get(key) || 0) + 1);
      }
    }
  }
  // A duplicate (file, sink) would SILENTLY SHADOW in the Map below — last one wins — leaving a
  // wrong count and its provenance in the list enforcing nothing. `checkE2ESleeps` in this same
  // file already detects exactly this hazard; not doing it here re-opened a hole its neighbor
  // had already closed.
  const seenSanctionKeys = new Set();
  for (const entry of sanctions) {
    const key = `${entry.file} ${entry.sink}`;
    if (seenSanctionKeys.has(key)) {
      errors.push(
        `SANCTIONED_RUNTIME_MARKUP_SINKS has a duplicate entry for ${entry.file} \`${entry.sink}\` — one ` +
        `silently shadows the other, so its count enforces nothing. Merge them into a single entry ` +
        `with the real count.`,
      );
    }
    seenSanctionKeys.add(key);
  }
  const declared = new Map(sanctions.map((s) => [`${s.file} ${s.sink}`, s]));
  for (const [key, count] of found) {
    const [rel, sink] = key.split(' ');
    const entry = declared.get(key);
    if (!entry) {
      errors.push(
        `${rel} writes markup into the live preview frame via \`${sink}\` and is not in ` +
        `SANCTIONED_RUNTIME_MARKUP_SINKS (HARD RULE #22, post-sanitize injection). lib/runtime runs ` +
        `INSIDE a document the preview builder already sanitized, so anything injected here is ` +
        `downstream of every guard #22 enforces — the same gap #1246 reported for the Mermaid SVG. ` +
        `Add an entry stating the markup's PROVENANCE: whose renderer produced it, and what contains ` +
        `it if the answer is not "ours".`,
      );
      continue;
    }
    if (entry.count !== count) {
      errors.push(
        `${rel} now has ${count} \`${sink}\` markup sink(s); SANCTIONED_RUNTIME_MARKUP_SINKS declares ` +
        `${entry.count}. A count is the pin here precisely because a file-scoped rule would certify a ` +
        `NEW injection point hiding behind an already-legitimate one. If you ADDED one, state its ` +
        `provenance; if you REMOVED one, drop the count so the list stays honest. ` +
        `Declared provenance: ${entry.provenance}`,
      );
    }
  }
  for (const [key, entry] of declared) {
    if (found.has(key)) continue;
    errors.push(
      `SANCTIONED_RUNTIME_MARKUP_SINKS has a stale entry: ${entry.file} no longer has a \`${entry.sink}\` ` +
      `markup sink (HARD RULE #22). Remove it so the allowlist keeps describing the tree.`,
    );
  }
}

/**
 * `checkSlideTextAddressReaders` — the slide-text address rule (spec/LPM.md §10; engineering/decisions/2026-10-16-media-plugins.md §4.5).
 *
 * THE RULE. An address the viewer loads or scans (an image, a poster, a mask, a link, a QR code) comes only from the
 * author's own block: a markdown-it token, an `@kind{…}` record, an element the engine stamped. Never from slide TEXT —
 * `textContent`, a walk over `<li>`s, a regex over a section's HTML, the runtime's DOM mirror — and never from inside
 * `[data-lattice-plugin]`, where a plugin's output lands as text. A plugin with no network of its own could otherwise
 * write `https://attacker.example/?d=<the slide's text>` as a bullet and have one of OUR passes publish it.
 *
 * WHAT IT FINDS. A source file that both READS slide text (one of `SLIDE_TEXT_READ_KINDS`, or a regex literal hunting
 * for `href=`, `src=`, `<a`, `<img` or `url(`) and WRITES an address (one of `SLIDE_TEXT_SINK_KINDS`). The co-occurrence
 * is a census, not a data-flow proof: a file that does both is where a text→address path can live, so it is written
 * down. Each entry in `SANCTIONED_SLIDE_TEXT_ADDRESS_READERS` states its reason and its GUARD:
 *   · `masks` — the file reads rendered slide text through `maskPluginSubtrees(` or skips
 *     `closest('[data-lattice-plugin]')`;
 *   · `none`  — the reason says why no plugin text can reach the address (an export reader of a finished document, the
 *     consent gate that REFUSES addresses, a resolver that maps an address already on the page and never invents one).
 * The entry pins the file's read KINDS, its address writes COUNTED per kind, and its guard calls COUNTED. Counts, not
 * yes/no, because the files that matter are large: `lib/runtime/index.js` holds two guards and three `.src =` writes, so
 * a file-wide "has a guard" or "writes a property" let a deleted guard or a new `img.src = li.textContent` through (the
 * checker on this gate, 2026-11-09). A stale entry fails, and so do a duplicate and an empty reason. The reason is checked
 * for PRESENCE only: no gate can tell a true reason from a plausible one, which is what review is for.
 *
 * ITS ENVELOPE, stated so it is not trusted past its worth: a read and a sink in DIFFERENT files joined by an import
 * (the QR kernels: `contact.transform.js` reaches text only through `qr-card.js` `parseFields`, which is sanctioned
 * and masks), a sink spelled through a variable (`el[attr] = v`), a guard that sits in the file but not on the path
 * that reads, and a reader outside the scanned roots. Above all it cannot see the PARSER: a mask or a `closest()` holds
 * only while the plugin's output stays inside its root once the browser parses the page, which the door enforces
 * (`doorFinishFence` refuses an `<li>`, `<dd>` or `<dt>` outside its own list, 2026-11-09). The roots are `lib/`
 * (vendored copies skipped, as every census here does) and the Studio host files that run over a slide
 * (`docs/src/playground/*-host.js`). The rest of `docs/src` is the Studio's own UI; its exporter
 * (`docs/src/components/studio/export/deck-export.js`) walks rendered slides but reuses addresses already on the page
 * (read by hand on 2026-11-09, not held by this gate). Comments are stripped first (`stripCodeComments`).
 *
 * @param {string[]} errors
 * @param {Array} [sanctions]  injectable, so a probe needs no committed entry
 * @param {string} [root]      injectable, so a probe lives in a temp tree
 */
const SLIDE_TEXT_READ_KINDS = Object.freeze({
  // A read of a live element's text, not an assignment to it (`+=` and `=` are writes; `==` is a read).
  'text': /\.(?:textContent|innerText|nodeValue|wholeText)\b(?!\s*\+?=(?!=))|\b(?:firstChild|lastChild|previousSibling|nextSibling)\.data\b(?!\s*\+?=(?!=))/,
  // A read of serialized markup: the runtime's DOM halves hand `sec.innerHTML` to the HTML kernels.
  'html': /\.(?:innerHTML|outerHTML)\b(?!\s*\+?=(?!=))/,
  // A walk over list items, as a string scan (`'<li'`, `/<li\b/`) or a selector (`'li'`, `querySelectorAll('ul > li')`).
  'li': /<li(?![a-z-])|['"`]li['"`]|querySelectorAll\(\s*['"`][^'"`]*\bli\b/,
});
// A regex over markup that looks for an address (`href=`, `src=`, `<a`, `<img`, `url(`): read from the file's REGEX
// LITERALS (`regexLiterals`, the regex census's own tokenizer), so a string that merely mentions `href=` is not one.
const SLIDE_TEXT_REGEX_READ = /href\s*=|src\s*=|<a\\b|<a\[|<a\s|<img|url\\\(/i;
const SLIDE_TEXT_SINK_KINDS = Object.freeze({
  'qr': /\bqrSvg\s*\(/,
  'property': /\.(?:src|href|srcset|poster)\s*=(?!=)/,
  'set-attribute': /setAttribute\(\s*['"`](?:src|href|srcset|poster|xlink:href)['"`]/,
  // Not `data-src=`: a `data-*` attribute loads nothing.
  'attribute-template': /(?<![\w-])(?:src|href|srcset|poster)=["'][^"'\n]*\$\{|(?<![\w-])(?:src|href|srcset|poster)=["']\s*['"`]\s*\+/,
  'css-url': /url\(\s*['"]?\$\{|url\(\s*['"]?\s*['"`]\s*\+/,
});
// A QR encoder reached as `encode(` counts only in a file that imports one (`./qr`, `qr-card`), so TextEncoder's
// `encode` elsewhere is not a sink.
const SLIDE_TEXT_QR_ENCODE = /\bencode\s*\(/;
const SLIDE_TEXT_QR_IMPORT = /require\(\s*['"][^'"]*(?:\/qr|qr-card)['"]\s*\)|from\s+['"][^'"]*(?:\/qr|qr-card)['"]/;
// A guard may name the root's tag (`div[data-lattice-plugin]`, `span[data-lattice-plugin]`): still the plugin's root.
const SLIDE_TEXT_GUARD = /\bmaskPluginSubtrees\s*\(|closest\(\s*['"`](?:div|span)?\[data-lattice-plugin\]['"`]\s*\)/;

const SANCTIONED_SLIDE_TEXT_ADDRESS_READERS = [
  {
    file: 'lib/components/connect/_qr-card/qr-card.js',
    reads: ['li'],
    sinks: { 'qr': 1 },
    guards: 1,
    guard: 'masks',
    why:
      '`parseFields` turns a `contact`/`wifi` slide\'s field bullets into a vCard or WIFI: payload, on the engine\'s HTML pass and again on the runtime\'s DOM pass (which hands it the live section\'s innerHTML, plugin output included). It reads them through `maskPluginSubtrees`, so a plugin\'s bullet is never a field. Pinned by test/unit/transformers/plugin-address-mask.test.js.',
  },
  {
    file: 'lib/components/connect/_qr-card/qr-general.transform.js',
    reads: ['li', 'regex'],
    sinks: { 'qr': 1 },
    guards: 1,
    guard: 'masks',
    why:
      'The `qr` variant encodes the slide\'s link bullet. `renderSection` reads the bullets through `maskPluginSubtrees` (length-preserving, so its splice offsets still index the slide), on both the HTML pass and the runtime\'s DOM pass, so a plugin\'s link is never the payload. Pinned by test/unit/transformers/plugin-address-mask.test.js and the shared fence-door fixture.',
  },
  {
    file: 'lib/components/imagery/collage/collage.transform.js',
    reads: ['html', 'li', 'regex'],
    sinks: { 'set-attribute': 1 },
    guards: 1,
    guard: 'masks',
    why:
      'The DOM half pins each photo\'s resolved `img.src` into its attribute before re-serializing the slide; it skips any `<img>` inside `[data-lattice-plugin]`. The rebuild itself only regroups the slide\'s own top-level list, and the address it carries is one the page already loads: it invents none.',
  },
  {
    file: 'lib/components/imagery/video/video.transform.js',
    reads: ['li'],
    sinks: { 'qr': 1 },
    guards: 1,
    guard: 'masks',
    why:
      'The QR comes only from the figure the `video` plugin stamped from the author\'s `@video{…}` record (`data-lattice-media-url`, re-validated through `detectProvider`). `takeFigure` finds that figure through `maskPluginSubtrees`, so a figure inside plugin output is never the slide\'s, whatever pass order delivers it. The `<li` read only drops an emptied bullet. (The poster is the plugin\'s, resolved at parse time from the record, since 2026-11-10.)',
  },
  {
    file: 'lib/components/inventory/team-profile/team-profile.transform.js',
    reads: ['html', 'li', 'regex'],
    sinks: { 'attribute-template': 1, 'set-attribute': 1 },
    guards: 1,
    guard: 'masks',
    why:
      'The roster rebuild re-emits each person\'s existing `<img src>` (an address the page already loads) from the stage\'s DIRECT-child lists only, so a plugin\'s list inside its root is never a roster. The DOM half\'s pin loop skips an `<img>` inside `[data-lattice-plugin]`.',
  },
  {
    file: 'lib/core/bg-image.js',
    reads: ['regex', 'text'],
    sinks: { 'css-url': 2 },
    guards: 0,
    guard: 'none',
    why:
      'The `text` read is `wrapImageText`\'s empty-fold check, which only decides whether to wrap. The `url()` writes are `bgDiv`/`bgPanel`, the panel the Export-to-Marp source lift writes for an author\'s `![bg]` markdown (lib/core/bg-image-lift.js; the engine itself stopped reading `![bg]` on 2026-11-13), and `resolveInlineImageSrcs`, which maps an address already in the page to the same file and never invents one. The door drops any address a plugin invents (lib/core/door-attr.mjs `doorFilterAttr`) before this pass sees the page.',
  },
  {
    file: 'lib/core/css-scan.js',
    reads: ['regex'],
    sinks: { 'css-url': 1 },
    guards: 0,
    guard: 'none',
    why:
      'The safety scanner for untrusted CSS (`findCssExfil`): its regexes FIND remote `url()`s in order to refuse them, and its one templated `url(…)` is the text of the warning it prints. It writes no address anywhere.',
  },
  {
    file: 'lib/core/pdf-compose/read-slide.mjs',
    reads: ['text'],
    sinks: { 'property': 1 },
    guards: 0,
    guard: 'none',
    why:
      'The PDF composer reads the FINISHED page to lay its text out as PDF glyphs; its one address write (`naturalSizeOf`, `im.src = url`) measures a background image the page already loaded, under the CLI\'s offline Chromium (lib/core/offline-chromium.js). It builds no address from text. Its `url(…)` reads go through the CSS tokenizer (`cssUrls`, Segno P5a), so no regex reads an address.',
  },
  {
    file: 'lib/core/remote-ref.js',
    reads: ['html', 'text'],
    sinks: { 'attribute-template': 2 },
    guards: 0,
    guard: 'none',
    why:
      '`blockWebImages` is the web-image consent gate: it REFUSES addresses. Its attribute writes are the drawn placeholder (`WEB_IMAGE_PLACEHOLDER`) and the `data-lattice-web-src` record of the address it took away; its text reads rewrite a refused `url()` inside a `<style>`. It runs last over the whole page, plugin output included, which is the point: a plugin\'s own picture cannot load without the reader\'s consent.',
  },
  {
    file: 'lib/core/slide-camera.mjs',
    reads: ['text'],
    sinks: { 'css-url': 2, 'property': 3, 'set-attribute': 3 },
    guards: 0,
    guard: 'none',
    why:
      'The slide camera rasterizes a clone of a finished slide: it absolutizes addresses the slide ALREADY loads (an `<img src>`, a `url()` in a `<style>`, whose `textContent` is the text it reads) and inlines a live canvas as a data: URL. It reads no slide text into an address and invents none. The third property write is `probeShadowAt2x`\'s `img.src`: a `data:` URL of a fixed SVG written as a literal in the file (the WebKit scaled-shadow probe, engineering/gotchas/export.md), with no slide text in it.',
  },
  {
    file: 'lib/export/html-player.js',
    reads: ['regex'],
    sinks: { 'css-url': 2 },
    guards: 0,
    guard: 'none',
    why:
      'The player\'s Node adapter rewrites `url()`s the exported document already holds (a deck-relative asset to its baked `data:` URI). It maps an address to the same file\'s bytes and invents none; plugin output reaches it only after the door dropped every address a plugin invented (`doorFilterAttr`).',
  },
  {
    file: 'lib/export/player-assets.mjs',
    reads: ['regex'],
    sinks: { 'css-url': 1 },
    guards: 0,
    guard: 'none',
    why:
      'Deduplicates `data:` URIs the player already baked into one CSS custom property per picture (`--name:url(data:…)`). The address is a data URI already on the page; nothing is read from text and nothing reaches the network.',
  },
  {
    file: 'lib/export/player-core.mjs',
    reads: ['html', 'li', 'regex', 'text'],
    sinks: { 'attribute-template': 2, 'property': 1, 'set-attribute': 2 },
    guards: 0,
    guard: 'none',
    why:
      'The exported player\'s writes are: a narration clip from the deck\'s own audio manifest (`a.src = clip.a`); the consent banner\'s links and its loader, which take only `data-lattice-web-src` values that `blockWebImages` recorded and only for origins the author declared (a plugin cannot write a `data-lattice-*` attribute it was not handed, `doorFilterAttr`); and the outline\'s `#id` links. Its text reads build labels. The player\'s CSP (`img-src data:`/`blob:`) holds the rest.',
  },
  {
    file: 'lib/export/player-images.mjs',
    reads: ['regex'],
    sinks: { 'css-url': 1, 'set-attribute': 1 },
    guards: 0,
    guard: 'none',
    why:
      'Applies the image policy to pictures the player already baked as `data:` URIs, re-encoding them; `setAttribute(\'src\', next)` writes the re-encoded data URI of the same picture. It reads no slide text. The templated `url(…)` write (PR #3183) puts back a picture the metadata cleaner rewrote, found by `cssRefSpans` at a `data:image/` value: `next` is only ever that picture re-encoded as base64, an SVG re-encoded as base64, or the percent-encoded drawn stand-in, none of which can hold a quote, a space or a `)`, so it cannot end the `url(…)` or its container, and it is never a web address.',
  },
  {
    file: 'lib/integrations/markdown-it/plugins.js',
    reads: ['regex'],
    sinks: { 'attribute-template': 1 },
    guards: 0,
    guard: 'none',
    why:
      'The one address it writes is the deck logo\'s `<img src>`, read from the author\'s front-matter `logo:` key (the author\'s own block) and escaped (`safeSrc`). Its regexes read markdown-it tokens and the author\'s markup, never plugin output, which lands later in the registry\'s last slot.',
  },
  {
    file: 'lib/runtime/index.js',
    reads: ['html', 'li', 'text'],
    sinks: { 'property': 3 },
    guards: 3,
    guard: 'masks',
    why:
      'The runtime\'s one address write loads OUR plugin-data script beside the runtime (a fixed first-party file, `new URL(p.file, src)`); slide text only decides WHETHER it loads, and the probe skips any `<code>` inside `[data-lattice-plugin]`, so a plugin\'s text decides nothing. The inline-pill mirror (`transformInlinePills`) skips plugin output and never dispatches an address-bearing kind. The `html` read is `rememberRawRecordSlides` keeping a VS Code record slide\'s markup as the host wrote it, to put back when the saved deck\'s records arrive late; it skips plugin subtrees (the third guard), reads no address, and writes none: every address a Marp video draws comes from a record the deck\'s MARKDOWN holds (lib/plugins/video/shared/video-marp-dom.js, spec/LPM.md §10).',
  },
  {
    file: 'lib/transformers/logo-marks.js',
    reads: ['html', 'regex'],
    sinks: { 'css-url': 2 },
    guards: 1,
    guard: 'masks',
    why:
      'A `logo-wall` mark re-emits an existing `<img src>` (an address the page already loads) as `--logo-mask:url(…)`. The DOM half skips an `<img>` inside `[data-lattice-plugin]`; the HTML half runs before the door draws (the door is the registry\'s last slot).',
  },
  {
    file: 'lib/transformers/prose-projection.mjs',
    reads: ['html', 'li', 'regex', 'text'],
    sinks: { 'attribute-template': 1, 'css-url': 4, 'set-attribute': 1 },
    guards: 7,
    guard: 'masks',
    why:
      'The Reading view projects a slide into prose. Its text reads build labels and captions; its addresses are the video card\'s poster and link, taken only from the `video` plugin\'s own figure and never one inside `[data-lattice-plugin]` (`videoCard`), and a placed photo\'s `<img src>` (`withPanelPicture`, added 2026-11-10): the address the IMAGE PLUGIN wrote, from the author\'s own record or its `![…](…)` shortcut, into an `image` or `bleed` slide\'s `.lattice-bg` panel style. Only a panel carrying the plugin\'s `data-lattice-media="image"` marker is read; author HTML cannot forge it (`author-markup.js` renames it `data-author-…`) and a plugin\'s fence is handed no classes. Only the panel\'s two seats (a direct child of the section, or of its `.cell-stage`) are read, and a hidden panel is skipped, so an author\'s raw `.lattice-bg`, a Marp `![bg]` panel and anything inside `[data-lattice-plugin]` are never re-hosted (red team, 2026-11-10; pinned by three prose-projection tests). The address is read with the sanctioned CSS reader (`posterInStyle`) and written back only through `safePosterUrl` or as a page-made `blob:http(s)://` URL. Its `url(#…)` rewrites only suffix in-page ids. A plugin\'s drawing is copied whole with its `[data-lattice-plugin]` root (`projectGeneric`), so the article never holds plugin text as the author\'s. Narration speaks a media figure\'s words from its `data-lattice-*` attributes, never one inside `[data-lattice-plugin]` (`speakGeneric`).',
  },
];

/**
 * Every scanned file that holds at least one read and one sink: its read KINDS, its sink COUNTS (per kind), and how many
 * guard calls it makes. Sinks and guards are COUNTED because a kind or a yes/no is file-wide: a file with two guards could
 * lose one, and a file with one `img.src =` could gain a second, and a kind-level pin would certify both (the checker on
 * this gate, 2026-11-09). Reads are kinds only: a thousand-line runtime reads text everywhere, and counting those would
 * fail the build on every label change while saying nothing about addresses.
 * @returns {Map<string, {reads: string[], sinks: Record<string, number>, guards: number}>}
 */
function slideTextAddressCensus(root = ROOT) {
  const files = [];
  listSourceFiles(path.join(root, 'lib'), files);
  const pg = path.join(root, 'docs', 'src', 'playground');
  if (fs.existsSync(pg)) for (const f of fs.readdirSync(pg)) if (/-host\.[cm]?js$/.test(f)) files.push(path.join(pg, f));
  const count = (code, re) => (code.match(new RegExp(re.source, `${re.flags.replace('g', '')}g`)) || []).length;
  const out = new Map();
  for (const file of files) {
    const rel = relPosix(root, file);
    if (!/\.[cm]?[jt]s$/.test(rel) || /\.generated\.[cm]?js$/.test(rel) || /\.test\.[cm]?[jt]s$/.test(rel) || /\.d\.ts$/.test(rel)) continue;
    const code = stripCodeComments(readCssSource(file));
    const sinks = {};
    for (const [k, re] of Object.entries(SLIDE_TEXT_SINK_KINDS)) {
      const n = count(code, re);
      if (n) sinks[k] = n;
    }
    if (!sinks.qr && SLIDE_TEXT_QR_IMPORT.test(code)) {
      const n = count(code, SLIDE_TEXT_QR_ENCODE);
      if (n) sinks.qr = n;
    }
    if (!Object.keys(sinks).length) continue;
    const reads = Object.keys(SLIDE_TEXT_READ_KINDS).filter((k) => SLIDE_TEXT_READ_KINDS[k].test(code));
    if (regexLiterals(code, rel).some((r) => SLIDE_TEXT_REGEX_READ.test(r.key))) reads.push('regex');
    if (!reads.length) continue;
    out.set(rel, { reads: reads.sort(), sinks, guards: count(code, SLIDE_TEXT_GUARD) });
  }
  return out;
}

/**
 * ONE WAY TO HIDE A TITLE (engineering/decisions/2026-10-16-media-plugins.md §4.11, decision 19). A layout that hosts a media
 * figure decides how it is shown through the plugin's `show=` default for itself (its manifest's `media` field) and the custom
 * properties the shared layer exposes on the figure (`--lat-media-w`, `--lat-media-title-size`, …), never with CSS of its own
 * reaching INTO the figure: a host that hid `.lat-media-title` with `display: none` would leave a screen reader labeling the
 * picture by words the room cannot see, and two hosts would style one figure two ways. So component CSS that selects one of the
 * shared layer's parts (`.lat-media-frame`, `-pic`, `-caption`, `-title`, `-desc`, `-tone`, `-finish`) is held to a budget of
 * zero plus `SANCTIONED_MEDIA_REACH_INS`, each with its reason; a stale entry fails. Setting a property on the figure itself
 * (`section.video .video-embed { --lat-media-w: 46cqi }`) is the sanctioned interface and is not a reach-in.
 * @param {string[]} errors
 * @param {Array<{file: string, why: string}>} [sanctions]
 * @param {string} [root]
 */
const MEDIA_PART = /\.lat-media-(?:frame|pic|caption|title|desc|tone|finish)\b/;
const SANCTIONED_MEDIA_REACH_INS = [];
function checkMediaReachIns(errors, sanctions = SANCTIONED_MEDIA_REACH_INS, root = ROOT) {
  const dir = path.join(root, 'lib', 'components');
  const files = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.css')) files.push(p);
    }
  };
  walk(dir);
  const found = new Map();
  for (const f of files) {
    const css = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const hits = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((sel) => MEDIA_PART.test(sel));
    if (hits.length) found.set(path.relative(root, f).split(path.sep).join('/'), hits);
  }
  const sanctioned = new Set(sanctions.map((x) => x.file));
  for (const [file, hits] of found) {
    if (!sanctioned.has(file)) errors.push(`${file} reaches into a media figure (${hits.slice(0, 2).join(' | ')}): a host sets the plugin's \`show=\` default in its manifest's \`media\` field, or a property the shared layer exposes on the figure (lib/base/base.media.css), never a rule of its own on the figure's parts. If it is provably the only answer, add a SANCTIONED_MEDIA_REACH_INS entry with its reason.`);
  }
  for (const x of sanctions) {
    if (!found.has(x.file)) errors.push(`stale SANCTIONED_MEDIA_REACH_INS entry: ${x.file} no longer reaches into a media figure; remove it.`);
    if (!x.why || !String(x.why).trim()) errors.push(`SANCTIONED_MEDIA_REACH_INS entry ${x.file} has no reason.`);
  }
}

function checkSlideTextAddressReaders(errors, sanctions = SANCTIONED_SLIDE_TEXT_ADDRESS_READERS, root = ROOT) {
  const found = slideTextAddressCensus(root);
  const declared = new Map();
  const sinkText = (sinks) => Object.keys(sinks).sort().map((k) => `${k}×${sinks[k]}`).join('+');
  for (const s of sanctions) {
    if (declared.has(s.file)) {
      errors.push(`SANCTIONED_SLIDE_TEXT_ADDRESS_READERS has a duplicate entry for ${s.file}: one silently shadows the other. Merge them.`);
      continue;
    }
    declared.set(s.file, s);
    if (s.guard !== 'masks' && s.guard !== 'none') errors.push(`SANCTIONED_SLIDE_TEXT_ADDRESS_READERS: ${s.file} has guard ${JSON.stringify(s.guard)}; it is 'masks' or 'none'.`);
    // Presence only: no gate can tell a true reason from a plausible one. Review reads it (HARD RULE #22 posture).
    if (typeof s.why !== 'string' || !s.why.trim()) errors.push(`SANCTIONED_SLIDE_TEXT_ADDRESS_READERS: ${s.file} needs its justification in \`why\` (HARD RULE #22 posture: an entry goes in WITH its reason).`);
    if (s.guard === 'masks' && !(s.guards > 0)) errors.push(`SANCTIONED_SLIDE_TEXT_ADDRESS_READERS: ${s.file} is guard 'masks' and must pin how many guard calls it makes (\`guards\`, at least 1).`);
  }
  for (const [rel, hit] of found) {
    const entry = declared.get(rel);
    const sig = `reads ${hit.reads.join('+')}, writes ${sinkText(hit.sinks)}`;
    if (!entry) {
      errors.push(
        `${rel} reads slide text and writes an address (${sig}), and is not in SANCTIONED_SLIDE_TEXT_ADDRESS_READERS ` +
        `(spec/LPM.md §10). An address the viewer loads or scans comes only from the author's own block, never from a ` +
        `plugin's output. Read the address from the markdown token or the element the engine stamped; if the file must ` +
        `read rendered text, read it through \`maskPluginSubtrees\` (HTML) or skip \`closest('[data-lattice-plugin]')\` ` +
        `(DOM), and add an entry with guard 'masks', its counts and its reason.`,
      );
      continue;
    }
    const want = `reads ${[...(entry.reads || [])].sort().join('+')}, writes ${sinkText(entry.sinks || {})}`;
    if (want !== sig) {
      errors.push(`${rel} now ${sig}; SANCTIONED_SLIDE_TEXT_ADDRESS_READERS declares it ${want}. A new read kind or a new address write is a new path from text to an address: justify it in the entry, or remove it.`);
    }
    if ((entry.guards ?? 0) !== hit.guards) {
      errors.push(
        `${rel} makes ${hit.guards} guard call(s) (maskPluginSubtrees( / closest('[data-lattice-plugin]')); ` +
        `SANCTIONED_SLIDE_TEXT_ADDRESS_READERS pins ${entry.guards ?? 0}. A REMOVED guard means a plugin's output would be read ` +
        `as an address (spec/LPM.md §10); an added one is fine: raise the count.`,
      );
    }
  }
  for (const [rel] of declared) {
    if (!found.has(rel)) errors.push(`SANCTIONED_SLIDE_TEXT_ADDRESS_READERS has a stale entry: ${rel} no longer reads slide text and writes an address. Remove it so the list keeps describing the tree.`);
  }
}

// HARD RULE #22, part 2 — the returning-visitor SNAPSHOT is a SECOND untrusted-HTML path,
// but a MAIN-DOCUMENT one the srcdoc-builder check above can't see: the Studio caches the
// last rendered slide's HTML in localStorage and `studio.astro`'s pre-paint replay injects
// it via `innerHTML` into the TOP (un-sandboxed, same-origin) document, and that HTML derives
// from whatever deck the user last viewed (incl. a shared / AI-generated one) → #616 XSS →
// OpenRouter-key theft. The srcdoc gate above scans only `.js/.ts` for the split-`<script>`
// idiom, so it sees NEITHER the `.astro` injection sink NOR the capture module.
//
// The ACTUAL trust boundary is the VALUE stored under the key — the replay reads it raw, so
// safety needs every WRITER to have sanitized. So this gate keys on the WRITE, not on today's
// syntax:
//   • PRODUCER (`snapshot-cache.js`) is the SOLE sanctioned writer + the sanitize chokepoint —
//     it MUST keep its sanitizeSlideHtml calls. Any OTHER docs/src file that WRITES the key
//     (`localStorage.setItem`) fails: a second, unsanitized writer would poison the replay.
//   • SINK (`studio.astro` REPLAY) reads the already-sanitized value; safe because the producer
//     is the only writer. A NEW file that reads the snapshot (the raw key OR the exported
//     `SNAPSHOT_KEY`/`loadSnapshot` API — both idiomatic) and injects it into a document (a
//     WIDE verb set) must be sanctioned here, for review, even though the sole-writer rule
//     already makes the value clean.
// COVERAGE BOUNDARY (be honest — a syntactic gate is defense-in-depth, not a proof): scanned
// scope is `docs/src` only; a raw script under `docs/public` is out of scope. The load-bearing
// guarantee is the sole-sanitizing-writer rule + `saveSnapshot`'s storage-boundary sanitize,
// NOT sink enumeration. Same allowlist + anti-rot shape as the srcdoc gate above.
// See engineering/decisions/2026-07-11-preview-performance-diagnosis.md.
// BOTH snapshot keys: the Studio's single-slide store and the Playground's first-section
// store. Same trust boundary (untrusted main-document HTML injected pre-paint) → same gate.
const SNAPSHOT_KEY_LITERALS = ['lattice-studio-last-slide', 'lattice-docs-pg-last-slide'];
// A wide main-document injection verb set (the srcdoc gate's `.innerHTML=|set:html` misses most).
const SNAPSHOT_INJECT_MARKER = /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|createContextualFragment|dangerouslySetInnerHTML|set:html/;
const SNAPSHOT_WRITE_MARKER = /\.setItem\s*\(/;
const SANCTIONED_SNAPSHOT_SINKS = [
  { file: 'docs/src/playground/snapshot-cache.js', role: 'producer', why: 'The SOLE writer of BOTH snapshot keys — saveSnapshotTo sanitizes at the storage boundary AND captureFromFrame / captureFirstSectionFromFrame at the capture chokepoint, so every stored value is clean.' },
  { file: 'docs/src/pages/playground.astro', role: 'sink', why: 'The pre-paint replay injects the already-sanitized Playground first-section snapshot into #pg-ssr-slidebox; safe because the producer is the only writer.' },
  { file: 'docs/src/components/playground/PlaygroundApp.tsx', role: 'sink', why: 'React adopts the pre-painted shell via dangerouslySetInnerHTML; the value flows only from window.__pgShellHtml, set by the sanctioned playground.astro replay from the sanitized snapshot (the producer is the only writer).' },
  // (The Studio retired its snapshot capture + replay entirely — its instant-shell is now a
  // static Nacre skeleton with no per-visitor content — so studio.astro / StudioShell are no
  // longer on the snapshot path. Only the Playground still uses snapshot-cache.js. See
  // engineering/decisions/2026-07-21-studio-preview-one-skeleton.md.)
];

// A file is "part of the snapshot path" if it names a raw key OR pulls a key/loader/
// capture/save symbol from snapshot-cache — the exported API. The capture/save symbols
// matter because a SINK can source the HTML INDIRECTLY (React reads window.__pgShellHtml,
// not loadSnapshot), so keying only on the reader symbols left the real injection sink
// (PlaygroundApp's dangerouslySetInnerHTML) invisible to the gate (red-team finding). These
// symbols are PLAYGROUND-specific on purpose (the Studio no longer touches the snapshot path
// at all), so an unrelated `localStorage.setItem` elsewhere can't false-positive.
function referencesSnapshot(src) {
  if (SNAPSHOT_KEY_LITERALS.some((k) => src.includes(k))) return true;
  return /from\s+['"][^'"]*snapshot-cache/.test(src) && /\b(?:SNAPSHOT_KEY|PG_SNAPSHOT_KEY|loadSnapshot|loadPlaygroundSnapshot|captureFirstSectionFromFrame|savePlaygroundSnapshot)\b/.test(src);
}

function listSnapshotFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue; // hidden = cache/staging, never source
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listSnapshotFiles(p, out);
    else if (/\.(?:js|ts|tsx|mjs|cjs|astro)$/.test(e.name)) out.push(p); // NOTE: includes .astro
  }
  return out;
}

function checkSnapshotHtmlSinks(errors) {
  const DOCS_SRC = path.join(ROOT, 'docs', 'src');
  const sanctioned = new Map(SANCTIONED_SNAPSHOT_SINKS.map((s) => [s.file, s]));
  const seen = new Set();
  for (const file of listSnapshotFiles(DOCS_SRC)) {
    const rel = relPosix(ROOT, file);
    if (/\.test\.(?:[tj]sx?|mjs|cjs)$/.test(rel)) continue; // tests assert payloads, not real sinks
    const src = readCssSource(file);
    if (!referencesSnapshot(src)) continue; // not part of the snapshot path
    const s = sanctioned.get(rel);
    if (s) {
      seen.add(rel);
      if (s.role === 'producer' && !SANITIZE_CALL.test(src)) {
        errors.push(
          `${rel} is the sole snapshot writer but no longer calls sanitizeSlideHtml (HARD RULE #22) — ` +
          `restore the sanitize at capture + storage, or the replay injects unsanitized HTML into the top document (#616 XSS).`,
        );
      }
      continue;
    }
    // Unsanctioned file on the snapshot path: a WRITER (poisons the value) or a SINK (injects it).
    if (SNAPSHOT_WRITE_MARKER.test(src)) {
      errors.push(
        `${rel} writes a snapshot key (${SNAPSHOT_KEY_LITERALS.join(' / ')}) but is not the sanctioned producer (HARD RULE #22) — ` +
        `only the sanitizing producer (snapshot-cache.js) may store it; a second writer could store unsanitized HTML the ` +
        `pre-paint replay injects into the top document (#616 XSS). Route the write through saveSnapshot / savePlaygroundSnapshot, or add this file to ` +
        `SANCTIONED_SNAPSHOT_SINKS with a justification.`,
      );
    } else if (SNAPSHOT_INJECT_MARKER.test(src)) {
      errors.push(
        `${rel} injects snapshot-derived HTML into a document but is not a sanctioned snapshot sink (HARD RULE #22) — the ` +
        `snapshot is untrusted, main-document, un-sandboxed HTML. Ensure it flows only from the sanitized snapshot-cache ` +
        `producer, then add this file to SANCTIONED_SNAPSHOT_SINKS in tools/check-ownership.js with a justification.`,
      );
    }
  }
  for (const s of SANCTIONED_SNAPSHOT_SINKS) {
    if (!seen.has(s.file)) {
      errors.push(
        `stale snapshot-sink sanction in tools/check-ownership.js — ${s.file} no longer references the snapshot key ` +
        `(HARD RULE #22). Remove the SANCTIONED_SNAPSHOT_SINKS entry so the allowlist stays honest.`,
      );
    }
  }
}

// ─── The security spine's census (spine S3; engineering/decisions/2026-11-03-security-findings-spine.md §4, D4) ───
// THE RULE: the facts the renderer blocks on and the linter warns on live in ONE place, the spine: the policy table
// (lib/core/content-policy.js), the address table (lib/core/media-sources.js) and the shared readers
// (lib/core/web-ref-readers.js, css-ref-reader.js, html-ref-reader.js). A private reader or a private copy of a list is
// how the two consumers drift apart: one learns a spelling the other does not. So this counts, in every shipped source
// file under lib/ and docs/src/ (tests, generated and vendored files aside), four shapes:
//
//   url-reader    a regex that reads `url(`: the token every CSS address hides behind;
//   attr-reader   a regex that reads an address attribute (`src=`, `href=`, `srcset=`, `poster=`, `background=`);
//   style-closer  a bare `</style` search, the table's `endsStyleEarly` written again;
//   list-copy     a literal list of three or more names of which most are one table list: the fetch attributes, the
//                 stripped tags, the media elements, the paint attributes.
//
// Each count is held to SANCTIONED_SPINE_READERS exactly (file + shape + count), with the reason the reader is not the
// spine's: a new one fails, and so does a stale entry, as #20 / #22 / #26 do. Most day-one entries read text the engine
// itself wrote (its own `style`, its own font paths), or refuse on any `url(` at all, which fails closed; the ones that
// decide a fetch on a stranger's text say so and name the follow-up that moves them.
//
// KNOWN LIMITS: a regex built from pieces at run time, a list split across helpers or built by `split()`, an attribute list
// keyed by tag (`{ img: ['src'] }`), `.astro` files, and a reader written without a regex (a char scan) are not seen; and a
// count cannot tell one reader swapped for another in a file already sanctioned at that count. A census catches the shapes the
// tree has used, not every shape a reader can take. It changes what build:check finds and adds no CI job or step.
const SPINE_HOMES = new Set([
  'lib/core/content-policy.js',
  'lib/core/media-sources.js',
  'lib/core/web-ref-readers.js',
  'lib/core/css-ref-reader.js',
  'lib/core/html-ref-reader.js',
  'lib/core/css-image-set-block.js',
]);
const SPINE_SHAPES = {
  'url-reader': (line) => /url(?:\\{1,2}s[*+?])?(?:\\{1,2}\(|\[\(\]|\\{1,2}x28)/i.test(line),
  'attr-reader': (line) => /(?:\\{1,2}[bs]|(?<![A-Za-z:-]))(?:src|href|srcset|poster|xlink:href|background)(?:\\{1,2}s[*+?])?=/i.test(line) && /\\{1,2}[sS]|\[\^|\(\?:|\(\.\*\??\)/.test(line),
  'style-closer': (line) => (/<\\{1,2}\/style(?:\/[dgimsuy]*|\\b|['"`])/i.test(line) || /['"`]<\/style['"`]/i.test(line)) && !/<style\b/i.test(line),
};

// Day one, 2026-11-04: every hit in the tree, each with the reason it is not the spine's. Grouped by what it reads.
// ENGINE-WRITTEN means the text is markup or style the engine itself wrote in a fixed shape (no author spelling reaches
// it unchecked); FAILS CLOSED means it refuses or skips on any `url(` at all, so a missed spelling costs a refusal, not a
// fetch; OWN ASSETS means it reads Lattice's own font, data: or runtime references.
const SANCTIONED_SPINE_READERS = Object.freeze([
  // ── Readers of text the engine wrote ──
  { file: 'lib/core/accessibility-textures.js', shape: 'url-reader', count: 1, why: 'ENGINE-WRITTEN: finds the `url(#latt-…)` fragment references the texture pass writes; a fragment never fetches.' },
  { file: 'lib/core/bg-image.js', shape: 'url-reader', count: 1, why: 'ENGINE-WRITTEN: resolves a `sample:` named-scheme url() in the engine\'s own background style to the sample folder; it never reads a web address.' },
  { file: 'lib/core/bg-image.js', shape: 'attr-reader', count: 1, why: 'ENGINE-WRITTEN: `IMG_SRC_RE` rebases a RELATIVE `<img src>` markdown-it wrote (double-quoted) onto the preview\'s base URL; a web, absolute or data: address is left as it is, for the scanner to judge.' },
  { file: 'lib/transformers/collage-stamp.js', shape: 'attr-reader', count: 1, why: 'ENGINE-WRITTEN: reads the `<img src>` of each collage tile the engine wrote, to read a LOCAL file\'s dimensions from disk; a web address resolves to no local file and is skipped.' },
  { file: 'lib/core/image-aspect.js', shape: 'url-reader', count: 1, why: 'ENGINE-WRITTEN: reads the picture address off the `.lattice-bg` div the engine writes, to size the slide\'s picture bucket; a size, not a fetch.' },
  { file: 'lib/core/image-dimensions.js', shape: 'url-reader', count: 1, why: 'ENGINE-WRITTEN: the same `.lattice-bg` read as image-aspect.js, for the picture\'s dimensions.' },
  { file: 'lib/core/logo-wall-pack.js', shape: 'url-reader', count: 1, why: 'ENGINE-WRITTEN: reads the `--logo-mask:url(\'…\')` the logo-marks transformer wrote, to pack the wall.' },
  { file: 'lib/transformers/prose-projection.mjs', shape: 'url-reader', count: 1, why: 'ENGINE-WRITTEN: finds `url(#id)` fragment references, to follow a chart\'s own gradient ids; a fragment never fetches.' },
  { file: 'lib/components/connect/_qr-card/qr-general.transform.js', shape: 'attr-reader', count: 1, why: 'ENGINE-WRITTEN: reads the `<a href>` markdown-it rendered from the card\'s own link, to draw it as a QR code; a link, never fetched.' },
  { file: 'lib/core/payload-elision.js', shape: 'url-reader', count: 1, why: 'NOT A FETCH DECISION: `OPENER` asks whether a `data:` URI\'s base64 opens where a URL value does (`](`, `url(`, `=`), only to decide which runs the readers may skip and put back; a run it rejects is read whole. The web-image blocker (`blockWebImages`) does not consult it and reads every character (PR #3153).' },
  { file: 'lib/authoring/lint-core.js', shape: 'url-reader', count: 1, why: 'A PREFILTER: `findWebMarkup` skips a deck that holds no tag, no `url(`, no `style:` and no Mermaid fence; everything it lets through is read with `scanHtml` and `cssRefSpans`. A miss here would skip a deck that holds no such text.' },
  { file: 'lib/authoring/lint-core.js', shape: 'attr-reader', count: 1, why: 'LINT, NOT AN ADDRESS: `author-script-defers` tells an inline `<script>` from one with a `src`; it reads no address.' },
  { file: 'lib/export/html-player.js', shape: 'url-reader', count: 1, why: 'ENGINE-WRITTEN: matches the `--background-image:"url(\\"file://…\\")"` marker the engine writes for a local picture, to inline it.' },
  { file: 'lib/export/player-core.mjs', shape: 'url-reader', count: 3, why: 'ENGINE-WRITTEN: two skip url() tokens while minifying the player\'s own sheet; one reads the `@font-face` urls of the player\'s own fonts.' },
  { file: 'lib/export/player-core.mjs', shape: 'attr-reader', count: 1, why: 'A REPORT, not a guard: lists the `file://` `<script src>` addresses the player export removes, for its report; a parse pass removes every script, which is the guard.' },
  // ── Refusals that fail closed on any url() ──
  { file: 'lib/core/door-attr.mjs', shape: 'url-reader', count: 1, why: 'A SECOND WALL: the door keeps an inline style declaration only when this pattern finds no `url(` (it misses an escaped `u\\72l(`); the wall that decides is `cssRefTargets`, which reads every address with the shared reader before this runs (`doorFilterAttr`).' },
  { file: 'lib/core/rough-ink-dom.js', shape: 'url-reader', count: 2, why: 'FAILS CLOSED: rough ink skips any element whose fill or background holds a url().' },
  { file: 'docs/src/lib/anima/schema.ts', shape: 'url-reader', count: 1, why: 'FAILS CLOSED: an animation color holding `url(` or `image(` is refused outright.' },
  { file: 'docs/src/lib/vetrina/theme.ts', shape: 'url-reader', count: 1, why: 'FAILS CLOSED: a walkthrough theme value holding any fetching function (`url(`, `image(`, `image-set(`, `cross-fade(`, `src(`, `element(`, `paint(`) or `expression(`, or any backslash (an escape spells any of them), is refused outright (Segno P5c PR 2).' },
  { file: 'lib/core/url-scheme.js', shape: 'url-reader', count: 1, why: 'FAILS CLOSED (2026-11-05): `cssUrlVerdict` refuses any value with a backslash before its pattern reads it, so an escaped `u\\72l(` or scheme is refused by the reader itself, whatever its caller checks. Kept, reviewed in Segno P5c: a token read would accept more (a `url(` inside a string), so moving it loosens a #22 check for no accuracy. Beside `realDeclValueIsSafe`, which every caller pairs it with, it fails closed against the CSS tokenizer (test/unit/core/slide-value-readers-differential.test.js). test/unit/core/url-scheme.test.js.' },
  { file: 'lib/core/decl-value-safe.js', shape: 'url-reader', count: 3, why: 'FAILS CLOSED: `realDeclValueIsSafe` (moved out of lib/engine/slides.js so the placed-picture rule shares it) admits a `backgroundImage` directive only in three plain url() shapes; anything else is dropped with a diagnostic. Kept, reviewed in Segno P5c (an anchored refusal; a token read would accept more), and held to the CSS tokenizer by test/unit/core/slide-value-readers-differential.test.js, which found an open `[` block it let through.' },
  { file: 'lib/core/css-scan.js', shape: 'url-reader', count: 1, why: 'FAILS CLOSED: the theme gate classifies an `@import` target as a theme name, a data: url or `other`, and refuses `other`; its address reads are the shared reader (P2).' },
  { file: 'lib/engine/css.js', shape: 'url-reader', count: 1, why: 'FAILS CLOSED: theme assembly drops every `@import` but `lattice` from a registered theme.' },
  // ── Lattice's own assets ──
  { file: 'lib/core/css-url.js', shape: 'url-reader', count: 1, why: 'OWN ASSETS: the runtime\'s first-url() reader for the engine\'s own picture styles (data: and relative), a linear scan written for WebKit (2026-11-03-pictures-at-drawn-size.md); it decides a size, not a fetch.' },
  { file: 'lib/export/marp-bundle.js', shape: 'attr-reader', count: 2, why: 'OWN ASSETS: strips Lattice\'s own runtime `<script src>` tags from the Marp bundle, and (2026-11-10) the one `<link rel="stylesheet" href>` to its own VS Code stylesheet, matched against the exact list of its own file names (`lattice-vscode.css`, the kit\'s `lattice-vscode-min.css`).' },
  { file: 'lib/export/marp-bundle-html.js', shape: 'attr-reader', count: 2, why: 'OWN ASSETS: matches Lattice\'s own runtime `<script src>` lines, and the one `<link rel="stylesheet">` to the bundle\'s own VS Code-shaped stylesheet (2026-11-10), each against an exact list of the bundle\'s own file names, to let them through.' },
  { file: 'lib/export/player-assets.mjs', shape: 'url-reader', count: 1, why: 'OWN ASSETS: finds `data:` urls in the player\'s own CSS, to deduplicate them.' },
  { file: 'lib/export/player-images.mjs', shape: 'url-reader', count: 1, why: 'OWN ASSETS: finds `data:image` urls in the player\'s own CSS, to deduplicate them.' },
  { file: 'lib/fonts/face-css.js', shape: 'url-reader', count: 1, why: 'OWN ASSETS: reads the `src` of Lattice\'s own bundled `@font-face` rules.' },
  { file: 'lib/export/deck-assets.js', shape: 'url-reader', count: 1, why: 'OWN ASSETS: finds `asset:` names a deck references (the host\'s own map); it reads no web address.' },
  // ── The renderer's own sets, and readers that decide a fetch (follow-ups) ──
  { file: 'lib/core/remote-ref.js', shape: 'list-copy', count: 2, why: 'The scanner\'s own nested-document set (`NESTED_DOC`: iframe, frame, object, embed) and the three attributes a sample slide\'s `<script>` is read for (src, href, xlink:href); content-policy.js says the scanner keeps the sets its own logic needs.' },
  { file: 'lib/core/sanitize-slide-html.mjs', shape: 'list-copy', count: 1, why: 'The sanitizer\'s `blob:` allowance, `OBJECT_URL_TAGS`: which elements may keep the Studio\'s own object URL, not a list of what fetches.' },
  { file: 'lib/core/slide-camera.mjs', shape: 'list-copy', count: 1, why: 'A FALSE MATCH: the tuple `[el, abs, \'xlink:href\' : \'href\']` the picture export queues for each SVG image (three strings, two of them fetch attributes), not a list. The file reads CSS with `cssRefSpans` (followups.d/3024, done).' },
  { file: 'lib/export/inline-url-media.mjs', shape: 'attr-reader', count: 1, why: 'The same hint as its url-reader entry: whether a `<video poster>` in the source makes the export show its embed switch.' },
  { file: 'lib/export/inline-url-media.mjs', shape: 'url-reader', count: 1, why: 'KEPT, FAILS CLOSED (2026-11-05): a HINT over the deck SOURCE, whether the export panel shows its switch to embed web pictures. A false yes shows a switch that does nothing; a false no leaves the picture as the placeholder, which is what the export does without the switch. It decides no fetch: the embed reads with `scanHtml` and `cssRefSpans` (R4), and only for origins the author switched on.' },
  { file: 'docs/src/components/studio/web-image-hint.ts', shape: 'attr-reader', count: 1, why: 'The same hint as its url-reader entry: one pattern among its quick tests of a source, before any render.' },
  { file: 'docs/src/components/studio/web-image-hint.ts', shape: 'url-reader', count: 1, why: 'KEPT, FAILS CLOSED (2026-11-05): a HINT before any render, whether to count the deck\'s web images for the "Load them" strip. A miss hides the strip and the images stay blocked; the render\'s scanner and the frame\'s policy decide every fetch. It lives in the Studio\'s eager bundle, which the scanner would grow.' },
  { file: 'docs/src/components/studio/motion/svg-intake.ts', shape: 'list-copy', count: 1, why: 'Paste intake\'s list of the attributes it reads for a paint url(): the table\'s paint attributes plus `marker` and `style`, read through remote-ref.js `attrIsRemote` (R4). The S3 census, engineering/decisions/2026-11-03-security-findings-spine.md.' },
]);

/** The policy lists a literal may not copy, by name. */
function spineLists() {
  const P = require('../lib/core/content-policy.js');
  return { 'fetch attributes': new Set(P.FETCH_ATTRS), 'stripped tags': new Set(P.FORBID_TAGS), 'media elements': new Set(P.WEB_MEDIA), 'paint attributes': new Set(P.URL_PAINT_ATTRS) };
}

/**
 * Every census shape in one file's text: `{ shape: count }`. PURE, so a test can plant a reader. Comment lines are
 * skipped (a comment that quotes a reader is not one).
 */
function spineCensusHits(text, lists = spineLists()) {
  const out = {};
  const add = (k) => { out[k] = (out[k] || 0) + 1; };
  const code = String(text).split('\n').map((l) => (/^\s*(?:\*|\/\/|\/\*)/.test(l) ? '' : l));
  for (const line of code) for (const [k, test] of Object.entries(SPINE_SHAPES)) if (test(line)) add(k);
  for (const m of code.join('\n').matchAll(/\[([^[\]]{0,600})\]/g)) {
    const names = [...m[1].matchAll(/'([a-z][a-z:-]*)'|"([a-z][a-z:-]*)"/g)].map((x) => x[1] || x[2]);
    if (names.length < 3) continue;
    for (const set of Object.values(lists)) {
      const n = names.filter((s) => set.has(s)).length;
      if (n >= 3 && n / names.length >= 0.6) { add('list-copy'); break; }
    }
  }
  return out;
}

/** Errors for `hits` (`[{ file, shape, n }]`) judged against `sanctions`. PURE. */
function spineCensusFindings(hits, sanctions) {
  const errors = [];
  const key = (f, s) => `${f}|${s}`;
  const allowed = new Map(sanctions.map((s) => [key(s.file, s.shape), s]));
  const have = new Map(hits.map((h) => [key(h.file, h.shape), h.n]));
  for (const h of hits) {
    const s = allowed.get(key(h.file, h.shape));
    if (s && s.count === h.n) continue;
    errors.push(
      `${h.file} holds ${h.n} ${h.shape} (security spine census, HARD RULE #22), ${s ? `${s.count} sanctioned` : 'none sanctioned'}. ` +
      'Read markup with `scanHtml` and CSS with `cssRefSpans` (lib/core/web-ref-readers.js), and ask lib/core/content-policy.js ' +
      'and media-sources.js instead of copying a list: a private reader is how the linter and the renderer drift apart. If it ' +
      'is provably not a security reader, add or change its SANCTIONED_SPINE_READERS entry in tools/check-ownership.js with the reason.',
    );
  }
  for (const s of sanctions) {
    if ((have.get(key(s.file, s.shape)) || 0) < s.count) {
      errors.push(`stale security-spine sanction in tools/check-ownership.js — ${s.file} holds ${have.get(key(s.file, s.shape)) || 0} ${s.shape}, ${s.count} sanctioned. Lower or remove the SANCTIONED_SPINE_READERS entry so the allowlist stays honest.`);
    }
  }
  return errors;
}

/** The census over the shipped tree: `[{ file, shape, n }]`. */
function spineCensusTree(root = ROOT) {
  const lists = spineLists();
  const hits = [];
  for (const dir of [path.join(root, 'lib'), path.join(root, 'docs', 'src')]) {
    for (const file of listSourceFiles(dir)) {
      const rel = path.relative(root, file).split(path.sep).join('/');
      if (SPINE_HOMES.has(rel) || /\.test\.|\.spec\.|generated|\.d\.ts$|\/e2e\/|\.min\./.test(rel)) continue;
      for (const [shape, n] of Object.entries(spineCensusHits(readCssSource(file), lists))) hits.push({ file: rel, shape, n });
    }
  }
  return hits;
}

function checkSecuritySpineCensus(errors, sanctions = SANCTIONED_SPINE_READERS, root = ROOT) {
  errors.push(...spineCensusFindings(spineCensusTree(root), sanctions));
}

// ══════════════════════════════════════════════════════════════════════════
// HARD RULE #32 — a test passes or fails on the code alone.
// ══════════════════════════════════════════════════════════════════════════
// A flaky test is one whose verdict depends on something the code does not control: the clock, the machine's load, the
// order things finish, a random draw, the network (engineering/decisions/2026-11-06-flaky-tests.md lists the ten shapes,
// F1 to F10). This census counts the three a parser can find in a committed test file:
//
//   fixed-sleep     F2  a hand-made sleep (`new Promise((r) => setTimeout(r, ANY))`), a call to a `sleep` / `delay` /
//                       `wait` / `pause` helper, and `waitForTimeout(…)` OUTSIDE docs/e2e. Inside docs/e2e every
//                       `waitForTimeout` is already held, one reason per sleep, by checkE2ESleeps / SANCTIONED_E2E_SLEEPS
//                       above (HARD RULE #15: one gate per fact), so this census does not count it twice.
//   clock-assert    F1  an assertion (`expect(…)`, `assert(…)`, `assert.x(…)`) whose arguments read a clock
//                       (`performance.now()`, `Date.now()`, `process.hrtime`) directly, or through a variable or a
//                       function the same file built from one: `const ratio = best(poisoned) / best(clean)` where
//                       `poisoned` times a call is caught. Also a timing a function returns under a key, read back
//                       by destructuring or off the call: `return { f, ms: performance.now() - t }`, then
//                       `const { ms } = timed(h)` or `timed(h).ms` (added 2026-11-28; the other keys stay clean).
//                       Also a timing the page measured itself: the `.duration` of a value built from
//                       `performance.getEntries*()`, a key copied from one (`({ ms: m.duration })`, then `worst.ms`), or
//                       a value that is one (`entries.map((e) => e.duration)`). An `expect`'s message argument is not read.
//   unseeded-random F5  `Math.random()`.
//   offset-geometry     (docs/e2e only) an element's `.offsetTop` / `.offsetLeft`. It is measured from the element's
//                       offsetParent, and in the Playground's preview frame that is `.lattice` (its `filter` makes it one),
//                       so the frame's 36 px of padding drops out and a slide reads a fifth of a slide too high (#3252,
//                       #3253). Place an element at `getBoundingClientRect()` plus the scroll. `visualViewport.offsetTop` is
//                       a different property, the visual viewport's own offset, and is not counted.
//   clock-resume        `<page>.clock.resume()`. After it, a frame born later replays the resume plus every real millisecond
//                       since, runs ahead of the main frame, and a later `clock.pauseAt()` throws "Cannot fast-forward to
//                       the past" (#3250). Advance a paused clock with `clock.runFor(ms)` instead.
//   tree-write          a test that writes, appends, makes a folder, copies, renames, links or deletes INSIDE the
//                       repository's own `lib/` or `examples/` (`fs.writeFileSync(path.join(ROOT, 'lib', …))`). Many tests
//                       walk those folders for every deck, so a file another test writes and deletes shows up in one walk's
//                       listing and is gone when it is read (#3238). Write to a `mkdtemp` folder under `os.tmpdir()`. The
//                       gate reads the destination argument (the second one for a copy, a rename or a link) and works out
//                       where it lands from a known base: the repository root (`ROOT`, `REPO_ROOT`, `process.cwd()`) or the
//                       file's own folder (`__dirname`, `import.meta.dirname`, `fileURLToPath(new URL('..', import.meta.url))`),
//                       through `path.join` / `path.resolve` (or a bare `join` / `resolve` from `path`), a template string
//                       or a `+`. A `..` counts against the file's real depth, so `path.join(__dirname, '..')` in
//                       test/unit/tools/ is test/unit, not the root. A tmpdir / mkdtemp folder, a deeper base
//                       (`ROOT/.scratch/…`) or a `let` is not a known base.
//   disabled-test   HARD RULE #33. A test switched off by a literal: `{ skip: true }`, `{ skip: 'why' }`, `test.skip('title', fn)`,
//                       `test.skip(true, 'why')`, a bare `test.fixme()`, `describe.skip`, `.todo`. Budget 0, never baselined; the one
//                       exemption is a comment block right above the call reading `// disabled: tried …; evidence <URL, file or
//                       #N>; re-enable when …`. A skip that
//                       depends on a value (`test.skip(browserName !== 'webkit', …)`, `{ skip: skipWithoutChrome(chrome) }`) is a
//                       scoped test and is not counted.
//   focused-test    HARD RULE #33. `.only` (or `{ only: true }`), which drops every other test in its file. Budget 0, no exemption.
//   scratch-git     #3805. A test file that runs `git init` or `git clone` (an argv to execFileSync / spawnSync / spawn, a
//                       shell string to execSync, or a local wrapper such as `const git = (...a) => execFileSync('git', a)`)
//                       and does not load test/helpers/scratch-git.js. Loading it drops a hook's GIT_DIR / GIT_WORK_TREE and
//                       caps git's upward search, which is what keeps a scratch repo off the real one. Budget 0, never
//                       baselined, and `// flaky-ok:` does not excuse it. Loading the helper is read from the syntax tree (an
//                       `import`, a `require` or `import()` of a path ending helpers/scratch-git), never from a comment.
//                       Not seen: a value before the subcommand (`git -C ${dir} init`), a shell chain (`cd x && git init`),
//                       `sh -c`, an argv built in a variable, a renamed import (`execFileSync as run`), `execa`, a wrapper
//                       that takes the argv as one array or a non-string first argument, a wrapper passed in or calling
//                       another, and a `git init` that runs before the file's `require` of the helper.
//
// PARSED with TypeScript, as checkE2ESleeps is, so a comment or a string never counts and a named duration
// (`setTimeout(r, SETTLE_MS)`) does. A line that is right as it is says so: `// flaky-ok: <why>` on the line (a deadline
// computed for a wait's timeout, a timing that is logged and never asserted). The reason is required.
//
// Each file's count is held EXACTLY to tools/flaky-test-baseline.json, the backlog the owner chose to ratchet down
// (2026-11-06): a new hit fails, a file new to the baseline fails, and so does a count the baseline overstates, so the
// list can only shrink. followups.d/3045-p1-flaky-test-audit.md drives it to empty.
//
// Known limits: a timing returned under a key is followed into an object destructuring (`const { ms } = timed(h)`) and a
// `.key` read off the call or a name bound to it, not into an array pattern, a nested pattern, `timed(h)['ms']` or a
// method's result (`o.timed().ms`); a timing is followed through a declaration's initializer (a name resolves to its nearest enclosing
// declaration), not through an assignment, a `.push` or a `.map`, nor into another module; a clock compared without a
// subtraction (`expect(performance.now()).toBeLessThan(start + 5)`) and `process.hrtime(start)` are not seen; a count
// cannot tell one sleep swapped for another in the same file; a file not yet committed is not read; a tree-write follows
// a path through a `const` (never a `let`, which may be reassigned to a temp folder) and through `path.join` /
// `path.resolve`, so a path built in a loop (`for (const [f] of …) writeFileSync(path.join(ROOT, f))`) or in a helper is
// not seen, and a function parameter named `ROOT` reads as the root; offset-geometry and clock-resume read a property
// access, so `el['offsetTop']`, `const { offsetTop } = el` and `const { clock } = page; clock.resume()` are not seen;
// and F3, F4, F6 to F9 are behavior, not spelling. Those are held by review.
const FLAKY_TEST_BASELINE_FILE = path.join(ROOT, 'tools', 'flaky-test-baseline.json');
const FLAKY_TEST_FILE = (rel) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel) || /^docs\/e2e\/.*\.[cm]?[jt]sx?$/.test(rel);
const FLAKY_TEST_SKIP = /(?:^|\/)(?:node_modules|dist|fixtures?)\//;
const FLAKY_OK = /\/\/\s*flaky-ok:\s*\S/;
const SLEEP_HELPERS = new Set(['sleep', 'delay', 'wait', 'pause']);
const FLAKY_TRIGGER = /\.\s*(?:skip|fixme|todo|only|fail)\s*\(|\b(?:skip|todo|only)['"]?\s*:|setTimeout|waitForTimeout|\b(?:sleep|delay|wait|pause)\(|Math\.random|performance\.now|Date\.now|hrtime|getEntries(?:ByType|ByName)?\s*\(|offset(?:Top|Left)|\.resume\s*\(|(?:write|append|copy)File|output(?:File|Json)|writeJson|\b(?:cpSync|cp|renameSync|rename|mkdirSync|mkdir|rmSync|rm|unlinkSync|unlink|symlinkSync|symlink|createWriteStream)\s*\(|['"`]git\b/;

/** The shape counts of one test file's source. `rel` decides whether `waitForTimeout` is this census's (outside docs/e2e). */
function flakyTestHits(text, rel = 'test/x.test.js') {
  const ts = require('typescript');
  const kind = /\.tsx$/.test(rel) ? ts.ScriptKind.TSX : /\.[cm]?ts$/.test(rel) ? ts.ScriptKind.TS : /\.jsx$/.test(rel) ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(rel, String(text), ts.ScriptTarget.Latest, true, kind);
  // The `flaky-ok` line, cut from TypeScript's own line starts: it also breaks lines at U+2028 and U+2029, so a
  // `split('\n')` index would read a line or two off after a string holding one, and ignore every mark below it.
  const starts = sf.getLineStarts();
  const okAt = (node) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
    return FLAKY_OK.test(sf.text.slice(starts[line], starts[line + 1] ?? sf.text.length));
  };
  const each = (node, fn) => { fn(node); node.forEachChild((c) => each(c, fn)); };
  const calleeName = (call) => {
    const e = call.expression;
    if (ts.isIdentifier(e)) return e.text;
    if (ts.isPropertyAccessExpression(e)) return e.name.text;
    return '';
  };
  const isClockRead = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const obj = node.expression.expression;
      const name = node.expression.name.text;
      if (ts.isIdentifier(obj) && ((obj.text === 'performance' && name === 'now') || (obj.text === 'Date' && name === 'now'))) return true;
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'process' && node.name.text === 'hrtime') return true;
    return false;
  };

  // The names this file builds from a clock: a variable whose initializer reads one, a function whose body reads one, and
  // anything initialized from those, to a fixpoint. A name resolves to its nearest enclosing declaration (block, function or
  // file), so a `const t = Date.now()` in one test does not taint a `t` in the next.
  const isScope = (n) => ts.isSourceFile(n) || ts.isBlock(n) || ts.isFunctionLike(n) || ts.isModuleBlock(n) || ts.isCaseBlock(n);
  const scopeOf = (n) => { let p = n.parent; while (p && !isScope(p)) p = p.parent; return p; };
  const declsIn = new Map(); // scope node -> Map(name -> init)
  const boundIn = new Map(); // scope node -> Map(name -> BindingElement), the timing census's alone
  const declare = (scope, name, init) => { if (!declsIn.has(scope)) declsIn.set(scope, new Map()); declsIn.get(scope).set(name, init); };
  each(sf, (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) declare(scopeOf(n), n.name.text, n.initializer);
    else if (ts.isFunctionDeclaration(n) && n.name && n.body) declare(scopeOf(n), n.name.text, n.body);
    // `const { f, ms } = timed(html)`: each name is its own binding, decided by its key (below).
    // Kept apart from `declsIn`, so every other shape's `resolve` reads such a name as unresolved, as before.
    else if (ts.isBindingElement(n) && ts.isIdentifier(n.name) && ts.isObjectBindingPattern(n.parent) && ts.isVariableDeclaration(n.parent.parent) && n.parent.parent.initializer) {
      const scope = scopeOf(n.parent.parent);
      if (!boundIn.has(scope)) boundIn.set(scope, new Map());
      boundIn.get(scope).set(n.name.text, n);
    }
  });
  const resolve = (id) => {
    for (let p = id.parent; p; p = p.parent) {
      const m = isScope(p) ? declsIn.get(p) : null;
      if (m?.has(id.text)) return m.get(id.text);
    }
    return null;
  };
  // `resolve`, plus the names a destructuring binds: the timing census follows a duration into `const { ms } = timed(h)`.
  const resolveTimed = (id) => {
    for (let p = id.parent; p; p = p.parent) {
      if (!isScope(p)) continue;
      if (declsIn.get(p)?.has(id.text)) return declsIn.get(p).get(id.text);
      if (boundIn.get(p)?.has(id.text)) return boundIn.get(p).get(id.text);
    }
    return null;
  };
  // Two sets, to a fixpoint. A STAMP reads a clock (`const start = performance.now()`). A DURATION subtracts one stamp from
  // another (`performance.now() - start`), or is built from one (`const ratio = best(poisoned) / best(clean)`, where
  // `poisoned` returns a duration). Only an assertion on a duration is a stopwatch; `Date.now() - 3_600_000` is a fixed
  // point in time to build test data from (F8, not F1) and is not counted.
  const stamps = new Set();
  const durations = new Set();
  const touches = (node, set, alsoClock) => {
    let hit = false;
    each(node, (c) => {
      if (hit) return;
      if (alsoClock && isClockRead(c)) hit = true;
      else if (ts.isIdentifier(c)) { const d = resolveTimed(c); if (d && set.has(d)) hit = true; }
    });
    return hit;
  };
  const isStamp = (node) => touches(node, stamps, true);
  // A duration handed back under a KEY: `const timed = (h) => { const t = performance.now(); …; return { f, ms:
  // performance.now() - t }; }`, then `const { ms } = timed(h)` or `timed(h).ms`. An object literal passes no duration on
  // as a whole (below), so the census follows the key: the keys a function returns a duration under, and the keys of the
  // value a call to it (or a name bound to one) holds. The stopwatch in slide-facts.test.js was this shape and the census
  // did not see it (2026-11-28).
  const unwrap = (e) => { while (e && (ts.isParenthesizedExpression(e) || ts.isAwaitExpression(e) || ts.isAsExpression?.(e) || ts.isNonNullExpression(e))) e = e.expression; return e; };
  const fnOfInit = (init) => (init && ts.isBlock(init) && ts.isFunctionLike(init.parent) ? init.parent : init && ts.isFunctionLike(unwrap(init)) ? unwrap(init) : null);
  const durationKey = (n) => (n && (ts.isIdentifier(n) || ts.isStringLiteral(n)) ? n.text : null);
  const returnedDurationKeys = (fn) => {
    const keys = new Set();
    const fromObject = (o) => {
      o = unwrap(o);
      if (!o || !ts.isObjectLiteralExpression(o)) return;
      for (const p of o.properties) {
        if (ts.isPropertyAssignment(p) && durationKey(p.name) && hasDuration(p.initializer)) keys.add(durationKey(p.name));
        else if (ts.isShorthandPropertyAssignment(p)) { const d = resolve(p.name); if (d && durations.has(d)) keys.add(p.name.text); }
      }
    };
    if (!fn.body) return keys;
    if (!ts.isBlock(fn.body)) { fromObject(fn.body); return keys; }
    const walk = (c) => {
      if (ts.isFunctionLike(c) && c !== fn) return;
      if (ts.isReturnStatement(c) && c.expression) fromObject(c.expression);
      c.forEachChild(walk);
    };
    fn.body.forEachChild(walk);
    return keys;
  };
  const NO_KEYS = new Set();
  const durationKeysOf = (expr, seen = new Set()) => {
    const e = unwrap(expr);
    if (!e || seen.has(e)) return NO_KEYS;
    seen.add(e);
    if (ts.isCallExpression(e) && ts.isIdentifier(e.expression)) {
      const fn = fnOfInit(resolve(e.expression));
      return fn ? returnedDurationKeys(fn) : NO_KEYS;
    }
    if (ts.isIdentifier(e)) { const d = resolve(e); return d && !ts.isBindingElement(d) && !fnOfInit(d) ? durationKeysOf(d, seen) : NO_KEYS; }
    return NO_KEYS;
  };
  const isKeyedDuration = (c) => ts.isPropertyAccessExpression(c) && durationKeysOf(c.expression).has(c.name.text);
  const isBoundDuration = (b) => durationKeysOf(b.parent.parent.initializer).has(durationKey(b.propertyName) ?? b.name.text);
  // An object or array literal does not pass a duration on (`return { settled, settledMs }` would taint every assertion on
  // `settled`), and a function is a duration only when it RETURNS one, not when it merely measures one inside.
  const hasDuration = (node) => {
    let hit = false;
    const walk = (c) => {
      if (hit || ts.isObjectLiteralExpression(c) || ts.isArrayLiteralExpression(c)) return;
      if (ts.isBinaryExpression(c) && c.operatorToken.kind === ts.SyntaxKind.MinusToken && isStamp(c.left) && isStamp(c.right)) { hit = true; return; }
      if (isKeyedDuration(c)) { hit = true; return; }
      if (ts.isIdentifier(c)) { const d = resolveTimed(c); if (d && durations.has(d)) { hit = true; return; } }
      if (ts.isFunctionLike(c) && c !== node) return; // a nested function's body is its own question
      c.forEachChild(walk);
    };
    walk(node);
    return hit;
  };
  const returnsDuration = (fn) => {
    const body = fn.body;
    if (!body) return false;
    if (!ts.isBlock(body)) return hasDuration(body);
    let hit = false;
    const walk = (c) => {
      if (hit || (ts.isFunctionLike(c) && c !== fn)) return;
      if (ts.isReturnStatement(c) && c.expression && hasDuration(c.expression)) { hit = true; return; }
      c.forEachChild(walk);
    };
    body.forEachChild(walk);
    return hit;
  };
  const isDuration = (init) => {
    if (ts.isBindingElement(init)) return isBoundDuration(init);
    const fn = ts.isBlock(init) && ts.isFunctionLike(init.parent) ? init.parent : ts.isFunctionLike(init) ? init : null;
    return fn ? returnsDuration(fn) : hasDuration(init);
  };
  const inits = [...declsIn.values(), ...boundIn.values()].flatMap((m) => [...m.values()]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const init of inits) {
      if (!stamps.has(init) && isStamp(init)) { stamps.add(init); grew = true; }
      if (!durations.has(init) && isDuration(init)) { durations.add(init); grew = true; }
    }
  }
  // A User Timing or Resource Timing entry is a timing the page measured itself: `performance.measure(...)` around a call,
  // read back with `performance.getEntriesByType('measure')`. The census follows a value built from a `getEntries*()`
  // call (to a fixpoint, as above) and counts an assertion that reads its `.duration`, or a key the file copied from a
  // `.duration` (`({ ms: m.duration })` then `worst.ms`). Its count, its names and its order are not timings, so
  // `expect(measures.length)` and `expect(kinds)` stay clean. The §4.3 budget in filo-undo.spec.ts was this shape, red on
  // WebKit's 1 ms clock, and the census did not see it (2026-11-16).
  const isEntriesRead = (c) => ts.isCallExpression(c) && ts.isPropertyAccessExpression(c.expression) && /^getEntries(?:ByType|ByName)?$/.test(c.expression.name.text);
  const durationKeys = new Set(['duration']);
  each(sf, (c) => {
    if (ts.isPropertyAssignment(c) && (ts.isIdentifier(c.name) || ts.isStringLiteral(c.name)) && ts.isPropertyAccessExpression(c.initializer) && c.initializer.name.text === 'duration') durationKeys.add(c.name.text);
  });
  const entryInits = new Set();
  const touchesEntries = (node) => {
    let hit = false;
    each(node, (c) => {
      if (hit) return;
      if (isEntriesRead(c)) hit = true;
      else if (ts.isIdentifier(c)) { const d = resolve(c); if (d && entryInits.has(d)) hit = true; }
    });
    return hit;
  };
  for (let grew = true; grew; ) {
    grew = false;
    for (const init of inits) if (!entryInits.has(init) && touchesEntries(init)) { entryInits.add(init); grew = true; }
  }
  // An entry reached as a callback's parameter: `m` in `getEntriesByType('measure').map((m) => m.duration)`, or in a
  // `.reduce` over a value built from one.
  const isEntryParam = (id) => {
    for (let p = id.parent; p; p = p.parent) {
      if (!ts.isFunctionLike(p) || !p.parameters?.some((q) => ts.isIdentifier(q.name) && q.name.text === id.text)) continue;
      const call = p.parent;
      return !!(call && ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression) && touchesEntries(call.expression.expression));
    }
    return false;
  };
  const isEntryDurationRead = (c) =>
    ts.isPropertyAccessExpression(c) && durationKeys.has(c.name.text) && (touchesEntries(c.expression) || (ts.isIdentifier(c.expression) && isEntryParam(c.expression)));
  // A VALUE that is an entry's duration, followed to a fixpoint: `const ms = await page.evaluate(() =>
  // getEntriesByName('x')[0].duration)`, `const ds = entries.map((e) => e.duration)`. An object literal does not pass it on,
  // so the record `({ name: m.name, ms: m.duration })` taints only its `ms` (above), never `measures.length`.
  const entryDurations = new Set();
  const holdsEntryDuration = (node) => {
    let hit = false;
    const walk = (c) => {
      if (hit || ts.isObjectLiteralExpression(c)) return;
      if (isEntryDurationRead(c)) { hit = true; return; }
      if (ts.isIdentifier(c)) { const d = resolve(c); if (d && entryDurations.has(d)) { hit = true; return; } }
      c.forEachChild(walk);
    };
    walk(node);
    return hit;
  };
  for (let grew = true; grew; ) {
    grew = false;
    for (const init of inits) if (!entryDurations.has(init) && holdsEntryDuration(init)) { entryDurations.add(init); grew = true; }
  }
  const readsEntryDuration = (node) => {
    let hit = false;
    each(node, (c) => {
      if (hit) return;
      if (isEntryDurationRead(c)) hit = true;
      else if (ts.isIdentifier(c)) { const d = resolve(c); if (d && entryDurations.has(d)) hit = true; }
    });
    return hit;
  };
  const touchesClock = (node) => hasDuration(node) || readsEntryDuration(node);

  const out = {};
  const add = (shape, node) => { if (!okAt(node)) out[shape] = (out[shape] || 0) + 1; };
  const inE2E = rel.startsWith('docs/e2e/');
  each(sf, (n) => {
    if (!ts.isCallExpression(n)) return;
    const name = calleeName(n);
    if (name === 'random' && ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === 'Math') add('unseeded-random', n);
    else if (name === 'waitForTimeout') { if (!inE2E) add('fixed-sleep', n); }
    else if (name === 'setTimeout' && ts.isIdentifier(n.expression) && n.arguments.length >= 2) {
      // a hand-made sleep: setTimeout that only resolves the `new Promise` it sits in, `setTimeout(r, MS)` or
      // `setTimeout(() => r(), MS)`. A callback that does more (`() => r('HUNG')` in a Promise.race, a mock's reply after a
      // simulated latency) is a hang guard or a stub, not a wait-then-check.
      const cb = n.arguments[0];
      const bareResolve = ts.isIdentifier(cb) || ((ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) && !ts.isBlock(cb.body) && ts.isCallExpression(cb.body) && ts.isIdentifier(cb.body.expression) && cb.body.arguments.length === 0);
      if (!bareResolve) return;
      let p = n.parent;
      for (let i = 0; p && i < 4 && !ts.isNewExpression(p); i++) p = p.parent;
      if (p && ts.isNewExpression(p) && ts.isIdentifier(p.expression) && p.expression.text === 'Promise') add('fixed-sleep', n);
    } else if (SLEEP_HELPERS.has(name) && ts.isIdentifier(n.expression) && n.arguments.length === 1 && !ts.isFunctionLike(n.arguments[0])) add('fixed-sleep', n);
    else if ((name === 'expect' && ts.isIdentifier(n.expression)) || (ts.isIdentifier(n.expression) && n.expression.text === 'assert') || (ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === 'assert')) {
      // `expect(value, message)`: the message is what a failure prints, not what is asserted, so a timing interpolated
      // into it ("worst ${ms} ms") does not make a count assertion a stopwatch.
      const asserted = name === 'expect' ? n.arguments.slice(0, 1) : n.arguments;
      if (asserted.some((a) => touchesClock(a))) add('clock-assert', n);
    }
  });

  // HARD RULE #33: a test is never switched off without a load-bearing reason, and never focused. These shapes are counted
  // with their own adder: a `// flaky-ok:` mark (a #32 exemption for a timing line) does not excuse them.
  //   disabled-test  switched off on every machine by a literal: `{ skip: true }`, `{ skip: 'why' }`, `test.skip('title', fn)`,
  //                  `test.todo('later')`, Playwright's `test.skip(true, 'why')` and `test.fail()`, a bare `test.fixme()`. The one
  //                  exemption is the comment block right above the statement, in order: `// disabled: tried …; evidence <a URL,
  //                  a file or #N>; re-enable when …`. The gate reads the literal; a condition moved into the first argument
  //                  (`test.skip(!tool, …)`) is a scoped test, and whether its condition can fire in CI is env-skip's question.
  //   focused-test   `.only` or `{ only: true }`. No exemption.
  //   env-skip       (node tests, not docs/e2e) a skip whose value depends on the machine — `{ skip: !fs.existsSync(B) && 'not
  //                  built' }`, `return t.skip('no Chromium')` — that does not go through a helper which FAILS under CI
  //                  (`skipWithoutChrome`, `skipUnlessCI` in test/helpers/chrome.js). `node --test` reports a skip as a pass, so
  //                  a CI runner missing the tool turns the suite green. Exempt with `// ci-skip: <which CI job runs it, or why
  //                  CI never takes this branch>` right above the statement. Baselined, so the backlog can only shrink.
  const RUNNERS = /^(?:test|it|describe|suite|test\.describe(?:\.parallel|\.serial)?)$/;
  const SKIP_HELPERS = /^(?:skipWithoutChrome|skipUnlessCI)$/;
  const isLiteral = (a) => a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a) || ts.isTemplateExpression(a));
  const bump = (shape) => { out[shape] = (out[shape] || 0) + 1; };
  const notesAbove = (node) => {
    let st = node;
    while (st.parent && !ts.isSourceFile(st.parent) && !ts.isBlock(st.parent) && !ts.isModuleBlock(st.parent) && !ts.isCaseClause(st.parent) && !ts.isDefaultClause(st.parent)) st = st.parent;
    return (ts.getLeadingCommentRanges(sf.text, st.getFullStart()) || []).map((r) => sf.text.slice(r.pos, r.end)).join('\n');
  };
  // In order, and the evidence must point at something a reviewer can open: a URL, a file (trace.zip, a log) or #N.
  const REASON = /disabled:\s*tried\b[\s\S]+?\bevidence\b[^;]*?(?:https?:\/\/|\.(?:zip|log|txt|png|webm)\b|#\d+)[\s\S]*?\bre-?enable when\b\s*\S/i;
  const justified = (node) => REASON.test(notesAbove(node));
  const ciSkipOk = (node) => /\bci-skip:\s*\S/.test(notesAbove(node));
  const viaHelper = (v) => {
    if (!v) return false;
    if (ts.isCallExpression(v) && ts.isIdentifier(v.expression) && SKIP_HELPERS.test(v.expression.text)) return true;
    if (ts.isIdentifier(v)) { const d = resolve(v); return !!d && viaHelper(d); }
    if (ts.isParenthesizedExpression(v)) return viaHelper(v.expression);
    return false;
  };
  const isTrue = (v) => v && (v.kind === ts.SyntaxKind.TrueKeyword || (ts.isNumericLiteral(v) && Number(v.text) !== 0) || (ts.isPrefixUnaryExpression(v) && v.operator === ts.SyntaxKind.ExclamationToken && ts.isNumericLiteral(v.operand) && Number(v.operand.text) === 0));
  const isFalse = (v) => v && (v.kind === ts.SyntaxKind.FalseKeyword || v.kind === ts.SyntaxKind.NullKeyword || v.kind === ts.SyntaxKind.UndefinedKeyword || (ts.isIdentifier(v) && v.text === 'undefined') || ((ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v)) && v.text === ''));
  const keyName = (p) => (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : '');
  each(sf, (n) => {
    if (!ts.isCallExpression(n)) return;
    const e = n.expression;
    if (ts.isPropertyAccessExpression(e) && RUNNERS.test(e.expression.getText(sf))) {
      const m = e.name.text;
      if (m === 'only') { bump('focused-test'); return; }
      if (!/^(?:skip|fixme|todo|fail)$/.test(m)) return;
      const [a0, a1] = n.arguments;
      // On every machine: no argument, a true first argument, a title (`test.todo('later')`, `test.skip('title', fn)`), or a
      // title held in a name followed by the test body. Playwright's conditional form, `test.skip(cond, 'why')`, is a
      // scoped test: its second argument is a string, never a function.
      const always = !a0 || isTrue(a0) || isLiteral(a0) || (a1 && ts.isFunctionLike(a1));
      if (always && !justified(n)) bump('disabled-test');
    } else if (ts.isIdentifier(e) && RUNNERS.test(e.text)) {
      for (const a of n.arguments) {
        if (!ts.isObjectLiteralExpression(a)) continue;
        for (const p of a.properties) {
          if (!ts.isPropertyAssignment(p)) continue;
          const k = keyName(p);
          const v = p.initializer;
          const literal = isTrue(v) || ((ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v)) && v.text !== '');
          if (k === 'only' && literal) bump('focused-test');
          else if ((k === 'skip' || k === 'todo') && literal) { if (!justified(n)) bump('disabled-test'); }
          else if ((k === 'skip' || k === 'todo') && !inE2E && !isFalse(v) && !viaHelper(v) && !ciSkipOk(n)) bump('env-skip');
        }
      }
    } else if (!inE2E && ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && !RUNNERS.test(e.expression.text) && /^(?:skip|todo)$/.test(e.name.text)) {
      // node's test context: `t.skip('reason')`, `return ctx.skip(why)`. Inside a test body, it is decided at run time, so
      // only a helper-built reason (`const why = skipUnlessCI(…); if (why) return t.skip(why)`) or a ci-skip note passes.
      // Only the test's own context: the first parameter of the nearest function passed to test()/it()/describe().
      let f = n.parent;
      while (f && !ts.isFunctionLike(f)) f = f.parent;
      const p0 = f?.parameters?.[0];
      const isCtx = p0 && ts.isIdentifier(p0.name) && p0.name.text === e.expression.text && f.parent && ts.isCallExpression(f.parent) && ts.isIdentifier(f.parent.expression) && RUNNERS.test(f.parent.expression.text);
      if (isCtx && !viaHelper(n.arguments[0]) && !ciSkipOk(n)) bump('env-skip');
    }
  });

  // offset-geometry, clock-resume and tree-write: traps the testing guide's gotchas name (engineering/testing.md Part 3).
  // Each is a #32 shape, so a `// flaky-ok: <why>` on the line excuses it, through `add`.
  const constInit = (id) => {
    const init = resolve(id);
    const d = init && init.parent;
    return d && ts.isVariableDeclaration(d) && d.initializer === init && d.parent && (d.parent.flags & ts.NodeFlags.Const) ? init : null;
  };
  const strText = (e) => (e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) ? e.text : null);
  // `path.join` / `path.resolve`, or a bare `join` / `resolve` when the file imports it from `path` / `node:path`.
  const bareFromPath = /\b(?:join|resolve)\b[^;]*?(?:from\s*['"](?:node:)?path['"]|require\(\s*['"](?:node:)?path['"]\s*\))/.test(sf.text);
  const isPathCall = (e) => {
    if (!ts.isCallExpression(e)) return false;
    const c = e.expression;
    if (ts.isPropertyAccessExpression(c)) return /^(?:join|resolve)$/.test(c.name.text) && ts.isIdentifier(c.expression) && c.expression.text === 'path';
    return bareFromPath && ts.isIdentifier(c) && /^(?:join|resolve)$/.test(c.text) && !resolve(c);
  };
  const isCall = (e, obj, name) => ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && e.expression.name.text === name && (!obj || (ts.isIdentifier(e.expression.expression) && e.expression.expression.text === obj));
  const ROOT_NAMES = /^(?:ROOT|REPO|REPO_ROOT|repoRoot)$/;
  const here = path.posix.dirname(rel.split(path.sep).join('/'));
  // A path expression, evaluated to a path relative to the repository root: `{ p, partial }`, where `partial` means the
  // rest of the path is not known (a name built at run time), or null when the base is not the repository at all (a
  // tmpdir or mkdtemp folder, a `let`, a parameter's value). The base is the root itself (a root name, `process.cwd()`)
  // or this file's own folder (`__dirname`, `import.meta.dirname`, `fileURLToPath(new URL('..', import.meta.url))`), so
  // `path.join(__dirname, '..')` is measured against the file's real depth, not taken as the root.
  const evalPath = (e, depth = 0) => {
    if (!e || depth > 8) return null;
    if (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression?.(e)) return evalPath(e.expression, depth + 1);
    const lit = strText(e);
    if (lit !== null) return { p: lit, partial: false };
    if (ts.isIdentifier(e)) {
      if (e.text === '__dirname' && !resolve(e)) return { p: here, partial: false };
      const init = constInit(e);
      if (init) return evalPath(init, depth + 1);
      return ROOT_NAMES.test(e.text) && !resolve(e) ? { p: '', partial: false } : null;
    }
    if (ts.isPropertyAccessExpression(e) && /^import\.meta\.dirname$/.test(e.getText(sf))) return { p: here, partial: false };
    if (isCall(e, 'process', 'cwd')) return { p: '', partial: false };
    if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'fileURLToPath') {
      const u = e.arguments[0];
      if (u && /^import\.meta\.url$/.test(u.getText(sf))) return { p: path.posix.join(here, path.posix.basename(rel)), partial: false };
      if (u && ts.isNewExpression(u) && u.arguments?.length === 2 && /^import\.meta\.url$/.test(u.arguments[1].getText(sf))) {
        const t = strText(u.arguments[0]);
        return t === null ? null : { p: path.posix.join(here, t), partial: false };
      }
      return null;
    }
    if (isCall(e, 'path', 'dirname')) { const b = evalPath(e.arguments[0], depth + 1); return b && !b.partial ? { p: path.posix.dirname(b.p), partial: false } : null; }
    const join = (base, parts) => {
      let p = base.p;
      for (const a of parts) {
        const t = strText(a) ?? (ts.isIdentifier(a) ? strText(constInit(a)) : null);
        if (t === null) return { p, partial: true };
        p = p === '' ? t : `${p}/${t}`;
      }
      return { p, partial: base.partial };
    };
    if (isPathCall(e)) {
      const [b, ...rest] = e.arguments;
      const base = evalPath(b, depth + 1);
      return base && !base.partial ? join(base, rest) : base;
    }
    if (ts.isTemplateExpression(e) && e.head.text === '' && e.templateSpans.length) {
      const base = evalPath(e.templateSpans[0].expression, depth + 1);
      if (!base || base.partial) return base;
      const tail = e.templateSpans[0].literal.text;
      return { p: base.p + tail, partial: e.templateSpans.length > 1 };
    }
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const base = evalPath(e.left, depth + 1);
      if (!base || base.partial) return base;
      const t = strText(e.right);
      return t === null ? { p: base.p, partial: true } : { p: base.p + t, partial: false };
    }
    return null;
  };
  const TREE = /^(?:lib|examples)(?:\/|$)/;
  // Whether a path expression lands in the repository's own lib/ or examples/. A partial path counts only when its known
  // part already sits inside one of them (`path.join(ROOT, 'lib', name)`).
  const intoTree = (e) => {
    const r = evalPath(e);
    if (!r) return false;
    const norm = path.posix.normalize(r.p.replace(/\/+$/, '') || '.');
    if (norm.startsWith('..') || norm.startsWith('/')) return false;
    return TREE.test(norm) && (!r.partial || norm.includes('/') || /^(?:lib|examples)$/.test(norm));
  };
  // `window.visualViewport.offsetTop`, directly or through a `const vv = window.visualViewport`, is the visual viewport's
  // own offset, not an element's.
  const isViewport = (e) => {
    const strip = (x) => (ts.isNonNullExpression(x) || ts.isParenthesizedExpression(x) ? strip(x.expression) : x);
    const x = strip(e);
    if (ts.isPropertyAccessExpression(x) && x.name.text === 'visualViewport') return true;
    if (ts.isIdentifier(x) && x.text === 'visualViewport' && !resolve(x)) return true;
    const init = ts.isIdentifier(x) ? constInit(x) : null;
    return !!init && isViewport(init);
  };
  const WRITE_ARG0 = /^(?:writeFileSync|writeFile|appendFileSync|appendFile|mkdirSync|mkdir|rmSync|rm|unlinkSync|unlink|createWriteStream|outputFileSync|outputFile|outputJsonSync|outputJson|writeJsonSync|writeJson)$/;
  const WRITE_ARG1 = /^(?:copyFileSync|copyFile|cpSync|cp|renameSync|rename|symlinkSync|symlink)$/;
  each(sf, (n) => {
    if (inE2E && ts.isPropertyAccessExpression(n) && /^offset(?:Top|Left)$/.test(n.name.text) && !isViewport(n.expression)) add('offset-geometry', n);
    if (!ts.isCallExpression(n)) return;
    const e = n.expression;
    if (ts.isPropertyAccessExpression(e) && e.name.text === 'resume' && ts.isPropertyAccessExpression(e.expression) && e.expression.name.text === 'clock') { add('clock-resume', n); return; }
    const name = calleeName(n);
    const dest = WRITE_ARG0.test(name) ? n.arguments[0] : WRITE_ARG1.test(name) ? n.arguments[1] : null;
    if (dest && intoTree(dest)) add('tree-write', n);
  });

  // scratch-git (#3805): a test that runs `git init` or `git clone` and does not load test/helpers/scratch-git.js.
  // Under a hook, `git rebase --exec` or a linked worktree, the test inherits GIT_DIR and GIT_WORK_TREE, and a scratch
  // repo built with the inherited environment stages, commits to and reconfigures the repo they name. Loading the helper
  // is what makes any init safe: it drops those variables and caps git's upward search at the temp folder. Counted with
  // `bump`, so `// flaky-ok:` does not excuse it; budget 0, never baselined.
  // The exemption reads the syntax tree, so a comment or a string that names the helper does not count: an `import` (with
  // or without bindings) or a `require` / `import()` call whose module path ends in helpers/scratch-git.
  const HELPER = /(?:^|\/)helpers\/scratch-git(?:\.js)?$/;
  let loadsHelper = false;
  each(sf, (n) => {
    if (loadsHelper) return;
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && HELPER.test(n.moduleSpecifier.text)) loadsHelper = true;
    else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require')) && HELPER.test(strText(n.arguments[0]) || '')) loadsHelper = true;
  });
  if (!loadsHelper) {
    const GIT_SPAWN = /^(?:execFileSync|execFile|spawnSync|spawn)$/;
    const OPT_WITH_VALUE = /^(?:-C|-c|--git-dir|--work-tree|--namespace)$/;
    // git's subcommand in an argv list, past the global options; `spread` when a wrapper's own arguments come first.
    const subcommand = (elems) => {
      for (let i = 0; i < elems.length; i++) {
        const el = elems[i];
        if (ts.isSpreadElement(el)) return { spread: el.expression };
        const t = strText(el);
        if (t == null) return null;
        if (OPT_WITH_VALUE.test(t)) { i++; continue; }
        if (!t.startsWith('-')) return { name: t };
      }
      return null;
    };
    const isGitSpawn = (n) => ts.isCallExpression(n) && GIT_SPAWN.test(calleeName(n)) && strText(n.arguments[0]) === 'git';
    const isInit = (sub) => !!sub && /^(?:init|clone)$/.test(sub.name || '');
    // `execSync` / `exec` running a shell string; never `RegExp.prototype.exec` (`/re/.exec(s)`).
    const isShell = (n) => {
      const e = n.expression;
      if (ts.isIdentifier(e)) return /^(?:execSync|exec)$/.test(e.text);
      if (!ts.isPropertyAccessExpression(e) || !/^(?:execSync|exec)$/.test(e.name.text)) return false;
      const o = e.expression;
      if (ts.isIdentifier(o)) return /^(?:child_process|cp|childProcess)$/.test(o.text);
      // `require('node:child_process').execSync(…)`
      return ts.isCallExpression(o) && ts.isIdentifier(o.expression) && o.expression.text === 'require' && /^(?:node:)?child_process$/.test(strText(o.arguments[0]) || '');
    };
    // The text a shell string starts with: a literal, a template's head before its first value, or the left-most
    // literal of a `+` chain. `git init ${dir}` reads as `git init `; `git -C ${dir} init` stays unseen.
    const leadText = (e) => {
      if (!e) return null;
      if (ts.isTemplateExpression(e)) return e.head.text;
      if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) return leadText(e.left);
      if (ts.isParenthesizedExpression(e)) return leadText(e.expression);
      return strText(e);
    };
    // A wrapper: a function that spawns git with its own parameters as the argv (`(...a) => execFileSync('git', a)`, or
    // `['-C', dir, ...args]`), so `git('init')` through it is a bare init too.
    const wrappers = new Set();
    each(sf, (fn) => {
      if (!(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn)) || !fn.body) return;
      const params = new Set(fn.parameters.filter((p) => ts.isIdentifier(p.name)).map((p) => p.name.text));
      if (!params.size) return;
      each(fn.body, (n) => {
        if (!isGitSpawn(n)) return;
        const a = n.arguments[1];
        const sub = a && ts.isArrayLiteralExpression(a) ? subcommand(a.elements) : null;
        const passed = a && ts.isIdentifier(a) ? a : sub?.spread && ts.isIdentifier(sub.spread) ? sub.spread : null;
        if (passed && params.has(passed.text)) wrappers.add(fn);
      });
    });
    const isWrapper = (callee) => {
      const init = ts.isIdentifier(callee) ? resolve(callee) : null;
      return !!init && (wrappers.has(init) || wrappers.has(init.parent));
    };
    each(sf, (n) => {
      if (!ts.isCallExpression(n)) return;
      let hit = false;
      if (isGitSpawn(n)) {
        const a = n.arguments[1];
        hit = !!a && ts.isArrayLiteralExpression(a) && isInit(subcommand(a.elements));
      } else if (isShell(n)) {
        const t = leadText(n.arguments[0]);
        hit = t != null && /^\s*git\s+(?:(?:-[Cc]\s+\S+|--(?:git-dir|work-tree)(?:=|\s+)\S+)\s+)*(?:init|clone)\b/.test(t);
      } else if (isWrapper(n.expression)) {
        hit = isInit(subcommand(n.arguments));
      }
      if (hit) bump('scratch-git');
    });
  }
  return out;
}

/** Every committed test file under `root` with a flaky shape: { 'path': { shape: n } }. Throws when git cannot list the tree. */
function flakyTestTree(root = ROOT) {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean);
  const tree = {};
  for (const rel of files) {
    if (!FLAKY_TEST_FILE(rel) || FLAKY_TEST_SKIP.test(rel)) continue;
    let text;
    try {
      text = fs.readFileSync(path.join(root, rel), 'utf8');
    } catch {
      continue;
    }
    if (!FLAKY_TRIGGER.test(text)) continue; // nothing to count, so nothing to parse
    const hits = flakyTestHits(text, rel);
    if (Object.keys(hits).length) tree[rel] = hits;
  }
  return tree;
}

/** The census's verdict: each count held exactly to the baseline. */
function flakyTestFindings(tree, baseline) {
  const errors = [];
  const files = new Set([...Object.keys(tree), ...Object.keys(baseline)]);
  for (const file of [...files].sort()) {
    const got = tree[file] || {};
    const want = baseline[file] || {};
    for (const shape of new Set([...Object.keys(got), ...Object.keys(want)])) {
      const g = got[shape] || 0;
      const w = want[shape] || 0;
      if (shape === 'scratch-git') {
        // Budget 0, never baselined (owner, 2026-12-04, "scratch gate yes"): #3805 moved every scratch repo onto the helper.
        if (w) errors.push(`tools/flaky-test-baseline.json lists ${w} scratch-git for ${file}; that shape is never baselined. Delete the entry.`);
        if (g) {
          errors.push(
            `scratch git repo in ${file}: ${g} \`git init\` / \`git clone\` without test/helpers/scratch-git.js — under a hook's ` +
            `GIT_DIR it stages, commits to and reconfigures the real repo (#3805). Build the repo with scratchRepo(prefix, { t }) ` +
            `from test/helpers/scratch-git.js, or require the helper before a git call that builds one ` +
            `(engineering/testing.md, "A scratch git repo that stages the real one").`,
          );
        }
        continue;
      }
      if (shape === 'disabled-test' || shape === 'focused-test') {
        // Budget 0, never baselined: a backlog of switched-off tests is exactly what HARD RULE #33 forbids.
        if (w) errors.push(`tools/flaky-test-baseline.json lists ${w} ${shape} for ${file}; that shape is never baselined (HARD RULE #33). Delete the entry.`);
        if (g && shape === 'focused-test') {
          errors.push(`focused test in ${file}: ${g} \`.only\` (HARD RULE #33) — Playwright drops every other test in its file, and node runs it alone under --test-only. Remove the \`.only\`.`);
        } else if (g) {
          errors.push(
            `disabled test in ${file}: ${g} switched off with no load-bearing reason (HARD RULE #33) — fix the failure at its root ` +
            `instead. Disabling is the last resort for a cause that could not be found, and the comment block right above the ` +
            `call must read \`// disabled: tried <what you tried>; evidence <a run URL, a trace file or #N>; re-enable when <condition>\`. A ` +
            `missing browser or tool is installed, not skipped: use skipWithoutChrome (test/helpers/chrome.js), which fails in CI.`,
          );
        }
        continue;
      }
      if (g > w) {
        errors.push(
          `flaky test shape in ${file}: ${g} ${shape} where the baseline allows ${w} (HARD RULE #32) — a test passes or fails on ` +
          `the code alone. Wait for a signal, not a duration; assert on work done, not milliseconds; seed the randomness ` +
          `(engineering/decisions/2026-11-06-flaky-tests.md). A line that is right as it is carries // flaky-ok: <why>; raise ` +
          `tools/flaky-test-baseline.json only with the reason in the PR.`,
        );
      } else if (g < w) {
        errors.push(`stale flaky-test baseline: ${file} holds ${g} ${shape}, the baseline says ${w}. Lower it in tools/flaky-test-baseline.json so the backlog stays honest.`);
      }
    }
  }
  return errors;
}

/**
 * HARD RULE #34: Playwright never retries. A retry turns a flaky test into a pass nobody sees, so `retries` in
 * docs/playwright.config.ts must be the literal 0 (not `isCI ? 1 : 0`). A `--retries` flag on the command line is
 * reviewed in the workflow; this holds the default every run inherits.
 */
function playwrightRetriesFindings(text, rel = 'docs/playwright.config.ts', { optional = false } = {}) {
  const ts = require('typescript');
  const sf = ts.createSourceFile(rel, String(text), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = [];
  const each = (n) => {
    if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && n.name.text === 'retries') found.push(n.initializer);
    n.forEachChild(each);
  };
  each(sf);
  if (!found.length && optional) return [];
  if (!found.length) return [`${rel} sets no \`retries\`; Playwright's default is 0 today, but state \`retries: 0\` so the rule is visible (HARD RULE #34).`];
  return found
    .filter((v) => !(ts.isNumericLiteral(v) && Number(v.text) === 0))
    .map((v) => `${rel}: \`retries: ${v.getText(sf)}\` — Playwright must never retry (HARD RULE #34): a retry turns a flaky test into a pass nobody sees. Set it to 0 and fix the flake at its cause (#33).`);
}

function checkPlaywrightRetries(errors, file = path.join(ROOT, 'docs', 'playwright.config.ts')) {
  let text;
  try {
    text = readCssSource(file);
  } catch (e) {
    errors.push(`could not read ${path.relative(ROOT, file)} (${e.message}) to check its retries (HARD RULE #34).`);
    return;
  }
  errors.push(...playwrightRetriesFindings(text, path.relative(ROOT, file)));
  // A spec can override it: `test.describe.configure({ retries: 2 })`. Every docs/e2e file is held to 0 too.
  const e2e = path.join(path.dirname(file), 'e2e');
  let names = [];
  try {
    // Recursive: docs/e2e/journeys/ and docs/e2e/scenarios/ hold specs too.
    names = fs.readdirSync(e2e, { recursive: true }).map(String).filter((n) => /\.[cm]?[jt]s$/.test(n) && !/(?:^|[\\/])node_modules[\\/]/.test(n));
  } catch {
    return;
  }
  for (const n of names) {
    const src = fs.readFileSync(path.join(e2e, n), 'utf8');
    if (!/\bretries\b/.test(src)) continue;
    errors.push(...playwrightRetriesFindings(src, path.relative(ROOT, path.join(e2e, n)), { optional: true }));
  }
}

// ── Key-shaped literals: no committed file carries a string shaped like a real API key ──
// A secret scanner reads source, not intent: `'<provider prefix><long run of key characters>'` is flagged whether the key
// is live or a throwaway test value, and an alert raised on a public repo's history stays open until a human resolves it.
// So a test fixture builds its fake key at run time from two strings (`fakeKey(prefix, body)`, docs/src/test/fake-key.ts),
// and this gate holds every committed text file to zero literals of the shape (engineering/testing.md §Test data).
// Budget 0, no allowlist: a real key is never committed either, and a fake one never needs to be one literal.
// "Long" means 20 or more key characters after the prefix (AKIA: exactly 16 upper-case letters or digits); a shorter
// placeholder such as `sk-or-v1-…` or a 12-character test body passes. Known limits: it reads the prefixes below and
// nothing else (a provider with no fixed prefix passes), and a key split across two literals passes by design: that is the fix.
const KEY_SHAPED_LITERAL = /(?<![A-Za-z0-9_])(?:(?:sk-ant-|sk-or-v1-|sk-proj-|gh[pousr]_|github_pat_|AIza|AQ\.|xox[abposr]-)[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}(?![0-9A-Z]))/g;

/** The key-shaped literals in one file's text: [{ line, prefix }]. The match itself is never returned, so a real key never reaches a log. */
function keyShapedLiterals(text) {
  const found = [];
  const src = String(text);
  for (const m of src.matchAll(KEY_SHAPED_LITERAL)) {
    const prefix = /^(?:sk-ant-|sk-or-v1-|sk-proj-|gh[pousr]_|github_pat_|AIza|AQ\.|xox[abposr]-|AKIA)/.exec(m[0])[0];
    found.push({ line: src.slice(0, m.index).split('\n').length, prefix });
  }
  return found;
}

function checkKeyShapedLiterals(errors, root = ROOT) {
  // `git grep` (tracked text files only, binaries skipped) names the candidates by prefix in ~0.1 s; the exact
  // shape is then matched here, so no grep flavor (-P is not built into every git) decides the verdict.
  let files;
  try {
    files = execFileSync('git', ['grep', '--no-color', '-lIzE', 'sk-ant-|sk-or-v1-|sk-proj-|gh[pousr]_|github_pat_|AIza|AQ\\.|xox[abposr]-|AKIA'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).split('\0').filter(Boolean);
  } catch (e) {
    if (e.status === 1) return; // git grep exits 1 when nothing matches
    errors.push(`the key-shaped-literal check could not search the committed files (${String(e.message).split('\n')[0]}). It needs git.`);
    return;
  }
  for (const rel of files) {
    let text;
    try {
      text = fs.readFileSync(path.join(root, rel), 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') continue; // tracked, but deleted in the working tree
      errors.push(`the key-shaped-literal check could not read ${rel} (${e.code || e.message}); it fails closed rather than skip a candidate.`);
      continue;
    }
    for (const { line, prefix } of keyShapedLiterals(text)) {
      errors.push(
        `${rel}:${line}: a literal shaped like an API key (\`${prefix}…\` and a long run of key characters). A secret scanner flags the ` +
        `shape whether or not the key is real. Build a test key at run time, e.g. fakeKey('${prefix}', '<body>') from docs/src/test/fake-key.ts ` +
        `(engineering/testing.md §Test data). If it is a real key, revoke it first: it is already in history.`,
      );
    }
  }
}

function checkFlakyTests(errors, root = ROOT, baselineFile = FLAKY_TEST_BASELINE_FILE) {
  let baseline;
  try {
    baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8')).files || {};
  } catch (e) {
    errors.push(`flaky-test baseline ${path.relative(ROOT, baselineFile)} could not be read (${e.message}) (HARD RULE #32).`);
    return;
  }
  let tree;
  try {
    tree = flakyTestTree(root);
  } catch (e) {
    // Fail closed, and say why: an empty tree would read as "every entry is stale", and following that advice empties the baseline.
    errors.push(`the flaky-test census could not list the committed test files (${String(e.message).split('\n')[0]}) (HARD RULE #32). It needs git; do not edit the baseline to match.`);
    return;
  }
  errors.push(...flakyTestFindings(tree, baseline));
}

// ── Regex census: every regex literal in lib/** has a complexity verdict (HARD RULE #32, owner D1 on #3092) ──
// A regex that backtracks super-linearly hangs on a hostile input, and the only test that catches it without the checker is a
// wall-clock bound: an F4 test by design (engineering/decisions/2026-11-06-flaky-tests.md). So the verdict comes from the
// automaton instead: `recheck` (exact pin, tools/recheck/, its own folder so the root `npm ci` does not carry it) decides
// each pattern's complexity, and tools/regex-census.json keeps the answer keyed on the literal's text (`/source/flags`), so
// only a new or changed literal is ever checked again. This gate needs no recheck: it parses lib/** with TypeScript and holds
//   1. every literal to a verdict in the table (a new literal fails until `npm run regex:census -- --write` decides it), and
//      every verdict to a literal (a stale one fails);
//   2. each file's count of literals whose verdict is not `safe` EXACTLY to the table's `backlog`, so the backlog only
//      shrinks: a copied slow pattern fails even though its verdict is cached, and a drained one must lower the count.
// A literal that is slow in principle but right as it is (its input is bounded by construction) says so on its line:
// `// regex-ok: <why>` in a comment (not a string), the reason required. tools/regex-census.js writes the table; it
// refuses a new literal recheck does not call linear, and a raised backlog.
// Known limits: only literals are read (a `new RegExp(string)` is not); a verdict typed by hand is trusted here, and
// `npm run regex:census -- --verify` re-decides every entry; a file that drops one slow literal and gains another keeps
// its count, so the gate passes it and only the writer stops the new one; vendored code (`/vendor/`) is out of scope.
const REGEX_CENSUS_FILE = path.join(ROOT, 'tools', 'regex-census.json');
const REGEX_CENSUS_SOURCE = (rel) => rel.startsWith('lib/') && /\.(?:[cm]?[jt]sx?)$/.test(rel) && !/\/vendor\//.test(rel) && !/\.d\.[cm]?ts$/.test(rel);
const REGEX_OK = /\/\/\s*regex-ok:\s*\S/;

/** The regex literals of one source file: [{ key: '/source/flags', line, ok }]. `ok` is a `// regex-ok: <why>` on its line. */
function regexLiterals(text, rel = 'lib/x.js') {
  const ts = require('typescript');
  const kind = /\.tsx$/.test(rel) ? ts.ScriptKind.TSX : /\.[cm]?ts$/.test(rel) ? ts.ScriptKind.TS : /\.jsx$/.test(rel) ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(rel, String(text), ts.ScriptTarget.Latest, true, kind);
  const starts = sf.getLineStarts();
  const lineText = (i) => sf.text.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : sf.text.length);
  const found = [];
  // Where text is data, not code: a `// regex-ok` inside a string, a template or a regex is not a comment.
  const quoted = [];
  const DATA = new Set([ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral, ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail, ts.SyntaxKind.RegularExpressionLiteral]);
  const walk = (n) => {
    if (DATA.has(n.kind)) quoted.push([n.getStart(sf), n.getEnd()]);
    if (n.kind === ts.SyntaxKind.RegularExpressionLiteral) found.push({ key: n.getText(sf), line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line });
    n.forEachChild(walk);
  };
  walk(sf);
  const okLine = (line) => {
    const m = REGEX_OK.exec(lineText(line));
    if (!m) return false;
    const at = starts[line] + m.index;
    return !quoted.some(([a, b]) => at >= a && at < b);
  };
  return found.map((f) => ({ key: f.key, line: f.line + 1, ok: okLine(f.line) }));
}

/** Every committed lib/** source file's regex literals: { 'lib/x.js': [{ key, line, ok }] }. Throws when git cannot list the tree. */
function regexLiteralTree(root = ROOT) {
  const files = execFileSync('git', ['ls-files', '-z', 'lib'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean);
  const tree = {};
  for (const rel of files) {
    if (!REGEX_CENSUS_SOURCE(rel)) continue;
    let text;
    try {
      text = fs.readFileSync(path.join(root, rel), 'utf8');
    } catch {
      continue;
    }
    if (!text.includes('/')) continue;
    const lits = regexLiterals(text, rel);
    if (lits.length) tree[rel] = lits;
  }
  return tree;
}

/** A verdict entry's verdict word: the table stores 'safe' / 'polynomial' / 'exponential' as a string, an undecided one as { verdict: 'unknown', why }. */
const regexVerdictOf = (v) => (typeof v === 'string' ? v : v?.verdict);

/** Each file's count of literals that are not `safe` and carry no `regex-ok`: { 'lib/x.js': n }, files with 0 left out. */
function regexBacklog(tree, verdicts) {
  const backlog = {};
  for (const [file, lits] of Object.entries(tree)) {
    const n = lits.filter((l) => !l.ok && verdicts[l.key] !== undefined && regexVerdictOf(verdicts[l.key]) !== 'safe').length;
    if (n) backlog[file] = n;
  }
  return backlog;
}

/** The census's verdict: every literal decided, every verdict live, each file's backlog held exactly. */
function regexCensusFindings(tree, table) {
  const errors = [];
  const verdicts = table.verdicts || {};
  const want = table.backlog || {};
  const live = new Set();
  const missing = [];
  for (const [file, lits] of Object.entries(tree)) {
    for (const l of lits) {
      live.add(l.key);
      if (verdicts[l.key] === undefined) missing.push(`${file}:${l.line} ${l.key}`);
      else {
        const v = verdicts[l.key];
        const word = regexVerdictOf(v);
        if (!['safe', 'polynomial', 'exponential', 'unknown'].includes(word)) errors.push(`tools/regex-census.json: the verdict for ${l.key} is ${JSON.stringify(v)}; it must be safe, polynomial, exponential or { "verdict": "unknown", "why": "<reason>" }.`);
        else if (word === 'unknown' && !(v && typeof v.why === 'string' && v.why.trim())) errors.push(`tools/regex-census.json: ${l.key} is undecided and carries no \`why\`. An undecidable pattern says why in writing.`);
      }
    }
  }
  if (missing.length) {
    errors.push(
      `${missing.length} regex literal(s) in lib/** have no complexity verdict in tools/regex-census.json (HARD RULE #32): ${missing.slice(0, 5).join('; ')}${missing.length > 5 ? '; …' : ''}. ` +
      'Run `npm ci --prefix tools/recheck && npm run regex:census -- --write`: recheck decides each new pattern, and the writer refuses a new one it does not call linear.',
    );
  }
  const stale = Object.keys(verdicts).filter((k) => !live.has(k));
  if (stale.length) errors.push(`stale regex verdicts: ${stale.length} entr${stale.length === 1 ? 'y names a literal' : 'ies name literals'} no longer in lib/** (${stale.slice(0, 3).join(' ')}${stale.length > 3 ? ' …' : ''}). Run \`npm run regex:census -- --write\` to drop them.`);
  if (missing.length) return errors; // the backlog is not meaningful until every literal is decided
  const got = regexBacklog(tree, verdicts);
  for (const file of [...new Set([...Object.keys(got), ...Object.keys(want)])].sort()) {
    const g = got[file] || 0;
    const w = want[file] || 0;
    if (g > w) {
      const slow = tree[file].filter((l) => !l.ok && regexVerdictOf(verdicts[l.key]) !== 'safe').map((l) => `:${l.line} ${l.key}`);
      errors.push(
        `slow regex in ${file}: ${g} literal(s) recheck does not call safe where the backlog allows ${w} (HARD RULE #32) — ${slow.slice(0, 3).join(', ')}${slow.length > 3 ? ', …' : ''}. ` +
        'A super-linear pattern hangs on a hostile input. Rewrite it so recheck calls it safe (anchor it, make the alternatives disjoint), or, when its input is bounded ' +
        'by construction, say so on its line with // regex-ok: <why>. Raise the backlog in tools/regex-census.json only with the reason in the PR.',
      );
    } else if (g < w) {
      errors.push(`stale regex backlog: ${file} holds ${g} slow literal(s), tools/regex-census.json says ${w}. Lower it (npm run regex:census -- --write) so the backlog stays honest.`);
    }
  }
  return errors;
}

function checkRegexCensus(errors, root = ROOT, tableFile = REGEX_CENSUS_FILE) {
  let table;
  try {
    table = JSON.parse(fs.readFileSync(tableFile, 'utf8'));
  } catch (e) {
    errors.push(`regex census ${path.relative(ROOT, tableFile)} could not be read (${e.message}) (HARD RULE #32).`);
    return;
  }
  let tree;
  try {
    tree = regexLiteralTree(root);
  } catch (e) {
    errors.push(`the regex census could not list the committed lib/** files (${String(e.message).split('\n')[0]}) (HARD RULE #32). It needs git; do not edit the table to match.`);
    return;
  }
  errors.push(...regexCensusFindings(tree, table));
}

// ── Media source rows: a census (media note §4.11, "A contributed source or provider row cannot widen trust") ──
// `lib/core/media-sources.js` SOURCES is the one table that says whether naming a picture reaches a stranger's
// server (`locality`) — `isRemoteRef`, the security predicate, is DERIVED from it. So a row that quietly says
// `local` is a hole in HARD RULE #22. Three checks, each failing the build:
//   1. every row is in SANCTIONED_MEDIA_SOURCES with the same `locality`, and every census entry still has its row
//      (a stale entry fails, like the other SANCTIONED_* lists). A new in-tree row is added here WITH its justification;
//   2. a row flagged `contributed` (a plugin's, once slice 2 lets one in) must declare `remote`: only in-tree rows may say `local`;
//   3. two rows may not claim one scheme (a plugin cannot take over `https:` or `sample:`).
const SANCTIONED_MEDIA_SOURCES = Object.freeze([
  { id: 'data', locality: 'local', why: 'The bytes are in the reference itself; nothing is requested.' },
  { id: 'relative', locality: 'local', why: 'Resolves inside the deck folder, or the page\'s own origin on a web base (the Studio and playground ship their own samples folder).' },
  { id: 'file', locality: 'remote', why: 'A typed file: address names the importer\'s disk or, on Windows, a network share (a credential leak). The CLI\'s own deck-folder references are built by resolveRelative and never typed as file:.' },
  { id: 'web', locality: 'remote', why: 'http(s) and protocol-relative: the request is a beacon that says who opened the file and when.' },
  { id: 'sample', locality: 'local', why: 'A file in Lattice\'s own flat sample-art folder, lib/samples/; the name grammar admits no path separator.' },
  { id: 'asset', locality: 'local', why: 'A name in the host\'s own map (the Studio Library, or the CLI\'s assets/ folder); a name it lacks is the stand-in.' },
]);

function checkMediaSourceCensus(errors, rows = require('../lib/core/media-sources').SOURCES, census = SANCTIONED_MEDIA_SOURCES) {
  const byId = new Map(census.map((c) => [c.id, c]));
  const seenIds = new Set();
  const claimed = new Map();
  for (const row of rows) {
    seenIds.add(row.id);
    const entry = byId.get(row.id);
    if (!entry) {
      errors.push(
        `media source row '${row.id}' (lib/core/media-sources.js) has no entry in SANCTIONED_MEDIA_SOURCES in tools/check-ownership.js (HARD RULE #22) — ` +
        `a source decides whether naming a picture reaches a third party. Add the entry WITH its justification, and say why its locality is right.`,
      );
    } else if (entry.locality !== row.locality) {
      errors.push(
        `media source row '${row.id}' declares locality '${row.locality}' but the census says '${entry.locality}' (HARD RULE #22) — ` +
        `loosening a row to 'local' lets a request leave without the remote gates; change the census only in a PR that justifies it.`,
      );
    }
    if (row.contributed && row.locality !== 'remote') {
      errors.push(`media source row '${row.id}' is contributed by a plugin and declares locality '${row.locality}' (media note §4.11) — only in-tree rows may declare 'local'; a plugin's row is always remote.`);
    }
    for (const sc of row.scheme === null || row.scheme === undefined ? [] : [].concat(row.scheme)) {
      if (claimed.has(sc)) errors.push(`media source rows '${claimed.get(sc)}' and '${row.id}' both claim the scheme '${sc}' (media note §4.11) — a row cannot take over another's scheme.`);
      else claimed.set(sc, row.id);
    }
  }
  for (const c of census) {
    if (!seenIds.has(c.id)) {
      errors.push(`stale media-source census entry in tools/check-ownership.js — '${c.id}' is no longer a row in lib/core/media-sources.js. Remove it from SANCTIONED_MEDIA_SOURCES so the list stays honest.`);
    }
  }
}

// ── Platform suites: the registry the macOS / Windows workflow runs (engineering/development.md § Platform suites) ──
// `.github/platform-suites.json` lists checks that need a real macOS or Windows runner. A malformed entry would make the
// planner drop a suite silently, and a `run` that names a deleted file fails only on the runner, a day later, so the gate reads
// the registry on every build: each suite has a unique kebab-case name, a non-empty `os` from the runner labels we allow, a
// non-empty `paths` and `why`, and every `test/` or `tools/` file its `run` command names exists (a stale entry fails, like the
// SANCTIONED_* lists).
// `ubuntu-24.04` is the one Linux image allowed, for the Android emulator suite (#3356): GitHub's Linux runners expose KVM, which
// an x86_64 emulator needs to boot in minutes; macOS and Windows runners do not. Linux checks that need no emulator belong in ci.yml, and
// checkPlatformSuites holds that: the label is admitted only for a `run` under docs/scripts/android/.
const PLATFORM_SUITE_OS = ['macos-26', 'windows-2025', 'ubuntu-24.04'];

// ── Runner images are pinned, never `-latest` (owner call on #3034, 2026-11-05) ──
// A `-latest` label moves when GitHub says so: `ubuntu-latest` moving to 26.04 broke every Playwright install in one evening
// (engineering/gotchas/ci.md), and the iOS suites stop working the day `macos-latest` ships Xcode 27 (docs/scripts/ios-safari/run.sh).
// So every `runs-on`, and every OS in the platform-suites registry, names an image. Dependabot does not bump runner labels: moving to
// a newer image is a deliberate PR (followups.d/3034-p7-review-runner-image-pins.md says when to look).
const FLOATING_RUNNER = /\b(?:ubuntu|macos|windows)-latest\b/;

function checkRunnerPins(errors, workflowDir = path.join(ROOT, '.github', 'workflows'), registryPath = path.join(ROOT, '.github', 'platform-suites.json')) {
  let files = [];
  try {
    files = fs.readdirSync(workflowDir).filter((f) => /\.ya?ml$/.test(f));
  } catch {
    return;
  }
  for (const f of files) {
    const lines = fs.readFileSync(path.join(workflowDir, f), 'utf8').split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/\s+#.*$/, '');
      if (/^\s*#/.test(line)) return;
      if (/\bruns-on:/.test(code) && FLOATING_RUNNER.test(code)) {
        errors.push(`.github/workflows/${f}:${i + 1}: \`${code.trim()}\` floats on a -latest image. Name the image (ubuntu-24.04, macos-26, windows-2025): a -latest label changes under you when GitHub moves it.`);
      }
    });
  }
  try {
    const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    for (const s of registry.suites || []) {
      for (const os of s.os || []) {
        if (FLOATING_RUNNER.test(os)) errors.push(`.github/platform-suites.json: suite "${s.name}" runs on \`${os}\`, a -latest image. Name the image.`);
      }
    }
  } catch {
    /* checkPlatformSuites reports a missing or malformed registry */
  }
}

// ── No workflow reads Ubuntu's package mirror directly (owner call on #3139, 2026-11-11) ──
// On 2026-11-11 a DNS failure on azure.archive.ubuntu.com failed the integration and golden-diff jobs of five PRs for over
// two hours before a test ran. #3139 moved every package install onto `.github/actions/apt-cached` (packages from GitHub's
// cache, a measured mirror list, three retries) and every browser onto `.github/actions/playwright-browsers`. A new step that
// calls `apt-get install` or `playwright install --with-deps` itself reads the mirror on every run and brings the outage
// back, so this gate fails on one. The two actions are where apt belongs; they live under .github/actions, which this
// does not scan. A line that has to call apt in a workflow goes in SANCTIONED_RAW_APT with its file, its exact count of
// such lines and why; the gate fails on a count that no longer matches, so the list cannot rot.
// A package tool, its options (an option may carry a separate value: `-o Acquire::Retries=3`), then a subcommand that reads
// the mirror; or Playwright installing system packages (`install-deps`, or `install … --with-deps`, any version pin).
const RAW_APT =
  /\b(?:apt-get|apt-fast|aptitude|apt|nala)\s+(?:-\S+\s+(?:[^-\s]\S*\s+)?)*?(?:install|reinstall|update|download|upgrade|dist-upgrade|full-upgrade)\b|\bplaywright(?:@\S+)?\s+install-deps\b|\bplaywright(?:@\S+)?\s+install\b[^\n]*--with-deps\b/;
const SANCTIONED_RAW_APT = [
  {
    file: 'studio-e2e-nightly.yml',
    count: 2,
    why: 'The firefox-webrtc job runs in the Playwright container and installs git before checkout, so .github/actions is not on disk yet. The step skips when the image ships git, reads apt-setup.sh\'s mirror list and retries, and installs from its own cache (#3139).',
  },
];

// The text the gate matches, one entry per logical line: a shell line continued with `\` is joined to the next (and keeps
// the first line's number); a `#` comment is cut only outside quotes; a step's `name:` and the words an `echo`/`printf`
// prints are prose, not commands. Not covered: a folded `>` scalar that splits the tool and its subcommand across lines,
// and a command held in a variable (`$APT install`); review is the backstop for those.
function rawAptLines(src) {
  const out = [];
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const start = i + 1;
    let text = stripShellComment(lines[i]);
    while (/\\\s*$/.test(text) && i + 1 < lines.length) text = `${text.replace(/\\\s*$/, ' ')}${stripShellComment(lines[++i])}`;
    if (/^\s*(?:-\s+)?name:/.test(text)) continue;
    text = text.replace(/\b(?:echo|printf)\s+(?:-\S+\s+)*(?:\s*(?:"[^"]*"|'[^']*'))+/g, '');
    out.push({ line: start, text });
  }
  return out;
}

function stripShellComment(line) {
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function checkRawAptInWorkflows(errors, workflowDir = path.join(ROOT, '.github', 'workflows'), sanctions = SANCTIONED_RAW_APT) {
  let files = [];
  try {
    files = fs.readdirSync(workflowDir).filter((f) => /\.ya?ml$/.test(f));
  } catch {
    return;
  }
  const allowed = new Map(sanctions.map((s) => [s.file, s.count]));
  for (const f of files) {
    const hits = [];
    for (const { line, text } of rawAptLines(fs.readFileSync(path.join(workflowDir, f), 'utf8'))) {
      if (RAW_APT.test(text)) hits.push(line);
    }
    const want = allowed.get(f) ?? 0;
    if (hits.length > want) {
      const where = hits.map((n) => `.github/workflows/${f}:${n}`).join(', ');
      errors.push(
        `${where}: a workflow step calls apt or \`playwright install --with-deps\` itself, which reads Ubuntu's package mirror on every run (the 2026-11-11 outage, engineering/gotchas/ci.md). ` +
          'Install packages with `uses: ./.github/actions/apt-cached` and browsers with `./.github/actions/playwright-browsers`. ' +
          (want ? `This file is sanctioned for ${want} such line(s) and has ${hits.length}.` : 'If the line is prose rather than a command, reword it; if a step truly cannot use the actions, add the file to SANCTIONED_RAW_APT in tools/check-ownership.js with its count and why.'),
      );
    } else if (hits.length < want) {
      errors.push(`stale SANCTIONED_RAW_APT entry in tools/check-ownership.js — .github/workflows/${f} is sanctioned for ${want} raw apt line(s) but has ${hits.length}. Lower the count, or remove the entry at 0.`);
    }
  }
  for (const s of sanctions) {
    if (!files.includes(s.file)) errors.push(`stale SANCTIONED_RAW_APT entry in tools/check-ownership.js — .github/workflows/${s.file} no longer exists. Remove the entry.`);
  }
}

// ── The apt cache warmer covers every cached call in CI, and nothing else (followups.d 3139-p1, 2026-11-12) ──
// GitHub scopes caches by branch, and ci.yml runs only on pull requests and the merge queue, so a PR restores an apt or
// Playwright entry only if a run on `main` saved one. apt-cache-warm.yml saves one for every call, from a matrix row per
// distinct call. A row is only as good as its match with the call: the key hashes the runner image, the container image
// and the sorted package (or browser) list, so a list that differs by one package warms nothing. This reads every
// `uses: ./.github/actions/apt-cached` and `./playwright-browsers` step in the other workflows, reduces each to that key
// identity, and fails on a call with no row (a PR would read the mirror) or a row with no call (a stale row). A call whose
// runner, container, list or working-directory is an expression cannot be matched, and fails with a request to make it a
// literal. Playwright calls also match on the folder that pins Playwright: the version is in their key.
const APT_WARMER = 'apt-cache-warm.yml';
function aptCacheCalls(doc) {
  const calls = [];
  for (const [jobId, job] of Object.entries(doc?.jobs || {})) {
    const container = typeof job.container === 'string' ? job.container : job.container?.image || '';
    for (const step of job.steps || []) {
      const uses = String(step?.uses || '').replace(/\/+$/, '');
      const kind = uses === './.github/actions/apt-cached' ? 'apt' : uses === './.github/actions/playwright-browsers' ? 'browsers' : '';
      if (!kind) continue;
      const list = String((kind === 'apt' ? step.with?.packages : step.with?.browsers) ?? '');
      const dir = kind === 'browsers' ? String(step.with?.['working-directory'] ?? 'docs') : '';
      const runsOn = job['runs-on'];
      // A label list (or a one-label array) is the runner's identity. A runner-group object is not a literal this can
      // match, so it is spelled as an expression and fails below with the request to name the runner.
      const EXPR = '$' + '{{';
      const runner = Array.isArray(runsOn) ? runsOn.join(',') : runsOn && typeof runsOn === 'object' ? `${EXPR} runner group }}` : String(runsOn ?? '');
      calls.push({ job: jobId, kind, runsOn: runner, container: String(container), list, dir });
    }
  }
  return calls;
}
const aptCallId = (c) => [c.kind, c.runsOn, c.container || '-', c.list.split(/\s+/).filter(Boolean).sort().join(' '), c.dir || '-'].join(' | ');

function checkAptCacheWarmer(errors, workflowDir = path.join(ROOT, '.github', 'workflows')) {
  const YAML = require('yaml');
  let files = [];
  try {
    files = fs.readdirSync(workflowDir).filter((f) => /\.ya?ml$/.test(f));
  } catch {
    return;
  }
  if (!files.includes(APT_WARMER)) {
    errors.push(`.github/workflows/${APT_WARMER} is missing: it keeps every apt and Playwright cache entry warm on main, and without it a PR whose list no nightly shares reads Ubuntu's mirror (engineering/gotchas/ci.md).`);
    return;
  }
  const wanted = new Map();
  for (const f of files) {
    if (f === APT_WARMER) continue;
    for (const c of aptCacheCalls(YAML.parse(fs.readFileSync(path.join(workflowDir, f), 'utf8')))) {
      const where = `.github/workflows/${f} job ${c.job}`;
      if ([c.runsOn, c.container, c.list, c.dir].some((v) => v.includes('${{'))) {
        errors.push(`${where}: an ${c.kind === 'apt' ? 'apt-cached' : 'playwright-browsers'} call whose runner, container, list or working-directory is an expression, so ${APT_WARMER} cannot warm its cache entry. Spell it as a literal.`);
        continue;
      }
      if (!wanted.has(aptCallId(c))) wanted.set(aptCallId(c), where);
    }
  }
  const warmer = YAML.parse(fs.readFileSync(path.join(workflowDir, APT_WARMER), 'utf8'));
  const rows = new Set();
  for (const [jobId, job] of Object.entries(warmer?.jobs || {})) {
    const runsInContainer = Boolean(job.container);
    for (const row of job.strategy?.matrix?.include || []) {
      // A row's container only reaches the key if its job runs in one, and a container job's row must name its image.
      if (Boolean(row.container) !== runsInContainer) {
        errors.push(`.github/workflows/${APT_WARMER} job ${jobId}: a row ${row.container ? 'names a container but the job runs on the host' : 'names no container but the job runs in one'}, so it warms a different key from the call it matches. Move the row to the job that matches.`);
      }
      const kind = row.browsers !== undefined ? 'browsers' : 'apt';
      const id = aptCallId({
        kind,
        runsOn: String(row['runs-on'] ?? ''),
        container: String(row.container ?? ''),
        list: String((kind === 'apt' ? row.packages : row.browsers) ?? ''),
        dir: kind === 'browsers' ? String(row.lockfile ?? '') : '',
      });
      if (rows.has(id)) errors.push(`duplicate row in .github/workflows/${APT_WARMER} job ${jobId}: [${id}] is already warmed. Remove one.`);
      rows.add(id);
      if (!wanted.has(id)) errors.push(`stale row in .github/workflows/${APT_WARMER} job ${jobId}: no workflow makes the call [${id}] it warms. Remove the row.`);
    }
  }
  for (const [id, where] of wanted) {
    if (!rows.has(id)) {
      errors.push(
        `${where}: no row in .github/workflows/${APT_WARMER} warms this call's cache entry [${id}], so a pull request misses and reads Ubuntu's mirror. ` +
          'Add a matrix row with the same runs-on, container, list and (Playwright) lockfile folder.',
      );
    }
  }
}

function checkPlatformSuites(errors, registryPath = path.join(ROOT, '.github', 'platform-suites.json'), root = ROOT) {
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  } catch (e) {
    errors.push(`.github/platform-suites.json is missing or not valid JSON (${e.message}) — the platform-suites workflow plans from it.`);
    return;
  }
  const suites = Array.isArray(registry.suites) ? registry.suites : null;
  if (!suites || suites.length === 0) {
    errors.push('.github/platform-suites.json needs a non-empty `suites` array.');
    return;
  }
  const seen = new Set();
  for (const s of suites) {
    const at = `platform suite '${s?.name}'`;
    if (typeof s?.name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s.name)) {
      errors.push(`${at}: \`name\` must be kebab-case.`);
      continue;
    }
    if (seen.has(s.name)) errors.push(`${at}: the name is used twice.`);
    seen.add(s.name);
    if (!Array.isArray(s.os) || s.os.length === 0 || s.os.some((o) => !PLATFORM_SUITE_OS.includes(o))) {
      errors.push(`${at}: \`os\` must be a non-empty list drawn from ${PLATFORM_SUITE_OS.join(', ')}.`);
    }
    if (Array.isArray(s.os) && s.os.includes('ubuntu-24.04') && !/(^|\s)(bash\s+)?docs\/scripts\/android\//.test(String(s.run || ''))) {
      errors.push(`${at}: \`ubuntu-24.04\` is for the Android emulator suite only (a \`run\` under docs/scripts/android/); a Linux check that needs no emulator belongs in ci.yml.`);
    }
    if (!Array.isArray(s.paths) || s.paths.length === 0 || s.paths.some((p) => typeof p !== 'string' || !p)) {
      errors.push(`${at}: \`paths\` must be a non-empty list of globs — a pull request runs the suite only when it touches one.`);
    }
    for (const g of Array.isArray(s.paths) ? s.paths : []) {
      if (typeof g === 'string' && !/[*?]/.test(g) && !fs.existsSync(path.join(root, g))) {
        errors.push(`stale platform suite '${s.name}' — its \`paths\` names ${g}, which no longer exists, so a PR touching it would never select the suite. Update or remove it in .github/platform-suites.json.`);
      }
    }
    if ('docs_site' in s && typeof s.docs_site !== 'boolean') {
      errors.push(`${at}: \`docs_site\` must be true or false (true: the workflow's docs-site job builds the site this suite serves).`);
    }
    // Two kinds of suite serve the prebuilt docs site: an iOS Simulator suite (docs/scripts/ios-safari/run.sh), and a
    // Playwright suite that serves it with E2E_PREBUILT=1 (docs/playwright.config.ts then skips its own build). The second
    // exists because the docs site does not build on Windows (`bake-newcomer-frame`: `module is not defined` in
    // lib/core/content-policy.js, platform-suites run 44853144110), so a Windows suite must take the Linux build (#3345).
    if (s.docs_site === true && !(typeof s.run === 'string' && (/docs\/scripts\/ios-safari\/run\.sh/.test(s.run) || /\bE2E_PREBUILT=1\b/.test(s.run)))) {
      errors.push(`${at}: only a suite that serves the prebuilt docs site can set \`"docs_site": true\`: an iOS Simulator suite (its \`run\` calls docs/scripts/ios-safari/run.sh) or a Playwright suite whose \`run\` sets E2E_PREBUILT=1.`);
    }
    if ('on_pull_request' in s && typeof s.on_pull_request !== 'boolean') {
      errors.push(`${at}: \`on_pull_request\` must be true or false (false: never on a pull request; the workflow is dispatch-only since 2026-11-27).`);
    }
    // The iOS Simulator suites never run on a pull request (decisions/2026-10-29-ci-job-tiers.md; and since 2026-11-27 the
    // whole workflow is dispatch-only). The planner derives
    // that from the command (tools/platform-suites-plan.js offPullRequest), so a new iOS suite stays off pull requests with
    // no flag; this refuses the one entry that would read as the opposite.
    if (typeof s.run === 'string' && /docs\/scripts\/ios-safari\/run\.sh/.test(s.run) && s.on_pull_request === true) {
      errors.push(`${at}: an iOS Simulator suite (its \`run\` calls docs/scripts/ios-safari/run.sh) cannot set \`"on_pull_request": true\` — it never runs on a pull request (engineering/decisions/2026-10-29-ci-job-tiers.md).`);
    }
    if (typeof s.why !== 'string' || s.why.trim().length < 20) {
      errors.push(`${at}: \`why\` must say what this suite proves that Linux cannot (at least a sentence).`);
    }
    if (typeof s.run !== 'string' || !s.run.trim()) {
      errors.push(`${at}: \`run\` must be a command.`);
      continue;
    }
    for (const token of s.run.split(/\s+/)) {
      if (/^(?:test|tools)\/\S+\.(?:js|mjs|cjs)$/.test(token) && !fs.existsSync(path.join(root, token))) {
        errors.push(`stale platform suite '${s.name}' — its \`run\` names ${token}, which no longer exists. Update or remove the entry in .github/platform-suites.json.`);
      }
    }
  }
}

// ── HARD RULE #24: OpenRouter budget — our paid key stays off the site AND out of tests ──
// Two separate invariants (engineering/workflow/openrouter.md §OpenRouter budget):
//   1. NO EXPOSURE — our server-side OPEN_ROUTER_KEY must never reach the deployed site.
//      docs/ is a STATIC bundle shipped to the browser; the Playground uses the USER's own
//      OpenRouter key via OAuth (bring-your-own-key), so docs/ has zero reason to name our
//      key. A reference there would inline it into the bundle (leak) AND spend our budget on
//      the live site. (docs/ legitimately calls openrouter.ai with the USER's key — only OUR
//      key NAME is forbidden there, not the endpoint.)
//   2. NO ABUSE — our key must never be spent by the automated suite: no `test/**` file reads
//      it or hits the live API, no CI workflow injects it, no `test`-family npm script invokes
//      a spender. The one sanctioned spender is on-demand + opt-in (OPENROUTER_ALLOW_SPEND).
// The bare name catches bracket/destructure reads too. It also matches the spellings OpenRouter's own docs and SDK
// examples use (OPENROUTER_KEY, OPENROUTER_API_KEY, OPEN_ROUTER_API_KEY), so the same key under another name is caught.
// The word boundaries keep endpoint constants like OPENROUTER_KEY_URL out (release audit, 2026-11-06).
const OPENROUTER_KEY_NAME = /\bOPEN_?ROUTER_(?:API_)?KEY\b/;
// The gate's own test fixtures legitimately CONTAIN the key name as data (they build probe
// files) — exempt them so the scan doesn't flag itself, same as the US-English dictionary.
const OPENROUTER_SCAN_EXEMPT = new Set(['test/unit/cli/check-ownership.test.js']);
// The ONLY paths allowed to spend our key — on-demand, opt-in, cost-printing (rule #24).
// tools/probe-picture-tokens.mjs: measures what one picture costs per vision model (the Studio chat's budget gate table);
// opt-in (OPENROUTER_ALLOW_SPEND=1), prints its planned call count first, --limit and --cap bound it; ~$1.4 for the whole catalog.
// tools/record-lesson-voice.mjs: records the first-run tour's Gemini voice (14 short lines, ~1.5k characters, pennies); opt-in
// (OPENROUTER_ALLOW_SPEND=1), prints its plan first, --limit bounds it. The lesson folders it also records use local Kokoro, no key.
// tools/tts-bench.mjs: S0 of 2026-11-11-voice-synthesis-spine.md. Measures TTS latency, the 429
// onset by concurrency and packed-request cuts; on demand, opt-in, prints its spend and refuses a
// plan above --max-usd (owner-approved small run, 2026-11-11).
// tools/agent-pack-eval.mjs: does the agent pack make a model write a good deck? Opt-in
// (OPENROUTER_ALLOW_SPEND=1), stops hard at --max-usd (USD 1 unless set), prints OpenRouter's cost,
// run nightly by agent-pack-eval-nightly.yml (engineering/decisions/2026-11-17-agent-pack.md §4.5, §4.10).
const SANCTIONED_OPENROUTER_SPENDERS = ['tools/component-gen-eval.mjs', 'tools/generate-voice-samples.mjs', 'tools/record-lesson-voice.mjs', 'tools/intent-bakeoff/judge-eval.mjs', 'tools/probe-picture-tokens.mjs', 'tools/tts-bench.mjs', 'tools/agent-pack-eval.mjs', 'tools/stop-billing-probe.mjs'];
// tools/stop-billing-probe.mjs: measures how OpenRouter bills a stopped chat request, the assumption behind the chat
// ledger's settleOpenRound (#3533). About USD 0.04 a run, --cap 0.10, dispatch-only via agent-pack-eval-nightly.yml's
// stop_probe input; the owner approved both the entry and the input (2026-11-27).

// Workflows allowed to spend the key: sanctioned, budgeted, skipping or failing VISIBLY when the
// secret is unset (#1931: a silent green skip looks like a real run), and — critically — OFF the PR/commit critical path (nightly schedule / workflow_dispatch,
// never pull_request/push/merge_group, which fire constantly). This is the CI home for live E2E.
const SANCTIONED_OPENROUTER_WORKFLOWS = [
  '.github/workflows/studio-e2e-nightly.yml', // nightly Studio live-AI E2E — ~1c/night, fails loud without the secret (#696, #1931)
  '.github/workflows/agent-pack-eval-nightly.yml', // nightly agent-pack eval — ten two-turn decks on Haiku 5.5 or DeepSeek (alternating), ~USD 0.02–0.06/night at the cheapest provider (priced 2026-11-27), hard cap --max-usd 0.25 priced at the dearest; fails loud without the secret (2026-11-17-agent-pack.md §4.5, §4.10)
];

// docs/ CODE files, incl. `.astro` — whose build-time frontmatter runs at build and inlines
// its result into the STATIC bundle, so a key read there ships to the browser. A DEDICATED
// walk: the shared listSourceFiles omits `.astro` (and widening it would change what HARD
// RULE #22 scans). Walks all of docs/ so docs/astro.config.* and build scripts are covered.
// Prose `.md` is intentionally excluded — a doc may name the var without shipping it.
const DOCS_CODE_EXT = /\.(?:astro|ts|tsx|js|mjs|cjs)$/;
function listDocsCodeFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
    // Skip generated/vendor trees AND `e2e/` (Playwright specs are test code, not compiled
    // into the shipped bundle) — invariant 1 guards the SITE BUILD, not tests.
    if (['node_modules', 'dist', 'e2e'].includes(e.name) || e.name.startsWith('.')) continue; // hidden = cache/staging, never source
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listDocsCodeFiles(p, out);
    // `.spec`/`.test` files don't ship either — exclude them from the site-exposure scan.
    else if (DOCS_CODE_EXT.test(e.name) && !/\.(?:spec|test)\.[jt]sx?$/.test(e.name)) out.push(p);
  }
  return out;
}

// `root` defaults to the repo; the gate's own test passes a temporary tree, so its probe files never sit in the live
// checkout where a concurrent walk of docs/ (another test process, a build) reads a file that vanishes (HARD RULE #32, F7).
function checkOpenRouterBudget(errors, root = ROOT) {
  // Invariant 1 — no exposure to the deployed site (incl. `.astro` build-time frontmatter).
  for (const file of listDocsCodeFiles(path.join(root, 'docs'))) {
    if (OPENROUTER_KEY_NAME.test(readCssSource(file))) {
      errors.push(
        `${relPosix(root, file)} references OPEN_ROUTER_KEY — our server-side key must NEVER ` +
        `reach the site (HARD RULE #24). The deployed docs are a static bundle; the Playground uses ` +
        `the USER's own OpenRouter key via OAuth. A reference here leaks our key into the bundle and ` +
        `spends our budget on the live site. Keep the site bring-your-own-key.`,
      );
    }
  }
  // Invariant 2a — no spend in the automated suite. We key on OUR env key NAME only, NOT the
  // openrouter.ai endpoint: spending our budget REQUIRES our key, and forbidding the endpoint
  // would wrongly flag the GOOD patterns — a Playwright/integration test that MOCKS the API
  // (`page.route('**/openrouter.ai/**', …)`) or drives the Playground on the USER's own / a test
  // key. Only a COMMITTED test that reads OUR key (and would then run in CI) is the budget hole.
  // (The bare name also catches bracket/destructure reads.)
  for (const file of listSourceFiles(path.join(root, 'test'))) {
    const rel = relPosix(root, file);
    if (OPENROUTER_SCAN_EXEMPT.has(rel)) continue;
    if (OPENROUTER_KEY_NAME.test(readCssSource(file))) {
      errors.push(
        `${rel} reads OPEN_ROUTER_KEY (HARD RULE #24) — the automated suite must never spend our ` +
        `budget. Mock the LLM (a page.route interceptor or the user-key Playground flow is fine), or ` +
        `run a real eval on demand via ${SANCTIONED_OPENROUTER_SPENDERS.join(', ')}. A throwaway ` +
        `prototype that hits the live API belongs in .scratch/ (gitignored, not shipped, not in CI).`,
      );
    }
  }
  // Invariant 2b — a workflow may spend the key ONLY if it's sanctioned AND runs off the
  // PR/commit critical path (nightly schedule / workflow_dispatch, budgeted, skipping or failing
  // visibly when the secret is unset). pull_request/push/merge_group fire constantly = the budget hole a
  // sanction can't bless. See engineering/decisions/2026-06-13-gate-strategy-change-detection.md.
  const wfDir = path.join(root, '.github', 'workflows');
  const seenWf = new Set();
  if (fs.existsSync(wfDir)) {
    for (const f of fs.readdirSync(wfDir)) {
      if (!/\.ya?ml$/.test(f)) continue;
      const rel = `.github/workflows/${f}`;
      const src = fs.readFileSync(path.join(wfDir, f), 'utf8');
      if (!OPENROUTER_KEY_NAME.test(src)) continue;
      seenWf.add(rel);
      const header = src.split(/^jobs:/m)[0]; // the `on:` triggers live above `jobs:`
      const onPrPath = /^\s{1,4}(pull_request|push|merge_group)\s*:/m.test(header);
      if (!SANCTIONED_OPENROUTER_WORKFLOWS.includes(rel)) {
        errors.push(
          `${rel} references OPEN_ROUTER_KEY (HARD RULE #24) — a workflow may spend our budget only if ` +
          `it is a sanctioned, budgeted, nightly/dispatch live tier. Add it to ` +
          `SANCTIONED_OPENROUTER_WORKFLOWS in tools/check-ownership.js with justification, keep it OFF ` +
          `pull_request/push, and have it skip or fail visibly when the secret is unset.`,
        );
      } else if (onPrPath) {
        errors.push(
          `${rel} is a sanctioned OpenRouter workflow but triggers on pull_request/push/merge_group ` +
          `(HARD RULE #24) — a live-key tier must run nightly/dispatch only, off the PR critical path, ` +
          `or it spends our budget on every PR.`,
        );
      }
    }
  }
  // Anti-rot: a sanctioned workflow must still exist and still use the key.
  for (const rel of SANCTIONED_OPENROUTER_WORKFLOWS) {
    if (!seenWf.has(rel)) {
      errors.push(
        `stale OpenRouter workflow sanction in tools/check-ownership.js — ${rel} no longer references ` +
        `OPEN_ROUTER_KEY (or is gone). Remove the SANCTIONED_OPENROUTER_WORKFLOWS entry.`,
      );
    }
  }
  // Invariant 2c — no `test`-family npm script invokes a spender.
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const [name, cmd] of Object.entries(pkg.scripts || {})) {
    if (name.startsWith('test') && /component-gen-eval|OPEN_ROUTER_KEY/.test(cmd)) {
      errors.push(
        `package.json script "${name}" invokes an OpenRouter spender (HARD RULE #24) — a \`test\` ` +
        `script must never spend our budget. Keep the eval on its own on-demand script.`,
      );
    }
  }
  // Anti-rot: every sanctioned spender must still exist.
  for (const rel of SANCTIONED_OPENROUTER_SPENDERS) {
    if (!fs.existsSync(path.join(root, rel))) {
      errors.push(
        `stale OpenRouter sanction in tools/check-ownership.js — ${rel} no longer exists (HARD RULE #24). ` +
        `Remove the SANCTIONED_OPENROUTER_SPENDERS entry.`,
      );
    }
  }
}

// ── Voice-sample assets (docs/public/voice-samples) — the TTS preview cache ──
// The Studio's "Play sample" button plays a pre-generated file for a curated cloud
// voice instead of hitting the live (paid) OpenRouter TTS endpoint on every click
// (HARD RULE #24 §OpenRouter budget). tools/generate-voice-samples.mjs is the ONLY
// writer of docs/public/voice-samples/; this just keeps it honest against
// tts-voice-catalog.json — every requiresAsset engine's roster has exactly the
// files it should, no more, no less. The directory is generated on-demand (not
// committed by this repo's own CI, since it needs a live OpenRouter key), so an
// absent directory is NOT an error — only a present-but-mismatched one is.
const VOICE_CATALOG_PATH = path.join(ROOT, 'docs', 'src', 'playground', 'tts-voice-catalog.json');
const VOICE_SAMPLES_DIR = path.join(ROOT, 'docs', 'public', 'voice-samples');

// `samplesDir` defaults to docs/public/voice-samples; the gate's tests pass a temporary folder, so they never move the
// real, paid-for samples aside while another process reads them (HARD RULE #32, F7).
function checkVoiceSampleAssets(errors, samplesDir = VOICE_SAMPLES_DIR) {
  if (!fs.existsSync(samplesDir)) return; // not generated in this checkout — fine, it's opt-in tooling
  const catalog = JSON.parse(fs.readFileSync(VOICE_CATALOG_PATH, 'utf8'));
  const engines = catalog.engines || {};
  const seenDirs = fs.readdirSync(samplesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);

  for (const [slug, def] of Object.entries(engines)) {
    const dir = path.join(samplesDir, slug);
    if (!def.requiresAsset) {
      if (seenDirs.includes(slug)) {
        errors.push(
          `docs/public/voice-samples/${slug}/ exists but requiresAsset is false for "${slug}" in ` +
          `tts-voice-catalog.json — either flip requiresAsset to true (it now needs the cache) or ` +
          `delete the stale directory.`,
        );
      }
      continue;
    }
    if (!fs.existsSync(dir)) {
      errors.push(
        `docs/public/voice-samples/${slug}/ is missing — "${slug}" is requiresAsset:true in ` +
        `tts-voice-catalog.json. Run tools/generate-voice-samples.mjs --engine ${slug} ` +
        `(OPEN_ROUTER_KEY=… OPENROUTER_ALLOW_SPEND=1) to populate it, or set requiresAsset:false if ` +
        `it no longer needs caching.`,
      );
      continue;
    }
    // ALWAYS mp3, for every engine — `audioFormat` names what the PROVIDER returns, while the
    // generator encodes a PCM-only response to mp3 before committing it, so the sample set is
    // one codec throughout. This gate is therefore also what keeps a re-introduced .wav from
    // silently landing back in the tree: it now reads as an orphan in every engine directory.
    const ext = 'mp3';
    // Mirrors tools/generate-voice-samples.mjs's own safeFilename EXACTLY — a voice
    // id can carry a ":" (invalid in a Windows filename, e.g. MAI-Voice-2's ids).
    const want = new Set(def.cachedVoices.map((id) => `${id.replace(/:/g, '_')}.${ext}`));
    // The full listing (not filtered to `.${ext}`) — a file with the WRONG
    // extension (e.g. a leftover .wav from before the samples were compressed) is exactly
    // as orphaned as one with a retired voice id, and should be flagged the same way.
    const have = new Set(fs.readdirSync(dir));
    for (const f of want) {
      if (!have.has(f)) {
        errors.push(
          `docs/public/voice-samples/${slug}/${f} is missing — run tools/generate-voice-samples.mjs ` +
          `--engine ${slug} (OPEN_ROUTER_KEY=… OPENROUTER_ALLOW_SPEND=1) to (re)generate it.`,
        );
      }
    }
    for (const f of have) {
      if (!want.has(f)) {
        errors.push(
          `docs/public/voice-samples/${slug}/${f} is a stale/orphaned sample — its voice id isn't in ` +
          `tts-voice-catalog.json's "${slug}" roster anymore. Delete it, or restore the voice to the catalog.`,
        );
      }
    }
  }
  for (const slug of seenDirs) {
    if (!(slug in engines)) {
      errors.push(
        `docs/public/voice-samples/${slug}/ has no matching engine in tts-voice-catalog.json — delete ` +
        `the stale directory.`,
      );
    }
  }
}

// ── Vetrina (docs/src/lib/vetrina) — the walkthrough library ────────────────
// Two structural antibodies from the design's Munger-inversion pass
// (engineering/decisions/2026-07-05-vetrina-walkthrough-library.md §13, §6.1):
// keep the open-sourceable core mechanically decoupled, and freeze the gesture
// alphabet so it can't sprawl into a sticker pack. Same allowlist + anti-rot
// shape the repo already trusts for margins / hex / preview-sinks (HARD RULE #15).

const VETRINA_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'vetrina');
// The core is framework-free and self-contained: every import must resolve
// INSIDE the folder (`./x`). A bare specifier (npm dep) or a `../` escape couples
// it to the host and breaks the "standalone, zero host deps" promise (§13). The
// one sanctioned outside dep is `react`/`react-dom` in the thin adapter, which
// §13 designates the peer-dep seam — keyed to that filename so nothing else can
// launder a host import through it. Every import shape counts — static, side-effect, dynamic
// `import()` and `require()` — so the gate reads `SUONO_SPEC_PATTERNS`, as the Suono, Lente and Segno
// gates do (followup 2462-p3: a `from`-only pattern let `import './../x'` walk around it).
const VETRINA_ADAPTER = 'react.ts'; // the sole file allowed to import the peer framework
const VETRINA_ADAPTER_DEPS = new Set(['react', 'react-dom']);
// ONE sanctioned dependency for every file, by exact name: `@laticent/battuta`, the timing-track format.
// LTT step 4 opens the gate to it (2026-09-24-lattice-timing-track.md §8 step 4), on the owner's
// Fork B ruling that a library we own, carrying the format contract, is a sanctioned dependency
// (§9.1). It is what lets `Narrator.plan()` return the core's CaptionTrack, actions carry the LTT's
// own `match`, and the tour recorder write an LTT. Exact match only, as Cadenza's: a subpath or a
// relative `../battuta/` escape still fails.
const VETRINA_SANCTIONED_DEP = '@laticent/battuta';

// Is `spec`, imported from `file`, a relative path that stays inside `dir`? `./../x` starts with
// `./` and lands outside, so a prefix test is not enough: resolve it and look at where it lands.
// Shared by the Vetrina, Suono, Lente and Segno gates; the strict package walker below has its own.
function staysInFolder(dir, file, spec) {
  if (!spec.startsWith('./')) return false;
  const rel = relPosix(dir, path.resolve(path.dirname(file), spec));
  return rel !== '..' && !rel.startsWith('../') && !path.isAbsolute(rel);
}

// `dir` defaults to the real library; the unit test points it at a scratch folder to prove the
// gate bites.
function checkVetrinaBoundary(errors, dir = VETRINA_DIR) {
  if (!fs.existsSync(dir)) return; // library not present — nothing to guard
  for (const file of listSourceFiles(dir)) {
    const rel = relPosix(ROOT, file);
    const base = path.basename(file);
    if (base.endsWith('.test.ts') || base.endsWith('.test.js')) continue; // tests use the dev test runner (a devDep, not host coupling)
    const isAdapter = base === VETRINA_ADAPTER;
    const src = stripJsComments(readCssSource(file));
    const seen = new Set();
    for (const spec of SUONO_SPEC_PATTERNS.flatMap((pattern) => [...src.matchAll(pattern)].map((m) => m[1]))) {
      if (staysInFolder(dir, file, spec)) continue; // in-folder relative — fine
      if (spec.startsWith('node:')) continue; // node built-in — allowed (SSR-safe core)
      if (isAdapter && VETRINA_ADAPTER_DEPS.has(spec)) continue; // the sanctioned peer-dep seam
      if (spec === VETRINA_SANCTIONED_DEP) continue; // the LTT format — its one dependency (see above)
      if (seen.has(spec)) continue; // don't double-report a spec two patterns both matched
      seen.add(spec);
      errors.push(
        `${rel} imports '${spec}', which escapes the Vetrina folder. The walkthrough library is ` +
        `open-sourceable and MUST stay self-contained (design doc §13): imports resolve inside ` +
        `docs/src/lib/vetrina/ (\`./x\`) only, whatever the shape (static, side-effect, dynamic \`import()\`, \`require()\`). The exceptions are '${VETRINA_SANCTIONED_DEP}' by that exact name, and ` +
        `react/react-dom in the ${VETRINA_ADAPTER} adapter (the peer-dep seam). Move shared code into the folder, or route host glue through the adapter.`,
      );
    }
  }
}

// ── The strict package walker (Cadenza, LTT) ───────────────────────────────
// A boundary gate that only ASKS whether a specifier starts with `./` can be walked around, and the
// LTT red team (PR #2347) walked around it seven ways: `./../cadenza/x` (starts with `./`, lands
// outside), a `.mts` / `.cts` file the source walker never listed, a dot folder it skipped, a test
// file re-exported from production code (tests are skipped), and an `import(\`node:fs\`)` template
// literal no string pattern reads. So this walker RESOLVES each relative specifier and requires it to
// land inside the package, lists every source extension, enters dot folders (all but the builders'
// `.dist.tmp-<pid>` staging, the #2117 race), refuses a production file that imports a `*.test`
// module, and refuses `import(` / `require(` whose argument is not a plain string.
const STRICT_SOURCE_EXT = /\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/;
const TEST_FILE = /\.test\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/;

function listPackageSources(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isVendoredLibraryDir(dir, e)) continue; // a plugin's third-party copy is not our source
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.dist.tmp-')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listPackageSources(p, out);
    else if (STRICT_SOURCE_EXT.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/**
 * Every dynamic `import(…)` / `require(…)` a gate could not read, and every `require` used as a value.
 *
 * Read from the TypeScript SYNTAX TREE, not from text. Two text versions of this check each failed:
 * one accepted `import('./' + '../x')` because it starts with a quote, and the next skipped "string
 * literals" found by pairing quotes — which a regex literal like `/['’]/` threw off, blinding the gate
 * across most of three live Cadenza files (checkers, PR #2347). The parser already knows what is a
 * string, a regex, a comment and code inside a template's `${}`.
 *
 * A call is readable only when its FIRST argument is one plain string literal (a second argument —
 * import attributes — and a trailing comma are fine). What else it refuses, and what it lets pass, is
 * the #2347 checker's list (followups.d/2347-p3-ltt-gate-edge-cases.md, now closed):
 *
 *  - `require` behind a property of an object that holds Node's — `module.require(x)`,
 *    `globalThis.require(x)` — with a non-literal argument, and `import fs = require(x)` with one.
 *    The spec patterns read a literal in all three. `o.require(1)` on the package's own object is a
 *    method call and passes.
 *  - `eval(…)`, `Function(…)` and `new Function(…)` called by those names: code built from a string
 *    loads whatever the string says, and no gate reads a string (lib/integrations/markdown-it/plugins.js:757
 *    is the live shape, outside these packages). An ALIAS is out of scope — `const e = eval; e(x)`,
 *    `(0, eval)(x)`, `globalThis.eval(x)` — because no syntax rule can follow a value; a code review
 *    has to.
 *  - `require` used as a VALUE, such as `const r = require`, `f(require)`, `require.call(null, x)`.
 *
 * It does NOT count what loads nothing: `typeof require`, `type R = typeof require`, and a property
 * read such as `require.resolve('a')`, `require.main` or `require.cache` — none of them runs a
 * module. A declaration name, a property name, a type member or an export alias that merely spells
 * `require` is not a use of it either.
 */
function unreadableModuleCalls(src, fileName = 'x.ts') {
  let ts;
  try {
    ts = require('typescript');
  } catch {
    return ['cannot be checked: `typescript` is not installed (a devDependency this gate parses with) — run `npm ci`.'];
  }
  const kind = /\.[cm]?jsx?$/.test(fileName) ? ts.ScriptKind.JSX : /x$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, src, ts.ScriptTarget.Latest, true, kind);
  const out = [];
  const readable = (call) => call.arguments.length >= 1 && ts.isStringLiteral(call.arguments[0]);
  const LITERAL_ONLY = 'with something other than one plain string literal, which no gate can read. Use a string literal specifier.';
  /** `require.x` — a property READ off the function, which loads nothing unless it hands the function on. */
  const HANDS_ON = new Set(['call', 'apply', 'bind']);
  /** True when this `require` identifier NAMES something, or only inspects the function, rather than
   *  loading a module through it. */
  const isName = (id) => {
    const p = id.parent;
    if (!p) return true;
    if (ts.isShorthandPropertyAssignment(p)) return false; // { require } PASSES the function along — a value use
    if (ts.isPropertyAccessExpression(p) && p.name === id) return true; // o.require (its call is checked below)
    if (ts.isPropertyAccessExpression(p) && p.expression === id) return !HANDS_ON.has(p.name.text); // require.resolve / .main / .cache
    if (ts.isTypeOfExpression(p) || ts.isTypeQueryNode(p)) return true; // typeof require — reads, never loads
    if (ts.isQualifiedName(p) || ts.isTypeReferenceNode(p)) return true;
    if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return true;
    if (ts.isBindingElement(p)) return true; // const { require } = mod — declares a local
    if ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isMethodSignature(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p)) && p.name === id) return true;
    if (ts.isDeclaration?.(p) && p.name === id) return true;
    return false;
  };
  // The objects Node's `require` is reachable from. Only these: `o.require(1)` on an object of the
  // package's own is a method call, and refusing it would flag valid code.
  const REQUIRE_HOLDERS = new Set(['module', 'globalThis', 'global', 'window', 'self', 'process.mainModule', 'require.main']);
  /** `(x as any)`, `(x)`, `x!` → `x`: the shapes TypeScript code reaches a holder through. */
  const bare = (e) => {
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression?.(e)) e = e.expression;
    return e;
  };
  /** `holder.require` or `holder['require']`, for a holder of Node's `require`. */
  const holderRequire = (callee) => {
    const c = bare(callee);
    const name = ts.isPropertyAccessExpression(c) ? c.name.text : ts.isElementAccessExpression(c) && ts.isStringLiteral(c.argumentExpression) ? c.argumentExpression.text : null;
    return name === 'require' && REQUIRE_HOLDERS.has(bare(c.expression).getText(sf).replace(/\?\./g, '.'));
  };
  const isCodeFromString = (callee) => ts.isIdentifier(callee) && (callee.text === 'eval' || callee.text === 'Function');
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword) {
        if (!readable(node)) out.push(`calls import() ${LITERAL_ONLY}`);
      } else if (ts.isIdentifier(callee) && callee.text === 'require') {
        if (!readable(node)) out.push(`calls require() ${LITERAL_ONLY}`);
        node.arguments.forEach(visit);
        return; // the callee is the call itself, not a value use
      } else if (holderRequire(callee)) {
        if (!readable(node)) out.push(`calls ${callee.getText(sf)}() ${LITERAL_ONLY}`);
      } else if (isCodeFromString(callee)) {
        out.push(`calls ${callee.text}(), which runs code built from a string — no gate can read what it loads.`);
      }
    } else if (ts.isNewExpression(node) && isCodeFromString(node.expression)) {
      out.push('calls new Function(), which runs code built from a string — no gate can read what it loads.');
    } else if (ts.isExternalModuleReference(node) && !ts.isStringLiteral(node.expression)) {
      out.push(`writes \`import … = require(…)\` ${LITERAL_ONLY}`);
      return;
    } else if (ts.isIdentifier(node) && node.text === 'require' && !isName(node)) {
      out.push('uses `require` as a value, which hides the module it loads from every gate. Call it directly with a string.');
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/**
 * Report every import in `dir` that leaves it, except a `node:` built-in when `allowNode` and a bare
 * specifier named exactly in `allowBare`. `describe(rel, spec)` writes the error for a boundary hit.
 */
function checkStrictPackageImports(errors, dir, { allowNode, allowBare, describe, testHelpers = new Set(), allowBareUnder = new Map() }) {
  if (!fs.existsSync(dir)) return;
  const root = path.resolve(dir);
  const relToRoot = (abs) => path.relative(root, abs).split(path.sep).join('/');
  // A helper is named by its `.ts` path; an import may spell it `./x.js`, `./x.ts` or `./x` (extensionless).
  const isHelper = (abs) => testHelpers.has(relToRoot(abs).replace(/\.[cm]?[jt]sx?$/, '') + '.ts');
  for (const file of listPackageSources(root)) {
    if (TEST_FILE.test(file)) continue; // tests use the dev runner (vitest), not host coupling
    if (isHelper(file)) continue; // a test helper with a non-test name, listed by the package's gate
    const rel = relPosix(ROOT, file);
    const raw = readCssSource(file);
    for (const problem of unreadableModuleCalls(raw, file)) errors.push(`${rel} ${problem}`);
    const src = stripJsComments(raw);
    const seen = new Set();
    for (const pattern of SUONO_SPEC_PATTERNS) {
      for (const m of src.matchAll(pattern)) {
        const spec = m[1];
        if (seen.has(spec)) continue;
        seen.add(spec);
        if (spec.startsWith('.')) {
          const target = path.resolve(path.dirname(file), spec);
          if (target !== root && !target.startsWith(root + path.sep)) errors.push(describe(rel, spec));
          else if (/\.test(?:\.[cm]?[jt]sx?)?$/.test(spec) || isHelper(target)) {
            errors.push(`${rel} imports '${spec}', a test module. Test files are not gated, so production code may not reach through one.`);
          }
          continue;
        }
        if (allowNode && spec.startsWith('node:')) continue;
        if (allowBare.has(spec)) continue;
        // A bare name allowed only below one folder (a package's subpath importing its own root by name).
        const under = allowBareUnder.get(spec);
        if (under !== undefined && relToRoot(file).startsWith(under)) continue;
        errors.push(describe(rel, spec));
      }
    }
  }
}

// ── Cadenza (docs/src/lib/cadenza) — the caption/timeline engine ────────────
// The same self-containment antibody as Vetrina, and stricter: Cadenza is the
// pure timing/caption core (engineering/decisions/2026-07-07-cadenza-caption-timeline.md)
// and is designed to SPIN OFF as a zero-dependency library. It owns no audio and
// no DOM and has NO peer-dep seam, so EVERY import must resolve inside the folder
// (`./x`); a bare specifier (npm/Lattice dep) or a `../` escape breaks the "zero
// Lattice deps / spin-off-able" promise the ADR repeatedly makes.
//
// ONE sanctioned dependency, by exact name: `@laticent/battuta`, the timing-track format that owns
// the `Word` / `Cue` / `CaptionTrack` types Cadenza produces. The owner ruled a shared library we
// own, carrying the format contract, a sanctioned dependency rather than a breach of the spin-off
// promise (2026-09-24-lattice-timing-track.md §6 and §9.1, Fork B). Exact match only: a subpath
// (`@laticent/battuta/x`), a relative `../battuta/` escape, or any other package still fails.
const CADENZA_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'cadenza');
const CADENZA_SANCTIONED_DEP = '@laticent/battuta';

// `dir` defaults to the real library; the unit test points it at a scratch folder to prove the
// gate bites.
function checkCadenzaBoundary(errors, dir = CADENZA_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: true, // node built-ins — allowed (SSR-safe core)
    allowBare: new Set([CADENZA_SANCTIONED_DEP]), // the LTT format — its one dependency (see above)
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Cadenza folder. The caption/timeline engine is ` +
      `spin-off-able (2026-07-07-cadenza-caption-timeline.md): every import must resolve inside ` +
      `docs/src/lib/cadenza/, and its one dependency is '${CADENZA_SANCTIONED_DEP}' by that exact ` +
      `name (2026-09-24-lattice-timing-track.md §6). Move shared code into the folder — Cadenza has no ` +
      `peer-dep seam and must not couple to the host.`,
  });
}

// ── Trama (docs/src/lib/trama) — the graph-chart library ────────────────────
// Trama's kernel, pipeline and every adapter ship as `fn.toString()` source (the CLI
// export's bootstrap script, the Studio worker), so a value import would be a free variable
// inside the shipped function. So Trama has NO dependencies at all, not even `node:`:
// every import resolves inside the folder, dagre arrives as an argument, and type-only
// imports are erased (2026-09-27-trama-graph-chart-library.md §2-§3).
const TRAMA_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'trama');
function checkTramaBoundary(errors, dir = TRAMA_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Trama folder. Trama ships its kernel and ` +
      `pipeline as serialized source, so it has no dependencies (dagre is passed in): every ` +
      `import must resolve inside docs/src/lib/trama/ ` +
      `(engineering/decisions/2026-09-27-trama-graph-chart-library.md).`,
  });
}

// ── Mosaico (docs/src/lib/mosaico) — the box-packing library ────────────────
// Mosaico's core is numbers in, rectangles out: the same code packs a collage on the CLI, in the
// browser and in a worker, so it has NO dependencies, not even `node:`. Measuring images and
// watching a container belong to adapters that arrive in a later slice
// (engineering/decisions/2026-10-16-mosaico-layout-library.md §1, §5).
const MOSAICO_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'mosaico');
function checkMosaicoBoundary(errors, dir = MOSAICO_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Mosaico folder. Mosaico's core is pure and ` +
      `dependency-free so it runs the same on the CLI, in the browser and in a worker: every ` +
      `import must resolve inside docs/src/lib/mosaico/ ` +
      `(engineering/decisions/2026-10-16-mosaico-layout-library.md §5).`,
  });
}

// ── Lastra (docs/src/lib/lastra) — the image library ─────────────────────────
// Lastra is bytes in, bytes out: the same header reader, cleaners, resize and writers run on the CLI, in the
// browser and in a worker, so it has NO dependencies, not even `node:`. Decoding with a canvas, reading a file
// and the `images:` words belong to Lattice, which calls it (engineering/decisions/2026-11-13-image-library.md §3).
const LASTRA_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'lastra');
function checkLastraBoundary(errors, dir = LASTRA_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    // The decoders (`@laticent/lastra/decode`) import the root by the package's own name, so the two entries
    // share one LastraError; a self-reference resolves inside the folder. Only under decode/: a root-entry file
    // that imported its own package by name would import itself.
    allowBareUnder: new Map([['@laticent/lastra', 'decode/']]),
    // decode/test-support.ts builds fixtures with node:fs and node:zlib for the decode tests. It is excluded
    // from the package's files, its declarations and check:lastra by name, and production code may not
    // import it.
    testHelpers: new Set(['decode/test-support.ts']),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Lastra folder. @laticent/lastra is pure and dependency-free so ` +
      `it runs the same on the CLI, in the browser and in a worker: every import must resolve inside ` +
      `docs/src/lib/lastra/ (engineering/decisions/2026-11-13-image-library.md §3).`,
  });
}

// ── One paginator (Fluid) ────────────────────────────────────────────────────────────────────
// A module that STAMPS a split page's role or run (a template, a concatenation or a literal
// `data-split-role="cover"`, `setAttribute` / markdown-it `attrSet`, a `dataset` write) is composing
// paginated pages. Fluid's plan deletes today's paginating paths phase by phase
// (engineering/decisions/2026-10-27-fluid-layout-library.md §8, "What each phase deletes"); this
// census keeps a new role/run stamper from appearing meanwhile. Every writer is listed with its count
// and why; an unlisted writer, a moved count and a stale entry all fail. WHAT IT DOES NOT SEE: a path
// that paginates without stamping role or run. The pane split (`installPaneSplit`, `arrangePanes`)
// and the Studio's `splitSlideInHalf` are such paths, so §8's deletion table tracks them by name, not
// this census. Readers (`/\sdata-split-role="body"/`, `[data-split-role=…]`, `hasAttribute`) are not
// writes. Scanned: lib/, docs/src/ (including .astro) and lattice.js, minus tests and generated files.
const SANCTIONED_PAGINATORS = [
  {
    file: 'lib/core/split-envelope.js',
    count: 2,
    why: 'the envelope composes COVER, BODY and CLOSING pages and stamps each one\'s role '
       + '(`withRole`). The Fluid connector takes this over at P1 and the entry moves with it.',
  },
  {
    file: 'lib/core/auto-split.js',
    count: 1,
    why: 'stamps `data-split-run` on every page of a run so the rail, the carousel signal and '
       + 'the re-numbering can find the run. Deleted with the Node string path at Fluid P6.',
  },
];

const PAGINATOR_WRITE_RES = [
  // a template stamp: `data-split-role="${role}"`
  /data-split-(?:role|run)=\\?["']?\$\{/g,
  // a concatenated stamp: 'data-split-role="' + role
  /data-split-(?:role|run)=\\?["']?['"`]\s*\+/g,
  // a literal stamp: <section data-split-role="cover". A regex reader spells it `\sdata-split-role=`
  // and a selector `[data-split-role=`, so a `\s` or `[` right before the name is a read.
  /(?<!\\s|\[)data-split-(?:role|run)=\\?"(?:cover|body|closing)\b/g,
  // DOM and markdown-it writes
  /(?:setAttribute|attrSet)\s*\(\s*['"`]data-split-(?:role|run)['"`]/g,
  /dataset(?:\.split(?:Role|Run)|\[\s*['"`]split(?:Role|Run)['"`]\s*\])\s*=(?!=)/g,
  /Object\.assign\s*\([^)]*\bdataset\b[^)]*\bsplit(?:Role|Run)\b/g,
];

function checkPaginationOwners(errors, sanctions = SANCTIONED_PAGINATORS, root = ROOT) {
  const files = [];
  listSourceFiles(path.join(root, 'lib'), files);
  listSourceFiles(path.join(root, 'docs', 'src'), files);
  // listSourceFiles skips `.astro`; a page component can write markup too.
  listFilesByExt(path.join(root, 'docs', 'src'), ['.astro'], files);
  const cli = path.join(root, 'lattice.js');
  if (fs.existsSync(cli)) files.push(cli);
  const found = new Map();
  for (const file of files) {
    const rel = relPosix(root, file);
    if (/\.generated\.[cm]?[jt]s$|\.test\.[cm]?[jt]sx?$|\.d\.ts$/.test(rel)) continue;
    const code = stripCodeComments(readCssSource(file));
    let n = 0;
    for (const re of PAGINATOR_WRITE_RES) n += [...code.matchAll(re)].length;
    if (n) found.set(rel, n);
  }
  const seen = new Set();
  for (const entry of sanctions) {
    if (seen.has(entry.file)) {
      errors.push(`SANCTIONED_PAGINATORS lists ${entry.file} twice — one entry silently shadows the other. Merge them.`);
    }
    seen.add(entry.file);
    if (!entry.why || !String(entry.why).trim()) {
      errors.push(`SANCTIONED_PAGINATORS entry ${entry.file} has no \`why\` — a sanctioned paginator states its reason (HARD RULE #1).`);
    }
  }
  const declared = new Map(sanctions.map((s) => [s.file, s]));
  for (const [rel, count] of found) {
    const entry = declared.get(rel);
    if (!entry) {
      errors.push(
        `${rel} stamps a split page's role or run (${count} write(s)), so it composes paginated pages — a ` +
        `new paginator. Fluid is the one paginator (engineering/decisions/2026-10-27-fluid-layout-library.md ` +
        `§8): build the pages through the Fluid connector, or, if this is genuinely a sanctioned path, add ` +
        `it to SANCTIONED_PAGINATORS in tools/check-ownership.js with its count and why.`,
      );
    } else if (entry.count !== count) {
      errors.push(
        `${rel} stamps a split page's role or run ${count} time(s), but SANCTIONED_PAGINATORS records ` +
        `${entry.count}. Update the count in the same change, and say why in the PR.`,
      );
    }
  }
  for (const entry of sanctions) {
    if (!found.has(entry.file)) {
      errors.push(
        `SANCTIONED_PAGINATORS lists ${entry.file}, which no longer stamps a split page — a stale entry. ` +
        `Delete it; the Fluid phase that removed the path removes its sanction (§8).`,
      );
    }
  }
}

// ── Fluido (docs/src/lib/fluido) — the fit-policy core ──────────────────────
// Fluido decides how content fits its box: facts about a rendered slide in, a decision out. The
// same code decides for the CLI, the browser previews and, from Fluid P2, a DOM adapter, so it has
// NO dependencies, not even `node:` (engineering/decisions/2026-10-27-fluid-layout-library.md §5.1).
const FLUIDO_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'fluido');
function checkFluidoBoundary(errors, dir = FLUIDO_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Fluido folder. Fluido's core is pure and ` +
      `dependency-free so every surface gets the same decision: every import must resolve inside ` +
      `docs/src/lib/fluido/ (engineering/decisions/2026-10-27-fluid-layout-library.md §5.1).`,
  });
}

// ── Squadra (docs/src/lib/squadra) — the lint-and-fix library ───────────────
// Squadra's core reads text a host hands it and returns findings and new text; it never reads a
// file and never touches the DOM, so the same rules and the same fix driver run in Node, the
// Studio and a worker (engineering/decisions/2026-10-26-squadra-lint-library/design.md §2.1). It
// has NO dependencies, not even `node:`: languages that need a parser arrive as plugins.
const SQUADRA_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'squadra');
function checkSquadraBoundary(errors, dir = SQUADRA_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Squadra folder. Squadra's core reads text and ` +
      `returns findings, the same in Node and the browser, so every import must resolve inside ` +
      `docs/src/lib/squadra/; a parser arrives as a language plugin ` +
      `(engineering/decisions/2026-10-26-squadra-lint-library/design.md §2.1).`,
  });
}

// ── Calco (docs/src/lib/calco) — the office-export library ──────────────────
// Calco's reader ships into a headless page as `fn.toString()` source, so a value import
// would be a free variable inside the shipped function. Like Trama it has NO dependencies,
// not even `node:`: JSZip and the font pinner arrive as arguments, and type-only
// imports are erased (2026-10-06-calco-office-export-library.md).
const CALCO_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'calco');
function checkCalcoBoundary(errors, dir = CALCO_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Calco folder. Calco ships its reader as ` +
      `serialized source and takes JSZip and the font pinner as arguments, so ` +
      `every import must resolve inside docs/src/lib/calco/ ` +
      `(engineering/decisions/2026-10-06-calco-office-export-library.md).`,
  });
}

// ── Tavola (docs/src/lib/tavola) — the live-collaboration engine ────────────
// Tavola knows peers and bytes; the Studio knows screens. The transport and the document are
// passed in, the way Trama takes dagre, so the core imports nothing outside its folder
// (engineering/decisions/2026-10-06-studio-live-collaboration.md §7.1). Third-party imports are
// sanctioned by exact name AND exact file, one adapter each:
//   adapters/trystero.ts  `trystero/nostr`  the transport (so the core stays transport-free)
//   adapters/yjs.ts       `yjs`, `y-protocols/awareness`, `lib0/decoding`, `lib0/encoding`  the awareness
//                         gate. Tavola's core must not replicate Yjs, so the bridge is the one production file
//                         that reads Yjs's awareness bytes, and `yjs` and `y-protocols` are optional peer
//                         dependencies of the package (2026-10-21-follow-over-tavola.md §5).
// Anywhere else in the folder those specifiers are violations too (test files may use them).
const TAVOLA_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'tavola');
const TAVOLA_ADAPTERS = {
  'adapters/trystero.ts': ['trystero/nostr'],
  'adapters/yjs.ts': ['yjs', 'y-protocols/awareness', 'lib0/decoding', 'lib0/encoding'],
};
function checkTavolaBoundary(errors, dir = TAVOLA_DIR, adapters = TAVOLA_ADAPTERS) {
  const sanctioned = new Set(Object.values(adapters).flat());
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: sanctioned,
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Tavola folder. Tavola takes its transport and ` +
      `document as arguments, so every import must resolve inside docs/src/lib/tavola/ ` +
      `(engineering/decisions/2026-10-06-studio-live-collaboration.md §7.1).`,
  });
  if (!fs.existsSync(dir)) return;
  const root = path.resolve(dir);
  for (const file of listPackageSources(root)) {
    if (TEST_FILE.test(file)) continue;
    const mine = new Set(adapters[path.relative(root, file).split(path.sep).join('/')] ?? []);
    const src = stripJsComments(readCssSource(file));
    for (const pattern of SUONO_SPEC_PATTERNS) {
      for (const m of src.matchAll(pattern)) {
        const spec = m[1];
        if (!sanctioned.has(spec) || mine.has(spec)) continue;
        const owners = Object.entries(adapters).filter(([, names]) => names.includes(spec)).map(([f]) => f);
        errors.push(
          `${relPosix(ROOT, file)} imports '${spec}'. Only ${owners.join(' and ')} may: ` +
          `the Tavola core stays free of the transport and of Yjs, and each adapter is the one ` +
          `sanctioned exception for its names (2026-10-06-studio-live-collaboration.md §7.1).`,
        );
      }
    }
  }
}

// ── Fuoco (docs/src/lib/fuoco) — the focus hub ──────────────────────────────
// Fuoco keeps every view of a document in step, and knows nothing about what the document is:
// the host passes its document model in as an outliner (2026-10-15-fuoco-focus-sync.md §12).
// Lattice's own slide outliner lives OUTSIDE the folder (docs/src/lib/deck-outline) for exactly
// that reason. So the core imports nothing outside its folder, not even `node:`; ONE sanctioned
// bare import, by exact name and exact file: `react` in the React adapter.
const FUOCO_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'fuoco');
const FUOCO_ADAPTER = path.join(FUOCO_DIR, 'react.ts');
function checkFuocoBoundary(errors, dir = FUOCO_DIR, adapter = FUOCO_ADAPTER) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(['react']),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Fuoco folder. Fuoco takes the document model ` +
      `as an outliner, so every import must resolve inside docs/src/lib/fuoco/; a host's own ` +
      `outliner (Lattice's is docs/src/lib/deck-outline) lives outside it ` +
      `(engineering/decisions/2026-10-15-fuoco-focus-sync.md §12).`,
  });
  if (!fs.existsSync(dir)) return;
  for (const file of listPackageSources(path.resolve(dir))) {
    if (TEST_FILE.test(file) || path.resolve(file) === path.resolve(adapter)) continue;
    const raw = readCssSource(file);
    // A triple-slash reference is a comment to the stripper, but an ambient dependency to tsc.
    for (const m of raw.matchAll(/^\s*\/\/\/\s*<reference\s+(?:types|path|lib)\s*=\s*["']([^"']+)["']/gm)) {
      errors.push(
        `${relPosix(ROOT, file)} has a triple-slash reference to '${m[1]}'. The Fuoco core declares ` +
          `no ambient types; import what it needs from inside docs/src/lib/fuoco/.`,
      );
    }
    const src = stripJsComments(raw);
    for (const pattern of SUONO_SPEC_PATTERNS) {
      for (const m of src.matchAll(pattern)) {
        if (m[1] !== 'react') continue;
        errors.push(
          `${relPosix(ROOT, file)} imports 'react'. Only ${relPosix(ROOT, adapter)} may: ` +
          `the Fuoco core is framework-free, and the React adapter is the one sanctioned exception.`,
        );
      }
    }
  }
}

// ── Veduta (docs/src/lib/veduta) — the windowed preview ────────────────────
// Veduta decides which units of a list a view should mount, at what fidelity and in what order,
// and knows nothing about what a unit is, what focus source drives it, or what mounts it
// (2026-10-16-preview-as-library-audit.md). A host plugs in its own focus (Lattice uses Fuoco) and
// its own connectors (the Studio's frame pool, the Playground's filmstrip), and those live OUTSIDE
// the folder. So the core imports nothing outside it, not even `node:`, and not `react`: it has no
// framework adapter yet.
const VEDUTA_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'veduta');
function checkVedutaBoundary(errors, dir = VEDUTA_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Veduta folder. Veduta takes its focus and its mounting ` +
      `from the host, so every import must resolve inside docs/src/lib/veduta/; Lattice's connectors live ` +
      `outside it (engineering/decisions/2026-10-16-preview-as-library-audit.md).`,
  });
  if (!fs.existsSync(dir)) return;
  for (const file of listPackageSources(path.resolve(dir))) {
    if (TEST_FILE.test(file)) continue;
    const raw = readCssSource(file);
    // A triple-slash reference is a comment to the stripper, but an ambient dependency to tsc.
    for (const m of raw.matchAll(/^\s*\/\/\/\s*<reference\s+(?:types|path|lib)\s*=\s*["']([^"']+)["']/gm)) {
      errors.push(
        `${relPosix(ROOT, file)} has a triple-slash reference to '${m[1]}'. The Veduta core declares ` +
          `no ambient types; import what it needs from inside docs/src/lib/veduta/.`,
      );
    }
  }
}

// ── Cenno (docs/src/lib/cenno) — popovers and detail cards ─────────────────
// Cenno places, opens and tracks a card next to an anchor and knows nothing about what the card
// says or what it points at: Lattice's chart reveal (which reads chart marks and builds their cards)
// lives OUTSIDE the folder (engineering/decisions/2026-11-16-cenno-popover-library.md §7). So the
// core imports nothing outside it, not even `node:`, and not `react`: it has no framework adapter yet.
const CENNO_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'cenno');
function checkCennoBoundary(errors, dir = CENNO_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Cenno folder. Cenno has no dependencies and knows ` +
      `nothing about Lattice, so every import must resolve inside docs/src/lib/cenno/; the chart reveal ` +
      `lives outside it (engineering/decisions/2026-11-16-cenno-popover-library.md §7).`,
  });
  if (!fs.existsSync(dir)) return;
  for (const file of listPackageSources(path.resolve(dir))) {
    if (TEST_FILE.test(file)) continue;
    const raw = readCssSource(file);
    // A triple-slash reference is a comment to the stripper, but an ambient dependency to tsc.
    for (const m of raw.matchAll(/^\s*\/\/\/\s*<reference\s+(?:types|path|lib)\s*=\s*["']([^"']+)["']/gm)) {
      errors.push(
        `${relPosix(ROOT, file)} has a triple-slash reference to '${m[1]}'. The Cenno core declares ` +
          `no ambient types; import what it needs from inside docs/src/lib/cenno/.`,
      );
    }
  }
}

// ── Filo (docs/src/lib/filo) — one undo history per document ────────────────
// Filo records every change to a document as an invertible patch and knows nothing about what
// the document is or which views edit it: the Studio's glue (the commit path, the root keymap,
// the Fuoco reveal) lives OUTSIDE the folder (engineering/decisions/2026-10-27-filo-undo-history.md
// §3). So the core imports nothing outside it, not even `node:`, and not `react`: it has no
// framework adapter yet.
const FILO_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'filo');
function checkFiloBoundary(errors, dir = FILO_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Filo folder. Filo takes the document as text ` +
      `and knows nothing about the Studio, so every import must resolve inside docs/src/lib/filo/; ` +
      `the Studio's glue lives outside it (engineering/decisions/2026-10-27-filo-undo-history.md §3).`,
  });
  if (!fs.existsSync(dir)) return;
  for (const file of listPackageSources(path.resolve(dir))) {
    if (TEST_FILE.test(file)) continue;
    const raw = readCssSource(file);
    // A triple-slash reference is a comment to the stripper, but an ambient dependency to tsc.
    for (const m of raw.matchAll(/^\s*\/\/\/\s*<reference\s+(?:types|path|lib)\s*=\s*["']([^"']+)["']/gm)) {
      errors.push(
        `${relPosix(ROOT, file)} has a triple-slash reference to '${m[1]}'. The Filo core declares ` +
          `no ambient types; import what it needs from inside docs/src/lib/filo/.`,
      );
    }
  }
}

// ── Ordito (docs/src/lib/ordito) — balanced-HTML string walking ─────────────
// A shared package holds only what reads the string it is given, so the engine and a plugin can both depend on it
// without either depending on the other (engineering/decisions/2026-11-01-plugin-contract-hollywood.md §5). It
// imports nothing outside its folder, not even `node:`. Tests may import their runner and a highlighter.
const ORDITO_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'ordito');
function checkOrditoBoundary(errors, dir = ORDITO_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Ordito folder. @laticent/ordito reads only the string it is ` +
      `given and depends on nothing, so the engine and the plugins can share it; every import must resolve inside ` +
      `docs/src/lib/ordito/ (2026-11-01-plugin-contract-hollywood.md §5).`,
  });
}

// ── Segno Languages (docs/src/lib/segno-languages) — the deck model ───────────
// S0 and S1 of the Segno deck pipeline (engineering/decisions/2026-10-22-segno-deck-pipeline.md §D4): a sibling
// package the engine, the linter and the Studio all read slide structure through. It takes the host's block rules
// as data (lib/core/deck-model.mjs wires Lattice's plugins in), so it imports nothing outside its folder, not even
// `node:`, and not markdown-it, whose rules it ports. Tests may import their runner.
const SEGNO_LANGUAGES_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'segno-languages');
function checkSegnoLanguagesBoundary(errors, dir = SEGNO_LANGUAGES_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}', which escapes the Segno Languages folder. @laticent/segno-languages/markdown takes the host's ` +
      `block rules as options and depends on nothing; every import must resolve inside docs/src/lib/segno-languages/ ` +
      `(2026-10-22-segno-deck-pipeline.md §D4).`,
  });
}

// ── Filo's commit path and the one undo history (HARD RULE-adjacent; §3.2 rule 6) ──
// engineering/decisions/2026-10-27-filo-undo-history.md §3.2 rule 6: every write to the deck source
// goes through the commit path, and no Studio surface keeps an undo stack of its own beside Filo's.
// Without this, the next modal ships its own `history()` and ⌘Z splits again. Two halves:
//   · `setSourceRaw` (React's raw setter for the deck source) appears in StudioShell.tsx only inside
//     the `filo:commit-path begin` / `end` block, where every setter stamps an intent;
//   · no file under the Studio's editors imports an undo stack (`history()` from @codemirror/commands,
//     `prosemirror-history`, `closeHistory`, `historyKeymap`, `yUndoManagerKeymap`) or binds `Mod-z`,
//     except an entry below, each with its reason. Each slice that moves a surface onto Filo removes
//     its entry, and the gate fails on a stale one.
const FILO_COMMIT_SHELL = path.join(ROOT, 'docs', 'src', 'components', 'studio', 'StudioShell.tsx');
const FILO_UNDO_ROOTS = [path.join(ROOT, 'docs', 'src', 'components', 'studio'), path.join(ROOT, 'docs', 'src', 'lib', 'compose')];
const UNDO_STACK_RE = /\bfrom\s+['"]prosemirror-history['"]|\bimport\(\s*['"]prosemirror-history['"]|\bcloseHistory\b|\bhistoryKeymap\b|\byUndoManagerKeymap\b|\bUndoManager\b|['"](?:(?:Shift|Mod|Ctrl|Cmd|Meta|Alt)-)+[zZyY]['"]|\bimport\s*\{[^}]*\bhistory\b[^}]*\}\s*from\s*['"]@codemirror\/commands['"]/;
// A namespace or dynamic import of @codemirror/commands reaches `history` as a member call.
const CM_COMMANDS_RE = /['"]@codemirror\/commands['"]/;
const MEMBER_HISTORY_RE = /\.\s*history\s*\(/;
// Comments out, strings kept: a glob like '**/*.ts' in a string must not open a "comment".
const COMMENT_OR_STRING_RE = /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const SANCTIONED_UNDO_STACKS = Object.freeze([
  {
    file: 'docs/src/components/studio/live/live-controller.ts',
    why: 'A live session undoes per person through Y.UndoManager (Filo note §6.2, owner decision). ' +
      'The binding keeps its own keymap inside the editor; the Studio root reaches the same manager ' +
      'through LiveCollab.undo/redo, so there is still one undo per surface.',
  },
  {
    file: 'docs/src/components/studio/CodeField.tsx',
    why: 'Code fields in Foundry, FinishStudio, LayoutStudio and CraftLab edit their own documents and ' +
      'keep CodeMirror\'s history until Filo slice 7; the root keymap leaves them alone (a contenteditable ' +
      'owns its keys).',
  },
]);

function listUndoScanFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) listUndoScanFiles(p, out);
    else if (/\.(?:ts|tsx|js|mjs)$/.test(ent.name) && !TEST_FILE.test(ent.name)) out.push(p);
  }
  return out;
}

function checkFiloCommitPath(errors, { shell = FILO_COMMIT_SHELL, roots = FILO_UNDO_ROOTS, sanctioned = SANCTIONED_UNDO_STACKS } = {}) {
  if (fs.existsSync(shell)) {
    const lines = fs.readFileSync(shell, 'utf8').split('\n');
    let inBlock = false;
    lines.forEach((line, i) => {
      if (/filo:commit-path begin/.test(line)) inBlock = true;
      else if (/filo:commit-path end/.test(line)) inBlock = false;
      else if (!inBlock && /\bsetSourceRaw\b/.test(line) && !/const \[source, setSourceRaw\] = React\.useState/.test(line)) {
        errors.push(
          `${relPosix(ROOT, shell)}:${i + 1} calls setSourceRaw outside the filo:commit-path block. Every ` +
            `write to the deck source goes through setSource(next, intent) or another commit-path setter, so ` +
            `Filo records it with a label (engineering/decisions/2026-10-27-filo-undo-history.md §3.2).`,
        );
      }
    });
    if (inBlock) {
      errors.push(
        `${relPosix(ROOT, shell)} opens a filo:commit-path block that never closes. Without its end marker ` +
          `every line after it would pass the setSourceRaw check.`,
      );
    }
  }
  const allowed = new Map(sanctioned.map((e) => [e.file, e]));
  const hit = new Set();
  for (const root of roots) {
    for (const file of listUndoScanFiles(root)) {
      const rel = relPosix(ROOT, file);
      const src = readCssSource(file).replace(COMMENT_OR_STRING_RE, (_m, str) => str ?? '');
      if (!UNDO_STACK_RE.test(src) && !(CM_COMMANDS_RE.test(src) && MEMBER_HISTORY_RE.test(src))) continue;
      if (allowed.has(rel)) {
        hit.add(rel);
        continue;
      }
      errors.push(
        `${rel} keeps an undo stack of its own (history(), prosemirror-history, closeHistory, an undo keymap ` +
          `or a Mod-z binding). The Studio has one undo history, Filo: commit through the shell's commit path ` +
          `and let the root keymap own ⌘Z. A surface that must keep its own goes on SANCTIONED_UNDO_STACKS ` +
          `with its reason (engineering/decisions/2026-10-27-filo-undo-history.md §3.2 rule 6).`,
      );
    }
  }
  for (const e of sanctioned) {
    if (!hit.has(e.file)) {
      errors.push(
        `SANCTIONED_UNDO_STACKS lists ${e.file}, which no longer keeps an undo stack (or no longer exists). ` +
          `Remove the stale entry: the list only ever shrinks as surfaces move onto Filo.`,
      );
    }
  }
}

// ── Suono (docs/src/lib/suono) — the audio playback/sequencing engine ───────
// The same self-containment antibody as Cadenza, plus a HARDER security invariant
// baked into the design (engineering/decisions/2026-07-12-suono-audio-library.md):
// Suono is bytes-only — it holds no network, no key, no remote import — so every
// import must resolve inside the folder (`./x`) or be a `node:` built-in. A bare
// specifier or a `../` escape both breaks the spin-off promise AND risks dragging
// the network/key concern back over the boundary this library exists to keep out.
const SUONO_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'suono');
// Collect a module specifier from EVERY import form, not just the tidy static `… from 'x'` — a
// red-team pass showed the single-`from` regex let a real host/remote coupling slip through as a
// side-effect import (`import 'x'`), a dynamic `import('x')`, or a `require('x')`. Each pattern
// captures the specifier in group 1.
// Strip comments before scanning so (a) a `;` hidden in a comment between `import` and `from` can't
// stop the gap-match and let a real host import slip, and (b) an `import … from '…'` sitting INSIDE a
// block/line comment can't false-positive. (A `//` inside a string like 'http://x' gets truncated,
// but the import is still flagged — over-catching a security boundary is safe; under-catching isn't.)
//
// The literals are found by the TypeScript PARSER, not by a regex. The regex this replaced paired a
// `/*` inside a STRING with the next real `*/`, and erased the code between them — including any
// import there, which then escaped every pattern below (#2347 checker, item g); it was doing that in
// seven live files, player-core.mjs among them. The parser knows a string, a template, a regex
// literal and JSX text from code, and comments are stripped only between them. Each comment is
// blanked to spaces, line breaks kept, so the `[\n;{}(]` anchors and line numbers still line up.
// Without `typescript` installed it falls back to the regex.
function stripJsComments(src) {
  let ts;
  try {
    ts = require('typescript');
  } catch {
    return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '');
  }
  if (!src.includes('/*') && !src.includes('//')) return src; // nothing to strip — skip the parse
  const cached = STRIP_CACHE.get(src);
  if (cached !== undefined) return cached;
  // The parser marks only the LITERALS — strings, templates, regexes, JSX text — which is all it has
  // to know; a comment can only sit outside them. `forEachChild` allocates nothing, so this costs one
  // parse per file, where a per-token walk (`getChildren`) doubled the whole gate run.
  const sf = ts.createSourceFile('x.tsx', src, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const K = ts.SyntaxKind;
  const LITERAL = new Set([K.StringLiteral, K.NoSubstitutionTemplateLiteral, K.TemplateExpression, K.RegularExpressionLiteral, K.JsxText]);
  const spans = [];
  const walk = (node) => {
    if (LITERAL.has(node.kind)) {
      spans.push([node.getStart(sf), node.end]);
      return; // a template's `${}` code is left as it is: over-reading a comment there is the safe side
    }
    ts.forEachChild(node, walk);
  };
  ts.forEachChild(sf, walk);
  spans.sort((x, y) => x[0] - y[0]);
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  const stripGap = (gap) => gap.replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g, blank);
  let out = '';
  let at = 0;
  for (const [start, end] of spans) {
    if (start < at) continue;
    out += stripGap(src.slice(at, start)) + src.slice(start, end);
    at = end;
  }
  out += stripGap(src.slice(at));
  if (STRIP_CACHE.size > 5000) STRIP_CACHE.clear();
  STRIP_CACHE.set(src, out);
  return out;
}
// Several gates strip the same file (Ajv and AudioPlayback both walk lib/ and docs/src/).
const STRIP_CACHE = new Map();
const SUONO_SPEC_PATTERNS = [
  // import/export … from 'x'. Gap is `[^;=`]*?`: crosses NEWLINES (catches a multi-line `{ … }` wrap)
  // but stops at `;` (statement boundary), `=` (an `export const X = …` assignment, not an import), or
  // a backtick (a template literal that merely CONTAINS import-like text) — the false-positive shapes
  // the round-3 red team found. A real import/re-export never has `=`/backtick before its `from`.
  // The leading anchor is `(?:^|[\n;{}(])` — not just `^|\n` — so a top-level import placed AFTER
  // another statement on the same line (`const x=0;import three from 'three'`) is still caught; the
  // Anima adversarial trio (H1) showed the newline-only anchor let that valid ESM escape every pattern.
  /(?:^|[\n;{}(])\s*(?:import|export)\b[^;=`]*?\bfrom\s*['"]([^'"]+)['"]/g,
  /(?:^|[\n;{}(])\s*import\s+['"]([^'"]+)['"]/g,                      // side-effect import 'x'
  /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]/g,                    // dynamic import('x') / require('x')
];

function checkSuonoBoundary(errors, dir = SUONO_DIR) {
  if (!fs.existsSync(dir)) return; // library not present — nothing to guard
  for (const file of listSourceFiles(dir)) {
    const rel = relPosix(ROOT, file);
    const base = path.basename(file);
    if (base.endsWith('.test.ts') || base.endsWith('.test.js')) continue; // tests use the dev runner (vitest), not host coupling
    const src = stripJsComments(readCssSource(file));
    const seen = new Set();
    for (const pattern of SUONO_SPEC_PATTERNS) {
      for (const m of src.matchAll(pattern)) {
        const spec = m[1];
        if (staysInFolder(dir, file, spec)) continue; // in-folder relative — fine
        if (spec.startsWith('node:')) continue; // node built-in — allowed (SSR-safe core)
        if (seen.has(spec)) continue; // don't double-report a spec two patterns both matched
        seen.add(spec);
        errors.push(
          `${rel} imports '${spec}', which escapes the Suono folder. The audio engine is zero-dependency, ` +
          `bytes-only, and spin-off-able (2026-07-12-suono-audio-library.md): every import (static, ` +
          `side-effect, dynamic \`import()\`, or \`require()\`) must resolve inside docs/src/lib/suono/ ` +
          `(\`./x\`). Move shared code into the folder — Suono has no peer-dep seam and must not couple ` +
          `to the host (or reach the network/a key).`,
        );
      }
    }
  }
}

// ── Battuta (docs/src/lib/battuta) — the Lattice Timing Track format ─────────────
// The format package every timing library may import (2026-09-24-lattice-timing-track.md §6),
// which is exactly why it must import NOTHING: a dependency here becomes a dependency of Cadenza
// today and of Vetrina and Suono when their gates open. So it gets the strictest rule in this file
// — the Suono pattern set (static, side-effect, dynamic `import()` and `require()`), with no
// `node:` exemption either, because a format's reference implementation must run anywhere JSON
// does. In-folder `./x` only.
const BATTUTA_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'battuta');

// `dir` defaults to the real package; the unit test points it at a scratch folder.
function checkBattutaBoundary(errors, dir = BATTUTA_DIR) {
  checkStrictPackageImports(errors, dir, {
    allowNode: false,
    allowBare: new Set(),
    describe: (rel, spec) =>
      `${rel} imports '${spec}'. Battuta, the LTT format package, imports NOTHING outside its own folder — ` +
      `not an npm package, not a \`node:\` built-in, not a \`../\` sibling — because every timing ` +
      `library may depend on it, so anything it imports they inherit (2026-09-24-lattice-timing-track.md §6). ` +
      `Keep the format pure data and pure functions, in docs/src/lib/battuta/.`,
  });
}

// ── Anima (docs/src/lib/anima) — the animation core ─────────────────────────
// Same self-containment antibody as Cadenza/Suono: Anima is the pure animation core
// (engineering/decisions/2026-07-17-anima-animation-library.md) — a scene spec → a
// timeline of engine-neutral snapshots — designed to spin off as a zero-dependency,
// no-DOM/no-WebGL library. It has NO peer-dep seam in Stage 1 (a backend's engine dep,
// e.g. `three`, lands later behind ANIMA_ADAPTER_DEPS), so EVERY import must resolve
// inside the folder (`./x`) or be a `node:` built-in. Reuses the robust multi-form Suono
// specifier patterns — catches side-effect / dynamic `import()` / `require()` / multi-line
// escapes, not just the tidy single-line `from` (the precise shape a lazy backend's
// `import('three')` would take).
const ANIMA_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'anima');
// The sanctioned engine dep each BACKEND adapter may import — kept OUT of the pure core.
// Everything not listed here (the whole core) may import only in-folder relatives + `node:`;
// a listed backend file may additionally import its ONE engine dep. Keyed by anima-relative
// path. A backend that imports an unlisted bare dep — or the core importing ANY — fails.
const ANIMA_ADAPTER_DEPS = {
  'backends/zdog.ts': ['zdog'],
  // The stroke-reveal backend, on anime.js v4 (2026-09-02-frame-model-for-motion.md). TWO
  // specifiers rather than one because the subpath import is deliberate: `animejs/svg` pulls
  // only the drawable helper, measured 1,773 bytes raw (754 gzip) smaller than reaching it
  // off the package root. Replaced `backends/vivus.ts: ['vivus']` — Vivus drove the whole
  // figure off one progress scalar (no per-element windows), destructively rewrote the
  // untrusted asset via its Pathformer, and needed `getTotalLength()`, so its draw channel
  // silently no-opped in jsdom and no test could see it.
  'backends/drawable.ts': ['animejs', 'animejs/svg'],
};

function checkAnimaBoundary(errors) {
  if (!fs.existsSync(ANIMA_DIR)) return; // library not present — nothing to guard
  for (const file of listSourceFiles(ANIMA_DIR)) {
    const rel = relPosix(ROOT, file);
    const relInLib = relPosix(ANIMA_DIR, file);
    const base = path.basename(file);
    if (base.endsWith('.test.ts') || base.endsWith('.test.js')) continue; // tests use vitest, not host coupling
    const allowed = ANIMA_ADAPTER_DEPS[relInLib] || [];
    const src = stripJsComments(readCssSource(file));
    const seen = new Set();
    for (const pattern of SUONO_SPEC_PATTERNS) {
      for (const m of src.matchAll(pattern)) {
        const spec = m[1];
        if (spec.startsWith('.')) {
          // A relative import must resolve INSIDE the anima folder — so `./x` and an
          // intra-lib `../x` (a backend reaching the core) are fine, but a `../../lib/host`
          // escape is not (it resolves outside ANIMA_DIR).
          const resolved = path.resolve(path.dirname(file), spec);
          if (resolved === ANIMA_DIR || resolved.startsWith(ANIMA_DIR + path.sep)) continue;
        } else {
          if (spec.startsWith('node:')) continue; // node built-in — allowed (SSR-safe core)
          if (allowed.includes(spec)) continue; // this backend's sanctioned engine dep
        }
        if (seen.has(spec)) continue; // don't double-report a spec two patterns both matched
        seen.add(spec);
        errors.push(
          `${rel} imports '${spec}', which escapes the Anima folder. The animation CORE is ` +
            `zero-dependency and spin-off-able (2026-07-17-anima-animation-library.md): every import ` +
            `(static, side-effect, dynamic \`import()\`, or \`require()\`) must resolve inside ` +
            `docs/src/lib/anima/ (\`./x\` or an intra-lib \`../x\`) or be a \`node:\` built-in. A backend ` +
            `may import ONLY its sanctioned engine dep (ANIMA_ADAPTER_DEPS).`,
        );
      }
    }
  }
}

// ── Lente (docs/src/lib/lente) — the reader-lens engine ─────────────────────
// Same self-containment antibody as Cadenza/Suono: Lente is the pure reader-lens core
// (engineering/decisions/2026-07-13-lente-reader-lenses.md), designed to spin off as a
// zero-dependency, no-DOM library. It has NO peer-dep seam, so EVERY import must resolve
// inside the folder (`./x`); a bare specifier or a `../` escape breaks the spin-off-able
// promise. Reuses the robust multi-form Suono specifier patterns.
const LENTE_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'lente');

/**
 * ajv STAYS OUT OF `lib/`. The manifest-schema gate's one safety property, gated
 * rather than asserted.
 *
 * `tools/manifest-schemas.js` is the only module that may require ajv, and it lives
 * in `tools/`, which `package.json` `files` does not publish. A `require('ajv')` in
 * `lib/` would therefore ship a DEVdependency to consumers — `@laticent/lattice` would
 * throw on import for anyone who installed it — and esbuild would inline a validator
 * into the browser bundles that `lib/layout` and `lib/forms` feed.
 *
 * The temptation is real and already one import away: docs/src/components/studio/
 * Foundry.tsx validates AI-authored manifests in the browser through a hand-written
 * validator, and "why not use the real one?" is the most natural follow-up this gate's
 * own existence invites. The honest answer is that the real one is 3 MB of dev
 * tooling. That answer needs a gate, not a comment — a boundary held only by prose
 * fails exactly the way the schemas this gate checks used to: silently, and past
 * every other check.
 *
 * NOTE the scope. This is about the ajv LIBRARY, not about schema JSON, which
 * lib/layout/gate.js deliberately requires and ships to the Studio.
 */
// `dirs` exists for the suite: its probes go in a temp dir, never the live tree, because
// a probe written into lib/ is read (then vanishes) under every parallel test walking lib/.
function checkAjvBoundary(errors, dirs = [LIB_DIR, path.join(ROOT, 'docs', 'src')]) {
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of listSourceFiles(dir)) {
      const rel = relPosix(ROOT, file);
      const src = stripJsComments(readCssSource(file));
      // Dedupe per file, like checkSuonoBoundary: one module importing ajv two
      // ways is one defect, not two error lines.
      const seen = new Set();
      for (const pattern of SUONO_SPEC_PATTERNS) {
        for (const m of src.matchAll(pattern)) {
          const spec = m[1];
          // The ajv PACKAGE FAMILY, not just `ajv`. `ajv-formats` and
          // `ajv-keywords` are the same devDependency leak wearing a different
          // name, and matching only `ajv` / `ajv/` waved both straight through.
          if (!/^ajv(-[a-z]+)?(\/|$)/.test(spec)) continue;
          if (seen.has(spec)) continue;
          seen.add(spec);
          errors.push(
            `${rel} imports '${spec}'. The ajv family is a devDependency and may be required ONLY from tools/ ` +
            '(tools/manifest-schemas.js). tools/ is not in package.json `files`, so an ajv import here ' +
            'ships a missing dependency to every consumer of the published package and inlines a 3 MB ' +
            'validator into the browser bundle. Validate manifests at BUILD time instead, or hand the ' +
            'browser a narrow hand-written check as docs/src/components/studio/Foundry.tsx does.',
          );
        }
      }
    }
  }
}

function checkLenteBoundary(errors, dir = LENTE_DIR) {
  if (!fs.existsSync(dir)) return; // library not present — nothing to guard
  for (const file of listSourceFiles(dir)) {
    const rel = relPosix(ROOT, file);
    const base = path.basename(file);
    if (base.endsWith('.test.ts') || base.endsWith('.test.js')) continue; // tests use the dev runner (vitest), not host coupling
    const src = stripJsComments(readCssSource(file));
    const seen = new Set();
    for (const pattern of SUONO_SPEC_PATTERNS) {
      for (const m of src.matchAll(pattern)) {
        const spec = m[1];
        if (staysInFolder(dir, file, spec)) continue; // in-folder relative — fine
        if (spec.startsWith('node:')) continue; // node built-in — allowed (SSR-safe core)
        if (seen.has(spec)) continue;
        seen.add(spec);
        errors.push(
          `${rel} imports '${spec}', which escapes the Lente folder. The reader-lens engine is ` +
          `zero-dependency, no-DOM, and spin-off-able (2026-07-13-lente-reader-lenses.md): every import ` +
          `(static, side-effect, dynamic \`import()\`, or \`require()\`) must resolve inside ` +
          `docs/src/lib/lente/ (\`./x\`). In particular the read path (project.ts) must never reach the ` +
          `suggester (suggest.ts) except through the folder's own exports. Move shared code into the folder.`,
        );
      }
    }
  }
}

// ── Segno (docs/src/lib/segno) — the grammar engine ─────────────────────────
// Same self-containment antibody as Lente: Segno is the grammar engine and the inline notation
// (engineering/decisions/2026-09-28-segno-unified-inline-notation.md), shipped as a
// zero-dependency, no-DOM library that lib/ consumes through its dist. EVERY import must
// resolve inside the folder (`./x`). Tests are exempt: they deliberately import the shipped
// kernels (lib/core/chart-values.js, gantt-time.js) to prove Segno reads numbers and times the
// way the engine does today.
const SEGNO_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'segno');

function checkSegnoBoundary(errors, dir = SEGNO_DIR) {
  if (!fs.existsSync(dir)) return;
  for (const file of listSourceFiles(dir)) {
    const rel = relPosix(ROOT, file);
    const base = path.basename(file);
    if (base.endsWith('.test.ts') || base.endsWith('.test.js')) continue;
    const src = stripJsComments(readCssSource(file));
    const seen = new Set();
    for (const pattern of SUONO_SPEC_PATTERNS) {
      for (const m of src.matchAll(pattern)) {
        const spec = m[1];
        if (staysInFolder(dir, file, spec)) continue; // `./x` stays; `./../x` does not
        if (seen.has(spec)) continue;
        seen.add(spec);
        errors.push(
          `${rel} imports '${spec}', which escapes the Segno folder. The grammar engine is ` +
          'zero-dependency and no-DOM (2026-09-28-segno-unified-inline-notation.md): every import must ' +
          'resolve inside docs/src/lib/segno/ (`./x`). Move shared code into the folder, or pass it in.',
        );
      }
    }
  }
}

// ── Audio playback boundary — Suono is the ONLY WebAudio player ──────────────
// Suono (docs/src/lib/suono) owns ALL real audio playback. No other module may
// create a raw AudioContext or drive voice-model's imperative playback
// (`.speak({…})` / `.playBlob()`) — those are the hand-rolled scheduler Suono
// replaced (2026-07-12-suono-audio-library.md §slice 2). Consumers build a
// `stage.sequence({ produce: voice.synthOne, … })` instead (read-aloud.ts,
// cadenza.astro). Both files that were once grandfathered here are gone from the
// list: voice-model.js became a byte source in slice 2c-final, and
// drawing-board-practice.js was deleted with the Drawing Board's route
// (2026-07-03-studio-succession.md P5). The allowlist reached zero and stays there.
// Allowlist + anti-rot (same shape as #22): a NEW violator fails (migrate it to
// Suono), and a stale entry — a listed file that no longer plays audio — fails,
// so the list can't silently rot.
const RAW_AUDIO_PATTERNS = [
  /\bnew\s+(?:window\.)?AudioContext\s*\(/, // raw WebAudio context
  /\bnew\s+(?:window\.)?webkitAudioContext\s*\(/,
  /\bwindow\.webkitAudioContext\b/, // the `AC = window.AudioContext || window.webkitAudioContext` fallback
  /\.playBlob\s*\(/, // voice-model's blob playback
  /\.speak\s*\(\s*\{/, // voice-model's OBJECT-arg speak({text,…}) — NOT speechSynthesis.speak(utterance)
];
// Slice 2c-final (voice-model → byte-source only) emptied this: voice-model.js no longer creates a
// raw AudioContext or plays audio (it produces bytes; Suono plays), and the frozen Drawing Board's
// read-aloud/audition were stripped. The allowlist is now ZERO — all audio playback goes through
// Suono, and this gate keeps it that way (a NEW raw-audio consumer fails outright; nothing is
// grandfathered anymore). Keep the gate; a re-added entry needs a real, dated retirement reason.
const SANCTIONED_LEGACY_AUDIO = [];
function collectAudioSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue; // hidden = cache/staging, never source
    const p = path.join(dir, e.name);
    if (e.isDirectory()) collectAudioSourceFiles(p, out);
    else if (/\.(?:js|ts|tsx|mjs|cjs|astro)$/.test(e.name)) out.push(p); // include .astro (cadenza's inline script)
  }
  return out;
}
function checkAudioPlaybackBoundary(errors) {
  const DOCS_SRC = path.join(ROOT, 'docs', 'src');
  const SUONO_REL = 'docs/src/lib/suono';
  const sanctioned = new Map(SANCTIONED_LEGACY_AUDIO.map((s) => [s.file, s]));
  const seen = new Set();
  for (const file of collectAudioSourceFiles(DOCS_SRC)) {
    const rel = relPosix(ROOT, file);
    if (rel.endsWith('.test.ts') || rel.endsWith('.test.js')) continue; // tests mock the engine, not a real player
    if (rel === SUONO_REL || rel.startsWith(`${SUONO_REL}/`)) continue; // Suono IS the player
    const src = stripJsComments(readCssSource(file));
    if (!RAW_AUDIO_PATTERNS.some((re) => re.test(src))) continue;
    seen.add(rel);
    if (!sanctioned.has(rel)) {
      errors.push(
        `${rel} creates a raw AudioContext or drives voice-model playback (\`.speak({…})\` / ` +
        `\`.playBlob()\`) outside Suono. All audio playback goes through the Suono library ` +
        `(docs/src/lib/suono, 2026-07-12-suono-audio-library.md): build a ` +
        `\`stage.sequence({ produce: voice.synthOne, … })\` as read-aloud.ts and cadenza.astro do. If ` +
        `this is a frozen surface being retired (not migrated), add it to SANCTIONED_LEGACY_AUDIO in ` +
        `tools/check-ownership.js with the retirement reason.`,
      );
    }
  }
  for (const s of SANCTIONED_LEGACY_AUDIO) {
    if (!seen.has(s.file)) {
      errors.push(
        `stale legacy-audio sanction in tools/check-ownership.js — ${s.file} no longer creates a raw ` +
        `AudioContext or calls voice-model playback. Remove its SANCTIONED_LEGACY_AUDIO entry so the ` +
        `allowlist stays honest (the surface was retired or migrated to Suono).`,
      );
    }
  }
}

// The gesture alphabet is a CURATED vocabulary, not a motion library: a gesture
// earns its place by carrying a distinct MEANING the eye reads (§6.1), so the
// `Gesture` union in stage.ts is frozen to exactly this registry. Adding one is
// an allowlist edit that forces the "what meaning?" question — a NEW member in
// the type that isn't sanctioned fails, and a stale sanction the type dropped
// fails, so the two can't drift.
// Two families, and the second one earned its place by naming something the first
// cannot. The original five are all about the TOUR's own state — hello, look here,
// it worked, it failed, careful. None of them can name a piece of the host's PROSE,
// so a pointer whose only verb is "go somewhere" says "this" by traveling, which is
// why the Guide rung read as a karaoke follower. The DEICTIC four are chosen by the
// SHAPE of the thing being named, which is what makes the variety motivated rather
// than a die roll, and each one's cursor rests where its own stroke ends.
const SANCTIONED_GESTURES = {
  wave: 'greeting / hello (the opening flourish)',
  circle: '"look here / this just rendered" — a glow on the bounding box + the cursor orbiting it',
  check: 'success / done / correct',
  cross: 'wrong / rejected / deleted',
  shake: '"no — careful / try again" (universal negation)',
  underline: '"this line" — a stroke swept along the baseline of one line of text (deictic)',
  wash: '"these words" — a highlighter band per line rect of a phrase inside a longer block (deictic)',
  bracket: '"this whole block" — a soft outline just outside a multi-line block or card (deictic)',
  tap: '"this one" — a ripple on something small and discrete, where a ring would be a dot (deictic)',
  // Added 2026-09-27 for the expressive delivery's `enter` act (engineering/decisions/
  // 2026-09-27-delivery-styles-and-component-scenes.md §7): no rect-built stroke can say "this line
  // moved like this" about a chart series, and bracketing a line names its box, not its shape.
  trace: '"follow this line" — a stroke drawn through a series\' points in order, the hand riding it (deictic)',
  // Added 2026-09-27 with the Guide storyboards (engineering/decisions/2026-09-27-guide-storyboards.md §4):
  // the owner asked for circles and ellipses on anything, and for a comparison said as a relation.
  encircle: '"this one, among many" — a hand-drawn loop fitted to the target, a circle or an ellipse (deictic)',
  connect: '"from this to that" — a curved arrow from one part to another, the hand traveling it (deictic)',
};

function checkSanctionedGestures(errors) {
  const stage = path.join(VETRINA_DIR, 'stage.ts');
  if (!fs.existsSync(stage)) return; // library not present
  const src = fs.readFileSync(stage, 'utf8');
  const decl = src.match(/export\s+type\s+Gesture\s*=\s*([^;]+);/);
  if (!decl) {
    errors.push(
      `Vetrina: could not find the \`export type Gesture = …\` union in docs/src/lib/vetrina/stage.ts — ` +
      `the SANCTIONED_GESTURES gate can't verify the frozen alphabet (§6.1). Restore the declaration.`,
    );
    return;
  }
  const declared = new Set((decl[1].match(/'([a-z]+)'/g) || []).map((s) => s.replace(/'/g, '')));
  const sanctioned = new Set(Object.keys(SANCTIONED_GESTURES));
  for (const g of declared) {
    if (!sanctioned.has(g)) {
      errors.push(
        `Vetrina: gesture '${g}' is declared in the Gesture union but not in SANCTIONED_GESTURES ` +
        `(§6.1 / HARD RULE #15). A gesture earns its place by carrying a distinct MEANING — add '${g}' ` +
        `to SANCTIONED_GESTURES in tools/check-ownership.js with the meaning it says, or drop it.`,
      );
    }
  }
  for (const g of sanctioned) {
    if (!declared.has(g)) {
      errors.push(
        `Vetrina: SANCTIONED_GESTURES lists '${g}', but the Gesture union in stage.ts no longer declares ` +
        `it — remove the stale entry so the frozen alphabet stays honest (§6.1).`,
      );
    }
  }
}

// ── Runner ────────────────────────────────────────────────────────────────

// Prose-density coverage — every TEXT-BEARING layout declares a `density` word
// budget, or is on the exempt allowlist with its reason. Without this gate the
// 26 hand-set budgets silently rot and a NEW prose layout ships unbudgeted with
// no error (the red-team's #4). Allowlist + anti-rot, same shape as #20/#22: a
// component with neither density nor an exempt entry fails (forces the
// budget-or-exempt decision); a stale exempt entry — a name that no longer
// exists, OR one that now HAS a density block — also fails, so the list can't
// drift. The boundary test (decision doc §6): can the author tighten this
// element's words without losing required content? If not (data viz, code,
// figures, anchors, [x]-cell grids, verbatim citations, single-block prose),
// it's exempt. See engineering/decisions/2026-06-30-prose-density-budget.md.
const SANCTIONED_DENSITY_EXEMPT = {
  // hosts — the body is two panes, each a whole component that carries its OWN density budget
  // (lint's pane budget scales it to the pane's share); the host itself holds no prose but the
  // slide title, which the universal budget covers.
  columns: 'host — its panes are components with their own budgets; no prose of its own',
  rows: 'host — its panes are components with their own budgets; no prose of its own',
  // anchors — bookends; covered by the universal title/eyebrow/subtitle budgets.
  title: 'bookend — universal title/eyebrow budgets cover it',
  divider: 'bookend — section break, minimal text',
  closing: 'bookend — universal budgets cover it',
  topic: 'anchor — the authorable prose is one short name and one sentence, both covered by the universal title/subtitle budgets; the track labels are DERIVED from sibling slides, not authored here',
  // data viz — content is a data series/graph, not prose.
  funnel: 'data viz — series, not prose',
    bar: 'data viz — series, not prose',
    bullet: 'data viz — series, not prose',
    line: 'data viz — series, not prose',
    scatter: 'data viz — series, not prose',
    slope: 'data viz — series, not prose',
    'stacked-bar': 'data viz — series, not prose',
    waterfall: 'data viz — series, not prose',
    tower: 'data viz — layers and shares, not prose',
    'risk-matrix': 'data viz — a register of placed risks, not prose',
    histogram: 'data viz — bands of one quantity, not prose',
    'ep-curve': 'data viz — loss by return period, not prose',
  heatmap: 'data viz — a numeric matrix, not prose',
  gantt: 'data viz — schedule, not prose',
  journey: 'data viz — stage map, not prose bodies',
  map: 'data viz — geographic series',
  piechart: 'data viz — series',
  'hub-spoke': 'data viz — a hub and its satellites, names and pills, not prose',
  progress: 'data viz — series',
  quadrant: 'data viz — scatter',
  radar: 'data viz — scatter series',
  roadmap: 'data viz — timeline matrix',
  'state-chart': 'data viz — state graph',
  flowchart: 'data viz — shapes and the lines between them',
  'word-cloud': 'data viz — weighted terms, not prose',
  // code — budgeted by line count, not words.
  code: 'code — line-based, not word-based',
  'compare-code': 'code — line-based',
  // figural — non-prose substance.
  diagram: 'figural — graph, not prose',
  math: 'figural — typeset equation',
  image: 'figural — picture',
  video: 'figural — poster + QR, not prose (heading/caption are universal budgets)',
  scene: 'figural — an Anima poster still (inline svg), not prose (heading/caption are universal budgets)',
  'logo-wall': 'figural — logos',
  collage: 'figural — photos, not prose (the description paragraph is covered by the universal body budget)',
  // connect — QR cards; fields are credentials/identity values (ssid, email), not prose.
  wifi: 'connect — Wi-Fi credentials, not prose',
  'gift-card': 'connect — a printed gift card: a link encoded as a QR, a PIN and one line, not prose',
  contact: 'connect — vCard identity fields, not prose',
  // data grids — [x]/checkmark cells / feature matrices; word-counting mis-fires.
  'obligation-matrix': 'data grid — [x] cells, not prose',
  'matrix-grid': 'data grid — [x] cells, not prose',
  pricing: 'data grid — feature checklist, terse labels',
  // verbatim — a quoted statute is intentionally long; trimming would falsify it.
  'citation-card': 'verbatim — a cited statute, not authorable prose',
  // single-block prose — one block, governed by the universal key-insight/title
  // budgets + the whole-slide wall-of-text rule, not a per-element axis.
  quote: 'single-block — one quotation, key-insight budget applies',
  'big-number': 'single-block — a hero number + short caption',
  content: 'single-block — freeform prose, wall-of-text rule governs it',
  redline: 'single-block — a diff, not item prose',
};

function checkDensityCoverage(manifests, errors) {
  const names = new Set(manifests.map((m) => m.name));
  for (const m of manifests) {
    if (m.density) continue;
    if (!(m.name in SANCTIONED_DENSITY_EXEMPT)) {
      errors.push(
        `${m.name}: no \`density\` word budget and not on the exempt allowlist. Either add a ` +
        `density block (calibrate with tools/calibrate-density.js) or, if its elements aren't ` +
        `authorable prose, add it to SANCTIONED_DENSITY_EXEMPT in tools/check-ownership.js with ` +
        `its reason. See engineering/decisions/2026-06-30-prose-density-budget.md §6.`,
      );
    }
  }
  // Anti-rot: every exempt entry must name a real component that still lacks a
  // density block — otherwise the exemption is stale.
  for (const name of Object.keys(SANCTIONED_DENSITY_EXEMPT)) {
    if (!names.has(name)) {
      errors.push(`SANCTIONED_DENSITY_EXEMPT lists '${name}', which is not a component — remove the stale entry.`);
    } else if (manifests.find((m) => m.name === name)?.density) {
      errors.push(`SANCTIONED_DENSITY_EXEMPT lists '${name}', but it now HAS a density block — remove the stale exemption.`);
    }
  }
}

// ── design/skills/ freshness ─────────────────────────────────────────────
// The design/skills/*.md files deliberately RESTATE canon and code
// specifics (design/skills/README.md explains why: an agent building an
// artifact mid-task shouldn't chase links). That sanctioned duplication is only
// safe if it stays TRUE — so this gate ties each skill's inlined COUNTABLE facts
// to their machine source and hard-fails when they drift. Each numeric assertion
// pins a stable marker phrase in the prose; if the phrase is gone the gate fails
// too, so a fact can't silently rot by being reworded away from the checker.
// This is the mechanism that turns "duplication debt" into "enforced-fresh fast
// path" (2026-07 adversarial-trio review of the skills). It gates enumerable facts
// (counts, the required-token list) AND — added in the 2026-07-17 recertification —
// the load-bearing CONCEPT markers of the categorical model (three-layer contrast,
// the texture channel, checkCatContrast), because that mental model, not just a
// number, is what drifted under #1022. Prose, taste, and recipes remain on human
// review — the gate pins the facts a rewrite could silently falsify.
//
// SCOPE (be honest about what green means): this verifies enumerated counts + the
// concept keywords WITHIN the design/skills/*.md files. It does NOT reach the
// neighbor canon those skills point at (themes/README.md, the themes/*.css header
// comments, the tools/new-theme.js stamped checklist, engineering/decisions/*) —
// those are ungated and stay on human review. Green ≠ "the whole categorical canon
// is fresh"; it means the gated skill facts are.
// Count the categorical chart-hue slots the chart family actually declares
// (`--chart-cat-N-hue:` declarations in chart-family.styles.css). This is the source of
// chart-component.md's "`--cat-1..8`" claim. Returns null on a structural
// change so the caller can fail closed rather than silently miscount.
function chartCatSlotCount() {
  const p = path.join(ROOT, 'lib', 'plugins', 'chart-family', 'chart-family.styles.css');
  if (!fs.existsSync(p)) return null;
  const css = fs.readFileSync(p, 'utf8');
  const slots = new Set();
  for (const m of css.matchAll(/--chart-cat-(\d+)-hue\s*:/g)) slots.add(Number(m[1]));
  return slots.size || null;
}

// Count the full per-theme token CONTRACT the way token-parity.test.js defines it
// (the authoritative source theme.md cites). Eval-free: count quoted literals plus
// the per-iteration names the one `Array.from({length:N})` generates (N × the
// number of template-literal names it maps). Returns null if the CONTRACT block
// can't be parsed — the caller treats null as a loud error (fail closed), so a
// structural change surfaces instead of silently passing a stale number.
function contractTokenCount() {
  const p = path.join(ROOT, 'test', 'unit', 'palette', 'token-parity.test.js');
  if (!fs.existsSync(p)) return null;
  const src = fs.readFileSync(p, 'utf8');
  const m = src.match(/const CONTRACT = \[([\s\S]*?)\n\];/);
  if (!m) return null;
  // Strip line comments first, so a `// note with 'quotes' or ...` inside the
  // CONTRACT array can't skew the literal/spread counts below.
  const body = m[1].replace(/\/\/[^\n]*/g, '');
  // Fail closed on any spread we don't model. The ONLY understood construct is a
  // `...Array.from({ length: N }, …)` written on ONE line, its names the template
  // literals on that line (N each). A `...SHARED_CONST` spread, an Array.from that
  // spans lines, or a template outside one would silently under/over-count and
  // defeat the check — so any of those bails to null (→ the caller's loud "could
  // not derive… structural change?" error).
  const lines = body.split('\n');
  const spreads = (body.match(/\.\.\./g) || []).length;
  const fromLines = lines.filter((l) => /Array\.from\(\s*\{\s*length:\s*\d+\s*\}/.test(l));
  if (spreads !== fromLines.length || fromLines.some((l) => (l.match(/\.\.\./g) || []).length !== 1)) return null;
  if (lines.some((l) => !fromLines.includes(l) && /`/.test(l))) return null;
  // Every quoted literal must be token-shaped (lowercase, digits, `-`, `_`). A
  // quote that ISN'T a token name means the structure changed and the count would
  // be wrong — bail to null (honest "fix the parser") rather than return a
  // plausible-but-wrong number that misdirects the fix to the skill.
  const quotedLits = body.match(/'[^']*'/g) || [];
  if (quotedLits.some((q) => !/^'[a-z0-9_-]+'$/.test(q))) return null;
  const generated = fromLines.reduce((n, l) => n + Number(/length:\s*(\d+)/.exec(l)[1]) * (l.match(/`[^`]*`/g) || []).length, 0);
  return quotedLits.length + generated;
}

function skillFreshnessAssertions() {
  const universalCount = UNIVERSAL_VARIANTS.length;               // 35 today
  const finishCount = Object.keys(FINISH_REGISTER).length;       // 10 today (none + 9)
  const chartCats = chartCatSlotCount();                          // 8 today
  const contractCount = contractTokenCount();                    // 91 today
  return [
    {
      file: 'finish.md',
      marker: /Ships today \((\d+) values\)/,
      actual: finishCount,
      what: 'shipped finish count',
      source: 'FINISH_REGISTER (lib/core/resolve-finish.js)',
    },
    {
      file: 'component.md',
      marker: /The (\d+) buckets:/,
      actual: BUCKETS.length,
      what: 'bucket count',
      source: 'BUCKETS (lib/components)',
    },
    {
      file: 'component.md',
      marker: /Tier 1 Universal \((\d+)\)/,
      actual: universalCount,
      what: 'Tier-1 universal-variant count',
      source: 'UNIVERSAL_VARIANTS (lib/components)',
    },
    {
      file: 'theme.md',
      marker: /(\d+) required core tokens/,
      actual: REQUIRED_THEME_TOKENS.length,
      what: 'required core-token count',
      source: 'REQUIRED_THEME_TOKENS',
    },
    {
      file: 'theme.md',
      marker: /(\d+)-token contract/,   // every "N-token contract" phrasing must agree
      actual: contractCount,
      what: 'full per-theme token-contract count',
      source: 'CONTRACT (test/unit/palette/token-parity.test.js)',
    },
    {
      file: 'chart-component.md',
      marker: /--cat-1\.\.(\d+)/,
      actual: chartCats,
      what: 'chart categorical slot count',
      source: '--chart-cat-N-hue declarations (chart-family.styles.css)',
    },
  ];
}

// ─── Categorical three-layer contrast gate (HARD-RULE-adjacent) ──────────────
// The `--cat-*` cycle shipped 10 themes with `fill == mark` on all 12 slots, so
// every categorical branch rendered one color (ardesia's mindmap was all-gray).
// The real contract is three contrast layers on the diagram node ("leaf"):
//   ① edge/border (mark) vs canvas  ≥ 3.0  (WCAG 1.4.11 graphical object)
//   ② leaf fill vs canvas           — intentionally LOW; the ① border delineates
//   ③ label text (on-fill ink) vs leaf fill ≥ 4.5 (WCAG AA normal text)
// plus an anti-collapse floor: fill and mark must differ (the original bug set
// them equal → contrast 1.0). Runs over EVERY hue-based theme, both modes, so a
// collapse or a sub-AA recolor can't silently reship.
//
// ④ ON-CANVAS INK — `--cat-N-text` vs `--bg` AND `--bg-alt` ≥ 4.5 (#1263). Layers
// ①–③ all judge the category against ITSELF (its own chip, its own border); this
// one judges it against the SLIDE, which is where `math.theorem`, `split-panel`
// and `premise` actually paint categorical text. Nothing bounded that pair, so
// `math.theorem` shipped 11 of 56 combinations below AA on the raw mark.
//
// COVERAGE DIFFERS BY LAYER, ON PURPOSE. Layers ①–③ are the HUE contract, and
// a11y-* palettes are its sanctioned exception (they separate by luminance +
// texture, not hue) — so those palettes skip ①–③. Layer ④ is not about hue at
// all, it is about whether small text is legible, which no palette is exempt
// from; it runs over EVERY palette including a11y-*. Skipping the whole theme
// (what this gate used to do) would have let the a11y family ship a 2.26:1 ink.
// See engineering/decisions/2026-07-15-categorical-token-contract.md.
const CAT_TEXT_FLOOR = 4.5;      // ③ ④ AA normal text
const CAT_EDGE_FLOOR = 3.0;      // ① WCAG 1.4.11 graphical
const CAT_COLLAPSE_FLOOR = 1.25; // fill vs mark — catches fill==mark (1.0)
// Perceptual floor (OKLab ΔE) below which two categorical INKS read as one color.
// Set just under 0.0105 — the tightest pair `indaco`'s own CURATED dark cycle
// ships — so the arm fires on a real collapse without second-guessing a spacing
// the design already accepts. Only ever applied where the MARKS are further apart
// than this, i.e. where the distinction existed before the solve.
const CAT_INK_COLLAPSE_DIST = 0.010;
const CAT_PRINT_CHROMA_MAX = 6;  // ④ print band: max sRGB max-min on a printed ink (B&W-safe)

function catStripComments(s) { return s.replace(/\/\*[\s\S]*?\*\//g, ''); }
// LAST declaration wins, mirroring the CSS cascade (an override later in the
// file supersedes an earlier default). NOTE: this is a flat parser — it does not
// model @media (prefers-color-scheme) blocks. That is fine because the house
// dark-mode pattern is light-dark() in a single declaration (the whole token
// architecture), not @media overrides; a theme that shipped its dark palette via
// @media would be off-pattern and is out of this gate's model.
function catParseTokens(css) {
  const m = new Map();
  for (const x of catStripComments(css).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    m.set(x[1], x[2].trim()); // last wins
  }
  return m;
}
// Resolve a token (or literal) to a #rrggbb hex in the given mode.
//
// The EVALUATION is delegated to lib/core/resolve-token-expr — the engine's own
// custom-property evaluator, the one the offline Mermaid bridge already uses
// (var() with fallback, light-dark() arms, color-mix() in oklab/srgb, all
// paren-balanced). This gate used to carry a hand-rolled second evaluator that
// understood only var() and light-dark(); it was replaced rather than extended
// when --cat-N-text arrived. The ink is a plain light-dark() of two hexes today, so
// the swap is no longer load-bearing for THAT token — it stands on HARD RULE #15
// (reuse the engine's evaluator, don't keep a second one) and on the coverage it
// adds: 96 values across the shipped palettes resolve now that did not before.
//
// What this wrapper adds on top is the FAIL-CLOSED contract the callers rely
// on: resolveTokenExpr returns its input verbatim when it cannot reduce a value
// (right for a renderer, wrong for a gate), so anything that is not a hex comes
// back as null here. Callers treat null on a REQUIRED token as a loud error,
// never a silent skip.
function catResolve(map, tokenOrVal, mode) {
  const raw = tokenOrVal.startsWith('--') ? map.get(tokenOrVal) : tokenOrVal;
  if (!raw) return null;
  // resolveTokenExpr keys its var table on the BARE name (`bg`), not `--bg`.
  const vars = catBareVars(map);
  const out = resolveTokenExpr(String(raw).trim(), vars, mode === 'dark');
  const hx = String(out).trim().match(/^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})$/);
  if (!hx) return null;
  const h = hx[1].length === 3 ? hx[1].split('').map((c) => c + c).join('') : hx[1];
  return `#${h.toLowerCase()}`;
}
// `--name` → `name` view of a token map. Deliberately NOT memoized per map: a
// WeakMap cache here returns a STALE value when a REFERENCED token is mutated
// between calls on the same Map (`--a: var(--b)` keeps resolving to the old --b),
// and catResolve is exported and driven with hand-built maps by the unit tests.
// Rebuilding is O(tokens) and the whole gate runs a few thousand resolutions —
// milliseconds. Correct-by-construction beats a micro-optimization in a gate.
function catBareVars(map) {
  const v = Object.create(null);
  for (const [k, val] of map) v[k.replace(/^--/, '')] = val;
  return v;
}
function catRelLum(hex) {
  const n = hex.replace('#', '');
  const ch = [0, 2, 4].map((i) => {
    const c = parseInt(n.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function catContrast(a, b) {
  if (!a || !b) return null;
  const x = catRelLum(a), y = catRelLum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// Every palette with its @import chain flattened — base first, then each import,
// then the file itself, mirroring the cascade. `@import 'lattice'` resolves to
// lib/base/base.tokens.css, the SOURCE (not dist/, which is regenerated by the
// very build this gate runs inside). Two things need the flattening: the derived
// --cat-N-text tier is declared in base.tokens.css, not in any theme; and the
// a11y-* palettes reach the cycle through `@import 'onyx'`, so read alone they
// look like a theme with no categorical tokens at all.
// `themesDir` is threaded through the recursion so a caller can point the whole
// flatten at a fixture tree. It defaults to the real one, so every existing caller
// is unchanged — but without it a `themesDir` argument on a GATE is a lie: the gate
// would list fixture filenames and then read the real files' contents, and a
// mutation test against the fixture would pass because nothing it wrote was ever
// read. That is how this was found.
function catPaletteSource(name, seen = new Set(), themesDir = THEMES_DIR) {
  if (seen.has(name)) return '';
  seen.add(name);
  if (name === 'lattice') return fs.readFileSync(path.join(LIB_DIR, 'base', 'base.tokens.css'), 'utf8');
  const file = path.join(themesDir, name, `${name}.css`);
  if (!fs.existsSync(file)) return '';
  const css = readCssSource(file);
  let out = '';
  // Comments FIRST: several themes discuss `@import 'lattice';` in prose, and a
  // raw scan treats that sentence as a real import. Harmless where the named
  // theme is imported anyway, silently wrong the moment a comment names one that
  // is not — it would flatten a foreign palette's tokens into the gate's map.
  for (const m of catStripComments(css).matchAll(/@import\s+['"]([^'"]+)['"]/g)) out += `${catPaletteSource(m[1], seen, themesDir)}\n`;
  return `${out}${css}`;
}

// The `section.print` remap block from base.modifiers.css, as a token map layered
// OVER a palette. Print is a THIRD canvas that light-dark() cannot reach: it
// re-points --bg / --bg-alt / --text-heading / --cat-N-edge / --cat-N-text at the
// B&W --print-* band. The ink has to be judged against the print surfaces too — and
// judged here rather than assumed, because an earlier cut of this tier derived the
// ink at :root, which froze the theme hue and put carbone's printed labels at 1.29:1
// on white while the rules beside them printed gray.
function catPrintOverlay(errors) {
  const css = catStripComments(fs.readFileSync(path.join(LIB_DIR, 'base', 'base.modifiers.css'), 'utf8'));
  const at = css.indexOf('section.print {');
  if (at === -1) { errors.push('checkCatContrast could not find the `section.print` block in lib/base/base.modifiers.css — the print band is unverifiable.'); return null; }
  const end = css.indexOf('\n}', at);
  if (end === -1) { errors.push('checkCatContrast could not find the end of the `section.print` block — the print band is unverifiable.'); return null; }
  const map = catParseTokens(css.slice(at, end));
  // A TRUNCATED overlay is the dangerous failure, not a missing one: the scan ends
  // at the first column-0 `}`, so a nested block added inside `section.print` would
  // silently cut it short, the missing tokens would fall through to the palette's
  // SCREEN values, and the print arm would cheerfully judge the wrong colors green.
  // Demand every input the ink derivation and its surfaces actually need.
  const required = ['--bg', '--bg-alt', '--text-heading', ...Array.from({ length: 12 }, (_, i) => `--cat-${i + 1}-edge`)];
  const missing = required.filter((t) => !map.has(t));
  if (missing.length) {
    errors.push(`checkCatContrast read the section.print block but it is missing ${missing.length} token(s) the print arm needs: ${missing.join(', ')}. Either the print band stopped remapping them, or the block scan was truncated by a nested rule (it ends at the first column-0 "}").`);
    return null;
  }
  return map;
}

// Every palette that owns a mark cycle must also own a CURATED ink cycle.
//
// --cat-N-text used to be derived in CSS from --cat-N-edge. That was contrast-safe
// and off brand: the mix pole has to track the canvas, the only token that does is
// --text-heading, and on a palette whose heading ink is itself chromatic that drags
// the mark's hue by up to 14.9 degrees while mixing away a third of the chroma. The
// values are now generated per theme by tools/derive-cat-ink.js — hue and chroma
// held, lightness solved — and committed beside the fill/mark cycle. So the check
// is no longer "is the derivation declared in a reachable place" but the ordinary
// one every other categorical token gets: is it THERE.
//
// (`derive-cat-ink --check` separately proves the committed values still match the
// recipe. This gate proves they exist and clear AA; that one proves they were not
// hand-edited off the curve. Neither subsumes the other.)
function checkCatInkDeclared(errors, themesDir = THEMES_DIR) {
  // SCOPE COMES FROM THE MANIFESTS when scanning the real themes dir. This used to
  // `readdirSync` every `.css`, which meant any stray file in themes/ silently became
  // a gate subject — an untracked scratch palette dropped there during an
  // investigation was reported as a broken THEME rather than as what it was. Scope is
  // declared now, so this gate speaks only about palettes the repo has declared, and a
  // stray file gets one accurate message from `checkThemeManifestCoverage` ("no
  // manifest") instead of a misleading one from here. It is still refused — dropping a
  // probe palette into `themes/` fails the build, which is the correct answer for a
  // directory every theme gate reads; use a scratch directory. (The `themesDir`
  // override keeps this callable against a
  // synthetic fixture directory, which is how the gate is unit-tested; a fixture dir
  // has no manifests, so it falls back to scanning.)
  const declared = themesDir === THEMES_DIR ? listThemeManifests() : null;
  const files = declared
    ? [...declared.keys()].sort().map((n) => `${n}.css`)
    : themeEntries(themesDir).filter((f) => f.endsWith('.css')).sort();
  for (const file of files) {
    const name = file.replace(/\.css$/, '');
    const full = themePath(themesDir, file);
    if (!fs.existsSync(full)) continue; // G1 reports a manifest with no CSS
    const own = catStripComments(fs.readFileSync(full, 'utf8'));
    if (!/--cat-1-edge\s*:/.test(own)) continue; // inherits its cycle, and its ink with it
    const missing = [];
    for (let n = 1; n <= 12; n += 1) if (!new RegExp(`--cat-${n}-text\\s*:`).test(own)) missing.push(`--cat-${n}-text`);
    if (missing.length) {
      errors.push(
        `theme "${name}" declares a categorical mark cycle but is missing ${missing.length} of its 12 on-canvas ink slots (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', …' : ''}). ` +
        'Run `node tools/derive-cat-ink.js` to generate them — the ink is curated per theme, not derived at render time.',
      );
    }
  }
}

/**
 * Every READ of `--cat-N-text` in lib/ must carry its `var(--cat-N-edge)` fallback.
 *
 * This is the arm that actually closes the class. The tier has no `:root` default
 * — deliberately, because the emulator's export bundle concatenates the theme
 * BEFORE lib/base/base.tokens.css, so a default there wins on equal specificity
 * and reverts every curated ink to its mark on the PDF path (measured in Chromium:
 * atelier's curated #006D70 became the mark #008386). The fallback therefore lives
 * at each consumer, which is order-independent and correct — but a per-site
 * convention with nothing enforcing it survives exactly as long as the next
 * author's memory. A theme built outside this repo (the Studio's Foundry path,
 * lib/theme/derive.js) declares marks and no inks, so a bare `var(--cat-N-text)`
 * there resolves to NOTHING and the property falls back to its inherited value:
 * that is the `.horizons` bug's exact shape, where every phase eyebrow collapsed
 * onto one flat --accent, silently, and only off-repo.
 *
 * The slot numbers must MATCH: `var(--cat-3-text, var(--cat-7-edge))` is a typo the
 * eye slides over, and it would paint category 3 in category 7's hue.
 */
function checkCatInkFallback(errors, libDir = LIB_DIR) {
  const offenders = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(css|js|mjs)$/.test(e.name)) continue;
      const src = catStripComments(fs.readFileSync(p, 'utf8'));
      for (const m of src.matchAll(/var\(\s*--cat-(\d+)-text(?![\w-])\s*(,?)([^)]*)/g)) {
        const n = m[1];
        const rest = `${m[2]}${m[3]}`;
        if (!new RegExp(`^,\\s*var\\(\\s*--cat-${n}-edge\\b`).test(rest.trim())) {
          const line = src.slice(0, m.index).split('\n').length;
          offenders.push(`${relPosix(ROOT, p)}:${line} — var(--cat-${n}-text${rest.trim() ? `${rest.trim()}` : ''}…`);
        }
      }
    }
  };
  walk(libDir);
  if (offenders.length) {
    errors.push(
      `${offenders.length} read(s) of --cat-N-text omit the required \`, var(--cat-N-edge)\` fallback: ` +
      `${offenders.slice(0, 5).join('; ')}${offenders.length > 5 ? `, +${offenders.length - 5} more` : ''}. ` +
      'The tier has no :root default on purpose (the export bundle loads the theme before the base, so a ' +
      'default would override every curated ink), so the fallback belongs at each consumer — and the slot ' +
      'numbers must match. A bare read renders nothing on any theme generated outside this repo.',
    );
  }
}

/**
 * The --cat-N-text pairs in one arm that read as a single color WHERE THE MARKS DO
 * NOT — i.e. separation the ink solve destroyed, rather than separation the
 * palette never had. Pure, so it can be tested against synthetic arms instead of
 * only asserted empty over the shipped ones.
 */
function catInkCollapsePairs(inks, marks) {
  const out = [];
  for (let i = 0; i < inks.length; i += 1) {
    for (let j = i + 1; j < inks.length; j += 1) {
      const inkGap = oklabDistance(inks[i], inks[j]);
      if (inkGap >= CAT_INK_COLLAPSE_DIST) continue;
      // Inherited from the marks → a palette fact, not a generator failure.
      if (oklabDistance(marks[i], marks[j]) < CAT_INK_COLLAPSE_DIST) continue;
      out.push(`--cat-${i + 1}-text/--cat-${j + 1}-text ${inkGap.toFixed(4)} (${inks[i]} vs ${inks[j]})`);
    }
  }
  return out;
}

/**
 * The twelve `--syntax-*` syntax colors, against the code panel they are painted on.
 * (These were the `--hljs-*` tokens until 2026-10-15; the history told here uses today's names.)
 *
 * #1527. Twelve tokens x 32 themes x 2 modes and **no contrast test anywhere** —
 * the one large token family the categorical gate above does not reach. That gap
 * hid a real defect: `cuoio`'s `--syntax-constant` sat at 4.05:1 on its own `--code-bg`,
 * under the AA floor for code text. Nobody saw it because the export bundle then
 * concatenated the theme BEFORE the base, so the base's `#ff5874` painted instead of
 * the theme's value — which is exactly why #1527's concat flip needed this gate to land
 * ahead of it. A curated value nobody has ever rendered is a value nobody has ever
 * checked. The flip has landed; every value this gate scores is now a value that
 * paints.
 *
 * FLOOR: `CAT_TEXT_FLOOR` (4.5). Syntax highlighting is small text on a panel;
 * there is no "graphical" reading of it. Held to the bare AA floor rather than
 * AA + margin, so the gate reports a real WCAG failure and not a house preference
 * — the extra margin belongs in the repair, and `derive-cat-ink`'s solver applies
 * it there.
 *
 * SURFACE: `--code-bg`, resolved per theme per mode through `catResolve` — the
 * same resolver the categorical arms use, so the two cannot disagree about what a
 * token resolves to (HARD RULE #15).
 */
const SYNTAX_TOKENS = Object.freeze([
  'builtin', 'comment', 'constant', 'deleted', 'entity', 'inserted', 'keyword', 'markup',
  'number', 'parameter', 'punctuation', 'string', 'type', 'variable',
].map((t) => `--syntax-${t}`));

/**
 * NO EXEMPTIONS. All twelve tokens are held to the floor, including the two that
 * are deliberately quiet.
 *
 * The first cut of this gate exempted `--syntax-comment` and `--syntax-punctuation`,
 * on the argument that de-emphasis IS the design and that holding them to 4.5:1
 * would make a comment as loud as the statement it annotates. The measurement
 * behind it was real — 64 comment and 46 punctuation values under the floor,
 * against 4 for every other token combined — but the conclusion did not follow.
 * The exemption was reasoning about the WRONG END of the scale: de-emphasis is a
 * question of where a token sits RELATIVE to the code around it, and the floor is
 * a question of whether a human can read it at all. Both can be satisfied, because
 * the floor is 4.5:1 and the content tokens sit far above it.
 *
 * So the 110 values were repaired instead of excused, each lifted through
 * `ensureContrast` (OKLCH, hue and chroma held, first step that clears) — the
 * MINIMUM movement that reaches the floor, which lands them at 4.5–4.7:1. The
 * hierarchy was verified afterwards rather than assumed: across all 64
 * theme-modes, no token that carries CODE sits below the repaired comment. Say it
 * that way and not "the comment is the quietest thing in the panel" — the looser
 * sentence shipped in the first cut and was false in 26 of 66 theme-modes, because
 * `--syntax-punctuation` is lifted to the same floor and lands a few hundredths
 * either side. Comment and punctuation are peers at the bottom by design; what
 * must never invert is comment against the code.
 *
 * The lesson is worth keeping: an exemption that comes with a big number attached
 * is the shape of a defect being counted rather than fixed.
 */

function checkSyntaxContrast(errors, themesDir = THEMES_DIR) {
  const failures = [];
  let evaluated = 0;
  let themesScanned = 0;
  const unreadable = [];
  // (These were the `--hljs-*` tokens until 2026-10-15; the history told here uses today's names.)
  //
  // THE BASE IS SCANNED FIRST, and it is not optional. `lattice` is the palette
  // `dist/lattice.css` ships — what a deck renders with before any theme is picked,
  // and what `regression-gate.mjs` itself renders every golden with — so it is the
  // most-read palette in the repo, not an edge case.
  //
  // The first cut of this gate skipped it, on the reasoning quoted in the loop
  // below: a theme with no syntax colors of its own "inherits the base's, which the
  // base is responsible for". Nothing made the base responsible. It shipped
  // `--syntax-comment: #637777` — Night Owl's value, tuned for Night Owl's #011627 —
  // at 3.63:1 on the base's darker #001d33, and no gate could say so. It was found
  // by asking why a full 340-render regression sweep showed no drift after fourteen
  // themes changed color: the sweep renders with `dist/lattice.css`, whose comment
  // color the theme edits never touched.
  const scan = ['lattice', ...themeEntries(themesDir).sort()
    .filter((f) => f.endsWith('.css'))
    .map((f) => f.replace(/\.css$/, ''))];
  const maps = new Map(scan.map((n) => [n, catParseTokens(catPaletteSource(n, new Set(), themesDir))]));

  // WHICH PANELS A BASE VALUE CAN LAND ON — the pair that actually renders, which is
  // the thing this gate has been wrong about twice.
  //
  // Before #1527 the export concatenated `paletteCSS + layoutCSS`, so the base loaded
  // AFTER the theme and its `--syntax-*` won on EVERY panel; a theme's own syntax ramp
  // never painted there. Pairing base-with-base and theme-with-theme modeled a world
  // that did not exist yet and left the shipping one unmeasured — the hole that hid
  // indaco rendering `--syntax-constant` at 3.71:1 and `--syntax-comment` at 3.06:1 while
  // this gate reported clean and a "Fixed" changelog entry shipped.
  //
  // The flip landed, so the base no longer wins anywhere: its value is the FALLBACK
  // for a token a theme's chain never declares, and it paints on that theme's panel.
  // Widening back to "every panel in the corpus" would now score a combination nothing
  // renders — the same defect from the other side.
  //
  // TODAY THAT FALLBACK SET IS EMPTY: all 32 palettes declare all twelve. An empty
  // population is a gate that cannot fail, so it is not left implicit — the base is
  // always judged against its OWN panel (`dist/lattice.css` with no theme is what the
  // golden corpus and every un-themed consumer render with), and a theme that stops
  // declaring a token adds its panel here the moment it does.
  const panels = new Map();   // bg -> the palette/mode that owns it, for the message
  const inheritedPanels = new Map();   // token -> Map(bg -> owner) for themes that inherit it
  for (const [name, map] of maps) {
    for (const mode of ['light', 'dark']) {
      const bg = catResolve(map, '--code-bg', mode);
      if (!bg) continue;
      if (!panels.has(bg)) panels.set(bg, `${name}/${mode}`);
      if (name === 'lattice') continue;
      for (const token of SYNTAX_TOKENS) {
        if (map.has(token)) continue;
        if (!inheritedPanels.has(token)) inheritedPanels.set(token, new Map());
        if (!inheritedPanels.get(token).has(bg)) inheritedPanels.get(token).set(bg, `${name}/${mode}`);
      }
    }
  }

  for (const name of scan) {
    const map = maps.get(name);
    // A theme that declares no syntax colors of its own inherits the base's, which
    // is now checked above rather than assumed — nothing further here.
    if (!SYNTAX_TOKENS.some((t) => map.has(t))) continue;
    themesScanned += 1;
    for (const mode of ['light', 'dark']) {
      const own = catResolve(map, '--code-bg', mode);
      if (!own) continue;   // unresolvable surface — the token-parity gate owns that
      // The base is judged against its own panel plus every panel that INHERITS the
      // token; a theme only against its own, because a theme's value cannot paint on
      // another theme's panel.
      const inheritedFor = (token) => [...(inheritedPanels.get(token)?.keys() ?? [])];
      for (const token of SYNTAX_TOKENS) {
        if (!map.has(token)) continue;
        const fg = catResolve(map, token, mode);
        if (!fg) {
          // NOT a silent skip. `catResolve` returns null for any notation it cannot
          // read — rgb()/hsl()/oklch()/a named color/8-digit hex — and skipping
          // those quietly makes the gate evadable by changing notation alone, which
          // contradicts the resolver's own documented contract above.
          unreadable.push(`${name} ${token} = ${String(map.get(token)).trim()}`);
          continue;
        }
        const against = name === 'lattice' ? [own, ...inheritedFor(token).filter((b) => b !== own)] : [own];
        for (const bg of against) {
          evaluated += 1;
          const ratio = catContrast(fg, bg);   // the same helper the categorical arms use
          if (ratio < CAT_TEXT_FLOOR) {
            const where = bg === own ? '--code-bg' : `--code-bg of ${inheritedPanels.get(token)?.get(bg) ?? panels.get(bg)}`;
            failures.push(`${name}/${mode} ${token} ${fg} on ${where} ${bg} = ${ratio.toFixed(2)}:1`);
          }
        }
      }
      // De-emphasis is a RELATIVE property no contrast number can see. Lifting
      // comment and punctuation to the same floor collapsed them into one gray in
      // eight palettes (concrete reached OKLab dE 0.0030, 1.01:1 against each
      // other) — legible, and indistinguishable, which is a different defect from
      // the one the lift fixed. Judged against the repo's own collapse floor.
      const cmt = map.has('--syntax-comment') && catResolve(map, '--syntax-comment', mode);
      const pun = map.has('--syntax-punctuation') && catResolve(map, '--syntax-punctuation', mode);
      if (cmt && pun) {
        const dist = oklabDistance(cmt, pun);
        if (dist < CAT_INK_COLLAPSE_DIST) {
          failures.push(
            `${name}/${mode} --syntax-comment ${cmt} and --syntax-punctuation ${pun} collapse — ` +
            `OKLab dE ${dist.toFixed(4)} < ${CAT_INK_COLLAPSE_DIST}`,
          );
        }
      }
    }
  }
  if (unreadable.length) {
    errors.push(
      `${unreadable.length} \`--syntax-*\` value(s) are in a notation catResolve cannot read, so they were never ` +
      `measured: ${unreadable.slice(0, 6).join('; ')}${unreadable.length > 6 ? `, +${unreadable.length - 6} more` : ''}. ` +
      'Write the value as a hex literal (or a light-dark()/var()/color-mix() of hex literals) so the floor applies. ' +
      'An unreadable value is an UNCHECKED value, not a passing one.',
    );
  }
  // A gate that cannot fail is also a claim (#1535). Twelve tokens across the
  // curated palettes is hundreds of pairs; a near-zero count means the scan broke.
  if (evaluated < 100) {
    errors.push(
      `checkSyntaxContrast evaluated only ${evaluated} token-mode pairs across ${themesScanned} theme(s) — ` +
      'the curated palettes declare twelve syntax colors each, so this is a broken scan, not a clean tree.',
    );
    return;
  }
  if (failures.length) {
    errors.push(
      `${failures.length} \`--syntax-*\` syntax color(s) fall below the ${CAT_TEXT_FLOOR}:1 AA floor on their own ` +
      `--code-bg: ${failures.slice(0, 8).join('; ')}${failures.length > 8 ? `, +${failures.length - 8} more` : ''}. ` +
      'Lift the value in OKLCH holding hue and chroma (the move derive-cat-ink makes for the ink tier) rather ' +
      'than picking a new color by eye — the palette author chose the hue. Since #1527 the export loads ' +
      'the base BEFORE the theme, so a theme\'s own syntax ramp is what paints on every path — a failure ' +
      'here is a failure a reader sees, not a latent one.',
    );
  }
}

/**
 * A RECEDED CODE LINE STAYS READABLE (HARD RULE #3's contrast half, for the code plugin). A line a
 * `focus=` record or a slide's `_focus: line` recedes drops to one color, `--code-text` mixed toward
 * `--code-bg` by `--code-recede` (lib/plugins/code/code.styles.css). The spotlight's opacity used to
 * do this and left a receded comment at 1.23:1, which reads as blank. This holds the mix at
 * CODE_RECEDE_FLOOR on every palette's panel, in both modes, reading the percentage from the
 * stylesheet itself so the two cannot drift. The floor is the AA text floor (CAT_TEXT_FLOOR, 4.5:1) since
 * 2026-11-10, at the owner's request that a slide with a focused line pass AA: a receded line is still text a
 * reader may read. It was 3:1 while color was the only focus cue; the focused line now carries an outline in
 * this same mix, so the dimmed lines can be fully readable and the outline clears 4.5:1 too.
 */
const CODE_RECEDE_FLOOR = CAT_TEXT_FLOOR;
function checkCodeRecede(errors, themesDir = THEMES_DIR, cssFile = path.join(ROOT, 'lib', 'plugins', 'code', 'code.styles.css')) {
  const css = fs.readFileSync(cssFile, 'utf8');
  const m = /--code-recede:\s*(\d+(?:\.\d+)?)%/.exec(css);
  if (!m) {
    errors.push(`checkCodeRecede: no \`--code-recede: N%\` in ${relPosix(ROOT, cssFile)} — the receded-line mix this gate measures is gone; restore it or retire this gate with its reason.`);
    return;
  }
  const a = Number(m[1]) / 100;
  const mix = (fg, bg) => `#${[0, 2, 4].map((i) => {
    const f = parseInt(fg.slice(1 + i, 3 + i), 16);
    const b = parseInt(bg.slice(1 + i, 3 + i), 16);
    return Math.round(f * a + b * (1 - a)).toString(16).padStart(2, '0');
  }).join('')}`;
  const names = ['lattice', ...themeEntries(themesDir).filter((f) => f.endsWith('.css')).map((f) => f.replace(/\.css$/, ''))];
  const failures = [];
  let evaluated = 0;
  for (const name of names) {
    const map = catParseTokens(catPaletteSource(name, new Set(), themesDir));
    for (const mode of ['light', 'dark']) {
      const bg = catResolve(map, '--code-bg', mode);
      const fg = catResolve(map, '--code-text', mode);
      if (!bg || !fg) continue;
      evaluated += 1;
      const ratio = catContrast(mix(fg, bg), bg);
      if (ratio < CODE_RECEDE_FLOOR) failures.push(`${name}/${mode} ${ratio.toFixed(2)}:1`);
    }
  }
  if (!evaluated) {
    errors.push('checkCodeRecede: resolved no --code-text/--code-bg pair in any palette — the gate measured nothing.');
    return;
  }
  if (failures.length) {
    errors.push(
      `${failures.length} palette(s) leave a receded code line under ${CODE_RECEDE_FLOOR}:1 on the panel at ` +
      `--code-recede ${m[1]}% (lib/plugins/code/code.styles.css): ${failures.slice(0, 8).join('; ')}. ` +
      'Raise --code-recede, or lift that palette\'s --code-text against its --code-bg.',
    );
  }
}

function checkCatContrast(errors) {
  checkCatInkDeclared(errors);
  checkCatInkFallback(errors);
  checkSyntaxContrast(errors);
  checkCodeRecede(errors);
  const printOverlay = catPrintOverlay(errors);
  let scanned = 0;
  let evaluated = 0;    // ①–③ slot×mode pairs actually contrast-checked — the real coverage metric
  let inkScanned = 0;
  const inkScannedNames = new Set();
  let inkEvaluated = 0; // ④ slot×mode×surface pairs — its own metric, since its scope is wider
  for (const file of themeEntries(THEMES_DIR).sort()) {
    if (!file.endsWith('.css')) continue;
    const name = file.replace(/\.css$/, '');
    const map = catParseTokens(catPaletteSource(name));
    if (!map.has('--cat-1-pale')) continue; // not a palette / no categorical cycle

    // ④ ON-CANVAS INK — every palette, a11y-* included. See the header note: this
    // layer asks whether small text is legible, which no palette is exempt from.
    // THREE canvases, not two: light, dark, and the PRINT band (`section.print`
    // remaps the ink's own inputs, so it lands somewhere neither mode covers).
    inkScanned += 1;
    inkScannedNames.add(name);
    for (const mode of ['light', 'dark', 'print']) {
      // Print is a light-scheme band by construction (`section.print` pins
      // color-scheme: light), layered over the palette exactly as the cascade does.
      const scheme = mode === 'print' ? 'light' : mode;
      const m = mode === 'print' ? new Map([...map, ...(printOverlay ?? [])]) : map;
      if (mode === 'print' && !printOverlay) {
        errors.push('checkCatContrast could not read the section.print block in lib/base/base.modifiers.css — the print band is unverifiable.');
        continue;
      }
      const bg = catResolve(m, '--bg', scheme);
      const bgAlt = catResolve(m, '--bg-alt', scheme);
      if (!bg || !bgAlt) {
        errors.push(`theme "${name}" ${mode}: --${!bg ? 'bg' : 'bg-alt'} did not resolve to a color — the contrast gate cannot verify on-canvas ink legibility.`);
        continue;
      }
      for (let n = 1; n <= 12; n += 1) {
        const catInk = catResolve(m, `--cat-${n}-text`, scheme);
        if (!catInk) {
          errors.push(`theme "${name}" ${mode}: --cat-${n}-text did not resolve to a color — the on-canvas categorical ink is unverifiable. It is generated per palette by tools/derive-cat-ink.js; run that to write the block. There is deliberately NO :root default in lib/base/base.tokens.css (the export bundle loads the theme before the base, so a default there would override every curated ink) — consumers carry the fallback instead, as var(--cat-${n}-text, var(--cat-${n}-edge)).`);
          continue;
        }
        for (const [surface, hex] of [['--bg', bg], ['--bg-alt', bgAlt]]) {
          inkEvaluated += 1;
          const r = catContrast(catInk, hex);
          if (r < CAT_TEXT_FLOOR) {
            errors.push(
              `theme "${name}" ${mode}: --cat-${n}-text vs ${surface} is ${r.toFixed(2)}:1, ` +
              `below the ${CAT_TEXT_FLOOR}:1 AA floor. Categorical text on the slide (math.theorem labels, ` +
              `split-panel card labels, premise row terms) must be legible on the canvas it sits on.`,
            );
          }
        }
        // The print band's whole promise is B&W-safety: a printed label must be
        // ink, not a theme hue. A chromatic print ink means `section.print`'s remap
        // is not reaching this slot — the exact regression that once shipped a gray
        // rule beside a carbone-blue label.
        if (mode === 'print') {
          const [pr, pg, pb] = [1, 3, 5].map((i) => Number.parseInt(catInk.slice(i, i + 2), 16));
          const chroma = Math.max(pr, pg, pb) - Math.min(pr, pg, pb);
          if (chroma > CAT_PRINT_CHROMA_MAX) {
            errors.push(
              `theme "${name}" print: --cat-${n}-text resolves to ${catInk}, which carries chroma ${chroma} ` +
              `(max ${CAT_PRINT_CHROMA_MAX}). The print band must be B&W-safe. The printed ink aliases the ` +
              `printed mark, a gray ramp, so this means either that ramp was re-tuned off the band or ` +
              `section.print stopped remapping --cat-${n}-text.`,
            );
          }
        }
      }
    }

    // ④b ANTI-COLLAPSE ON THE INK CYCLE. Legibility is not the only thing a
    // categorical tier owes: twelve slots that all render the same color have
    // stopped being categorical. Solving each slot for the least move that clears
    // AA can converge — on a ramp that differs only in lightness, every slot fails
    // in the same direction and lands on one value (a11y dark did exactly this,
    // 12 slots to one hex, and layer ④ certified it green because it was legible).
    // The generator now spends the whole budget on legibility once an arm has
    // collapsed; this arm is what notices if that ever stops happening.
    //
    // EVERY palette, a11y included — no exemption. The a11y family is exempt from
    // the HUE contract because it separates by luminance and texture, but a
    // luminance ramp is exactly a thing that can collapse, and it did: a11y dark
    // solved to one hex on all twelve slots. The generator's uniform-shift keeps the
    // ramp's spacing, so a11y passes this arm honestly rather than by exemption.
    // MEASURED PERCEPTUALLY (OKLab ΔE), not by hex identity. `new Set(hexes).size
    // === 12` calls concrete's dark arm — twelve values spanning two units out of
    // 255 — a distinct cycle, which is true only to a string comparator.
    //
    // And judged against the MARKS, because the floor is not the same question as
    // the collapse. The shipped palettes' own curated ink separation runs
    // continuously from 0.0013 (concrete dark) through 0.0065 (cuoio dark) to 0.055
    // (carbone) — there is no gap to put an absolute floor in that does not fail a
    // palette for a property it INHERITED from its own marks. So a pair is a
    // collapse only when the inks are closer than COLLAPSE_DIST *and* the marks
    // were not: that is the generator having destroyed a distinction the palette
    // carried, which is this arm's actual subject.
    for (const mode of ['light', 'dark']) {
      const inks = [];
      const marks = [];
      for (let n = 1; n <= 12; n += 1) {
        inks.push(catResolve(map, `--cat-${n}-text`, mode));
        marks.push(catResolve(map, `--cat-${n}-edge`, mode));
      }
      if (inks.some((v) => !v) || marks.some((v) => !v)) continue;
      const worst = catInkCollapsePairs(inks, marks);
      if (worst.length) {
        errors.push(
          `theme "${name}" ${mode}: ${worst.length} --cat-N-text pair(s) sit closer than ${CAT_INK_COLLAPSE_DIST} ` +
          `OKLab apart while their MARKS are distinguishable — the ink solve collapsed a distinction the ` +
          `palette carries: ${worst.slice(0, 4).join('; ')}. A categorical cycle whose ink collapses has ` +
          'stopped encoding the category. Re-run `node tools/derive-cat-ink.js` (its anti-collapse pass ' +
          'restores the marks\' own separation), or re-hue the marks.',
        );
      }
    }

    // ①–③ THE HUE CONTRACT — a11y-* separate by luminance + texture, not hue, and
    // are the sanctioned exception to these three layers only.
    if (/^a11y-/.test(name)) continue;
    scanned += 1;
    // The rendered mindmap label uses var(--on-cat-pale) unconditionally (mermaid.css),
    // with no base default — so that IS the ink, and its absence is a real defect.
    for (const mode of ['light', 'dark']) {
      const ink = catResolve(map, '--on-cat-pale', mode);
      // --on-cat-edge is the ink for text ON the saturated mark itself (the
      // categorical corner tag: decision / roadmap / compare-prose deep tags,
      // which set their background to var(--cat-N-edge)). Usually it flips per
      // canvas (white on the saturated light-mode mark, near-black on the pale
      // dark-mode mark); the vivid-mark themes (carbone) instead pin a flat
      // near-black. Either way it must clear the mark in BOTH modes — verify both.
      const markInk = catResolve(map, '--on-cat-edge', mode);
      const bg = catResolve(map, '--bg', mode);
      // Fail CLOSED: a required token that doesn't reduce to a color means the gate
      // cannot verify this theme — that is an error, never a silent skip. (A future
      // theme using color-mix() for these will trip this and must extend the gate or
      // declare an exemption, rather than quietly losing contrast coverage.)
      if (!ink) { errors.push(`theme "${name}" ${mode}: --on-cat-pale did not resolve to a color — the contrast gate cannot verify label legibility.`); continue; }
      if (!markInk) { errors.push(`theme "${name}" ${mode}: --on-cat-edge did not resolve to a color — the contrast gate cannot verify tag-on-mark legibility.`); continue; }
      if (!bg) { errors.push(`theme "${name}" ${mode}: --bg did not resolve to a color — the contrast gate cannot verify edge/canvas contrast.`); continue; }
      for (let n = 1; n <= 12; n += 1) {
        const fill = catResolve(map, `--cat-${n}-pale`, mode);
        const mark = catResolve(map, `--cat-${n}-edge`, mode);
        if (!fill || !mark) {
          errors.push(`theme "${name}" ${mode}: --cat-${n}-${!fill ? 'pale' : 'edge'} did not resolve to a color — the contrast gate cannot verify this slot.`);
          continue;
        }
        evaluated += 1;
        const edge = catContrast(mark, bg);
        const text = catContrast(ink, fill);
        const markText = catContrast(markInk, mark);
        const collapse = catContrast(fill, mark);
        if (edge < CAT_EDGE_FLOOR) {
          errors.push(
            `theme "${name}" ${mode}: --cat-${n}-edge (edge/border) vs --bg is ${edge.toFixed(2)}:1, ` +
            `below the ${CAT_EDGE_FLOOR}:1 graphical floor (WCAG 1.4.11). The branch/border must read against the canvas.`,
          );
        }
        if (text < CAT_TEXT_FLOOR) {
          errors.push(
            `theme "${name}" ${mode}: label ink (--on-cat-pale) vs --cat-${n}-pale is ${text.toFixed(2)}:1, ` +
            `below the ${CAT_TEXT_FLOOR}:1 AA floor. The node label must be legible on its fill.`,
          );
        }
        if (markText < CAT_TEXT_FLOOR) {
          errors.push(
            `theme "${name}" ${mode}: tag ink (--on-cat-edge) vs --cat-${n}-edge is ${markText.toFixed(2)}:1, ` +
            `below the ${CAT_TEXT_FLOOR}:1 AA floor. The categorical corner tag (decision/roadmap/compare-prose) must be legible on its mark.`,
          );
        }
        if (collapse < CAT_COLLAPSE_FLOOR) {
          errors.push(
            `theme "${name}" ${mode}: --cat-${n}-pale and --cat-${n}-edge are ${collapse.toFixed(2)}:1 apart — ` +
            `the categorical-collapse bug (fill == mark → node and branch one color). Fill and mark must be distinct tiers of the hue.`,
          );
        }
      }
    }
  }
  if (!scanned) errors.push('checkCatContrast found no hue-based themes to verify — the theme scan is broken.');
  // Coverage backstop: scanned themes must actually produce evaluations. Guards against
  // a silent-skip regression where themes match the filters but no slot is contrast-checked.
  else if (evaluated < scanned * 24) {
    errors.push(`checkCatContrast evaluated only ${evaluated} of the expected ${scanned * 24} slot×mode pairs — some slots did not resolve; coverage is incomplete.`);
  }
  // The ink layer's backstop is BY NAME, not by ratio. A ratio cannot catch the
  // regression it exists to catch: drop a whole palette family from the scan and
  // inkScanned and inkEvaluated shrink together, so `inkEvaluated < inkScanned * K`
  // stays satisfied and the gate reports nothing. Name every palette file that
  // failed to get scanned instead — that is unfixable by proportional shrinkage.
  const inkExpected = themeEntries(THEMES_DIR)
    .filter((f) => f.endsWith('.css') && !f.includes('audit'))
    .map((f) => f.replace(/\.css$/, ''));
  const inkMissed = inkExpected.filter((t) => !inkScannedNames.has(t));
  if (inkMissed.length) {
    errors.push(`checkCatContrast never verified --cat-N-text on ${inkMissed.length} palette(s): ${inkMissed.join(', ')}. Every shipped palette must be judged on the ink layer — no exemptions.`);
  }
  if (inkEvaluated !== inkScanned * 72) {
    errors.push(`checkCatContrast evaluated ${inkEvaluated} --cat-N-text slot×mode×surface pairs, expected exactly ${inkScanned * 72} (12 slots × 3 canvases × 2 surfaces) — some slot did not resolve; coverage is incomplete.`);
  }
}

// HARD RULE #27 — every subagent runs on Opus, and says so. Model tiering was
// tried here and retired (engineering/decisions/2026-07-28-model-tiering-retirement.md):
// what looked like cheap "lookup" work in this repo turns out to need the whole
// cascade / token / HARD-RULE picture in context to answer correctly rather than
// plausibly, and a downshifted agent fails in the expensive direction — well-formed,
// confident, wrong, and past every machine gate.
//
// Omitting `model:` would ALSO yield Opus today, by inheriting the session's. The
// gate still demands it be named, because an unstated policy is an accident of the
// current `/model` setting rather than a property of the repo. Two surfaces:
//   • `.claude/agents/*.md` — the roster. Frontmatter needs `model: opus`; a typo
//     (`opus-5`) silently falls back to inheritance instead of erroring.
//   • `.claude/workflows/*.{js,mjs,cjs}` (recursively) — every `agent()` call needs
//     `model:` in its options, resolved from the **AST**, not from text. Three
//     successive text-based versions of this check were all unsound, in both
//     directions (review on #1187): file-wide counting let any stray `{label, model}`
//     object mask an unpinned stage; a balanced-paren scan then still accepted a pin
//     that appeared in a prompt STRING, in a NESTED object, or in an inner call's
//     options, while wrongly REJECTING valid code whose options held an inline object,
//     a callback, or a `)` inside a regex — and a URL in a prompt broke it outright.
//     Parsing ends that whole class: `agent(…)` is a CallExpression whose LAST argument
//     is the options object, and nothing textual can impersonate one.
// COVERAGE BOUNDARY (be honest): this gate sees COMMITTED files only. An ad-hoc
// `Agent()` call in a live session is invisible to it — that path rides on the
// roster + the CLAUDE.md dispatch line, not on this check.
// See engineering/model-policy.md.
const acorn = require('acorn');
// One tier, by decision. `sonnet`, `haiku` and `fable` are rejected BY NAME rather
// than quietly accepted — re-adding one is a coordinated change across this list,
// engineering/model-policy.md, CLAUDE.md, engineering/workflow.md, .github/labels.json,
// the work-item form, AND the two ratchet tests that assert the collapse
// (test/unit/cli/check-ownership.test.js, test/unit/tools/sync-labels.test.js — they
// are MEANT to go red here). See engineering/model-policy.md § If a tier is ever added back.
const AGENT_MODELS = ['opus'];
const AGENTS_DIR = path.join(ROOT, '.claude', 'agents');
const WORKFLOWS_DIR = path.join(ROOT, '.claude', 'workflows');

// Minimal AST walker — acorn-walk is present but only transitively, so it is not
// safe to require. Visits every node with a `type`, skipping position bookkeeping.
function walkAst(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walkAst(child, visit);
    return;
  }
  if (typeof node.type === 'string') visit(node);
  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range') continue;
    walkAst(node[key], visit);
  }
}

// LAST match, not first — object-literal semantics are last-wins, so
// `{ model: 'opus', model: 'sonnet' }` evaluates to `sonnet`. Reading the FIRST
// `model` certified that object as pinned while it ran on a cheaper model: a
// false PASS through the only machine enforcement HARD RULE #27 has. Found by the
// red-team pass on #1240; `.claude/` is excluded from lint, so Biome's
// noDuplicateObjectKeys never sees it either.
const propIndexNamed = (obj, name) =>
  obj.properties.findLastIndex(
    (p) => p.type === 'Property' && !p.computed &&
      ((p.key.type === 'Identifier' && p.key.name === name) || (p.key.type === 'Literal' && p.key.value === name)),
  );
const propNamed = (obj, name) => {
  const i = propIndexNamed(obj, name);
  return i === -1 ? undefined : obj.properties[i];
};

// Every `agent(...)` call in a workflow, with whether its options pin a model.
// Returns { error } when the file cannot be parsed — an unreadable workflow is
// reported, never treated as compliant.
function agentCallPins(src) {
  let ast;
  try {
    ast = acorn.parse(src, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      allowReturnOutsideFunction: true, // workflow scripts top-level `return`
      allowAwaitOutsideFunction: true, //  …and top-level `await`
    });
  } catch (e) {
    return { error: e.message, calls: [] };
  }

  // `const spawn = agent` aliases the call, and a module-level `const opts = {...}`
  // may hold the options. Both were live bypasses under text scanning.
  //
  // The two are collected with DELIBERATELY different breadth, because getting them
  // wrong fails in opposite directions (both halves found in review on #1187):
  //
  //  • OPTIONS objects — module-level `const` ONLY. This is the soundness boundary.
  //    Accepting any declarator would let a block-scoped `const opts = {…}` in an
  //    unrelated function, or a `let` reassigned before the call, satisfy an
  //    `agent(p, opts)` elsewhere in the file — a false PASS certifying an unpinned
  //    stage. A module-level `const` is the one binding that is unambiguous without
  //    real scope analysis; anything else stays unresolved and is REPORTED.
  //
  //  • ALIASES — any scope. Narrowing these does not prevent a false pass, it just
  //    stops the gate seeing the call at all: a function-scoped `const spawn = agent`
  //    would make `spawn(p, {…})` invisible rather than flagged. Broader detection
  //    errs toward reporting, which is the safe direction here.
  const aliases = new Set(['agent']);
  walkAst(ast, (n) => {
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' &&
        n.init?.type === 'Identifier' && aliases.has(n.init.name)) aliases.add(n.id.name);
  });

  const objectConsts = new Map();
  for (const stmt of ast.body) {
    const decl = stmt.type === 'ExportNamedDeclaration' ? stmt.declaration : stmt;
    if (decl?.type !== 'VariableDeclaration' || decl.kind !== 'const') continue;
    for (const d of decl.declarations) {
      if (d.id.type === 'Identifier' && d.init?.type === 'ObjectExpression') objectConsts.set(d.id.name, d.init);
    }
  }

  const calls = [];
  walkAst(ast, (n) => {
    if (n.type !== 'CallExpression' || n.callee.type !== 'Identifier' || !aliases.has(n.callee.name)) return;
    const last = n.arguments[n.arguments.length - 1];
    let options = null;
    if (last?.type === 'ObjectExpression') options = last;
    else if (last?.type === 'Identifier' && objectConsts.has(last.name)) options = objectConsts.get(last.name);

    if (!options) {
      calls.push({ label: null, pinned: false, reason: 'options-unresolved', value: null });
      return;
    }
    const modelIdx = propIndexNamed(options, 'model');
    const model = modelIdx === -1 ? undefined : options.properties[modelIdx];
    const label = propNamed(options, 'label');
    // A spread AFTER the pin overrides it: `{ model: 'opus', ...OVERRIDE }` runs on
    // whatever OVERRIDE.model says. Resolving that needs real value analysis, so the
    // honest answer is "cannot tell" — REPORT it rather than certify the visible pin.
    // (A spread BEFORE the pin is harmless: the later literal wins.) Found by the
    // red-team pass on #1240, alongside the duplicate-key hole above; both certified
    // a stage as pinned while it ran on a cheaper model.
    const lastSpreadIdx = options.properties.findLastIndex((p) => p.type === 'SpreadElement');
    // Distinguish WHY a call isn't pinned. Collapsing these into one message sends
    // someone hunting for a missing field when the value is the actual problem
    // (found in review on #1187) — the roster half already separates them.
    const [reason, value] =
      lastSpreadIdx > modelIdx ? ['spread-override', null]
      : !model ? ['missing', null]
      : model.value.type !== 'Literal' ? ['dynamic', null]
      : AGENT_MODELS.includes(model.value.value) ? ['pinned', model.value.value]
      : ['invalid', String(model.value.value)];
    calls.push({
      label:
        label?.value.type === 'Literal' ? String(label.value.value)
        : label?.value.type === 'TemplateLiteral' ? label.value.quasis.map((q) => q.value.cooked).join('…')
        : null,
      pinned: reason === 'pinned',
      reason,
      value,
    });
  });
  return { error: null, calls };
}

// Workflow sources, recursively — `.mjs` and a subdirectory were both silent
// escape hatches when this filtered a flat `.js` listing.
function listWorkflowFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listWorkflowFiles(p, out);
    else if (/\.(?:js|mjs|cjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

// Agent definitions, recursively and directory-safe. The roster half used to be a
// flat `readdirSync` + `endsWith('.md')`, which left two holes the red-team pass on
// #1240 probed: an agent in a SUBDIRECTORY was invisible (while the workflow half
// above already recursed — an undocumented asymmetry), and a DIRECTORY named `x.md`
// made the later readFileSync throw an uncaught EISDIR, killing build:check with a
// stack trace instead of a gate error. README.md documents the roster rather than
// defining an agent — the harness registers agents by frontmatter, so it is not a
// missing pin.
function listAgentFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listAgentFiles(p, out);
    else if (e.name.endsWith('.md') && e.name !== 'README.md') out.push(p);
  }
  return out;
}

// The YAML scalar after `model:` — tolerant of what a human will actually write.
// A raw \S+ capture would take `'sonnet'` WITH its quotes and reject valid YAML, and
// would reject a trailing `# comment` outright; both are false positives that teach
// people to distrust the gate. Strip the comment, then the quotes.
function declaredModel(frontmatter) {
  const m = /^model:[ \t]*(.*)$/m.exec(frontmatter);
  if (!m) return null;
  const value = m[1]
    .replace(/\s+#.*$/, '') // trailing YAML comment
    .trim()
    .replace(/^(['"])([\s\S]*)\1$/, '$2') // surrounding quotes, either style
    .trim();
  return value || null; // a bare `model:` with no value declares nothing
}

/**
 * The chat's tools that predate use-case manifests (engineering/decisions/2026-11-17-use-case-layer.md
 * §3.5, §10.1). Legacy means two things, both temporary: the tool's handler still lives in the chat's
 * `createToolbox` rather than a pure `<id>.kernel.mjs`, and its schema keeps the shape it had when it
 * moved with no model-visible change (unbounded strings, undescribed properties). A tool leaves this list
 * only when it has a kernel AND its schema meets the rules below; tightening a schema is a model-visible
 * change and waits for #3208 item 34's replay of real sessions. The list only shrinks: a new use case
 * meets the rules, and a stale entry fails.
 */
const SANCTIONED_LEGACY_USE_CASES = Object.freeze([
  'caption_asset', 'chart_from_data', 'check_deck', 'create_deck', 'edit_slides', 'find_text', 'list_assets',
  'preview_speech', 'read_component', 'read_front_matter', 'read_guide', 'read_slides', 'render_slide',
  'replace_text', 'set_finish', 'set_front_matter', 'set_terms', 'set_theme', 'view_asset',
]);

/** The longest `describe` text a new use case may carry: the "when not to use it" fits; an essay does not. */
const USE_CASE_DESCRIBE_MAX = 1200;
/** A property description is sent to the model on every request: a line, not a page. */
const USE_CASE_PROPERTY_DESCRIPTION_MAX = 300;
/** A bound that bounds nothing (`maxLength: 1e12`) is not a bound. */
const USE_CASE_BOUND_MAX = { maxLength: 100000, maxItems: 1000, maxProperties: 1000 };
/**
 * The JSON Schema a new use case's input may use. Small on purpose: every keyword here is one the gate
 * below can see through. `allOf`, `oneOf`, `not`, `$ref`, `patternProperties` and `prefixItems` can hide
 * an unbounded value from it, so they are refused rather than half-checked.
 */
const USE_CASE_INPUT_KEYWORDS = new Set(['type', 'description', 'enum', 'const', 'default', 'properties', 'required', 'additionalProperties', 'items', 'minItems', 'maxItems', 'uniqueItems', 'minLength', 'maxLength', 'pattern', 'format', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minProperties', 'maxProperties', 'propertyNames', 'anyOf']);

/**
 * The rules a use-case manifest's SHAPE cannot state (the schema is checked by checkManifestSchemas):
 * every input compiles as JSON Schema; the legacy list is closed and current; and every other use case
 * ships a pure kernel beside its manifest and an input a model can call from the schema alone, bounded
 * and described at every depth (use-case-layer.md §2, §3.2, §3.5).
 */
/**
 * THE USE-CASE VALIDATORS ship no ajv (use-case-layer.md §7, §10 step 2). The dispatcher runs each use case's
 * generated validator (lib/use-cases/<id>/<id>.validate.mjs) before its handler, so a validator is code every
 * host ships. ajv's standalone mode writes them with `unicode: false`, which keeps a string-length check from
 * importing ajv's runtime; ajv 8.20 calls that option deprecated, so an upgrade could quietly bring the import
 * back. This holds the shape the dispatcher depends on:
 *   - every manifest has its validator, and no validator outlives its manifest;
 *   - a validator imports nothing at all, from ajv or anywhere else (checkAjvBoundary covers only the ajv family);
 *   - the index (validators.generated.mjs) imports exactly one validator per manifest, and nothing else.
 * Whether a validator matches its manifest NOW is the generator's own --check, which build:check runs.
 */
function checkUseCaseValidators(errors, { root = ROOT } = {}) {
  const dir = path.join(root, 'lib', 'use-cases');
  if (!fs.existsSync(dir)) return;
  const JS_STRING = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
  const ANY_IMPORT = /\bimport\s*(?:[\s{*"'`(]|$)|\brequire\s*\(|\bexport\s+[^;]*\bfrom\s*["'`]/m;
  const ids = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const manifest = path.join(dir, ent.name, `${ent.name}.use-case.json`);
    const validator = path.join(dir, ent.name, `${ent.name}.validate.mjs`);
    const hasManifest = fs.existsSync(manifest);
    const hasValidator = fs.existsSync(validator);
    if (hasManifest) ids.push(ent.name);
    if (hasManifest && !hasValidator) {
      errors.push(`${relPosix(root, manifest)} has no validator: run \`npm run build\` (tools/build-use-cases.js) and commit ${relPosix(root, validator)}. The dispatcher refuses a use case without one.`);
    }
    if (hasValidator && !hasManifest) {
      errors.push(`${relPosix(root, validator)} has no manifest beside it: delete it, or restore ${ent.name}.use-case.json.`);
    }
    // String contents blanked first: a field named `from` or `import`, or an error message, is text, not a module.
    // A real import still matches, its specifier reduced to "".
    if (hasValidator && ANY_IMPORT.test(stripJsComments(readCssSource(validator)).replace(JS_STRING, '""'))) {
      errors.push(
        `${relPosix(root, validator)} imports a module. A use-case validator is shipped to every host and must be ` +
          'self-contained (use-case-layer.md §7). If an ajv upgrade made the standalone code import its runtime ' +
          '(the deprecated `unicode: false` no longer holds), restrict the manifest to keywords that compile without one.',
      );
    }
  }
  const index = path.join(dir, 'validators.generated.mjs');
  if (!ids.length) return;
  if (!fs.existsSync(index)) {
    errors.push(`lib/use-cases/validators.generated.mjs is missing: run \`npm run build\` (tools/build-use-cases.js).`);
    return;
  }
  const src = stripJsComments(readCssSource(index));
  const imported = [...src.matchAll(/\bimport\s+[^;]*?\bfrom\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
  const want = ids.map((id) => `./${id}/${id}.validate.mjs`);
  const extra = imported.filter((s) => !want.includes(s));
  const missing = want.filter((s) => !imported.includes(s));
  if (extra.length || missing.length || /\brequire\s*\(|\bimport\s*\(/.test(src)) {
    errors.push(
      `lib/use-cases/validators.generated.mjs must import exactly one validator per manifest and nothing else` +
        `${missing.length ? `; missing ${missing.join(', ')}` : ''}${extra.length ? `; unexpected ${extra.join(', ')}` : ''}. Run \`npm run build\`.`,
    );
  }
}

function checkUseCaseManifests(errors, { root = ROOT, legacy = SANCTIONED_LEGACY_USE_CASES } = {}) {
  const dir = path.join(root, 'lib', 'use-cases');
  if (!fs.existsSync(dir)) return;
  const { compileInputSchema } = require('./manifest-schemas.js');
  const { sampleValue } = require('./build-use-cases.js');
  const seen = new Map();
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const file = path.join(dir, ent.name, `${ent.name}.use-case.json`);
    if (!fs.existsSync(file)) continue;
    const rel = relPosix(root, file);
    let m;
    try {
      m = JSON.parse(readCssSource(file));
    } catch (e) {
      errors.push(`${rel}: not valid JSON (${e.message}).`);
      continue;
    }
    seen.set(m.id, m);
    // Every input, legacy or not, is real JSON Schema: a typo (`"strng"`, `requried`) would otherwise go
    // into every chat request, and some providers refuse a request whose tool schema does not compile.
    const invalid = m.input ? compileInputSchema(sampleValue(m.input)) : 'missing';
    if (invalid) errors.push(`${rel}: input is not valid JSON Schema (${invalid}).`);
    if (m.legacy) {
      if (!legacy.includes(m.id)) errors.push(`${rel}: \`legacy: true\` is only for the chat tools that predate manifests (SANCTIONED_LEGACY_USE_CASES, closed). A new use case meets the rules below instead.`);
      continue;
    }
    // A new use case is a manifest PLUS a pure kernel (§2, §5.1), not a handler in a host's closure.
    if (!fs.existsSync(path.join(dir, ent.name, `${ent.name}.kernel.mjs`))) errors.push(`${rel}: a new use case ships its kernel beside it, ${ent.name}/${ent.name}.kernel.mjs (use-case-layer.md §5.1); a handler inside a host is legacy only.`);
    for (const [host, text] of Object.entries(m.describe || {})) {
      if (typeof text === 'string' && text.length > USE_CASE_DESCRIBE_MAX) errors.push(`${rel}: describe.${host} is ${text.length} characters; keep it to ${USE_CASE_DESCRIBE_MAX}, with when to use it and when not.`);
    }
    walkUseCaseInput(m.input, 'input', rel, errors);
  }
  for (const id of legacy) {
    const m = seen.get(id);
    if (!m) errors.push(`SANCTIONED_LEGACY_USE_CASES names "${id}", which has no manifest: remove the stale entry.`);
    else if (!m.legacy) errors.push(`SANCTIONED_LEGACY_USE_CASES names "${id}", whose manifest is no longer legacy: remove the stale entry.`);
  }
}

/** Every keyword known, every value typed, every object closed or bounded, every string, array and map
 *  bounded, every property described in a line, at every depth. */
function walkUseCaseInput(schema, where, rel, errors) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return;
  for (const k of Object.keys(schema)) if (!USE_CASE_INPUT_KEYWORDS.has(k)) errors.push(`${rel}: ${where} uses \`${k}\`, outside the keywords a use case's input may use (USE_CASE_INPUT_KEYWORDS).`);
  const types = [].concat(schema.type || []);
  if (!types.length && !schema.enum && !('const' in schema) && !schema.anyOf) errors.push(`${rel}: ${where} has no type.`);
  for (const [k, max] of Object.entries(USE_CASE_BOUND_MAX)) if (typeof schema[k] === 'number' && schema[k] > max) errors.push(`${rel}: ${where}.${k} is ${schema[k]}; a bound over ${max} bounds nothing.`);
  if (types.includes('string') && !schema.enum && !('const' in schema) && schema.maxLength === undefined) errors.push(`${rel}: ${where} is a string with no maxLength.`);
  if (types.includes('array') && schema.maxItems === undefined) errors.push(`${rel}: ${where} is an array with no maxItems.`);
  if (types.includes('object')) {
    const ap = schema.additionalProperties;
    if (ap && typeof ap === 'object') {
      if (schema.maxProperties === undefined) errors.push(`${rel}: ${where} is a map with no maxProperties.`);
    } else if (ap !== false) errors.push(`${rel}: ${where} needs \`additionalProperties: false\` (or a bounded map), so a misspelled argument is refused, not ignored.`);
  }
  for (const [k, sub] of Object.entries(schema.properties || {})) {
    const d = sub && typeof sub === 'object' ? sub.description : undefined;
    if (typeof d !== 'string' || !d.trim()) errors.push(`${rel}: ${where}.properties.${k} has no description.`);
    else if (d.length > USE_CASE_PROPERTY_DESCRIPTION_MAX) errors.push(`${rel}: ${where}.properties.${k}'s description is ${d.length} characters; keep it to ${USE_CASE_PROPERTY_DESCRIPTION_MAX}.`);
    walkUseCaseInput(sub, `${where}.${k}`, rel, errors);
  }
  if (schema.items) walkUseCaseInput(schema.items, `${where}[]`, rel, errors);
  if (schema.additionalProperties && typeof schema.additionalProperties === 'object') walkUseCaseInput(schema.additionalProperties, `${where}{}`, rel, errors);
  for (const branch of schema.anyOf || []) walkUseCaseInput({ ...branch, description: branch.description ?? 'branch' }, where, rel, errors);
}

// `dirs` is injectable so the tests can drive the REAL function over fixture trees
// and assert its actual errors. The previous tests asserted against a re-implementation
// of this logic, which meant deleting the gate's call site left the suite green —
// found by the maker-checker pass on #1187.
function checkAgentModelPinning(errors, dirs = {}) {
  const agentsDir = dirs.agents || AGENTS_DIR;
  const workflowsDir = dirs.workflows || WORKFLOWS_DIR;
  // A MISSING roster is not "nothing to check" — it means the enforcement surface
  // CLAUDE.md and engineering/model-policy.md point at is gone, so the Opus-only
  // policy stops being stated anywhere and reverts to whatever the session happens
  // to be set to. Treat it exactly like an empty one. (The workflows half below
  // early-returns instead, and that asymmetry is deliberate: no workflows dir means
  // no agent() calls exist, so there is nothing that COULD drift.)
  if (!fs.existsSync(agentsDir)) {
    errors.push(
      '.claude/agents/ does not exist — the roster is the enforcement surface for HARD RULE #27, ' +
      'and without it nothing states the Opus-only policy. Restore it, or retire the rule in ' +
      'CLAUDE.md and engineering/model-policy.md and delete this gate.',
    );
  } else {
    const agents = listAgentFiles(agentsDir);
    if (!agents.length) {
      errors.push(
        '.claude/agents/ has no agent definitions — the roster is the enforcement surface for ' +
        'HARD RULE #27; an empty roster leaves the Opus-only policy unstated. ' +
        'Restore it or retire the rule in engineering/model-policy.md.',
      );
    }
    for (const file of agents) {
      const rel = relPosix(ROOT, file);
      const src = readCssSource(file);
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(src); // \r? — CRLF is still valid frontmatter
      if (!fm) {
        errors.push(`${rel} has no YAML frontmatter — HARD RULE #27 needs a \`model:\` field there.`);
        continue;
      }
      const declared = declaredModel(fm[1]);
      if (!declared) {
        errors.push(
          `${rel} declares no \`model:\` in its frontmatter (HARD RULE #27), so its tier is whatever ` +
          `the session happens to be set to rather than a property of this repo. Add \`model: opus\` ` +
          `— see engineering/model-policy.md.`,
        );
      } else if (!AGENT_MODELS.includes(declared)) {
        errors.push(
          `${rel} pins \`model: ${declared}\` (HARD RULE #27). This repo runs every agent on \`opus\`; ` +
          `model tiering was tried and retired because a downshifted agent fails silently here ` +
          `(engineering/model-policy.md). Use \`opus\`. (A real tier name runs at that tier; a name ` +
          `the harness does not recognize at all falls back to the session model rather than ` +
          `erroring — both are silent, which is why this is gated.)`,
        );
      }
    }
  }
  for (const file of listWorkflowFiles(workflowsDir)) {
    const rel = relPosix(ROOT, file);
    const { error, calls } = agentCallPins(readCssSource(file));
    if (error) {
      errors.push(
        `${rel} does not parse (${error}) — the HARD RULE #27 gate cannot read its agent() calls, ` +
        `so it cannot confirm their \`model:\` pins. Fix the syntax.`,
      );
      continue;
    }
    calls.forEach((call, i) => {
      if (call.pinned) return;
      const which = call.label ? `\`${call.label}\`` : `#${i + 1}`;
      const head = `${rel}: agent() call ${which}`;
      errors.push(
        {
          'options-unresolved':
            `${head} passes options the gate cannot resolve statically (HARD RULE #27) — pass an ` +
            `inline object literal, or a module-level \`const\`, so the \`model:\` pin is checkable.`,
          'spread-override':
            `${head} spreads into its options AFTER the \`model:\` key (HARD RULE #27), so the ` +
            `spread silently wins at runtime and the visible pin proves nothing. Put the spread ` +
            `BEFORE \`model: 'opus'\`, or inline the options, so the pin is the last word.`,
          dynamic:
            `${head} computes its \`model:\` rather than naming one (HARD RULE #27), so the gate ` +
            `cannot confirm the tier. Use the string literal \`'opus'\`.`,
          invalid:
            `${head} pins \`model: '${call.value}'\` (HARD RULE #27). This repo runs every agent ` +
            `on \`opus\`; model tiering was tried and retired (engineering/model-policy.md). ` +
            `Use \`'opus'\`.`,
          missing:
            `${head} passes no \`model:\` in its options (HARD RULE #27), so that stage's tier is ` +
            `whatever the session is set to rather than a property of this repo. Add ` +
            `\`model: 'opus'\` to its options per engineering/model-policy.md.`,
        }[call.reason],
      );
    });
  }
}

function checkSkillFreshness(errors, dir = SKILLS_DIR) {
  if (!fs.existsSync(dir)) return; // skills not present — nothing to guard
  for (const a of skillFreshnessAssertions()) {
    const file = path.join(dir, a.file);
    if (!fs.existsSync(file)) {
      errors.push(`design/skills/${a.file} is missing — the skill-freshness gate expects it.`);
      continue;
    }
    const src = readCssSource(file);
    // Enforce EVERY occurrence of the marker, not just the first — a skill states a
    // count in several human-read places (prose + skeleton + checklist), and a later
    // one can drift while the first stays right. matchAll catches all of them.
    const matches = [...src.matchAll(new RegExp(a.marker.source, `${a.marker.flags.replace('g', '')}g`))];
    if (!matches.length) {
      errors.push(
        `design/skills/${a.file}: the skill-freshness marker for the ${a.what} is gone ` +
        `(expected text matching ${a.marker}). Keep the marker phrasing so the gate can verify the ` +
        `count against ${a.source}, or update the marker in tools/check-ownership.js (checkSkillFreshness).`,
      );
      continue;
    }
    // Fail closed: an assertion whose source count couldn't be determined (null)
    // means the gate can't verify this fact — a loud error, never a silent pass.
    if (a.actual == null) {
      errors.push(
        `design/skills/${a.file}: the skill-freshness gate could not derive the ${a.what} from ` +
        `${a.source} (structural change?). Fix the source-reader in checkSkillFreshness ` +
        `(tools/check-ownership.js) so the ${a.what} can be verified again.`,
      );
      continue;
    }
    for (const mm of matches) {
      const claimed = Number(mm[1]);
      if (claimed !== a.actual) {
        errors.push(
          `design/skills/${a.file}: states ${a.what} = ${claimed}, but ${a.source} has ${a.actual}. ` +
          `A self-contained skill inlines this fact — update the skill's number to ${a.actual}.`,
        );
        break;
      }
    }
  }
  // Every required core token must be NAMED in theme.md, so a token rename can't
  // silently rot the theme skill's teaching (its skeleton + required-list teach them).
  const themeFile = path.join(dir, 'theme.md');
  if (fs.existsSync(themeFile)) {
    const themeSrc = fs.readFileSync(themeFile, 'utf8');
    const missing = REQUIRED_THEME_TOKENS.filter((t) => !themeSrc.includes(t));
    if (missing.length) {
      errors.push(
        `design/skills/theme.md omits ${missing.length} required core token(s): ${missing.join(', ')}. ` +
        `The theme skill must name every REQUIRED_THEME_TOKENS entry.`,
      );
    }
    // The categorical mental model drifted once already (2026-07 recolor #1022):
    // theme.md taught the retired L≈87/L≈32 recipe and a fixed non-flipping ink,
    // both of which now FAIL checkCatContrast. These markers pin the load-bearing
    // concepts of the current model so a future rewrite that drops them re-rots the
    // skill and is caught here — not just when a NUMBER changes.
    const conceptMarkers = [
      { needle: '--cat-N-texture', what: 'the categorical texture adoption channel (engineering/textures.md)' },
      { needle: 'three-layer', what: 'the three-layer categorical contrast contract (#1022)' },
      { needle: 'checkCatContrast', what: 'the checkCatContrast gate that enforces the categorical contract' },
    ];
    // Search only the TEACHING body, not the "Canonical sources" footer — otherwise
    // a lone link in the footer satisfies the check even if the recipe prose that
    // actually teaches the concept was gutted. The concept must be TAUGHT, not merely
    // mentioned. (Fail closed if the footer heading is absent: search the whole file.)
    const canonIdx = themeSrc.search(/^##\s+Canonical sources/m);
    const teaching = canonIdx === -1 ? themeSrc : themeSrc.slice(0, canonIdx);
    const droppedConcepts = conceptMarkers.filter((c) => !teaching.includes(c.needle));
    if (droppedConcepts.length) {
      errors.push(
        `design/skills/theme.md no longer teaches ${droppedConcepts.length} load-bearing categorical ` +
        `concept(s): ${droppedConcepts.map((c) => `${c.what} [expected the string "${c.needle}"]`).join('; ')}. ` +
        `The theme skill must teach the current categorical model (three-layer contrast + texture channel), ` +
        `not the retired L≈87/L≈32 recipe.`,
      );
    }
  }
  // component.md taught `@layer components` (2026-07), but @layer is inert here and
  // a layered component rule LOSES to an unlayered base rule regardless of specificity
  // (engineering/cascade.md) — following it produced a component whose CSS silently lost
  // the cascade. chart-component.md carried the SAME wrapper in its CSS skeleton (a chart
  // IS a component; every shipped chart CSS — piechart, funnel, map — is unlayered), and
  // the original guard only covered component.md, so it survived the #1032 pass. Pin the
  // correction across BOTH CSS-authoring skills: neither may show an `@layer … {` block
  // wrapper in its CSS, and each must TEACH the unlayered convention (the word "unlayered").
  const CSS_AUTHORING_SKILLS = ['component.md', 'chart-component.md'];
  for (const skill of CSS_AUTHORING_SKILLS) {
    const f = path.join(dir, skill);
    if (!fs.existsSync(f)) continue;
    const src = fs.readFileSync(f, 'utf8');
    // Match any @layer BLOCK wrapper — `@layer {`, `@layer components {`, `@layer x {` —
    // not just the exact historical string, so a differently-named or anonymous wrapper
    // can't slip the guard. The optional-single-name + `\s*\{` shape deliberately does NOT
    // match the sanctioned declaration form `@layer a, b, c;` (no block), and avoids the
    // cross-file greedy false-match a broad `[^;{]*\{` would cause against prose that
    // mentions `@layer` far above some later `{`.
    if (/@layer(\s+[\w-]+)?\s*\{/.test(src)) {
      errors.push(
        `design/skills/${skill} shows an \`@layer … {\` block wrapper in its CSS. Component/chart CSS is ` +
        'UNLAYERED here (engineering/cascade.md) — a layered rule loses to unlayered base rules regardless ' +
        'of specificity. Remove the wrapper; use bare selectors. (Keep any prose mention of the wrapper ' +
        'without an opening brace so this gate does not false-fire.)',
      );
    }
    if (!/unlayered/i.test(src)) {
      errors.push(
        `design/skills/${skill} no longer teaches the UNLAYERED CSS convention (expected the word ` +
        '"unlayered"). Component/chart CSS carries no `@layer` wrapper (cascade.md); the skill must say so.',
      );
    }
  }
}

// §8 rule 5 + rule 11 — the STANDING ORACLE for split behavior
// (engineering/decisions/2026-07-22-structure-derived-split-patterns.md). Rule 5 asks for
// "a committed, blessed golden of {component → (axis, read-across, cover-class,
// reshape-class)}, gated in build:check, so a later DOM refactor that drifts a *default*
// fails CI"; rule 11 adds that the record documents a VERIFIED default and never mints one.
//
// Two things fail here, and they catch different classes of defect:
//   (a) TREATMENT CONSISTENCY — a manifest that contradicts its own §0c placement. This is
//       the #1193 class: `matrix-2x2` is resolved as an atomic text grid and `split-compare`
//       as read-across, yet both shipped a live split axis (declared under `adapt.capacity`,
//       which reads like a per-family count estimate but the registry consumes as an OPT-IN),
//       so a portrait render shredded a 2×2 into pages showing two of four quadrants. §0c's
//       own follow-on list named the first and missed the second — prose cannot fail CI.
//   (b) RECORD DRIFT — any change to a component's derived split facts that was not blessed.
//       `npm run oracle:bless` updates the record deliberately; the diff is the review artifact.
function checkSplitOracle(manifests, errors) {
  const { splitFactsFor, treatmentViolations } = require('../lib/core/split-facts');
  const ORACLE = path.join(ROOT, 'test', 'oracle', 'split-oracle.json');
  for (const m of manifests) {
    for (const v of treatmentViolations(m, splitFactsFor(m))) errors.push(v);
  }
  let record = null;
  try { record = JSON.parse(fs.readFileSync(ORACLE, 'utf8')); } catch { /* handled below */ }
  const blessed = record?.components || null;
  if (!blessed) {
    errors.push(
      'split oracle record missing or unreadable (test/oracle/split-oracle.json) — §8 rule 5 ' +
      'requires a committed blessed golden. Run `npm run oracle:bless`.',
    );
    return;
  }
  const fresh = {};
  for (const m of manifests) fresh[m.name] = splitFactsFor(m);
  // §8 rule 11's PRECONDITION, not just its drift half. Diffing recomputed manifest
  // facts can only catch a default that MOVED; it says nothing about whether the
  // default was right the first time, so before this the first `--bless` on a newly
  // enrolled component minted its split behavior and the gate then defended it. The
  // check lives in bless-split-oracle.js and is shared, so the tool that writes the
  // record and the gate that reads it cannot disagree about what "verified" means.
  for (const p of require('./bless-split-oracle').attestationProblems(fresh, record.verified || {})) {
    errors.push(p);
  }
  for (const name of Object.keys(fresh)) {
    if (!blessed[name]) {
      errors.push(
        `${name}: not in the blessed split oracle. A new component's split behavior is a ` +
        `DECISION, not a default (§8 rule 11) — confirm its §0c treatment, then ` +
        `\`npm run oracle:bless\`.`,
      );
      continue;
    }
    for (const k of Object.keys(fresh[name])) {
      const a = JSON.stringify(fresh[name][k]);
      const b = JSON.stringify(blessed[name][k]);
      if (a !== b) {
        errors.push(
          `${name}.${k}: split behavior DRIFTED from the blessed oracle (${b} → ${a}). ` +
          `If intended, \`npm run oracle:bless\` and justify it in the PR; the record is ` +
          `the review artifact (§8 rule 5). If not, the manifest change has a side effect ` +
          `on how this component splits.`,
        );
      }
    }
  }
  for (const name of Object.keys(blessed)) {
    if (!fresh[name]) {
      errors.push(
        `${name}: in the blessed split oracle but no longer a component — a STALE entry ` +
        `(the record must not rot). Re-bless after confirming the removal was intended.`,
      );
    }
  }
}

/**
 * Every engine/theme stylesheet must PARSE cleanly.
 *
 * esbuild's CSS parser is deliberately forgiving: it warns about a construct it
 * cannot read, drops it, and emits the rest — so `npm run build` succeeded on a
 * bundle carrying literal garbage, and nothing downstream ever said so. The
 * warnings were there the whole time; the minifier just discarded them
 * (`tools/minify-css.js` destructured `{ code }`).
 *
 * That is not cosmetic. A stray `` ` `` in radar.styles.css — a fenced example
 * inside a comment that a bad edit spliced a real rule into — made Marp's
 * stricter postcss reject the WHOLE bundle: `Cannot register theme CSS:
 * lattice.css`, i.e. every Export-to-Marp deck rendering with no palette at all.
 * One unreadable character 265KB into a minified file cost the entire theme.
 *
 * So the signal is promoted to a gate, per FILE (the bundle's line numbers point
 * nowhere useful). Budget 0 — a CSS parse warning is a defect, never a ratchet.
 */
function checkCssSyntax(errors) {
  const esbuild = require('esbuild');
  for (const file of [...listCssFiles(LIB_DIR), ...listCssFiles(THEMES_DIR)]) {
    const rel = relPosix(ROOT, file);
    let warnings = [];
    try {
      ({ warnings } = esbuild.transformSync(readCssSource(file), { loader: 'css' }));
    } catch (err) {
      errors.push(`${rel}: CSS does not parse — ${err.message.split('\n')[0]}`);
      continue;
    }
    for (const w of warnings) {
      errors.push(
        `${rel}:${w.location?.line ?? '?'}: CSS parse warning — ${w.text}. esbuild drops what ` +
        `it cannot read and builds anyway, but Marp's postcss rejects the whole bundle, so a ` +
        `single unreadable token costs the entire theme registration. Budget is 0.`,
      );
    }
  }
}

// ── Universal table guard (anti-rot for base.elements.css's deny list) ───────
//
// base.elements.css gives every slide a default `<table>` treatment — the gap
// #1292 exposed: until it landed, EVERY table rule in the engine was scoped to a
// component, so a plain GFM table on a `content` slide, a base-modifier slide, or
// an un-classed slide rendered at raw browser defaults.
//
// That default is scoped to the stage's own child AND guarded by a deny list of
// the components that style `<table>` themselves. The deny list is the fragile
// part, and specificity does NOT make it optional — a component rule (0,1,N)
// beats the base element rules (0,0,N) only for the properties it DECLARES, so a
// universal zebra or cell border lands unopposed on a specialist that never
// declared one (table and statute-stack.lane declare no zebra;
// math.derivation borders `tbody tr`, not `td`). A NEW table component that
// forgets the deny entry therefore ships silently double-styled.
//
// So the list is gated the way #22/#24 gate theirs: a component that styles a
// table element and is NOT denied fails, and a denied component that no longer
// styles one fails as stale.
//
// Entries are CLASS SETS, not names, because ownership is at the granularity the
// owning CSS actually claims: `math` styles a table only under `.derivation`, and
// `statute-stack` only under `.lane`. A name-granularity entry for either would
// withhold the default from a bare `_class: math` slide — reintroducing the very
// defect. So a claim of `section.math.derivation td` is denied by `:not(.math
// .derivation)` and NOT by `:not(.math)`, and the gate enforces both directions:
// every claim must be COVERED by some entry (the entry's classes are a subset of
// the claim's), and every entry must EXACTLY equal some claim (so an over-broad
// entry like `:not(.math)` fails instead of silently over-withholding).
//
// COVERAGE BOUNDARY (be honest): a CLAIM is a rule whose SUBJECT — the last
// compound in the selector — is a table element, AND whose selector chains a class
// directly onto a `section`/`figure` compound naming a known component. That is
// the idiom every component uses. Three things are deliberately not claims:
//   • a rule that merely MENTIONS a table in a non-subject position
//     (base.modifiers' `:is(ul,ol,blockquote,table) + p` below-note promotion
//     styles the `<p>`, not the table);
//   • cross-cutting decoration naming no component (base.focus's
//     `[data-focus-*] tr.lat-focus` row treatments), which decorates whatever
//     table it lands on and claims nothing;
//   • base's own SUPPORT rules for the universal treatment — today the dark-bookend
//     ink rebind in base.modifiers.css — which are written `section:is(.title, …)`
//     precisely so they do not read as a claim.
// A fourth check has nothing to do with claims: every rule IN the guard block must
// carry the SAME deny set. See universalTableDenyEntries for why a union is wrong.
//
// KNOWN BLIND SPOTS, recorded rather than papered over — "it cannot rot" would be
// an overstatement, and these are the specific holes:
//   • a component that scopes with an attribute BEFORE its class
//     (`section[data-family="strip"].glossary td`) — the repo stamps `data-family`
//     widely, so this ordering is one refactor away;
//   • native CSS nesting (`section.foo { & td { … } }`) is NOT a hole: every
//     nested source is listed in build-css.js NESTED_SOURCES and read flat through
//     readCssSource, the same rules the build ships;
//   • `themes/*.css`, which this gate does not walk;
//   • a component the Studio GENERATES at runtime. lib/layout/ai.js tells the
//     generator to style `section.<name> table/thead th/td` with `border-bottom`
//     and says nothing about a zebra, so a generated component's table can take
//     base's row wash unopposed. Its class never appears in lib/, so no gate here
//     can see it and no entry could be added — the fix, if it becomes real, is in
//     the generator's prompt, not here.
const TABLE_ELEMENTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'col', 'colgroup']);
const UNIVERSAL_TABLE_CSS = path.join(ROOT, 'lib', 'base', 'base.elements.css');

/**
 * True when the selector's SUBJECT targets a table element. Delegates to the
 * shared subject resolver (HARD RULE #15) rather than re-deriving it, which is
 * what buys the `> :is(td, th)` case — base.focus.css's resident idiom for
 * styling a cell pair, and a form an author would reasonably copy.
 */
function subjectIsTableElement(sel) {
  return subjectTargetsElement(sel, (el) => TABLE_ELEMENTS.has(el));
}

/** `.a.b` → sorted ['a','b']; the canonical key for a deny entry / a claim. */
function classSetKey(classes) {
  return [...new Set(classes)].sort().join('.');
}

/**
 * Deny entries declared by the universal-table guard, PER table-subject selector.
 *
 * Per-selector, not unioned, and that is the whole point. The block is six rules
 * that each repeat the full guard; a union would report `math.derivation` guarded
 * as long as ONE of the six still named it, so dropping it from just the `td` rule
 * — the exact case that doubles math.derivation's borders — would pass silently.
 * That is the most likely form of rot in a hand-repeated selector, so the gate
 * demands every rule carry the identical set and reports any that is short.
 */
function universalTableDenyEntries(guardCss) {
  const perSelector = [];
  for (const sel of topLevelSelectors(guardCss).flatMap(splitTopLevel)) {
    if (!subjectIsTableElement(sel)) continue;
    const entries = new Set();
    for (const m of sel.matchAll(/:not\(((?:\.[a-z][a-z0-9-]*)+)\)/g)) {
      entries.add(classSetKey(m[1].split('.').filter(Boolean)));
    }
    perSelector.push({ sel: sel.trim(), entries });
  }
  return perSelector;
}

/**
 * Ownership claims on `<table>`: class-set key → the file + selector proving it.
 * A claim is a table-element-subject rule whose selector chains classes directly
 * onto a `section`/`figure` compound naming a known component (see the coverage
 * boundary above). `dirs.libDir` is injectable so the unit test can point the
 * scan at a fixture tree.
 */
function universalTableClaims(componentNames, dirs = {}) {
  const libDir = dirs.libDir || LIB_DIR;
  const guardCss = dirs.guardCss || UNIVERSAL_TABLE_CSS;
  const claims = new Map();
  for (const file of listCssFiles(libDir)) {
    if (file === guardCss) continue;
    const rel = relPosix(ROOT, file);
    const css = stripComments(readCssSource(file));
    for (const sel of topLevelSelectors(css).flatMap(splitTopLevel)) {
      if (!subjectIsTableElement(sel)) continue;
      for (const m of sel.matchAll(/(?:section|figure)((?:\.[a-z][a-z0-9-]*)+)/g)) {
        const classes = m[1].split('.').filter(Boolean);
        if (!classes.some((c) => componentNames.has(c))) continue;
        const key = classSetKey(classes);
        if (!claims.has(key)) claims.set(key, `${rel} — ${sel.trim()}`);
      }
    }
  }
  return claims;
}

function checkUniversalTableGuard(manifests, errors, dirs = {}) {
  const componentNames = new Set(manifests.map((m) => m.name));
  const guardCssPath = dirs.guardCss || UNIVERSAL_TABLE_CSS;
  const perSelector = universalTableDenyEntries(stripComments(fs.readFileSync(guardCssPath, 'utf8')));
  const relGuard = relPosix(ROOT, guardCssPath);

  if (perSelector.length === 0 || perSelector.every((r) => r.entries.size === 0)) {
    errors.push(
      `${relGuard} declares no universal-table deny guard. The default table treatment must ` +
      `exclude the components that style <table> themselves — see the UNIVERSAL TABLE block's ` +
      `header for why specificity alone does not do it.`,
    );
    return;
  }

  // 0. UNIFORMITY — every rule in the block repeats the SAME guard. The union of
  //    all of them is meaningless: a rule missing one `:not()` is unguarded FOR
  //    THAT PROPERTY, which is precisely how this block breaks.
  const widest = perSelector.reduce((a, b) => (b.entries.size > a.entries.size ? b : a));
  const denied = widest.entries;
  for (const rule of perSelector) {
    const missing = [...denied].filter((d) => !rule.entries.has(d));
    if (missing.length === 0) continue;
    errors.push(
      `a universal-table rule in ${relGuard} does not carry the full deny guard — it is missing ` +
      `${missing.map((m) => `':not(.${m.split('.').join('.')})'`).join(', ')}:\n    ${rule.sel}\n` +
      `Each rule in the UNIVERSAL TABLE block repeats the guard, and a rule that drops an entry ` +
      `is unguarded FOR THE PROPERTIES IT SETS — the deny list is only as strong as its weakest ` +
      `rule. Restore the entry, or remove it from every rule if the component really is gone.`,
    );
  }

  const claims = universalTableClaims(componentNames, { ...dirs, guardCss: guardCssPath });
  const asSet = (key) => new Set(key.split('.'));

  // 1. COVERAGE — every claim is denied by some entry whose classes it carries.
  for (const [key, where] of claims) {
    const claimClasses = asSet(key);
    const covered = [...denied].some((d) => [...asSet(d)].every((c) => claimClasses.has(c)));
    if (covered) continue;
    errors.push(
      `'${key.split('.').join(' + ')}' styles a table element (${where}) but no universal-table ` +
      `deny entry in ${relGuard} covers it. base's default table treatment would land on it for ` +
      `every property it does not itself declare (a zebra wash, a cell border) — silent ` +
      `double-styling. Add ':not(.${key.split('.').join('.')})' to each guard in the UNIVERSAL ` +
      `TABLE block.`,
    );
  }

  // 2. EXACTNESS — every entry names a real claim, at the claim's own granularity.
  //    A stale entry withholds the default from a component that has nothing of its
  //    own; an over-BROAD entry (':not(.math)' when only '.math.derivation' claims a
  //    table) does the same to every slide missing the variant, which is the bug this
  //    check exists to prevent recurring.
  for (const entry of denied) {
    if (claims.has(entry)) continue;
    const broaderThan = [...claims.keys()].filter((k) => {
      const kc = asSet(k);
      return [...asSet(entry)].every((c) => kc.has(c));
    });
    errors.push(broaderThan.length
      ? `over-broad universal-table deny entry ':not(.${entry.split('.').join('.')})' in ` +
        `${relGuard} — no CSS claims a table at that granularity; the actual claim is ` +
        `'${broaderThan[0].split('.').join(' + ')}'. As written the guard also withholds the ` +
        `default from slides carrying only '${entry.split('.').join('.')}', which get raw browser ` +
        `defaults — the defect the UNIVERSAL TABLE block exists to close. Narrow the entry to ` +
        `':not(.${broaderThan[0].split('.').join('.')})'.`
      : `stale universal-table deny entry ':not(.${entry.split('.').join('.')})' in ${relGuard} — ` +
        `no engine CSS scopes a table-element rule to it any more, so the guard is withholding ` +
        `the default table treatment from a component that has nothing of its own. Remove it.`);
  }
}


// ── Committed PDFs: every one is OWNED (HARD RULE #18; #1279) ───────────────────
//
// The defect this closes is not "three globs were too narrow". It is that THE SET OF
// COMMITTED ARTIFACTS WAS NOT THE SET ANY GATE KNEW ABOUT, and nothing asserted they
// matched. `lib/base/_logo/logo.gallery.{light,dark}.pdf` shipped with no builder to
// rebuild them, no pixel-diff to report them and no fit ratchet to measure them —
// three independent blind spots on one path — and they were caught by hand. Widening
// the three globs fixes those two files. This asserts the CLASS: every PDF in
// `git ls-files` is claimed by a rule naming how it is PRODUCED and what WATCHES it.
//
// Each rule must match at least one file, so the table cannot rot: delete a deck and
// its now-empty rule fails, exactly like SANCTIONED_MARGINS and
// SANCTIONED_PREVIEW_BUILDERS.
//
// `watcher: null` is an explicit, reviewable statement that a PDF has no automated
// watcher — not an oversight. It is the honest answer for a reviewer deliverable whose
// own README says it is not a regression baseline, and for evidence frozen beside a
// dated decision record, where rebuilding would destroy the thing being evidenced.
// Does the input the `producer:` field NAMES actually exist for this file?
//
// Every rule below claims a producer, and for most of them the producer is "the sibling
// markdown, rendered". A bare path regex does not check that claim: it certified
// `examples/hand-dropped-orphan.pdf`, `design/bogus.gallery.pdf` and
// `test/integration/baseline-decks/bogus.pdf` as OWNED, with a named producer, for files
// that do not exist and that nothing would ever write. The `lib/base` arm was hardened
// against exactly this in an earlier round and the other nine rules were not — so the
// gate asserted the class for one tenth of the class. (HARD RULE #25 red team, round 3.)
//
// A missing sibling now falls through to the orphan branch, which is the honest answer:
// nothing rebuilds it, so nothing is watching it.
function hasSourceDeck(f, srcName) {
  const src = srcName || f.replace(/\.pdf$/, '.md');
  try {
    return fs.existsSync(path.join(ROOT, src));
  } catch {
    return false;
  }
}

const PDF_OWNERSHIP = [
  {
    // `lib/base/**` is admitted ONLY for a gallery build-bucket-galleries actually
    // knows how to build. The first cut matched all of `lib/base/**` on the strength of
    // EXTRA_GALLERIES existing — so a SECOND hand-authored gallery dropped under
    // lib/base would have passed the "it has a producer" gate with no producer, which
    // is #1279's exact defect recurring under a green check. The gate has to assert the
    // `producer:` field is true of the file, not that a regex matched it. (Red team.)
    // The lib/base arm matches the EXACT PATH the producer writes, not the basename.
    // Matching the name alone certified `lib/base/_bogus/logo.gallery.light.pdf` and
    // `lib/base/logo.gallery.dark.pdf` — files build-bucket-galleries would never write —
    // which is #1279's own defect one directory level away, under a green gate. The
    // gate has to assert the `producer:` field is true OF THIS FILE. (Red team.)
    test: (f) => (/^lib\/(?:components\/.+|plugins\/[a-z0-9-]+\/kinds\/[a-z0-9-]+\/[a-z0-9-]+)\.gallery\.(light|dark)\.pdf$/.test(f)
      && hasSourceDeck(f, f.replace(/\.(light|dark)\.pdf$/, '.md')))
      || EXTRA_NAMES.some((n) => f === `${relPosix(ROOT, EXTRA_GALLERIES[n])}/${n}.gallery.light.pdf`
        || f === `${relPosix(ROOT, EXTRA_GALLERIES[n])}/${n}.gallery.dark.pdf`),
    what: 'component (plugin kinds included), bucket and hand-authored galleries',
    producer: 'tools/build-galleries.js · tools/build-bucket-galleries.js (EXTRA_GALLERIES covers the ones outside lib/components)',
    watcher: 'build:galleries:check · build:bucket-galleries:check · npm run regress (pixel) · tools/golden-diff.mjs (PR montage) · overflow:check',
  },
  {
    test: (f) => /^examples\/[a-z][a-z0-9-]*-gallery\.(light|dark)\.pdf$/.test(f),
    what: 'consolidated showcase galleries',
    producer: 'tools/build-showcase-galleries.js',
    watcher: 'build:showcase-galleries:check · overflow:check',
  },
  {
    test: (f) => /^examples\/([a-z][a-z0-9-]*\/)?[a-z][a-z0-9-]*\.pdf$/.test(f)
      && !/-gallery\.(light|dark)\.pdf$/.test(f) && !f.startsWith('examples/chart-theme-gallery/')
      && hasSourceDeck(f),
    what: 'per-feature demo decks (HARD RULE #9) and the token-contrast set',
    producer: 'sibling .md, rendered by the nightly bless (tools/golden-bless.mjs via tools/build-staged-pdfs.js buildFor)',
    // `overflow:check` alone used to be named here and it OVERSTATED the claim: it
    // re-renders the markdown to a scratch dir and deletes it, so it never opens the
    // committed artifact. `regress --scope decks` does (#1379).
    watcher: 'npm run regress (pixel, --scope decks) · overflow:check',
  },
  {
    test: (f) => /^exemplars\/[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*\.pdf$/.test(f) && hasSourceDeck(f),
    what: 'the worked boardroom exemplars',
    producer: 'tools/build-exemplar-pdfs.js · the nightly bless (tools/golden-bless.mjs)',
    watcher: 'npm run regress (pixel, --scope decks) · test:integration:exemplars · overflow:check',
  },
  {
    test: (f) => /^design\/[a-z][a-z0-9-]*\.gallery\.pdf$/.test(f) && hasSourceDeck(f),
    what: 'design-system demo decks (they live with their owner, not under examples/)',
    producer: 'sibling .md, rendered by the nightly bless (tools/golden-bless.mjs via tools/build-staged-pdfs.js buildFor)',
    watcher: 'npm run regress (pixel, --scope decks) · overflow:check',
  },
  {
    test: (f) => /^test\/integration\/baseline-decks\/[a-z][a-z0-9-]*\.pdf$/.test(f) && hasSourceDeck(f),
    what: 'the CI baseline deck',
    producer: 'sibling .md, rendered by the nightly bless (tools/golden-bless.mjs via tools/build-staged-pdfs.js buildFor)',
    watcher: 'npm run regress (pixel, --scope decks) · test:integration (page-count assertions) · overflow:check',
  },
  {
    test: (f) => f === 'themes/palette-audit.pdf' && hasSourceDeck(f),
    what: "the theme designer's palette audit",
    producer: 'sibling .md, rendered by the nightly bless (tools/golden-bless.mjs via tools/build-staged-pdfs.js buildFor)',
    // Still outside the OVERFLOW corpus on purpose — a designer's sweep, not a shipped
    // deck — but it has a sibling deck and a committed PDF, so the pixel gate reaches it
    // like any other deck golden. That is the point of deriving that corpus from
    // `git ls-files` rather than hand-listing directories (#1379).
    watcher: 'npm run regress (pixel, --scope decks)',
  },
  {
    test: (f) => f === 'kit/Sample-Deck.pdf',
    what: 'the Marp kit sample deck',
    producer: 'tools/build-marp-kit.js — rendered by REAL marp-cli against dist/marp-kit',
    // Deliberately NOT rebuilt through Lattice's own renderer: this PDF exists to show
    // what a recipient's marp-cli produces, so regenerating it with our engine would
    // quietly replace the artifact with one made by the engine it is being compared to.
    watcher: null,
    // The nightly bless does not write it (tools/check-no-pdf-in-pr.mjs reads this flag):
    // a pull request still commits it, by hand.
    prCommitted: true,
  },
  {
    test: (f) => f.startsWith('examples/chart-theme-gallery/'),
    what: 'the chart bucket rendered under three curated chart palettes',
    producer: 'by hand: lib/components/chart/chart.gallery.md re-rendered per theme (see that folder README)',
    watcher: null, // Its own README: "reviewer deliverables, not regression baselines."
    prCommitted: true,
  },
  {
    test: (f) => /^engineering\/decisions\/\d{4}-\d{2}-\d{2}-.+\.pdf$/.test(f),
    what: 'evidence attached to a dated decision record',
    producer: 'none — a frozen artifact of the decision it sits beside',
    watcher: null, // A dated record is a snapshot; rebuilding it would destroy the evidence.
    prCommitted: true,
  },
];

/**
 * The two verdicts, as a PURE function of a file list — which is what makes them
 * testable.
 *
 * `checkCommittedPdfs` shells out to `git ls-files` against a module-level `ROOT`, so
 * neither of its failure branches had any injection point: the four tests written for it
 * asserted that the REAL tree is clean and that the table's fields are populated, and
 * inverting the orphan condition or deleting the stale-rule loop outright left the suite
 * green. The CHANGELOG meanwhile claimed the gate was "proven with deliberately-broken
 * canaries in all three directions" — true when it was run by hand, and pointing at
 * evidence that no longer existed. A gate whose failure path cannot be exercised is a
 * gate that certifies nothing. (HARD RULE #23 / #25 checker, round 3.)
 *
 * @param {string[]} files repo-relative PDF paths
 * @returns {{orphans:string[], staleRules:string[]}}
 */
function auditPdfOwnership(files) {
  const hits = PDF_OWNERSHIP.map(() => 0);
  const orphans = [];
  for (const f of files) {
    const i = PDF_OWNERSHIP.findIndex((r) => r.test(f));
    if (i < 0) orphans.push(f);
    else hits[i] += 1;
  }
  return {
    orphans,
    staleRules: PDF_OWNERSHIP.filter((_r, i) => hits[i] === 0).map((r) => r.what),
  };
}

// ─── NUL bytes in tracked text ─────────────────────────────────────────────
// A NUL byte in a text source makes git treat the whole file as BINARY: the diff
// renders as "Binary file not shown", so review sees nothing at all — not the
// change, not the corruption. Two of the eleven errors cataloged in #1252 were
// exactly this, and both were pushed: `tools/check-lint-coverage.js` (commit
// bb8d8a58) and `docs/src/lib/deck-link.test.ts`, whose 18 tests all vanished
// from the diff. Neither reached `main`, and neither was caught by a gate — one
// by a review agent, one by a diffstat that looked wrong.
//
// Both came from the same habit the ticket names: scripted span-replacement that
// computes byte offsets and writes without re-reading the result. That habit is
// discipline (#1252's intervention 2). THIS gate is the cheap mechanical half —
// it cannot stop the bad edit, but it makes the corruption impossible to push
// past `build:check`, which is what "caught by a human, twice" was standing in
// for.
//
// Scope is tracked files with a TEXT extension, as `git ls-files` reports them.
// Binary payloads (fonts, PDFs, images) legitimately carry NULs and are skipped by
// the extension partition below. `dist/**` is NOT in scope, contrary to what this
// comment claimed until #1780: the whole tree is gitignored, so `git ls-files`
// never returns a path under it and the gate has never once looked there. Nothing
// is hiding — `dist/` was scanned directly and is clean, because esbuild
// re-serializes a separator as an escape on its own (`dist/lattice.js`
// carries `var BACK_SEP = "\0";`) — but a sentence claiming coverage that does
// not exist is how a generator emitting one would go unnoticed.
//
// The ALLOWLIST is EMPTY, and that is the finished state — not a list nobody has
// needed yet.
//
// This gate shipped (2026-08-23) sanctioning the five files that already carried
// a raw NUL, each using one as a composite-key separator inside a string or
// template literal — `${a}<NUL>${b}` — rather than the `\u0000` escape that is
// byte-identical at runtime. Two of them, `AcronymEditor.tsx` (byte 2747) and
// `tools/change-coupling.js` (byte 4089), carried theirs inside the first 8000
// bytes `text=auto` inspects, so git called them binary and `git diff` on either
// printed "Binary files … differ" — review saw nothing at all.
//
// The other three carried theirs PAST byte 8000 and so still diffed as text. They
// were latent, not safe — but not for the reason the first cut of this comment
// gave. It said they were "one prepended paragraph from flipping," which has the
// mechanism exactly backwards: git tests `memchr(buf, 0, min(size, 8000))`, so
// PREPENDING moves the NUL to a higher offset, further from the window. What flips
// such a file is DELETION above the NUL — a hoisted constant, a dropped block.
// Measured on `tools/check-family-tiers.js` (NUL at 47123): prepending 2,200 bytes
// left it a text diff; deleting 40,000 bytes above the NUL turned it binary. The
// conclusion the sentence was defending survives — a latent NUL can become a
// binary diff later, so the gate reads the WHOLE file rather than the first 8000
// bytes — it just gets there by the opposite edit.
//
// #1780 rewrote all ten NULs as their `\uXXXX` escapes, and with them the two raw
// 0x01 bytes sharing two of the same lines in `AcronymEditor.tsx`. Those two are
// NOT the same defect: git's heuristic keys on NUL alone, so a 0x01 never makes a
// file diff as binary (measured — inserting one at byte 200 still gives a text
// diff, and the vendored `mermaid-v11-min.js` carries one unremarked). They went
// because they were invisible bytes on a line being rewritten anyway, which is a
// good enough reason on its own and a different one from the harm above.
//
// The rewrite was verified STRUCTURALLY rather than by re-running the transform:
// the committed blob and the rewritten file were walked in lockstep, asserting
// that every divergence was exactly one raw control byte standing against its
// six-character escape, and that both streams were consumed to the end. That
// shape matters more than it sounds. The obvious check — replace the escapes back
// and compare — reports a false FAILURE on `lib/core/chart-narration.js`, whose
// regex character class already contains the text `\u0000` as part of a
// double-escaped `\\u0000`. A verifier that cannot tell those apart would have
// been read as corruption and sent someone hunting a defect that was not there.
//
// The list is checked BOTH ways, like SANCTIONED_MARGINS: an unlisted file with a
// NUL fails, and a listed file WITHOUT one fails as a stale sanction. With the
// list empty the stale arm has nothing to say and the first arm covers every
// tracked text file — which is the shape to keep. A future entry owes a reason
// that a RAW byte is the only answer, and for a separator it never is: the escape
// compiles to the identical string.
const SANCTIONED_NUL_FILES = [];

const NUL_TEXT_EXTENSIONS = [
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.astro', '.css', '.scss', '.md', '.mdx',
  '.json', '.jsonc', '.yml', '.yaml', '.html', '.svg', '.sh', '.txt', '.csv', '.toml', '.py',
  '.vtt', '.webmanifest', '.patch', '.gitignore', '.gitattributes', '.nvmrc', '.cmd',
  // The root search-tool ignore file (ripgrep's .ignore), which re-includes the code map.
  '.ignore',
  // Peggy grammar source (tools/parser-bakeoff/grammars/peggy/) — plain text.
  '.peggy',
  // A vendored library's license text, beside its copy (lib/plugins/<name>/vendor/*.LICENSE).
  '.license',
  // The Open XML SDK checker (tools/office-conformance/openxml-check) and the vendored Office schemas
  // (test/conformance/office/schemas) — plain text source.
  '.cs', '.csproj', '.xsd',
  // The office probe's test app around Apple's Quick Look viewer (docs/scripts/ios-safari/QLProbe.swift) and its
  // Info.plist — plain text source.
  '.swift', '.plist',
];

// The BINARY half of the same partition. Every tracked file must fall in one list
// or the other, and `nul-byte-gate.test.js` fails on any extension in neither —
// which is the only way an allowlist like this does not rot.
//
// The first cut listed the text extensions alone, and `.astro` was missing: 40
// tracked docs-site source files, exactly the kind this repo writes, invisible to
// the gate. The test that should have caught it asserted a hand-written subset was
// present in the array it was testing — self-referential, so it could not fail for
// the one thing that mattered, a MISSING extension.
const NUL_BINARY_EXTENSIONS = [
  '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.mp3', '.mp4',
  '.wav', '.woff', '.woff2', '.wasm', '.ttf', '.otf', '.eot', '.zip', '.pptx', '.docx', '.xlsx',
  // Compressed audio containers: the narration codec bake-off's fixtures (docs/scripts/ios-safari/codec-fixtures/),
  // one 2 s sentence in every codec and container the iOS probe decodes.
  '.aac', '.caf', '.flac', '.m4a', '.ogg', '.webm',
];

// Binary extensions that hold only inside one folder: a corpus whose files take a name no other part of
// the tree should use. Scoped, so a `.z` anywhere else is unclassified and fails the partition test
// instead of being skipped. `nul-byte-gate.test.js` fails on an entry no tracked file matches.
const NUL_BINARY_FOLDERS = [
  // lastra's inflate oracle: raw zlib streams, some deliberately damaged (tools/lastra-corpus/generate.py).
  { dir: 'docs/src/lib/lastra/decode/fixtures/zlib/', ext: '.z' },
];

/**
 * The verdict, as a PURE function of a file list and a reader — which is what
 * makes the FAILURE branch exercisable. `checkCommittedPdfs` above carries the
 * scar that motivates this shape: a gate that shells straight to `git` has no
 * injection point, so its tests can only assert the real tree is clean, and
 * inverting the condition leaves them green.
 *
 * @param {string[]} files repo-relative paths
 * @param {(f:string)=>Buffer} read
 * @returns {string[]} paths whose bytes contain a NUL
 */
function findNulBytes(files, read) {
  const hits = [];
  for (const f of files) {
    if (!NUL_TEXT_EXTENSIONS.some((ext) => f.toLowerCase().endsWith(ext))) continue;
    let buf;
    try {
      buf = read(f);
    } catch {
      continue; // a listed-but-unreadable path (a broken symlink, a deleted file) is not this gate's business
    }
    if (buf.includes(0)) hits.push(f);
  }
  return hits;
}

/**
 * The two verdicts, as a PURE function of the hit list and the allowlist — the
 * shape `checkCommittedPdfs` above had to learn: a check that shells straight to
 * `git` has no injection point, so its tests can only assert the real tree is
 * clean, and inverting the condition leaves them green.
 *
 * @param {string[]} hits files found to contain a NUL
 * @param {string[]} sanctioned the allowlist
 * @returns {{unlisted:string[], stale:string[]}}
 */
function auditNulBytes(hits, sanctioned) {
  return {
    unlisted: hits.filter((f) => !sanctioned.includes(f)),
    stale: sanctioned.filter((f) => !hits.includes(f)),
  };
}

function checkNulBytes(errors) {
  let tracked;
  try {
    // No `.trim()`: `-z` is used precisely so paths arrive byte-exact rather than
    // C-quoted, and trimming would re-corrupt a path with leading/trailing
    // whitespace — which would then be silently SKIPPED (the read throws), hiding
    // a NUL in exactly the file least likely to be looked at. `filter(Boolean)`
    // alone drops the trailing empty element, which is all that is needed.
    tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      .split('\0').filter(Boolean);
  } catch (e) {
    // Same rule as checkCommittedPdfs: only a missing git / non-repo checkout is
    // a legitimate skip. Anything else is a defect in THIS gate.
    if (!/ENOENT|not a git repository/i.test(String(e.message || e))) throw e;
    return;
  }
  if (!tracked.length) {
    errors.push('checkNulBytes found NO tracked files — a broken query, not an empty repo.');
    return;
  }

  const { unlisted, stale } = auditNulBytes(
    findNulBytes(tracked, (f) => fs.readFileSync(path.join(ROOT, f))),
    SANCTIONED_NUL_FILES,
  );

  if (unlisted.length) {
    errors.push(
      `${unlisted.length} tracked text file(s) contain a raw NUL byte. Git classifies a file `
      + 'as BINARY when one falls in the first 8000 bytes, and then its diff reads "Binary files '
      + '… differ" — review sees nothing at all (#1252, which caught two of these by hand):\n      '
      + unlisted.slice(0, 12).join('\n      ')
      + (unlisted.length > 12 ? `\n      … and ${unlisted.length - 12} more` : '')
      + '\n    Write the separator as the \\u0000 ESCAPE (byte-identical at runtime) instead of the '
      + 'raw byte. If it is not deliberate, rewrite the file from source rather than patching bytes: '
      + 'the usual cause is a scripted span-replacement that computed an offset into the wrong encoding.',
    );
  }
  for (const f of stale) {
    errors.push(
      `SANCTIONED_NUL_FILES lists "${f}", which no longer contains a NUL byte — a stale `
      + 'sanction. Remove the entry: an allowlist that outlives its defect silently re-opens the hole '
      + 'it was documenting.',
    );
  }
}

function checkCommittedPdfs(errors) {
  let committed;
  try {
    committed = execFileSync('git', ['ls-files', '*.pdf'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').map((x) => x.trim()).filter(Boolean);
  } catch (e) {
    // ONLY a missing git / non-repo checkout is a legitimate skip. Any other error is a
    // defect in THIS gate, and swallowing it would make the gate certify nothing while
    // reporting success — the exact failure mode it exists to prevent. (The first cut
    // used a bare `catch {}`, which would have gone permanently and silently inert if
    // `execFileSync` had not been imported.)
    if (!/ENOENT|not a git repository/i.test(String(e.message || e))) throw e;
    return;
  }
  if (!committed.length) {
    errors.push('checkCommittedPdfs found NO committed PDFs — the repo ships hundreds, so '
      + 'this is a broken query, not an empty set.');
    return;
  }

  const { orphans, staleRules } = auditPdfOwnership(committed);
  if (orphans.length) {
    errors.push(
      `${orphans.length} committed PDF(s) are owned by NOTHING — no rule in PDF_OWNERSHIP `
      + '(tools/check-ownership.js) claims them, so nothing rebuilds them, nothing pixel-diffs '
      + "them and nothing measures them for fit. That is how lib/base/_logo's goldens went "
      + `stale unnoticed (#1279):\n      ${orphans.slice(0, 12).join('\n      ')}`
      + (orphans.length > 12 ? `\n      … and ${orphans.length - 12} more` : '')
      + '\n    Give it a producer and a watcher, or add a rule saying honestly that it has none.',
    );
  }
  for (const what of staleRules) {
    errors.push(
      `PDF_OWNERSHIP rule "${what}" matches NO committed PDF — a stale `
      + 'sanction. Remove it, or fix the pattern: a rule that matches nothing is a rule '
      + 'that will silently stop covering the files it was written for.',
    );
  }
}

// ── #1595: is a fallback's TARGET held to the same contract as the read? ─────
//
// #1566 shipped the ledger: `SANCTIONED_FALLBACK_READS` records what a `var()`
// fallback lands on and enforces the target mechanically. What it cannot check is
// whether that target carries the SAME CONTRACT — the judgment that would have
// caught `--cat-N-text` on its merits rather than on its paperwork.
//
// The contract lives in ONE place and it is the token's own NAME: HARD RULE #11
// already makes role-based names canonical and gates them, so `-ink` is text at
// 4.5:1, `-mark` is a shape at 3:1, `-fill` is a surface with no floor.
// `lib/tokens/contracts.js` reads the floor off the name — a dozen patterns, not
// a per-token list that goes stale the first time someone adds a token and
// forgets it (the shape #1560's first cut shipped and had to undo).
//
// Three arms, because the three populations have genuinely different standing:
//
//   1. THE LEDGER, budget 0. Every sanctioned fallback-only token must land on a
//      target with a floor at least as high. This is the issue's actual ask and it
//      is satisfiable TODAY — all 13 rows (twelve --cat-N-texture plus
//      --spectrum-solid) are same-role area hops.
//   2. THE REPO-WIDE BACKLOG, a PINNED SET. 23 distinct chains in lib/ drop a
//      floor: 8 are the `--cat-N-text → --cat-N-edge` the repo itself MANDATES
//      (`checkCatInkFallback`), the rest an unaudited `→ --accent` family. They are
//      pre-existing and off this change's path, so HARD RULE #18 says LOG them
//      rather than sweep them in. A pinned set, not a count ratchet: a count lets
//      one drop be swapped for another silently, and with a population this small
//      the set costs nothing more and names exactly which chain is new.
//   3. UNCLASSIFIED NAMES, budget 0. A name that declares no role is not a silent
//      pass; it is a HARD RULE #11 conformance failure, listed in
//      SANCTIONED_TOKEN_CONTRACTS with an explicit floor until it is renamed.
//
// engineering/decisions/2026-08-11-fallback-contract-floors.md
//
/**
 * The floor-dropping fallbacks that exist TODAY. Deliberately named `KNOWN_`
 * rather than `SANCTIONED_` — these are LOGGED, not blessed. Nothing here has been
 * measured AA-clean; the list exists so the population cannot grow while it drains,
 * and so removing one shows up as a diff.
 *
 * Fails both ways: an unlisted drop errors, AND an entry that no longer occurs
 * errors as stale — a fixed chain must be deleted from this list, which is what
 * makes draining visible.
 *
 * Two families, and they are not equally defensible:
 *
 *  (a) `--cat-N-text → --cat-N-edge` — REQUIRED by `checkCatInkFallback`, and a
 *      known 4.5→3.0 drop. The tier has no `:root` default, originally because the
 *      export bundle concatenated the theme BEFORE the base, so a default there would
 *      win and revert every curated ink to its mark (#1527). The fallback therefore
 *      lives at each consumer, and `--cat-N-edge` is the only same-slot value that
 *      exists. In practice the drop is off the path — `derive-cat-ink.js` emits the
 *      tier for every shipped palette — but a theme generated outside this repo lands
 *      on it, which is exactly the 176-of-200 measurement.
 *
 *      **#1527's concat flip has landed, and it removed the REASON this drop has to
 *      exist** — a `:root` ink default would now lose to a palette's own, as intended.
 *      Draining these eight rows is therefore unblocked and still not done: it means
 *      declaring twelve more defaults and holding them to AA on every canvas, which is
 *      its own change with its own case (base.tokens.css records the same at the
 *      `--cat-N-text` block).
 *
 *  (b) `→ --accent` — the second `--cat-N-text`, and NOT audited. `--accent` carries
 *      no floor against anything: it is the theme's brand hue, near-black in onyx
 *      and concrete. A `*-ink` read that degrades onto it is a 4.5:1 text
 *      requirement resolving to a value nothing holds to any contrast at all. No
 *      claim is made here that these are AA-clean; they are pre-existing, off this
 *      change's path (HARD RULE #18), and tracked for their own pass.
 */
const KNOWN_CONTRACT_DROPS = [
  // (a) mandated by checkCatInkFallback — 4.5:1 → 3:1, same slot.
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `--cat-${n}-text → --cat-${n}-edge`),
  // …and the chart cycle's text ink inherits that one drop: it falls back to --cat-N-text, whose own mandated fallback
  // is the mark (token system T5, #3562; SANCTIONED_FALLBACK_READS records the first hop).
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `--chart-cat${n}-ink → --cat-${n}-edge`),
  // (b) → --accent, unaudited. Text tier.
  '--code-inline → --accent',
  // '--ink → --accent' was here until #1715. It was not merely a floor drop: `--ink` was
  // declared NOWHERE, so the fallback won on every theme forever. The four reads now point
  // straight at `--text-heading`, a REQUIRED_TOKENS contract token that needs no fallback,
  // and `checkPhantomFallbackTokens` below stops the class from recurring.
  '--jur-ink → --accent',
  '--lane-ink → --accent',
  // '--on-bg-inverse-watermark → --accent' was here until the `numbered` bookend stamp was
  // rebound. That read was the stamp's own `color: var(--on-bg-inverse-watermark, var(--accent))`
  // — a text run degrading onto the unfloored brand hue. It is gone because the stamp
  // stopped inking off the DECORATION rung entirely: it is content (a reader has to be
  // able to tell which section they are in), so it now takes `--on-bg-inverse-secondary`, a
  // no-fallback read of a tier the ink ramp holds to AAA. One row drained, not excused.
  '--panel-label-ink → --accent',
  '--phase-ink → --accent',
  // '--row-ink → --accent' was here until token system T5 (#3562): the matrix-grid cell now reads `--on-cat-pale`,
  // the ink a theme curates for text on every category fill, gated at 4.5:1 (checkCatContrast, layer 3).
  '--tier-ink → --accent',
  // (b) → --accent, unaudited. Graphical tier — a 3:1 shape onto an unfloored hue.
  '--cat-4-edge → --accent',
  '--cat-7-edge → --accent',
  '--lane-jur → --accent',
  '--panel-mark → --accent',
  // '--mood-ink → --mood-bg' was here: a text token onto a SURFACE, journey's mood badge falling back to the
  // swatch's own background, the one value guaranteed NOT to contrast with it. Token system T5 (#3562) points the
  // fallback at --text-body instead. One row drained, not excused.
  // (c) THREE-LINK CHAINS, where the read lands two hops away on --accent:
  // `var(--cat-N-text, var(--cat-N-edge, var(--accent)))` in math.styles.css. The
  // pairwise view shows only ink→mark (4.5→3, family (a) above); the read-to-final
  // comparison shows where it ACTUALLY lands on a theme with neither tier, which
  // is 4.5 → no floor at all. Strictly worse than the two-link form and invisible
  // until the end-to-end arm was added.
  '--cat-4-text → --accent',
  '--cat-7-text → --accent',
];

/**
 * Every token-hop `var(--a, var(--b))` in lib/, as `{ token, target, where }`.
 * Reuses `bareVarReads` (HARD RULE #15) — the same scanner the ledger and the
 * no-safe-default gate read from, so the three cannot disagree about what a
 * fallback chain is.
 *
 * `//` line comments are stripped from .js/.mjs first. Without that, a JSDoc line
 * in `lib/theme/derive.js` documenting the very pattern this gate polices
 * (`var(--cat-N-text, var(--cat-N-edge))`) is scanned as a real read, and the gate
 * reports a token named `--cat-N-text` that does not exist. `bareVarReads` strips
 * only `/* … *​/`, which is right for CSS and short for JS.
 */
function fallbackHops(libDir = LIB_DIR) {
  const stripLineComments = (s) => s.split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l)).join('\n');
  const into = new Map();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (isTransientProbe(e.name)) continue; // transient lint probe (see isTransientProbe)
      if (isVendoredLibraryDir(dir, e)) continue; // a plugin's third-party copy is not our source
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(css|js|mjs)$/.test(e.name)) continue;
      let src = fs.readFileSync(p, 'utf8');
      if (/\.(js|mjs)$/.test(e.name)) src = stripLineComments(src);
      bareVarReads(src, relPosix(ROOT, p), into);
    }
  };
  walk(libDir);
  const hops = [];
  for (const [token, reads] of into) {
    for (const r of reads) {
      if (!r.chain?.length) continue;
      let from = token;
      for (const target of r.chain) { hops.push({ token: from, target, where: r.where }); from = target; }
      // THE READ AGAINST THE FINAL TARGET, not only adjacent pairs. A comparison
      // that steps pair-by-pair is defeated by laundering a NON-COLOR token
      // through the middle: `var(--cat-2-text, var(--anchor-x, var(--cat-2-pale)))`
      // is two hops, ink→metric and metric→area, and `contractDrop` returns null
      // for both because a floor cannot be compared against a length. At runtime
      // `--anchor-x` need not even exist, so the read resolves to `--cat-2-pale`
      // exactly as the two-link version does — the one the gate catches. Comparing
      // the read to where it actually lands closes that.
      if (r.chain.length > 1) hops.push({ token, target: r.chain[r.chain.length - 1], where: r.where });
    }
  }
  return hops;
}

/**
 * Arm 1 + 3 over the ledger's own rows: the recorded claim, checked.
 *
 * Role-STRICT, not merely floor-non-dropping. The ledger's `--cat-N-texture` row
 * justifies itself in as many words as landing "on a CONTRACT token with the same
 * role", and that is the claim to check. A floor comparison alone would accept
 * re-pointing it at `--cat-N-edge` — the floor goes UP, which is safe for
 * contrast and wrong for the chip, which would paint in the deep mark hue instead
 * of the pale fill. Role equality is only meaningful because the three tiers are
 * coarse (ink · graphical · area); see the NO_FLOOR note in lib/tokens/contracts.js.
 */
function ledgerContractProblems(rows = SANCTIONED_FALLBACK_READS) {
  const problems = [];
  for (const row of rows) {
    const verdict = contractDrop(row.token, row.fallback);
    const [a, b] = [contractOf(row.token), contractOf(row.fallback)];
    if (a && b && a.role !== b.role && !verdict) {
      problems.push(
        `SANCTIONED_FALLBACK_READS: --${row.token} is ${a.role} and its fallback --${row.fallback} is ` +
        `${b.role} — a ROLE CHANGE. The floor does not drop, so this is not a contrast defect, but the row's ` +
        'justification claims the same role and it no longer does: an area token falling back to a graphical ' +
        'one paints the deep hue where the pale one belongs. Point it at a same-role token, or rewrite the ' +
        'justification to say what changed and why it is still right.',
      );
      continue;
    }
    if (verdict?.unclassified) {
      problems.push(
        `SANCTIONED_FALLBACK_READS: --${row.token} → --${row.fallback} — no declared role for ` +
        `${verdict.unclassified.map((t) => `--${t}`).join(' and ')}. A token with no role has no contract to ` +
        'compare, so the ledger\'s justification cannot be checked. Rename it to the role vocabulary ' +
        '(HARD RULE #11), or declare its floor in SANCTIONED_TOKEN_CONTRACTS (lib/tokens/contracts.js).',
      );
      continue;
    }
    if (verdict) {
      problems.push(
        `SANCTIONED_FALLBACK_READS: --${row.token} (${verdict.fromRole}, ${verdict.from}:1) falls back to ` +
        `--${row.fallback} (${verdict.toRole}, ${verdict.to}:1) — the target is held to a WEAKER contract than ` +
        'the read needs. That is the --cat-N-text defect exactly: a value repaired to the graphical floor, ' +
        'then painted as label text. Point the fallback at a same-role token, or derive the token ' +
        '(REQUIRED_TOKENS + lib/theme/derive.js).',
      );
    }
  }
  return problems;
}

function checkFallbackContracts(errors, libDir = LIB_DIR) {
  for (const p of ledgerContractProblems()) errors.push(p);

  // ONE walk. `fallbackHops` re-reads every .css/.js/.mjs under lib/ (~260ms), and
  // the first cut called it twice — once for the scan and once for the empty-scan
  // guard — which put a quarter-second of pure waste into every `build:check`.
  const hops = fallbackHops(libDir);

  // A gate that cannot fail is also a claim (#1535). Every arm below is an
  // assertion about a scan; if the scan found nothing at all, it found nothing
  // because it is broken — lib/ carries hundreds of token-hop fallbacks.
  if (!hops.length) {
    errors.push(
      'checkFallbackContracts scanned lib/ and found NO token-hop var() fallbacks at all. ' +
      'There are hundreds — this is a broken scan, not a clean tree.',
    );
    return;
  }

  const drops = new Map();
  const unclassified = new Map();
  for (const hop of hops) {
    const verdict = contractDrop(hop.token, hop.target);
    if (verdict?.unclassified) {
      for (const t of verdict.unclassified) {
        if (!unclassified.has(t)) unclassified.set(t, hop.where);
      }
      continue;
    }
    if (!verdict) continue;
    const key = `--${verdict.token} → --${verdict.target} (${verdict.from}:1 → ${verdict.to}:1)`;
    if (!drops.has(key)) drops.set(key, hop.where);
  }

  if (unclassified.size) {
    const shown = [...unclassified.entries()].slice(0, 8).map(([t, w]) => `--${t} (${w})`).join(', ');
    errors.push(
      `${unclassified.size} token(s) in a var() fallback chain declare NO ROLE in their name, so their ` +
      `contract cannot be compared: ${shown}${unclassified.size > 8 ? `, +${unclassified.size - 8} more` : ''}. ` +
      'HARD RULE #11 makes role-based names canonical — rename to the vocabulary (`-ink` text, `-mark` ' +
      'graphical, `-fill`/`-bg` surface), or, when the name is not ours to change, declare the floor in ' +
      'SANCTIONED_TOKEN_CONTRACTS (lib/tokens/contracts.js) with the reason.',
    );
  }

  const known = new Set(KNOWN_CONTRACT_DROPS);
  if (known.size !== KNOWN_CONTRACT_DROPS.length) {
    errors.push('duplicate KNOWN_CONTRACT_DROPS entries in tools/check-ownership.js — one row per chain.');
  }
  const fresh = [...drops.keys()].filter((k) => !known.has(k.replace(/ \(.*\)$/, '')));
  if (fresh.length) {
    const shown = fresh.slice(0, 6).map((k) => `${k} at ${drops.get(k)}`).join('; ');
    errors.push(
      `${fresh.length} var() fallback(s) DROP a contrast floor and are not in KNOWN_CONTRACT_DROPS: ${shown}` +
      `${fresh.length > 6 ? `, +${fresh.length - 6} more` : ''}. A read of a 4.5:1 text token that degrades onto ` +
      'a 3:1 shape — or onto --accent, which carries no floor at all — is the --cat-N-text defect: 176 of 200 ' +
      'sampled brand-mono themes shipped a sub-AA label that way (#1595). Point the fallback at a same-role ' +
      'token, derive the token, or write the value inline at the read (an inline color-mix has no second token ' +
      'to drift onto). Adding a row here is logging a defect, not fixing one — do it only for something you ' +
      'did not introduce.',
    );
  }
  // SANCTIONED_TOKEN_CONTRACTS needs the same staleness arm, and the first cut did
  // not give it one — while `lib/tokens/contracts.js` claimed in a comment that it
  // "cannot rot". A per-token escape hatch with no rot guard is exactly the artifact
  // the classifier's own design argument disqualifies, so the claim was false in the
  // one place it mattered. A token that no longer appears in any fallback chain has
  // no contract left to declare.
  const namesInHops = new Set(hops.flatMap((h) => [h.token, h.target]));
  const staleContracts = SANCTIONED_TOKEN_CONTRACTS
    .filter((s) => !namesInHops.has(s.token))
    .map((s) => `--${s.token}`);
  if (staleContracts.length) {
    errors.push(
      `${staleContracts.length} SANCTIONED_TOKEN_CONTRACTS entr(ies) name a token that appears in no ` +
      `var() fallback chain in lib/: ${staleContracts.join(', ')}. Each row exists to give a token whose ` +
      'NAME cannot carry its role a declared floor; a token the gate never looks at has no contract to ' +
      'declare. Delete the row — most likely it was renamed into the role vocabulary (HARD RULE #11), ' +
      'which is the outcome the row is waiting for.',
    );
  }

  const seen = new Set([...drops.keys()].map((k) => k.replace(/ \(.*\)$/, '')));
  const stale = KNOWN_CONTRACT_DROPS.filter((k) => !seen.has(k));
  if (stale.length) {
    errors.push(
      `${stale.length} KNOWN_CONTRACT_DROPS entr(ies) no longer occur in lib/: ${stale.join(', ')}. ` +
      'The drop was fixed — delete the row. A stale entry is how a list stops covering what it was written for, ' +
      'and here it would also hide the fact that the backlog is draining.',
    );
  }
}

// ─── The muted tier's two floors (#1715) ───────────────────────────────────
//
// `--text-muted` carried TWO declared contracts that contradicted each other, and
// both were written down. Its NAME says text: `lib/tokens/contracts.js` reads the
// floor off the name and returns `{floor: 4.5, role: 'ink'}` for it, because HARD
// RULE #11 makes role-based names canonical. Its own DECLARATION said the
// opposite — every one of the fourteen palettes annotated the line "decorative /
// de-emphasized — chrome, empty/skipped marks, glyphs; WCAG-exempt", and
// `lib/theme/derive.js` said "Muted is DECORATIVE / WCAG-exempt — pass through, no
// repair."
//
// Measured, the value followed the comment and the READS followed the name: below
// AA on 44 of 72 palette-mode-surface pairs (worst 2.11:1, magnolia/light on
// `--bg-alt`) while 53 engine-CSS sites painted real text with it.
//
// #1715 split the role rather than picking a winner, because both readings were
// describing something real: `--text-muted` keeps the name and gains the floor the
// name always promised, and the decoration — rules, hairlines, empty/skipped marks,
// glyph washes — moved to `--muted-mark`, which is named for what it is and takes
// the 3:1 graphical floor. This gate is what makes each half stay true.
//
/**
 * PINNED LITERALS. 4.5 is WCAG AA for normal text and 3.0 is WCAG 1.4.11 for
 * graphical objects; they are written here rather than imported from
 * `lib/core/color.js` for the reason #1720 §5 records — a gate that takes its
 * floor from the thing it is measuring cannot fail when that thing moves.
 * `CAT_TEXT_FLOOR` above is the same 4.5 and is deliberately not reused: this arm
 * must keep biting even if that constant is retuned for the categorical tier.
 */
const MUTED_TEXT_FLOOR = 4.5;
const MUTED_MARK_FLOOR = 3.0;

/**
 * A CEILING, not a floor — the property the split's own design depends on and the one
 * nothing else in the repo owns.
 *
 * `--text-muted` used to be defined by its distance from `--text-body`; after #1715 its
 * only enforced property is its distance from the CANVAS. Those pull in opposite
 * directions: repairing muted to AA walks it toward the body ink it exists to be quieter
 * than. Measured across the split, 24 of 36 palette-modes lost separation and none gained
 * any — median −20.4%, worst cuoio/light at −80.8% (0.198 → 0.038).
 *
 * A floor alone therefore cannot express the contract. `lib/theme/cat-ink.js` learned the
 * same thing for the categorical ink tier and carries `MIN_DIST` for exactly this reason;
 * the muted tier shipped with the floor and not the ceiling, and an inversion pass found
 * that `lib/theme/derive.js` will manufacture `--text-muted` BYTE-IDENTICAL to
 * `--text-body` from plausible Studio essentials while every gate stays green.
 *
 * 0.030 rather than cat-ink's 0.035: cuoio/light ships at 0.0380 and this pins today's
 * worst as the worst the repo will ever tolerate, with a little room for a re-solve to
 * round. It is deliberately NOT a fresh computation of the same solve — it reads the
 * committed values, so a solver change that moved both sides together would still trip it.
 */
const MUTED_SEPARATION_FLOOR = 0.030;

function checkMutedTierFloors(errors, themesDir = THEMES_DIR) {
  const themes = themeEntries(themesDir)
    .filter((f) => f.endsWith('.css'))
    .map((f) => f.replace(/\.css$/, ''));
  let measured = 0;
  let measuredThemes = 0;

  for (const name of themes) {
    const map = catParseTokens(catPaletteSource(name, new Set(), themesDir));
    // A palette that declares neither token resolves both through its import chain
    // and is measured wherever it lands; one that declares no --bg at all is not a
    // palette (a11y-base is a shared partial) and is skipped by that test alone.
    if (!map.has('--bg') && !map.has('--text-muted')) continue;
    measuredThemes++;

    // PRESENCE, not just value. Checking only the value of a DECLARED token means a
    // palette that omits `--muted-mark` entirely passes silently — and then 76 engine
    // reads of it are invalid at computed-value time on that palette, taking every
    // hairline, grid line, quadrant frame, radar grid, state ring and skipped mark
    // with them. Verified by experiment: stripping --muted-mark from indaco produced
    // ZERO errors before this arm existed.
    //
    // The obligation is keyed on the SIBLING: a palette that authors its own
    // `--text-muted` is a palette that owns this tier and must author both halves.
    // The `-dark` wrappers and the a11y family declare neither and resolve through
    // their import chain, which is correct and stays silent.
    const own = fs.readFileSync(path.join(themesDir, name, `${name}.css`), 'utf8');
    for (const [text, mark] of [
      ['--text-muted', '--muted-mark'],
    ]) {
      const declaresText = new RegExp(`^\\s*${text}\\s*:`, 'm').test(own);
      const declaresMark = new RegExp(`^\\s*${mark}\\s*:`, 'm').test(own);
      if (declaresText && !declaresMark) {
        errors.push(
          `themes/${name}/${name}.css declares ${text} but not ${mark}. A palette that authors the `
          + 'muted TEXT tier owns the muted DECORATION tier too — without it, every engine read '
          + `of ${mark} is invalid at computed-value time on this palette and the rules, `
          + 'hairlines, grid lines and skipped marks it paints disappear (#1715).');
      }
    }

    for (const mode of ['light', 'dark']) {
      const bg = catResolve(map, '--bg', mode);
      const bgAlt = catResolve(map, '--bg-alt', mode);
      if (!bg || !bgAlt) continue;

      // THE CEILING. A quiet tier must stay perceptibly quieter than the body text it
      // exists to be quieter than, or it is a name with no behavior. Checked before the
      // floors so a collapse is reported even on a palette whose values otherwise pass.
      //
      // BOTH quiet tiers, not just muted. `--text-secondary` carries the same contract
      // ("secondary content, AA on both canvases"), is repaired against the same two
      // surfaces a few lines apart in lib/theme/derive.js, and its committed worst is
      // 0.0384 — 0.0004 from muted's 0.0380, i.e. the same value to within noise. It was
      // measured nowhere: #1776 gave the STUDIO meter the row and left the build-time
      // gate over themes/ measuring muted alone, which is a population a Foundry
      // theme never joins and a gate an author never sees, in opposite directions.
      const bodyForSep = catResolve(map, '--text-body', mode);
      for (const quiet of ['--text-muted', '--text-secondary']) {
        const quietForSep = catResolve(map, quiet, mode);
        if (!quietForSep || !bodyForSep) continue;
        const sep = oklabDistance(quietForSep, bodyForSep);
        if (!(sep >= MUTED_SEPARATION_FLOOR)) {
          errors.push(
            `${name}/${mode}: ${quiet} ${quietForSep} sits OKLab ${sep.toFixed(4)} from `
            + `--text-body ${bodyForSep}, under the ${MUTED_SEPARATION_FLOOR} separation floor. `
            + 'A quiet tier defined only by its distance from the canvas collapses into the body '
            + 'ink it exists to be quieter than — the floor cannot express this on its own (#1715).');
        }
      }

      // THE SAME PREDICATE, THE OPPOSITE ROLE. `--text-label` is EMPHASIS, not a quiet
      // tier — "accent-hued labels / kickers" (design/theming.md) — and on palettes with
      // chroma to spare it is separated from body by HUE rather than by a lightness step,
      // which is why it is measured here and not in the loop above. It still has to be
      // TELLABLE FROM BODY, and on cuoio it had stopped being: light label #6F604F against
      // body #6b5d4f decomposed to dL 0.0109, da -0.0002, db 0.0045 — no hue distinction at
      // all, OKLab 0.0118 from body and 0.0638 from the accent it is meant to carry. AA held
      // the whole time (contentPairs() and structural-text-contrast.test.js both pass it),
      // because a floor against the CANVAS cannot see two inks converging on each other.
      // Committed worst after that palette was re-tuned: 0.0355 (brina/dark).
      const labelForSep = catResolve(map, '--text-label', mode);
      if (labelForSep && bodyForSep) {
        const sep = oklabDistance(labelForSep, bodyForSep);
        if (!(sep >= MUTED_SEPARATION_FLOOR)) {
          errors.push(
            `${name}/${mode}: --text-label ${labelForSep} sits OKLab ${sep.toFixed(4)} from `
            + `--text-body ${bodyForSep}, under the ${MUTED_SEPARATION_FLOOR} separation floor. `
            + 'A label tier is accent-hued EMPHASIS; one that has drifted onto the body ink is '
            + 'a kicker nobody can see is a kicker, and its AA reading against the canvas says '
            + 'nothing about that.');
        }
      }

      for (const [token, floor, what] of [
        ['--text-muted', MUTED_TEXT_FLOOR, 'de-emphasized TEXT'],
        ['--muted-mark', MUTED_MARK_FLOOR, 'de-emphasized DECORATION'],
      ]) {
        const value = catResolve(map, token, mode);
        // FAIL CLOSED. `catContrast` returns null on a value it cannot read and
        // `null < 4.5` is TRUE in JS while `NaN < 4.5` is FALSE — either way,
        // guessing here is how a gate ends up measuring nothing. An unreadable
        // value on a palette that declares the token is an error in its own right.
        if (!value) {
          if (map.has(token)) {
            errors.push(
              `checkMutedTierFloors: ${name}/${mode} declares ${token} but it does not resolve to a `
              + 'hex, so nothing can be measured. Fail closed rather than skip.');
          }
          continue;
        }
        for (const [surface, surfaceHex] of [['--bg', bg], ['--bg-alt', bgAlt]]) {
          const ratio = catContrast(value, surfaceHex);
          if (typeof ratio !== 'number' || Number.isNaN(ratio)) {
            errors.push(
              `checkMutedTierFloors: ${name}/${mode} — ${token} vs ${surface} did not produce a `
              + 'number. Fail closed.');
            continue;
          }
          measured++;
          if (ratio < floor) {
            errors.push(
              `${name}/${mode}: ${token} ${value} on ${surface} ${surfaceHex} is ${ratio.toFixed(2)}:1, `
              + `below its ${floor}:1 floor (${what}). ${token === '--text-muted'
                ? 'This token is named for TEXT and lib/tokens/contracts.js classifies it as ink at '
                  + '4.5 — if the value is meant to be decorative, the read belongs on --muted-mark '
                  + 'instead (#1715).'
                : 'A rule, hairline or empty mark still has to be visible — WCAG 1.4.11 (#1715).'}`);
          }
        }
      }
    }
  }

  // ANTI-VACUOUS, and DERIVED from what the run INTENDS to measure rather than from a
  // number typed here. Each theme file contributes 2 modes x 2 tokens x 2 surfaces = 8
  // measurements, so the floor is `themes.length * 8`.
  //
  // The first cut said "14 palettes x 2 modes x 2 tokens x 2 surfaces is 112" and then
  // set the floor to `themes.length * 2`. Both halves were wrong: `themes` is every
  // `.css` in the directory — 32 of them, including the 17 `-dark` wrappers, the five
  // a11y files and `a11y-base` — and the real count is 256. So the guard sat at 64 and
  // would have tolerated losing 75% of coverage silently. That is the same decay #1720
  // recorded in its own harness, where a literal 200 was 93% of the expected 216 and
  // quietly became 69% when the count grew.
  // TWO guards, because one derived from `themes.length` cannot see the palette list
  // ITSELF collapsing — it scales down with the loss and stays green. Verified: pointing
  // the gate at a directory holding two themes passed the derived floor cleanly. So the
  // corpus size is floored on its own, well under today's 32 so a palette can be retired
  // without a false alarm, and far above the "the readdir broke" case.
  const MIN_THEME_FILES = 20;
  if (themes.length < MIN_THEME_FILES) {
    errors.push(
      `checkMutedTierFloors found only ${themes.length} theme file(s) in ${relPosix(ROOT, themesDir)} `
      + `— the repo ships 32, so under ${MIN_THEME_FILES} means the scan is broken, not that palettes were retired.`);
    return;
  }
  // Derived from the palettes actually MEASURED, not from the file count. Keying it to
  // `themes.length` made the gate false-positive on the one case its own comment sanctions:
  // adding a non-palette partial (a second `a11y-base`, which the loop skips by design)
  // raised the expectation by 8 while the measurement stayed put, and the gate reported
  // "the palette scan is broken, not the tree" about a tree that was fine. It also made
  // every real failure emit that line as a spurious second error.
  const expected = measuredThemes * 8;
  if (measured < expected) {
    errors.push(
      `checkMutedTierFloors made ${measured} measurement(s) across ${measuredThemes} palette(s), `
      + `fewer than the ${expected} it intends (2 modes x 2 tokens x 2 surfaces each). Either a `
      + 'palette is missing one of the two tokens — the arm above says which, and fixing that '
      + 'clears this line too — or the scan itself is broken.');
  }
}

// ─── a11y syntax separation UNDER the condition (#1715) ────────────────────
//
// `checkSyntaxContrast` holds every `--syntax-*` to AA against `--code-bg`, and on the
// four `a11y-*` palettes it PASSED the whole time — every inherited value cleared
// the floor comfortably. Contrast was never what was wrong there.
//
// What was wrong is that two colors can both clear contrast and still be the SAME
// COLOR to the reader the palette exists for. Until #1715 the four declared no
// syntax family at all, so `a11y-base`'s import of `onyx` gave them onyx's:
// `--syntax-string` green at hue 144° beside `--syntax-keyword` red at 17° — the
// red-green axis `a11y-deuteranopia` and `a11y-protanopia` are named for. Measured
// through the simulation, 17 of 55 role pairs on deuteranopia were distinct to a
// normal-sighted reader and collapsed under the condition; 19 of 55 on
// achromatopsia, where hue carries nothing at all.
//
// So this gate measures the SIMULATED values, which no existing gate did:
// `tools/cvd-audit.js` covers the categorical cycle and the status trio but not
// the syntax family, and it has never had an achromatopsia arm at all.
const A11Y_SYNTAX_CONDITIONS = Object.freeze([
  { theme: 'a11y-deuteranopia', condition: 'deuteranopia' },
  { theme: 'a11y-protanopia', condition: 'protanopia' },
  { theme: 'a11y-tritanopia', condition: 'tritanopia' },
  { theme: 'a11y-achromatopsia', condition: 'achromatopsia' },
]);

/** The twelve roles that share a code panel line by line. highlight.js's class names never
 *  reach a theme: the code plugin's stylesheet (lib/plugins/code/code.styles.css) routes each
 *  `.hljs-*` class to one of these roles — `.hljs-meta` to `type`, `.hljs-name` to `markup`.
 *  The two DIFF roles, `inserted` and `deleted`, are held apart from each other instead
 *  (SYNTAX_DIFF_PAIR): they color whole diff lines, which already carry a `+` or `-`, and meet
 *  no other role on that line. */
const SYNTAX_ROLES = Object.freeze(['comment', 'keyword', 'builtin', 'number', 'constant',
  'string', 'entity', 'type', 'variable', 'parameter', 'markup', 'punctuation']);
const SYNTAX_DIFF_PAIR = Object.freeze(['inserted', 'deleted']);

/**
 * PINNED LITERALS, not imported from whatever produced the values — a floor that
 * moves with its producer cannot fail for the reason that matters (#1720 §5, where
 * a gate reusing the recipe's own constants tolerated a 3.2x weakening).
 *
 * Two floors because the two conditions are structurally different, and one number
 * covering both would be the weaker of the two everywhere:
 *
 *   DICHROMACY — two axes survive (lightness, plus position on the one chromatic
 *   axis the condition leaves), so the families are spaced on both. Measured today:
 *   deuteranopia 0.1194, protanopia 0.1143, tritanopia 0.1285.
 *
 *   MONOCHROMACY — only lightness survives, so six roles plus `--code-text` share
 *   one axis and the ceiling is arithmetic. Measured today: 0.0511.
 *
 * Both are far above `checkCatContrast`'s 0.010 collapse floor and the syntax
 * tier's own 0.035 MIN_DIST; neither reaches the 0.15 `tools/cvd-audit.js` uses for
 * CATEGORICAL distinctness, which is a bar for large flat areas of color rather
 * than for small text carrying italics and language structure as well.
 */
const SYNTAX_SEP_FLOOR_DICHROMACY = 0.11;
const SYNTAX_SEP_FLOOR_MONOCHROMACY = 0.048;

/**
 * comment and punctuation are BOTH quiet by design, so holding them to the floor
 * above would be asking the palette to make its two de-emphasis roles shout at
 * each other. They are not exempt, though: `checkSyntaxContrast` polices exactly
 * that pair by name against the repo's 0.010 collapse floor, after an earlier
 * change lifted both to the same AA target and merged them into one gray in eight
 * palettes. That gate owns the pair; this one steps aside rather than duplicating
 * it with a second, different number (HARD RULE #15).
 */
const SYNTAX_QUIET_PAIR = Object.freeze(['comment', 'punctuation']);

function checkSyntaxSeparation(errors, themesDir = THEMES_DIR) {
  const { simulate } = require('../lib/theme/cvd.js');
  const { oklabDistance } = require('../lib/core/color.js');
  let compared = 0;

  for (const { theme, condition } of A11Y_SYNTAX_CONDITIONS) {
    const file = path.join(themesDir, theme, `${theme}.css`);
    if (!fs.existsSync(file)) {
      errors.push(`checkSyntaxSeparation: themes/${theme}/${theme}.css is missing — the gate cannot run.`);
      continue;
    }
    // The EMITTED file, flattened through its @import chain — the same reader
    // checkSyntaxContrast uses, so the two cannot disagree about what a palette says.
    const map = catParseTokens(catPaletteSource(theme, new Set(), themesDir));
    // These palettes are mode-invariant (a11y-base pins color-scheme: light), so
    // 'light' is the only mode that renders. Asking for it explicitly rather than
    // looping both keeps the gate honest about what it measured.
    const mode = 'light';

    // EVERY ROLE THE PALETTE MUST DECLARE ITSELF. Before #1715 these resolved
    // through the a11y-base -> onyx import, which is exactly the defect; so a role
    // that is not declared in this palette's OWN file is an error, not an inherit.
    const own = readCssSource(file);
    const missing = [...SYNTAX_ROLES, ...SYNTAX_DIFF_PAIR].filter((r) => !new RegExp(`--syntax-${r}\\s*:`).test(own));
    if (missing.length) {
      errors.push(
        `themes/${theme}/${theme}.css declares no --syntax-${missing.join(', --syntax-')} of its own, so it `
        + "inherits onyx's syntax family through a11y-base — the red-green pair this palette "
        + 'exists to avoid (#1715).');
      continue;
    }

    // The panel, and the UN-highlighted text on it. A syntax role that collides
    // with `--code-text` is as unreadable as two roles colliding, so it is a FIXED
    // member of the set rather than a bystander.
    const bg = catResolve(map, '--code-bg', mode);
    const codeText = catResolve(map, '--code-text', mode);
    // FAIL CLOSED on an operand we cannot read. `oklabDistance` on an unparseable
    // value throws, and a `try`-wrapped skip would make the gate pass while
    // measuring nothing — the shape #1720 had to repair in checkSyntaxInkContrast.
    if (!bg || !codeText) {
      errors.push(
        `checkSyntaxSeparation: ${theme} — could not resolve `
        + `${!bg ? '--code-bg' : '--code-text'} to a hex, so nothing can be measured against it.`);
      continue;
    }

    const vals = new Map([['code-text', codeText]]);
    let unresolved = null;
    for (const role of SYNTAX_ROLES) {
      const hex = catResolve(map, `--syntax-${role}`, mode);
      if (!hex) { unresolved = role; break; }
      vals.set(role, hex);
    }
    if (unresolved) {
      errors.push(`checkSyntaxSeparation: ${theme} — --syntax-${unresolved} does not resolve to a hex.`);
      continue;
    }

    const floor = condition === 'achromatopsia'
      ? SYNTAX_SEP_FLOOR_MONOCHROMACY : SYNTAX_SEP_FLOOR_DICHROMACY;
    const entries = [...vals];

    // HOW MUCH COLLAPSE IS "DESIGN"? The pair-skip below treats byte-identical roles as
    // deliberate, which they are — but nothing capped the number of them, and a red team
    // showed the consequence: set TEN of the twelve roles to one color on all four palettes
    // and this gate reports zero errors, because every collapsed pair is skipped and the
    // survivors still clear the comparison count. Syntax highlighting would be gone from the
    // palettes whose entire purpose is that it stays separable, certified by the gate written
    // to protect it.
    //
    // The design is SIX groups, so six distinct values. Floored at five to leave one group
    // free to merge without a gate edit, which is a design call; going below that is not.
    const DISTINCT_MIN = 5;
    const distinct = new Set(SYNTAX_ROLES.map((r) => String(vals.get(r)).toLowerCase()));
    if (distinct.size < DISTINCT_MIN) {
      errors.push(
        `${theme}: its twelve --syntax-* roles resolve to only ${distinct.size} distinct color(s), `
        + `under the ${DISTINCT_MIN} this palette's six-group design emits. Roles made `
        + 'DELIBERATELY identical are skipped by the separation arm below, so a wholesale '
        + 'collapse would otherwise pass every check while erasing syntax highlighting on the '
        + 'palettes that most need it (#1715).');
    }
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const [na, ha] = entries[i];
        const [nb, hb] = entries[j];
        // Roles the palette makes DELIBERATELY identical are not a collapse — they
        // are the design (a twelve-way color distinction does not survive a
        // dichromacy). Only pairs the palette claims are different are measured.
        if (ha.toLowerCase() === hb.toLowerCase()) continue;
        // The two quiet roles are checkSyntaxContrast's to police; see SYNTAX_QUIET_PAIR.
        if (SYNTAX_QUIET_PAIR.includes(na) && SYNTAX_QUIET_PAIR.includes(nb)) continue;
        compared++;
        const d = oklabDistance(simulate(ha, condition), simulate(hb, condition));
        if (!(d >= floor)) {
          // `--code-text` is in the set but is NOT an --syntax-* token, so it gets its
          // own name in the message rather than a fabricated `--syntax-code-text`.
          const nameOf = (n) => (n === 'code-text' ? '--code-text' : `--syntax-${n}`);
          errors.push(
            `${theme}: ${nameOf(na)} (${ha}) and ${nameOf(nb)} (${hb}) are different colors that `
            + `render ΔE ${d.toFixed(4)} apart UNDER ${condition} — below the ${floor} floor. `
            + 'Two colors that both clear contrast can still be the same color to the reader this '
            + 'palette is for (#1715).');
        }
      }
    }

    // THE DIFF PAIR, against each other only (SYNTAX_DIFF_PAIR): an inserted line and a deleted
    // line must not read as the same color to this palette's reader, and they meet no other role.
    const [ins, del] = SYNTAX_DIFF_PAIR.map((r) => catResolve(map, `--syntax-${r}`, mode));
    if (!ins || !del) {
      errors.push(`checkSyntaxSeparation: ${theme} — --syntax-${!ins ? 'inserted' : 'deleted'} does not resolve to a hex.`);
      continue;
    }
    compared++;
    const dDiff = oklabDistance(simulate(ins, condition), simulate(del, condition));
    if (!(dDiff >= floor)) {
      errors.push(
        `${theme}: --syntax-inserted (${ins}) and --syntax-deleted (${del}) render ΔE ${dDiff.toFixed(4)} `
        + `apart UNDER ${condition} — below the ${floor} floor, so a diff's added and removed lines `
        + 'read as one color to the reader this palette is for.');
    }
  }

  // ANTI-VACUOUS. Every arm above `continue`s on a problem it reports, so a broken
  // reader could report one error and zero comparisons; a run that measured nothing
  // is a failure whatever else it said.
  if (compared < 20) {
    errors.push(
      `checkSyntaxSeparation made only ${compared} comparison(s) across `
      + `${A11Y_SYNTAX_CONDITIONS.length} palettes — it should make dozens, so the scan is broken.`);
  }
}

// ─── Phantom token reads (#1715) ───────────────────────────────────────────
//
// A token READ that no palette declares and no code writes. `--ink` was read four
// times in `lib/base/base.finish.css` as `var(--ink, var(--accent))` from #1606
// until #1715, and `git log -S"--ink:" -- lib themes` is empty: it was phantom
// from the moment the reads were written. The fallback therefore won on every
// theme forever, so a rule whose own comment says "a neutral text-colored rim"
// shipped in the BRAND hue.
//
// WHY NEITHER EXISTING GATE SAW IT, which is the whole reason this one exists:
//
//   `checkNoSafeDefaultTokens`'s `fallbackOnlyTokens` arm opens with
//   `if (!themeTokens.has(token) …) continue;` — its population is limited to
//   tokens SOME shipped palette declares. No palette declares `--ink`, so a
//   phantom falls outside the arm entirely. A phantom is invisible to the gate
//   built to police fallbacks precisely BECAUSE it is a phantom.
//
//   `checkDanglingTokenReads` scans `docs/src` and accepts a token declared
//   ANYWHERE it looked, `docs/src` included. Seven page-local `.astro` prototypes
//   (cadenza, vetrina, lente, suono, the two proto pages) carry their own private
//   `--paper/--stage/--ink/--muted` palette, and those declarations rescued
//   `--ink` for the whole repo — including `anima/chart.ts`, a module whose output
//   renders inside a SLIDE, where a docs page's `:root` block does not exist.
//
// So the rule here is "declared in the ENGINE, or provably WRITTEN at runtime",
// and the writer must be a WRITE the scanner can see rather than a ledger row
// somebody asserted.
//
/**
 * Custom properties the ENGINE itself declares — `lib/**.css`, `dist/**.css`,
 * `themes/**.css`. Deliberately NARROWER than `checkDanglingTokenReads`'s set,
 * for the `.astro`-prototype reason above; the same narrowing
 * `checkAnimaColorVocabulary` already makes, and shared with it (HARD RULE #15).
 *
 * Names are stored WITHOUT the leading `--`, because that is the form
 * `bareVarReads` returns. Both sides normalize through `bareName`; an earlier cut
 * of this gate compared `--`-prefixed declarations against bare read names, so
 * every hop was skipped and the gate reported a clean tree on a tree that still
 * had `--ink` in it.
 */
function engineDeclaredTokens() {
  const out = new Set();
  const files = [
    ...listFilesByExt(LIB_DIR, ['.css']),
    ...listFilesByExt(path.join(ROOT, 'dist'), ['.css']),
    ...listFilesByExt(path.join(ROOT, 'themes'), ['.css']),
  ];
  const into = new Set();
  for (const f of files) declaredCustomProps(fs.readFileSync(f, 'utf8'), into);
  for (const t of into) out.add(bareName(t));
  return { tokens: out, fileCount: files.length };
}

/** `--foo` / `foo` → `foo`. The one normalization both sides of this gate use. */
function bareName(t) { return String(t).replace(/^--/, ''); }

/**
 * Custom properties something WRITES at render time. Three idioms, and all three
 * are live in this repo — which is the point: runtime-set is proven by a write,
 * never asserted by a ledger entry that nothing re-checks.
 *
 *   1. `--x:` inside a JS/TS template literal (generated CSS text) — how
 *      `--fin-backdrop-mask-opaque` is set, by `lib/finishes/finish-generate.js`.
 *   2. `setProperty('--x', …)` — how `--stat-emphasis` and `--safe-bottom` are set.
 *   3. `['--x', value]` PAIR ARRAYS — how `plugins.js` emits the five `--logo-*`
 *      placement tokens into an inline `style`. `declaredCustomProps` does not
 *      recognize this form, and without it two real writers read as phantoms.
 *
 * COMMENTS ARE STRIPPED FIRST, and that is not tidiness. `declaredCustomProps` matches
 * `--x:` anywhere in the text, so a PROSE MENTION counted as a proven write — including
 * front-matter keys discussed in comments (`--class`, `--theme`, `--paginate`) and, worst,
 * any token this repo documents by name. Measured before the fix: 27 of 137 entries (20%)
 * existed only in comments. The failure that matters is specific: re-introduce
 * `var(--ink, var(--accent))` while ANY non-test file under `lib/**` or `docs/src/**`
 * mentions `--ink:` in a comment — which the decision record for this very change makes
 * likely — and `resolves()` returns true, so the gate goes green on the exact defect it
 * exists to catch. Arm B already stripped comments for the same reason; this scan did not.
 *
 * SOURCED FROM CODE, NOT FROM PAGES: `lib/**.{js,mjs}` plus `docs/src`
 * TypeScript/JavaScript emitters, and deliberately NOT `.astro` or `.css` under
 * `docs/src` — a page-local prototype palette is not a writer of engine tokens,
 * and treating it as one is exactly the hole that hid `--ink`. Tests are excluded
 * for the same reason (`test/unit/export/html-player.test.js` declares `--ink:`
 * in a fixture).
 */
function runtimeWrittenTokens() {
  const out = new Set();
  const files = [
    ...listFilesByExt(LIB_DIR, ['.js', '.mjs']),
    ...listFilesByExt(path.join(ROOT, 'docs', 'src'), ['.ts', '.tsx', '.js', '.mjs']),
  ].filter((f) => !/\.test\./.test(path.basename(f)));
  for (const f of files) {
    const src = stripCodeComments(fs.readFileSync(f, 'utf8'));
    const into = new Set();
    declaredCustomProps(src, into);
    for (const t of into) out.add(bareName(t));
    for (const m of src.matchAll(/\[\s*['"`](--[A-Za-z0-9_-]+)['"`]\s*,/g)) out.add(bareName(m[1]));
  }
  return { tokens: out, fileCount: files.length };
}

/**
 * Tokens read in engine CSS that NOTHING in this repo declares or writes, because
 * a DECK sets them. These are real and there are two of them — not the 43-entry
 * allowlist a naive "every bare read in lib/" gate would need, which is why this
 * gate's arm A is scoped to FALLBACK CHAINS (`fallbackHops`) rather than every
 * bare read: a bare `var(--x, auto)` with a literal default is the normal shape of
 * an author knob, and policing it would be all allowlist and no signal.
 *
 * Fails on a STALE entry too, so the list cannot rot.
 */
const AUTHOR_SET_ENGINE_TOKENS = Object.freeze([
  { token: 'fill', why: 'progress: "Authors pin a categorical hue with `--fill`" (progress.styles.css:87). '
    + 'A deck-set knob; the engine only ever reads it, and --chart-cat-1-hue is the default.' },
  { token: 'font', why: 'base.finish: `var(--font-display, var(--font, serif))` — a defensive hop for a '
    + 'consumer theme that sets a generic --font. Ends on a literal, so the rim always resolves.' },
  // The BARE-READ arm's population. Each is a per-deck or per-slide knob an AUTHOR sets in
  // deck CSS; nothing in the repo writes them, and each read carries its own literal default.
  { token: 'fin-edge-repeat', why: 'base.finish: a finish slot a deck or a Foundry-made finish sets.' },
  { token: 'footerleft-inset', why: 'footer-left cell: per-deck placement knob, defaults inline.' },
  { token: 'footerleft-w', why: 'footer-left cell: per-deck width knob, defaults inline.' },
  { token: 'pagination-inset', why: 'pagination-right cell: per-deck placement knob, defaults inline.' },
  { token: 'progress-inset', why: 'progress-center cell: per-deck placement knob, defaults inline — read by every `progress-track:` placement, so a hand-placed rail still wins.' },
  { token: 'horizon-count', why: 'roadmap horizons: a per-deck column count, defaults inline.' },
  { token: 'qr-ink', why: 'connect/_qr-card: the QR module color, set per deck so a card can match a brand.' },
  { token: 'qr-paper', why: 'connect/_qr-card: the QR quiet-zone color, set per deck alongside --qr-ink.' },
  // The preset hooks (deck-preset study §8 WP-tokens, decision D10). Nothing in the engine writes
  // them; a preset's stamped class (Phase 0) or a deck `style:` block sets them on a section, and
  // every read carries today's value as its fallback, so unset they render byte-for-byte as before.
  // Contract: the comment beside `--radius-*` in lib/base/base.tokens.css.
  { token: 'rule-w', why: 'heading-rule weight: masthead hairline, heading-rule-full, the short/accent segment height, the split-panel kicker and the five split-page runheads. Fallback 1px (segment: 0.22cqi).' },
  { token: 'rule-style', why: 'heading-rule border style on the same border-drawn rules. Fallback solid.' },
  { token: 'rule-mark', why: 'heading-rule ink on the same rules (heading-rule-accent keeps --accent). Fallback var(--border).' },
  { token: 'rail-w', why: 'card-spectrum stripe thickness (base.accent-finish.css --sp-card-w). Fallback 0.35 section cqi.' },
  { token: 'radius-card', why: 'card corner: every tile that can carry a card tag (cards-grid, cards-stack, stats, pricing, verdict-grid, list-steps, list, actors, decision, compare-prose, split-compare options/verdict, split-panel proof/watermark, citation-card triptych, statute-stack) and the tag itself. Fallback var(--radius-md); never --radius-full, quote panels, diagram tiles or corners:.' },
]);

/**
 * #1715's gate. Two arms, ONE rule, budget 0.
 *
 * ARM A — every fallback chain in `lib/`. `fallbackHops()` is the only scanner
 * that enumerates `var(--a, var(--b))` with NO `themeTokens` restriction, so it is
 * the only arm that can see a token no palette declares. Both ends of every hop
 * must be engine-declared, runtime-written, or author-set.
 *
 * ARM B — the docs modules that emit CSS/SVG destined for a SLIDE, where
 * `bareVarReads` is run over the WHOLE file so a BARE read is caught too. Arm A
 * would have missed `anima/chart.ts:216` entirely: `'var(--ink)'` has no fallback
 * at all, and it is the DEFAULT emphasis stroke that `chart-hydrate.ts`
 * uses in production (`highlightMarks: worstMarks(svg)`, no `highlightColor`).
 * `resolveColor` (anima/backends/paint.ts) sets that value on a probe span
 * parented to the host and reads `getComputedStyle`; `color` is INHERITED, so an
 * undeclared property made the declaration invalid at computed-value time and the
 * probe returned the HOST's own text color. Wrong, not absent — the same
 * correction #1720 §7 had to make about this exact mechanism.
 *
 * The emitter list fails on a stale entry, so a renamed or deleted module is a
 * red build rather than an arm that quietly stops scanning.
 */
const SLIDE_BOUND_DOCS_EMITTERS = Object.freeze([
  { file: 'docs/src/lib/anima/chart.ts',
    why: 'emits the inline `stroke:` baked into the chart asset an Anima scene mounts INSIDE a slide.' },
  // In lib/, not docs/: the one finish generator the Studio re-exports and the build runs
  // over every shipped recipe (portable-packages §3.6). Listed here because its output is
  // slide CSS assembled in template strings, which the engine-stylesheet arm cannot read.
  { file: 'lib/finishes/finish-generate.js',
    why: 'generates the CSS text of every Foundry-made finish AND every shipped preset rule, applied to a slide section.' },
]);

function checkPhantomTokenReads(errors) {
  const declared = engineDeclaredTokens();
  const runtime = runtimeWrittenTokens();
  const authorSet = new Set(AUTHOR_SET_ENGINE_TOKENS.map((r) => bareName(r.token)));

  // FAIL CLOSED. Every input is an intersection term: an empty one makes this gate
  // pass while measuring nothing, which is the failure mode it exists to prevent.
  if (declared.fileCount === 0 || declared.tokens.size < 100) {
    errors.push(
      `checkPhantomTokenReads scanned ${declared.fileCount} engine stylesheet(s) and found `
      + `${declared.tokens.size} declared token(s) — the engine ships hundreds, so this is a broken `
      + 'scan, not a clean tree.');
    return;
  }
  if (runtime.fileCount === 0 || runtime.tokens.size === 0) {
    errors.push(
      `checkPhantomTokenReads found ${runtime.tokens.size} runtime-written token(s) across `
      + `${runtime.fileCount} module(s) — the engine writes dozens, so the writer scan is broken.`);
    return;
  }
  const resolves = (t) => declared.tokens.has(t) || runtime.tokens.has(t) || authorSet.has(t);

  // ── Arm A: fallback chains in lib/ ────────────────────────────────────────
  const hops = fallbackHops();
  if (!hops.length) {
    errors.push('checkPhantomTokenReads: fallbackHops() returned no chains from lib/ — a broken scan.');
    return;
  }
  const phantom = new Map(); // bare token -> Set(where)
  for (const h of hops) {
    for (const end of [h.token, h.target]) {
      const t = bareName(end);
      if (resolves(t)) continue;
      if (!phantom.has(t)) phantom.set(t, new Set());
      phantom.get(t).add(h.where);
    }
  }

  // ── Arm C: BARE reads in engine CSS ───────────────────────────────────────
  // Arm A walks fallback CHAINS, so a bare `var(--typo)` in lib/**.css is invisible to it —
  // and `checkDanglingTokenReads` scans docs/src for reads, treating lib/ and dist/ as
  // DEFINITION sources only. Between them, nothing scanned engine CSS for a read that
  // resolves to nothing. That is the shape a mistyped rename takes, and #1715 renamed ~250
  // reads in one pass, so the gate that exists to catch phantom reads was scoped away from
  // this change's own dominant risk. A red team demonstrated it: `--muted-marks` for
  // `--muted-mark` on one line, `check:ownership` green, and in real Chromium the
  // declaration dies at computed-value time — `stroke` goes `none`, `background-color` goes
  // transparent, a `border-*-color` falls back to `currentColor` and paints at full body-ink
  // strength.
  //
  // Template-literal reads (`var(--chart-cat-${n})`) are skipped: the scanner sees a
  // truncated prefix, not a token.
  for (const f of listFilesByExt(LIB_DIR, ['.css'])) {
    const rel = relPosix(ROOT, f);
    fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").split('\n').forEach((line, i) => {
      if (/var\(\s*--[A-Za-z0-9_-]+\$\{/.test(line)) return;
      for (const m of line.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)) {
        const t = bareName(m[1]);
        if (resolves(t)) continue;
        if (!phantom.has(t)) phantom.set(t, new Set());
        phantom.get(t).add(`${rel}:${i + 1}`);
      }
    });
  }

  // ── Arm B: slide-bound docs emitters, BARE reads included ─────────────────
  for (const { file } of SLIDE_BOUND_DOCS_EMITTERS) {
    const abs = path.join(ROOT, file);
    if (!fs.existsSync(abs)) {
      errors.push(
        `checkPhantomTokenReads: SLIDE_BOUND_DOCS_EMITTERS names ${file}, which does not exist. `
        + 'Re-point or delete the entry rather than leaving an arm that scans nothing.');
      continue;
    }
    const src = stripCodeComments(fs.readFileSync(abs, 'utf8'));
    const reads = bareVarReads(src, file);
    if (!reads.size) {
      errors.push(
        `checkPhantomTokenReads: ${file} is listed as a slide-bound emitter but yielded ZERO var() `
        + 'reads. Either it stopped emitting CSS (drop the entry) or the scan broke.');
      continue;
    }
    for (const [token, rs] of reads) {
      const t = bareName(token);
      if (resolves(t)) continue;
      if (!phantom.has(t)) phantom.set(t, new Set());
      for (const r of rs) phantom.get(t).add(r.where);
    }
  }

  if (phantom.size) {
    const shown = [...phantom].sort()
      .map(([t, w]) => `--${t} (${[...w].slice(0, 4).join(', ')})`).join('\n      ');
    errors.push(
      `${phantom.size} PHANTOM token read(s): read in engine CSS or a slide-bound emitter, but no `
      + 'palette declares them and nothing writes them at render time, so the fallback (or the '
      + "inherited value) wins on every theme forever. That is how --ink shipped a 'neutral ink' "
      + `vignette rim in the brand hue from #1606 to #1715:\n      ${shown}\n`
      + '      Fix: point the read at a token that exists (a REQUIRED_TOKENS contract token needs no '
      + 'fallback at all), or — if a DECK is meant to set it — add it to AUTHOR_SET_ENGINE_TOKENS '
      + 'with the reason.');
  }

  // The author-set list is LOGGED, not blessed: a stale entry is an error, so the
  // list shrinks visibly rather than rotting.
  // Read in EITHER arm — a token excused as author-set may appear as a bare read (most of
  // them do) rather than in a fallback chain, and counting only chains made every bare-read
  // entry look stale the moment arm C landed.
  const everRead = new Set();
  for (const h of hops) { everRead.add(bareName(h.token)); everRead.add(bareName(h.target)); }
  for (const f of listFilesByExt(LIB_DIR, ['.css'])) {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of src.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)) everRead.add(bareName(m[1]));
  }
  const stale = AUTHOR_SET_ENGINE_TOKENS
    .filter((r) => !everRead.has(bareName(r.token)) || declared.tokens.has(bareName(r.token)));
  if (stale.length) {
    errors.push(
      `${stale.length} AUTHOR_SET_ENGINE_TOKENS entr(ies) are stale — no longer read as a fallback `
      + `chain in lib/, or now declared by the engine: ${stale.map((r) => `--${r.token}`).join(', ')}. `
      + 'Delete them; a list that outlives what it excuses stops describing the tree.');
  }
}

/**
 * HARD RULE #10's legacy landing spot is `changelog.d/` (a changeset in `.changeset/` is the
 * other; see checkChangesets), never a CHANGELOG.md — one file per PR, so two PRs never edit the same region and
 * the merge queue cannot eject either one on a `CHANGELOG.md` conflict (#1593;
 * seven ejections in one evening before this).
 *
 * The FORMAT IS DEFINED ONCE, in tools/changelog.js — the module that assembles
 * a fragment at release time is the module that says what a valid one looks
 * like. This gate only surfaces what it reports, so the two cannot drift into
 * disagreeing (the same `rowFor` discipline #1547 used for the decision index).
 *
 * Fails both ways: a malformed fragment errors, and a MISSING `changelog.d/`
 * errors too — a gate that scans nothing is also a claim.
 */
function checkChangelogFragments(errors) {
  for (const problem of changelogFragmentProblems()) errors.push(problem);
}

/**
 * HARD RULE #10's other landing spot: a changeset in `.changeset/`. Changesets reads every one of
 * them at release time, and a changeset it cannot read (a package that does not publish, a bump
 * that is not patch/minor/major, a first line the notes cannot print) would fail `changeset
 * version` on release day, after the queue had already landed the PR that wrote it. So the gate
 * reads each one when it lands. The format is defined once, in tools/changesets.js.
 *
 * It also holds the publish set (tools/release-packages.js): every workspace package publishes,
 * is held back by `.changeset/config.json` `ignore`, or is private, and the two lists agree. A
 * public package in neither list would publish the first time anyone cut a release. This is the
 * default check; the release runs the strict one, which also requires all thirteen to be public.
 */
function checkChangesets(errors) {
  for (const problem of changesetProblems()) errors.push(problem);
  for (const problem of publishSetProblems()) errors.push(`publish set: ${problem}`);
}

/**
 * Pending work with no issue lives in `followups.d/`, one file per item, not only in a
 * continuation brief on a PR comment (engineering/workflow/post-merge.md §The continuation brief).
 * The format is defined once, in tools/followups.js; this gate only surfaces it. It checks
 * the SHAPE of each item. It cannot see a brief in chat, so it cannot catch an item that
 * was never written down.
 */
function checkFollowups(errors) {
  for (const problem of followupProblems()) errors.push(problem);
}

// ─── Every spec declares its four parts (spec audit §2, §6 step 5) ───────────────
// A spec is a document, a schema, a reference implementation and shared test cases
// (engineering/decisions/2026-10-08-spec-audit.md §2). Each spec/*.md says where its other three
// live in one HTML comment under its title, invisible on the site:
//
//   <!-- spec-parts
//   schema: themes/theme.schema.json
//   reference: lib/theme/gate.js lib/theme/derive.js
//   tests: spec/conformance/theme/
//   -->
//
// Paths are repo-relative and space-separated, and each must exist. `schema` alone may instead
// say `none: <why>` (a shape stated in the document itself). A part that cannot be found fails
// here, inside build:check, so the category cannot quietly lose a part or keep a rotted path.
const SPEC_PARTS = ['schema', 'reference', 'tests'];

/** The problems with one spec's parts block, as messages. Pure over its inputs. */
function specPartProblems(file, text, exists) {
  const block = /<!--\s*spec-parts\s*\n([\s\S]*?)-->/.exec(text);
  if (!block) return [`${file}: no <!-- spec-parts --> block naming its schema, reference implementation and tests (spec audit §2)`];
  const parts = Object.fromEntries(block[1].split('\n').map((l) => /^\s*([a-z]+):\s*(.*?)\s*$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
  const out = [];
  for (const part of SPEC_PARTS) {
    const value = parts[part];
    if (!value) { out.push(`${file}: the spec-parts block names no ${part}`); continue; }
    if (part === 'schema' && /^none:\s*\S/.test(value)) continue;
    for (const p of value.split(/\s+/)) if (!exists(p)) out.push(`${file}: its ${part} path ${p} does not exist`);
  }
  return out;
}

function checkSpecParts(errors, root = ROOT) {
  const dir = path.join(root, 'spec');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.md') && n !== 'README.md').sort()) {
    for (const problem of specPartProblems(`spec/${f}`, fs.readFileSync(path.join(dir, f), 'utf8'), (p) => fs.existsSync(path.join(root, p)))) errors.push(problem);
  }
}

// ─── dist/ verbatim copies ────────────────────────────────────────────────────
// A file that dist/ COPIES from a committed source must still equal it. A copy is the one
// class of generated artifact with a second, silently drifting original: everything else in
// dist/ is derived, so a stale derivation reproduces itself on the next build and has
// nothing to disagree with.
//
// MOST OF THIS IS ALREADY PINNED SOMEWHERE, and saying so is the honest version of the
// paragraph above — an earlier draft claimed a copy was "the one class nothing else
// notices", which is refuted by #2204 itself: the thing that noticed was
// test/unit/tools/agent-kit-structure.test.js's "skills are byte-identical to
// design/skills/" arm, one of the two unit failures in the issue's own narrative.
// test/unit/tools/marp-kit.test.js pins the whole marp kit against its builder the same
// way. Between them, 31 of the 49 files below were already byte-compared.
//
// SO WHAT THIS ARM BUYS is two things, and neither of them is "catching it at all":
//   - TIMING. It moves the signal out of a ~108s unit suite and into the 13s gate that was
//     making the false claim -- which, when the suite runs locally, is the difference between
//     a developer learning their dist/ is behind and a developer reading two unrelated
//     unit failures as a defect in their own diff.
//   - REACH. 18 of the 49 were pinned by nothing: dist/fonts' 17 embedded faces, and the
//     agent kit's two LICENSE files (agent-kit-structure.test.js checks only that they
//     exist).
//
// WHAT WENT WRONG WITHOUT IT (#2204). `npm run build:check` is `--check
// --exclude-uncommitted`, and dist/ is not committed — so every dist/ artifact is
// OUT OF ITS SCOPE, deliberately and for a good reason the build's own comment
// gives: an artifact that is never committed cannot be stale relative to a commit,
// and a CI checkout has no dist/ at all. The closing line, though, is the
// unqualified "build:check OK — all artifacts up to date." A developer whose local
// dist/ predated a `design/skills/` edit ran it, was told every artifact was
// current, then watched the unit suite go red on two tests their branch did not
// touch — and spent the detour looking for the fault in their own diff. The gate
// whose whole job is to say "your dist/ is behind" said the opposite.
//
// WHY HERE AND NOT IN THE BUILD'S SCOPE. Widening `build:check` to run the
// built-not-committed generators would cost every PR a full bundle build and, on a
// cold CI checkout, would fail on ABSENCE rather than staleness. This gate is the
// GUARD — it runs first, on every `build` and every `build:check`, before any step
// — and a byte-compare of 49 files measures ~15ms against the guard's own ~16s. Not
// "microseconds", as a first draft asserted without measuring: the arm reads ~98 files,
// including a 3MB mermaid bundle twice and 68 woff2 faces. It answers the only question a
// copy can be wrong about, at a cost that rounds to nothing, inside the run that already
// makes the claim. (`npm run build:check:all` still runs the full per-generator --check;
// `tools/build-agent-kit.mjs --check` in particular is a complete byte-diff of the
// kit. Neither is reached by `build:check`.)
//
// ABSENT dist/ IS NOT A FAILURE. On a cold checkout there is nothing to compare, and
// the bootstrap that generates it runs AFTER this guard. Each entry skips when its
// copy is missing — the same posture the other dist-reading arms here take. What it
// does NOT tolerate is a declared SOURCE that has gone: that is a stale entry, and
// it fails, so the table cannot quietly stop covering something.
//
// THE TABLE IS MEASURED, NOT GUESSED. It is every dist/ file that is byte-identical
// to a committed source, enumerated by hashing `git ls-files` and walking dist/ on a
// freshly built tree: 49 files in three shapes — the SEVEN hand-written skills, the fonts
// (17 each into two kits), and eight one-off pairs. An earlier draft said 48 and "six
// skills", from a hash walk that grouped one skill under a same-content path elsewhere in
// the tree; count it through this table's own `pick()` logic instead, which is what the
// unit suite now does. Re-derive it the same way if a builder starts copying something new;
// a copy that has ALREADY drifted is invisible to that enumeration, which is why the table
// is declared here rather than re-derived at check time.
const DIST_VERBATIM_COPIES = Object.freeze([
  // Directory sets. `exhaustive` means the copy must hold exactly the source's
  // matching files — the agent kit ships all seven skills or it is short one.
  {
    copy: 'dist/agent-kit/skills', source: 'design/skills', include: /\.md$/,
    // The kit's skills/README.md is WRITTEN by the builder (a kit reader is outside
    // the repo; design/skills/README.md addresses someone inside it), so it is the
    // one file in this folder that is not a copy.
    exclude: ['README.md'], exhaustive: true, builder: 'tools/build-agent-kit.mjs',
    // The kit ships each skill's cli VIEW: the source with its `<!-- repo-only -->` blocks
    // removed (lib/authoring/skill-surface.js, engineering/decisions/2026-12-05-portable-skills.md).
    // Pinned to that view byte for byte; outside the blocks the bytes are the source's.
    view: 'cli',
    why: 'the skills are HAND-WRITTEN and copied as their cli view — the only files in the kit a generator does not derive',
  },
  {
    copy: 'dist/fonts', source: 'assets/fonts', include: /\.woff2$/,
    // Not exhaustive: dist/fonts also carries faces that do not come from assets/.
    exhaustive: false, builder: 'tools/build-css.js',
    why: 'the embedded faces ship byte-for-byte; a re-encoded face is a different file with the same name',
  },
  {
    // TWO BUILDERS, named in that order because a drift would come from the first.
    // build-marp-kit.js copies these out of dist/fonts, not out of assets/fonts, so the
    // relation asserted here is TRANSITIVE through build-css.js's own copy. Both are named
    // so the message cannot blame the kit for a re-encode upstream of it.
    copy: 'dist/marp-kit/fonts', source: 'assets/fonts', include: /\.woff2$/,
    exhaustive: false, builder: 'tools/build-css.js then tools/build-marp-kit.js',
    why: 'the kit carries its own copy of the same faces, taken from dist/fonts',
  },
  // One-off pairs.
  { copy: 'dist/agent-kit/LICENSE', source: 'LICENSE', builder: 'tools/build-agent-kit.mjs' },
  { copy: 'dist/agent-kit/LICENSE-EXCEPTIONS', source: 'LICENSE-EXCEPTIONS', builder: 'tools/build-agent-kit.mjs' },
  { copy: 'dist/marp-kit/LICENSE', source: 'LICENSE', builder: 'tools/build-marp-kit.js' },
  { copy: 'dist/marp-kit/LICENSE-EXCEPTIONS', source: 'LICENSE-EXCEPTIONS', builder: 'tools/build-marp-kit.js' },
  { copy: 'dist/marp-kit/Sample-Deck.md', source: 'kit/Sample-Deck.md', builder: 'tools/build-marp-kit.js' },
  { copy: 'dist/marp-kit/cuoio.css', source: 'themes/cuoio/cuoio.css', builder: 'tools/build-marp-kit.js' },
  { copy: 'dist/marp-kit/cuoio-dark.css', source: 'themes/cuoio-dark/cuoio-dark.css', builder: 'tools/build-marp-kit.js' },
  // The kit's Mermaid is the mermaid plugin's own copy (payload.vendored), shipped under the kit's name.
  { copy: 'dist/marp-kit/mermaid-v11-min.js', source: 'lib/plugins/mermaid/vendor/mermaid.min.js', builder: 'tools/build-marp-kit.js' },
]);

/** One entry's problems. Split out so the unit suite can drive a synthetic table. */
function verbatimCopyProblems(entry, root = ROOT) {
  const out = [];
  const srcAbs = path.join(root, entry.source);
  const copyAbs = path.join(root, entry.copy);
  // LEADS WITH THE COMMON CASE. The overwhelmingly likely cause is a local dist/ older than
  // the working tree — nobody hand-edits a generated kit — so opening with "edit the source,
  // never the copy" accuses the reader of something they almost certainly did not do.
  const rebuild = `Your dist/ is behind — run \`npm run build\` (${entry.builder}). `
    + 'If you did edit the copy directly, edit the source instead.';
  if (!fs.existsSync(srcAbs)) {
    // A STALE ENTRY. Never skipped: a table that silently stops covering a copy is
    // the same defect this gate exists to catch, one level up.
    out.push(
      `${entry.copy} is declared a verbatim copy of ${entry.source}, which does not exist. ` +
      'Retire the entry in DIST_VERBATIM_COPIES (tools/check-ownership.js) or restore the source.',
    );
    return out;
  }
  if (!fs.existsSync(copyAbs)) return out; // dist/ not built — the bootstrap runs after this guard
  if (!entry.include) {
    if (!fs.readFileSync(srcAbs).equals(fs.readFileSync(copyAbs))) {
      out.push(`${entry.copy} has drifted from ${entry.source}. ${rebuild}`);
    }
    return out;
  }
  const exclude = new Set(entry.exclude || []);
  // A READABLE ERROR, never a stack trace. If a builder ever writes a FILE where this entry
  // expects a directory, `readdirSync` throws ENOTDIR — and an uncaught throw here surfaces
  // in tools/build.js as a bare "build aborted: ownership guard failed" with no line saying
  // why, which is the one outcome a gate must never produce.
  const pick = (dir, label) => {
    try {
      return fs.readdirSync(dir).filter((f) => entry.include.test(f) && !exclude.has(f)).sort();
    } catch (e) {
      out.push(`${label} is declared a verbatim-copy DIRECTORY but could not be read (${e.code || e.message}). `
        + 'Fix the entry in DIST_VERBATIM_COPIES (tools/check-ownership.js) or the builder that writes it.');
      return null;
    }
  };
  const src = pick(srcAbs, entry.source);
  const copied = pick(copyAbs, entry.copy);
  if (!src || !copied) return out;
  if (entry.exhaustive) {
    const missing = src.filter((f) => !copied.includes(f));
    const extra = copied.filter((f) => !src.includes(f));
    if (missing.length) out.push(`${entry.copy} is missing ${missing.join(', ')} from ${entry.source}. ${rebuild}`);
    if (extra.length) out.push(`${entry.copy} ships ${extra.join(', ')}, which ${entry.source} does not have. ${rebuild}`);
  }
  const expected = (f) => {
    const raw = fs.readFileSync(path.join(srcAbs, f));
    if (!entry.view) return raw;
    const surface = require('../lib/authoring/skill-surface.js');
    const { verbs } = JSON.parse(fs.readFileSync(path.join(srcAbs, 'verbs.json'), 'utf8'));
    return Buffer.from(surface.forSurface(raw.toString('utf8'), verbs, entry.view, `${entry.source}/${f}`));
  };
  for (const f of src) {
    if (!copied.includes(f)) continue; // already reported above when exhaustive; not a copy otherwise
    if (!expected(f).equals(fs.readFileSync(path.join(copyAbs, f)))) {
      out.push(`${entry.copy}/${f} has drifted from ${entry.source}/${f}. ${rebuild}`);
    }
  }
  return out;
}

// CHECK MODE ONLY, and the reason is that a plain `npm run build` is the REPAIR: it
// regenerates every copy this arm inspects. Firing in build mode aborts the build that
// would fix the drift, leaving a drifted kit with no way back — which is what the first
// wiring of this arm actually did. `tools/build.js` passes `--check` through to the
// guard for this arm alone; every other arm here is mode-blind.
//
// WHAT IT CANNOT CATCH, stated because a gate that quietly measures nothing is the
// failure this repo keeps paying for. On CI the freshness job's `npm ci` runs `build:uncommitted`
// BEFORE `build:check`, so dist/ is regenerated from source moments earlier and a
// hand-edited copy cannot survive to be seen. What survives that bootstrap — and what
// this arm therefore does catch on CI — is a BUILDER that stops copying verbatim. The
// stale-local-dist case it was written for is a developer-machine failure, and that is
// where it fires.
function checkVerbatimDistCopies(
  errors,
  { check = process.argv.includes('--check'), table = DIST_VERBATIM_COPIES, root = ROOT } = {},
) {
  if (!check) return;
  for (const entry of table) {
    for (const problem of verbatimCopyProblems(entry, root)) errors.push(problem);
  }
}

// ─── Lockfile optional-peer materialization ────────────────────────────────
// A committed lockfile must never hold a node that npm placed for an OPTIONAL
// PEER dependency, because npm and Dependabot disagree about whether such a node
// exists — and `npm ci` sides with npm.
//
// npm materializes an optional peer whenever it can resolve one. Dependabot's
// lockfile writer does not. So every Dependabot PR against a directory holding
// such a node ships a lockfile with the whole subtree deleted, and `npm ci`
// rejects it before resolution is ever reached:
//
//     npm error code EUSAGE
//     npm error Missing: proxy-agent@8.0.2 from lock file
//
// The symptom is worth spelling out because it lies about where the fault is.
// `npm ci` names the missing PACKAGE, so the failure reads as a problem with
// puppeteer, or with the bump in the diff — and the bump in the diff is
// routinely something like `brace-expansion`, which touches none of it. #1491
// sat for three weeks on that misreading, blocking four /docs Dependabot PRs
// that had nothing in common except the directory they were in. It is not a
// peer CONFLICT and re-running `@dependabot recreate` cannot clear it: the
// generator reproduces the same lockfile every time.
//
// ASK NPM, DO NOT RE-DERIVE. npm already annotates every node it placed —
// `"peer": true` when a peer edge put it there, `"optional": true` when that
// edge was optional — and the CONJUNCTION is the answer. Measured against the
// real Dependabot commit on #1489 (`brace-expansion`, whose diff touches none of
// this): npm flags 14 nodes `peer && optional` in the parent lockfile, and
// Dependabot's regenerated lockfile deletes exactly those 14. Same set, no
// misses, no extras.
//
// The first draft of this gate walked the dependency graph and classified a node
// by its incoming edges instead. It found 1 of those 14. Two node shapes defeat
// that walk outright — a package named as a REQUIRED peer by something inside
// its own deleted subtree, and a mutual hard cycle behind the optional peer —
// and it structurally cannot see a hoisted node at all, which 2 of the 14 are.
// Neither problem is worth solving: npm wrote the right answer into the file.
//
// The two flags are only meaningful TOGETHER. `optional` alone is an
// optionalDependency (131 of them in docs/, all kept); `peer` alone is a
// required peer (8 in docs/, all kept). Dependabot drops neither.
//
// The fix, when this fires, is to give the package a hard edge — usually by
// declaring it a direct dependency of the manifest that needs it, at the version
// the optional peer already resolved to. That is not a new install; it relocates
// a package the tree already contained, and Dependabot keeps direct dependencies.
// It is not a universal remedy: a root copy only absorbs the peer when it
// SATISFIES the peer range, so two consumers wanting different majors still
// leaves a nested copy. That corner has not occurred here — both lockfiles read
// zero — and the answer if it does is to work out what `npm ci` makes of
// Dependabot's output for that tree, not to reach for an exception.
//
// This gate exists because nothing else can see the problem coming. The tree is
// green, `npm ci` passes, and every local install is correct; the damage only
// appears in a lockfile a bot writes somewhere else, days later, and lands as a
// red check on a PR nobody connects to the bump that introduced the node.
//
// IT CARRIES NO ALLOWLIST, and that is a departure from every neighboring gate
// here worth being explicit about. The others police a judgment — a sanctioned
// margin, a sanctioned preview builder — where a justified exception is a real
// answer. This one polices a fact about a file a bot will rewrite, so
// sanctioning an entry would silence the gate without repairing anything: the
// lockfile is still one Dependabot run away from uninstallable, and the PRs it
// blocks are still red.
const OPTIONAL_PEER_LOCKFILES = ['package-lock.json', 'docs/package-lock.json'];

// Every node npm placed to satisfy an OPTIONAL PEER — the set Dependabot deletes.
function optionalPeerNodes(packages) {
  return Object.keys(packages)
    .filter((key) => key && packages[key].peer === true && packages[key].optional === true)
    .sort();
}

// How many nodes carry EITHER flag. The gate reads a verdict out of annotations
// npm writes, so a lockfile carrying none of them is a shape this gate cannot
// judge — a silent pass would be the "gate that scans nothing" failure. Both
// committed lockfiles are far from zero (root 108, docs 139).
function lockAnnotationCount(packages) {
  return Object.keys(packages).filter(
    (key) => key && (packages[key].peer === true || packages[key].optional === true),
  ).length;
}

// The package name a lockfile key names — `a/node_modules/@scope/b` -> `@scope/b`.
function lockNodeName(key) {
  const at = key.lastIndexOf('node_modules/');
  return at === -1 ? key : key.slice(at + 'node_modules/'.length);
}

function checkLockfileOptionalPeers(errors, root = ROOT, lockfiles = OPTIONAL_PEER_LOCKFILES) {
  for (const rel of lockfiles) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) {
      errors.push(`checkLockfileOptionalPeers: ${rel} is missing — a broken path, not a clean tree.`);
      continue;
    }
    let packages;
    try {
      ({ packages } = JSON.parse(fs.readFileSync(abs, 'utf8')));
    } catch (e) {
      errors.push(`checkLockfileOptionalPeers could not parse ${rel}: ${e.message}`);
      continue;
    }
    // A lockfile this repo commits carries hundreds of nodes. A handful means the
    // shape changed under the gate, which is a finding rather than a pass.
    if (!packages || Object.keys(packages).length < 100) {
      errors.push(
        `checkLockfileOptionalPeers read ${Object.keys(packages || {}).length} nodes out of ${rel} — ` +
        'a broken parse, not a clean lockfile.',
      );
      continue;
    }
    if (lockAnnotationCount(packages) === 0) {
      errors.push(
        `checkLockfileOptionalPeers found no \`peer\`/\`optional\` annotation anywhere in ${rel}. ` +
        'This gate reads its verdict out of those flags, so a lockfile without them is one it cannot ' +
        'judge — treat this as the gate going blind (an npm format change, or the wrong file), not as ' +
        'a clean lockfile.',
      );
      continue;
    }
    for (const key of optionalPeerNodes(packages)) {
      const dir = path.dirname(rel) === '.' ? 'the repo root' : path.dirname(rel);
      const name = lockNodeName(key);
      const version = packages[key].version ?? packages[key].resolved ?? 'unknown version';
      errors.push(
        `${rel}: ${key}@${version} is here only to satisfy an OPTIONAL peer dependency ` +
        '(npm marks it `peer` + `optional`). npm materializes it, Dependabot\'s lockfile writer deletes ' +
        `it, and every Dependabot PR against ${dir} then fails \`npm ci\` with ` +
        `"Missing: ${name}@${version} from lock file" — whatever the bump in the diff was. Give it a ` +
        `hard edge: declaring "${name}": "^${version}" a direct dependency of ` +
        `${path.join(path.dirname(rel), 'package.json')} and regenerating the lockfile is the usual fix, ` +
        'and works when the hoisted copy satisfies the peer range.',
      );
    }
  }
}

// ─── Font-metrics pin ──────────────────────────────────────────────────────
// `GLYPH_UPPER` (lib/plugins/chart-family/shared/svg-label.js) is a per-glyph
// advance table for the two faces uppercase tracked chart labels paint in. It
// decides how wide a quadrant corner name or a radar sector name is ESTIMATED to
// be, which decides where the line breaks AND the box `deCollideLabels`/
// `placeLabels` route other labels around.
//
// It is a measurement of two specific woff2 files, frozen as literals — and so
// are the browser measurements the unit suite compares it against (`MEASURED` in
// test/unit/transformers/svg-label.test.js). BOTH SIDES OF THAT COMPARISON SIT
// IN THIS REPO and neither is derived from the font. Bump
// assets/fonts/outfit-700.woff2 and the painted width moves while the table and
// the recorded "measurements" hold still: the unit suite stays green,
// `build:check` stays green, and labels start overrunning their boxes silently.
// A label that overruns also hands the de-collision pass a box narrower than the
// painted glyphs, so a neighboring name prints straight through it.
//
// That is the defect class this gate exists for — not "the table is wrong" but
// "nothing can notice the table going wrong." It fails the build the moment a
// pinned face's bytes move. It does NOT re-derive the table: re-deriving needs a
// real browser, and putting one inside `build:check` would make artifact
// freshness depend on the installed Chromium, so a CI browser bump could redden
// the gate with nothing wrong in the tree. `npm run fonts:measure` is the
// on-demand re-derivation (tools/measure-glyph-advances.js), following the
// `tools/calibrate-*` precedent rather than the `tools/derive-*` one.
//
// KEY PARITY IS ENFORCED BOTH WAYS: a face with a table but no pin fails, and a
// pin naming a face the table dropped fails as stale — the same two-directional
// contract SANCTIONED_MARGINS and SANCTIONED_MONO_FONTS carry, so a third face
// cannot be added un-pinned and the pin cannot rot.
//
// AND EVERY SUPPLY OF EACH FACE, not just the first. Each face ships twice from
// source — `assets/fonts/` for the engine and the export, and a separately
// vendored `docs/src/playground/fonts/` copy that `font-embed.js` inlines into
// the Studio's live preview, which paints these labels through this same kernel.
// Pinning only `assets/` would leave the Studio's supply free to move under a
// green build. `dist/**` copies are generated from `assets/` and already
// byte-diffed by `build:check`, so they are deliberately not listed.
function checkFontMetricsPin(errors, opts = {}) {
  const { fontsRoot = ROOT, tables = GLYPH_UPPER, pins = GLYPH_UPPER_FONTS } = opts;
  const faces = Object.keys(tables);
  const pinned = Object.keys(pins);

  // A gate that scans nothing is also a claim. With both sides empty every loop
  // below is a no-op and this reports green having verified nothing — the exact
  // shape of failure it was written to remove.
  if (!faces.length && !pinned.length) {
    errors.push(
      'font-metrics pin verified nothing — both GLYPH_UPPER and GLYPH_UPPER_FONTS are empty in ' +
      'lib/plugins/chart-family/shared/svg-label.js. Either the table was gutted or the export ' +
      'broke; a green result here would be a claim about zero faces.',
    );
    return;
  }

  for (const face of faces) {
    if (pins[face]) continue;
    errors.push(
      `GLYPH_UPPER has a "${face}" face but GLYPH_UPPER_FONTS does not pin one ` +
      '(lib/plugins/chart-family/shared/svg-label.js). An unpinned face is a table of ' +
      'measurements no gate can tie to any bytes: swap that face\'s woff2 and every check stays ' +
      'green while its labels overrun. Add a { family, file, sha256 } entry for it.',
    );
  }
  for (const face of pinned) {
    if (tables[face]) continue;
    errors.push(
      `stale font-metrics pin in lib/plugins/chart-family/shared/svg-label.js — ` +
      `GLYPH_UPPER_FONTS pins "${face}" but GLYPH_UPPER has no such face. Drop the entry so the ` +
      'pin keeps naming exactly the faces the table measures.',
    );
  }

  for (const face of pinned) {
    const pin = pins[face];
    // EVERY hand-maintained supply of the face, not just the first. A face that
    // ships from two source trees (assets/ for the engine, docs/src/playground/
    // for the Studio's inlined preview fonts) is only pinned when BOTH are — the
    // unpinned one is a silent swap channel exactly like the one this closes.
    const sources = pin.sources || [];
    if (!sources.length) {
      errors.push(
        `GLYPH_UPPER_FONTS.${face} pins no source files — \`sources\` is empty or missing, so this ` +
        'gate would verify nothing for that face and report green. List every hand-maintained ' +
        'woff2 the face ships from as { file, sha256 }.',
      );
      continue;
    }
    for (const src of sources) {
      const abs = path.join(fontsRoot, src.file);
      if (!fs.existsSync(abs)) {
        errors.push(
          `font-metrics pin points at a missing file — GLYPH_UPPER_FONTS.${face} names ` +
          `\`${src.file}\`, which is not on disk. The ${face} face's advance table is measured ` +
          'against bytes that no longer exist; re-point the pin or restore the file.',
        );
        continue;
      }
      const actual = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
      if (actual === src.sha256) continue;
      errors.push(
        `font drift — \`${src.file}\` (${pin.family}, the ${face} face) no longer matches the ` +
        `bytes GLYPH_UPPER was measured against.\n      pinned ${src.sha256}\n      actual ${actual}\n` +
        '    The per-glyph advance table in lib/plugins/chart-family/shared/svg-label.js is a ' +
        'measurement of the OLD file, and so is the MEASURED array in ' +
        'test/unit/transformers/svg-label.test.js — neither moves on its own, so without this gate ' +
        'the whole suite would stay green while quadrant and radar labels overran their boxes. ' +
        'Re-measure with `npm run fonts:measure` (real Chromium, the shipped faces, the labels\' own ' +
        'CSS), paste the rows it prints into GLYPH_UPPER, update the MEASURED array from its ' +
        '`--strings` output, then update this sha256. Do NOT just update the sha256.',
      );
    }
  }
}

// ── The chart text table's font pin (chart form kernel) ───────────────────────
//
// lib/plugins/chart-family/shared/text-advance.generated.js is the per-glyph advance table the chart form kernel lays
// every phone-page chart out with (engineering/decisions/2026-11-10-chart-form.md § 8, § 10). Like GLYPH_UPPER above,
// it is a measurement of specific woff2 bytes, so it pins them: every face row names each copy of its woff2 with a
// sha256, and this fails when a pinned copy moves, a row has no pin, or a pin names a row the table dropped. The remedy
// is `npm run fonts:measure:advances`, which re-measures in Chromium and rewrites the table with its pins.
function checkTextAdvancePin(errors, opts = {}) {
  const {
    root = ROOT,
    table = require('../lib/plugins/chart-family/shared/text-advance.generated.js'),
    pins = require('./text-advance.pins.json'),
  } = opts;
  const rows = Object.keys(table.FACES || {});
  const FIX = 'Re-measure with `npm run fonts:measure:advances` (real Chromium, the shipped faces) and commit the table it writes; do NOT edit a sha256 by hand.';
  if (!rows.length) {
    errors.push('chart text table pin verified nothing: text-advance.generated.js has no face rows. ' + FIX);
    return;
  }
  for (const row of rows) {
    const pin = pins[row];
    if (!pin || !Array.isArray(pin.sources) || !pin.sources.length) {
      errors.push(`chart text table row "${row}" pins no woff2 (text-advance.pins.json): its advances are tied to no bytes. ${FIX}`);
      continue;
    }
    for (const src of pin.sources) {
      const abs = path.join(root, src.file);
      if (!fs.existsSync(abs)) {
        errors.push(`chart text table row "${row}" pins \`${src.file}\`, which is not on disk. ${FIX}`);
        continue;
      }
      const actual = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
      if (actual !== src.sha256) {
        errors.push(`font drift: \`${src.file}\` (${pin.family}, chart text row "${row}") no longer matches the bytes the chart ` +
          `form kernel's text table was measured from.\n      pinned ${src.sha256}\n      actual ${actual}\n    ${FIX}`);
      }
    }
  }
  for (const row of Object.keys(pins)) {
    if (!rows.includes(row)) errors.push(`stale chart text table pin "${row}": text-advance.pins.json pins a row the table does not hold. ${FIX}`);
  }
}

// ── Dangling token reads in docs-site chrome (#1688) ───────────────────────────
//
// A `var(--X)` whose `--X` is declared NOWHERE is not a theming bug you can see
// coming. It has two endings and both are quiet:
//   · WITH a fallback — `var(--chart-2, #9c3f00)` — the hex wins on every palette
//     and every mode, forever. The surface looks fine. It simply never themes,
//     and the `var()` is what makes it look like it does.
//   · WITHOUT one — `color-mix(in srgb, var(--accent) 7%, var(--card))` — the
//     custom property is invalid at computed-value time, which invalidates the
//     WHOLE declaration, so the element falls to its initial value rather than to
//     the previous rule. That is the mechanism that rendered a divider slide
//     white-on-white at 1.0:1 (2026-08-10-no-safe-default-token-contract.md §1).
//
// Twice now this shipped and was found only by reading: `--db-sev-error` /
// `--db-sev-warning` in the lint popup (#1684), then `--chart-2` / `--chart-3` /
// `--chart-4` across 15 Studio files on all 36 palette x mode rows (#1688). Both
// were cheap to catch mechanically and expensive to notice by eye, because the
// failure renders. This gate closes that.
//
// WHY IT IS SAFE TO BE BROAD. The definition set is the union of every custom
// property declared in `docs/src/**` (CSS, CSS-in-JS, inline-style object keys,
// `setProperty`) AND every one the engine declares in `lib/**.css` / `dist/**.css`
// — the latter because the playground bundles and starter decks run INSIDE the
// slide iframe where engine CSS is loaded, so `--fs-body` there is a real read.
// A token defined anywhere reachable is never reported. What survives that union
// is genuinely undeclared.
//
// EXCLUSIONS, and why each is not a hole:
//   · `*.test.*` — tests assert on deliberately fake tokens (`--nope`, `--fg`).
//   · `**/dist/**` under docs/src — vendored build output (Vetrina), not authored
//     here; HARD RULE #2's "never hand-edit generated" cuts both ways.
//   · Comments are stripped, so a record like this one that NAMES a retired token
//     does not trip the gate it documents.
//   · Third-party namespaces (`--sl-` Starlight, `--radix-`, `--tw-`) are declared
//     by packages we do not scan; their absence here says nothing.
//
// Everything else either gets fixed or gets a row below with a justification —
// same idiom as SANCTIONED_MARGINS (#20) and SANCTIONED_PREVIEW_BUILDERS (#22),
// and, like those, a STALE row is an error too, so the ledger cannot rot.
const SANCTIONED_DANGLING_TOKEN_READS = [
  {
    token: '--token',
    why:
      'not a CSS read at all — the literal string "var(--token)" as PROSE. It appears in landing copy ' +
      'teaching the palette-blind rule, in Studio helper text, and inside Mastro/Anima LLM ' +
      'prompts that tell a model to emit palette tokens rather than hex. There is no element whose ' +
      'color depends on it, so there is nothing to resolve.',
  },
  {
    token: '--font-serif',
    why:
      'an OPTIONAL host hook whose fallback is a complete font stack, not a color: ' +
      '`var(--font-serif, Georgia, "Times New Roman", serif)` in the Compose editor. The fallback IS ' +
      'the intended rendering — the editor wants a serif reading surface regardless of palette — so ' +
      'nothing degrades when no theme names one. The engine\'s font vocabulary is --font-body / ' +
      '-display / -label / -mono; whether Compose should adopt one of those is a typography decision, ' +
      'not a token defect.',
  },
  {
    token: '--pg-deck-aspect',
    why:
      'a structural (non-color) playground hook with a literal fallback that is the shipping value: ' +
      '`aspect-ratio: var(--pg-deck-aspect, 16 / 9)`. Nothing sets it today, so the fallback is not a ' +
      'degraded path — it is the only path, and 16/9 is the deck aspect. Kept as a named seam for a ' +
      'future non-16/9 deck rather than deleted.',
  },
  {
    token: '--pg-topbar-h',
    why:
      'the same shape: `top: calc(var(--pg-topbar-h, 56px) + 10px)` positions the focus-restore ' +
      'affordance. A length with a literal fallback cannot invalidate a color or silently stop ' +
      'theming; the worst case is an offset measured against a stale constant.',
  },
];

/**
 * Strip comments so a record ABOUT a dangling token is not itself reported.
 *
 * Block comments go wholesale (this also covers JSX `{/* … *\/}` and the CSS
 * comments inside `.astro` style blocks). Line comments are removed only when the
 * `//` opens the line, which is where every false positive in this repo actually
 * lives — a conservative rule that cannot eat a `https://` inside a string, at the
 * cost of missing a trailing `// var(--x)` after code. That residue is a false
 * POSITIVE (over-reporting), never a miss, so it fails toward the safe side and is
 * sanctionable if it ever appears.
 */
function stripCodeComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    .map((line) => (/^\s*\/\//.test(line) ? '' : line))
    .join('\n');
}

function listFilesByExt(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isVendoredLibraryDir(dir, e)) continue; // a plugin's third-party copy is not our source
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    if (isTransientProbe(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFilesByExt(p, exts, out);
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

/** Every custom property this source DECLARES — CSS rules, CSS-in-JS strings,
 *  inline-style object keys (`'--tone': …`), and `el.style.setProperty('--x', …)`. */
function declaredCustomProps(src, into) {
  for (const m of src.matchAll(/(--[A-Za-z0-9_-]+)\s*['"`]?\s*:/g)) into.add(m[1]);
  for (const m of src.matchAll(/setProperty\(\s*['"`](--[A-Za-z0-9_-]+)/g)) into.add(m[1]);
  return into;
}

const DANGLING_SCAN_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.astro', '.css'];
// A token DECLARED in data counts, but only in this file: the library demo pages' theme tokens are
// written once in it and emitted as CSS by LibraryTheme.astro. Any other JSON under docs/src with a
// `"--x":` key is not a declaration until someone says so here.
const DANGLING_JSON_DECLARATIONS = ['docs/src/lib/library-palettes.json'];
const DANGLING_THIRD_PARTY = [/^--sl-/, /^--radix-/, /^--tw-/];

function checkDanglingTokenReads(errors, dirs = {}) {
  const docsSrc = dirs.docsSrc ?? path.join(ROOT, 'docs', 'src');
  const libDir = dirs.libDir ?? LIB_DIR;
  const distDir = dirs.distDir ?? path.join(ROOT, 'dist');

  const docsFiles = listFilesByExt(docsSrc, DANGLING_SCAN_EXTS);
  const engineCss = [...listFilesByExt(libDir, ['.css']), ...listFilesByExt(distDir, ['.css'])];

  const defined = new Set();
  for (const f of [...docsFiles, ...engineCss]) declaredCustomProps(fs.readFileSync(f, 'utf8'), defined);
  for (const rel of DANGLING_JSON_DECLARATIONS) {
    const f = path.join(dirs.docsSrc ? path.resolve(dirs.docsSrc, '..', '..') : ROOT, rel);
    if (fs.existsSync(f)) declaredCustomProps(fs.readFileSync(f, 'utf8'), defined);
    else if (!dirs.docsSrc) {
      errors.push(`checkDanglingTokenReads: declaration source ${rel} is missing; the tokens it declared now read as undeclared. Update DANGLING_JSON_DECLARATIONS if it moved.`);
    }
  }

  const authored = docsFiles.filter((f) => {
    const rel = relPosix(ROOT, f);
    return !/\.test\./.test(rel) && !/(^|\/)dist\//.test(rel);
  });

  const reads = new Map();   // token -> [where]
  for (const f of authored) {
    const rel = relPosix(ROOT, f);
    stripCodeComments(fs.readFileSync(f, 'utf8')).split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)) {
        const t = m[1];
        if (defined.has(t) || DANGLING_THIRD_PARTY.some((r) => r.test(t))) continue;
        if (!reads.has(t)) reads.set(t, []);
        reads.get(t).push(`${rel}:${i + 1}`);
      }
    });
  }

  // FAIL LOUD ON AN EMPTY SCAN — each input is an intersection term, so a moved
  // directory or a regex that stopped matching would make this gate report clean
  // while checking nothing. A gate is also a claim.
  if (!docsFiles.length || !engineCss.length || defined.size < 100) {
    errors.push(
      `checkDanglingTokenReads scanned successfully but came back nearly empty (docs sources ${docsFiles.length}, ` +
      `engine CSS ${engineCss.length}, declared tokens ${defined.size}) — every one of those is an intersection ` +
      'term, so an empty one silently makes this gate pass. Fix the scan rather than trusting the green.',
    );
    return;
  }

  const sanctioned = new Map(SANCTIONED_DANGLING_TOKEN_READS.map((s) => [s.token, s]));
  if (sanctioned.size !== SANCTIONED_DANGLING_TOKEN_READS.length) {
    const seen = new Set();
    const dupes = new Set();
    for (const { token } of SANCTIONED_DANGLING_TOKEN_READS) {
      if (seen.has(token)) dupes.add(token);
      seen.add(token);
    }
    errors.push(
      `duplicate SANCTIONED_DANGLING_TOKEN_READS entries in tools/check-ownership.js: ${[...dupes].join(', ')}. ` +
      'One row per token, or the justifications can disagree with each other.',
    );
  }

  const unlisted = [...reads.entries()].filter(([t]) => !sanctioned.has(t));
  if (unlisted.length) {
    const shown = unlisted
      .slice(0, 6)
      .map(([t, where]) => `${t} (${where.length}x, e.g. ${where[0]})`)
      .join(', ');
    errors.push(
      `${unlisted.length} token(s) are READ by docs-site chrome and DECLARED NOWHERE — not in docs/src, not in the ` +
      `engine's lib/ or dist/ CSS: ${shown}${unlisted.length > 6 ? `, +${unlisted.length - 6} more` : ''}. ` +
      'A read like this does not fail loudly. With a fallback the literal wins on every palette AND every mode, so ' +
      'the surface looks themed and never is (--chart-2 did this across 15 files and 36 palette x mode rows, #1688); ' +
      'without one the undefined property invalidates the WHOLE declaration at computed-value time, so the element ' +
      'drops to its initial value rather than to the previous rule. Point the read at a token that exists — the ' +
      'status is --pass/--warn/--fail/--info/--mute (ink) and --X-mark under --on-X-mark (a filled pill), the neutrals ' +
      'are --text-heading/--text-body/--text-muted, and Tailwind BRIDGE names (--card, --muted-foreground) are ' +
      'spelled --color-* in styles/tailwind.css so they work in a CLASS but not in a raw var(). If the read is ' +
      'deliberate, add it to SANCTIONED_DANGLING_TOKEN_READS with what the fallback lands on and why that is the ' +
      'intended rendering rather than a degraded one.',
    );
  }

  // Scoped to the REAL tree. The ledger is a global constant describing docs/src as
  // shipped, so comparing it against a synthetic `docsSrc` would report every row as
  // stale purely because that fixture does not contain the read — which is exactly
  // what the `--chart-2` bite below hit, and it would drown the one error that
  // matters. The seam exists so this gate can be bitten with synthetic input; keep it
  // usable, the same way checkNoSafeDefaultTokens guards its own ledger.
  if (docsSrc !== path.join(ROOT, 'docs', 'src')) return;

  const stale = SANCTIONED_DANGLING_TOKEN_READS.filter((s) => !reads.has(s.token)).map((s) => s.token);
  if (stale.length) {
    errors.push(
      `${stale.length} stale SANCTIONED_DANGLING_TOKEN_READS entr(y/ies) in tools/check-ownership.js — ` +
      `${stale.join(', ')} no longer reaches this gate (the read was fixed, removed, or the token is now declared). ` +
      'Delete the row so the ledger keeps describing the tree it claims to describe.',
    );
  }
}

/**
 * Every token in Anima's closed scene-color vocabulary must be declared by the ENGINE.
 *
 * WHY THIS IS NOT COVERED BY `checkDanglingTokenReads`, which scans the same directory for
 * the same `var(--x)` literals. That gate accepts a token declared ANYWHERE it looked —
 * including in `docs/src` itself, where `lattice-tokens.generated.css` declares the docs
 * chrome's own tier. An Anima scene does not render in the docs chrome. It renders inside
 * a SLIDE, against the deck's theme, so a docs-only token resolves to nothing there and
 * the part's `fill:` is dropped at computed-value time. This gate narrows the search to
 * `lib/**.css` + `dist/**.css` — the CSS a rendered deck actually carries.
 *
 * The vocabulary is the validator's allow-set AND the source of the Mastro prompt's
 * examples (`SCENE_COLOR_TOKENS`, docs/src/lib/anima/scene-palette.ts), so one wrong entry
 * both teaches a model a dead color and green-lights it on the way back in. That pairing
 * is what shipped `var(--text)` in the prompt for months (#1688).
 */
function checkAnimaColorVocabulary(errors) {
  const file = path.join(ROOT, 'docs', 'src', 'lib', 'anima', 'scene-palette.ts');
  if (!fs.existsSync(file)) {
    errors.push(`checkAnimaColorVocabulary: ${relPosix(ROOT, file)} is missing — the gate cannot run.`);
    return;
  }
  // COMMENTS STRIPPED FIRST. The scan looks for `var(--x)` literals, so a commented-out entry
  // — `// 'var(--text)',  // tried this, it is a phantom, see #1688` — was matched and turned
  // the build RED for a token that is not in the runtime array. Recording why a token was
  // rejected, right where the rejection lives, is exactly what a future author should do.
  const src = stripCodeComments(readCssSource(file));
  const block = /export const SCENE_COLOR_TOKENS\s*=\s*\[([\s\S]*?)\]\s*as const;/.exec(src);
  if (!block) {
    errors.push(
      'checkAnimaColorVocabulary: could not find `export const SCENE_COLOR_TOKENS = [ … ] as const;` in ' +
      'docs/src/lib/anima/scene-palette.ts. The list moved or changed shape — re-point this gate rather than ' +
      'leaving it silently matching nothing.',
    );
    return;
  }
  // THE ARRAY BODY MUST BE STRING LITERALS AND NOTHING ELSE, or this gate is one level of
  // indirection away from useless. A spread (`...EXTRA_TOKENS,`) or a template literal
  // (`` `var(--${'text'})` ``) puts entries into SCENE_COLOR_TOKENS — and therefore into the
  // Mastro prompt, which is generated from it — that the scan never sees. That is not a
  // theoretical hole: `...['var(--syntax-keyword-ink)']` would smuggle THIS CHANGE'S OWN
  // docs-only tier into the scene vocabulary, where `checkDanglingTokenReads` would also pass
  // it (that gate accepts a token declared anywhere, docs/src included) and a slide would render
  // it as an undeclared property. The #1688 defect, reintroduced through the gate written to
  // stop it. So: reject any body element that is not a quoted string.
  const body = block[1];
  const residue = body.replace(/'[^']*'|"[^"]*"|,|\s/g, '');
  if (residue.length) {
    errors.push(
      'checkAnimaColorVocabulary: SCENE_COLOR_TOKENS contains something other than plain string ' +
      `literals (leftover: ${JSON.stringify(residue.slice(0, 60))}). A spread, a template literal or ` +
      'a computed entry puts tokens into the list — and into the Mastro prompt built from it — ' +
      'that this gate cannot see, which is the #1688 defect coming back through its own gate. ' +
      'Write the entries out as quoted literals.',
    );
    return;
  }
  const tokens = [...body.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g)].map((m) => m[1]);
  if (!tokens.length) {
    errors.push('checkAnimaColorVocabulary: SCENE_COLOR_TOKENS parsed to zero entries — a broken scan, not a clean tree.');
    return;
  }
  const engineDeclared = new Set();
  const engineCss = [...listFilesByExt(LIB_DIR, ['.css']), ...listFilesByExt(path.join(ROOT, 'dist'), ['.css'])];
  for (const f of engineCss) declaredCustomProps(fs.readFileSync(f, 'utf8'), engineDeclared);
  if (!engineCss.length || engineDeclared.size < 100) {
    errors.push(
      `checkAnimaColorVocabulary scanned ${engineCss.length} engine stylesheet(s) and found ${engineDeclared.size} ` +
      'declared tokens — both are intersection terms, so an empty one makes this gate pass while checking nothing.',
    );
    return;
  }
  const missing = tokens.filter((t) => !engineDeclared.has(t));
  if (missing.length) {
    errors.push(
      `${missing.length} Anima scene color token(s) are NOT declared in the engine's CSS: ${missing.join(', ')}. ` +
      'A scene painted with one renders in the WRONG color, not in none: an undeclared custom ' +
      'property is invalid at computed-value time, and `color`/`fill` INHERIT, so the part takes the ' +
      "host's inherited color — `backends/paint.ts` resolves it through getComputedStyle, which makes " +
      'that concrete. Measured in real Chromium; an earlier cut of #1688 built a coercion on the ' +
      'opposite premise ("it renders with no color") and had to revert it as a self-inflicted ' +
      'regression, so the premise is spelled out here rather than left to be re-derived. Either the ' +
      'name is wrong (the engine has --text-body / --text-heading, never --text) or the token needs ' +
      'declaring in lib/base/base.tokens.css. Remove it from SCENE_COLOR_TOKENS in ' +
      'docs/src/lib/anima/scene-palette.ts rather than shipping a vocabulary entry the renderer ' +
      'cannot honor.',
    );
  }
}

/**
 * The Studio editor's derived SYNTAX INK tier must be legible on the editor canvas and
 * tellable apart from the colors the same editor paints from other tokens.
 *
 * WHY A SECOND GATE AND NOT `checkSyntaxContrast`. That gate holds `--syntax-*` to AA against
 * `--code-bg`, the slide's dark code PANEL. This tier is the same hues on a different
 * surface — the Studio editor's `--bg` / `--bg-alt` — and the two answers are not related:
 * 21 of 36 palette-modes put a raw `--syntax-*` below AA on the editor canvas while passing
 * the panel gate, worst 1.01:1. Extending `checkSyntaxContrast` to a second surface would
 * make it fail on values that are correct for the panel they are tuned for, so the tier
 * gets its own floor against its own surface.
 *
 * IT READS THE COMMITTED STYLESHEET, not `resolvePalettes()`. The first cut called the
 * producer's own function and its docblock claimed to read the emitted values — which was
 * simply false, and it mattered twice over: a hand-edit to
 * `docs/src/styles/lattice-tokens.generated.css` was invisible to it, and "asserts
 * properties of what shipped" was a claim about a computation, not about the file. It now
 * parses the `html[data-palette][data-mode]` blocks out of that file.
 *
 * ITS FLOORS ARE PINNED LITERALS, NOT IMPORTS — and that is the whole reason it can bite.
 * The first cut reused `CAT_TEXT_FLOOR` (4.5) and `CAT_INK_COLLAPSE_DIST` (0.010) while the
 * recipe targets AA + 0.15 = 4.65 and `MIN_DIST` = 0.035. Measured: dropping `MARGIN` to 0
 * in `lib/theme/cat-ink.js` emits 4.5005:1 and the gate PASSED; weakening `MIN_DIST` from
 * 0.035 to 0.011 emitted 0.0110 and the gate PASSED. So it tolerated a 3.2x weakening of
 * the separation target and the complete removal of the contrast margin, while its own
 * comment advertised both as bites. Importing the constants would be worse still — lower
 * `MIN_DIST` and the gate lowers with it, which is the same trap as recomputing with the
 * producer's function.
 *
 * So the floors below are what the tier PROMISES, written down here independently:
 *
 *   AA_ABSOLUTE   4.5    the accessibility floor. Below this the value is a defect.
 *   AA_MARGIN     4.6    the recipe solves to 4.65 deliberately, so "a later rounding or
 *                        regeneration cannot land under the floor" (cat-ink.js). A value
 *                        between 4.5 and 4.6 is still accessible but means the margin was
 *                        SPENT — which is the defect one regeneration before it is visible.
 *   SEPARATION    0.030  under the 0.035 target, far above the 0.010 generic collapse floor.
 *
 * Every operand is hex-guarded before it is measured. `catContrast` returns NaN on a value
 * it cannot parse and `NaN < 4.5` is `false`, so an unparseable canvas or text role would
 * have made this gate pass while measuring nothing — fail-open, in a gate. The generated
 * file already carries `color-mix(...)` values for other token families, so that is a live
 * shape rather than a hypothetical one.
 */
const SYNTAX_INK_AA_ABSOLUTE = 4.5;
const SYNTAX_INK_AA_MARGIN = 4.6;
const SYNTAX_INK_SEPARATION = 0.030;
const SYNTAX_INK_GENERATED_CSS = path.join(ROOT, 'docs', 'src', 'styles', 'lattice-tokens.generated.css');

/** The `html[data-palette][data-mode]` token blocks, parsed out of the committed sheet. */
function parseGeneratedPaletteBlocks(file) {
  const css = readCssSource(file);
  const blocks = new Map();
  for (const m of css.matchAll(/html\[data-palette="([^"]+)"\]\[data-mode="(light|dark)"\]\{([^}]*)\}/g)) {
    const set = {};
    for (const d of m[3].matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) set[d[1]] = d[2].trim();
    blocks.set(`${m[1]}/${m[2]}`, set);
  }
  return blocks;
}

function checkSyntaxInkContrast(errors) {
  let TOKENS;
  try {
    ({ SYNTAX_INK_TOKENS: TOKENS } = require('./build-docs-portal'));
  } catch (e) {
    errors.push(
      `checkSyntaxInkContrast could not load SYNTAX_INK_TOKENS from tools/build-docs-portal.js: ${e.message}. ` +
      'A renamed export takes this gate down silently otherwise — fix the import rather than deleting the check.',
    );
    return;
  }
  if (!Array.isArray(TOKENS) || !TOKENS.length) {
    errors.push('checkSyntaxInkContrast: SYNTAX_INK_TOKENS is empty — a broken scan, not a clean tree.');
    return;
  }
  if (!fs.existsSync(SYNTAX_INK_GENERATED_CSS)) {
    errors.push(`checkSyntaxInkContrast: ${relPosix(ROOT, SYNTAX_INK_GENERATED_CSS)} is missing — run \`npm run docs:landing-tokens\`.`);
    return;
  }
  const blocks = parseGeneratedPaletteBlocks(SYNTAX_INK_GENERATED_CSS);
  if (blocks.size < 20) {
    errors.push(
      `checkSyntaxInkContrast parsed only ${blocks.size} palette-mode blocks out of ` +
      `${relPosix(ROOT, SYNTAX_INK_GENERATED_CSS)} — 18 base palettes x 2 modes is 36, so this is a ` +
      'broken parse, not a clean tree.',
    );
    return;
  }
  // The editor roles this tier lands among and cannot move (studioHighlight in
  // docs/src/components/studio/editor-theme.ts): `--text-heading` for property names,
  // `--text-body` for identifiers, `--text-muted` for comments AND punctuation.
  //
  // `--text-muted` is measured here for SEPARATION only, never for CONTRAST, and the
  // distinction is load-bearing: it is below AA on 44 of 72 palette-mode-surface pairs
  // (worst 2.11:1). This tier does not own that token and does not repair it — see
  // `editor-theme.ts` for why pulling those rows into the tier was tried and reverted.
  const FIXED = ['text-heading', 'text-body', 'text-muted'];
  // `keyword` is `--accent` made legible and is deliberately allowed to coincide with
  // `--text-heading`: on 13 palette-modes across seven palettes (`onyx`, `concrete`, the four
  // `a11y-*`, `atelier`/light) the two tokens are BYTE-IDENTICAL, because a monochrome palette
  // chose its ink as its accent. See `deriveSyntaxInks`.
  //
  // THE COST, stated rather than left implicit: `keyword` is therefore never separation-checked
  // at all, so a keyword ink that collided with `--text-body` (identifiers) would go unflagged.
  // None does today — the nearest is well clear — but the surface is unguarded, and "worst dE
  // 0.0350" is a claim about the REPELLED roles only.
  const REPELLED = new Set(['syntax-string-ink', 'syntax-number-ink']);
  const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  const failures = [];
  const unreadable = [];
  let evaluated = 0;
  for (const [key, set] of blocks) {
    const operands = [...TOKENS, ...FIXED, 'bg', 'bg-alt'];
    for (const name of operands) {
      const v = set[name];
      if (v == null) { unreadable.push(`${key} --${name} is absent from the block`); continue; }
      if (!HEX.test(String(v).trim())) unreadable.push(`${key} --${name} = ${v} is not a hex literal`);
    }
    for (const token of TOKENS) {
      const ink = set[token];
      if (!ink || !HEX.test(String(ink).trim())) continue;   // already reported above
      for (const surface of ['bg', 'bg-alt']) {
        const bg = set[surface];
        if (!bg || !HEX.test(String(bg).trim())) continue;
        evaluated += 1;
        const ratio = catContrast(ink, bg);
        if (!Number.isFinite(ratio)) { unreadable.push(`${key} --${token} vs --${surface}: contrast did not compute`); continue; }
        if (ratio < SYNTAX_INK_AA_ABSOLUTE) {
          failures.push(`${key} --${token} ${ink} on --${surface} ${bg} = ${ratio.toFixed(2)}:1, BELOW the ${SYNTAX_INK_AA_ABSOLUTE}:1 AA floor`);
        } else if (ratio < SYNTAX_INK_AA_MARGIN) {
          failures.push(
            `${key} --${token} ${ink} on --${surface} ${bg} = ${ratio.toFixed(2)}:1 — above AA but the recipe's ` +
            `margin is gone (it solves to 4.65; anything under ${SYNTAX_INK_AA_MARGIN} means MARGIN was spent or dropped)`,
          );
        }
      }
      if (!REPELLED.has(token)) continue;
      const others = [
        ...FIXED.map((f) => [`--${f}`, set[f]]),
        ...TOKENS.filter((t) => t !== token).map((t) => [`--${t}`, set[t]]),
      ];
      for (const [label, other] of others) {
        if (!other || !HEX.test(String(other).trim())) continue;
        evaluated += 1;
        const dist = oklabDistance(ink, other);
        if (!Number.isFinite(dist)) { unreadable.push(`${key} --${token} vs ${label}: distance did not compute`); continue; }
        if (dist < SYNTAX_INK_SEPARATION) {
          failures.push(
            `${key} --${token} ${ink} sits ${dist.toFixed(4)} from ${label} ${other} in OKLab — under the ` +
            `${SYNTAX_INK_SEPARATION} the repulsion pass exists to hold (it targets 0.035)`,
          );
        }
      }
    }
  }
  if (unreadable.length) {
    errors.push(
      `${unreadable.length} syntax-ink operand(s) could not be measured, so they were NOT checked: ` +
      `${unreadable.slice(0, 6).join('; ')}${unreadable.length > 6 ? `, +${unreadable.length - 6} more` : ''}. ` +
      'An unmeasurable value is an UNCHECKED value, not a passing one — this gate fails closed on purpose.',
    );
  }
  // A gate that cannot fail is also a claim. 36 blocks x 3 tokens x (2 surfaces + 4 separation
  // pairs for the two repelled roles) is well over 200 measurements.
  if (evaluated < 200) {
    errors.push(
      `checkSyntaxInkContrast made only ${evaluated} measurements across ${blocks.size} blocks — ` +
      'that is a broken scan, not a clean tree.',
    );
    return;
  }
  if (failures.length) {
    errors.push(
      `${failures.length} Studio syntax ink value(s) fail on the editor canvas: ${failures.slice(0, 8).join('; ')}` +
      `${failures.length > 8 ? `, +${failures.length - 8} more` : ''}. The tier is derived by deriveSyntaxInks ` +
      'in tools/build-docs-portal.js — fix the recipe (or the palette seed it reads) rather than the emitted ' +
      'value, which `npm run docs:landing-tokens` regenerates over.',
    );
  }
}

function run() {
  const manifests = loadAll();
  const errors = [];
  checkCssSyntax(errors);
  checkUniversalTableGuard(manifests, errors);
  checkTransformerNames(errors);
  checkLayoutOwnership(errors);
  checkComponentNames(manifests, errors);
  checkComponentCss(manifests, errors);
  checkRelatedTargets(manifests, errors);
  checkVariantDeclaration(manifests, errors);
  checkTagClustering(manifests, errors);
  checkThemeTokenParity(errors);
  checkNoSafeDefaultTokens(errors);
  checkRetiredTokenNames(errors);
  checkPackedRootReach(errors);
  checkTypographyTokens(errors);
  checkLabelVoiceFont(errors);
  checkMarginDiscipline(errors);
  checkImportantBudget(errors);
  checkReadingRole(errors);
  checkHandRolledPills(errors);
  checkTypeSizeModifiers(errors);
  checkStageInsetOwnership(errors);
  checkBackgroundLayerVars(errors);
  checkMathRendererParity(errors);
  checkSectionBoxOwnership(errors);
  checkSizeRegistryOwnership(errors);
  checkThemeIdentity(errors);
  checkPackageIdentity(errors);
  checkFinishPackages(errors);
  checkThemeRegistrationCallSites(errors);
  checkSectionCqAnchoring(errors);
  checkCascadeLayers(errors);
  checkZPlanes(errors);
  checkHexLiterals(errors);
  checkTypedGlyphs(errors);
  checkRouterBudget(errors);
  checkNoticeCopy(errors);
  checkAdaptDeclarations(manifests, errors);
  checkSolverIntentDeclared(manifests, errors);
  checkRenderNature(manifests, errors);
  checkChartKernels(manifests, errors);
  checkNativeRowReaders(manifests, errors);
  checkChartMarks(manifests, errors);
  checkGuideHandles(manifests, errors);
  checkMarkIdentity(errors);
  checkProjectionCoverage(manifests, errors);
  checkDensityCoverage(manifests, errors);
  checkDiagramScopeSelectors(errors);
  checkClassAttrReads(errors);
  checkFrontMatterReaders(errors);
  checkLineEndingBoundaries(errors);
  checkPreviewHtmlSinks(errors);
  checkRuntimeMarkupSinks(errors);
  checkSlideTextAddressReaders(errors);
  checkMediaReachIns(errors);
  checkPluginPurity(errors);
  checkPluginMigration(errors);
  checkSnapshotHtmlSinks(errors);
  checkMediaSourceCensus(errors);
  checkSecuritySpineCensus(errors);
  checkFlakyTests(errors);
  checkKeyShapedLiterals(errors);
  checkPlaywrightRetries(errors);
  checkRegexCensus(errors);
  checkPlatformSuites(errors);
  checkRunnerPins(errors);
  checkRawAptInWorkflows(errors);
  checkAptCacheWarmer(errors);
  checkOpenRouterBudget(errors);
  checkE2ESleeps(errors);
  checkVoiceSampleAssets(errors);
  checkVetrinaBoundary(errors);
  checkCadenzaBoundary(errors);
  checkTramaBoundary(errors);
  checkCalcoBoundary(errors);
  checkTavolaBoundary(errors);
  checkFuocoBoundary(errors);
  checkVedutaBoundary(errors);
  checkCennoBoundary(errors);
  checkFiloBoundary(errors);
  checkOrditoBoundary(errors);
  checkSegnoLanguagesBoundary(errors);
  checkFiloCommitPath(errors);
  checkMosaicoBoundary(errors);
  checkLastraBoundary(errors);
  checkFluidoBoundary(errors);
  checkSquadraBoundary(errors);
  checkPaginationOwners(errors);
  checkAnimaBoundary(errors);
  checkSuonoBoundary(errors);
  checkBattutaBoundary(errors);
  checkLenteBoundary(errors);
  checkSegnoBoundary(errors);
  checkAudioPlaybackBoundary(errors);
  checkSanctionedGestures(errors);
  checkManifestSchemas(errors);
  checkAjvBoundary(errors);
  checkThemeManifestCoverage(errors);
  checkThemeRoles(errors);
  checkThemeModes(errors);
  checkCatContrast(errors);
  checkSkillFreshness(errors);
  checkAgentModelPinning(errors);
  checkUseCaseManifests(errors);
  checkUseCaseValidators(errors);
  checkProviderAttributeWriters(errors);
  checkSplitOracle(manifests, errors);
  checkCommittedPdfs(errors);
  checkNulBytes(errors);
  checkChangelogFragments(errors);
  checkChangesets(errors);
  checkFollowups(errors);
  checkSpecParts(errors);
  checkVerbatimDistCopies(errors);
  checkLockfileOptionalPeers(errors);
  checkDanglingTokenReads(errors);
  checkAnimaColorVocabulary(errors);
  checkSyntaxInkContrast(errors);
  checkFontMetricsPin(errors);
  checkTextAdvancePin(errors);
  checkFallbackContracts(errors);
  checkPhantomTokenReads(errors);
  checkSyntaxSeparation(errors);
  checkMutedTierFloors(errors);
  return {
    errors,
    counts: {
      transformers: TRANSFORMERS.length,
      components: manifests.length,
      buckets: BUCKETS.length,
      palettes: listBasePalettes().length,
    },
  };
}

function main(argv) {
  const { errors, counts } = run();
  if (argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify({ ok: errors.length === 0, errors, counts }, null, 2)}\n`);
    return errors.length === 0 ? 0 : 1;
  }
  if (errors.length) {
    process.stderr.write(`ownership check FAILED — ${errors.length} collision(s):\n\n`);
    for (const e of errors) process.stderr.write(`  ✗ ${e}\n\n`);
    return 1;
  }
  process.stdout.write(
    `ownership check OK — ${counts.transformers} transformers, ${counts.components} components ` +
    `across ${counts.buckets} buckets, ${counts.palettes} palettes. No accidental collisions.\n`,
  );
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = {
  checkNoticeCopy,
  noticeCopyCensus,
  NOTICE_COPY_LIMIT,
  writesMarkIdentity,
  readCssSource,
  keyShapedLiterals,
  checkKeyShapedLiterals,
  checkSpecParts,
  specPartProblems,
  checkTavolaBoundary,
  checkFuocoBoundary,
  checkVedutaBoundary,
  checkCennoBoundary,
  checkFiloBoundary,
  checkOrditoBoundary,
  checkSegnoLanguagesBoundary,
  checkFiloCommitPath,
  SANCTIONED_UNDO_STACKS,
  checkMosaicoBoundary,
  checkLastraBoundary,
  checkFluidoBoundary,
  checkSquadraBoundary,
  checkPaginationOwners,
  SANCTIONED_PAGINATORS,
  checkReadingRole,
  checkHandRolledPills,
  handRolledPillFindings,
  pillReadsIn,
  SANCTIONED_PILL_READS,
  readingRoleCountsIn,
  readingRoleFindings,
  SANCTIONED_READING_ROLE,
  checkTypeSizeModifiers,
  typeSizeOffensesIn,
  applyTypeSizeSanctions,
  SANCTIONED_TYPE_SIZE_MODIFIERS,
  checkRelatedTargets,
  run,
  checkE2ESleeps,
  e2eSleepCensus,
  SANCTIONED_E2E_SLEEPS,
  // Theme-manifest gates + their pure helpers, exported so the suite can drive them
  // against synthetic fixtures rather than only asserting the shipped tree is clean —
  // a gate only proves something if you can watch it fail.
  // Driven against synthetic manifests by the folder-drop proof, for the reason
  // stated above: the arm that matters is the one where a chart FORGETS to declare
  // its projection, and the shipped tree can never be in that state.
  checkProjectionCoverage,
  checkManifestSchemas,
  checkAjvBoundary,
  checkUseCaseValidators,
  checkThemeManifestCoverage,
  checkThemeManifestShape,
  checkThemeRoles,
  checkThemeModes,
  themeRootScheme,
  themeArmsDiffer,
  themeActualModes,
  splitLightDark,
  listThemeManifests,
  checkPackageIdentity,
  checkFinishPackages,
  checkZPlanes,
  definedPlaneTokens,
  collectZIndexDeclarations,
  checkCommittedPdfs,
  checkNulBytes,
  findNulBytes,
  auditNulBytes,
  NUL_BINARY_EXTENSIONS,
  NUL_BINARY_FOLDERS,
  SANCTIONED_NUL_FILES,
  NUL_TEXT_EXTENSIONS,
  checkChangelogFragments,
  checkChangesets,
  checkFollowups,
  checkVerbatimDistCopies,
  verbatimCopyProblems,
  DIST_VERBATIM_COPIES,
  checkLockfileOptionalPeers,
  optionalPeerNodes,
  lockAnnotationCount,
  lockNodeName,
  OPTIONAL_PEER_LOCKFILES,
  checkFontMetricsPin,
  checkTextAdvancePin,
  checkFallbackContracts,
  ledgerContractProblems,
  fallbackHops,
  checkPhantomTokenReads,
  checkSyntaxSeparation,
  checkMutedTierFloors,
  A11Y_SYNTAX_CONDITIONS,
  SYNTAX_ROLES,
  engineDeclaredTokens,
  runtimeWrittenTokens,
  AUTHOR_SET_ENGINE_TOKENS,
  SLIDE_BOUND_DOCS_EMITTERS,
  KNOWN_CONTRACT_DROPS,
  SANCTIONED_TOKEN_CONTRACTS,
  auditPdfOwnership,
  PDF_OWNERSHIP,
  checkUniversalTableGuard,
  universalTableDenyEntries,
  universalTableClaims,
  subjectIsTableElement,
  TABLE_ELEMENTS,
  topLevelSelectors,
  splitTopLevel,
  splitCompounds,
  isScopedTo,
  classTokens,
  cssRootModifierTokens,
  transformModifierTokens,
  checkVariantDeclaration,
  checkAdaptDeclarations,
  checkSolverIntentDeclared,
  checkRenderNature,
  checkChartKernels,
  checkChartMarks,
  checkGuideHandles,
  checkMarkIdentity,
  SANCTIONED_MARK_IDENTITY,
  RENDER_NATURES,
  RENDER_BUCKETS,
  RENDER_NOTE_MIN,
  checkDensityCoverage,
  SANCTIONED_DENSITY_EXEMPT,
  checkTagClustering,
  checkRetiredTokenNames,
  checkPackedRootReach,
  rootDeclSites,
  RETIRED_TOKEN_NAMES,
  checkTypographyTokens,
  nonCanonicalFsTokens,
  offendingMargins,
  sectionBoxOffenses,
  sectionCqOffenses,
  rootOnlyAnchorOffenses,
  sectionOwnTokenLeaks,
  checkSectionCqAnchoring,
  SECTION_CQ_BUDGET,
  SANCTIONED_SECTION_CQ,
  targetsSectionElement,
  SECTION_BOX_PROPS,
  checkSectionBoxOwnership,
  checkSizeRegistryOwnership,
  checkThemeIdentity,
  checkThemeRegistrationCallSites,
  SANCTIONED_SECTION_BOXES,
  checkLabelVoiceFont,
  LABEL_VOICE_MONO_BUDGET,
  SANCTIONED_MONO_FONTS,
  monoFontFamilies,
  checkMarginDiscipline,
  checkImportantBudget,
  countImportant,
  IMPORTANT_BUDGET,
  IMPORTANT_EXEMPT,
  checkBackgroundLayerVars,
  varInMultiLayerBackground,
  SANCTIONED_BACKGROUND_LAYERS,
  checkMathRendererParity,
  katexOnlySelectors,
  LAYOUT_MARGIN_BUDGET,
  SANCTIONED_MARGINS,
  layerBlocksIn,
  checkCascadeLayers,
  LAYER_BLOCK_BUDGET,
  SANCTIONED_LAYER_BLOCKS,
  CANONICAL_LAYER_ORDER,
  LAYER_INERT_SENTINEL,
  checkClassAttrReads,
  classAttrOffenses,
  SANCTIONED_CLASS_ATTR_READS,
  checkLineEndingBoundaries,
  SANCTIONED_EOL_BOUNDARIES,
  SANCTIONED_EOL_NON_BOUNDARIES,
  EOL_FOLD_IDIOM,
  EOL_BOM_STRIP,
  EOL_WRONG_FOLD,
  checkPreviewHtmlSinks,
  checkDocumentStyleSinks,
  checkCssTreeRewrapSinks,
  checkRuntimeMarkupSinks,
  checkSlideTextAddressReaders,
  checkMediaReachIns,
  slideTextAddressCensus,
  checkSecuritySpineCensus,
  checkFlakyTests,
  checkRegexCensus,
  regexLiterals,
  regexLiteralTree,
  regexBacklog,
  regexCensusFindings,
  regexVerdictOf,
  REGEX_CENSUS_FILE,
  flakyTestHits,
  playwrightRetriesFindings,
  checkPlaywrightRetries,
  flakyTestTree,
  flakyTestFindings,
  spineCensusHits,
  spineCensusFindings,
  spineCensusTree,
  SANCTIONED_SPINE_READERS,
  SPINE_HOMES,
  checkPluginPurity,
  SANCTIONED_PURITY_HITS,
  PURITY_NAMES,
  checkPluginMigration,
  pluginMigrationCounts,
  PLUGIN_MIGRATION_BUDGET,
  studioPluginVocabulary,
  studioPluginNameCounts,
  studioNamesFindings,
  readStudioNamesBaseline,
  STUDIO_NAMES_CATALOGS,
  DOC_ASSEMBLER_MARKER,
  SANCTIONED_STYLE_SINK_EXEMPT,
  DOC_STYLE_SINK_ROOTS,
  checkSnapshotHtmlSinks,
  checkMediaSourceCensus,
  SANCTIONED_MEDIA_SOURCES,
  checkPlatformSuites,
  checkRunnerPins,
  checkRawAptInWorkflows,
  checkAptCacheWarmer,
  SANCTIONED_RAW_APT,
  SANCTIONED_SNAPSHOT_SINKS,
  SNAPSHOT_INJECT_MARKER,
  SNAPSHOT_WRITE_MARKER,
  SNAPSHOT_KEY_LITERALS,
  listSnapshotFiles,
  referencesSnapshot,
  checkOpenRouterBudget,
  SANCTIONED_OPENROUTER_SPENDERS,
  SANCTIONED_OPENROUTER_WORKFLOWS,
  checkVoiceSampleAssets,
  listSourceFiles,
  checkDanglingTokenReads,
  checkAnimaColorVocabulary,
  checkSyntaxInkContrast,
  SANCTIONED_DANGLING_TOKEN_READS,
  stripCodeComments,
  listFilesByExt,
  SANCTIONED_PREVIEW_BUILDERS,
  SANCTIONED_RUNTIME_MARKUP_SINKS,
  SANCTIONED_SLIDE_TEXT_ADDRESS_READERS,
  PREVIEW_BUILDER_MARKER,
  SANITIZE_CALL,
  STYLE_SINK_MARKER,
  SANITIZE_STYLE_CALL,
  checkHexLiterals,
  checkSplitOracle,
  LAYOUT_HEX_BUDGET,
  SANCTIONED_HEX,
  listRepoTextFiles,
  TYPED_GLYPH_BUDGET,
  decodeCssEscapes,
  SANCTIONED_GLYPH_DECKS,
  checkTypedGlyphs,
  checkNativeRowReaders,
  PRIVATE_ROW_READER_BUDGET,
  checkRouterBudget,
  routerTokenCount,
  ROUTER_FILE,
  ROUTER_TOKEN_CEILING,
  CANONICAL_FS_TOKENS,
  parseThemeTokens,
  listBasePalettes,
  CO_OWNED_LAYOUTS,
  SHARED_SELECTORS,
  REQUIRED_THEME_TOKENS,
  SINGLETON_TAGS,
  checkVetrinaBoundary,
  checkCadenzaBoundary,
  checkCalcoBoundary,
  checkAnimaBoundary,
  ANIMA_DIR,
  ANIMA_ADAPTER_DEPS,
  SUONO_SPEC_PATTERNS,
  stripJsComments,
  checkSuonoBoundary,
  checkBattutaBoundary,
  BATTUTA_DIR,
  unreadableModuleCalls,
  checkLenteBoundary,
  checkSegnoBoundary,
  checkAudioPlaybackBoundary,
  SANCTIONED_LEGACY_AUDIO,
  RAW_AUDIO_PATTERNS,
  checkSanctionedGestures,
  SANCTIONED_GESTURES,
  checkSkillFreshness,
  skillFreshnessAssertions,
  checkAgentModelPinning,
  checkUseCaseManifests,
  SANCTIONED_LEGACY_USE_CASES,
  checkProviderAttributeWriters,
  providerAttributeProblems,
  SANCTIONED_PROVIDER_ATTRIBUTE_WRITERS,
  declaredModel,
  agentCallPins,
  listWorkflowFiles,
  AGENT_MODELS,
  checkCatContrast,
  catResolve,
  catContrast,
  checkCodeRecede,
  CODE_RECEDE_FLOOR,
  checkCatInkDeclared,
  CAT_TEXT_FLOOR,
  CAT_EDGE_FLOOR,
  CAT_COLLAPSE_FLOOR,
  CAT_INK_COLLAPSE_DIST,
  catInkCollapsePairs,
  checkCatInkFallback,
  checkSyntaxContrast,
  SYNTAX_TOKENS,
  checkNoSafeDefaultTokens,
  noSafeDefaultTokens,
  fallbackOnlyTokens,
  SANCTIONED_FALLBACK_READS,
  cssRuleBlocks,
  rootScopedTokens,
  slideScopedTokens,
  isUnconditionalRoot,
  isSlideRoot,
  isExportParsedRoot,
  scopedTokens,
  ruleRanges,
  parseVarChain,
  bareVarReads,
  mermaidMapTokenReads,
  VETRINA_DIR,
  VETRINA_ADAPTER,
};
