/**
 * lib/export/marp-bundle.js
 *
 * The pure, fs-free spec for an "Export to Marp" bundle — the SINGLE source of
 * truth shared by both producers so they can't drift:
 *
 *   1. tools/export-marp.js  — the Node CLI (reads asset bytes from disk, zips
 *      via the `zip` binary).
 *   2. the Drawing Board      — the in-browser export (fetches asset bytes over
 *      HTTP, zips via JSZip), through the playground engine bundle.
 *
 * This module owns: the generated text files (README, marp.config.cjs,
 * package.json, .vscode/settings.json), the trailing runtime `<script>` block
 * appended to the deck, the filename sanitizer, and the ASSET manifest (which
 * static files the bundle carries and where). It does NOT read files or know
 * about transport — each producer supplies the bytes for the manifest entries.
 * The split baking lives in lib/core/bake-splits.js (also shared). Asset COPYING is
 * producer-side, but WHICH references a bundle localizes is shared here (`mapImageRefs`,
 * `mapFrontMatterLogo`), so the CLI and the in-browser producer rewrite the same strings.
 *
 * The bundle is a MARP-NATIVE artifact: it is rendered with Marp (the VS Code
 * extension or marp-cli), NOT with Lattice's own engine — Lattice's role is to
 * ship the deck, the minified palette CSS (lattice.css + themes/), the browser
 * runtime, and Mermaid. There is no bundled emulator.
 */

// Export to Marp bakes each positional rule into the slides' Marp ids (lib/core/bake-splits.js `bakePositional`). In the
// ESM playground build the rewrite loads on demand; this bundle is itself a lazy chunk, so it brings the rewrite along
// and installs it (lib/core/positional-load.js). Node has no `install` and needs none.
const positionalLoad = require('../core/positional-load.js');
if (typeof positionalLoad.install === 'function') positionalLoad.install(require('../core/positional-css.mjs'));
const { distributeLeadingIs } = require('../core/leading-is');
const { cssUrls } = require('../core/css-tokens');
const { cssAtRuleBlocks, faceFamily } = require('./css-at-rules.js');
const {
  FRONT_MATTER_TYPE, readFrontMatterBlock, frontMatterBlock, withoutFrontMatterBlock,
} = require('../core/deck-front-matter');
const { withBundleFrontMatter, foldSettingsBlockCompact } = require('./bundle-front-matter');
const {
  exportSettingsBlock, withoutExportSettingsBlock,
} = require('../core/export-settings');
const { withSanitizedDeckClass } = require('../core/deck-class-register');
const { splitLogoValue, commentAt } = require('../core/resolve-logo');
const { withoutLiveAuthorHtml } = require('../core/live-author-html');
const { refuseAuthorMarkupInSource, offDrawnFences } = require('../plugins/author-markup.js');
const { sampleName } = require('../core/media-sources');
const { PLUGIN_GRAMMAR } = require('../plugins/grammar.generated.mjs');
const { withoutCodeRecords } = require('../plugins/code/shared/marp-export.js');
const { withVideoLinks } = require('../plugins/video/shared/video-marp-export.js');
// The image plugin's Marp translation, asked for by name (lib/core/plugin-services.js), not imported from its folder.
const { service: pluginService } = require('../core/plugin-services.js');
// Where the engine places each picture is read here, on the export side, and handed to the plugin (lib/export/picture-placement.js).
const { picturePlacement } = require('./picture-placement');
const withImageMarkdown = (md, opts) => (opts.off ? md : pluginService('image', 'marpMarkdown')(md, { ...opts, placement: hasPictures(md) ? picturePlacement(md) : undefined }));
// The plugin returns a deck with neither a picture nor a record untouched, so it is not read for one.
function hasPictures(md) {
  return md.includes('![') || md.includes('@image{');
}

/**
 * The image plugin's records in Marp's own spelling, which EACH PRODUCER runs first: before its asset localization, so the
 * picture a record names is bundled like any other, and before the source lift of `![bg]`, so a record on an `image` slide
 * becomes the layout's panel. Run any later and a panel record shipped as Marp's own full-bleed background and its file was
 * never copied (the red team on slice 3). The bundle's own call below is then a no-op.
 * @param {string} source
 * @param {ReadonlyArray<string>} [pluginsOff]
 */
function withImageRecordsAsMarp(source, pluginsOff = []) {
  return withImageMarkdown(String(source ?? ''), { off: (pluginsOff || []).includes('image') });
}
const { configSource: htmlConfigSource, refusedHtml } = require('./marp-bundle-html');
const { fidelityNotes } = require('./marp-fidelity');
const { bakeMath } = require('./marp-bundle-math');
const { withMarpScope } = require('../core/marp-bundle-scope');
const {
  OVERFLOW_MARKER_LEVELS, EXPORT_DEFAULT_MARKER, resolveOverflowMarker, resolveExportOverflowMarker,
} = require('../core/resolve-overflow-marker');

// THE MARP VERSIONS LATTICE SUPPORTS: A RANGE, PROVEN AT BOTH ENDS (owner decision, 2026-11-10;
// engineering/decisions/2026-11-10-marp-version-range.md). A recipient's Marp is not ours to choose: the
// VS Code preview runs whatever marp-core their Marp for VS Code bundles, and a marp-cli they already have
// ignores any version we print. An exact pin governed only our own npx line, so the support is stated as a
// range and held at both ends instead:
//   · the FLOOR is what CI renders every Marp suite on, every change (test/fixtures/marp-cli pins marp-cli
//     and marp-core to it; test/unit/tools/marp-cli-pin.test.js holds the pin to these numbers);
//   · the NEWEST release in the range is rendered every night (LATTICE_MARP_CLI=range);
//   · Marp for VS Code is not something CI can boot, so its two ends were driven by hand in a real VS Code,
//     dated below. Re-drive both when the floor moves (tools: engineering/gotchas/vscode.md).
// The npx line names the major only: `cmd.exe` reads a pasted `^` as an escape character.
const MARP_SUPPORT = Object.freeze({
  cli: Object.freeze({ floor: '4.0.0', range: '^4.0.0', major: '4' }),
  core: Object.freeze({ floor: '4.0.0' }),
  vscode: Object.freeze({ floor: '3.0.0', checked: Object.freeze([['3.0.0', '2026-11-10'], ['3.6.1', '2026-11-10']]) }),
});

/** The one sentence both hand-offs print about Marp versions, built from MARP_SUPPORT so it cannot drift from it. */
function marpSupportLine() {
  const v = MARP_SUPPORT.vscode.checked.map(([ver]) => ver).join(' and ');
  return `Works with marp-cli ${MARP_SUPPORT.cli.major}.x (marp-core ${MARP_SUPPORT.core.floor.split('.')[0]}.x) and Marp for VS Code ${MARP_SUPPORT.vscode.floor.split('.')[0]}.x. `
    + `Lattice's CI renders it on the oldest it supports, marp-cli ${MARP_SUPPORT.cli.floor} with marp-core ${MARP_SUPPORT.core.floor}, on every change, `
    + `and on the newest marp-cli ${MARP_SUPPORT.cli.major}.x every night. Marp for VS Code ${v} were checked by hand in a real VS Code on ${MARP_SUPPORT.vscode.checked[0][1]}.`;
}

