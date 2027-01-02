/**
 * feybon-engine — owned markdown→slide engine. THE canonical render path.
 *
 * Status: SHIPPING. Born as the P1 core from
 * engineering/decisions/2026-06-10-marp-replacement-proposal.md, it now IS the
 * render path on every first-party surface. It renders Feybon markdown to the
 * same `<section>` HTML contract marp-core produced, by running the Feybon
 * markdown-it plugins (lib/integrations/markdown-it/plugins.js) and the shared
 * transformer registry (lib/transformers/) UNCHANGED on a plain markdown-it
 * instance whose core rulers reproduce Marpit's slide/directive token contract
 * (lib/engine/slides.js).
 *
 * The proposal's migration is COMPLETE: feybon.js and
 * lib/playground/index.js (browser) both render through this module, and the old
 * marp-cli render path (marp.config.js) is retired/deleted. The one remaining
 * Marp surface is export-TO-Marp (lib/export/marp-bundle.js) — a one-way recipient
 * bundle, not a render path of ours (see engineering/marp-independence.md).
 *
 * Parity scope: the HTML pipeline — slide splitting, the in-use directive set,
 * `class`/pagination/background-color attribute application, GFM body via
 * markdown-it 14 (the version marp-core pins), header/footer DOM, and the full
 * plugin + registry composition. Marp's `![bg]` keywords are not read since
 * 2026-11-13: a slide's photo is Markdown's picture or an `@image{…}` record,
 * placed by the slide's class (lib/engine/background-image.js). The visual CSS
 * ships separately as the built `feybon.css` + palettes/ (the engine's own `css`
 * field is a minimal stub — callers supply the stylesheet).
 *
 * Façade: render(markdown, theme) → { html, css, width, height }; geometry;
 * addThemes; hasTheme — the shape lib/playground/index.js consumes.
 */



const MarkdownIt = require('markdown-it');
const { firstSectionOpen } = require('../core/element-scan');
const { resetRenderIds, pinRenderSlide } = require('../core/render-ids');
const { applySlideBarToHtml } = require('../core/slide-bar');
const { ffmRefusalOf } = require('../core/ffm-version');
const { registerTokens, registerThemes } = require('./test-seams.js');
const doors = require('./doors.js');
const { stripDebugAttrs } = require('./debug-attrs.js');
const { foldSettingsBlock } = require('../core/settings-block-fold');
const { fillAutoAgenda } = require('../core/agenda-autofill');
const { deferAssetUrls } = require('./deferred-urls');
const { elidePayloads, readStats, MARK } = require('../core/payload-elision.js');
const { imageLineRanges } = require('../core/image-line-payloads.js');
const boundary = require('../core/boundary-parser.mjs');
const { readClassAttr, mapSectionHtml } = require('@laticent/ordito');
const { installSlidePipeline } = require('./slides');
const { installSampleImages } = require('./background-image');
const { installPlugins, layoutPluginDiagnostics, admitPlugins, codeHighlighter, PLUGINS } = require('../plugins/host');
const { runSourceHooks } = require('./source-hooks');
// Each plugin's DATA as a lazy loader (contributes.data): registered once, loaded on first use, so
// a deck that never asks loads nothing. A browser bundle aliases this file to a stub
// (lib/plugins/data-browser-stub.js) and the data arrives as its own script.
const { DATA_LOADERS } = require('../plugins/data.generated.js');
const { provideData } = require('../core/plugin-data.js');
for (const [name, load] of Object.entries(DATA_LOADERS)) provideData(name, load);
const { ThemeStore } = require('./themes');
const { orientationFor, packTheme } = require('./css');
const { familyFor, aspectStamp } = require('../adaptive/families');
const panes = require('../core/panes');
const paneSpec = require('../core/pane-spec');
const { tolerateRawtextClose } = require('../core/rawtext-close.mjs');
const { guardReservedAttrs } = require('../core/reserved-attrs.mjs');
const paneCss = require('../core/pane-css');
const { parseFrontMatter } = require('./directives');
const positional = require('./positional');
const { frontMatterMatch } = require('../core/front-matter-fence.mjs');
const { fitPacks } = require('../core/resolve-fit');
const { deckClassValue } = require('../core/deck-class-register');
const { frontMatterBody } = require('../core/resolve-color-mode');
const { topLevelRegisterValue } = require('../core/front-matter-key');

/**
 * The deck's front-matter directives, with the THEME'S `palette:` filled in when the deck names none
 * (engineering/decisions/2026-11-20-deck-preset-study.md §5 D1): a recommendation reads exactly as if
 * the deck had written it, so the theme store, the geometry and the parser memo all see one palette.
 * A deck that writes `palette:` keeps it, and a host's explicit `theme` argument still wins over both.
 */
function deckDirectives(markdown) {
  const parsed = parseFrontMatter(markdown);
  if (!parsed.directives.palette) {
    const fromTheme = topLevelRegisterValue(frontMatterBody(markdown), 'palette');
    if (fromTheme) parsed.directives.palette = fromTheme;
  }
  return parsed;
}
const watermarkTile = require('../forms/tile/watermark/watermark.transform');
const metaTile = require('../forms/tile/meta/meta.transform');
const progressTile = require('../forms/tile/progress/progress.transform');
const paginationTile = require('../forms/tile/pagination/pagination.transform');

const {
  addHeadingPeriods,
  applyDeckLogoToHtml,
  deckLogoRefusalFor,
  applyFinishLayerToHtml,
  headingSplit,
  applyFormToHtml,
  checklistItemStates,
  inlinePills,
  proseCodeMark,
  escapeMarks,
  deckClassPropagate,
  defaultLayout,
  layoutSpectrum,
  switchSettle,
  glossaryListToTable,
  glossaryRange,
  obligationMatrixBadges,
  tableRowLabels,
  tableReflow,
  matrixGridCells,
  slotLabelLift,
  stripHeadingPeriods,
  verdictGridBadges,
  orderedListStart,
  safeLinks,
  listContract,
} = require('../integrations/markdown-it/plugins');
const { applyAllToHtml } = require('../transformers/registry');
const bgImage = require('../core/bg-image');
const { withoutExportSettingsBlock } = require('../core/export-settings');
const imageScrim = require('../transformers/image-scrim');
const fitBerth = require('../core/fit-berth');
const sectionIndex = require('../core/section-index');
const svgA11yNames = require('../core/svg-a11y-names');
const pictureCallouts = require('../core/picture-callouts');

