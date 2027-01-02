/**
 * feybon-engine — CSS emitter.
 *
 * Produces the per-render stylesheet the engine hands back as `render().css`:
 * a clean, marp-baggage-free scaffold + the resolved theme. This is the P1.1
 * deliverable from engineering/decisions/2026-06-10-marp-replacement-proposal.md
 * — it REVERSE-ENGINEERS Marpit's CSS contract rather than reproducing its
 * output. We emit only the rules that are load-bearing for a fixed-page PDF and
 * we emit them CORRECTLY, so themes compose onto the scaffold without the
 * `!important` override layer marp-core's foreign defaults forced
 * (lib/integrations/markdown-it/scaffold.css). Every kept rule documents why it
 * stays; the marp-only baggage (twemoji img sizing, `marp-h1` auto-scaling,
 * the `article.feybon > section` selector prefixing + `:where()` specificity
 * zeroing, the `video::-webkit-media-controls` web hack, `scroll-snap-align`)
 * is deliberately absent.
 *
 * Marpit reference (mirrored, not vendored):
 *   @marp-team/marpit/lib/palette/scaffold.js  → the section box + pagination
 *   @marp-team/marpit/lib/postcss/printable.js → @page + @media print
 *   @marp-team/marpit/lib/theme_set.js (pack) → @import + @size resolution
 */



// The shared family→orientation classifier (lib/adaptive/families.js) — the one
// source data-orientation (here, server-side) and data-family (the runtime) both
// derive from, so they can't disagree at the old 0.9–0.95 seam. See M1 in
// 2026-06-21-reflow-as-form-capability.md.
const { orientationFor: deckOrientation, canvasScaleFor } = require('../adaptive/families');
const { stripCssComments } = require('../core/css-comments.js');
const { eachCssToken, cssStringValue, isBadUrlToken } = require('../core/css-tokens.js');
const { realImportStarts, realImportSpans } = require('./real-imports.js');

// THE size registry — the engine owns the page box (lib/core/sizes.js). Until
// 2026-08-16 this table lived in each theme's `/* @theme … */` comment and was
// regexed back out here; `parseSizes` survives for the Marp-facing artifacts,
// which still carry the directives, and for the gate that checks the stamp.
// See engineering/decisions/2026-08-16-size-registry-ownership.md.
const { sizeFor, wideFactor } = require('../core/sizes');

// The canonical CSS escape decoder (lib/core/css-scan.js — pure, fs-free, already
// in both browser bundles). `hoistImports` judges an import target by what the
// BROWSER would fetch rather than by its source bytes: `@import '\61 rdesia'` is
// `ardesia`. That file's header states the rule it comes from — detect with the
// semantics of the thing that will EXECUTE the CSS, judge with the semantics of
// the thing that will CONSUME it — and here the hoist is what hands the browser
// the bytes, so the browser's reading is the one that decides.
const { decodeCssEscapes } = require('../core/css-escapes.js');

// `@size <name> <width> <height>` as Marp writes it, inside a `/* @theme … */`
// comment block. Read only from a Marp-facing artifact now, never from source.
const SIZE_RE = /@size\s+([A-Za-z0-9:_-]+)\s+(\S+)\s+(\S+)/g;

