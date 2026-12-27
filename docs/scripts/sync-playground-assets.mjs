// Stage the runtime assets the playground fetches/loads at runtime into a
// CONTENT-HASHED directory, so a redeploy can never serve them stale:
//   - dist/feybon-runtime-preview-min.js → public/playground/v/<hash>/feybon-runtime.js
//       (the DOM-transform + Mermaid bundle, loaded inside the preview iframe;
//        renders charts/split-panels and orchestrates Mermaid — the same
//        bundle marp-vscode preview uses. We stage the MINIFIED build: the
//        preview fetches it over the wire, where size matters; the readable
//        dist/feybon-runtime.js stays the devtools/debug artifact. ~1.5MB→300KB.)
//   - dist/feybon-min.css      → public/playground/v/<hash>/palettes/feybon.css
//       (the @theme feybon engine; minified for the same reason. ~727KB→362KB.)
//   - dist/palettes-min/<name>-min.css → public/playground/v/<hash>/palettes/<name>.css
//       (the per-palette token files, fetched + registered by the playground
//        engine to render in the chosen palette. We stage the MINIFIED build —
//        the same one the Export-to-Marp bundle ships — under the unversioned
//        <name>.css dest, so the themeBase fetch sites are unchanged.)
//   - dist/styles-min/<module>.css + a generated styles/needs.json → public/playground/v/<hash>/styles/
//       (the on-demand style loader's input: feybon-min.css cut into 187 ordered modules, and the
//        index of which document tokens each one needs. docs/src/lib/style-loader.ts fetches the
//        index and only the modules a deck uses; engineering/decisions/2026-10-18-on-demand-styles.md.)
//   - public/playground/esm/ (the ESM engine, its chart kernels and chunks; built, not committed)
//                               → public/playground/v/<hash>/esm/
//   - public/playground/feybon-katex.js (committed on-demand KaTeX bundle,
//     tools/build-katex-provider.js — split out of the engine bundle above,
//     see engineering/decisions/2026-07-10-landing-perf-katex-defer.md §4)
//                               → public/playground/v/<hash>/feybon-katex.js
//
// The staged DEST names are unversioned-of-content on purpose (feybon-runtime.js,
// palettes/feybon.css): the fetch sites (runtimeUrl / themeBase) are unchanged, so
// swapping the SOURCE to the minified build is invisible to every consumer — only
// the bytes (and thus the content hash) change. The minified variants are built by
// the same `npm run build` (build-runtime.js emits both; feybon-min.css via the
// css pipeline) and already back the Export-to-Marp path, so they're guaranteed
// present and behaviorally identical to the readable builds.
//
// WHY HASHED. These three asset kinds are served from fixed public/ URLs. Astro
// content-hashes its own page JS, so a redeploy refreshes the page, but the
// fixed-URL assets are cached by the browser/CDN and served STALE — the page's
// new layout list renders against the old CSS (a blank funnel, a collapsed
// pricing grid; see the 2026-06 funnel/pricing incident). Staging under
// `v/<hash>/` and having the pages build `playground/v/<hash>/…` URLs (via
// asset-version.mjs) makes any content change a new URL → a guaranteed cache
// miss. The fetch sites are unchanged: they only append a filename to the
// hash-versioned `themeBase`.
//
// Staged at docs-build time (like sync-portal). NOT committed — regenerated
// each build from repo source so they can't drift. The whole `v/` tree is
// rewritten each run, so only the current hash survives.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PARTS, partFile } from '../../lib/runtime/parts/table.mjs';
import { composePreviewSheet, PREPARED_PREVIEW_FILE, PREPARED_THEME_FILE, prepareThemeFontUrls } from '../src/lib/theme-font-urls.mjs';
import { collectGalleryAssets, loadExampleDecks, loadGalleries } from '../src/playground/galleries.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
// Where a plugin's library lives: its own committed copy when it vendors one (lib/core/payload-path.js).
const libraryPath = (name) => createRequire(import.meta.url)(join(repoRoot, 'lib', 'core', 'payload-path.js')).payloadPath(name, repoRoot);
// Per-palette themes: the MINIFIED dist build (same bytes the Export-to-Marp
// bundle ships), staged under the readable <name>.css dest.
const distThemesDir = join(repoRoot, 'dist', 'palettes-min');
// Preview-fetched engine CSS + runtime: stage the MINIFIED builds (the readable
// dist/feybon.css + dist/feybon-runtime.js remain the debug artifacts).
const feybonCss = join(repoRoot, 'dist', 'feybon-min.css');
// The PREVIEW build of the runtime: the minified runtime without the fluid viewer's chart readers, which only a
// `feybon --fluid` export runs (tools/build-runtime.js PREVIEW_FILE). About 8.6KB gzipped off every engine route.
const runtimeJs = join(repoRoot, 'dist', 'feybon-runtime-preview-min.js');
// The dagre layout engine, split OUT of the runtime bundle. It is fetched only by
// a preview document that carries a drawn state chart, via a `<script src>` the
// host emits before the runtime tag — the same conditional shape mermaid uses.
// Inlined into feybon-runtime.js until then, which put it on the eager path:
// 25.9 KiB gzipped for every reader of every deck, for an engine only a BRANCHING
// machine uses. See tools/build-dagre-bundle.js.
const dagreJs = join(repoRoot, 'dist', 'feybon-dagre-min.js');
// The glow bake, split out of the preview runtime the same way (tools/build-runtime.js GLOW_FILE): the runtime fetches
// it from beside itself only on a live screen under 2x showing a radial-glow finish (lib/runtime/glow-bake-lazy.mjs).
const glowBakeJs = join(repoRoot, 'dist', 'feybon-glow-bake-min.js');
const pgDir = join(here, '..', 'public', 'playground');
// KaTeX, split out of the engine bundle (tools/build-playground.js's `katex`
// alias — see engineering/decisions/2026-07-10-landing-perf-katex-defer.md
// §4) into its own committed bundle, staged as a SIBLING of feybon-
// playground.js so docs/src/lib/ensure-plugin-libraries.ts finds it beside the engine by the
// name the math manifest's `assets.library` gives it.
const katexProviderJs = join(pgDir, 'feybon-katex.js');

