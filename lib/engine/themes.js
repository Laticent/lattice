/**
 * feybon-engine — theme store.
 *
 * Marp registers palettes via `marp.themeSet.add(cssText)`, keyed by the
 * `@theme <name>` directive in each stylesheet, and resolves `@import 'feybon'`
 * + `@size` when it emits the per-render `css`. The store keys stored CSS by
 * `@theme` name; `cssFor(name)` returns the per-render stylesheet.
 *
 * P1.1 (done): `cssFor` composes the engine-owned scaffold (lib/engine/css.js)
 * with the selected theme, resolving `@import 'feybon'` against the registered
 * base theme and honoring the `size:` directive's `@size` geometry. The
 * scaffold is reverse-engineered from Marpit's — load-bearing rules only,
 * emitted correctly — so themes compose without marp-core's `!important`
 * override layer.
 */



const { addPaneTwins, composeCss, cutAtImports, isClosedCss, stripComments, packedBaseFor, resolveSize, EVERY_PANE } = require('./css');
const { isShippedLayout } = require('../core/pane-css');
const { PACKED_BASE, PACKED_PANE_BASE } = require('./packed-base');
const { maskCssComments } = require('../core/leading-is');
const { realImportStarts } = require('./real-imports.js');

/** Composed sheets kept per engine (see `cssFor`), each of them about 2 MB. A long session would otherwise keep one for every
 *  palette, size and set of panes it has shown. A render asks for one sheet, so it never composes one twice. */
const SHEETS_KEPT = 8;

const NO_PANES = { panes: null, paneLayouts: null };
/** What `composeCss` twins for a deck with panes. A live sheet covers every shipped layout, so only the others tell one from the next. */
const paneScope = (panes, layouts, live) => {
  if (live ? live !== 'panes' : !panes?.length) return NO_PANES;
  return live ? { panes: EVERY_PANE, paneLayouts: layouts.filter((l) => !isShippedLayout(l)) } : { panes, paneLayouts: layouts };
};

// The hard fallback the browser preview/export hosts scale against when no
// theme is registered yet (or a malformed `@size`): Feybon's default HD box.
const DEFAULT_GEOMETRY = { width: 1280, height: 720 };

const THEME_RE = /@theme\s+([A-Za-z0-9_-]+)/;
// How far into a stylesheet the LEGACY `add(css)` path looks for `@theme`, in
// UTF-16 code units (String.slice), not bytes. The
// directive is a header comment by construction (byte 3 of a palette, 346 of the
// base), so 4 KB covers every real sheet with room to spare — and it bounds the
// miss. Unbounded, a sheet with no directive scanned the entire buffer: 884 µs on
// dist/feybon.css, measured, to then return false and register nothing.
const THEME_SCAN_CHARS = 4096;
const BASE_THEME = 'feybon';