// Static assets every bundle carries, as { from, to } where `from` is the repo
// path (CLI) / served basename (browser) and `to` is the path inside the bundle.
// All are MINIFIED. lattice.css + themes/ are the Marp themeSet; the runtime +
// mermaid render diagrams/components when the exported HTML is opened in a
// browser. The per-palette theme CSS is added per-deck by each producer (from
// dist/themes/<palette>-min.css), since which palette ships depends on the deck.
const STATIC_ASSETS = Object.freeze([
  { from: 'dist/lattice-min.css', to: 'lattice.css' },
  { from: 'dist/lattice-runtime-min.js', to: 'lattice-runtime-min.js' },
  // The dagre layout engine, split OUT of the runtime bundle so it stops riding the
  // eager path (25.9 KiB gzipped on every reader of every deck, for something only a
  // BRANCHING state chart uses). It has to travel WITH the runtime here: an exported
  // deck is opened from `file://` with no build step, so the recipient's browser can
  // only find the engine as a file beside the one that needs it. Absent → a branching
  // machine paints as the numbered column, and the runtime says so on the console.
  { from: 'dist/lattice-dagre-min.js', to: 'lattice-dagre-min.js' },
  // Mermaid: the mermaid plugin's OWN copy (its manifest's `payload.vendored`), the build every
  // surface ships, under the name the bundle has always given it. `from` is the repo path the CLI
  // reads and, by basename, the file the Studio stages under export/ and fetches.
  { from: 'lib/plugins/mermaid/vendor/mermaid.min.js', to: 'mermaid-v11-min.js' },
  // The icons plugin's drawings (tools/build-plugin-data-bundles.js). No tag names it: the runtime
  // fetches it from beside itself when the deck writes an icon (lib/runtime/index.js
  // `ensurePluginData`), so it travels with the runtime for the same `file://` reason as dagre.
  // One entry per data plugin; test/unit/core/marp-bundle.test.js checks the list is whole.
  { from: 'docs/public/playground/lattice-plugin-icons.js', to: 'lattice-plugin-icons.js' },
  // The avatars plugin's drawings, on the same terms as the icons'.
  { from: 'docs/public/playground/lattice-plugin-avatars.js', to: 'lattice-plugin-avatars.js' },
  // The engine and every palette as Marp for VS Code shapes them (tools/build-marp-vscode-css.js), cut from the theme files a
  // bundle registers. The deck's trailer links it and .vscode/settings.json registers directive-only stubs, so the preview
  // stops re-processing the 1.1 MB theme on every keystroke. Copied as it is (never through `marpScopableCss`: it is already
  // Marp's output). marp-cli registers the full theme and its selectors match nothing there.
  { from: 'dist/lattice-vscode-bundle-min.css', to: 'lattice-vscode.css' },
  // ...and the engine theme VS Code registers in its place: its directives and the few declarations that must keep the theme's
  // own place in the preview (tools/build-marp-vscode-css.js `pinnedRules`). Copied as it is.
  { from: 'dist/lattice-vscode-bundle-stub.css', to: '.vscode/themes/lattice.css' },
  // VS Code's completion for every layout: type `lattice-` in the deck and press Ctrl+Space (tools/build-snippets.js, the same
  // file the repo's own .vscode carries). Markdown does not pop suggestions up on its own, so prose is never interrupted.
  { from: '.vscode/lattice.code-snippets', to: '.vscode/lattice.code-snippets' },
  // The verbatim MIT + OFL texts for the third-party files above and the fonts (#1354). MIT asks
  // for its notice "in all copies" and OFL for its text to accompany the fonts, so the text
  // travels, not a mention. Built by tools/build-third-party-licenses.js.
  { from: 'dist/THIRD-PARTY-LICENSES.txt', to: 'THIRD-PARTY-LICENSES.txt' },
  // Lattice's own terms, verbatim (#3598, owner D3). The bundle conveys engine object code (the
  // stylesheet, the runtime), and the AGPL asks for its text to travel with it. LICENSE-EXCEPTIONS
  // is the grant that covers a deck Marp renders from these files, so a recipient can read the
  // permission that covers them instead of taking a README's word for it.
  { from: 'LICENSE', to: 'LICENSE' },
  { from: 'LICENSE-EXCEPTIONS', to: 'LICENSE-EXCEPTIONS' },
]);

// The AGENT KIT — carried by default so a recipient's AI agent (Claude, Copilot,
// Cursor, …) can KEEP AUTHORING the exported deck correctly: it ships the
// machine-readable Lattice component catalog (axes, slots, skeletons, and the
// content-capacity contract) the agent reads to pick layouts by content shape.
// Paired with a generated, bundle-tailored AGENTS.md (agentsMd) at the root.
// Opt-out per-export (CLI `--no-agent`); see engineering/decisions/2026-06-13-export-to-marp.md §10.
const AGENT_ASSETS = Object.freeze([
  { from: 'dist/docs/components.pick.md', to: 'agent/components.pick.md' },
  { from: 'dist/docs/components.json', to: 'agent/components.json' },
]);

// A stylesheet-relative font reference: `url(fonts/<file>)`, optionally quoted.
// Every quantifier is BOUNDED — the browser producer runs this over CSS it just
// fetched, so an unbounded `\s*`/`+` pair here is an untrusted-input-into-
// superlinear-regex flow. The real corpus is nowhere near these ceilings (the
// longest filename in dist/fonts/ is 31 chars; url() bodies carry no padding at
// all), so the bounds are generous rather than load-bearing.
const FONT_FILE = /^[^)'"\s]{1,256}$/;

/**
 * The FONT supply — the woff2 faces `lattice.css` references, carried into the
 * bundle at `fonts/<file>` so exported decks keep Lattice's typography.
 *
 * Why this is derived rather than listed: the stylesheet's `@font-face` src is
 * a stylesheet-relative `url(fonts/<file>.woff2)` (lib/fonts/text-faces.js —
 * "resolved relative to the stylesheet"), correct for the npm package where
 * dist/fonts/ sits beside dist/lattice.css. A bundle that ships the CSS without
 * that directory 404s every face and silently falls back to system serif/sans —
 * the whole typographic contract (HARD RULE #4) gone, on every slide. Reading
 * the refs back OUT of the stylesheet the bundle actually carries is the one
 * source that cannot drift from it: add a face, drop a face, or bump KaTeX, and
 * the supply follows without a second list to update.
 *
 * Marp INLINES a themeSet entry into the rendered HTML's `<style>`, so `fonts/`
 * resolves against the deck document — which is why the directory sits at the
 * bundle ROOT, beside both `lattice.css` and `<name>.html`.
 *
 * COMMENTS DO NOT COUNT. A `url(fonts/…)` inside a comment is not a
 * reference — it's an example, or a face someone retired in place — and counting
 * it either copies a file nothing asks for or, when the file is gone, makes the
 * bundle's own font-coverage test fail on a stylesheet that is in fact complete.
 * The unminified sheet is the one this matters for: `lattice.css`'s @font-face
 * block documents the `url(fonts/…)` convention in prose right beside the rules.
 * The refs are read on the one CSS tokenizer (`cssUrls`, Segno P5b), so a `url(` inside a comment or a string is
 * not one, and a quoted, escaped or upper-case `URL(` is.
 *
 * @param {string} latticeCss text of the bundled (minified) lattice.css
 * @returns {{from: string, to: string}[]} sorted, deduped, producer-agnostic
 */
function fontAssetsFor(latticeCss) {
  const files = new Set();
  for (const { value } of cssUrls(latticeCss)) {
    if (value.startsWith('fonts/') && FONT_FILE.test(value.slice(6))) files.add(value.slice(6));
  }
  return [...files].sort().map((f) => ({ from: `dist/fonts/${f}`, to: `fonts/${f}` }));
}

/**
 * Make a stylesheet MARP-SCOPABLE before it enters the bundle.
 *
 * marp-core scopes a theme rule off its leftmost compound: a literal leading
 * `section` is the slide, anything else is a slide descendant. Lattice's chart
 * and Form CSS leads with the dual-surface `:is(section.x, figure.x)` head, so
 * marp-core prefixed the whole head and emitted `… > section :is(section.x, …)`
 * — a slide nested in a slide, which never matches. Measured against real
 * marp-core on the pre-fix sheet: 835 dead SELECTORS across 518 declaration
 * blocks. Two populations — the chart bucket (matrix-grid, roadmap, gantt,
 * kanban, radar, quadrant, funnel, piechart, progress, map, timeline-list,
 * word-cloud), and 465 `:is(section, figure)` selectors over MERMAID diagram
 * internals. An earlier version of this comment called the second group the
 * "Form layer"; it is not, and the distinction matters — the Mermaid half is
 * invisible until a deck has a diagram.
 *
 * Our own engine never hit this because lib/engine/css.js distributes the arms
 * before scoping. We cannot patch marp-core, so the export bakes the same
 * distribution into the CSS it hands over — one shared kernel, both paths
 * (lib/core/leading-is.js). Producers call this on the stylesheet bytes they
 * write as `lattice.css`; everything else about the file is untouched.
 *
 * As of the build-time move, `tools/build-css.js` already distributes every
 * stylesheet dist/ ships, so this pass is a BYTE-for-byte no-op on a current dist
 * and exists as belt-and-braces for a bundle built against an older one. (It used
 * to grow a minified sheet ~262 bytes by re-joining comma lists with `, `; the
 * character walk leaves an already-distributed prelude untouched.)
 */
function marpScopableCss(css) {
  return distributeLeadingIs(css);
}

/**
 * The stylesheet without the emoji font's `@font-face` rules. marp-core rewrites emoji to twemoji `<img>`, so the 11
 * slices (2 MB) would ride in every bundle unused; with the rules gone `fontAssetsFor` finds no emoji files to copy.
 * Kept apart from `marpScopableCss`, whose contract is that it moves no rule. A face is the emoji font's when its
 * `font-family` names it, read on the one CSS tokenizer (Segno P5b): a face inside a comment is left alone, and a `}`
 * inside a string does not end one.
 */
function withoutEmojiFont(css) {
  let out = '';
  let at = 0;
  for (const [from, to, open] of cssAtRuleBlocks(css, 'font-face')) {
    if (faceFamily(css, open + 1, to - 1) !== 'noto color emoji') continue;
    out += css.slice(at, from);
    at = to;
  }
  return at ? out + css.slice(at) : css;
}