// The full asset set, as [destRelativePath, absoluteSource]. destRelativePath
// is the path under the hashed dir (and exactly what the pages request).
const assets = [
  ['feybon-runtime.js', runtimeJs],
  ['feybon-dagre.js', dagreJs],
  ['feybon-glow-bake.js', glowBakeJs],
  // The preview runtime's parts: code only some slides need, loaded from beside it (lib/runtime/parts/table.mjs).
  ...PARTS.map((p) => [partFile(p.name), join(repoRoot, 'dist', `feybon-part-${p.name}-min.js`)]),
  // Each browser-drawn plugin's library (function-plot today), DERIVED from the plugin registry
  // (lib/plugins/hydrate.generated.js), so a new plugin's library is staged without an edit here.
  // The SAME build the CLI emulator injects (the version package-lock.json locks). Staged as a
  // sibling of feybon-runtime.js on purpose: the runtime's plugin host loads it on demand by its
  // file name, one filename over from its own URL (lib/plugins/host-browser.mjs), so a deck with a
  // ```functionplot fence draws on every host that loads the runtime, and no host threads a URL. A
  // deck without a plot never fetches it.
  ...createRequire(import.meta.url)(join(repoRoot, 'lib', 'plugins', 'hydrate.generated.js')).HYDRATORS
    .filter((h) => h.payload)
    .map((h) => [h.payload.file, libraryPath(h.name)]),
  // …and each RUNTIME-drawn plugin's library (Mermaid), from the same registry
  // (lib/plugins/drawn.generated.mjs), beside the runtime for the same reason: the runtime's
  // diagram pass asks the plugin host for it (`ensureLibrary`), so no page threads its URL.
  // The plugin's OWN copy when it vendors one (Mermaid), so the site serves what every other surface ships.
  ...Object.entries((await import(pathToFileURL(join(repoRoot, 'lib', 'plugins', 'drawn.generated.mjs')).href)).RUNTIME_DRAWN)
    .filter(([, d]) => d.payload)
    .map(([name, d]) => [d.payload.file, libraryPath(name)]),
  ['feybon-katex.js', katexProviderJs],
  // Each plugin's data script (the icons plugin's drawings), split out of the engine bundle like
  // KaTeX and staged beside it, DERIVED from the plugin registry (lib/plugins/data.generated.js)
  // so a new data plugin is staged without an edit here. docs/src/lib/ensure-plugin-data.ts
  // derives each URL from the engine's by the same file name.
  ...Object.keys(createRequire(import.meta.url)(join(repoRoot, 'lib', 'plugins', 'data.generated.js')).DATA_LOADERS)
    .map((name) => [`feybon-plugin-${name}.js`, join(pgDir, `feybon-plugin-${name}.js`)]),
  ['palettes/feybon.css', feybonCss],
];
for (const file of readdirSync(distThemesDir)) {
  if (file.endsWith('-min.css')) {
    const dest = file.replace(/-min\.css$/, '.css');
    assets.push([`palettes/${dest}`, join(distThemesDir, file)]);
  }
}
// feybon.css's @font-face block references each face by a co-located relative
// `url(fonts/<file>.woff2)` (lib/fonts/text-faces.js's own doc comment: "resolved
// relative to the stylesheet") — correct for the npm package, where dist/fonts/
// sits next to dist/feybon.css, but nothing staged that fonts/ dir here, so the
// relative ref 404'd wherever the CSS text ended up embedded (single-slide-
// render.ts inlines it into a srcdoc iframe with no base URL of its own, so it
// resolved against the PARENT page instead — e.g. /studio/fonts/… — Studio,
// Workbench, and Playground alike; #876). Stage the SAME text faces and emoji slices
// (excluding KaTeX's, staged separately below) under palettes/fonts/, co-located
// with palettes/feybon.css exactly like the KaTeX pattern already does — and
// theme-fetch.ts now rewrites the relative ref to an absolute URL before the
// CSS text is handed to the engine, so it survives being inlined ANYWHERE, not
// just a same-directory fetch.
const { TEXT_FACES } = createRequire(import.meta.url)(join(repoRoot, 'lib', 'fonts', 'text-faces.js'));
// The emoji font's 11 slices are declared in the same sheet with the same relative `url(fonts/…)` (lib/fonts/emoji-faces.js),
// so they are staged beside the text faces or the preview 404s on them and draws the platform's emoji instead.
const { EMOJI_SLICES } = createRequire(import.meta.url)(join(repoRoot, 'lib', 'fonts', 'emoji-faces.js'));
// Feybon Icons too: the sheet declares its three faces the same way (lib/fonts/icon-faces.js), and an icon draws as
// one of its glyphs by default (engineering/decisions/2026-11-01-icon-font.md).
const { ICON_FACES } = createRequire(import.meta.url)(join(repoRoot, 'lib', 'fonts', 'icon-faces.js'));
// Feybon Symbols, the fallback for arrows, math and dingbats: 5 slices in two families, declared the same way (lib/fonts/symbol-faces.js).
const { SYMBOL_SLICES } = createRequire(import.meta.url)(join(repoRoot, 'lib', 'fonts', 'symbol-faces.js'));
const distFontsDir = join(repoRoot, 'dist', 'fonts');
for (const { file } of [...TEXT_FACES, ...SYMBOL_SLICES, ...EMOJI_SLICES, ...ICON_FACES]) {
  assets.push([`palettes/fonts/${file}.woff2`, join(distFontsDir, `${file}.woff2`)]);
}
// On-demand highlight.js grammars — one file per language, plus the manifest of aliases
// and embedded grammars (tools/build-hljs-languages.js). Staged into the same hashed dir
// as the engine bundle so docs/src/lib/ensure-hljs-language.ts derives the directory
// with one path swap, exactly like feybon-katex.js. About 190 files, and the page
// fetches only the ones a deck's fences name — median 2.1 KB.
// THE ENGINE (engineering/decisions/2026-10-14-engine-spine.md): the ESM build tools/build-playground.js
// writes to esm/ — the entry, one module per chart kernel, the chunks they share and chunks.json.
// Staged whole, so each file is in the content hash and a changed chunk moves the directory. The
// single-file feybon-playground.js beside it is no longer staged: no page loads it.
const esmDir = join(pgDir, 'esm');
if (!existsSync(join(esmDir, 'engine.js'))) {
  throw new Error('sync-playground-assets: docs/public/playground/esm/engine.js is missing. Run `npm run playground:build` first.');
}
for (const file of readdirSync(esmDir)) {
  if (file.endsWith('.js') || file === 'chunks.json') assets.push([`esm/${file}`, join(esmDir, file)]);
}

