/**
 * Lattice playground engine — browser entry (bundled to
 * docs/public/playground/lattice-playground.js by tools/build-playground.js).
 *
 * Renders Lattice markdown CLIENT-SIDE through the owned engine (lib/engine/) —
 * the SAME engine the emulator CLI ships — so the docs-site playground matches
 * the PDF output with no per-surface wiring. (Marp was retired in P4; this entry
 * no longer bundles marp-core, and the owned CSS emitter is the only packer.)
 *
 * Theme CSS (dist/lattice.css + palettes/<name>/<name>.css) is NOT bundled — the page
 * fetches it from /playground/palettes/ and registers it via addThemes(), so the
 * bundle stays engine-only and palettes load lazily.
 *
 * Public API (attached to window.LatticePlayground):
 *   addThemes(list)          register one or more stylesheets; each entry is
 *                            `{ name, css }` (preferred — identity is given, not
 *                            searched for) or a bare CSS string (legacy, name
 *                            recovered from the `@theme` directive)
 *   hasTheme(name)           has a theme been registered?
 *   render(markdown, theme)  → { html, css, width, height } for the theme
 *                              (width/height = resolved `@size` box, px)
 *   setPluginDefaults(names) narrow the default plugin set every later render loads
 *                            from (`null` = every shipped plugin, the shipped state)
 *   pluginAdmission(deck)    the plugins a whole deck loads under it (null on the default
 *                            set) — a slide rendered alone takes it as `pluginDefaults`
 *   pluginDefaultsKey()      a render-cache key that moves with setPluginDefaults
 *   missingLanguages(md)     which fenced-code grammars this deck asks for that
 *                            this build cannot color — what the host should fetch
 *   drainLanguages()         register everything queued on window.__latticeHljs;
 *                            → the canonical names that took
 *   highlightSpans(code,lang) tokenize one fence body → [{from,to,cls}] offsets
 *                            into `code`, for a surface that cannot take HTML
 *   splitReady(width, height)  a promise that resolves once splitForPreview can split a box this size (it loads the
 *                            splitter), or undefined when nothing has to load (16:9, or already loaded)
 *   splitForPreview(html, source, width, height, { firstSlide })
 *                            → { html, changed }: the structural auto-split the CLI
 *                            export runs, applied to a `render()` result, so a
 *                            portrait/square deck paginates live exactly as its PDF
 *                            does. Landscape is a no-op. A PREVIEW call: exports
 *                            keep rendering unsplit until they opt in
 *   deckStyleCss(md, html, { scoped })
 *                            → css: the deck's front-matter `style:` exactly as the CLI export writes it
 *                            (`exportGlobalCss`: packed, positional rules rewritten, pane-widened against
 *                            the rendered `html`), for the host to append after the theme. `scoped: true`
 *                            raises each selector as the scoped sheet raises its own, for a frame that holds it.
 *                            '' when the deck sets no `style:`. In-slide `<style>` tags are never part of it
 *   widenPaneCss(css, html)  → css: author CSS the host appends after the theme, widened
 *                            so its `section.<layout>` rules reach a pane of the
 *                            rendered `html` (lib/core/pane-css.js). Unchanged when the
 *                            html holds no pane
 *   marp                     Export-to-Marp bundle building blocks (the split
 *                            baker + shared bundle spec) for the in-browser export
 *
 * ON-DEMAND GRAMMARS, and why the split lands here. This bundle carries highlight.js
 * core and Lattice's shell grammar, and no other grammar (the code plugin's browser
 * loader, lib/plugins/code/shared/load-grammar.browser.js). A deck fetches the grammars
 * its fences name, and the ones those embed — median 2.1 KB each, built
 * one-file-per-language by tools/build-hljs-languages.js — so a deck with no code pays
 * nothing, and one with code colors what the CLI colors.
 *
 * The engine answers WHAT is missing; the host answers HOW to fetch it. That is not
 * fastidiousness: `render()` is synchronous BY DESIGN (lib/engine/README.md — the
 * headless-Chromium PDF path has raced on async reflow before), so the awaiting has
 * to happen in the caller, above the render, and the caller is also the only party
 * that knows the asset base, the content-hashed URL and the service worker. This
 * module therefore exposes the question and the registration, and never fetches.
 */