/**
 * The engine stylesheet as a Marp bundle ships it, worked out once by `npm run build` (tools/build-marp-sheet.js) instead of
 * on every export: `prepared` is `marpScopableCss(withoutEmojiFont(<from>))` and `facts` holds the `fontAssetsFor` list of
 * it, plus a fingerprint of both sheets so a producer can tell a stale pair from a fresh one. Reading the 1.2 MB sheet
 * three times on the CSS tokenizer cost about 200 ms an export (Segno speed-up, #3596 D5). Both producers read this pair
 * (the CLI, tools/export-marp.js, and the Studio, deck-export.js); each falls back to `prepareMarpSheet` when it is
 * missing or stale, so the bundle's bytes never depend on whether the pair was built.
 */
const MARP_SHEET = Object.freeze({
  from: 'dist/lattice-min.css',
  prepared: 'dist/lattice-marp-min.css',
  facts: 'dist/lattice-marp-min.json',
});

/** The engine stylesheet ready for a Marp bundle, and the font files it asks for: what `MARP_SHEET` caches. */
function prepareMarpSheet(css) {
  const prepared = marpScopableCss(withoutEmojiFont(css));
  return { css: prepared, fonts: fontAssetsFor(prepared) };
}

/**
 * Deck → a filesystem-safe slug for the bundle/zip name, the deck FILE inside it,
 * and every path the generated files reference.
 *
 * The output charset is deliberately `[\w.-]` with no leading `-`, which is what
 * lets the generated `npm run pdf` / `npm run html` scripts name the deck
 * UNQUOTED. That mattered: those scripts used to interpolate the raw deck title,
 * so exporting `Q3 Board Review.md` wrote a bundle whose only documented render
 * command was `marp Q3 Board Review.md …` — three arguments to marp-cli, which
 * fails on the first one. Both producers now name the file with this, so the
 * script and the file on disk are the same string by construction.
 * (`test/unit/core/marp-bundle.test.js` pins the charset invariant the
 * quote-free interpolation rests on.)
 */
function safeName(name) {
  return (name || 'deck').trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'deck';
}

// The runtime engines an exported deck loads, IN LOAD ORDER, and the one list that
// names them. The bundled mermaid + the Lattice browser runtime render diagrams and
// structural components CLIENT-SIDE when the deck is opened as HTML in a browser.
//
// ORDER IS THE MECHANISM, so this array's order is load-bearing: dagre sits BEFORE the
// runtime because both are classic scripts, so they execute in document order, and the
// runtime's state-chart pass reads `globalThis.__latticeDagre` synchronously on its
// first draw. After it, the engine would arrive too late and every branching machine
// would paint as a column.
//
// FROZEN, like every other exported list in this module (STATIC_ASSETS, AGENT_ASSETS),
// and here the freeze earns its keep twice over: consumers now ALIAS this array rather
// than build their own copy, and an in-place `.sort()` in any one of them would leave
// the derived tag block below — a frozen string — correct while every array reader
// silently disagreed with it about load order.
const RUNTIME_SCRIPT_SRCS = Object.freeze([
  'mermaid-v11-min.js',
  'lattice-dagre-min.js',
  'lattice-runtime-min.js',
]);

// Appended to the exported deck's markdown (at EOF), DERIVED from the list above. The
// markdownlint-disable keeps the inline <script> tags from tripping MD033 when the .md
// is edited.
//
// The tags and the filenames used to be two hand-maintained arrays that had to agree
// for the strip regex to find what the bake wrote, and nothing checked that they did.
// The same shape had already gone wrong one level up, where the agent kit's README said
// "the two runtime <script> tags" while this block emitted three: dagre was split out of
// the runtime bundle and the second copy stayed behind.
//
// Deriving one from the other removes THAT pair. It does not make adding an engine a
// one-line job: STATIC_ASSETS above is the list the producers actually copy from, so a
// fourth name here without a matching entry there ships a deck referencing a file that
// never travels with it — a 404 under `file://`, silent, and the layout that engine
// drives paints as its fallback. Nothing in this module ties the two lists together, so
// the agreement is asserted in test/unit/core/marp-bundle.test.js instead, as set
// equality over the `.js` assets — both directions, because an asset no src names is
// dead weight in every bundle.
// RUNTIME_BLOCK_GUARD ends a raw-HTML block the deck left open before the trailer arrives. markdown-it
// runs a block that opens with <pre>, <script>, <style> or <textarea> on to the first line that closes
// ANY of the four, and Marpit lifts a block that opens with <style> into the theme before any renderer
// sees it, so a deck ending in an unclosed <style> turned the runtime lines into CSS and the engine's
// peel never saw them (measured: the runtime did not load). The guard carries every terminator
// markdown-it reads (types 1 to 5), so an open block ends on it; with nothing open it is a one-line
// comment, which the config's engine keeps out of the speaker notes.
const RUNTIME_BLOCK_GUARD = '<!-- Lattice: ends any HTML block left open above: </pre></script></style></textarea> ?> ]]> -->';
// The stylesheet the VS Code preview takes its styling from (STATIC_ASSETS: `lattice-vscode.css`), linked from the trailer.
const VSCODE_STYLESHEET = 'lattice-vscode.css';
const VSCODE_LINK = `<link rel="stylesheet" href="${VSCODE_STYLESHEET}">`;
// Where the engine's stub lands (STATIC_ASSETS); a palette's stub lands beside it (`vscodeThemeStubs`).
const VSCODE_ENGINE_STUB = '.vscode/themes/lattice.css';
// The files only the VS Code preview's stubs-and-link set-up uses: a bundle that registers the full themes ships neither.
const VSCODE_ONLY_ASSETS = Object.freeze([VSCODE_STYLESHEET, VSCODE_ENGINE_STUB]);
// The copy-and-go kit's name for the same kind of file (tools/build-marp-kit.js), which its sample deck links. The strip below
// takes it off too: a kit deck exported as a bundle must not keep a link to a file the bundle does not ship.
const KIT_VSCODE_STYLESHEET = 'lattice-vscode-min.css';
// `vscodeLink: false` drops the link: a bundle whose VS Code registers the FULL themes (one carrying a theme the stylesheet was
// not built from, a Studio library theme) must not have the engine's rules applied a second time after its own.
const runtimeScripts = ({ vscodeLink = true } = {}) => [
  '',
  RUNTIME_BLOCK_GUARD,
  '<!-- markdownlint-disable MD033 -->',
  ...(vscodeLink ? [VSCODE_LINK] : []),
  ...RUNTIME_SCRIPT_SRCS.map((src) => `<script src="${src}"></script>`),
  '',
].join('\n');
const RUNTIME_SCRIPTS = runtimeScripts();

// The tag block above, for stripping it back off a deck we already baked.
//
// BUILT FROM THE TAG SET, NOT FROM THE BLOCK'S EXACT TEXT, and that is a correctness
// requirement rather than a generalisation. Re-exporting a deck a recipient sent back
// is ordinary, and the deck in their hands was baked by whatever version they had. An
// escape of today's exact string stops matching the moment the set changes — which it
// just did, when dagre was split out of the runtime bundle and gained a tag — so a
// deck baked before that would keep its old block AND get a new one appended: two
// copies of every runtime tag. Matching the comment plus any run of OUR OWN tags
// strips yesterday's block and tomorrow's alike.
//
// ANCHORED TO THE END, and not global. Matching a tag SET rather than an exact
// block is what makes the strip survive the set changing; it also widens what the
// pattern can hit, and a deck may legitimately QUOTE our tag block — the kit's own
// "how to wire the runtime" slide does exactly that, inside a fenced code block.
// An unanchored match gutted that fence, silently, leaving an empty ```html``` in a
// delivered deck. The block this function strips is one it appended itself, and by
// this point the front-matter and export-settings blocks have already been removed,
// so it is the LAST thing in the document — anchoring there strips what we wrote and
// leaves what the author wrote. A quoted block is followed by its closing fence, so
// `\s*$` cannot reach it.
// EVERY metacharacter, not just the dot these filenames happen to contain.
// Escaping `.` alone is correct for today's three names and silently wrong for
// the first one that carries a `+` or a `(` — the pattern would still compile and
// would match something else, which is the failure mode a strip regex cannot
// afford. CodeQL flags the partial form for exactly that reason.
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The same names as they were spelled before the minified suffix moved from `.min` to
// `-min` (2026-09-29): a deck baked by an older version carries `lattice-runtime.min.js`,
// and it is exactly the stale block this strip exists to remove.
const RUNTIME_SCRIPT_STRIP_SRCS = RUNTIME_SCRIPT_SRCS.flatMap((s) => [s, s.replace(/-min\.js$/, '.min.js')]);
const RUNTIME_SCRIPTS_RE = new RegExp(
  // The guard is matched by its fixed opening, so a later edit to the rest of its text cannot stack a
  // second one, and an author comment that merely starts "Lattice: ends" is not taken for it.
  '\\n*(?:<!-- Lattice: ends any HTML block[^\\n]*-->\\n)?<!-- markdownlint-disable MD033 -->'
  // The stylesheet link (2026-11-10) is optional, so a deck baked before it is stripped too; the kit's name for it as well, and
  // either written as `./name`, the one edit a person makes to a path that still works.
  + '(?:\\n<link rel="stylesheet" href="(?:\\./)?(?:' + [VSCODE_STYLESHEET, KIT_VSCODE_STYLESHEET].map(reEscape).join('|') + ')">)?'
  + '(?:\\n<script src="(?:' + RUNTIME_SCRIPT_STRIP_SRCS.map(reEscape).join('|') + ')"></script>)+'
  + '\\s*$',
);