// `@import 'feybon'` / `@import "feybon"` — the theme-name import every
// palette uses to pull in the base contract. Matched specifically so real
// `@import url(…)` font imports (e.g. the Noto Color Emoji webfont in
// feybon.css) are left untouched and hoisted separately.
//
// `\s*` (not `\s+`): a CSS minifier drops the space after `@import`, so the
// playground/export themes ship the import as `@import"feybon"`. Requiring
// whitespace silently failed to inline the base, collapsing every palette to
// scaffold-only CSS (unstyled slides in the playground / Drawing Board).
const THEME_IMPORT_RE = /@import\s*(['"])feybon\1\s*;?/g;

// Real remote imports we must keep at the top of the emitted sheet — CSS
// ignores `@import` that isn't before all other rules, so inlining the base
// theme (which carries its own font @import) requires re-hoisting these.
// `\s*` for the same minified-`@import` reason as THEME_IMPORT_RE above.
//
// Group 2 is the RAW target of the quoted branch (undefined for `url(…)`), read
// by `hoistImports` to tell a real path from a dangling theme name.
const URL_IMPORT_RE = /@import\s*(?:url\([^)]*\)|(['"])(?!feybon\1)([^'"]*)\1)[^;]*;/g;

// A bare theme NAME as an import target — deliberately the anchored form of the
// grammar `ThemeStore.resolveThemeImports` consumes (`THEME_NAME_IMPORT_RE`,
// lib/engine/themes.js:45), so what `hoistImports` drops is exactly the shape the
// resolver had its chance at and declined.
const THEME_NAME_TARGET_RE = /^[A-Za-z0-9_-]+$/;

// Longest target worth decoding. A theme name is ~30 bytes; anything longer is not
// one, so it hoists as it always did without paying for a decode. The bound is not
// cosmetic: `decodeCssEscapesMapped` builds a decoded copy AND a per-character index
// map, so an attacker-chosen multi-megabyte target cost 651 ms and 141 MB on a path
// the live preview re-runs per keystroke. `lib/core/css-scan.js` caps the same class
// of input at `MAX_IMPORT_STATEMENT` for exactly this reason; calling its decoder
// primitive directly bypassed that cap.
const MAX_NAME_TARGET = 256;

/**
 * Would a browser resolve this import target as a bare theme name?
 *
 * Judged the way the BROWSER reads it, which is three normalizations, not one:
 *
 *  - **escapes** are decoded — `'\61 rdesia'` is `ardesia`;
 *  - a **line continuation** (backslash + newline) inside a CSS string is REMOVED
 *    during tokenization (css-syntax-3 §4.3.4). `decodeCssEscapes` deliberately
 *    leaves it, and its docblock says so — true outside a string, false inside one,
 *    and inside a string is the only context this runs in;
 *  - surrounding **whitespace** is stripped when the URL is resolved.
 *
 * Getting only the first of the three is not a smaller version of the fix, it is a
 * bypass one keystroke wide: `@import 'ghost ';` — a single trailing space — was
 * hoisted to position 0 and fetched by a real Chromium as `/ghost`, the very request
 * the drop exists to prevent. Measured, alongside leading space, a tab, a line
 * continuation and a trailing `\a`.
 */
function isThemeNameTarget(raw) {
  if (raw.length > MAX_NAME_TARGET) return false;
  const unwrapped = raw.replace(/\\\r?\n/g, ''); // the browser drops these before decoding
  return THEME_NAME_TARGET_RE.test(decodeCssEscapes(unwrapped).trim());
}


/**
 * Parse every `@size` declaration out of a stylesheet's `@theme` comment.
 * Returns a Map name → { width, height }.
 *
 * NOT the render path any more — the registry is. This reads a Marp-facing
 * ARTIFACT (`dist/feybon-min.css`, the marp-kit) to verify the build stamped
 * the directives Marp needs; `tools/check-ownership.js` is its caller.
 */
function parseSizes(cssText) {
  const sizes = new Map();
  if (!cssText) return sizes;
  SIZE_RE.lastIndex = 0;
  let m;
  while ((m = SIZE_RE.exec(cssText))) {
    sizes.set(m[1], { width: m[2], height: m[3] });
  }
  return sizes;
}

/**
 * Resolve the page geometry for a render: the `size:` directive's name against
 * the registry, else the hd default.
 *
 * This used to search the stylesheets (theme first, then base) for an `@size`
 * declaration, which let a theme redefine the page box. That channel is retired
 * — the engine owns geometry, and a stylesheet that could redefine it was a
 * competing source of truth invisible to the browser-safe linter. Same names,
 * same pixels, one home.
 */
function resolveSize(sizeName) {
  return sizeFor(sizeName);
}

/**
 * The slide's own 1% in PIXELS, emitted as CSS from the geometry the engine
 * already knows — the STATIC half of the `--_sec-1cqi` contract.
 *
 * WHY THIS EXISTS AT ALL. `section { container-type: size }` cannot query itself,
 * so a `cq*` unit in one of the section's own declarations falls back to the
 * initial containing block, and a `cq*` on a stage descendant resolves against
 * the section's CONTENT box (1152px at HD) rather than the slide (1280px) the
 * token coefficients are defined against ("px / 1280 * 100 = coefficient",
 * base.tokens.css). Both are wrong, in different directions, and only one path
 * ever escaped it: the live preview, because the runtime WRITES this same stamp
 * onto every section (`patchSectionGeometry`). The export never did — so the PDF
 * rendered stage content ~11% smaller than designed, and the two disagreed about
 * which slides overflow (7 of 117 gallery slides;
 * engineering/decisions/2026-07-29-section-cq-icb-leak.md §7).
 *
 * The engine knows the answer before a byte of HTML exists — `@size` resolves to
 * a pixel box — so the value is emitted here rather than measured later. That
 * makes every path agree by construction instead of by whether a script ran:
 * the engine's own render, the PDF, the PPTX/PNG rasters, the HTML sidecar at
 * ANY window size, and the live preview. NOT export-to-Marp — `marp-bundle.js`
 * ships the pre-built `dist/feybon-min.css`, which no per-render helper can
 * reach; that path still falls back to `1cq*` unless the runtime loads. The
 * runtime stamp stays as an INLINE override, which is exactly the right
 * precedence: it only differs from this value when the box genuinely is not the
 * authored one (the `--fluid` viewer, which unpins the slide on purpose).
 *
 * Emitted for both the scoped and bare selectors because the two render paths
 * pack CSS differently (the docs engine rewrites `:root` onto
 * `article.feybon > :where(section)`; the emulator's sidecar leaves it alone).
 *
 * PX ONLY, and the check is a real one. `@size` takes any CSS length, and
 * `parseFloat('210mm')` is 210 — emitting `2.100px` for an A4 slide collapses
 * every anchored token to a quarter of its intended size (body type at 3.5px,
 * measured). A unit we cannot convert without a layout gets NO stamp: the
 * `1cq*` fallback is wrong by 11% on descendants, a wrong stamp is wrong by 4x.
 * Silence beats a wrong number.
 */
/** A bare pixel length — `1280px` or `1280`. Anything else (mm/in/pt/%/calc) is not stampable. */
function isPx(v) {
  return typeof v === 'number' ? Number.isFinite(v) : /^\s*-?[\d.]+(px)?\s*$/i.test(String(v ?? ''));
}

function geometryVarsCss(geometry) {
  if (!isPx(geometry?.width) || !isPx(geometry?.height)) return '';
  const w = parseFloat(geometry.width);
  const h = parseFloat(geometry.height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return '';
  const cqi = (w / 100).toFixed(3);
  const cqh = (h / 100).toFixed(3);
  return `/* feybon-engine — the slide's own 1%, from the @size geometry (see geometryVarsCss) */
article.feybon > section, section { --_sec-1cqi: ${cqi}px; --_sec-1cqh: ${cqh}px; }`;
}

/**
 * The engine-owned scaffold. Reverse-engineered from Marpit's, stripped to
 * load-bearing rules, emitted correctly. `width`/`height` come from `@size`.
 */
function scaffold({ width, height }) {
  return `/* feybon-engine scaffold — owned section chrome (no marp-core baggage). */

/* Slide box. @size drives the geometry; box-sizing / overflow / position are
   the fixed-page contract every layout assumes. container-type:size makes the
   section a query container so feybon.css's cqi units resolve against the
   slide (pagination at bottom:1.875cqi, watermarks, etc.).
   Scoped to \`article.feybon > section\` for geometry specificity (0,1,2): a bare
   \`section\` (0,0,1) loses the @size to the preview frame's
   \`.feybon > section { width:… }\` sizing rule (the Drawing Board / parity
   harness), collapsing the slide. The scoping is load-bearing here, not the
   marp-core baggage the rest of the scaffold drops. */
article.feybon > section {
  width: ${width};
  height: ${height};
  box-sizing: border-box;
  overflow: hidden;
  position: relative;
  container-type: size;
}

/* Pagination pseudo-element. Marpit had this pseudo inherit the section's
   bottom padding, which misplaced the page number — the sole reason
   scaffold.css needed !important. We zero the padding so the theme
   positions it cleanly; pointer-events:none keeps it non-interactive. */
article.feybon > section::after {
  content: attr(data-feybon-pagination);
  position: absolute;
  padding: 0;
  pointer-events: none;
}

/* No pagination attribute on the slide → no number rendered. */
article.feybon > section:not([data-feybon-pagination])::after {
  display: none;
}

/* PDF page geometry + print fidelity. @page sizes the sheet to the slide and
   zeroes margins. The print block forces one slide per page and exact color
   reproduction (headless Chromium otherwise re-quantizes backgrounds in print,
   washing out palette fills). */
@page {
  size: ${width} ${height};
  margin: 0;
}

@media print {
  html,
  body {
    margin: 0;
  }

  article.feybon > section {
    page-break-before: always;
    break-before: page;
  }

  article.feybon > section,
  article.feybon > section * {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
}`;
}

/**
 * Hoist real `@import url(…)`/quoted-path imports to the top of `css` so they
 * survive the spec rule that `@import` must precede all other rules. Order
 * among them is preserved; duplicates are collapsed.
 *
 * ── A DANGLING THEME NAME IS DROPPED, NOT HOISTED ───────────────────────────
 *
 * Every import this sees has already been offered to the theme registry:
 * `ThemeStore.resolveThemeImports` inlines each theme-name import it can resolve,
 * and `composeCss` inlines `@import 'feybon'` itself. Both leave what they cannot
 * resolve IN PLACE — an unknown name, or a cycle already inlined once.
 *
 * Mid-sheet that residue is inert, because CSS ignores an `@import` that is not
 * before all other rules. Hoisting it to position 0 is what makes it live: the
 * browser resolves a bare name as a RELATIVE URL and fetches it. So the hoist
 * converted a dead reference into a network request, in a frame that holds the
 * user's BYOK key (HARD RULE #24) — and it did so for a name the registry had
 * already declined. Measured before this fix: a theme carrying
 * `@import 'ghost-theme';` composed to a sheet whose first line was that import.
 *
 * The judgment runs on the DECODED target, because the browser decodes: the
 * engine's resolver matches raw bytes and case-sensitively, so `@import
 * '\61 rdesia'` survives resolution and then names the registered theme `ardesia`
 * to whoever fetches it. Reading it the resolver's way here would re-open exactly
 * the hole `lib/palette/gate.js` closed on the Studio path.
 *
 * SCOPE, deliberately narrow. This drops a dangling NAME; it does not judge a real
 * URL. `@import url(…)` and a quoted path or absolute URL still hoist exactly as
 * before, because a theme author may legitimately want one and the engine is not
 * the security boundary for it — `lib/palette/gate.js` is, and it rejects both
 * outright for hand-edited theme CSS.
 */
function hoistImports(css) {
  const hoisted = new Set();
  return withImports(hoisted, takeImports(css, hoisted));
}

/** `css` without its `@import` rules: each real URL one is added to `hoisted`, and a dangling theme name is dropped. */
function takeImports(css, hoisted) {
  // Only a real `@import` rule hoists (Segno P5c): one inside a string or a url is text. The pattern is tried AT each real
  // rule's start, so a rejected look-alike earlier cannot run its `[^;]*;` over a real rule after it and hide it (the
  // #3746 red team). A sheet the pattern never matches needs no tokenizer pass.
  URL_IMPORT_RE.lastIndex = 0;
  if (!URL_IMPORT_RE.test(css)) return css;
  const sticky = new RegExp(URL_IMPORT_RE.source, 'y');
  let body = '';
  let at = 0;
  const spans = realImportSpans(css);
  for (const start of [...spans.keys()].sort((a, b) => a - b)) {
    if (start < at) continue;
    sticky.lastIndex = start;
    const m = sticky.exec(css);
    if (!m || spans.get(start) === null) continue;
    // The pattern classifies the rule; the tokenizer says where it ends. The pattern's `[^;]*;` stopped at a `;` inside a
    // string (`supports(content:";")`), and the hoisted half opened a string that swallowed the rules after it.
    const target = m[2];
    const end = spans.get(start);
    body += css.slice(at, start);
    // `target` is undefined for the `url(…)` branch — those always hoist.
    if (target === undefined || !isThemeNameTarget(target)) hoisted.add(css.slice(start, end).trim());
    at = end;
  }
  return body + css.slice(at);
}

const withImports = (hoisted, body) => (hoisted.size ? `${[...hoisted].join('\n')}\n${body}` : body);

/**
 * Strip CSS block comments. Run only AFTER `@theme` parsing (ThemeStore reads
 * the theme NAME out of that comment) — for the rule body, leftover comments would (a) let an
 * `@import 'feybon'` that a theme mentions in PROSE double-inline the base and
 * (b) feed the `:root` selector rewrite false matches.
 */
//
// QUOTE-AWARE (`stripCssComments`). The regex this replaced read a `/*` inside a string as a
// comment opener and deleted up to the next `*/` elsewhere in the sheet, leaving an unterminated
// string that swallowed the rest: a layout sheet carrying `content: "/*"` lost every palette
// token and the slide geometry. Byte-identical on `dist/feybon.css` and every shipped theme.
function stripComments(css) {
  return stripCssComments(css);
}

// The base as `composeCss` writes it into a theme with broken CSS: the same 1.5 MB on every edit of that theme.
let strippedBase = { css: '', out: '' };
function stripBase(css) {
  if (strippedBase.css !== css) strippedBase = { css, out: stripComments(css) };
  return strippedBase.out;
}

// ── Marpit theme-pack, mirrored ────────────────────────────────────────────
// The clean P1.1 emitter approximated Marpit's pack with a single flat-regex
// `:root → :where(section)` rewrite and DROPPED the rest of the pipeline as
// "baggage". Two of the dropped steps are load-bearing in ways invisible to the
// headless-Chromium gates (they only surface on mobile WebKit), so we now mirror
// Marpit's actual per-selector pipeline (theme_set.js pack order) faithfully:
//
//   1. rootReplace            `:root` → `section:feybon-root`     (postcss/root/replace.js)
//   2. prepend                scope each selector under the slide (postcss/pseudo_selector/prepend.js)
//   3. pseudoSelectorReplace  `:feybon-container`→`article.feybon`,
//                             `:feybon-slide`→`section`           (postcss/pseudo_selector/replace.js)
//   4. increasingSpecificity  `section:feybon-root` →
//                             `:where(section):not([\20 root])`   (postcss/root/increasing_specificity.js)
//
// Step 4's `:not([\20 root])` guard (an attribute that can never match — HTML
// forbids U+0020 SPACE in attribute names) restores the (0,1,0) specificity the
// `:root` pseudo-class carried, so feybon.css's real cqi tokens (declared on
// `:root`) still WIN over its `:where(:root)` fallbacks. The old bare
// `:where(section)` (0,0,0) tied them on source order — the "collapsed cqi on
// mobile WebKit" half of the shelving bug. Step 2 scopes `body { counter-reset }`
// to the dead `article.feybon > section body`, so the divider/closing counters fall
// back to the *implicit* root reset exactly as marp does — the "dropped counters"
// half. (Marpit auto-scaling / font_size / rem are still skipped: unused here.)

// Selector-list splitting + leading-`:is()` distribution live in the shared
// kernel (lib/core/leading-is.js) — the Export-to-Marp bundle needs the SAME
// distribution applied to the stylesheet it ships, because marp-core has no such
// step and cannot be patched. HARD RULE #1: one rule, one home.
const { splitSelectorList, leadingIsArms } = require('../core/leading-is');
const { widenForPanes, reachesPane } = require('../core/pane-css');

// A selector that LEADS with `:where(section…)` NAMES THE SLIDE: `:where(section.finish) .panel` means
// "a `.panel` inside a `section.finish`", written with a zero-weight filter so any rule can beat it.
// The pack only treated a literal leading `section` (or a distributed `:is()`) as the slide, so it
// scoped this as a slide DESCENDANT, `article.feybon > section :where(section.finish) .panel`, a
// slide inside a slide that matches nothing in the preview while the CLI's sheet applies it
// (#2705 found two in the engine; they were rewritten at the source). True when the leading
// `:where()` closes and EVERY arm is ONE compound that starts with `section` and does not mention
// `:root`. A mixed list (`:where(section.a, .b)`) is ambiguous and stays dead on purpose; the
// css-scope guard flags it. An arm with a combinator inside it (`:where(section .wrap) .d`) filters on
// a DESCENDANT of a section, not on the slide, and keeps scoping as a descendant, which works.
// `:where(:root)` never takes this path: it is a document default, not a slide (see packSelector).
function leadingWhereNamesSlide(sel) {
  if (!sel.startsWith(':where(')) return false;
  let depth = 0;
  let quote = '';
  let end = -1;
  for (let i = 6; i < sel.length; i++) {
    const c = sel[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '\\') i++;
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) {
      end = i;
      break;
    }
  }
  if (end < 0) return false;
  const arms = splitSelectorList(sel.slice(7, end));
  // `section\.a` is an element named `section.a`, and `section|a` is `a` in a namespace: neither is a `section`.
  return arms.length > 0 && arms.every((a) => /^section(?![\w\\|-])/.test(a.trim()) && !/:root\b/.test(a) && isOneCompound(a.trim()));
}

// True when `sel` has no combinator (space, `>`, `+`, `~`) outside parentheses, brackets and strings:
// `section.a:not(.b .c)` is one compound, `section .wrap` is two. A `:where(section .wrap) .d` rule
// filters on a descendant of a section, not on the slide, so it must keep scoping as a descendant.
function isOneCompound(sel) {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === '\\') i++;
    else if (depth === 0 && /[\s>+~]/.test(c)) return false;
  }
  return true;
}

// Apply Marpit's 4-step pipeline to a single selector. Order matters: rootReplace
// plants the `:feybon-root` marker BEFORE prepend (so a `:root`-derived selector
// is treated as section-leading), and increasingSpecificity resolves the marker
// LAST (after the pseudo elements are concrete).
// A LEADING `:is(a, b, …)` forgiving list must be DISTRIBUTED before scoping, so
// each arm scopes by its OWN leftmost combinator: a `section.x` arm IS the slide
// (→ `article.feybon > section.x`), a `figure.y` arm is a slide DESCENDANT (→
// `article.feybon > section figure.y`). Marpit's prepend (step 2 below) only treats a
// LITERAL leading `section` as slide-targeting, so `:is(section.map, figure.chart-frame)
// .map-region` was scoped as a slide *descendant* (`article.feybon > section :is(section.map,
// …)`) — which can never match the map slide (`section.map` IS the slide, not inside it).
// The rule then never applies, `--map-base` is never defined, and every map/quadrant/radar
// fill that reads it falls to SVG's black initial value. This `:is(section.<comp>,
// figure.chart-frame)` shape is the Read·Article re-host broadening, unique to Feybon's
// chart CSS (a Marpit deck never writes it), so Marpit's port didn't cover it. Distributing
// is specificity-safe here: both arms are (0,1,1). Only a LEADING `:is()` needs this — a
// mid-selector `:is()` is already a descendant and scopes correctly.
//
// FLAT (`flat: true`) — for a document that lays its slides out flat and shows slide
// content OUTSIDE them: the exported player, whose Read · Article view lifts every chart's
// figure out of its slide. Each arm the pack SCOPED to the slide (a descendant it prefixed,
// a `:root` it moved onto the slide) is emitted TWICE — packed, then as written, which is
// the CLI's unpacked shape. Inside a slide the packed arm still matches and still outranks
// the original; outside one, the original arm is the only one that can match, and it matches
// what the CLI's copy of the rule matches. ONE shape can match more inside a slide: an arm
// whose leading filter matches the SECTION itself, `:where([data-family="tall"]) figure.kanban
// …` (the stamp is on the section, so the packed `section :where(…)` form never matched). Every
// such arm in feybon.css is headed by a re-host figure (`figure.<chart>`), and no slide emits
// one (measured on a portrait deck: 0), so no slide paints differently. Why the pack
// has to do this rather than a later un-scoping pass: a packed `section h2` cannot be told
// apart from a rule written `section h2`, and feybon.css writes 637 of those. Only here is
// it still known which prefix the pack added.
function packSelector(rawSelector, flat = false) {
  const ws = rawSelector.match(/^\s*/)[0]; // preserve leading whitespace for tidy output
  let sel = rawSelector.trim();
  // 0. Distribute a leading `:is(…)` so each arm scopes by its own combinator.
  const li = leadingIsArms(sel);
  if (li) return ws + li.arms.map((arm) => packSelector(arm.trim() + li.rest, flat).trim()).join(', ');
  const written = sel;
  // A leading `:where(section…)` names the slide (see `leadingWhereNamesSlide`). Emit the SLIDE arm AND
  // the descendant arm this shape always packed to, so the result matches everything the old one did
  // (a raw `<section>` an author nests in a slide still matches) and now the slide too. FLAT adds the
  // as-written arm, as it does for any re-scoped arm: the unwrap of `:where(section) > .x` would
  // otherwise lose the children of a nested section in the export.
  if (leadingWhereNamesSlide(sel)) {
    const arms = [`article.feybon > ${written}`, `article.feybon > section ${written}`];
    return ws + (flat ? [...arms, written] : arms).join(', ');
  }
  // A theme's `:where(:root) { color-scheme: … }` falls through to the dead `section :where(…)` form
  // on PURPOSE. It is a document default (on `<html>` in the CLI, inherited by every slide); the
  // preview frame's `<html>` is the host's, and moving the rule onto the slide would stop the slide
  // inheriting a forced dark mode. Sanctioned in test/unit/engine/css-scope.test.js.
  // 1. rootReplace — Marpit's exact regex + `:feybon-root` pseudoClass marker.
  sel = sel.replace(/(^|[\s>+~(])(?:section)?:root\b/g, (_m, lead) => `${lead}section:feybon-root`);
  // 2. prepend — Marpit's pseudoSelectorPrepend, verbatim branches.
  if (/^section(?![\w-])/.test(sel)) sel = `:feybon-container > :feybon-slide${sel.slice(7)}`;
  else if (!sel.startsWith(':feybon-container')) sel = `:feybon-container > :feybon-slide ${sel}`;
  // 3. pseudoSelectorReplace — concrete container (`article.feybon`) + slide (`section`).
  sel = sel.replace(/:feybon-container(?![\w-])/g, 'article.feybon').replace(/:feybon-slide(?![\w-])/g, 'section');
  // 4. increasingSpecificity — restore `:root`'s (0,1,0) via the never-matching guard.
  sel = sel.replace(/\b(?:section)?:feybon-root\b/g, ':where(section):not([\\20 root])');
  // FLAT: a slide-leading arm packs to `article.feybon > <itself>`, which a flat document
  // strips back to exactly what was written, so only an arm the pack actually re-scoped
  // gets its written form added.
  if (flat && sel !== `article.feybon > ${written}`) return `${ws}${sel}, ${written}`;
  return ws + sel;
}

// Mirror Marpit's pagination plugin (postcss/pagination.js): on a slide-own
// `section…::after`, every `content` declaration that ISN'T the pagination
// attribute is commented out, so a theme's `::after { content: … }` can't clobber
// the page number the engine injects via `attr(data-feybon-pagination)` (the
// Feybon-namespaced counterpart of Marpit's own `data-marpit-pagination`). Matched
// PRE-prepend (selectors are still `section…`), exactly like Marpit. This is why
// `silent`'s `content: none` is inert here — the engine must agree or it diverges
// from baseline.
//
// THE MASK IS A SELECTOR-SHAPE RULE, and the shape is narrow on purpose: only a
// SLIDE-OWN `::after`. A descendant's pseudo (`section.x h2::after`) carries a space,
// so the regex cannot reach it and its `content` is left alone — which is exactly how
// a modifier that needs generated content on a bookend gets it. The `numbered` bookend
// stamp used to sit on the slide-own pseudo and was silently stripped here, so it drew
// in the unpacked emulator/CLI export and drew nothing in every browser host; it now
// rides the heading (`base.modifiers.css`). Do not widen this to exempt a selector:
// the exemption IS the descendant combinator.
//
// AND WIDENING IT WOULD NOT HELP ANYWAY, because we are not the only one running this
// mask. marp-core runs Marpit's own `postcss/pagination.js` over `feybon.css` when it
// is loaded as a Marp theme — the marp-vscode preview pane, the marp-kit, the
// Export-to-Marp bundle — and its selector test is the same shape this regex mirrors.
// Marp then minifies, so its output does not even carry the commented-out declaration:
// the rule is simply gone. Anything that must generate content on a bookend has to
// avoid the slide-own `::after` at the SOURCE, not by an exemption here.
const PAGINATION_AFTER_RE = /^section(?![\w-])[^\s>+~]*::?after$/;
function isPaginationTarget(selectorPart) {
  return splitSelectorList(selectorPart).some((s) => PAGINATION_AFTER_RE.test(s.replace(/\[.*?\]/g, '').trim()));
}
function maskNonPaginationContent(block) {
  return block.replace(/content\s*:\s*([^;}]*)(;?)/gi, (m, value) =>
    /attr\(\s*data-feybon-pagination/.test(value) ? m : `/* content: ${value.trim()}; */`
  );
}

// Walk every STYLE rule's selector list and pack it, leaving `@keyframes` frames
// (percentage/from/to selectors) and at-rule preludes untouched — exactly the
// rules Marpit's `walkRules` + the keyframes guard cover. A `paginationTarget`
// stack (one flag per open brace) carries the pre-prepend `section…::after` match
// down to the declaration block, where the content mask runs. Brace-depth tracking
// is enough for the flat (non-CSS-nested) theme sheets we emit.
function packTheme(css, { flat = false } = {}) {
  let out = '';
  let keyframeDepth = -1; // brace depth at which an open @keyframes lives, else -1
  let seg = 0; // start index of the current prelude / declaration run
  const paginationStack = [];
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      // A prelude may carry leading `;`-terminated statements (e.g. a hoisted
      // `@import url(…);`) ahead of the real selector — emit those verbatim and
      // pack only the trailing selector list.
      const prelude = css.slice(seg, i);
      const semi = prelude.lastIndexOf(';');
      const lead = semi >= 0 ? prelude.slice(0, semi + 1) : '';
      const selectorPart = semi >= 0 ? prelude.slice(semi + 1) : prelude;
      const trimmed = selectorPart.trim();
      let paginationTarget = false;
      out += lead;
      if (trimmed.startsWith('@')) {
        out += selectorPart;
        if (keyframeDepth < 0 && /^@(?:-\w+-)?keyframes\b/.test(trimmed)) keyframeDepth = paginationStack.length;
      } else if (keyframeDepth >= 0) {
        out += selectorPart; // inside @keyframes — frame selectors are not theme selectors
      } else {
        paginationTarget = isPaginationTarget(selectorPart);
        out += splitSelectorList(selectorPart).map((part) => packSelector(part, flat)).join(',');
      }
      paginationStack.push(paginationTarget);
      out += '{';
      seg = i + 1;
    } else if (ch === '}') {
      const block = css.slice(seg, i); // declarations or whitespace between rules
      out += paginationStack.pop() ? maskNonPaginationContent(block) : block;
      out += '}';
      if (keyframeDepth >= 0 && paginationStack.length === keyframeDepth) keyframeDepth = -1;
      seg = i + 1;
    }
  }
  return out + css.slice(seg);
}

// `panes` for a sheet that must fit panes of any layout, so it does not depend on which ones a slide holds.
const EVERY_PANE = '*';

/**
 * The base sheet as it stands in a composed sheet: comments out, a `fey-pane` twin beside every rule arm that reaches a
 * pane (`panes`, below), and every selector scoped to the slide. It depends on nothing about the palette or the size, and it is
 * nearly all of the work of composing a sheet (about 120 ms of it on dist/feybon.css, against under 1 ms for a palette).
 * So it is packed once: here for a base registered at run time, and by the docs build for the preview
 * (`preparePackedBase` in docs/src/lib/theme-font-urls.mjs).
 *
 *   flat, panes, paneLayouts   as `composeCss` takes them
 */
function packBase(baseCss, opts = {}) {
  return packPart(stripComments(baseCss), opts);
}

const packPart = (css, { flat, panes, paneLayouts }) =>
  packTheme(panes === EVERY_PANE || panes?.length ? widenForPanes(css, panes === EVERY_PANE ? null : panes, paneLayouts) : css, { flat });

// What `packSelector` puts before a slide.
const PACKED_SLIDE = 'article.feybon > ';

/**
 * The pane base (`packBase` with `EVERY_PANE`) made from the plain one, for a page that holds the plain one: it then downloads
 * nothing for its first pane, online or offline. Every rule of the pane base is a rule of the plain one with twins added. Same
 * rules in the same order; a twin may stand elsewhere in its own selector list, which means the same.
 *
 * It holds for our base, whose rules name the slide (`section.kpi > p`). A packed arm does not say whether `section ` was
 * written or added by `packSelector`, so a base with a bare `.cell-stage > p` would gain a twin here that `packBase` does not
 * write. test/unit/engine/packed-base.test.js holds the two alike on dist/feybon.css, and fails on such a rule.
 * It takes about 50 ms on a desktop, once a session.
 */
function addPaneTwins(packed) {
  const twinned = (part) => {
    const sel = part.trim();
    if (!sel.startsWith(PACKED_SLIDE)) return part;
    const arm = sel.slice(PACKED_SLIDE.length);
    if (arm.startsWith('section fey-pane') || !reachesPane(arm)) return part;
    return `${part}, ${PACKED_SLIDE}section fey-pane${arm.slice('section'.length)}`;
  };
  let out = '';
  let seg = 0;
  // `packTheme` read every brace as one, and the last `;` before it as the end of a statement ahead of the rule. So does this.
  for (let open = packed.indexOf('{'); open >= 0; open = packed.indexOf('{', seg)) {
    const run = packed.slice(seg, open);
    const from = Math.max(run.lastIndexOf('}'), run.lastIndexOf(';')) + 1;
    const list = run.slice(from);
    out += `${run.slice(0, from)}${list.includes(PACKED_SLIDE) ? splitSelectorList(list).map(twinned).join(',') : list}{`;
    seg = open + 1;
  }
  return out + packed.slice(seg);
}

// The last few packed bases, newest last: one page needs the scoped sheet, the flat one, and those of the pane sets it is
// showing. Keyed on the base's own text, so a base registered again under the same name is a new entry.
const PACKED_BASES_KEPT = 4;
const packedBases = [];
function packedBaseFor(css, { flat = false, panes = null, paneLayouts = null } = {}) {
  const opts = { flat, panes, paneLayouts };
  const variant = JSON.stringify(opts);
  const at = packedBases.findIndex((e) => e.variant === variant && e.css === css);
  const entry = at >= 0 ? packedBases.splice(at, 1)[0] : { css, variant, packed: packBase(css, opts) };
  packedBases.push(entry);
  if (packedBases.length > PACKED_BASES_KEPT) packedBases.shift();
  return entry.packed;
}

const holdsBrace = (text) => text.includes('{') || text.includes('}');
const CLOSER = { '{': '}', '(': ')', '[': ']', function: ')' };

/**
 * Is `css` a run of finished statements: every rule closed, every at-rule ended, nothing left open? Only then does the text after
 * it read the same whether or not `css` stood before it, so only then can the two be packed apart. A saved theme may be anything
 * a person typed: a missing brace, a string or url never closed, a half-pasted rule. Strict on purpose: a brace inside a string or a
 * url says no as well, because `packTheme` counts braces as characters; so does a `;` inside one that a `{` follows, where
 * `packTheme` looks for the last `;`.
 */
function isClosedCss(css) {
  const open = [];
  let closed = true;
  let semiInText = false; // a `;` inside a string or a url, with no real one after it yet
  let statement = ''; // what the statement at the top level began with: '' (none yet), 'at' or 'rule'
  eachCssToken(css, (type, from, to) => {
    if (!closed || type === 'ws') return;
    if (type === '{' && semiInText) closed = false;
    if (type === ';' || type === '}') semiInText = false;
    else if (type === 'string' || type === 'url') semiInText ||= css.slice(from, to).includes(';');
    if (type === '}' || type === ')' || type === ']') {
      closed = open.pop() === type;
      if (type === '}' && !open.length) statement = '';
      return;
    }
    if (type === ';' && !open.length) {
      closed = statement === 'at';
      statement = '';
      return;
    }
    if (type === '{' && !statement) closed = false;
    statement ||= type === 'at' ? 'at' : 'rule';
    if (CLOSER[type]) open.push(CLOSER[type]);
    else if (holdsBrace(css.slice(from, to))) closed = false;
    else if (type === 'string') closed = cssStringValue(css, from, to).closed;
    else if (type === 'url') closed = css[to - 1] === ')' && !isBadUrlToken(css, from, to);
  });
  return closed && !open.length && !statement;
}

/** `themeText` (comments out) cut at each real import `importRe` finds. Only a real import rule counts: one inside a string spliced the
 *  whole base into it (Segno P5c). */
function cutAtImports(themeText, importRe) {
  const realBase = realImportStarts(themeText);
  const parts = [];
  let at = 0;
  for (const m of themeText.matchAll(importRe)) {
    if (!realBase.has(m.index)) continue;
    parts.push(themeText.slice(at, m.index));
    at = m.index + m[0].length;
  }
  return [...parts, themeText.slice(at)];
}

/**
 * Compose the per-render stylesheet.
 *
 *   themeCss        the selected palette's stylesheet (carries `@import
 *                   'feybon'` + token overrides)
 *   baseFeybonCss   the registered `feybon` base theme (dist/feybon.css)
 *   packedBase      that base already through `packBase`, when the caller has it. `baseFeybonCss` is then read only for a theme
 *                   that does not pack apart (`packsApart`, ./themes.js)
 *   sizeName        the deck's `size:` directive value, if any — a name in the
 *                   engine's size registry (lib/core/sizes.js)
 *   flat            pack for a FLAT document (the exported player) — every arm the
 *                   pack re-scopes also ships as written; see `packSelector`
 *   panes           the classes the deck's panes carry (lib/core/pane-css.js `paneClasses`), or `EVERY_PANE`. A deck with
 *                   PANES gets a `fey-pane` twin beside every rule arm that reaches a pane's body, before the pack scopes
 *                   them. Every other deck composes the plain sheet.
 *   paneLayouts     the layouts of those panes (`paneLayouts`), for a rule keyed to one the engine does not ship
 *
 * Output order = cascade order: scaffold first (so the theme overrides it at
 * equal specificity), then the theme with `@import 'feybon'` inlined and run
 * through the mirrored Marpit pack (`:root` relocation + slide scoping).
 */
function composeCss({ themeCss = '', baseFeybonCss = '', packedBase = null, sizeName, flat = false, panes = null, paneLayouts = null } = {}) {
  const geometry = resolveSize(sizeName);
  const opts = { flat, panes, paneLayouts };
  // Comments come out first, so a prose `@import 'feybon'` cannot inline a second base.
  const cut = cutAtImports(stripComments(themeCss), THEME_IMPORT_RE);
  // The pack rewrites one rule at a time, so the theme's text on each side of its `@import 'feybon'` is packed on its own and
  // the packed base goes between: the same bytes as packing the whole. That holds for text made of finished statements. Any
  // other text runs on into the base or the rules after it, so it is packed with the base written in where the import stood. A
  // caller that holds only the packed base has nothing to write in, and packs it apart.
  const apart = cut.every(isClosedCss) || (packedBase !== null && !baseFeybonCss);
  const theme = apart
    ? cut.flatMap((part, i) => (i ? [packedBase ?? packedBaseFor(baseFeybonCss, opts), packPart(part, opts)] : [packPart(part, opts)]))
    : [packPart(cut.join(stripBase(baseFeybonCss)), opts)];
  // Orientation CSS LAST so its deck-wide `section { --canvas-scale; … }` wins
  // source-order over the base token defaults (it carries no extra specificity).
  // The geometry stamp goes AFTER the packed theme: the theme's own `:root` block
  // is packed onto the section, so an earlier stamp would be overridden by a
  // theme that (re)declares the token. Nothing does today; ordering it last makes
  // that impossible rather than lucky.
  // A preview keeps several of these sheets, about 1.9 million characters each. One character outside Latin-1 makes the browser
  // store the whole sheet at two bytes a character, and the only ones are the dashes in our own comments: so a sheet composed
  // from a packed base, which no export is, goes without them.
  const own = packedBase === null ? (css) => css : stripComments;
  const parts = [own(`${scaffold(geometry)}\n\n`), ...theme, own(`\n\n${geometryVarsCss(geometry)}\n\n${orientationCss(geometry)}`)];
  if (!apart) return hoistImports(parts.join(''));
  // Taken from each part, so a theme's web-font import does not send the tokenizer over the whole base.
  const hoisted = new Set();
  const body = parts.map((part) => takeImports(part, hoisted)).join('');
  return withImports(hoisted, body);
}

/**
 * Orientation model for a resolved `@size` geometry — the SHARED source of truth
 * for both render paths (the engine — which the emulator CLI renders on — and
 * lib/runtime's browser route). Both derive orientation from the
 * SAME width/height so a `size: story` deck looks identical everywhere.
 *
 * Returns `{ name, scale }`:
 *   - name  'landscape' (aspect > 1.05) · 'square' (0.9 < aspect ≤ 1.05) ·
 *           'portrait' (≤ 0.9), from lib/adaptive/families.js BOUNDARIES
 *   - scale the `--canvas-scale` magnitude multiplier folded into every --fs-
 *           and --sp- token (base.tokens.css). Landscape is exactly 1, so the
 *           landscape render is byte-identical. Portrait/square boost type +
 *           spacing so the deck reads at phone distance and fills the taller
 *           frame; the boost composes multiplicatively with the author's
 *           --fs-scale (scale-l/xl).
 *
 * Portrait scale RAMPS with how tall the canvas is — `1.75 + (1 - aspect) * 1.0`,
 * capped at 2.4 — so 4:5 (≈1.95) reads large while 9:16 (≈2.19) and the very tall
 * 9:19.5 mobile (≈2.29) push type bigger still to fill the frame instead of
 * floating in a thin centered band. (These are deliberately punchy: social/mobile
 * is viewed on a phone at arm's length, and the decks carry little text per
 * slide.) Square is a flat 1.65. Tuned up over review rounds against the social
 * demo decks (engineering/decisions/2026-06-16-social-mobile-portrait-sizes.md).
 */
function orientationFor({ width, height }) {
  const w = parseFloat(width);
  const h = parseFloat(height);
  const aspect = Number.isFinite(w) && Number.isFinite(h) && h > 0 ? w / h : 16 / 9;
  // Name derived from the shared family classifier (lib/adaptive/families.js) so
  // data-orientation and data-family share ONE boundary set (square = 0.9–1.05).
  // The `scale` ramp is unchanged. See 2026-06-21-reflow-as-form-capability.md (M1).
  const name = deckOrientation(aspect);
  return { name, scale: canvasScaleFor(aspect) };
}

/**
 * The deck-wide orientation CSS for a geometry. Empty for landscape (zero
 * footprint, byte-identical render). For portrait/square it sets the
 * `--canvas-scale` token deck-wide and vertically centers the DEFAULT
 * flex-column section so title/statement/prose/list/agenda/quote layouts fill
 * the frame instead of clinging to the top. Specificity is a bare `section`
 * (0,0,1): a layout that sets its own `justify-content`
 * (`section.kpi`, `section.split`, …) is (0,1,1) and still wins — so this only
 * reflows the layouts that were relying on the default. */
function orientationCss(geometry) {
  const { name, scale } = orientationFor(geometry);
  if (name === 'landscape') {
    // WIDER THAN 16:9 (the 19.5:9 phone-landscape canvas). Every size in the system is drawn in
    // the slide's 1% (`--_sec-1cqi`): the 12 type tokens, the spacing scale, and ~100 direct uses
    // (the slide's own padding among them). On a wider canvas that unit grows with the width while
    // the height does not, and a dense slide runs out of room. So here the unit is the 1% of a
    // 16:9 canvas of THIS height: everything lands on its HD pixels, and the extra width is room.
    // The physical stamp from geometryVarsCss stays first in the sheet (resolveCanvas reads it back
    // as the canvas); this later rule outranks it on the section. Nothing for 16:9 or narrower, so
    // those renders are byte-identical. The runtime stamps the same unit (patchSectionGeometry).
    const f = wideFactor(geometry.width, geometry.height);
    if (f === 1) return '';
    const unit = ((parseFloat(geometry.width) * f) / 100).toFixed(3);
    // THE CONTENT BOX. What a unit cannot reach is content sized by its box's WIDTH: a chart SVG
    // that keeps its aspect grows taller in a wider box, and a raw `cqi` follows the container.
    // So `--_wide-gutter` is half the extra width, and the slide's own insets add it: the section's
    // inline padding (base.elements.css), a Form's `--frame-x` (stage.css), the edge chrome's
    // `--frame-inset-x` (base.tokens.css) and the divider's padding. The content box and its chrome
    // are HD's, centered; the backgrounds run the full width; a full-bleed media frame (`--frame-x:
    // 0`) and a split panel keep their edges. Unset (0) on every other canvas.
    const gutter = ((parseFloat(geometry.width) * (1 - f)) / 2).toFixed(1);
    return `/* feybon-engine — wide landscape: the design unit and content box of a 16:9 canvas at this height */
article.feybon > section, section:not([\\20 root]) { --_sec-1cqi: ${unit}px; --_wide-gutter: ${gutter}px; }`;
  }
  // Safe-area bands (px, from the geometry) for the opt-in `safe` modifier — the
  // top profile row and the bottom caption + action rail that vertical-video
  // feeds overlay on a vertical post. Emitted deck-wide as tokens; only the `.safe`
  // class consumes them, so this stays zero-cost for non-safe decks. Proportional
  // to HEIGHT (the section is an inline-size container, so cqh can't express it).
  const h = parseFloat(geometry.height);
  const safe = Number.isFinite(h)
    ? ` --safe-top: ${Math.round(h * 0.12)}px; --safe-bottom: ${Math.round(h * 0.2)}px;`
    : '';
  // The per-geometry "design params" block (the agreed model: this is the ONE
  // place sizes are enumerated; the orientation-bucket CSS consumes these). Beyond
  // the global type magnitude (--canvas-scale), portrait/square want the HERO
  // elements punchier than a uniform bump — `--stat-emphasis` multiplies the
  // stat/kpi number on top of --canvas-scale so a stats slide commands the frame.
  const statEmphasis = name === 'square' ? 1.3 : 1.45;
  return `/* feybon-engine — ${name} orientation (social/mobile @size) */
section { --canvas-scale: ${scale}; --stat-emphasis: ${statEmphasis}; justify-content: center;${safe} }`;
}

// `isPaginationTarget` is exported for the unit suite ONLY. The mask's whole behavior is a
// SELECTOR-SHAPE test, and a rule that trips it loses its `content` declaration silently —
// there is no error, no warning, and the picture only changes on the packed path. The
// pagination Tile's retirement rule (lib/forms/cell/stage/stage.css) is one wrong keystroke
// away from being a target, so its test asks this predicate directly rather than re-deriving
// the regex and pinning a copy of it (#2206).
module.exports = { composeCss, cutAtImports, isClosedCss, stripComments, packBase, addPaneTwins, packedBaseFor, EVERY_PANE, scaffold, parseSizes, resolveSize, hoistImports, packTheme, orientationFor, orientationCss, geometryVarsCss, isPaginationTarget };