import { fillAutoAgenda } from '../core/agenda-autofill.js';
import { bakeHidden, bakePositional, bakeSplits, stripPaneMarkers } from '../core/bake-splits.js';
// The imagery bucket's `![bg]` → `.lattice-bg` panel — also a SOURCE transform, so
// the export bakes it like the splits. Without it Marp's own advanced-background
// machinery takes the `![bg]`: photo full-bleed, prose unscrimmed on top.
// The cheap union-over-the-deck comment pass, shared with plugin admission (`chartsNeeded` below).
import { commentBodies } from '../core/comment-directive.mjs';
import { frontMatterMatch } from '../core/front-matter-fence.mjs';
// Auto-glossary is a SOURCE transform (it appends a generated slide and strips its
// own trigger), so the export has to bake it in the same way it bakes splits —
// otherwise the exported deck loses the generated Glossary slide entirely, while
// the slide before it still says "the next slide is generated" (#1256).
import { appendAutoGlossary } from '../core/glossary-auto.mjs';
import * as paneCss from '../core/pane-css.js';
import { wantsPositional } from '../core/positional-gate.js';
import positionalLoad from '../core/positional-load.js';
import { referenceTargets } from '../core/reference-targets.js';
import latticeEngine from '../engine/index.js';
// The structural auto-split the CLI export runs — the SAME module — so a live preview paginates a portrait deck
// exactly as its PDF does (`splitForPreview` below). Only its light half is imported here: the splitter loads on
// demand (`splitReady`, ./split-lazy.js).
import { codaMayMove, splitApplies, stampSlideNumbers } from '../engine/split-gate.js';
import { exportGlobalCss, scopeAuthorCss } from '../export/author-css.js';
import { PLUGIN_NAMES } from '../plugins/blocks.generated.mjs';
import calloutPlaceLoad from '../plugins/chart-family/shared/callout-place-load.js';
import { admitPlugins } from '../plugins/host-grammar.mjs';
// The math wall, which this bundle swaps for lib/engine/katex-browser-stub.js (tools/build-playground.js). Imported at
// load, not left to the host's lazy `ctx.wall('katex')`, so the stub's `window.__latticeRegisterKatex` exists BEFORE
// lattice-katex.js can arrive and call it: the first math render is too late, and the provider's call would find nothing.
import '../plugins/host-katex-wall.js';
// The host's chart frame, which records the chart kinds a render met before their code loaded.
import chartFrame from '../transformers/chart-frame.js';

const engine = latticeEngine.createEngine();

function addThemes(list) {
  engine.addThemes(list);
}

function hasTheme(name) {
  return engine.hasTheme(name);
}

// THE HOST'S DEFAULT PLUGIN SET (plugin-system §9 decision 9) — `undefined`, every shipped plugin,
// unless the host narrows it with `setPluginDefaults`. Every render below takes it, so the preview
// and every export that renders through this bundle admit the same plugins.
let pluginDefaults;

/**
 * Narrow this bundle's default plugin set (`null` restores every shipped plugin). The Studio and the
 * Playground ship on the default set; this is the door for a host that does not, and the one the
 * e2e test drives to prove the browser half draws nothing of a plugin a deck did not load. The
 * engine's markup carries the answer (`data-lattice-off`), so every frame that shows a render
 * honors it with no knob of its own. The Studio's source-side readers (lint, slide mapping) follow
 * it through `pluginAdmission` (docs/src/lib/plugin-admission.ts), and so does its Marp export.
 * @param {string[] | null} names
 */
function setPluginDefaults(names) {
  if (names !== null && !Array.isArray(names)) throw new TypeError('setPluginDefaults: pass an array of plugin names, or null');
  const unknown = (names || []).filter((n) => !PLUGIN_NAMES.includes(n));
  if (unknown.length) throw new TypeError(`setPluginDefaults: no plugin is named ${unknown.map((n) => JSON.stringify(n)).join(', ')}`);
  pluginDefaults = names === null ? undefined : [...names];
  // The answer every deck's admission gives can change here with no edit to any deck: tell the
  // host's own source-side readers to re-read (docs/src/lib/plugin-admission.ts listens).
  if (typeof globalThis.dispatchEvent === 'function' && typeof Event === 'function') globalThis.dispatchEvent(new Event('lattice:plugin-defaults'));
}