// ── Asset references ─────────────────────────────────────────────────────────
// The two places a deck names a picture file that a bundle must carry: a Markdown
// image's target (`![alt](path)`, `![bg …](path "title")`) and the front-matter
// `logo:`. Each producer decides what a reference becomes: the CLI copies the file
// from disk (tools/export-marp.js `localizeOne`), and the in-browser producer can
// only fetch `sample:` art from the site (`withSampleAssets`).

const IMAGE_REF_RE = /(!\[[^\]]*\]\()([^)\s]+)(\s*(?:"[^"]*")?\))/g;
// Must not be TIGHTER than the readers', or a producer skips a ref the runtime then
// resolves. lib/runtime/index.js and the engine's `readDeckLogoFrontMatter` both read
// `^logo:[ \t]*["']?(.*?)["']?[ \t]*$` (top-level, as the engine reads directives since #2050).
// Global: a deck may repeat `logo:`, and the LAST line is the one every reader takes (#3050, D1), so every
// top-level line is rewritten rather than only the first.
const LOGO_REF_RE = /^(logo[ \t]*:[ \t]*["']?)([^"'\r\n]+?)(["']?[ \t]*)$/gm;
// The same fences `readFrontMatterBlock` (deck-front-matter.js) accepts: trailing whitespace, and a
// closing `---` at the end of the file.
const FRONT_MATTER_RE = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/** Rewrite every Markdown image target in `body`: `fn(url)` returns the new one, or null to keep it. */
function mapImageRefs(body, fn) {
  return body.replace(IMAGE_REF_RE, (full, pre, url, post) => {
    const next = fn(url);
    return next ? `${pre}${next}${post}` : full;
  });
}

/** Rewrite the `logo:` FILE in a front-matter block, the same way as `mapImageRefs`. The line's axis
 *  words and a trailing `# comment` stay where they are (lib/core/resolve-logo.js `splitLogoValue`). */
function mapFrontMatterLogo(fm, fn) {
  return fm.replace(LOGO_REF_RE, (full, pre, url, post) => {
    const comment = commentAt(url);
    const value = comment >= 0 ? url.slice(0, comment) : url;
    const { file } = splitLogoValue(value);
    if (!file) return full;
    const next = fn(file);
    return next ? `${pre}${url.replace(file, () => next)}${post}` : full;
  });
}

/** Both reference shapes across a whole deck source: front-matter `logo:` and body images. */
function mapDeckAssetRefs(deck, fn) {
  const fm = deck.match(FRONT_MATTER_RE);
  const body = fm ? deck.slice(fm[0].length) : deck;
  return (fm ? mapFrontMatterLogo(fm[0], fn) : '') + mapImageRefs(body, fn);
}

/** The sample files a deck names as `sample:<name>`, deduplicated, in first-seen order. */
function sampleAssetNames(deck) {
  const names = new Set();
  mapDeckAssetRefs(deck, (url) => {
    const name = sampleName(url);
    if (name) names.add(name);
    return null;
  });
  return [...names];
}

/**
 * Point each `sample:<name>` reference the bundle carries at its copy: `paths` maps a
 * sample name to its bundle path (`assets/portrait-ada.svg`). A name not in `paths`
 * stays as written, because a producer that could not fetch a file must not name a
 * path the bundle lacks.
 */
function withSampleAssets(deck, paths) {
  return mapDeckAssetRefs(deck, (url) => {
    const name = sampleName(url);
    return (name && paths.get(name)) || null;
  });
}

/**
 * Write a (baked, front-matter-included) deck source as a Marp bundle carries it: Marp's keys in the
 * front matter, Lattice's in the SETTINGS BLOCK under it, the runtime scripts at the end. Both producers end with this call, so the
 * two bundles agree on the SHAPE of the emitted deck — not byte-for-byte: only the
 * CLI can copy a deck's local files, so it rewrites image and `logo:` paths to
 * `assets/…` while the in-browser producer passes `localAssets: false`, plus the
 * `bundledAssets` it did fetch (its `sample:` art). `vscodeLink: false` leaves out the link to `lattice-vscode.css`, for a bundle
 * whose VS Code registers the full themes instead of stubs (the Studio's library theme, `vscodeThemeStubs`).
 *
 * The settings block is what makes the deck-wide registers (`color-mode:`, `class:`, `logo:`,
 * `meta:`, …) reach the runtime: Marp strips front matter, the runtime cannot fetch the `.md` over
 * `file://`, and Marp for VS Code runs none of our code. The block is in the deck BODY, which every
 * host renders from the open buffer, so it is read live everywhere — and it is the ONLY copy, so an
 * edit cannot leave a stale one behind (the baked trailer copy this replaced did exactly that).
 * See lib/core/deck-front-matter.js and engineering/decisions/2026-11-03-marp-bundle-live-front-matter.md.
 */
function withRuntimeScripts(deckSource, opts = {}) {
  return withRuntimeScriptsReport(deckSource, opts).markdown;
}

/**
 * `withRuntimeScripts`, plus what the live-HTML boundary removed from the deck (counted after
 * the previous export's runtime block comes off, so a re-export does not report Lattice's own
 * tags). The CLI prints it and the Studio's Share sheet puts it in the toast.
 * `escaped` — the deck defeated the strip and had every `<` escaped (lib/core/live-author-html.js).
 * `refused` — the tags and attributes the config's HTML list will show as text or drop.
 * `math` — the equations typeset into the deck, and those that could not be and show as TeX
 * (lib/export/marp-bundle-math.js).
 * @returns {{ markdown: string, removed: { scripts: number, handlers: number, urls: number }, escaped: boolean,
 *             refused: { tags: Record<string, number>, attrs: Record<string, number> },
 *             math: { baked: number, failed: number } }}
 */
function withRuntimeScriptsReport(deckSource, { localAssets = true, bundledAssets, overflowMarker, pluginsOff, vscodeLink = true } = {}) {
  // IDEMPOTENT: strip what a PREVIOUS export appended before appending again.
  // Re-exporting a bundle's own deck is an ordinary thing to do (edit the deck a
  // recipient sent back, re-export), and it used to stack a second copy of the
  // runtime tags AND — once the front matter was baked — a second, staler
  // snapshot of it. A bundle no longer carries a snapshot at all (the settings
  // block under the front matter is the one copy, folded back first below), and
  // an OLDER bundle's trailer snapshot is stripped here so it cannot linger.
  //
  // The EXPORT SETTINGS block is stripped and rewritten the same way, and that is
  // load-bearing rather than tidy: it carries THIS export's choices, so a re-export
  // must not inherit the previous one's. While the level was a front-matter key it
  // did inherit — a one-time "quiet this for the board" `off` became a permanent
  // property of every deck derived from that bundle.
  // THE EXPORT BOUNDARY for the deck-wide `class:` register. Every other consumer
  // sanitizes the register where it READS it; this bundle has a reader we do not
  // own — MARP applies the front-matter `class:` to every section, and it does so
  // before `lattice-runtime-min.js` has even loaded. The runtime is purely
  // additive by design (it cannot tell a token the deck wrote from the same token
  // a slide wrote), so anything Marp stamps is final. The refusal therefore has to
  // happen in the BYTES this function emits. See lib/core/deck-class-register.js.
  //
  // THE EXPORT BOUNDARY for the deck's own executable HTML, for the same reason: any tool that
  // renders the deck with HTML on (VS Code's preview, or marp-cli with `--html`, both outside the
  // config's allowlist) would run it. Stripped AFTER the
  // previous runtime block comes off and BEFORE this one goes on, so Lattice's tags survive and a
  // deck's `<script>`, `on…=`, `srcdoc` and `javascript:` do not. See lib/core/live-author-html.js.
  // The code plugin's `@code{…}` record lines come out too: Marp has no rule that reads them, so
  // each would print as a line of inline code above its block (lib/plugins/code/shared/marp-export.js).
  // Not when the deck runs without the code plugin: the engine then prints the record as text, and
  // the bundle shows what the engine shows.
  // RE-EXPORT folds the previous export's settings block back into the front matter FIRST, before the
  // live-HTML strip below would read it as an author's <script> and delete it (lib/core/deck-front-matter.js).
  const source = foldSettingsBlockCompact(deckSource);
  const recordsRead = !(pluginsOff || []).includes('code');
  const stripped = withoutLiveAuthorHtml(
    withSanitizedDeckClass(withoutExportSettingsBlock(withoutFrontMatterBlock(withVideoLinks(withImageMarkdown(recordsRead ? withoutCodeRecords(source) : source, { off: (pluginsOff || []).includes('image') }), { off: (pluginsOff || []).includes('video') }, require('../core/plugin-ctx.js').ctxFor('video')))))
      .replace(RUNTIME_SCRIPTS_RE, ''),
  );
  const off = [...new Set(pluginsOff || [])].sort();
  // THE EXPORT BOUNDARY for math. Marp would typeset the deck's TeX itself (MathJax), and that
  // output reaches the page past the HTML list: a `\style{…"/on…="…}` ran a handler in marp-cli and
  // in VS Code alike. So the bundle carries its math already typeset, by the engine's own KaTeX
  // renderers, canonicalized, and every other `$` escaped; the config and `.vscode` turn Marp's
  // typesetter off. With the math plugin off, nothing is typeset and the `$`s are only escaped.
  // See lib/export/marp-bundle-math.js and § 15 of the preview-sink decision note.
  // THE EXPORT BOUNDARY for page numbers. In Lattice page numbers are on by default and a slide or a component's
  // manifest opts out by class; Marp numbers nothing by default and obeys `paginate` comments Lattice ignores.
  // lib/core/marp-bundle-scope.js writes the deck in Marp's own pagination directives, so Marp numbers the slides the
  // engine numbered. Idempotent on its own output. This file is no longer engine boot weight (the playground loads it
  // on demand, lib/playground/index.js `loadMarp`). The slide-only `header:` / `footer:` rewrite stays with each
  // PRODUCER, which calls lib/core/marp-slide-only.mjs before this (audit §11r).
  const mathBake = bakeMath(withMarpScope(stripped.markdown), { math: !off.includes('math') });
  const deck = mathBake.markdown.replace(/\s*$/, '');
  // RESOLVED here, at the choke point, so every bundle carries a real level and a
  // producer that passes nothing cannot emit a block-LESS deck. That mattered: the
  // runtime reads "no block" as "authoring surface", so the Drawing Board — which
  // never passed a marker — shipped delivered bundles with the red QA ring and the
  // "FIX ME" overlays, the exact defect this setting exists to fix. Resolving at the
  // producer instead of here made "the producer chose nothing" and "this is an
  // authoring surface" the same wire signal.
  // `pluginsOff` — the plugins the PRODUCER's admission left off for this deck (a host that narrowed
  // its default set, or switched one off). Marp renders the bundle, so the engine's
  // `data-lattice-off` marker is never written; the runtime writes it from this list before any
  // pass (lib/plugins/mark-off.mjs). Absent — and the block byte-identical — when nothing is off.
  // THE AUTHOR'S RAW HTML MAY NOT SPEAK THE PLUGIN HOST'S CHANNEL, here as in the engine
  // (lib/plugins/author-markup.js, spec/LPM.md §3.2.1). Marp renders this deck's raw HTML (on a list
  // in marp-cli, all of it in VS Code), so
  // a raw `data-lattice-hydrate` placeholder would reach the bundled runtime's hydrator, and a raw
  // `<pre><code class="language-mermaid…">` of a plugin left off would be drawn. Refused in the
  // BYTES, for the reason the deck class is above: the runtime cannot tell the author's markup from
  // its own. A deck with nothing to refuse comes back byte-identical.
  const refused = refuseAuthorMarkupInSource(deck, authorMarkupParser(), offDrawnFences(PLUGIN_GRAMMAR, (name) => off.includes(name)));
  const settings = exportSettingsBlock({
    overflowMarker: resolveOverflowMarker(overflowMarker, EXPORT_DEFAULT_MARKER),
    ...(off.length ? { pluginsOff: off } : {}),
  });
  // `refusedHtml` — what the config's HTML list will show as text or drop in marp-cli, so the
  // producer can say so now rather than leave the recipient to find it (lib/export/marp-bundle-html.js).
  return {
    // ONE HOME PER KEY (engineering/decisions/2026-11-03-marp-bundle-live-front-matter.md): Marp's keys stay in
    // the front matter, every Lattice key moves into the settings block under it, which every host renders live
    // from the open buffer. Split LAST, so no pass above rewrites the block. No baked copy in the trailer any more.
    markdown: `${withBundleFrontMatter(refused, { localAssets, bundledAssets })}\n${runtimeScripts({ vscodeLink })}${settings}`,
    removed: stripped.removed,
    escaped: Boolean(stripped.escaped),
    refused: refusedHtml(refused),
    math: { baked: mathBake.baked, failed: mathBake.failed },
  };
}

// A markdown-it that tokenizes raw HTML the way Marp's does (`html: true`), built once: only its
// parse is used, to find the deck's raw-HTML lines (refuseAuthorMarkupInSource).
let authorMarkupMd = null;
function authorMarkupParser() {
  if (!authorMarkupMd) authorMarkupMd = require('markdown-it')({ html: true });
  return authorMarkupMd;
}

// The marp-cli config: register the bundled theme CSS (lattice.css + every
// palette under themes/) so `marp` splits (via the baked `---`) and styles the
// deck. Every palette `@import 'lattice'` by name, so lattice.css MUST be
// registered too. Marp applies palette + CSS layouts; Mermaid + JS-driven
// components are rendered by lattice-runtime-min.js when the exported HTML is
// opened in a browser (the deck's trailing <script> tags).
//
// `html` is LOAD-BEARING, and it is an ALLOWLIST, not `true`. marp-core defaults to
// `html: false`, which ESCAPES raw HTML instead of passing it through, so a deck's own
// `<div class=…>` and `<span style=…>` (and, before the engine plugin, the runtime tags) came
// out as text and the runtime never loaded. `html: true` fixed that and passed the deck's own
// script through with it. The config now names the tags and attributes a deck may write
// (lib/export/marp-bundle-html.js), and a marp-cli `engine:` plugin lets through the bundle's own
// trailing blocks and nothing else that looks like them, so no `<script>` of the deck's reaches
// the render even if the strip in `withRuntimeScriptsReport` missed one
// (engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md § 13).
/**
 * The bundle's marp-cli config. `math: false` ALWAYS: the producer has already typeset the deck's
 * math (lib/export/marp-bundle-math.js), and marp-core's own typesetter is the injection surface that
 * bake closes. `false` is also the one value a deck's own `math:` directive cannot override.
 */
/**
 * The video plugin's Marp engine (`marpEngineSource`, lib/plugins/video/video.services.js) as source for a config, or a plugin
 * that does nothing when the bundle was built without the video plugin.
 */
function videoRecordsEngineSource() {
  const source = require('../core/plugin-services.js').service('video', 'marpEngineSource');
  return source ? source() : 'function latticeVideoRecords() {}';
}

function marpConfigCjs() {
  return `// Auto-generated by Lattice "Export to Marp".
const fs = require('fs');
const path = require('path');
const themeSet = [
  path.join(__dirname, 'lattice.css'),
  ...fs.readdirSync(path.join(__dirname, 'themes')).map((f) => path.join(__dirname, 'themes', f)),
];
// html: the tags and attributes this deck may write. Anything else shows as text, and no
// <script> of the deck's runs. Do not pass --html on the command line: it replaces this list
// with "everything". The engine below lets the bundle's own runtime tags through.
${htmlConfigSource(RUNTIME_SCRIPT_SRCS, [VSCODE_STYLESHEET])}
// A record the recipient types after export (\`@video{…}\`) reaches the runtime from the Markdown
// itself, the way the copy-and-go kit's does; the records the export saw are already links.
const latticeVideoRecords = (${videoRecordsEngineSource()});
// math: false — the deck's equations are already typeset (KaTeX, at export). Marp's own
// typesetter would run the deck's TeX, so it stays off, whatever the deck's math: directive says.
module.exports = { themeSet, allowLocalFiles: true, html, engine: (opts) => engine(opts).use(latticeVideoRecords), options: { math: false } };
`;
}
const MARP_CONFIG_CJS = marpConfigCjs();

/** Where VS Code registers the stub of a theme file the hand-off ships (`lattice.css`, `themes/<palette>.css`). */
const vscodeStubPath = (p) => `.vscode/themes/${String(p).split('/').pop()}`;

/**
 * THE VS CODE THEMES A HAND-OFF REGISTERS: a directive-only stub of each PALETTE it ships (lib/export/marp-vscode-stub.js), under
 * `.vscode/themes/`. Marp for VS Code re-processes every registered theme on every keystroke; the stubs cost it next to nothing,
 * and the styling arrives from the stylesheet the trailer links (VSCODE_STYLESHEET). The engine's stub is not cut here: it is a
 * built file (STATIC_ASSETS, VSCODE_ENGINE_STUB), because it keeps a few of the engine's declarations. marp-cli keeps the full files.
 * @param {{ path: string, css: string }[]} themes  the palette files as registered (`themes/<palette>.css`; `lattice.css` is skipped)
 * @returns {{ path: string, css: string }[]}  the stub files to write, each `.vscode/themes/<basename>`
 */
function vscodeThemeStubs(themes) {
  const { stubOf } = require('./marp-vscode-stub.js');
  return themes.filter(({ path: p }) => vscodeStubPath(p) !== VSCODE_ENGINE_STUB)
    .map(({ path: p, css }) => ({ path: vscodeStubPath(p), css: stubOf(css) }));
}

/**
 * .vscode/settings.json for the bundle — registers the bundled palette with the
 * Marp for VS Code extension so opening the deck previews in the right theme.
 * `themes` is the workspace-relative path list (lattice.css + the palette files);
 * lattice.css is included because every palette `@import 'lattice'` by name.
 *
 * `markdown.marp.html: "all"` turns raw HTML on in the extension, which reads neither the
 * marp-cli config's allowlist nor its engine (the deck's own script is still stripped from
 * the file, § 11). The extension defaults to escaping raw HTML, so without it the deck's
 * trailing runtime `<script>` tags print as literal text across the preview's
 * last slide. Enabling it is necessary for the tags to survive; whether the
 * preview WEBVIEW then executes them is a separate question the extension owns
 * (engineering/gotchas.md § "VS Code / marp-vscode"). `html` replaced the boolean
 * `enableHtml` in marp-vscode 3.0.0 (2024-12-31); 3.6.1 shows a deprecation warning
 * when the old key is set, so the bundle writes the new key only.
 */
function vscodeSettings(themes) {
  // `mathTypesetting: off` — the deck's math is already typeset (lib/export/marp-bundle-math.js), and
  // `off` is the one value that also disables a deck's own `math:` directive in the extension.
  return `${JSON.stringify(
    { 'markdown.marp.themes': themes, 'markdown.marp.html': 'all', 'markdown.marp.mathTypesetting': 'off' },
    null,
    2,
  )}\n`;
}

/**
 * package.json for the bundle. The ONLY dependency is marp-cli (so `npm install`
 * → `npm run pdf` works). Listing `@laticent/lattice` here would break
 * `npm install` outright: it is not published to the public registry, so npm
 * 404s on it and the recipient never gets marp-cli either. Lattice ships no
 * engine in the bundle — it is rendered with Marp.
 */
function packageJson(name) {
  const file = safeName(name);
  return {
    name: `${file}-marp-export`,
    private: true,
    description: `Portable Marp bundle of the "${name}" Lattice deck`,
    scripts: {
      pdf: `marp ${file}.md --config-file marp.config.cjs --allow-local-files -o ${file}.pdf`,
      html: `marp ${file}.md --config-file marp.config.cjs --allow-local-files -o ${file}.html`,
      pptx: `marp ${file}.md --config-file marp.config.cjs --allow-local-files --pptx -o ${file}.pptx`,
    },
    dependencies: {
      '@marp-team/marp-cli': MARP_SUPPORT.cli.range,
    },
  };
}

/**
 * .vscode/extensions.json — makes the bundle a VS Code project that asks for its one
 * extension. Opening the folder shows "Do you want to install the recommended 'Marp for
 * VS Code' extension…?" with an Install button (measured on VS Code 1.142.0 desktop, a
 * fresh profile), so the reader never has to search the Marketplace.
 */
function vscodeExtensions() {
  return `${JSON.stringify({ recommendations: ['marp-team.marp-vscode'] }, null, 2)}\n`;
}

/**
 * .vscode/tasks.json — the package.json scripts under Terminal → Run Task…, so a reader
 * can export from VS Code without a terminal. VS Code's `npm` task type, not a shell
 * line: it runs the same on every OS, where `npm install && npm run pdf` would fail in
 * Windows PowerShell 5.1, which has no `&&`. Each export depends on the install task,
 * so the first run installs marp-cli by itself (measured: a folder with no
 * node_modules, Run Task → "Marp: export PowerPoint", wrote the .pptx). Tasks run only
 * in a trusted folder, which the README's step 2 covers.
 */
function vscodeTasks() {
  const install = 'Marp: install marp-cli';
  const exportTask = (label, script) => ({ label, type: 'npm', script, dependsOn: install, problemMatcher: [] });
  return `${JSON.stringify(
    {
      version: '2.0.0',
      tasks: [
        { label: install, type: 'npm', script: 'install', problemMatcher: [] },
        exportTask('Marp: export PDF', 'pdf'),
        exportTask('Marp: export PowerPoint', 'pptx'),
        exportTask('Marp: export HTML', 'html'),
      ],
    },
    null,
    2,
  )}\n`;
}

/** README.md for the bundle. `themes` is the list of bundled theme paths;
 *  `agent` (caller-driven) adds the "extend with an AI agent" section + rows
 *  when truthy — the CLI passes `includeAgent`, the browser passes `agentOk`. */
// What the README says about overflow, per level. Written per-level because the
// prose used to be unconditional: an `off` bundle shipped documentation telling its
// recipient that clipped slides carry a "Content clipped" tag — in the one bundle
// where they carry nothing.
const OVERFLOW_README = Object.freeze({
  reader: 'Rather than lose it quietly, this deck tags such a slide **"Content clipped"** '
    + 'along its bottom edge.\n\nRe-export from Lattice to change that — `--overflow-marker=author` '
    + 'for the full editing signal (a red ring and per-cell "Fix Me" tags), or '
    + '`--overflow-marker=off` for no marker at all. Without Lattice to hand, edit the '
    + '`overflowMarker` value in the export-settings block at the end of the deck (`application/lattice-export-settings`).',
  author: 'This deck was exported with the **authoring** signal on, so such a slide carries a '
    + 'red ring, an "Overflows" flag, and "Fix Me" tags on the boxes that overran. That is a '
    + 'working view, not a delivery one — re-export with `--overflow-marker=reader` (or edit '
    + '`overflowMarker` in the export-settings block at the end of the deck) before sharing it.',
  off: '**This deck was exported with no overflow marker**, so a clipped slide looks finished '
    + 'and nothing on the page will tell you. If you did not choose that, re-export with '
    + '`--overflow-marker=reader`, or edit `overflowMarker` in the export-settings block at '
    + 'the end of the deck.',
});

function readme({ name, palette, themes, agent, overflowMarker, vscodeStubs = false }) {
  // `vscodeStubs` — VS Code registers the stubs under .vscode/themes/ and the deck links lattice-vscode.css (`vscodeThemeStubs`).
  // A bundle carrying a theme that stylesheet was not built from (the Studio's library theme) registers the full themes instead.
  const stubbed = Boolean(vscodeStubs);
  // Prose keeps `name` as given; every PATH and COMMAND uses the safe slug, which
  // is the name both producers write the deck file under. (The in-browser producer
  // passes an already-slugged `name`, so its README heading reads the slug — the
  // CLI's reads the deck's real title.)
  //
  // EVERY STEP BELOW WAS DONE, NOT INFERRED (2026-10-16): VS Code 1.142.0 desktop with a
  // fresh profile and Marp for VS Code 3.6.1 from the Marketplace, and marp-cli 4.5.1 on
  // Node 22 from a fresh unzip. The prompts are quoted as VS Code shows them. Re-verify
  // with tools/vscode-preview-probe.mjs and a clean `npm install` before changing a step.
  // The command-line route also ran (2026-10-17) on Windows Server 2025 in PowerShell 5.1
  // and cmd.exe, and on macOS in zsh, each from a fresh unzip. The shortcuts and the
  // File menu entry are read from VS Code 1.142's own keybinding and menu definitions.
  const file = safeName(name);
  return `# ${name}

This folder is a Lattice deck packaged for **Marp**. Everything it needs is already in
here: the slides, the \`${palette}\` theme, the fonts, and the small scripts that draw its
diagrams and charts. You do not install a theme or edit any settings by hand.

You can work with it two ways, and they produce the same result, except that only the
command line and the *Marp:* tasks leave hidden slides out (see **Hidden slides** below):

- **In VS Code**, to edit the slides with a live preview and export from the editor.
- **From the command line**, with marp-cli, to export in one command.

## What you need

| For | Install |
|---|---|
| Editing and previewing | [Visual Studio Code](https://code.visualstudio.com). It offers the Marp extension for you in step 3. |
| Exporting a PDF, PowerPoint or image, on either route | Google Chrome or Microsoft Edge. Marp drives the browser in the background; you will not see a window. (Marp can also use Firefox; this bundle was tested with Chrome.) |
| The command line, or VS Code's export tasks | [Node.js](https://nodejs.org) 18 or later. |

## Quick start: VS Code

1. **Open this folder.** If it came as a zip, unzip it first. In VS Code, choose **File → Open Folder…** and pick
   the folder that contains this README. Open this folder itself, not a folder above it:
   the theme settings in \`.vscode/\` only apply when this is the folder you opened. (The
   first time VS Code ever runs, a *Welcome to VS Code* window comes first; click
   **Continue without Signing In**, then **Get Started**.)
2. **Trust the folder.** VS Code opens a new folder in **Restricted Mode**: a banner at
   the top says *"Restricted Mode is intended for safe code browsing"*, and the bottom-left
   corner reads *Restricted Mode*. Click **Manage** in the banner, then **Trust**. Until you
   do, VS Code ignores the folder's theme settings and will not run its export tasks. (If
   VS Code instead asks *"Do you trust the authors of the files in this folder?"*, choose
   **Yes, I trust the authors**.)
3. **Install Marp for VS Code.** A notification asks *"Do you want to install the
   recommended 'Marp for VS Code' extension from Marp team for this repository?"* Click
   **Install**, then **Trust Publisher & Install**. Missed it? Open the Extensions view
   (Ctrl+Shift+X, or Cmd+Shift+X on macOS), search for **Marp for VS Code**, and install it.
4. **Open the deck.** Click \`${file}.md\` in the Explorer.
5. **Open the preview.** Click **Open Preview to the Side** at the top right of the editor,
   or press Ctrl+K then V (Cmd+K then V on macOS).
6. **Turn on the deck's scripts (required).** The preview first shows *"Some content
   has been disabled in this document"*. Until you allow it, the deck does not render as
   Lattice draws it: its settings block (the deck's \`class:\`, finish, logo and the rest)
   is not read, and diagrams and charts stay unfinished. Click that message and
   choose **Disable** (*"Allow all content and script execution"*). VS Code remembers the
   choice for this folder. The scripts it allows are the deck's own bundled renderers; Lattice
   removed every other script from the deck when it exported.
7. **Export.** Click in the editor that shows \`${file}.md\` (not the preview), then click
   the Marp icon at its top right (*Show Quick Pick Of Marp Commands*) and choose **Export
   Slide Deck…**. In the save dialog, pick the format in the file-type list **and** make
   the file name end with its extension: \`.pdf\`, \`.pptx\` or \`.html\`.
   **The name decides the format**: Marp reads only the extension of the file you save,
   so choosing *HTML* in the list but keeping the name \`${file}.pdf\` still saves a
   PDF. (\`.png\` and \`.jpeg\` save the first slide only.)
   Or choose **Terminal → Run Task…** and pick **Marp: export PDF**, **Marp: export
   PowerPoint** or **Marp: export HTML** (the list also shows tasks other tools offer;
   pick one that starts with *Marp:*). Each task first runs \`npm install\`. The first time,
   that downloads marp-cli, which takes a few seconds; after that it finishes at once, even
   offline. Both routes give the same result, except for hidden slides (below): only the
   tasks leave them out.

Edit \`${file}.md\` and the preview updates as you type.

## Quick start: command line

In a terminal, in this folder:

\`\`\`sh
npm install       # once: installs marp-cli, the only dependency
npm run pdf       # → ${file}.pdf
npm run pptx      # → ${file}.pptx
npm run html      # → ${file}.html
\`\`\`

To export without installing anything into the folder:

\`\`\`sh
npx @marp-team/marp-cli@${MARP_SUPPORT.cli.major} ${file}.md --config-file marp.config.cjs --allow-local-files -o ${file}.pdf
\`\`\`

${marpSupportLine()}

Always pass \`--config-file marp.config.cjs\`. It registers the theme and lists the HTML
the deck may use. Do **not** add \`--html\`: that replaces the list with "everything".
Each export prints *"WARN Insecure local file accessing is enabled"*. That is expected:
\`--allow-local-files\` lets the browser read the fonts and images in this folder.

## What each export gives you

- **PDF**: the complete deck, one page per slide. The one to share.
- **PowerPoint**: the complete deck, one picture per slide. It looks the same, but you
  cannot edit the text in PowerPoint; edit \`${file}.md\` and export again.
- **HTML**: opens in a browser and draws the deck there, so it needs the scripts and
  fonts in this folder next to it. Opened here, it is complete. Moved on its own, its
  diagrams and charts disappear; to share it, send the whole folder as a zip.
- **The VS Code preview**: complete once you allow scripts in step 6. Use it to write;
  export to check the final slides.

**Hidden slides.** A slide marked \`<!-- _hide: true -->\` stays in \`${file}.md\` but is left out
of every export built with \`marp.config.cjs\`: the \`npm run\` commands and the *Marp:* tasks
under **Terminal → Run Task…**. The slides after it are numbered without it. **Marp for VS
Code does not read \`marp.config.cjs\`**, so its preview shows a hidden slide, and so does its
own **Export Slide Deck…** command (step 7), with every slide numbered. To leave hidden slides
out, export with a *Marp:* task. Delete the line to show the slide again.

## If something looks wrong

| You see | Do this |
|---|---|
| Plain slides: system fonts, no colors, no layout | You opened a folder above this one, or the folder is not trusted. Open this folder itself (step 1) and trust it (step 2).${stubbed ? ' If only the VS Code preview is plain and an exported PDF is not, the deck lost its last lines: put back `<link rel="stylesheet" href="lattice-vscode.css">` above its scripts.' : ''} |
| An export came out as a PDF when you wanted another format | The file name decides the format. Export again and end the name with \`.pptx\` or \`.html\` (step 7). |
| *"The specified theme … is not recognized by Marp for VS Code"* | The deck was opened before the folder was trusted. Trust it (step 2), then close the deck and open it again. |
| Diagrams or charts missing in the preview, or the banner *"Some content has been disabled"* | Allow scripts (step 6). |
| HTML tags like \`<div>\` or \`<script>\` printed on the slides in VS Code | The folder is not trusted: trust it (step 2). If it is trusted, your Marp for VS Code is older than 3.0; update it in the Extensions view. |
| Fractions and superscripts collapsed onto one line, or \`<svg\` printed inside an equation, in VS Code | The folder is not trusted. Trust it (step 2). |
| *"No suitable browser found"* | Install Chrome or Edge. If one is installed somewhere unusual, point Marp at it: on the command line, set the \`CHROME_PATH\` environment variable to its path; in VS Code, set **Markdown › Marp: Browser Path** (\`markdown.marp.browserPath\`) in Settings. |
| *"No usable sandbox!"* when exporting on Linux | On the command line, run the export with \`CHROME_NO_SANDBOX=1\` set (for example \`CHROME_NO_SANDBOX=1 npm run pdf\`). In VS Code, quit it and start it from a terminal where that variable is set. |
| A task does nothing, or VS Code says tasks are not allowed | Trust the folder (step 2). |
| \`npm: command not found\` | Install Node.js 18 or later. |
| An HTML file with no diagrams or charts | It was moved out of this folder. Open the copy in this folder, or send the folder as a zip. |

## Editing the deck

Edit \`${file}.md\` and export again. That works for slides, prose, per-slide
\`<!-- _class: … -->\` directives, and the deck-wide settings.

**A new slide in any layout:** on an empty line, type \`lattice-\` and press **Ctrl+Space**
(**⌃Space** on a Mac). VS Code lists every layout with a one-line description; pick one and it
writes the slide's skeleton, ready to fill in. Start the slide with \`---\` first.

**The deck-wide settings have two homes, one for each reader.** The front matter at the
top (\`theme:\`, \`paginate:\`, \`header:\`, \`footer:\`, …) is what Marp reads. Lattice's
own settings (\`class:\`, \`color-mode:\`, \`finish:\`, \`logo:\`, \`meta:\`, …) sit directly
under it, between \`<script type="application/lattice-settings">\` and \`</script>\`. Edit
them there, one per line, as you would the front matter. The preview and every export
pick them up as you type, including VS Code's own Export command.

A \`class:\` there reaches **every** slide, including one that sets its own
\`<!-- _class: … -->\`. A slide turns the section rail back on with
\`<!-- _class: content with-progress -->\`. A \`class:\` written in the front matter
instead also works, in marp-cli right away and in the VS Code preview once you save;
VS Code's Export command reads only the block.

**Equations are the other exception.** Lattice typeset each one when it exported, because
Marp's own math typesetter can run code hidden in a formula, so it is switched off here.
The TeX stays readable inside each equation's \`<annotation>\`; to change an equation,
edit the source deck and re-export. A dollar sign in prose, and in a \`header:\` or
\`footer:\`, is written \`\\$\` for the same reason.

### If a slide overflows

A slide whose content was taller than the frame is **clipped**: the extra content is not
scrollable and is not printed. Trimming it, or moving it to a layout with more room, is
the only fix.

${OVERFLOW_README[resolveOverflowMarker(overflowMarker, EXPORT_DEFAULT_MARKER)]}

### What Marp renders differently from Lattice

Some Lattice features are built while the deck is parsed, earlier than any Marp tool lets
a plugin in, and some come from code that a Marp render never runs. Each one falls back to
something readable:

${fidelityNotes().map((line) => line).join('\n')}

Outside that list, the theme, the typography, the diagrams, the charts and every
component layout we have rendered through Marp come out the same. If a slide looks wrong
here and right in Lattice, it is a bug worth reporting.

${agent ? `## Extend it with an AI agent

This folder carries the Lattice component catalog, so an AI coding agent (Claude,
Copilot, Cursor, …) can keep authoring the deck correctly. Open this folder with your
agent and point it at \`AGENTS.md\`: it explains how to pick a component, honor its
slots, and stay within each layout's content **capacity**, so added slides don't
overflow.

` : ''}## What's in here

| Path | What it is |
|---|---|
| \`${file}.md\` | The deck. Edit this. |
| \`lattice.css\` | The Lattice layout stylesheet. |
| \`themes/\` | The \`${palette}\` theme (+ dark) and every theme it builds on. |
| \`fonts/\` | The typefaces. Keep them beside \`lattice.css\`, or the type falls back silently. |
| \`lattice-runtime-min.js\`, \`lattice-dagre-min.js\`, \`mermaid-v11-min.js\` | Draw the diagrams, charts and structural layouts in the browser. |
| \`lattice-plugin-icons.js\`, \`lattice-plugin-avatars.js\` | Icon and avatar drawings, loaded when a slide uses one. |
| \`LICENSE\`, \`LICENSE-EXCEPTIONS\` | Lattice's own terms: the AGPL-3.0, and the Lattice Output Exception, which lets you publish a deck that Marp CLI or Marp for VS Code renders from these files under terms of your choice, as long as the Marp tool, its settings in this folder, and these files' CSS and JavaScript are unmodified. Keep both with the folder when you pass the folder on. |
| \`THIRD-PARTY-LICENSES.txt\` | The full license texts for the third-party files here: MIT for Mermaid, dagre-d3-es, Lodash, Tabler Icons and the KaTeX fonts, and the SIL Open Font License 1.1 for the other fonts. Keep it with the folder when you pass the folder on. |
${stubbed ? `| \`lattice-vscode.css\` | The same layout stylesheet and themes, already shaped the way the VS Code preview shapes them. The deck links it (the \`<link rel="stylesheet" …>\` line above its scripts), so the preview styles the slides without re-processing the whole stylesheet on every keystroke. marp-cli does not use it. |
| \`.vscode/themes/\` | What VS Code registers: only each theme's name and slide sizes. The styling comes from \`lattice-vscode.css\`. |
` : ''}| \`.vscode/lattice.code-snippets\` | One VS Code completion per layout: type \`lattice-\` and press Ctrl+Space. For layout names inside \`<!-- _class: \` as you type, install the \`lattice-layouts.vsix\` extension from the Marp kit (<https://github.com/Laticent/kits/tree/main/marp>): **Extensions → ⋯ → Install from VSIX…**. |
| \`.vscode/settings.json\` | Registers the theme (${(stubbed ? themes.map(vscodeStubPath) : themes).join(', ')}) and turns on HTML for Marp for VS Code. |
| \`.vscode/extensions.json\` | Makes VS Code offer to install Marp for VS Code (step 3). |
| \`.vscode/tasks.json\` | The **Marp: export …** tasks under Terminal → Run Task…. |
| \`marp.config.cjs\` | The marp-cli settings: the theme and the HTML the deck may use. |
| \`package.json\` | Pins marp-cli and defines \`npm run pdf\`, \`pptx\` and \`html\`. |${agent ? `
| \`AGENTS.md\`, \`agent/\` | The entry point and component catalog for an AI agent. |` : ''}
| \`assets/\` | The images the deck uses, if any. |
`;
}