// A theme-name `@import 'name';` (single-token names like `concrete`, NOT
// `@import url(…)` font imports or paths). Mirrors Marpit's theme-to-theme
// import: a `*-dark` wrapper is literally `@import 'concrete'; :root{…}`.
// `\s*` (not `\s+`): minified palettes ship the import as `@import"concrete"`
// with no space — requiring whitespace collapsed every `*-dark` wrapper to
// scaffold-only CSS. See THEME_IMPORT_RE in css.js for the same fix, and note
// that css.js resolves the BASE import this method hands off at BASE_THEME —
// a THIRD content-side reader, quoted-only, which this grammar must agree with.
const THEME_NAME_IMPORT_RE = /@import\s*(['"])([A-Za-z0-9_-]+)\1\s*;?/g;

/** Can this saved theme be packed apart from the base it imports, itself or through a parent (`composeCss`)? Asked of the theme as
 *  written, so every theme it imports is a place to cut. */
const packsApart = (themeCss) => cutAtImports(stripComments(themeCss), THEME_NAME_IMPORT_RE).every(isClosedCss);

class ThemeStore {
  constructor() {
    this.byName = new Map();
    // Memoize the composed per-render stylesheet by `${name}\u0000${sizeName}` (NUL
    // separates cleanly — it can't occur in either half, so no key can be forged).
    // `cssFor` re-resolves theme imports and re-packs the ~1MB base into a ~560KB
    // sheet on EVERY call — ~26ms at 1× / ~104ms at 4× CPU. It is a PURE function of
    // the registered themes + (name, size), and a live editing host calls it with the
    // SAME (theme, size) on every keystroke, so without this the Studio burned ~104ms
    // (at 4×) of redundant recomposition per edit — the dominant per-edit cost, and
    // wasted outright on a patch render that only swaps the body. Node/CLI (one render
    // per deck) barely notices; the interactive preview is where it hurt. Any theme
    // mutation (`add`) clears the cache, so a re-registered base can't serve stale CSS.
    // See engineering/decisions/2026-07-11-preview-performance-diagnosis.md §D.
    this._cssCache = new Map();
  }

  /**
   * Register a stylesheet under a name.
   *
   *   add(name, cssText)   the contract — identity is GIVEN, never searched for
   *   add(cssText)         legacy — the name is recovered from `@theme`
   *
   * IDENTITY IS AN ARGUMENT, NOT A SEARCH. Every caller in this repo already
   * holds the name when it registers: the fetcher fetched BY name, the Studio
   * serialized WITH one, a shared payload carries `{ name, css }`, the CLI has a
   * path. They handed over a blob anyway and this method regexed the name back
   * out of it — of a 1.5 MB base sheet, on a call live hosts make every render.
   * `theme-fetch.ts` was the clearest case: `if (!PG.hasTheme(name)) PG.addThemes([css])`
   * uses the name and discards it on the same line.
   *
   * The cost of the search on the happy path is ~0.15 µs, which is nothing — this
   * is not a performance fix and should not be sold as one. What the search costs
   * is CORRECTNESS: a stylesheet with no `@theme` registers NOTHING while returning
   * a `false` nobody checks, and before the scan was bounded it paid a full-buffer
   * traversal to get there. Given the name, that mode stops existing on the named
   * path — and every way of reaching it through the named path is now a THROW:
   * a missing/non-string name, and a missing/non-string stylesheet.
   *
   * The one-argument form stays because `./engine` is a published export and
   * `window.FeybonPlayground.addThemes` is documented public API; an external
   * consumer passing bare CSS must keep working. In-repo callers use the two-
   * argument form and `checkThemeIdentity` (tools/check-ownership.js) keeps it
   * that way. See engineering/decisions/2026-08-16-theme-identity-ownership.md.
   */
  add(...args) {
    // A REST PARAM, so the branch is on true ARITY — how many arguments the caller
    // actually passed — and not on the value of either. Three narrower tests were
    // tried and each was wrong in the same direction:
    //   `name === null`          conflated "one argument" with "a broken name", so
    //                            `add(null, css)` silently scanned the sheet.
    //   `cssText === undefined`  conflated "one argument" with "a missing stylesheet",
    //                            so `add('feybon', undefined)` fell into the LEGACY
    //                            branch, discarded the given name, and scanned the NAME
    //                            as css — a named registration that silently no-ops,
    //                            the exact failure this method exists to abolish,
    //                            reachable through its own new branch.
    //   a sentinel DEFAULT param did not work either: an explicit `undefined` argument
    //                            triggers a default, so it collapsed to the same bug.
    const [nameOrCss, cssText] = args;
    const legacy = args.length < 2;
    const css = legacy ? nameOrCss : cssText;
    let name = legacy ? null : nameOrCss;
    if (legacy) {
      // Legacy path: recover identity from the content. Bounded to the head of
      // the sheet — the directive is at byte 3 of a palette and byte 346 of the
      // base (max 1005 across all 70 shipped stylesheets, measured), so a miss
      // costs a small scan rather than the whole buffer.
      if (typeof css !== 'string') return false;
      const m = THEME_RE.exec(css.slice(0, THEME_SCAN_CHARS));
      if (!m) return false;
      name = m[1];
    }
    if (!name || typeof name !== 'string') {
      throw new TypeError(`ThemeStore.add: a theme needs a name, got ${JSON.stringify(name)}`);
    }
    // VALIDATE THE STYLESHEET TOO. `add(name, null)` used to return `true` and store
    // `null`: `has(name)` was then true forever — permanently disarming every
    // `if (!hasTheme(name))` self-heal guard in docs/src/lib/theme-fetch.ts — while
    // `cssFor` served scaffold-only CSS. A `true` that means "registered nothing" is
    // worse than the `false` this method set out to eliminate.
    if (typeof css !== 'string') {
      throw new TypeError(`ThemeStore.add: theme "${name}" needs its stylesheet as a string, got ${css === null ? 'null' : typeof css}`);
    }
    this.byName.set(name, css);
    // A newly registered / replaced theme (base included) can change any composed
    // output, so drop the whole memo — registration is a setup-time event, not a
    // per-render one, so clearing wholesale costs nothing in practice.
    this._cssCache.clear();
    return true;
  }

  has(name) {
    return this.byName.has(name);
  }

  /** Is `name` a theme a deck can ask for? The base also counts when a host registered it packed only (./packed-base.js). */
  knows(name) {
    return this.has(name) || (name === BASE_THEME && (this.has(PACKED_BASE) || this.has(PACKED_PANE_BASE)));
  }

  /**
   * Inline theme-to-theme `@import 'name'` against the store, recursively, so a
   * `*-dark` wrapper (`@import 'concrete'; :root{color-scheme:dark}`) carries the
   * full base palette into composeCss. `@import 'feybon'` is left for composeCss
   * (it inlines the base scaffold); unknown / cyclic names are left in place (they
   * fall through to composeCss's URL-import hoisting, the pre-fix behavior).
   * Without this the wrapper's import hoisted as a dead `@import 'concrete';` and
   * every `*-dark` sheet collapsed to scaffold-only (~2 KB, no tokens).
   *
   * COMMENTS ARE NOT CODE. A theme's own prose mentioning another palette used to
   * RESOLVE: `lib/palette/serialize.js` interpolates a Studio user's free-text
   * description straight into the header comment, so a description reading "like
   * an at-import of onyx, but warmer" spliced onyx — and, through onyx's own
   * `@import 'feybon';`, the base scaffold behind it, 768 KB of composed output —
   * into a theme that declared no parent. And because `composeCss` strips comments
   * AFTER, the rest of that sentence was left as live CSS, read as a selector,
   * swallowing the rule behind it. The scan runs over `maskCssComments` (quote- and
   * escape-aware, so a `/*` inside a string is not an opener) while the splice
   * applies to the ORIGINAL.
   */
  resolveThemeImports(cssText, seen) {
    const text = cssText || '';
    // SCAN a comment-masked copy, SPLICE against the original. Masking (blanking to
    // spaces, length preserved) means every offset still points at the same byte, so
    // bytes outside a matched directive come back as they went in.
    //
    // One nuance: what the directive SPANS is decided on the masked copy, so a comment
    // sitting where the trailing `;` would be is inside the match and goes with it —
    // `@import 'onyx'\n/* notes */` loses the notes. No shipped palette hits this and
    // `serialize.js` always emits the semicolon; composeCss strips comments anyway, so
    // it is invisible in composed output. Recorded because "untouched" is not exact.
    const masked = maskCssComments(text);
    // A match counts only where CSS reads an `@import` rule: the tokenizer's at-keyword, so not inside a string, a url
    // or after an escaped `\@` (Segno P5c). The pattern still decides the span, so what is spliced is byte for byte
    // what it was; only the matches CSS never reads are dropped (`content:"@import 'onyx';"` spliced a palette).
    const real = realImportStarts(masked);
    let out = '';
    let at = 0;
    for (const m of masked.matchAll(THEME_NAME_IMPORT_RE)) {
      if (!real.has(m.index)) continue;
      const full = text.slice(m.index, m.index + m[0].length);
      const importName = m[2];
      out += text.slice(at, m.index);
      at = m.index + m[0].length;
      if (importName === BASE_THEME) { out += full; continue; } // composeCss resolves the base
      if (seen.has(importName) || !this.byName.has(importName)) { out += full; continue; }
      seen.add(importName);
      out += this.resolveThemeImports(this.byName.get(importName), seen);
    }
    return out + text.slice(at);
  }

  /**
   * Return the per-render CSS for a registered theme: the engine scaffold +
   * the theme with theme-name imports (incl. `@import 'feybon'`) resolved
   * against the registered base. `sizeName` is the deck's `size:` directive
   * value (selects the `@size` geometry). Unknown themes return an empty string
   * rather than throwing. `flat` packs it for a flat document (the exported
   * player) instead of the preview — see `packSelector` in ./css.js.
   *
   * `panes`: the classes the deck's panes carry (lib/core/pane-css.js `paneClasses`), so the sheet carries pane twins for
   * exactly those layouts. Empty or null: no pane, the plain sheet. `paneLayouts`: each pane's layout (`paneLayouts`), so a
   * theme rule keyed to a layout the engine does not ship (a registered author theme's saved layout) is twinned.
   *
   * `live`: the sheet for a frame that shows a deck one slide at a time (the Studio's preview), composed from the packed base
   * when a host registered one (./packed-base.js). It is the same for every slide of the deck, so a slide swap loads no new
   * sheet: the host says once whether the deck may hold panes (`'panes'`, or `'plain'`), and the pane sheet twins every layout
   * whatever this slide holds. An extra twin matches nothing: it is `section fey-pane.<layout> …`, which exists only where a
   * pane of that layout does.
   */
  cssFor(name, sizeName, { flat = false, panes = null, paneLayouts = null, live = null } = {}) {
    if (!this.has(name) && !(live && this.knows(name))) return '';
    const scope = { flat, ...paneScope(panes, paneLayouts || [], live) };
    const paneKey = scope.panes ? `${[scope.panes].flat().join(' ')}|${scope.paneLayouts.join(' ')}` : '';
    const key = [name, sizeName || '', flat ? 'flat' : '', live ? 'live' : '', paneKey].join('\u0000');
    const cached = this._cssCache.get(key);
    if (cached !== undefined) return this.keepSheet(key, cached);
    const css = composeCss({
      // A live sheet for the base alone is a theme that adds nothing to the packed one.
      themeCss: live && name === BASE_THEME ? `@import '${BASE_THEME}';` : this.resolveThemeImports(this.byName.get(name), new Set([name])),
      baseFeybonCss: this.byName.get(BASE_THEME) || '',
      packedBase: live ? this.liveBase(live === 'panes') : null,
      sizeName,
      ...scope,
    });
    return this.keepSheet(key, css);
  }

  /** Remember a composed sheet, newest last, and drop the one used longest ago when there are too many. */
  keepSheet(key, css) {
    this._cssCache.delete(key);
    this._cssCache.set(key, css);
    if (this._cssCache.size > SHEETS_KEPT) this._cssCache.delete(this._cssCache.keys().next().value);
    return css;
  }

  /** The base of a live sheet: the one a host registered packed, or the registered base packed the same way. */
  liveBase(hasPanes) {
    return this.byName.get(hasPanes ? PACKED_PANE_BASE : PACKED_BASE)
      ?? packedBaseFor(this.byName.get(BASE_THEME) || '', { panes: hasPanes ? EVERY_PANE : null });
  }

  /**
   * Resolve the deck's pixel geometry for a `size:` directive — the SAME registry
   * lookup `cssFor` bakes into the scaffold, but returned as plain numbers
   * `{ width, height }` for the browser hosts that fit-scale and export the slide
   * (they need `w / slideWidth`, not a CSS string). An unregistered size → the HD
   * default, so a host always has a usable divisor.
   *
   * `name` (the theme) is accepted and ignored: geometry belongs to the engine's
   * registry, not to a stylesheet, so the answer no longer varies by palette
   * (engineering/decisions/2026-08-16-size-registry-ownership.md). Keeping the
   * parameter keeps every call site — and the `cssFor(name, size)` symmetry —
   * intact. It also stops this method resolving a theme's imports (inlining the
   * ~1 MB base) purely to read a comment.
   */
  geometryFor(_name, sizeName) {
    const { width, height } = resolveSize(sizeName);
    const w = parseFloat(width);
    const h = parseFloat(height);
    return {
      width: Number.isFinite(w) && w > 0 ? w : DEFAULT_GEOMETRY.width,
      height: Number.isFinite(h) && h > 0 ? h : DEFAULT_GEOMETRY.height,
    };
  }
}

// THEME_NAME_IMPORT_RE is exported for ONE reason: it is the grammar that decides
// whether an `@import` resolves against the registry or survives into the composed
// sheet as a live fetch, and `lib/palette/gate.js` has to allow a strict SUBSET of it.
// That gate cannot require this module (it would drag the engine into the browser
// theme bundle), so it carries a pinned copy — and `test/unit/palette/theme-gate.test.js`
// runs THIS regex over every statement the gate allows to prove the subset relation.
// It is a `/g` regex: reset `lastIndex` before an `exec`, or share nothing.
// The page has one door to the theme code, this file: `addPaneTwins` goes out through it beside `packsApart`.
module.exports = { ThemeStore, packsApart, addPaneTwins, THEME_NAME_IMPORT_RE };