/**
 * The plugins a WHOLE deck loads under this bundle's default set, as names — or `null` on the
 * shipped default set, where every plugin loads and there is nothing to pass. ADMISSION IS
 * DECK-WIDE (a `diagram` slide anywhere loads Mermaid for every slide), so a host that renders one
 * slide alone hands this to that render as its `pluginDefaults`; admitted on the slice, a plain
 * Mermaid fence beside a diagram slide would show source in the preview while the export drew it.
 * @param {string} deck  the whole deck's Markdown
 * @returns {string[] | null}
 */
function pluginAdmission(deck) {
  if (!pluginDefaults) return null;
  // Every active plugin, the always-on `meta` and the embedded `pills` included: a host that lists what a deck
  // leaves OFF takes the complement of this against the shipped plugin names (docs/src/lib/plugin-admission.ts,
  // docs/src/lib/editor-diagnostics.js `deckPluginsOffFor`), and leaving one out would make it look off
  // in an export's `pluginsOff` (found by e2e/plugin-admission.spec.ts).
  return admitPlugins(String(deck || ''), { defaults: pluginDefaults }).active.map((g) => g.name);
}

/** A key for a host's render caches: it changes whenever `setPluginDefaults` does. */
function pluginDefaultsKey() {
  return pluginDefaults ? pluginDefaults.join(',') : '*';
}

function render(markdown, theme, opts) {
  // `opts` (e.g. { baseUrl }) forwards to the engine so a sample deck's
  // `![bg](relative.svg)` resolves against the staged samples dir on the web.
  // `preview: true` marks this as a PREVIEW render (this bundle is what the
  // previewers load), so the engine keeps the preview-only `data-debug` flag the
  // debug-overlay agent reads. The export/emulator path never sets it, so exported
  // artifacts stay clean — engineering/decisions/2026-07-01-debug-bounding-boxes.md.
  // The caller's own `pluginDefaults` (a slide rendered alone, handed its deck's admission) wins; an
  // absent or `undefined` one keeps the host's set rather than silently restoring every plugin.
  const defaults = opts?.pluginDefaults ?? pluginDefaults;
  const out = engine.render(markdown, theme, { ...opts, ...(defaults ? { pluginDefaults: defaults } : { pluginDefaults: undefined }), preview: true });
  // width/height (the resolved `@size` box in px) ride along so the browser
  // hosts fit-scale + export against the real slide dimensions — a `size: 4K`
  // deck is a 3840-wide box, not the hardcoded 1280. `stats` (the perf overlay's
  // opt-in per-stage breakdown) rides along too when the engine collected it, and so does
  // `flatCss` (the flat-mode stylesheet) when the caller asked for `styles: 'flat'`.
  const base = { html: out.html, css: out.css, width: out.width, height: out.height };
  if (out.flatCss !== undefined) base.flatCss = out.flatCss;
  const result = out.stats ? { ...base, stats: out.stats } : base;
  // The engine's non-enumerable `restyle` rides through the same way: present on the host's result,
  // absent from a spread, a JSON round trip or a structured clone (lib/engine/index.js says why).
  if (typeof out.restyle === 'function') Object.defineProperty(result, 'restyle', { value: out.restyle, enumerable: false });
  return result;
}

/**
 * Tokenize one fence body and report each token's RANGE — `[{from, to, cls}]`,
 * offsets into `code`. The Compose editor's fence highlighting reads this: its
 * `code_block` is plain ProseMirror text and cannot take HTML, and going through
 * the engine rather than a second highlight.js in the docs bundle is what makes
 * the editor's tokens the export's tokens (HARD RULE #1). Read-only.
 */
function highlightSpans(code, lang) {
  return latticeEngine.languages.spans(code, lang);
}

/**
 * Which grammars this deck asks for that this build cannot color yet: every fence
 * language not fetched so far (Lattice's shell grammar is built in). Empty for a deck
 * with no code, so the host's fetch path stays cold there.
 */
function missingLanguages(markdown) {
  return latticeEngine.languages.missing(markdown);
}

/**
 * Drain `window.__latticeHljs` into the engine's highlight.js.
 *
 * The queue is a plain array each grammar file pushes `[name, definition]` onto,
 * rather than a callback the file invokes, so ORDER CANNOT MATTER: a grammar that
 * lands before this bundle finishes evaluating is still waiting in the array when
 * the drain runs, and one that lands after is picked up by the next drain. That
 * matters because the files are injected as classic `<script>` tags whose arrival
 * order against the engine bundle is not something the page controls.
 *
 * Idempotent — the queue is emptied as it drains, and `register` no-ops on a name
 * highlight.js already holds.
 *
 * @returns {string[]} the names that actually registered
 */