const hljsDir = join(pgDir, 'hljs');
if (existsSync(hljsDir)) {
  for (const file of readdirSync(hljsDir)) {
    if (file.endsWith('.js') || file === 'index.json') assets.push([`hljs/${file}`, join(hljsDir, file)]);
  }
}

// The code formatter's browser half — its entry, one chunk per formatter and the
// formatters' WebAssembly (tools/build-code-format.js). Beside the engine for the same
// reason as the grammars: docs/src/lib/ensure-code-format.ts finds it by one path swap,
// and a deck fetches only the formatter its blocks ask for.
const fmtDir = join(pgDir, 'fmt');
if (existsSync(fmtDir)) {
  for (const file of readdirSync(fmtDir)) {
    if (file.endsWith('.mjs') || file.endsWith('.wasm')) assets.push([`fmt/${file}`, join(fmtDir, file)]);
  }
}

// The sample art — every photo, portrait, logo and poster the templates, galleries and
// example decks show — lives in ONE flat folder, lib/samples/, and decks name it as
// `sample:<name>` (lib/core/bg-image.js resolveAssetUrl). Staged as-is under samples/,
// which the previews pass to the engine as `samplesUrl` (docs/src/lib/samples-base.ts). It
// used to be derived from a walk of every layout folder, because the art lived beside
// the layout that showed it; a template whose image lived anywhere else (the Studio's
// insert skeletons named `logo-1.svg` and `portrait.jpg`, which existed nowhere) failed
// silently. One folder is the whole contract now: a file in it is servable, one outside is not.
const samplesDir = join(repoRoot, 'lib', 'samples');
// The names, for the Studio editor's `sample:` completion (docs/src/components/studio/editor-complete.ts
// `makeAssetCompletion`): staged as samples/index.json below, read from the site on first use.
const sampleNames = [];
for (const file of readdirSync(samplesDir)) {
  if (/\.(svg|png|jpe?g|webp|gif)$/i.test(file)) {
    assets.push([`samples/${file}`, join(samplesDir, file)]);
    sampleNames.push(file);
  }
}
// The names the site served BEFORE the move, kept so a deck someone saved in the Studio from
// an old layout sample or gallery (`![](ada.svg)`, `![bg](image/sample-photo-wide.svg)`)
// still shows its pictures; a bare relative ref resolves against this same folder. Copies,
// not new art: each points at its lib/samples/ file. Additive and tiny (~30 SVGs).
const PEOPLE = ['ada', 'jonah', 'kenji', 'marcus', 'nia', 'priya', 'sofia', 'tomas'];
const BRANDS = ['acme', 'cobalt', 'globex', 'helios', 'initech', 'lumen', 'meridian', 'northwind', 'quanta', 'sable', 'umbra', 'vantage'];
const PHOTOS = ['wide', 'tall', 'pano', 'square', 'column'];
const legacy = [
  ...PEOPLE.flatMap((n) => [[`${n}.svg`, `portrait-${n}.svg`], [`team-profile/${n}.svg`, `portrait-${n}.svg`]]),
  ...BRANDS.flatMap((n) => [[`${n}.svg`, `logo-${n}.svg`], [`logo-wall/${n}.svg`, `logo-${n}.svg`]]),
  ...PHOTOS.flatMap((n) => [[`sample-photo-${n}.svg`, `photo-${n}.svg`], [`image/sample-photo-${n}.svg`, `photo-${n}.svg`]]),
];
for (const [oldName, file] of legacy) assets.push([`samples/${oldName}`, join(samplesDir, file)]);
// Any OTHER local image a "Load a deck" gallery deck references by a relative path (the
// sample art is `sample:` and staged above, so today this finds none). Staged under
// samples/ mirroring each deck-relative ref so the preview resolves them against
// the same samples/ base — no base64 inlining (see galleries.mjs). The decks
// keep clean relative refs in source.
for (const [dest, src] of collectGalleryAssets(repoRoot)) assets.push([dest, src]);
// The Export-to-Marp static assets (minified engine / stylesheet / runtime /
// mermaid), staged under export/ so the Drawing Board's in-browser export can
// fetch them and zip the SAME bundle the CLI produces. Sourced from the shared
// manifest (lib/export/marp-bundle.js) so the two paths can't drift.
const { STATIC_ASSETS, AGENT_ASSETS, MARP_SHEET, fontAssetsFor } = createRequire(import.meta.url)(join(repoRoot, 'lib', 'export', 'marp-bundle.js'));
// The static render assets AND the agent-kit catalog (layouts.json) — both
// staged flat under export/ so the in-browser producer fetches them by basename,
// the same way the CLI reads them from disk.
for (const { from } of [...STATIC_ASSETS, ...AGENT_ASSETS]) {
  assets.push([`export/${basename(from)}`, join(repoRoot, from)]);
}
// …and the engine stylesheet already prepared for Marp, with its font list (tools/build-marp-sheet.js), so the
// in-browser export copies them instead of reading the 1.2 MB sheet three times (deck-export.js `marpSheetFor`).
// Optional: a dist/ built before the pair existed leaves it out, and the export works the sheet out itself.
for (const f of [MARP_SHEET.prepared, MARP_SHEET.facts]) if (existsSync(join(repoRoot, f))) assets.push([`export/${basename(f)}`, join(repoRoot, f)]);
// …and the font supply the bundle carries beside that stylesheet. Derived from
// the SAME `url(fonts/…)` refs inside dist/feybon-min.css that the CLI reads,
// so the browser export ships byte-identical faces (text + KaTeX glyphs) rather
// than a hand-kept subset. Staged under export/fonts/ — one base, mirroring the
// CLI's dist/fonts/ read (drawing-board-export.js fetches them by basename).
const bundledFeybonCss = STATIC_ASSETS.find((a) => a.to === 'feybon.css');
if (bundledFeybonCss) {
  const cssText = readFileSync(join(repoRoot, bundledFeybonCss.from), 'utf8');
  for (const { from } of fontAssetsFor(cssText)) {
    assets.push([`export/fonts/${basename(from)}`, join(repoRoot, from)]);
  }
}
// A PLUGIN'S DOCUMENT ASSETS (its manifest's `assets`, projected into STUDIO_ASSETS): each stylesheet and
// the woff2 fonts of its font directory, staged at the vendor path less `vendor/` (KaTeX's: katex/katex.min.css
// and katex/fonts/), which is where lib/plugins/plugin-assets.mjs reads them, beside the runtime. Same-origin, so
// a math deck's `.katex` styling never reaches a CDN (it was a jsdelivr `<link>` injected into every filmstrip
// preview). Only the woff2 are staged: katex.min.css lists woff2/woff/ttf per face and the browser fetches only
// the first supported format (woff2), so the woff/ttf refs are never requested (no 404s). A sheet's relative
// `url(fonts/…)` resolves against the co-located fonts/. Sourced from the plugin's OWN vendored copy (its
// manifest's `vendor`, sha256-pinned), the one the engine renders with, so the site and the CLI cannot drift.
const vendorPath = (name, key) => createRequire(import.meta.url)(join(repoRoot, 'lib', 'core', 'payload-path.js')).vendorPath(name, key, repoRoot);
const { STUDIO_ASSETS } = await import(pathToFileURL(join(repoRoot, 'lib', 'plugins', 'assets.generated.mjs')).href);
for (const pluginAsset of STUDIO_ASSETS) {
  const manifest = JSON.parse(readFileSync(join(repoRoot, 'lib', 'plugins', pluginAsset.plugin, `${pluginAsset.plugin}.manifest.json`), 'utf8'));
  for (const key of manifest.assets.styles) assets.push([manifest.vendor[key].file.replace(/^vendor\//, ''), vendorPath(pluginAsset.plugin, key)]);
  if (manifest.assets.fonts) {
    const fontDir = vendorPath(pluginAsset.plugin, manifest.assets.fonts);
    for (const file of readdirSync(fontDir)) {
      if (file.endsWith('.woff2')) assets.push([`${pluginAsset.fonts}${file}`, join(fontDir, file)]);
    }
  }
}
// A DRAW FRAME'S MODULE GRAPH (Mermaid's ESM build, `vendor.esm` in its manifest): the files a sandboxed preview frame imports by URL,
// staged under frames/<plugin>/ with the layout the entry's own relative imports expect. The list is the generated registry's, which
// carries the SHA-256 of each file for the frame's import map (lib/packages/draw-frame-core.mjs), so only what the registry names is served.
// An ES module loaded by a sandboxed (opaque-origin) frame is fetched cross-origin and needs CORS: docs/public/_headers for the previews
// on Cloudflare, GitHub Pages for production, and astro.config.mjs for the local servers.
const { DRAW_FRAME_LIBRARIES } = await import(pathToFileURL(join(repoRoot, 'lib', 'plugins', 'draw-frame-libraries.generated.mjs')).href);
for (const [name, lib] of Object.entries(DRAW_FRAME_LIBRARIES)) {
  if (!lib.esm) continue;
  const root = dirname(vendorPath(name, 'esm'));
  for (const rel of Object.keys(lib.esm.integrity)) assets.push([`${lib.esm.dir}${rel}`, join(root, rel)]);
}
// The worked exemplar decks (exemplars/<bucket>/<slug>.md) — fetched on demand by
// the Drawing Board's Drafting picker, trimmed to the chosen tier in the browser
// (lib/exemplars/tier-filter.js). Staged hashed like every other fetched asset so
// a redeploy can't serve a stale deck. Only the authored .md sources ship; the
// committed .pdf renders are review artifacts, not loaded by the app.
const exemplarsDir = join(repoRoot, 'exemplars');
for (const bucket of readdirSync(exemplarsDir)) {
  const bucketDir = join(exemplarsDir, bucket);
  let entries;
  try {
    entries = readdirSync(bucketDir);
  } catch {
    continue; // a stray file at exemplars/ root, not a bucket dir
  }
  for (const file of entries) {
    if (file.endsWith('.md')) assets.push([`exemplars/${bucket}/${file}`, join(bucketDir, file)]);
  }
}

// The on-demand style modules (tools/css-modules.js cuts them, `npm run css:build` writes them) and
// the index that says which modules a document needs. Module files keep feybon-min.css's
// stylesheet-relative `url(fonts/<file>.woff2)`; the loader absolutizes them like theme-fetch.ts does
// for the whole sheet. The index is generated here from the same function the audit runs.
const stylesMinDir = join(repoRoot, 'dist', 'styles-min');
for (const file of readdirSync(stylesMinDir)) {
  if (file.endsWith('.css')) assets.push([`styles/${file}`, join(stylesMinDir, file)]);
}

for (const [, src] of assets) {
  if (!existsSync(src)) {
    console.error(`sync-playground-assets: missing ${src} — run \`npm run build\` in the repo root.`);
    process.exit(1);
  }
}

// The Explore surface's walk plans (2026-07-05 Specimen Book decision §4):
// plans/<name>.json, one per layout, generated from the SAME exported
// `galleryPlan(m)` the PDF renderer and page-count contract consume — the walk
// order cannot fork between the reader and the committed galleries. Generated
// content (not copied files), hashed alongside the file assets so a prose
// change to any gallery slide changes the bytes → the hash → the URL.
const layoutRequire = createRequire(import.meta.url);
const { loadAll } = layoutRequire(join(repoRoot, 'lib', 'layouts', 'index.js'));
const { galleryPlan } = layoutRequire(join(repoRoot, 'tools', 'build-layout-docs.js'));
const { buildFeybonIndex } = layoutRequire(join(repoRoot, 'tools', 'style-needs-feybon.js'));
const generated = loadAll().map((m) => [
  `plans/${m.name}.json`,
  JSON.stringify({ name: m.name, slides: galleryPlan(m) }),
]);

// The TOKEN index, not the verified one: verifying a met alternative against the document needs the
// selector text of every alternative, which makes the index 77 KB gzipped against 14 KB and loads 20% fewer
// bytes. Measured on the Playground, the extra index costs more than the bytes it saves
// (engineering/decisions/2026-10-18-on-demand-styles.md §11).
const styleIndex = buildFeybonIndex({ verified: false });
// The start-up set as ONE file, so a cold session asks for it in one request instead of about 60: the always-needed and
// floor modules closed over `requires` (the same closure style-loader.ts computes), each behind a `/*@fey-module N*/` line.
// `bundleBase` names the endpoint a host WITH server logic can offer to compose any set of modules the same way; a static
// host leaves it unused (the `floor` fetch mode) and the loader never calls it unless asked for `bundle` mode.
const floorIds = new Set(styleIndex.floor);
styleIndex.index.forEach((m, i) => {
  if (m.always) floorIds.add(i);
});
for (const i of floorIds) for (const j of styleIndex.index[i].requires) floorIds.add(j);
const floorCss = [...floorIds]
  .sort((a, b) => a - b)
  .map((i) => `/*@fey-module ${i}*/\n${readFileSync(join(stylesMinDir, styleIndex.modules[i].file), 'utf8')}`)
  .join('');
generated.push(['styles/floor.css', floorCss]);
// feybon.css with its font URLs tokenized once, here, so the page swaps in its themeBase with a string
// replace instead of tokenizing ~560 KB on every visit (theme-font-urls.mjs; #3644 findings).
const preparedBase = prepareThemeFontUrls(readFileSync(feybonCss, 'utf8'));
generated.push(['palettes/' + PREPARED_THEME_FILE, preparedBase]);
// …and the default deck's whole preview sheet, composed by the engine's own ThemeStore from exactly what the
// Studio would register at runtime: the base with KaTeX's faces stripped (theme-fetch.ts `feybonCssFor`) and
// the staged palette. The engine uses it for a default first slide instead of composing one (lib/engine/index.js).
{
  const { ThemeStore } = createRequire(import.meta.url)('../../lib/engine/themes.js');
  const previewSheet = composePreviewSheet(ThemeStore, preparedBase, readFileSync(join(distThemesDir, 'cuoio-min.css'), 'utf8'));
  generated.push(['palettes/' + PREPARED_PREVIEW_FILE, previewSheet]);
}
// The preview frames' agents (fit, font gate, link guard, the Stage's transport) as one same-origin
// file beside the runtime. A frame inherits its page's script policy, which allows no inline script,
// so the builders name this file instead of writing the agents inline (lib/core/frame-agents.mjs).
const { FRAME_AGENTS_FILE, frameAgentsSource } = await import('../../lib/core/frame-agents.mjs');
generated.push([FRAME_AGENTS_FILE, frameAgentsSource()]);
// …and the fit probes the live measured split runs in its hidden frame, for the same reason: the
// inherited policy allows no eval, so the probes reach the frame as a file (docs/src/lib/fit-probes.mjs).
{
  const { FIT_PROBES_FILE, fitProbesSource } = await import('../src/lib/fit-probes.mjs');
  const req = createRequire(import.meta.url);
  generated.push([
    FIT_PROBES_FILE,
    fitProbesSource({
      fitMeasure: req('../../lib/core/fit-measure.js'),
      overflowProbe: req('../../lib/core/overflow-probe.js'),
      tableReflowFit: req('../../lib/core/table-reflow-fit.js'),
    }),
  ]);
}
// …and the sandbox shell the code-package runner and the draw host load their frames through: a
// sandboxed srcdoc would inherit the page's policy too, and refuse the frame's own hashed script
// (lib/packages/sandbox-shell.mjs).
const { SANDBOX_SHELL_FILE, sandboxShellHtml } = await import('../../lib/packages/sandbox-shell.mjs');
generated.push([SANDBOX_SHELL_FILE, sandboxShellHtml()]);
// …and the shell the Webpage export's prune opens the assembled player in: a srcdoc would inherit the page's policy and
// refuse the player's own per-deck script (lib/export/player-frame-shell.mjs).
const { PLAYER_FRAME_FILE, playerFrameShellHtml } = await import('../../lib/export/player-frame-shell.mjs');
generated.push([PLAYER_FRAME_FILE, playerFrameShellHtml()]);
// …and the shell the Studio's export capture frame opens in: a srcdoc would inherit the page's policy and refuse the
// `new Function` function-plot compiles each formula with (lib/export/capture-frame-shell.mjs).
const { CAPTURE_FRAME_FILE, captureFrameShellHtml } = await import('../../lib/export/capture-frame-shell.mjs');
generated.push([CAPTURE_FRAME_FILE, captureFrameShellHtml()]);
// …and the sealed frame that fetches a picture from another site for the Studio, whose own policy admits none
// (lib/packages/image-fetch-shell.mjs; the owner's ruling on #3581, 2026-12-11).
const { IMAGE_FETCH_FILE, imageFetchShellHtml } = await import('../../lib/packages/image-fetch-shell.mjs');
// `http:` only for the e2e build (package.json build:e2e passes `--allow-http`): its stand-in sites are plain http.
// A flag, not an inline `VAR=1 cmd`: cmd.exe, npm's script shell on Windows, refuses that form (the
// docs build failed on windows-2025 there, #4114). FEYBON_E2E_HTTP_FETCH=1 still works from a shell.
const allowHttp = process.argv.includes('--allow-http') || process.env.FEYBON_E2E_HTTP_FETCH === '1';
generated.push([IMAGE_FETCH_FILE, imageFetchShellHtml((t) => `'sha256-${createHash('sha256').update(t, 'utf8').digest('base64')}'`, { allowHttp })]);
generated.push(['styles/needs.json', JSON.stringify({ ...styleIndex, floorFile: 'floor.css', bundleBase: 'bundle?m=' })]);

// The Galleries sheet's "All examples" list: one static deck per examples/*.md plus a
// small index of slug, title and slide count. Fetched on demand (the index when the sheet
// first opens, a deck when chosen), so the route's eager payload does not carry 270 decks.
// Hashed with the rest, so editing a deck changes the URL it is served from.
const engine = layoutRequire(join(repoRoot, 'lib', 'engine'));
const exampleDecks = loadExampleDecks(repoRoot, (src) => {
  try {
    return (engine.render(src).html.match(/<section\b/g) || []).length;
  } catch {
    return 0; // loadExampleDecks falls back to the fence count
  }
});
// The case-insensitive collision guard below covers `assets` only; these slugs become file names
// too, and `Foo.md` beside `foo.md` is one file on macOS or Windows.
const slugsSeen = new Map();
for (const { slug } of exampleDecks) {
  const prior = slugsSeen.get(slug.toLowerCase());
  if (prior) throw new Error(`sync-playground-assets: examples/${prior}.md and examples/${slug}.md differ only in case; they stage to one galleries/ file on a case-insensitive filesystem. Rename one.`);
  slugsSeen.set(slug.toLowerCase(), slug);
}
// The curated showcase + family decks stage the same way, under galleries/curated/ so an
// example slug can never collide with a curated id. The route's props carry only id/label/slides.
generated.push(
  ['samples/index.json', JSON.stringify(sampleNames.sort())],
  ...loadGalleries(repoRoot).map((g) => [`galleries/curated/${g.id}.md`, g.source]),
  ['galleries/index.json', JSON.stringify(exampleDecks.map(({ slug, title, slides }) => ({ id: slug, title, slides })))],
  ...exampleDecks.map((d) => [`galleries/${d.slug}.md`, d.source]),
);

// `samples/` is a FLAT namespace and the copy below is last-wins, so two files
// with the same basename would silently leave one image standing in for another —
// and the content hash would still change, so the symptom is a wrong picture, not
// a failed build. That was a two-directory risk when this list was hand-written;
// it is a 69-directory risk now that it walks the component tree, which is exactly
// the trade the derivation makes. Naming the collision is the cheap half.
//
// Runs BEFORE the hash and the `rmSync` below, not after. Throwing after the
// delete left the developer with a Playground that had no runtime, no engine CSS
// and no themes until the collision was fixed and the script re-run — a build
// failure that also broke the tree it failed on. The check is a pure property of
// `assets`, so nothing forces it to wait.
//
// Keyed CASE-INSENSITIVELY, because the failure it exists to name is a filesystem
// one: `Acme.svg` and `acme.svg` are two dests to this Map and ONE file to macOS
// or Windows, so a case-sensitive key would pass the guard and let `copyFileSync`
// silently last-wins exactly as if the guard were not here.
const seen = new Map();
for (const [rel, src] of assets) {
  const key = rel.toLowerCase();
  const prior = seen.get(key);
  if (prior && prior[1] !== src) {
    throw new Error(
      `sync-playground-assets: two sources stage to the same dest "${rel}"\n` +
      `  ${prior[0]} <- ${prior[1]}\n  ${rel} <- ${src}\n` +
      'The staged namespace is flat and the copy is last-wins, so one would silently ' +
      'replace the other. Rename one of the files, or stage it under a subdirectory.' +
      (prior[0] === rel ? '' : '\n(These differ only in case, which collides on a case-insensitive filesystem.)'),
    );
  }
  seen.set(key, [rel, src]);
}

// Content hash over (relPath + bytes) for every asset, in a stable order, so
// the directory name changes iff any asset's content (or set) changes.
const hash = createHash('sha256');
const hashed = [
  ...assets.map(([rel, src]) => [rel, () => readFileSync(src)]),
  ...generated.map(([rel, content]) => [rel, () => content]),
];
for (const [rel, bytes] of hashed.sort((a, b) => a[0].localeCompare(b[0]))) {
  hash.update(rel);
  hash.update(bytes());
}
const version = hash.digest('hex').slice(0, 12);

// Rewrite the whole versioned tree so stale hash dirs don't accumulate.
//
// KNOWN CONSEQUENCE, open question. A deploy therefore publishes exactly one hash dir
// and every predecessor 404s at the origin — so a page that was already open keeps
// referencing a dir that no longer exists, and the first asset it asks for afterwards
// fails. Theme CSS is fetched lazily per palette, so switching palette in a long-lived
// tab is exactly that first ask. Whether a deploy should retain the previous N dirs, or
// the fetcher should recover from a stale base, is costed but NOT decided in
// engineering/decisions/2026-09-15-playground-asset-retention.md. Retaining dirs also
// needs asset-version.mjs fixed first: assetVersion() takes readdirSync's dirs[0], which
// is correct only while exactly one dir exists.
const versionedRoot = join(pgDir, 'v');
rmSync(versionedRoot, { recursive: true, force: true });

for (const [rel, src] of assets) {
  const dest = join(versionedRoot, version, rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
}
for (const [rel, content] of generated) {
  const dest = join(versionedRoot, version, rel);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, content);
}

console.log(
  `sync-playground-assets: staged ${assets.length + generated.length} asset(s) (${generated.length} generated: plans, plus the example-deck index and ${exampleDecks.length} decks) into public/playground/v/${version}/.`,
);