/**
 * AGENTS.md for the bundle — the vendor-neutral entrypoint that lets an AI agent
 * extend the exported deck with full Lattice knowledge. Tailored to the bundle's
 * OWN layout (the repo's AGENTS.md points at repo paths/tooling that don't exist
 * here), and honest that the catalog is a frozen snapshot. `version` is the
 * Lattice version that produced the bundle (optional).
 */
function agentsMd({ name, version }) {
  const stamp = version ? `Lattice ${version}` : 'Lattice';
  const file = safeName(name);
  return `# AGENTS.md — extend this deck with an AI agent

This folder is a portable **Marp** bundle of the "${name}" deck, exported from
Lattice. It carries the Lattice component catalog so an AI agent (Claude,
Copilot, Cursor, an SDK agent) can keep authoring the deck correctly — picking
the right layout, honoring each component's slots, and staying within its
content capacity.

## The deck

- \`${file}.md\` — the slides. Each opts into a Lattice **component** via a
  \`<!-- _class: <name> -->\` directive and fills its slots with ordinary
  Markdown. Edit this file; re-render per \`README.md\` (Marp — the VS Code
  extension or marp-cli). The deck-wide Lattice settings (\`class:\`,
  \`color-mode:\`, \`finish:\`, …) live in the
  \`<script type="application/lattice-settings">\` block directly under the front
  matter, one YAML key per line; edit them there. A \`class:\` there reaches every
  slide, and a slide adds its own with \`<!-- _class: … -->\`.

## Pick the right component

- \`agent/components.pick.md\` — **start here.** One line per component: bucket,
  axes, search tags, **\`capacity\`** + escalation target, the components it is most
  often confused with, and a one-line purpose. The whole catalog is ~4k tokens, so skim
  or grep it to CHOOSE a layout. **Never invent a \`_class\` that isn't in it.**
- \`agent/components.json\` — the full machine-readable catalog behind it: slots,
  authoring skeleton, and \`whenToUse\` / \`antiPatterns\` / \`related\` prose.
  Consult it for the component you picked; at ~95k tokens it is not a document to read
  end to end.
- **Count first, then filter by capacity.** A layout overflows when it holds
  more elements than it's built for — the most common authoring slip. Before
  choosing a \`_class\`, count your content (items / rows / columns / code lines)
  and check the component's \`capacity\` \`{ axis, sweet, soft, hard, escalateTo }\`:
  \`sweet\` is ideal, past \`soft\` it crowds, past \`hard\` it overflows. Over
  \`hard\`? Take an \`escalateTo\` target or split across slides. Not every
  component declares \`capacity\` yet; where it's absent, judge by the skeleton
  and split when a slide looks crowded.

## Rules agents most often break

- **Card-style layouts use nested bullets, not inline bold:** \`- Title\` then
  \`  - body\`, never \`- **Title.** body\`.
- **Slots + skeletons in the catalog are the contract** — follow the selectors;
  don't improvise structure.
- **No new \`$…$\` math here.** The equations are typeset at export and Marp's
  math is off in this bundle (it can run code hidden in a formula), so new TeX
  shows as text. Write it in the Lattice source and re-export. Keep a prose
  dollar escaped as \`\\$\`.

## Provenance

The catalog is a **frozen snapshot** taken when this deck was exported
(${stamp}). It reflects the components available then; a newer Lattice may add
more. Re-export from Lattice to refresh it.
`;
}