function drainLanguages() {
  if (typeof window === 'undefined') return [];
  const queue = window.__latticeHljs;
  if (!Array.isArray(queue) || queue.length === 0) return [];
  const taken = [];
  // splice, not a loop over the live array: a file arriving mid-drain appends to
  // the same array, and iterating it by index while it grows would drain a grammar
  // twice (harmless, `register` guards) or skip one (not harmless).
  for (const entry of queue.splice(0, queue.length)) {
    if (!Array.isArray(entry)) continue;
    const [name, definition] = entry;
    if (latticeEngine.languages.register(name, definition)) taken.push(name);
  }
  return taken;
}

// THE SPLITTER LOADS ON DEMAND (route budget, 2026-11-22). Stamping and the size gate are light and run on every
// render; the splitter and its capacity table load the first time a box that paginates asks for them. A host awaits
// `splitReady(width, height)` before `splitForPreview`. It returns NOTHING when there is nothing to load (a box that never
// splits, 16:9, or a splitter already loaded), so a host awaits only a real load: `const p = splitReady(w, h); if (p) await p`.
// An `await` on a settled promise still yields, and that yield put the Playground's frame write behind a quick tab switch
// on a phone (docs e2e playground-tab-switch, mermaid-cache-bindings; 2026-11-23). After the load every call is synchronous.
let splitter = null;
let splitterLoad = null;
let splitterFailed = false;
let warnedPending = false;
function splitReady(width, height) {
  if (splitter || (width !== undefined && !splitApplies(width, height))) return undefined;
  // A failed load (a stale deploy's chunk, the network) resolves too: a preview renders unsplit, as a bundle without
  // the splitter always did, and an export sees `pending` and refuses (share-export.ts). The next `splitReady` asks
  // again; a browser may keep the failed fetch for the page's life, so a reload is what recovers.
  splitterLoad ??= import('./split-lazy.js').then(
    (m) => {
      splitter = m;
      splitterFailed = false;
    },
    (e) => {
      splitterLoad = null;
      splitterFailed = true;
      console.warn('lattice: the structural split did not load; this render shows its slides unsplit.', e);
    },
  );
  return splitterLoad;
}

/**
 * The structural auto-split, for a live preview (lib/engine/structural-split.js). Split on
 * structure, never on measured fit (engineering/decisions/2026-09-01-autosplit-splits-on-structure.md),
 * so this needs no render of its own: it rewrites the `render()` result's document string before
 * the host writes it into the frame. `source` is the deck markdown the render took, front matter
 * included; `width`/`height` are that render's slide box. `opts.plan` is a measured plan
 * (engineering/decisions/2026-10-28-fit-everywhere-model.md §16); the result's `planned` names the
 * slides it set. At a size that paginates it needs the splitter: a host awaits `splitReady(width, height)`
 * first. Called without it (or after a load that failed), it returns the stamped, unsplit document with `pending: true`.
 */
function splitForPreview(html, source, width, height, opts) {
  if (!splitApplies(width, height)) return { html: stampSlideNumbers(html, opts?.firstSlide ?? 1), changed: 0, applies: false };
  if (!splitter) {
    // Only `splitReady` loads: a load that just failed is not fetched again from here, and its own warning stands.
    if (!splitterFailed && !splitterLoad && !warnedPending) {
      warnedPending = true;
      console.warn('lattice: splitForPreview ran before splitReady(); this render shows its slides unsplit.');
    }
    // `applies` is the size gate's answer: the splitter, once loaded, may still find nothing to split this deck with.
    return { html: stampSlideNumbers(html, opts?.firstSlide ?? 1), changed: 0, applies: true, pending: true };
  }
  // `settle`: a live frame must paint the run's final layout, or its composed cover jumps when the
  // runtime lifts it after first paint (see `structuralSplit`). An EXPORT passes `settle: false`:
  // the Studio's Webpage export cuts the deck exactly as the CLI's `--player` does, byte for byte.
  // `plan`: the MEASURED plan (`fit: pack`), keyed by slide number, which the host found by measuring the
  // render in a hidden frame (docs/src/lib/measured-split.ts, the CLI's loop). Null is today's split.
  return splitter.splitPreview(html, source, width, height, opts);
}

/**
 * Widen author CSS a host appends after the theme (the Studio's `extraCss`: saved layouts,
 * a saved finish) for the panes in a rendered document, so `section.<layout>` reaches a pane
 * of that layout as it reaches its slide. A document with no pane gets the CSS back as-is.
 * The host still sanitizes the result into its `<style>` (HARD RULE #22).
 */