// Build the image layout's split DOM (the feybon-bg panel + .image-text wrap
// + scrim) on the ENGINE path, so the playground/runtime render `image` like the
// emulator's PDF path (the deferred P1.1 split). Idempotent — wrapImageText and
// the scrim both check for their own output — so it no-ops on the emulator's
// pre-lifted markup. See engineering/decisions/2026-06-17-image-rearchitecture.md.
function applyImageStructure(html) {
  // `mapSectionHtml`, not a lazy `<section…</section>` regex: a `</section>`
  // quoted in a comment ended the slide there and split the image panel in two.
  return mapSectionHtml(html, (sec) => {
    // A picture's callouts first, so a slide whose only prose was the callout keeps no empty text card
    // (lib/core/picture-callouts.js; the CLI's per-section fixups call the same kernel, HARD RULE #1).
    let s = bgImage.wrapImageText(pictureCallouts.applyPictureCallouts(sec));
    // `readClassAttr`, not an inline `\bclass="…"`: `\b` matches the boundary inside
    // `data-class=` too, so the inline form only landed on the resolved list by the
    // accident of greedy backtracking picking the rightmost match (#1358).
    const cls = readClassAttr((firstSectionOpen(s) || [''])[0]);
    if (imageScrim.needsScrim(cls) && s.indexOf('class="image-scrim') === -1) {
      s = s.replace(/(<div class="feybon-bg[\s\S]*?<\/div>)/, `$1${imageScrim.SCRIM_HTML}`);
    }
    return s;
  });
}

// The Feybon markdown-it plugins, in the exact order the engine and the
// playground apply them. They bind to the slide-pipeline token contract.
const FEYBON_PLUGINS = [
  // `split: headings` divider — injects `hr` tokens before the slide-split
  // ruler, so it must compose first (it registers `.before('feybon_slide')`,
  // which installSlidePipeline has already created by the time this runs).
  headingSplit,
  deckClassPropagate,
  // The catch-all layout, applied to any section that named no layout.
  // AFTER deckClassPropagate so every deck-wide token is already on the section
  // when the rule reads the resolved list (#1292).
  defaultLayout,
  // AFTER defaultLayout so the layout is resolved: its manifest's `spectrum` answer wins.
  layoutSpectrum,
  // LAST of the class sources: every switch settled to one token (lib/core/switches.js), so the
  // stylesheets and every later reader see `with-X` beat `no-X` and `silent` expanded.
  switchSettle,
  verdictGridBadges,
  obligationMatrixBadges,
  tableRowLabels,
  tableReflow,
  matrixGridCells,
  checklistItemStates,
  inlinePills,
  // AFTER inlinePills, so a `{LABEL}` span already turned into a pill is read as the element it
  // now is rather than as code (#2308).
  proseCodeMark,
  // After the inline parse and before `text_join`; order among the list is free.
  escapeMarks,
  slotLabelLift,
  glossaryListToTable,
  glossaryRange,
  stripHeadingPeriods,
  addHeadingPeriods,
  // An authored `4.` start continues a counter layout's numbering (the Studio's split).
  orderedListStart,
  // A link to anywhere but another slide, https, mailto or tel draws as its plain text (content-policy.js).
  safeLinks,
  // LAST, so its `after('feybon_slide_containers')` lands first among the rules anchored there:
  // every list reader above (glossary, slot labels, verdict badges, checklist states) sees the
  // list in its contract's shape (lib/core/list-contract.js).
  listContract,
];

/**
 * The engine's LANGUAGE CAPABILITY — which fenced-code grammars this build can
 * actually color, and how to teach it one more.
 *
 * It lives on the engine because it is a property of the product rather than of
 * whoever bundled it: before it existed, an esbuild hook decided the preview's
 * language set and nothing downstream could see it, so a `powershell` fence rendered
 * 11 token spans in a CLI export and 0 in the Playground with nothing logged.
 * `missing(markdown)` names exactly what a deck asks for that this build cannot
 * serve, which is what the preview fetches before it renders.
 *
 * The answer comes from the plugin that renders code (`contributes.codeRenderer`,
 * lib/plugins/code/shared/highlighter.js), which owns highlight.js and loads each
 * grammar the first time a fence names it. In Node every highlight.js language is
 * loadable, so `has` is true for all of them; in a browser bundle only the ones
 * registered so far. With no code plugin in the build, nothing can be colored.
 *
 *   has(name)            can this build color `name` (canonical or alias)?
 *   list()               every language it can color, canonical names
 *   needed(markdown)     the distinct fence tags a deck asks for, in order
 *   missing(markdown)    the subset of needed() it cannot serve — what to fetch
 *   spans(code, name)    `[{ from, to, cls }]`, each token's range in `code`: the
 *                        same highlight call a fence gets, read back as offsets for
 *                        a surface that cannot take HTML (the Compose editor). One
 *                        highlighter for both, so the editor's tokens are the
 *                        export's (HARD RULE #1). `[]` when it cannot color it.
 *   register(name, def)  teach it one grammar (a fetched one); never throws
 */
const NO_LANGUAGES = Object.freeze({
  has: () => false,
  list: () => [],
  needed: () => [],
  missing: () => [],
  spans: () => [],
  register: () => false,
});
const { fenceLanguages, missingLanguages } = require('../core/fence-languages');
// The plugin answers what it can color; the engine walks the deck's fences for what a deck asks for (needed, missing).
function languagesOf(colors) {
  if (!colors) return NO_LANGUAGES;
  return Object.freeze({
    has: colors.has,
    list: colors.list,
    needed: (markdown) => fenceLanguages(markdown),
    missing: (markdown) => missingLanguages(markdown, { getLanguage: colors.has }),
    spans: colors.spans,
    register: colors.register,
  });
}
const languages = languagesOf(codeHighlighter()?.languages);

/**
 * Build a fresh engine. Each engine owns its markdown-it instance and a
 * ThemeStore. `globalBase` is reserved for front-matter directives, which
 * render() supplies per call (see below) — the instance is rebuilt per render
 * so front-matter globals seed the pipeline correctly, matching marp-core's
 * per-render directive resolution.
 */
/**
 * The plugin host's configuration, from `createEngine`'s options.
 *
 *   plugins: { disabled: ['name', …], options: { name: { … } } }   the general form
 *   plugins: { defaults: ['name', …] }                               the default set (all shipped)
 *   math: false                                                      the plugin math, disabled
 *   mathOutput: 'html' | 'htmlAndMathml' | 'mathml'                  KaTeX's output mode
 *
 * `math` and `mathOutput` predate the plugin system and stay supported: every caller that sets
 * them keeps working, and this is the ONE place the engine maps an option onto a plugin by name.
 * `key` is part of both parser memo keys, so two configurations never share a markdown-it
 * instance.
 */
/**
 * A host's default set must name real plugins: `admitPlugins` drops a name it does not know, so a
 * typo (`['mermiad']`) would otherwise narrow the set to nothing, silently — the CLI's
 * `--default-plugins` refuses one for the same reason.
 */
function checkPluginNames(what, names) {
  if (!Array.isArray(names)) throw new TypeError(`${what} must be an array of plugin names`);
  const known = new Set(PLUGINS.map((p) => p.name));
  const unknown = names.filter((n) => !known.has(n));
  if (unknown.length) throw new TypeError(`${what}: no plugin is named ${unknown.map((n) => JSON.stringify(n)).join(', ')} (plugins: ${[...known].join(', ')})`);
}

function pluginConfigFor(opts) {
  const general = opts.plugins || {};
  if (general.disabled !== undefined && !Array.isArray(general.disabled)) {
    throw new TypeError('createEngine: `plugins.disabled` must be an array of plugin names');
  }
  if (general.defaults !== undefined) checkPluginNames('createEngine: `plugins.defaults`', general.defaults);
  const disabled = Object.freeze([...new Set([...(general.disabled || []), ...(opts.math === false ? ['math'] : [])])].sort());
  // The DEFAULT SET (plugin-system §9 decision 6): every shipped plugin unless the host narrows it.
  // Which plugins a render installs is decided per deck from it (`admitPlugins`, below), so it is
  // not part of `key`: the parser memo keys on the resolved set instead.
  const defaults = general.defaults === undefined ? undefined : Object.freeze([...new Set(general.defaults)]);
  // A DEEP, FROZEN copy, read once: the options are part of the parser memo key, so a caller
  // mutating its own object after `createEngine` must not reach a later build under the same key.
  const options = JSON.parse(JSON.stringify(general.options || {}));
  if (opts.mathOutput !== undefined) options.math = { ...(options.math || {}), output: opts.mathOutput };
  for (const v of Object.values(options)) Object.freeze(v);
  return { disabled, defaults, options: Object.freeze(options), key: JSON.stringify(options) };
}

/**
 * A name in the deck's `plugins:` import list that no plugin has. The deck still renders — an
 * import list only ever adds — but never silently: a typo (`plugins: [mermiad]`) would otherwise
 * read as an instruction obeyed. Present only when there is one, like every render diagnostic.
 */
function unknownPluginDiagnostics(unknown) {
  return unknown.map(({ name, malformed }) => ({
    id: 'plugin/unknown-plugin',
    plugin: name,
    message: malformed
      ? `"${name}" in this deck's plugins: list is not a plugin name; it is ignored.`
      : `No plugin is named "${name}"; this deck's plugins: list names it, and it is ignored.`,
  }));
}

/**
 * THE ONE PREAMBLE every engine door runs on the author's text (render, geometry, the pane probe, the token seam), so
 * no door can forget a step and read a deck differently from the others (a door that skipped the source hooks would
 * leave every slide-metadata record inert there). In order: LF line endings and no BOM (#1357: a lone CR rendered
 * 118 of 119 decks differently); the source hooks (lib/engine/source-hooks.js: `meta`'s door compiles records before
 * anything reads the deck), reporting into `sink` when the door collects diagnostics; then a Marp bundle's settings
 * block folded into the front matter (lib/core/settings-block-fold.js, a no-op on every other deck).
 *
 * ONLY A STRING IS TOUCHED: a Buffer, an array or an object reaches the caller unchanged and fails LOUDLY there. A
 * blanket `String(markdown ?? '')` was tried and reverted, because it turned that `TypeError` into a silent render of
 * `[object Object]` as a slide.
 */
function prepareSource(markdown, sink) {
  if (typeof markdown !== 'string') return markdown;
  const lf = markdown.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  return foldSettingsBlock(runSourceHooks(lf, sink));
}

// The default preview's dark twin, served from the precomposed Cuoio sheet plus the rule its wrapper adds (render()).
const PREPARED_DARK = 'cuoio-dark';
let darkRule;
/** `:root{color-scheme:dark}` packed onto the slide, the way composing `cuoio-dark` packs it. Built once. */
function preparedDarkRule() {
  if (darkRule === undefined) darkRule = packTheme(':root{color-scheme:dark}');
  return darkRule;
}

function createEngine(opts = {}) {
  const themes = new ThemeStore();
  const pluginConfig = pluginConfigFor(opts);

  // `geom` is passed in rather than resolved here: it is the ONLY thing this function reads from the
  // mutable ThemeStore, so the parser memo has to resolve it anyway to key on it (see `memoizedMd`),
  // and resolving it twice per miss would be pure waste.
  function buildMd(globalBase, geom, off) {
    // 'commonmark' preset to match Marpit (lib/marpit.js: new MarkdownIt(
    // 'commonmark')). The default preset leaves empty edge text tokens around
    // emphasis that the commonmark preset's inline post-processing removes —
    // the plugins' `children[0].type === 'strong_open'` guards depend on the
    // clean shape. Then re-enable the GFM surface marp-core uses.
    const md = new MarkdownIt('commonmark', {
      html: true,
      // marp-core sets `breaks: true` — soft line breaks render as <br>. The
      // commonmark preset defaults it off, which dropped the <br> on multi-line
      // blockquotes/paragraphs (the parity sweep caught a math `stats` slide
      // whose CI/p-value lines collapsed onto one line vs marp's two).
      breaks: true,
    });
    md.enable(['table', 'strikethrough']);
    // No html_inline guard: markdown-it 14.3.3 scans an inline comment with one `indexOf` and
    // stops looking after the first unclosed one, so a paragraph of unclosed `<!--` is linear
    // upstream (GHSA-vfgh-jcmw-g37q). test/unit/core/closed-comments.test.js holds the bound.
    // `</style >` closes a RAWTEXT block, so it cannot swallow the next slide separator (#2052).
    tolerateRawtextClose(md);
    // An author's raw HTML may not carry the attributes the split and Fluid stamp as their own
    // (`data-split-*`, `data-fluid-*`): downstream code trusts them (lib/core/reserved-attrs.mjs).
    guardReservedAttrs(md);
    // Resolve the deck's orientation once (deck-wide @size) and hand it to the
    // slide pipeline, which stamps `data-orientation` on each <section> so
    // portrait/square layouts can reflow the landscape grids (lib/layouts/…).
    // Landscape stays unstamped → byte-identical. Same orientationFor the
    // scaffold + emulator + runtime use, so every path agrees.
    const orientation = orientationFor(geom).name;
    // The 4-value family from the SAME geometry — layouts key their reflow
    // tier off `data-family` (Frames already did), so the leaf and the frame read
    // one stamp derived from one measurement of the DECK box (#1218).
    const w = parseFloat(geom.width); const h = parseFloat(geom.height);
    const family = familyFor(Number.isFinite(w) && Number.isFinite(h) && h > 0 ? w / h : 16 / 9);
    installSlidePipeline(md, globalBase, {
      // While a render uses the precomposed preview sheet, the themes it serves count as known: the two it was composed
      // from, and the dark twin it serves with one rule added.
      isThemeKnown: (name) => themes.has(name) || (activePrimaryPreview && (name === 'feybon' || name === 'cuoio' || name === PREPARED_DARK)),
      orientation,
      family,
      aspect: aspectStamp(w / h),
    });
    installSampleImages(md);
    // Every in-tree plugin (lib/plugins/), in dependency order: its syntax rules and the renderers
    // for the tokens they emit. Math's `$`/`$$` is the first. The host installs them; this file
    // names no plugin (engineering/decisions/2026-09-27-plugin-system.md).
    // WHICH plugins is decided per deck, before this parse (`admitPlugins`): `off` is every plugin
    // the deck's routes did not load, plus every one the host switched off.
    installPlugins(md, { disabled: off, options: pluginConfig.options, family });
    // The inline-code dispatcher reads this to leave a plugin's kinds (`^{…}`) and services (a
    // pill's `icon=`) alone on a deck that did not load the plugin (lib/core/inline-code-directives.js).
    md.feybonPluginsOff = new Set(off);
    for (const plugin of FEYBON_PLUGINS) md.use(plugin);
    panes.installPaneSplit(md, { family });
    panes.installPanes(md);
    // Last: a slide's marker for its place in the deck (lib/engine/positional.js), after every class writer.
    positional.installPositionMark(md);
    return md;
  }

  // ── Parser memo — the markdown-it instance, reused across renders ──────────────────────
  // `buildMd` is a pure function of `globalBase` (plus this engine's fixed `opts`), and it is not
  // cheap: a fresh markdown-it, a geometry/orientation/family resolution, the slide pipeline, the
  // background-image pass, every lib/plugins plugin, the Mermaid highlight grammar, and every FEYBON_PLUGINS rule —
  // rebuilt on EVERY render. It is a roughly FIXED cost, so what it is worth scales inversely with
  // deck size. Measured by forcing a miss without changing the render — alternate two theme names of
  // identical geometry, so the key moves and nothing else does (Node, 1x CPU, p50 of 80 renders):
  // one slide 2.07 -> 1.73ms (saves 0.35ms, 17% of the render); 10 slides saves 0.20ms (8%); 40
  // prose slides saves 0.11ms (3%); the 117-slide gallery is within noise at ~44ms. Reproduce with
  // .scratch/memo-saving.mjs.
  //
  // This is the ONE lever that makes the preview's typing path faster than it was before the
  // deck-context change rather than merely level with it: typing must re-render the edited slide,
  // so no caching design can do less work than one slide render — the only way to win is to make
  // that render cheaper. It pays on every path (CLI, export, Playground, Studio), not just here.
  //
  // SOUNDNESS. Reuse is only safe if a markdown-it instance carries no state across renders.
  // `md.render()` builds a fresh `state` per call, and the plugins' core rulers reset per document
  // (`glossaryRange` resets on `feybon_slide_open`), but "no cross-render state" is a property to
  // VERIFY, not to assume — and it was unverifiable until the `<defs>` id sequences became
  // render-scoped, because the renderer was not deterministic in the first place. It is now, so
  // the guard is a byte-comparison over every committed deck: see
  // test/unit/engine/parser-memo.test.js.
  //
  // ONE entry, keyed on the full input set, replaced on any miss — a deck-switch or a theme change
  // rebuilds. Keeping one entry (rather than a map) bounds memory to a single parser and matches
  // the access pattern: a preview or a CLI run renders the same deck repeatedly.
  let mdMemo = null;
  // THE PLUGINS OFF FOR THE RENDER IN FLIGHT, from `admit()`: every public door that parses calls
  // it first, and the parser memos key on it. Rendering is synchronous, so one slot is exact.
  let renderOff = pluginConfig.disabled;
  /**
   * Decide which plugins this deck loads (lib/plugins/host-grammar.mjs `admitPlugins`: the default
   * set, the deck's `plugins:` import list, the plugins its slide classes require; less what the
   * host switched off) and hold the answer for the parse that follows. On the default set every
   * plugin is admitted, so `off` is exactly the host's switch, as before plugins loaded explicitly.
   */
  function admit(markdown, defaults = pluginConfig.defaults, external = []) {
    const admission = admitPlugins(markdown, { defaults, disabled: pluginConfig.disabled, external });
    renderOff = admission.off;
    return admission;
  }
  function memoizedMd(globalBase) {
    // The key must cover everything `buildMd` reads, and that includes MUTABLE STATE OUTSIDE
    // `globalBase`: `buildMd` bakes the deck's orientation + family into the slide pipeline, and
    // both are pure functions of `themes.geometryFor(theme, size)` — a resolution against a store
    // that live surfaces RE-REGISTER before every render (`addThemes` overwrites by name so an
    // edited theme takes effect at once — single-slide-render.ts, theme-studio.js). Without the
    // geometry in the key, a theme whose `@size` changed hits a memo holding a parser built for the
    // OLD box: width/height update while `data-orientation`/`data-family` do not, silently
    // disabling every family-keyed reflow rule.
    //
    // Keyed on the RESOLVED GEOMETRY, not on a store mutation counter, and the difference is the
    // whole value of the memo. A counter invalidates on every `add`, and the live-theme surfaces
    // re-register the SAME bytes on every render — so a counter key misses 100% of the time on
    // exactly the surface this memo exists for (measured: ~1.3ms of parser rebuild handed straight
    // back). The geometry is what `buildMd` actually consumes, so it invalidates precisely when the
    // baked stamps would change and stays warm through a no-op re-registration. Resolving it costs
    // ~0.03ms and is not extra work on a miss: `buildMd` takes it as an argument.
    //
    // The store's other input, `isThemeKnown`, is a live closure evaluated during parse, so it
    // reads current state and needs no key coverage.
    // Found by the adversarial trio; regression-tested in test/unit/engine/parser-memo.test.js.
    const geom = themes.geometryFor(globalBase.palette || 'feybon', globalBase.size);
    const key = `${JSON.stringify(globalBase)}|${pluginConfig.key}|${renderOff.join(',')}|${geom.width}x${geom.height}`;
    if (mdMemo && mdMemo.key === key) return mdMemo.md;
    mdMemo = { key, md: buildMd(globalBase, geom, renderOff) };
    return mdMemo.md;
  }

  // THE PANES' BOX — the host's stage, less what the host keeps above and below it. Only a
  // `wide` deck lays panes out (a square, portrait, story or mobile deck splits them into slides,
  // lib/core/panes.js `installPaneSplit`), so every figure is at `--canvas-scale` 1. Measured in
  // Chromium (engine sheet, `.fey-panes` box): the stage is 90% of the slide's width; its height
  // is the slide's less a base band (the title and the stage's own padding), less an eyebrow, a
  // subtitle, a Key Insight or a below-note when the host has one. The four add up (hd: 244px
  // measured against 252 summed), and each is a fraction of the slide WIDTH, since type and
  // spacing scale with it (hd and 4K agree to 0.1%):
  //   base .2195 · eyebrow .0297 · subtitle .0352 · Key Insight .0789 · note .0531
  // Each band is ONE line. A title, subtitle, Key Insight or note that wraps takes a further line
  // per line, counted from its text length (the carve hands it over, lib/core/panes.js `chrome`)
  // against a measured one-line capacity, in characters per 1000px of width:
  //   title 48.4 (line .035) · subtitle 53.9 (.035) · Key Insight 75.8 (.0251) · note 75.8 (.0284)
  // The count takes 90% of the capacity, because real text runs wider than the measured words and
  // a model that errs TALL is the costly direction: a chart canvas taller than its real box
  // letterboxes and shrinks its labels. The rest of the error is the runtime measurement,
  // followups.d/2376-p2-measure-pane-size-at-runtime.md.
  const STAGE_W = 0.9;
  // The figures live once, in lib/core/pane-spec.js `SLIDE_BANDS`, which the linter's pane budget
  // reads too (`chromeBudget`).
  const BANDS = paneSpec.SLIDE_BANDS;
  const WRAPS = { title: ['lineTitle', 'cplTitle'], subtitle: ['lineSubtitle', 'cplSubtitle'], insight: ['lineInsight', 'cplInsight'], note: ['lineNote', 'cplNote'] };

  /** The px a chrome element of `chars` characters takes beyond its one measured line, set in
   *  a measure `lineW` wide (the stage's; a pane's own, for a coda that stays in a pane). */
  function extraLines(W, bands, key, chars, lineW = W) {
    if (!chars || !WRAPS[key]) return 0;
    const [line, cpl] = WRAPS[key];
    const perLine = Math.max(1, bands[cpl] * (lineW / 1000) * 0.9);
    return (Math.ceil(chars / perLine) - 1) * W * bands[line];
  }
  // The gutter between panes as a fraction of the slide WIDTH — `--sp-2xl` (5cqi) side by
  // side, `--sp-xl` (3.75cqi) stacked, as lib/forms/cell/pane/pane.css sets them.
  const PANE_GAP_FRAC = { side: 0.05, stack: 0.0375 };

  function stageBox(geom, chrome = {}) {
    const W = parseFloat(geom.width);
    const H = parseFloat(geom.height);
    const bands = BANDS;
    let h = H - W * bands.base - extraLines(W, bands, 'title', chrome.title);
    for (const k of ['eyebrow', 'subtitle', 'insight', 'note']) {
      if (chrome[k]) h -= W * bands[k] + extraLines(W, bands, k, chrome[k]);
    }
    return { w: W * STAGE_W, h: Math.max(h, H * 0.2) };
  }
  const paneMdMemo = new Map();

  // A PANE'S HEAD — the `###` title (its label) and subtitle set above a pane (lib/core/panes.js
  // `paneHeadOf`) — takes height from the pane, never from the slide: the cell the ratio sizes
  // holds both. The measured heights live in ONE place, lib/core/pane-spec.js `PANE_HEAD`, which the
  // linter's pane budget reads too. A title or subtitle that WRAPS takes a line per line, counted
  // from its length against the measured capacity at the pane's width, 90% of it like the host's.
  // Side by side the title and the subtitle each take a row across both panes (pane.css), so a
  // titled pane gives up the taller entry of each row; a pane with no visible head gives up
  // nothing. Stacked, each pane gives up its own. Checked against the real layout: a 1280 slide
  // with a subtitle on one pane measures a 367.6px pane and models 368.3.
  const HEAD = paneSpec.PANE_HEAD;
  /** A head's two parts in px: `{ title, subtitle }`, each 0 when absent. (An eyebrow pill is
   *  folded into the title by the carve, lib/core/panes.js `paneHeadHtml`.) */
  function headParts(W, head, paneW) {
    if (!head) return { title: 0, subtitle: 0 };
    const lines = (chars, cpl) => Math.max(1, Math.ceil(chars / Math.max(1, cpl * (paneW / 1000) * 0.9)));
    return {
      title: W * HEAD.title * lines(head.title, HEAD.cplTitle),
      subtitle: head.subtitle ? W * HEAD.subtitle * lines(head.subtitle, HEAD.cplSubtitle) : 0,
    };
  }

  function paneGeometry(geom, layout, index, chrome) {
    const { w, h } = stageBox(geom, chrome);
    const W = parseFloat(geom.width);
    const share = (index === 0 ? layout.a : layout.b) / 100;
    const gap = W * PANE_GAP_FRAC[layout.direction === 'stack' ? 'stack' : 'side'];
    const heads = chrome?.heads || [];
    const sum = (p) => p.title + p.subtitle;
    if (layout.direction === 'stack') {
      const cell = (h - gap) * share;
      const own = sum(headParts(W, heads[index], w));
      return { width: `${w}px`, height: `${own ? Math.max(cell - own - W * HEAD.gap, cell * 0.3) : cell}px` };
    }
    const width = (w - gap) * share;
    if (!heads[index]) return { width: `${width}px`, height: `${h}px` };
    // Side by side the title and the subtitle each take a row across both panes
    // (lib/forms/cell/pane/pane.css), so each row is as tall as its taller entry.
    const parts = [0, 1].map((i) => headParts(W, heads[i], (w - gap) * ((i === 0 ? layout.a : layout.b) / 100)));
    const row = ['title', 'subtitle'].reduce((n, k) => n + Math.max(parts[0][k], parts[1][k]), 0);
    return { width: `${width}px`, height: `${Math.max(h - row - W * HEAD.gap, h * 0.3)}px` };
  }

  // A chart PANE's canvas, in the user units a full-slide chart is drawn in (cartesian.js
  // VIEW: 320x180 landscape, 320x300 portrait). One unit is the px a full slide's chart gets
  // per unit — the smaller of its stage-to-canvas ratios, since a slide chart letterboxes with
  // `meet` — so the pane's box divided by it is a canvas whose labels print at the slide's
  // size. The chart then lays out for the pane (a shorter plot, fewer ticks, wrapped labels)
  // instead of the slide's drawing scaled down into it. Stamped as `data-pane-view` on the
  // pane's section, where the host chart frame reads it (lib/transformers/chart-frame.js); no ordinary slide has it.
  function paneView(hostGeom, paneGeom) {
    // The FULL slide's chart scale is set by a title-only slide's stage: that is the box a chart
    // slide draws into, so its labels are the size a pane's labels should match.
    const { w: stageW, h: stageH } = stageBox(hostGeom);
    const view = orientationFor(hostGeom).name === 'portrait' ? { w: 320, h: 300 } : { w: 320, h: 180 };
    const unit = Math.min(stageW / view.w, stageH / view.h);
    const round = (n) => Math.round(n * 10) / 10;
    return `${round(parseFloat(paneGeom.width) / unit)} ${round(parseFloat(paneGeom.height) / unit)}`;
  }

  // A pane that CLAIMED the slide's Key Insight or note (lib/core/panes.js) draws it inside
  // itself, so its chart gets the pane's box less that band — the same measured heights the
  // host would have given up.
  function claimedBox(hostGeom, geom, claimed) {
    if (!claimed || !(claimed.insight || claimed.note)) return geom;
    const W = parseFloat(hostGeom.width);
    let h = parseFloat(geom.height);
    const bands = BANDS;
    // Set in the pane's width, which is the stage's share of the slide's (0.9 × W on a slide).
    const lineW = parseFloat(geom.width) / STAGE_W;
    if (claimed.insight) h -= W * bands.insight + extraLines(W, bands, 'insight', claimed.insight, lineW);
    if (claimed.note) h -= W * bands.note + extraLines(W, bands, 'note', claimed.note, lineW);
    return { ...geom, height: `${Math.max(h, parseFloat(geom.height) * 0.3)}px` };
  }

  // The plugin diagnostics of the render in progress — a fresh array per `render()` (below), handed
  // to every markdown-it env of that render so the plugin host can record a declared diagnostic
  // (lib/plugins/host.js). Rendering is synchronous, so one slot per engine is exact.
  let pluginDiagnostics = [];

  function renderPane(pane, layout, globalBase, baseUrl, source, chrome, references) {
    const hostGeom = themes.geometryFor(globalBase.palette || 'feybon', globalBase.size);
    const geom = paneGeometry(hostGeom, layout, pane.index, chrome);
    // The deck-wide running chrome belongs to the host slide, never to a pane.
    const paneBase = { ...globalBase };
    for (const k of ['header', 'footer', 'pagination']) delete paneBase[k];
    // `buildMd` reads the geometry only to derive orientation + family, so a pane parser
    // is keyed on that pair: two panes of the same shape share one parser.
    const w = parseFloat(geom.width);
    const h = parseFloat(geom.height);
    const key = `${JSON.stringify(paneBase)}|${pluginConfig.key}|${renderOff.join(',')}|${orientationFor(geom).name}|${familyFor(w / h)}|${aspectStamp(w / h)}`;
    let md = paneMdMemo.get(key);
    if (!md) {
      md = buildMd(paneBase, geom, renderOff);
      // One entry per pane shape a deck uses; bounded by the four families × orientations.
      if (paneMdMemo.size > 16) paneMdMemo.clear();
      paneMdMemo.set(key, md);
    }
    // A pane is its layout's BODY: no pagination, header or footer of its own, and no
    // heading — the HOST owns the only title. The chart family's wrap frames a pane's figure
    // without one (`extractChartBody`'s headless mode, keyed on the `data-pane-view` stamped
    // below), so a chart pane needs no stand-in heading.
    const cls = panes.paneForm(pane.cls);
    // A marker's words after its layout are that layout's modifiers
    // (`<!-- _pane: team-profile sides -->`), carried as a slide's `_class` would carry them.
    const modifiers = (pane.modifiers || []).map((m) => ` ${m}`).join('');
    const src = `<!-- _class: ${cls}${modifiers}${pane.cards ? ` ${pane.cards}` : ''}${pane.tableReflow ? ` ${pane.tableReflow}` : ''} -->\n\n${pane.markdown}\n`;
    // The deck's front matter rides along, so a deck-wide register (`drawing: sketch`, a
    // deck `class:`) reaches the pane's layout as it reaches every slide.
    // The deck's front matter, by the island's fence, ending in a line end so the pane's body starts on its own line.
    const fmBlock = frontMatterMatch(source || '')?.[0];
    const fm = fmBlock ? [/[\r\n]$/.test(fmBlock) ? fmBlock : `${fmBlock}\n`] : null;
    // `paneBody`: this render is a pane's body, lifted into a `<fey-pane>` of the host slide, so it is
    // not a slide and wears no chart finish of its own (plugins.js `chart_finish_stamp`): the host
    // section carries the deck's or the slide's finish, and the finish rules reach every mark beneath it.
    // `references`: the deck's link reference definitions (`[x]: url`), which markdown-it gathered from the whole deck. A
    // pane's body is its own render, and its source holds no definition (markdown-it emits no token for one, so the carve
    // has none to copy), so `[text][x]` in a pane resolves only against the deck's, as anywhere else on a slide. Shared,
    // not copied: with no definition of its own, the pane's render never adds to the table.
    let html = md.render(src, { paneBody: true, markdown: (fm ? fm[0] : '') + src, references, pluginDiagnostics, plainFences: activeCodeFences?.names, baseUrl, samplesUrl: activeSamplesUrl, assetUrls: activeAssetUrls, assetAlts: activeAssetAlts, imageSize: activeImageSize });
    html = html.replace(/<section(?=[\s>])/, `<section data-pane-view="${paneView(hostGeom, claimedBox(hostGeom, geom, pane.claimed))}"`);
    html = applyFormToHtml(html);
    html = applyAllToHtml(html, { baseUrl, codePackages: activeCodePackages, codeFences: activeCodeFences, pluginsOff: renderOff });
    return html;
  }

  // The caller's code-package hook for the render in progress (`opts.codePackages`), read by the
  // registry's code-packages slot in the deck render AND in every pane's; null otherwise, which
  // leaves that slot a no-op (lib/transformers/code-packages.js).
  let activeCodePackages = null;
  // The caller's plugin-fence door for the render in progress (`opts.codeFences`: `{ names, run }`),
  // read by the registry's LAST slot and by the highlighter, which leaves each name in `names` plain
  // (lib/transformers/code-fences.js). Null otherwise.
  let activeCodeFences = null;
  // The render's `opts.samplesUrl` (where `sample:` images resolve), set and cleared beside it.
  let activeSamplesUrl = null;
  // The render's `opts.assetUrls` (the host's name → URL map for `asset:<name>` Library photos), same lifetime.
  let activeAssetUrls = null;
  // The render's `opts.assetAlts` (name → description for `asset:<name>` photos), filled into an empty alt.
  let activeAssetAlts = null;
  // `opts.imageSize(url)` → `{ w, h }` or null: a host that can read a picture's header before it loads (the CLI) hands it in,
  // so a media figure's box is known before the bytes arrive (engineering/decisions/2026-10-16-media-plugins.md §4.11).
  let activeImageSize = null;
  // Will this render be split by MEASUREMENT? Then a chart or diagram's coda leaves its slide for the run's closing page on
  // a phone page (fit-measure.js `insightCrowds`), and a chart is drawn for the room the coda frees
  // (lib/plugins/chart-family/shared/chart-phone.js `codaMoves`). The deck's `fit:` decides it (resolve-fit.js
  // `fitPacks`), unless the host says: the CLI's `--fit-pack` measures any deck (`measured: true`), and a surface that
  // shows a slide unsplit (the Studio's Present and slide overview) passes `measured: false`, so its chart keeps the room
  // its coda takes there (red team, 2026-11-22).
  let activeMeasured = false;
  let activePrimaryPreview = false;

  function renderHtml(body, globalBase, source, baseUrl, stats, page) {
    // Start this render's `<defs>` id space (lib/core/render-ids.js). The chart kernels mint
    // gradient ids from shared sequences whose purpose is uniqueness WITHIN a document; they
    // used to be module-level, i.e. process-scoped, which made render() non-deterministic
    // across calls — rendering one deck twice produced different bytes on 24 of 112 committed
    // decks. Byte-determinism is the precondition for any render cache's
    // `incremental === whole` guard, so it is fixed at the source rather than normalized away.
    // A single-render process (CLI, export) is byte-identical: its first render started at 1
    // and still does.
    //
    // The source goes in because predictable ids are squattable ids: raw HTML in the deck can
    // declare `<radialGradient id="pie-wedge-1">` on an earlier slide and SVG's first-def-wins rule
    // then repaints the real chart. `resetRenderIds` shifts the whole namespace behind a probed
    // prefix when — and only when — the source mentions a minting family, so ordinary decks keep
    // their exact bytes. See lib/core/render-ids.js.
    // `page?.offset` scopes the minted ids to the shown slide's ABSOLUTE deck position, so a slide
    // rendered alone emits the same ids as that slide inside its deck. Absent on every export and
    // CLI render (none supplies a position), where the offset is 0 and a whole-deck render numbers
    // its slides 1..N off its own sections — the case that was already right.
    resetRenderIds(source || body, page?.offset);
    // Opt-in per-stage timing (stats truthy → the perf overlay asked for it).
    // Every timing read is guarded by `stats`, so a normal render is unchanged.
    const tAll = stats ? performance.now() : 0;
    const md = memoizedMd(globalBase);
    const tParse = stats ? performance.now() : 0;
    // An EXPORT-SETTINGS block belongs to whoever produced the deck we were handed,
    // not to this render — strip it before anything else sees it.
    //
    // This is the half the block's first cut missed. It fixed RE-EXPORT inheritance
    // (withRuntimeScripts rebuilds the trailer) but not RENDER inheritance, and the
    // block rides in the SOURCE TEXT: open a bundle's own `.md` — which its README
    // invites, and which "a deck a recipient sent back" describes — and every future
    // render of that text inherited the old export's level. Measured on a real
    // `--fluid` viewer built from an `off` bundle: the emulator printed
    // "⚠ OVERFLOW … is CLIPPED" and the artifact drew NOTHING, because a Marp export
    // nobody re-ran had said `off`. At the default it is just as wrong the other way
    // — a live preview silently downgrades from `author` to `reader` and loses the
    // Fix-Me overlays and the type-floor alarm.
    //
    // Same shape as `stripDebugAttrs` (lib/engine/debug-attrs.js): a marker from one context must not ride
    // into another. lib/core/export-settings.js.
    body = withoutExportSettingsBlock(body);
    // env.markdown carries the ORIGINAL source (front matter included) so the
    // front-matter readers — deckClassPropagate, applyDeckLogoToHtml — see it
    // even though the body we parse has the front matter stripped. Matches the
    // env marp-cli/marpit populate.
    // `page` rides the ENV, not the pipeline's install options: the markdown-it instance is
    // MEMOIZED across renders (memoizedMd), so anything baked into a plugin closure would be
    // served stale on a hit — a preview would keep printing the first slide's number for every
    // slide it later showed. The env is rebuilt per `md.render` call, so it is the only correct
    // home for per-render state.
    // `feybonPanes` collects the slides the panes rule carved (lib/core/panes.js); a deck
    // with no `<!-- pane: -->` marker leaves it empty and renders byte-identical markup.
    const env = { markdown: source, page, positional: positional.wantsPositional(source), feybonPanes: [], pluginDiagnostics, plainFences: activeCodeFences?.names, baseUrl, samplesUrl: activeSamplesUrl, assetUrls: activeAssetUrls, assetAlts: activeAssetAlts, imageSize: activeImageSize, measured: activeMeasured };
    let html = md.render(body, env);
    // Parse bucket = the source lift + the markdown-it pass (all 12 ruler plugins
    // + math + fence rendering run opaquely inside md.render).
    if (stats) stats.parseMs = performance.now() - tParse;
    // HTML-stage transforms — identical order to the engine's render path.
    // Form toggle runs FIRST so the registry's masthead-lift + the Tile
    // injectors below all see the resolved `form` class.
    html = applyFormToHtml(html);
    // `baseUrl` lets the logo-marks transform resolve a mark's relative mask URL
    // against the asset base (web preview); other transforms ignore the ctx.
    const tTransforms = stats ? performance.now() : 0;
    // `metaLines`: the deck's `meta:` Tile docks in the masthead after this pass (below), and a chart on a phone page
    // sizes its box by the masthead it will sit under (lib/plugins/chart-family `formBoxPx`). Whether the render is
    // measured rides each section as `data-coda-moves` (slides.js, from `env.measured`), not this ctx.
    html = applyAllToHtml(html, { baseUrl, codePackages: activeCodePackages, codeFences: activeCodeFences, pluginsOff: renderOff, metaLines: metaTile.lineCount(source) }, stats);
    // PANES — render each carved pane as an ordinary one-slide deck of its layout,
    // AFTER the host's transforms, with its SVG ids scoped to the host slide's number, so a
    // slide's ids never depend on the panes of a later slide.
    if (env.feybonPanes.length) {
      for (const c of env.feybonPanes) {
        pinRenderSlide(c.section);
        try {
          for (const p of c.panes) {
            p.html = renderPane(p, c.layout, globalBase, baseUrl, source, c.chrome, env.references);
            p.headHtml = panes.paneHeadHtml(md, p.head, env.references);
          }
        } finally {
          pinRenderSlide(null);
        }
      }
      html = panes.embed(html, env.feybonPanes);
    }
    if (stats) stats.transformsMs = performance.now() - tTransforms;
    html = metaTile.applyToHtml(html, source);
    // `deckSection` is the caller-supplied SECTION position ({ index, total }) of a document
    // holding only part of the deck — which divider-delimited section the shown slide sits in,
    // and how many the deck has. Both tiles derive that by walking every section, which is why a
    // preview showing ONE slide of a deck with dividers had to re-render the WHOLE deck on every
    // keystroke. Supplying it is the same trade the page number makes. Undefined on every
    // full-deck and export path, where the walk is correct and stays byte-identical.
    const deckSection = page?.deckSection;
    html = progressTile.applyToHtml(html, { deckSection });
    html = watermarkTile.applyToHtml(html, { deckSection });
    // Wrap image prose in .image-text + inject the scrim, per section (runs after
    // the tile injectors so it sees the resolved section structure).
    html = applyImageStructure(html);
    // Inject the `.finish-layer` wrapper as the first child of every finish section
    // (matches on the `finish` class), and stamp the deck-wide `finish:` strength and mask
    // inline (strength). MUST run AFTER applyImageStructure: wrapImageText folds
    // any non-header/bg/footer child into `.image-text`, which would bury a
    // `.finish-layer` injected earlier and break `section.finish > .finish-layer` on
    // image+finish slides. Finish-restraint work (#669).
    html = applyFinishLayerToHtml(html, source);
    // The deck logo (`logo:`), LAST of the section-level chrome injectors, so it lands
    // as the section's FIRST child — the position the runtime's DOM mirror produces
    // (`insertBefore(img, section.firstChild)`), the one the docs and the parity test
    // state, and the one the marker-tab reserve was measured against. Running it before
    // `applyImageStructure` would fold the mark into `.image-text` on an image slide;
    // running it before `applyFinishLayerToHtml` would bury it under the finish wrapper.
    // (This call used to sit above `metaTile`, where it silently no-oped: it selected
    // slides by `data-feybon-slide`, which this engine never writes — #1652.)
    html = applyDeckLogoToHtml(html, source, page?.offset);
    // The spectrum bar as an overlay layer on the full-bleed frames (lib/core/slide-bar.js), the FIRST
    // children of the section (an unclosed author `<div>` cannot swallow them there). After the structure passes
    // above, so none of them folds it into `.image-text`.
    html = applySlideBarToHtml(html);
    const logoWhy = deckLogoRefusalFor(source);
    if (logoWhy) pluginDiagnostics.push({ key: `meta/url-scheme|logo`, id: 'meta/url-scheme', plugin: 'meta', message: `logo was dropped: ${logoWhy}.` });
    // Resolve relative inline `<img>` srcs (a logo-wall mark, any prose image)
    // against the asset base — same as a placed photo. A no-op without a
    // baseUrl (the CLI/emulator path), so exported bytes are untouched; the web
    // preview passes the staged samples/ base so marks load in the srcdoc iframe.
    html = bgImage.resolveInlineImageSrcs(html, baseUrl, activeSamplesUrl, activeAssetUrls);
    // Make every named chart graphic RELIABLY announced: reference each `role="img"`
    // svg's own <title>/<desc> by id. A bare child <title> is a correct name per spec
    // but the least reliable one in practice (VoiceOver/Safari and older JAWS drop it),
    // and `aria-labelledby` needs DOCUMENT-unique ids — which a per-slide kernel cannot
    // mint. Runs here, once, over the assembled document, so all three render paths
    // inherit it and the eight chart kernels stay ignorant of the id space.
    html = svgA11yNames.applyToHtml(html, page?.offset);
    // The page number as a REAL element on every paginated frame (#2206). LATE, and
    // for the same reason the berth below is last: the span must be a DIRECT CHILD of
    // the section to take its padding box as the containing block, and every transform
    // above moves loose section children into a cell (`.cell-stage`, `.image-text`,
    // `.finish-layer`). It is a no-op on a frame that already minted the element in its
    // footer Cell, so a chrome-hosting frame's markup is byte-identical to before.
    html = paginationTile.applyToHtml(html);
    // The overflow marker's berth — three empty, hidden, out-of-flow tabs per
    // slide, so no watcher has to create one (lib/core/fit-berth.js explains why
    // that matters). LAST, because the berth must be a DIRECT CHILD of the
    // section and every transform above moves slide content into cells: the Form
    // composition sweeps from the masthead band to the end of the slide into
    // `.cell-stage`, and `applyImageStructure` folds loose children into
    // `.image-text`. Anything berthed before those runs gets swallowed into the
    // box it is supposed to be reporting on.
    html = fitBerth.applyToHtml(html);
    // The running section number for `divider numbered`, stamped as an attribute the
    // stylesheet reads. It is not a CSS counter because a counter cannot cross Marpit's
    // per-slide `<foreignObject>` containers — see lib/core/section-index.js.
    html = sectionIndex.applyToHtml(html);
    // Assemble bucket = everything else in renderHtml (parser build, form toggle,
    // tile injectors, image structure, finish layer, src resolution) — the total minus
    // the two measured buckets above.
    if (stats) stats.assembleMs = performance.now() - tAll - stats.parseMs - stats.transformsMs;
    return html;
  }


  /**
   * render(markdown, theme) → { html, css, width, height }. `theme` (a
   * registered palette name) overrides the deck's own `palette:` directive,
   * matching the playground. `width`/`height` are the resolved `@size` geometry
   * in px (numbers): the browser hosts fit-scale and export against them, so a
   * `size: 4K` deck is scaled by its true 3840-wide box, not a hardcoded 1280
   * (the bug where 4K previews rendered 3× oversized + exported a cropped page).
   * `opts.styles: 'scoped' | 'flat'` names the style-delivery mode; 'flat' adds
   * `flatCss` (see the comment where it is produced).
   */
  function render(markdown, theme, opts) {
    // FFM 1.0 §2.1: a deck of a major version this engine does not read is refused, never rendered wrong. Every host
    // (the Studio, the docs preview, the CLI) gets the same answer from here: one notice slide in the deck's theme,
    // and an `ffm/major` diagnostic. The author's value is escaped, since the engine renders raw HTML.
    const refusal = ffmRefusalOf(markdown);
    if (refusal) {
      // Every ASCII punctuation mark is backslash-escaped, so the author's value is literal text: no link, no emphasis,
      // no HTML (CommonMark lets a backslash escape any of them).
      const text = refusal.message.replace(/[!-/:-@[-`{-~]/g, '\\$&');
      const head = refusal.theme ? `---\npalette: ${refusal.theme.replace(/[^\w-]/g, '')}\n---\n\n` : '';
      const out = renderDeferred(`${head}<!-- @meta{title, class=silent} -->\n\n# This deck can't be shown\n\n${text}\n`, theme, opts);
      // `ffm/version` for a line that is not a version, `ffm/major` for a major this reader does not read.
      out.diagnostics = [...(out.diagnostics || []), { id: refusal.problem === 'malformed' ? 'ffm/version' : 'ffm/major', message: refusal.message }];
      return out;
    }
    // A PHOTO'S BYTES ARE NOT READ: a payload on a line that is one markdown image rides through the render as a stand-in
    // and is put back in the output, byte for byte (lib/core/image-line-payloads.js `imageLineRanges`). markdown-it's image
    // rule copies a URL's base64 through unchanged, so the result is the one the whole text gives, without markdown-it,
    // the section splitter and the transforms each walking megabytes of it: a slide with a phone photo took 730 ms to
    // render in Node, about 10 with the payload cut (PR #3153, measured). Never in a fence, whose text a plugin may pack
    // (anima and function-plot base64 it), never on the code door's passes, which hand sections to a package, and the
    // render is redone on the whole text if any stand-in did not come out whole, where something packed or dropped it.
    // test/unit/core/payload-elision-render.test.js renders decks both ways and compares bytes.
    const door = typeof opts?.codePackages === 'function' || !!opts?.codeFences;
    const elided = typeof markdown === 'string' && !door ? elidePayloads(markdown, { rangesOf: (t) => imageLineRanges(t, boundary.boundaryParser, boundary.FRONT_MATTER) }) : null;
    if (!elided) return renderDeferred(markdown, theme, opts);
    const out = renderDeferred(elided.text, theme, opts);
    const shown = `${out.html}${out.css}${out.flatCss ?? ''}`;
    if (elided.standIns.some((standIn) => !shown.includes(standIn))) return renderDeferred(markdown, theme, opts);
    // The payloads ride in the strings (`html`, `css`, `flatCss`); a stand-in anywhere else (a diagnostic quoting the
    // line) is rare enough to pay for with a render of the whole text, which keeps the engine bundle free of an object walk.
    for (const key of Object.keys(out)) {
      const v = out[key];
      if (typeof v === 'string') out[key] = elided.restoreText(v);
      else if (key !== 'stats' && v && typeof v === 'object' && JSON.stringify(v).includes(MARK)) return renderDeferred(markdown, theme, opts);
    }
    return out;
  }

  // The host's `assetUrls` photos ride as stand-ins too (lib/engine/deferred-urls.js, #3148): the author's inline
  // `data:` text is skipped above, the host's Library map here.
  function renderDeferred(markdown, theme, opts) {
    // LARGE `data:` PHOTOS RIDE AS STAND-INS (lib/engine/deferred-urls.js). A host that hands over its Library
    // photos as `data:` URIs (the Studio's exports and Stage) made every HTML pass walk the photos' bytes:
    // 18 phone photos took one render from 0.12 s to 7.8 s and 1.1 GB. The passes see a short stand-in that
    // keeps each value's header, and the bytes go back once at the end. A stand-in a pass did not copy
    // verbatim makes `restore` return null, and the deck renders again with the bytes in place, so the
    // output is the same either way (test/unit/core/deferred-urls.test.js).
    const deferred = deferAssetUrls(opts?.assetUrls);
    if (!deferred) return renderOnce(markdown, theme, opts);
    const hostSize = typeof opts.imageSize === 'function' ? opts.imageSize : null;
    const out = renderOnce(markdown, theme, {
      ...opts,
      assetUrls: deferred.map,
      // The host's size lookup is asked about the URL it minted, never the stand-in.
      ...(hostSize ? { imageSize: (url, ref) => hostSize(deferred.realOf(url) ?? url, ref) } : {}),
    });
    const restored = restoreRender(out, deferred.restore);
    return restored ?? renderOnce(markdown, theme, opts);
  }

  /** `out` with every stand-in put back, in each string it carries; null when one did not survive a pass. */
  function restoreRender(out, restore) {
    const back = { ...out };
    for (const key of ['html', 'css', 'flatCss']) {
      if (typeof out[key] !== 'string') continue;
      const s = restore(out[key]);
      if (s === null) return null;
      back[key] = s;
    }
    if (out.diagnostics) {
      // Through JSON, so a stand-in at any depth is restored: a token and a canonical base64 body are both JSON-safe.
      const s = restore(JSON.stringify(out.diagnostics));
      if (s === null) return null;
      back.diagnostics = JSON.parse(s);
    }
    return back;
  }

  function renderOnce(markdown, theme, opts) {
    if (typeof markdown === 'string') readStats.renderChars += markdown.length;
    // LINE ENDINGS: LF, normalized HERE because this is the engine's public door and callers
    // hand it raw source. `\r\n?` covers Windows CRLF and classic-Mac lone CR. It is a no-op on
    // LF, so no already-correct deck changes a byte — measured across all 119 committed example
    // decks. CRLF already rendered identically to LF (0 of 119 differed); a lone CR did NOT
    // (118 of 119 differed), so this closes a real gap rather than being belt-and-braces.
    // See test/unit/core/line-endings.test.js, which asserts the property against THIS entry
    // point with raw un-normalized fixtures.
    //
    // ONLY A STRING IS TOUCHED — every other input reaches the rest of this function exactly as
    // it did before, so this line changes nothing but line endings. A blanket
    // `String(markdown ?? '')` was tried and reverted: it turned a caller passing a Buffer, an
    // array, or an object from a LOUD `TypeError` into a silent render of `[object Object]` as a
    // slide. That is the exact failure shape this whole change exists to remove — a wrong render
    // instead of a crash — so widening it here to save a coercion would have been self-defeating.
    pluginDiagnostics = [];
    markdown = prepareSource(markdown, pluginDiagnostics);
    // An agenda slide with a heading and no list fills itself from the deck's dividers, and a reprise
    // inside section k gains `progress-k` (lib/core/agenda-autofill.js). It fills a slide the author
    // placed, so no slide moves; the same string comes back when there is nothing to fill.
    if (typeof markdown === 'string') markdown = fillAutoAgenda(markdown);
    // `opts.pluginDefaults` narrows the default set for THIS render only — for a host that holds
    // one engine and its themes but lets the default set vary (lib/playground `setPluginDefaults`).
    // The host's `disabled` still applies. Absent, the engine's own default set.
    if (opts?.pluginDefaults !== undefined) checkPluginNames('render(): `pluginDefaults`', opts.pluginDefaults);
    // `opts.externalPlugins`: the names of the plugins the host holds that arrived as data (the code door's zip
    // plugins), so a deck that lists one is not told no plugin has that name.
    const admission = admit(markdown, opts?.pluginDefaults ?? pluginConfig.defaults, Array.isArray(opts?.externalPlugins) ? opts.externalPlugins : []);
    const { directives, body } = deckDirectives(markdown);
    const globalBase = { ...directives };
    // PAGE NUMBERS ARE ON unless the front matter says `pagination: false` (the owner's ruling, 2026-10-20). Set here,
    // on the deck's directives, not in the slide pipeline: a pane renders through the same pipeline with the deck's
    // chrome removed, and must stay unnumbered.
    if (globalBase.pagination === undefined) globalBase.pagination = 'true';
    // SANITIZE THE DECK-WIDE REGISTER AT THE DOOR. `globalBase.class` is what the
    // engine's native directive application joins onto every section
    // (lib/engine/slides.js `feybon_directives_apply`), so this is the earliest
    // point at which a token the register refuses can be kept off a slide — a
    // color-axis token superseded by `color-mode:`, or a layout name, which
    // would claim every slide's layout. Filtering HERE is what lets every
    // propagation kernel downstream stay purely additive; see
    // lib/core/deck-class-register.js for the four regressions the subtract-
    // afterwards shape produced instead.
    if (globalBase.class) {
      const admitted = deckClassValue(globalBase.class);
      if (admitted) globalBase.class = admitted;
      else delete globalBase.class;
    }
    if (theme) globalBase.palette = theme;
    // THE PRECOMPOSED PREVIEW SHEET (#3644). The Studio's first slide used to wait on fetching feybon.css
    // and the palette, registering both, and composing them here: about 300 ms of CSS work on a desktop and
    // several times that on a phone. The docs build composes the default deck's sheet with this same
    // ThemeStore (docs/scripts/sync-playground-assets.mjs), so a preview render of that deck may use it
    // instead, but only while the registry holds neither theme: once a host registers them, the store is
    // the source of truth again. The host checks `out.css === prepared.css` and renders again the normal
    // way when the engine declined.
    //
    // THE DARK TWIN rides the same sheet. `cuoio-dark` is `@import 'cuoio'; :root { color-scheme: dark; }`
    // (palettes/cuoio-dark/cuoio-dark.css), so its composed sheet is cuoio's plus that one packed rule, which
    // `preparedDarkRule()` appends. Appended, it is still the last `color-scheme` rule, as it is in the composed
    // sheet, so the cascade is the same; test/unit/engine/precomposed-preview.test.js holds both sheets to that.
    const prepared = opts?.preview && opts.preparedPreviewCss;
    const defaultPreview = (name, size) => (name === 'cuoio' || name === PREPARED_DARK) && (!size || size === 'hd');
    const usePrimaryPreview = !!(prepared && typeof prepared.css === 'string' && opts.styles !== 'flat' &&
      defaultPreview(globalBase.palette || directives.palette || 'feybon', globalBase.size || directives.size) &&
      !themes.has('feybon') && !themes.has('cuoio') && !themes.has(PREPARED_DARK));
    // Opt-in per-stage timing for the perf overlay. Undefined unless the caller
    // sets `opts.stats` (the docs overlay does so only while it's subscribed), so
    // the CLI / export / overlay-off paths run exactly as before.
    const stats = opts?.stats ? { transforms: {} } : undefined;
    // `opts.page` ({ offset, total }) is the caller-supplied DECK POSITION of a document that
    // holds only part of the deck. Set only by a surface that renders slides one at a time and
    // knows where the shown slide sits; absent everywhere else, including every export.
    // `opts.codePackages` is the caller's hook for the registry's code-packages slot: a function
    // `(html, { slideIndex, idPrefix }) → html` that captures or substitutes the sections code
    // packages claim (lib/cli/code-door.js). Absent everywhere but those two passes.
    let html;
    activeCodePackages = typeof opts?.codePackages === 'function' ? opts.codePackages : null;
    // `opts.codeFences` is the caller's plugin-fence door: `{ names: Set<string>, run: (html, { slideIndex, idPrefix }) → html }`
    // (lib/packages/code-door-fence.mjs). Absent everywhere but the door's two passes.
    activeCodeFences = opts?.codeFences && typeof opts.codeFences.run === 'function' && opts.codeFences.names instanceof Set ? opts.codeFences : null;
    // `opts.samplesUrl` is where `sample:<name>` images resolve (lib/core/bg-image.js
    // resolveAssetUrl): the CLI's `file://` lib/samples/, the website's staged copy.
    activeSamplesUrl = typeof opts?.samplesUrl === 'string' && opts.samplesUrl ? opts.samplesUrl : null;
    // `opts.assetUrls` maps a Library asset's name to a URL the host minted (a `blob:` object URL in
    // the Studio). A plain object only; anything else is no map at all.
    activeAssetUrls = opts?.assetUrls && typeof opts.assetUrls === 'object' && !Array.isArray(opts.assetUrls) ? opts.assetUrls : null;
    activeAssetAlts = opts?.assetAlts && typeof opts.assetAlts === 'object' && !Array.isArray(opts.assetAlts) ? opts.assetAlts : null;
    activeImageSize = typeof opts?.imageSize === 'function' ? opts.imageSize : null;
    activeMeasured = typeof opts?.measured === 'boolean' ? opts.measured : fitPacks(frontMatterMatch(markdown || '')?.[1] || '');
    const previousPrimaryPreview = activePrimaryPreview;
    activePrimaryPreview = usePrimaryPreview;
    try {
      html = renderHtml(body, globalBase, markdown, opts?.baseUrl, stats, opts?.page);
    } finally {
      activeCodePackages = null;
      activeCodeFences = null;
      activeSamplesUrl = null;
      activeAssetUrls = null;
      activeAssetAlts = null;
      activeImageSize = null;
      activeMeasured = false;
      activePrimaryPreview = previousPrimaryPreview;
    }
    // `debug`/`_debug` is a PREVIEW-ONLY flag: the engine stamps `data-debug` on
    // each section so the previewers' debug-overlay agent can read it, but it must
    // never reach an exported artifact (no debug marker shipped in a boardroom deck).
    // render() is export-safe by default — only a preview caller (`{ preview: true }`,
    // set by lib/playground) keeps the attribute; every other caller (the emulator's
    // export/PDF path, the CLI) gets it stripped, so exported bytes are identical
    // whether the deck says `debug: on-hover` or not. See
    // engineering/decisions/2026-07-01-debug-bounding-boxes.md.
    if (!opts?.preview) html = stripDebugAttrs(html);
    const themeName = globalBase.palette || directives.palette || 'feybon';
    const sizeName = globalBase.size || directives.size;
    const tCss = stats ? performance.now() : 0;
    // A deck with panes composes the pane-widened sheet; every other deck, the plain one.
    const panesInDeck = paneCss.paneClasses(html);
    const paneLayouts = paneCss.paneLayouts(html);
    // Author `<style>` blocks in the deck (an installed package the CLI embeds, a block written
    // in the deck) reach a pane the way the composed sheet does (lib/core/pane-css.js).
    // A slide picked by its place in the deck carries its answer as a class (lib/engine/positional.js), before the
    // pane widening twins the rules it rewrote.
    html = positional.applyPositional(html, markdown);
    if (panesInDeck.length) html = paneCss.widenStyleBlocks(html, panesInDeck, paneLayouts);
    // A caller that shows one slide at a time (the Studio's live frame) asks for a sheet that covers
    // every pane layout, so it is the same for every slide of a deck and a slide swap loads no new
    // stylesheet (lib/core/pane-css.js stablePaneScope). Anyone else, an export included, gets the
    // sheet for exactly the panes it has.
    const sheetPanes = opts?.stablePaneSheet && panesInDeck.length ? paneCss.stablePaneScope(panesInDeck, paneLayouts) : { classes: panesInDeck, components: paneLayouts };
    // A deck with panes needs the pane-widened sheet, which the build does not compose.
    const usePrepared = usePrimaryPreview && defaultPreview(themeName, sizeName) && !panesInDeck.length;
    // `opts.lateSheet`: `css` comes back empty and the caller asks `restyle()` for it, in a task of its own. Drawing a long
    // deck's slides and composing its sheet are each hundreds of milliseconds on a phone, and together they are one freeze.
    const sheet = () => {
      if (!usePrepared) return themes.cssFor(themeName, sizeName, { panes: sheetPanes.classes, paneLayouts: sheetPanes.components });
      return themeName === PREPARED_DARK ? prepared.css + preparedDarkRule() : prepared.css;
    };
    const css = opts?.lateSheet ? '' : sheet();
    const { width, height } = themes.geometryFor(themeName, sizeName);
    if (stats) stats.cssMs = performance.now() - tCss;
    const out = stats ? { html, css, width, height, stats } : { html, css, width, height };
    // `restyle()`: the sheet for THIS deck against the themes registered at the moment it is called,
    // without rendering the slides again. A host that registers a stylesheet after seeing the slides
    // (the Playground's on-demand style loader scans the rendered HTML, fetches the style modules it
    // needs, re-registers the `feybon` base) needs the sheet that base now composes, and used to render
    // the whole deck a second time to get it: 200 to 500 ms against a recompose of 30 to 70 ms. NOT
    // ENUMERABLE, so a result that is spread, JSON-serialized or structured-cloned (a worker hop, a
    // snapshot cache) is exactly what it was, and a host that finds it missing renders again.
    Object.defineProperty(out, 'restyle', {
      value: () => themes.cssFor(themeName, sizeName, { panes: sheetPanes.classes, paneLayouts: sheetPanes.components }),
      enumerable: false,
    });
    // A slide whose layout requires a plugin that is switched off still renders, but never
    // silently: the result carries a diagnostic naming both. Present only when there is one, so
    // every normal render keeps its exact shape (lib/plugins/host.js).
    // A plugin's own declared diagnostics (a deprecated fence alias, …) join them, recorded on the
    // markdown-it env by the host during this render (`pluginDiagnostics`, reset per render).
    const diagnostics = [
      // `admission.off`, not the host's `disabled` alone: on the default set they are the same list,
      // and on a narrowed set a slide whose class needs a plugin admission left off is reported too
      // (red team, phase F) — the layout route admits it, so this fires only on a scan miss.
      ...layoutPluginDiagnostics(html, admission.off),
      ...unknownPluginDiagnostics(admission.unknown),
      ...admission.unloaded.map((name) => ({
        id: 'plugin/used-not-loaded',
        plugin: name,
        message: `This deck uses the "${name}" plugin, which is not loaded for it; add it to the deck's plugins: list.`,
      })),
      ...pluginDiagnostics.map(({ key: _key, ...d }) => d),
    ];
    if (diagnostics.length) out.diagnostics = diagnostics;
    // `opts.styles` — the style-delivery MODE the host asks for, by name
    // (engineering/decisions/2026-09-24-one-style-delivery-spine.md §4):
    //   · 'scoped' (default) — `css` only: the pack scoped to the inside of a slide, for a
    //     host that shows slides and nothing else (the preview, the Playground, embeds).
    //   · 'flat' — ALSO `flatCss`: the same pack with every re-scoped arm shipped as
    //     written too, for a host whose content also sits OUTSIDE a slide (the exported
    //     player's Read · Article, the Studio's Reading view). `css` stays the scoped shape,
    //     because the same caller still mounts the deck in a preview-shaped capture frame.
    // The third mode, 'baked', is not a string: it reads computed styles, so it is the
    // browser-side `bakeSvg` (standalone-svg.js). Asking render() for it is a caller bug,
    // and an unknown name throws rather than silently falling back to 'scoped' — the
    // fallback is exactly how #2344 shipped black charts. See `packSelector` in ./css.js
    // for what "flat" changes and why only the pack can do it.
    const mode = opts?.styles ?? 'scoped';
    if (mode !== 'scoped' && mode !== 'flat') {
      throw new TypeError(
        mode === 'baked'
          ? "render(): styles 'baked' is not a stylesheet — call bakeSvg() on the rendered SVG in the browser"
          : `render(): unknown styles mode ${JSON.stringify(mode)} (expected 'scoped' or 'flat')`,
      );
    }
    if (mode === 'flat') out.flatCss = themes.cssFor(themeName, sizeName, { flat: true, panes: panesInDeck, paneLayouts });
    return out;
  }

  /**
   * geometry(markdown, theme) → { width, height } in px. The slide box without a
   * full render, for any host that has the markdown but needs to fit-scale
   * against the same `@size` the owned engine resolves without paying for a
   * full render.
   */
  function geometry(markdown, theme) {
    // LINE ENDINGS: the engine has TWO public doors, and both must agree. Normalizing only
    // `render()` made this one DIVERGE on a lone-CR deck — `geometry()` reported 1280x720 while
    // `render()` used 960x720 — where before the change the two agreed (wrongly, but agreed).
    // A host that fit-scales against a slide box the render does not use is the exact bug this
    // function's own docblock was written for. Same pattern, same reason as `render()`.
    markdown = prepareSource(markdown);
    const { directives } = deckDirectives(markdown);
    return themes.geometryFor(theme || directives.palette || 'feybon', directives.size);
  }

  /**
   * Register stylesheets. Each entry is either
   *
   *   { name, css }   the contract — identity is given, not searched for
   *   cssText         legacy — the name is recovered from the `@theme` directive
   *
   * Both shapes are accepted because the package root is a published export and
   * `window.FeybonPlayground.addThemes` is documented public API, so an external
   * consumer passing bare CSS must keep working. In-repo callers pass the object
   * form — every one of them already holds the name — and `checkThemeIdentity`
   * (tools/check-ownership.js) keeps new ones honest. See
   * engineering/decisions/2026-08-16-theme-identity-ownership.md.
   */
  function addThemes(list) {
    for (const entry of list) {
      // A NAMED entry is one that actually carries the fields — not merely anything
      // `typeof 'object'`. A `Buffer` (`fs.readFileSync(p)` with the encoding
      // forgotten) and a boxed `String` are both objects, and dispatching on
      // `typeof` alone routed them to `add(undefined, undefined)`: they registered
      // under the old code (which coerced) and silently stopped under the new. That
      // is a regression on a published export, in the same silent-no-op class this
      // change exists to remove. Anything without the fields takes the legacy path,
      // which coerces as before.
      if (entry && typeof entry === 'object' && ('name' in entry || 'css' in entry)) {
        themes.add(entry.name, entry.css);
      } else {
        themes.add(typeof entry === 'string' ? entry : String(entry ?? ''));
      }
    }
  }

  function hasTheme(name) {
    return themes.has(name);
  }

  /**
   * The orientation of every pane the engine lays out, with the source lines it came from:
   * `[{ orientation: 'portrait', lines: [[from, to], …] }]`, one entry per pane, `lines` as 0-based
   * `[start, end)` line ranges of `markdown` itself (front matter counted). A parse, not a render:
   * the carve (lib/core/panes.js) and `paneGeometry` give the same box `renderPane` lays each
   * pane out in. For a caller that has to decide something per pane BEFORE the engine renders —
   * the CLI bakes each Mermaid fence to an SVG in the source first, and a flowchart in a tall
   * pane must flow down it (lib/plugins/mermaid/shared/reorient.js), as it does on a portrait
   * slide. The answer is keyed on SOURCE LINES on purpose: a slide or section index would need
   * the caller to count slides the way the engine does, and `split: headings` alone breaks that.
   * Only a `wide` deck lays panes out; every other deck splits them into slides of its own
   * shape, so it answers `[]`.
   */
  function paneOrientations(markdown, theme) {
    if (typeof markdown !== 'string') return [];
    markdown = prepareSource(markdown);
    if (!paneSpec.mayHavePanes(markdown)) return [];
    const { directives, body } = deckDirectives(markdown);
    const globalBase = { ...directives };
    if (theme) globalBase.palette = theme;
    const env = { markdown, feybonPanes: [] };
    admit(markdown);
    memoizedMd(globalBase).parse(body, env);
    const hostGeom = themes.geometryFor(globalBase.palette || 'feybon', globalBase.size);
    // `body` is `markdown` less its front matter, so the carve's lines shift by that many.
    const shift = markdown.slice(0, markdown.length - body.length).split('\n').length - 1;
    return env.feybonPanes.flatMap((c) => c.panes.map((p) => ({
      orientation: orientationFor(paneGeometry(hostGeom, c.layout, p.index, c.chrome)).name,
      lines: p.lines.map(([a, b]) => [a + shift, b + shift]),
    })));
  }

  /**
   * TEST SEAM, reached through lib/engine/test-seams.js (`engineTokens`), never the engine object: the token stream the engine's OWN parser produces for `markdown` — the memoized
   * markdown-it `render` uses, with every plugin and every FEYBON_PLUGINS rule installed, run on
   * the body `render` parses (front matter out, the export-settings block out).
   * No HTML stage runs. It exists for the plugin conformance harness, whose detect-superset arm
   * must see what a render sees rather than a bare CommonMark parse
   * (test/unit/plugins/conformance.test.js; engineering/decisions/2026-09-27-plugin-system.md §11).
   * NOT a public door: it takes LF source and does not normalize line endings (the harness's
   * fixtures are LF), so it adds no fold to `SANCTIONED_EOL_BOUNDARIES`' count for this file.
   * @param {string} markdown
   */
  function _tokens(src) {
    src = prepareSource(src);
    const { directives, body } = deckDirectives(src);
    admit(src);
    const md = memoizedMd({ ...directives });
    return md.parse(withoutExportSettingsBlock(body), { markdown: src, feybonPanes: [], pluginDiagnostics: [] });
  }

  const engine = { render, geometry, addThemes, hasTheme, languages };
  registerTokens(engine, _tokens);
  registerThemes(engine, themes);
  doors.registerPaneOrientations(engine, paneOrientations);
  return engine;
}

// Default singleton — mirrors the playground's module-level instance + the
// window global, so a browser bundle can expose the same API surface.
const engine = createEngine();
const api = {
  createEngine,
  render: engine.render,
  geometry: engine.geometry,
  addThemes: engine.addThemes,
  hasTheme: engine.hasTheme,
  // Shared across every engine instance — see the `languages` docblock.
  languages,
};
// The default object answers the internal doors as its engine does (lib/engine/doors.js).
doors.registerPaneOrientations(api, (markdown, theme) => doors.paneOrientations(engine, markdown, theme));
if (typeof window !== 'undefined') window.FeybonEngine = api;

module.exports = api;
module.exports.createEngine = createEngine;