// `resolveExportOverflowMarker` lives in lib/core/resolve-overflow-marker.js, beside the levels it
// resolves, and is re-exported from here for the callers that already import it from this module.
// It moved so the Studio can import it: the docs dev server's CommonJS shim serves only a file
// that requires nothing, and this one requires a great deal.

// A `bleed` slide's ink, baked from the photo the bundle carries (lib/export/marp-bleed-ink.js): both producers call it with
// their own photo reader and pixel sampler.
const { bakeBleedInk } = require('./marp-bleed-ink.js');

module.exports = {
  MARP_SHEET,
  prepareMarpSheet,
  bakeBleedInk,
  OVERFLOW_MARKER_LEVELS,
  resolveExportOverflowMarker,
  MARP_SUPPORT,
  marpSupportLine,
  STATIC_ASSETS,
  AGENT_ASSETS,
  fontAssetsFor,
  withoutEmojiFont,
  marpScopableCss,
  RUNTIME_SCRIPTS,
  RUNTIME_SCRIPT_SRCS,
  FRONT_MATTER_TYPE,
  readFrontMatterBlock,
  frontMatterBlock,
  MARP_CONFIG_CJS,
  marpConfigCjs,
  VSCODE_STYLESHEET,
  KIT_VSCODE_STYLESHEET,
  VSCODE_ENGINE_STUB,
  VSCODE_ONLY_ASSETS,
  vscodeStubPath,
  vscodeThemeStubs,
  withRuntimeScripts,
  withRuntimeScriptsReport,
  withoutCodeRecords,
  withImageRecordsAsMarp,
  mapImageRefs,
  mapFrontMatterLogo,
  sampleAssetNames,
  withSampleAssets,
  safeName,
  packageJson,
  vscodeSettings,
  vscodeExtensions,
  vscodeTasks,
  readme,
  agentsMd,
};