function widenPaneCss(css, html) {
  const classes = paneCss.paneClasses(html);
  return classes.length ? paneCss.widenForPanes(css, classes, paneCss.paneLayouts(html)) : css;
}

// CHART KERNELS ON DEMAND (engineering/decisions/2026-10-14-engine-spine.md §3.2). The docs site's
// ESM engine starts with no chart kernels; the host loads the ones a deck names before the
// synchronous render, the way it loads KaTeX. The single-file bundle carries all of them, and these
// answer "nothing missing" there.

// A chart layout reaches a section only as a class token, and class tokens are literal source text
// inside a directive comment (`<!-- _class: bar -->`, `<!-- class: … -->`); front-matter `class:`
// refuses layout names (lib/core/deck-class-register.js). So the scan reads comment bodies only,
// which keeps prose like "road map" from fetching the map kernel. A miss is still safe: the dispatch
// records it, `takeMissingCharts` reports it, and the host loads it and renders again. The comment
// bodies come from the shared pass (lib/core/comment-directive.mjs `commentBodies`), not a local pattern.
const escapeRegExp = (t) => t.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
const LAYOUT_WORD = new Map(chartFrame.CHART_LAYOUTS.map((l) => [l, new RegExp(`(?:^|[^\\w-])${escapeRegExp(l)}(?![\\w-])`)]));

/** The chart layouts this deck names whose kernel is not loaded yet. Empty in the single-file bundle. */
function chartsNeeded(markdown) {
  const missing = chartFrame.CHART_LAYOUTS.filter((l) => !chartFrame.KERNELS[l]);
  if (!missing.length) return [];
  const src = String(markdown || '');
  const text = commentBodies(src).join('\n');
  return missing.filter((l) => LAYOUT_WORD.get(l).test(text));
}

// A callout is written `@callout{…}` and a key `@legend{…}`, and nowhere else. In the ESM build the half of
// the layer that draws one is its own chunk (esm/callout-place.js), so the host loads it for a deck that writes
// one. The single-file bundle carries it, and so does Node: there `lazy` is false and nothing is needed.
const CALLOUT_SPAN = /@(?:callout|legend)\{/;

/** Whether the deck writes a callout and this build has not got the half that draws it. */
function calloutsNeeded(markdown) {
  return calloutPlaceLoad.lazy === true && CALLOUT_SPAN.test(String(markdown || ''));
}

/** Whether the deck could hold a positional rule and this build has not got the rewrite (lib/core/positional-load.js). */
function positionalNeeded(markdown) {
  return positionalLoad.lazy === true && !positionalLoad() && wantsPositional(markdown);
}

/** Whether a render needed the callout layer and had none, since the last call. Taking clears it. */
function takeMissingCallouts() {
  const missed = calloutPlaceLoad.missed === true;
  calloutPlaceLoad.missed = false;
  return missed;
}

/** The chart layouts a render met with no kernel loaded, since the last call. */
function takeMissingCharts() {
  return chartFrame.takeMissingKernels();
}

/**
 * The deck's front-matter `style:` as the CLI export writes it into its stylesheet (lib/export/author-css.js
 * `exportGlobalCss`), so a Studio surface that appends it after the theme shows what the export shows
 * (engineering/decisions/2026-12-22-positional-css.md §3b). Positional rules are rewritten only once the host has
 * loaded the rewrite (`positionalNeeded`), the same condition the render's own stamps wait on. The host passes the
 * result through `sanitizeStyleText` at its `<style>` sink (HARD RULE #22).
 * @param {string} markdown  the deck as written (front matter included)
 * @param {string} html      the rendered slides, read for pane classes
 */
// The last few answers: renderInto asks on every frame (each keystroke, Present's slide and its next tile), and a large
// `style:` (a deck with an embedded finish) took 6.6 ms a call to pack, rewrite and scope, 0.02 ms from memory (40 KB,
// measured 2026-12-23). An answer depends on the front matter, the rendered html, the mode and whether the positional
// rewrite has loaded, so all four are the key; strings compare by value, with no copy made.
const deckStyleMemo = [];
function deckStyleCss(markdown, html, { scoped = false } = {}) {
  const fm = frontMatterMatch(String(markdown ?? ''))?.[1];
  // `exportGlobalCss` answers '' for front matter with no `style:` (readGlobalStyle reads none), so no gate is needed here.
  if (!fm) return '';
  const body = String(html ?? '');
  const kernel = !!positionalLoad();
  const hit = deckStyleMemo.find((m) => m.fm === fm && m.html === body && m.scoped === scoped && m.kernel === kernel);
  if (hit) return hit.css;
  const flat = exportGlobalCss(fm, body);
  // SCOPED. The CLI writes `style:` as written after the FLAT sheet, whose rules keep the specificity they were written
  // with. A frame that holds the SCOPED sheet (the Studio's preview and capture frames) has every theme rule raised by
  // `article.lattice > section`, so `section.x h2` written by the author would lose to the theme's `section h2`
  // (measured: (0,1,2) against (0,1,3)). `scopeAuthorCss` raises each author selector by the same (0,1,1), so it wins
  // or loses exactly as it does in the CLI.
  const css = scoped && flat ? scopeAuthorCss(flat) : flat;
  deckStyleMemo.unshift({ fm, html: body, scoped, kernel, css });
  deckStyleMemo.length = Math.min(deckStyleMemo.length, 8);
  return css;
}

const api = {
  addThemes,
  deckStyleCss,
  hasTheme,
  render,
  setPluginDefaults,
  chartsNeeded,
  calloutsNeeded,
  positionalNeeded,
  takeMissingCallouts,
  takeMissingCharts,
  pluginAdmission,
  pluginDefaultsKey,
  splitForPreview,
  splitReady,
  /** Can a slide in this render give its coda a page of its own (split-gate.js)? A host measures when it can, even
   *  if the structural split cut nothing. */
  codaMayMove,
  /** The fit verdict's probes and the export's selectors and tolerance, for a host that measures the
   *  deck in a frame of its own (the measured split, docs/src/lib/measured-split.ts). The engine already
   *  carries these probes; the site's dev shim cannot load `overflow-probe.js` itself (it requires). */
  fitVerdictConfig: () => {
    const op = require('../core/overflow-probe');
    return { probeSrc: op.PROBE_SRC, ccSrc: op.CONTENT_CLIPPED_SRC, clipSel: op.CLIP_CELL_SELECTOR, ignoreSel: op.IGNORED_CLIP_SELECTOR, bearerSel: op.IGNORED_BEARER_SELECTOR, tol: op.FRAME_TOLERANCE };
  },
  widenPaneCss,
  missingLanguages,
  drainLanguages,
  highlightSpans,
  /** The engine's language capability, for a host that wants `has`/`list` too. */
  languages: latticeEngine.languages,
  /** Every link reference definition's target — the package gallery gate's second read. */
  referenceTargets,
  /** A plugin's service as the host hands it, or null (lib/core/plugin-services.js): the package gallery gate reads the
   *  Mermaid plugin's own fence matcher through it rather than importing the plugin. */
  pluginService: (plugin, name) => require('../core/plugin-services.js').service(plugin, name),
  /** One typed span drawn for a source editor's preview by the plugin that owns syntax `token`, or null (lib/plugins/host.js
   *  `renderTyped`; spec/LPM.md §3.5). Markup: the caller sanitizes it. The Studio's Compose draws its math nodes with it. */
  renderTyped: (token, content) => require('../plugins/host.js').renderTyped(token, content),
  // The render engine is always the owned lattice-engine (constant kept for any
  // surface that still reads it; marp-core was retired in P4).
  get engine() {
    return 'lattice';
  },
  // Export-to-Marp building blocks for the Studio's in-browser export: the split baker + the
  // shared bundle spec (templates + static-asset manifest). LAZY: Export to Marp is one click in
  // the Share sheet, and the bundle builder (lib/export/marp-bundle.js, with the directive bridge
  // and the math bake) was boot weight on every route that loads the engine. `import()` makes it
  // its own chunk in the ESM build, which `check-route-budget` does not count as boot, and the
  // single-file IIFE build inlines it behind the same promise.
  loadMarp() {
    // marp-bundle.js is CommonJS, so the namespace a dynamic import yields carries its exports on `default`.
    return import('../export/marp-bundle.js').then((m) => ({ bakeSplits, bakeHidden, bakePositional, stripPaneMarkers, appendAutoGlossary, fillAutoAgenda, ...(m.default ?? m) }));
  },
};

if (typeof window !== 'undefined') {
  window.LatticePlayground = api;
}
export default api;
