#!/usr/bin/env node
/**
 * Freezes the in-tree plugins (lib/plugins/) into the registries every render path reads,
 * after the resolver checks them (engineering/decisions/2026-09-27-plugin-system.md §1, §4.5).
 *
 *   lib/plugins/grammar.generated.mjs   ESM. Each plugin's manifest data plus its syntax module's
 *                                        rules and `detect`. KaTeX-free by construction: it
 *                                        imports only `<name>.syntax.mjs`, so the boundary parser
 *                                        and the docs site's pre-scan can import it.
 *   lib/plugins/registry.generated.js   CommonJS. The grammar plus each plugin's
 *                                        `<name>.render.js` — what the engine installs.
 *   lib/plugins/blocks.generated.mjs    ESM. The BLOCK rules only, as a fixed install sequence
 *                                        in the resolver's order, for the boundary parser. That
 *                                        parser ships in the Studio's startup JavaScript twice
 *                                        (its own chunk and the lint bundle's copy), so it takes
 *                                        a few named imports and a straight-line installer
 *                                        rather than the generic host and every plugin's data.
 *                                        test/unit/plugins/resolve.test.js holds it to the host.
 *   lib/plugins/hydrate.generated.js    CommonJS. Each plugin's browser half (`<name>.hydrate.js`)
 *                                        and the library it waits for — what the runtime bundles
 *                                        and lib/plugins/hydrate-script.js serializes for the CLI.
 *   lib/plugins/passes.generated.js     CommonJS. Each plugin whose browser half is a document PASS
 *                                        (`render.exec.hydrate: "pass"` — Mermaid's): its
 *                                        `createPass` and fence names, what the runtime drives.
 *                                        Never serialized, so the module may require.
 *   lib/plugins/styles.generated.js     CommonJS. The plugins' stylesheets, in dependency order,
 *                                        for tools/build-css.js's plugin slot.
 *   lib/plugins/extension-points.generated.json   JSON. Each slot a plugin offers (phase F: the
 *                                        chart family's \`kernel\`), keyed by the component block
 *                                        that fills it: its plugin and slot, the bucket that
 *                                        fills it, and the filler module's role and entry — what
 *                                        the component loader, tools/build-chart-registry.js and
 *                                        tools/check-ownership.js read instead of a hand-kept
 *                                        bucket list.
 *   lib/plugins/editor-grammars.generated.mjs  ESM. Each fence's editor grammar (`<name>.editor.mjs`, spec/LPM.md §4.11):
 *                                       its alias, keywords and stream parser; the playground editor imports it.
 *   lib/plugins/narrate.generated.js    CommonJS. Each plugin that reads its fence aloud (`<name>.narrate.js`, spec/LPM.md
 *                                       §4.10), in dependency order, with its fences; the host's narrator requires it.
 *   lib/plugins/inline.generated.js     CommonJS. Each plugin's inline-code kinds (`<name>.inline.js`),
 *                                        the rows lib/core/inline-code-directives.js appends to its own.
 *   lib/plugins/services.generated.js   CommonJS. Each plugin's services (`<name>.services.js`), for
 *                                        lib/core/plugin-services.js.
 *   lib/plugins/dispatch.generated.js   CommonJS. Each plugin's dispatch (`<name>.dispatch.js`, the
 *                                        code that calls an extension point's fillers), for the
 *                                        transformer that runs it (lib/transformers/chart-family.js).
 *   lib/plugins/registers.generated.js  CommonJS, data only. Each plugin's front-matter registers, for
 *                                        lib/core/register-factory.js.
 *   lib/plugins/data.generated.js       CommonJS. Each plugin's data as a LAZY loader, which the
 *                                        engine registers with lib/core/plugin-data.js.
 *   lib/plugins/data-probe.generated.mjs  ESM. Each data plugin's `detect` and on-demand file, for a
 *                                        browser surface that fetches the data before rendering.
 *   lib/plugins/studio.generated.mjs    ESM, data only. What the Studio and the site show of each plugin: every
 *                                        fence (its plugin, body grammar, aliases and whether a browser
 *                                        draws it), so no surface under docs/src or lib/core names a plugin
 *                                        (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md).
 *   lib/plugins/checks.generated.mjs    ESM. Each plugin's `check` role (spec/LPM.md §4.8): its title, the fences it
 *                                        checks, whether it draws in a frame, and the module, imported LAZILY.
 *   lib/plugins/figures.generated.mjs   ESM. Each plugin's browser-safe `figure` role (spec/LPM.md §4.9), which the
 *                                        Studio's Webpage export bakes a live figure with.
 *   lib/core/fence-refs.generated.js    CommonJS, data only, require-free. Each plugin's `remoteRefs` (spec/LPM.md §3.4):
 *                                        the constructs its fence text may not hold in a sample slide, as regex
 *                                        literals, and its own entity spellings, for lib/core/web-ref-readers.js's one
 *                                        scanner; plus the fences a browser draws. Under lib/core because the code
 *                                        door's sanitizer page can load only remote-ref.js's require-free siblings.
 *   lib/plugins/meta.generated.mjs      ESM, data only. The slide-metadata vocabulary: the `meta` plugin's
 *                                        fields and markers plus every plugin's registers. The ONE source
 *                                        of the comment-directive key lists (lib/core/meta-keys.mjs reads it).
 *
 * GENERATED, NOT SCANNED AT RUN TIME, for the reason the chart registry is: a bundler cannot
 * follow `require(templateLiteral)`, and the runtime should pay nothing to find its plugins. Both
 * files are committed and are a function of the manifests alone, so `--check` can hold them to
 * the tree.
 *
 * Before writing, `lib/plugins/resolve.js` checks the whole set — schema-valid manifests (the
 * shared `build:check` schema gate covers that), the manifest and modules agreeing one-to-one,
 * dependencies present and acyclic, anchors that name host rules, trigger and token claims that
 * do not collide, components that exist — and a failure names the plugin and exits non-zero.
 *
 *   node tools/build-plugin-registry.js            write all three files
 *   node tools/build-plugin-registry.js --check    freshness + resolver gate
 *   node tools/build-plugin-registry.js --root <dir>   resolve another tree (tests)
 */


const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { resolvePlugins } = require('../lib/plugins/resolve');

const argv = process.argv.slice(2);
const check = argv.includes('--check');
const silent = argv.includes('--silent') || check;
const rootArg = argv.indexOf('--root');
const ROOT = rootArg >= 0 ? path.resolve(argv[rootArg + 1]) : path.resolve(__dirname, '..');
const PLUGINS_DIR = path.join(ROOT, 'lib', 'plugins');
const GRAMMAR_FILE = path.join(PLUGINS_DIR, 'grammar.generated.mjs');
const REGISTRY_FILE = path.join(PLUGINS_DIR, 'registry.generated.js');
const BLOCKS_FILE = path.join(PLUGINS_DIR, 'blocks.generated.mjs');
const HYDRATE_FILE = path.join(PLUGINS_DIR, 'hydrate.generated.js');
const PASSES_FILE = path.join(PLUGINS_DIR, 'passes.generated.js');
const STYLES_FILE = path.join(PLUGINS_DIR, 'styles.generated.js');
const BAKE_FILE = path.join(PLUGINS_DIR, 'bake.generated.js');
const SOURCE_FILE = path.join(PLUGINS_DIR, 'source.generated.js');
const DRAWN_FILE = path.join(PLUGINS_DIR, 'drawn.generated.mjs');
const DRAWN_LIBRARY_FILE = path.join(PLUGINS_DIR, 'drawn-library.generated.mjs');
const DRAW_FRAME_LIBRARIES_FILE = path.join(PLUGINS_DIR, 'draw-frame-libraries.generated.mjs');
const DRAW_HOST_ADAPTERS_FILE = path.join(PLUGINS_DIR, 'draw-host-adapters.generated.mjs');
const DRAW_SHIMS_FILE = path.join(PLUGINS_DIR, 'draw-shims.generated.mjs');
const DRAW_KINDS_FILE = path.join(PLUGINS_DIR, 'draw-kinds.generated.mjs');
const DRAW_WARM_FILE = path.join(PLUGINS_DIR, 'draw-warm.generated.mjs');
const EXTENSION_POINTS_FILE = path.join(PLUGINS_DIR, 'extension-points.generated.json');
const INLINE_FILE = path.join(PLUGINS_DIR, 'inline.generated.js');
const NARRATE_FILE = path.join(PLUGINS_DIR, 'narrate.generated.js');
const CONTENT_POLICY_FILE = path.join(ROOT, 'lib', 'core', 'content-policy.js');
const EDITOR_GRAMMARS_FILE = path.join(PLUGINS_DIR, 'editor-grammars.generated.mjs');
const SERVICES_FILE = path.join(PLUGINS_DIR, 'services.generated.js');

/** The ctx the build hands a plugin's inline and services factories to list their keys: it offers nothing. */
const PROBE_CTX = Object.freeze({ name: '', service: () => null, data: () => null, dataPending: () => false, vocabulary: Object.freeze({ checks: require('../lib/core/checks-registry.js') }), marks: Object.freeze({ read: () => null, html: () => '', element: () => null }) });
const DISPATCH_FILE = path.join(PLUGINS_DIR, 'dispatch.generated.js');
const REGISTERS_FILE = path.join(PLUGINS_DIR, 'registers.generated.js');
const DATA_FILE = path.join(PLUGINS_DIR, 'data.generated.js');
const DATA_PROBE_FILE = path.join(PLUGINS_DIR, 'data-probe.generated.mjs');
const META_FILE = path.join(PLUGINS_DIR, 'meta.generated.mjs');
const DETECT_FILE = path.join(PLUGINS_DIR, 'detect.generated.mjs');
const PROVIDERS_FILE = path.join(PLUGINS_DIR, 'providers.generated.mjs');
const LINT_FILE = path.join(PLUGINS_DIR, 'lint.generated.js');
const STUDIO_FILE = path.join(PLUGINS_DIR, 'studio.generated.mjs');
const ASSETS_FILE = path.join(PLUGINS_DIR, 'assets.generated.mjs');
const CHECKS_FILE = path.join(PLUGINS_DIR, 'checks.generated.mjs');
const FIGURES_FILE = path.join(PLUGINS_DIR, 'figures.generated.mjs');
// In lib/core, beside its one reader: the code door's sanitizer page loads remote-ref.js with only its require-free
// `./sibling.js` files (lib/packages/code-door-worker.js), so the table cannot live under lib/plugins.
const FENCE_REFS_FILE = path.join(ROOT, 'lib', 'core', 'fence-refs.generated.js');
// In the site, beside its one reader (docs/src/lib/frame-hosts.ts): each entry imports a PRIVATE workspace library
// (`@laticent/*`), which no file under lib/ may import, since lib/ ships to npm and the library never does (note §3.5).
const LIVE_FILE = path.join(ROOT, 'docs', 'src', 'lib', 'plugin-live.generated.ts');

/** Every `lib/plugins/<folder>/` holding a `*.manifest.json`, `_`-prefixed folders skipped. */
function listPlugins() {
  if (!fs.existsSync(PLUGINS_DIR)) return [];
  return fs.readdirSync(PLUGINS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort()
    .flatMap((folder) => {
      const manifests = fs.readdirSync(path.join(PLUGINS_DIR, folder)).filter((f) => f.endsWith('.manifest.json'));
      if (manifests.length !== 1) {
        throw new Error(`lib/plugins/${folder}/ must hold exactly one *.manifest.json (found ${manifests.length})`);
      }
      const manifest = JSON.parse(fs.readFileSync(path.join(PLUGINS_DIR, folder, manifests[0]), 'utf8'));
      return [{ folder, manifest }];
    });
}

/**
 * The export keys of a plugin's role modules — what the one-to-one check compares. A syntax
 * module exports each rule under the token type it emits (so a bundler can keep one rule and
 * drop the rest); an exported function under an UNdeclared name is simply never installed, so
 * only the declared → exported direction needs checking on that side.
 */
async function readExports(folder, name, manifest) {
  const dir = path.join(PLUGINS_DIR, folder);
  const out = { rules: [], renderers: [], detect: false, queries: false, hasSyntax: false, hasRender: false };
  const syntaxPath = path.join(dir, `${name}.syntax.mjs`);
  if (fs.existsSync(syntaxPath)) {
    const mod = await import(pathToFileURL(syntaxPath).href);
    out.hasSyntax = true;
    out.rules = Object.keys(manifest.contributes?.syntax || {}).filter((t) => typeof mod[t] === 'function');
    out.module = mod;
    out.detect = typeof mod.detect === 'function';
    // `queries`: the plugin's other pure source detectors the host may ask (a frozen object of
    // functions), forwarded beside `detect` in detect.generated.mjs only: the grammar table would keep
    // them alive in every bundle that reads the grammar.
    out.queries = !!mod.queries && typeof mod.queries === 'object' && Object.values(mod.queries).every((f) => typeof f === 'function');
    // A query is asked by NAME across every plugin (detect.generated.mjs QUERIES), so a name is a plain identifier.
    out.queryNames = out.queries ? Object.keys(mod.queries).filter((q) => /^[a-z][a-zA-Z0-9]*$/.test(q)) : [];
  }
  const renderPath = path.join(dir, `${name}.render.js`);
  if (fs.existsSync(renderPath)) {
    const mod = require(renderPath);
    out.hasRender = true;
    out.renderers = Object.keys(mod.renderers || {});
    out.fences = Object.keys(mod.fences || {});
    out.hasCodeRenderer = typeof mod.codeRenderer?.render === 'function' && typeof mod.codeRenderer?.highlighter?.highlight === 'function';
  }
  const hydratePath = path.join(dir, `${name}.hydrate.js`);
  if (fs.existsSync(hydratePath)) {
    const { hydrate, createPass } = require(hydratePath);
    out.hasHydrate = typeof hydrate === 'function';
    // A PASS (`render.exec.hydrate: "pass"`) exports `createPass(ctx)` instead: the runtime bundles
    // it and never serializes it, so neither the no-import rule nor the module-scope rule below
    // applies to it (lib/plugins/resolve.js decides which rules a plugin answers to).
    out.hasPass = typeof createPass === 'function';
    out.hydrateSource = fs.readFileSync(hydratePath, 'utf8');
    if (typeof hydrate === 'function') out.hydrateText = hydrate.toString();
    // What the module holds OUTSIDE the hydrate function: its own source text (which is exactly
    // what the CLI page receives, serialized) cut out, then comments and the one export statement.
    // Anything left — a module-level const, a helper — is a free identifier on the CLI page, where
    // it throws "is not defined" and the PDF prints the error instead of the figure while the
    // runtime draws fine (the HARD RULE #25 inversion lens reproduced exactly that).
    if (out.hasHydrate) {
      out.hydrateModuleScope = out.hydrateSource
        .replace(hydrate.toString(), '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/module\.exports\s*=\s*\{\s*hydrate\s*\};?/, '')
        .replace(/(['"])use strict\1;?/, '')
        .trim();
    }
  }
  // The draw frame's three role files (manifest `draw`): the function that runs inside the sandboxed frame (required to be
  // self-contained, like a hydrate function, because its text is hashed into the frame's one script), the host-page half and the
  // stand-in for a runtime pass's library global. Read for their exports and, for the frame function, the source it is embedded from.
  const drawFramePath = path.join(dir, `${name}.draw-frame.js`);
  if (fs.existsSync(drawFramePath)) {
    const { draw } = require(drawFramePath);
    out.hasDrawFrame = typeof draw === 'function';
    out.drawFrameSource = fs.readFileSync(drawFramePath, 'utf8');
    if (out.hasDrawFrame) {
      out.drawFrameText = draw.toString();
      out.drawFrameModuleScope = out.drawFrameSource
        .replace(draw.toString(), '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/module\.exports\s*=\s*\{\s*draw\s*\};?/, '')
        .replace(/(['"])use strict\1;?/, '')
        .trim();
    }
  }
  const drawHostPath = path.join(dir, `${name}.draw-host.mjs`);
  if (fs.existsSync(drawHostPath)) {
    const mod = await import(pathToFileURL(drawHostPath).href);
    out.hasDrawHost = typeof mod.prepare === 'function' || typeof mod.finish === 'function';
  }
  // The check role is ESM (the Studio imports it lazily, beside the draw host); read for its export.
  const checkPath = path.join(dir, `${name}.check.mjs`);
  // A file without the export reads 'invalid' (truthy), so an undeclared one is still refused and a declared one fails.
  if (fs.existsSync(checkPath)) out.hasCheck = typeof (await import(pathToFileURL(checkPath).href)).check === 'function' || 'invalid';
  // The figure role is ESM and browser-safe (the Studio's export imports it); read for its export's two functions.
  const figurePath = path.join(dir, `${name}.figure.mjs`);
  if (fs.existsSync(figurePath)) {
    const fig = (await import(pathToFileURL(figurePath).href)).figure;
    out.hasFigure = (!!fig && typeof fig.openTag === 'function' && typeof fig.finishRoot === 'function') || 'invalid';
  }
  const drawShimPath = path.join(dir, `${name}.draw-shim.mjs`);
  if (fs.existsSync(drawShimPath)) {
    const mod = await import(pathToFileURL(drawShimPath).href);
    out.hasDrawShim = typeof mod.createShim === 'function';
  }
  // The inline kinds and services: light modules every dispatcher bundle carries, read for their
  // keys (and each kind's four functions) so the one-to-one check can compare them.
  const inlinePath = path.join(dir, `${name}.inline.js`);
  if (fs.existsSync(inlinePath)) {
    // `inline` is a factory the host calls with the plugin's ctx (lib/core/plugin-ctx.js); read with a
    // probe ctx that offers nothing, which is all a key listing needs.
    const exported = require(inlinePath).inline;
    if (typeof exported !== 'function') throw new Error(`${name}.inline.js: \`inline\` must be a factory of the plugin's ctx, \`(ctx) => ({ … })\``);
    const inline = exported(PROBE_CTX);
    out.inline = Object.keys(inline);
    out.inlineFns = Object.fromEntries(Object.entries(inline).map(([k, row]) => [k, Object.keys(row || {}).filter((f) => typeof row[f] === 'function')]));
  }
  const lintPath = path.join(dir, `${name}.lint.js`);
  if (fs.existsSync(lintPath)) {
    const exported = require(lintPath).lint;
    if (typeof exported !== 'function') throw new Error(`${name}.lint.js: \`lint\` must be a factory of the plugin's ctx, \`(ctx) => (deck) => findings\``);
    out.hasLint = true;
  }
  const servicesPath = path.join(dir, `${name}.services.js`);
  if (fs.existsSync(servicesPath)) {
    const exported = require(servicesPath).services;
    if (typeof exported !== 'function') throw new Error(`${name}.services.js: \`services\` must be a factory of the plugin's ctx, \`(ctx) => ({ … })\``);
    out.services = Object.keys(exported(PROBE_CTX));
  }
  out.hasData = fs.existsSync(path.join(dir, `${name}.data.generated.js`));
  // The inline contract's hostile group (spec/LPM.md §3.5): the cases whose heading starts `hostile:`, counted for the
  // resolver, which refuses an inline plugin with none. The conformance harness runs them.
  const fixturesPath = path.join(dir, `${name}.fixtures.md`);
  out.hostileCases = fs.existsSync(fixturesPath) ? [...fs.readFileSync(fixturesPath, 'utf8').matchAll(/^## hostile:/gm)].length : 0;
  // The highlight grammar is a pure function of highlight.js's API; read for its export.
  const highlightPath = path.join(dir, `${name}.highlight.js`);
  if (fs.existsSync(highlightPath)) out.hasHighlight = typeof require(highlightPath).highlight === 'function';
  // The narrate role (spec/LPM.md §4.10) is CommonJS: the host's narrator requires it. A file without the factory reads 'invalid'.
  const narratePath = path.join(dir, `${name}.narrate.js`);
  if (fs.existsSync(narratePath)) out.hasNarrate = typeof require(narratePath).createNarrator === 'function' || 'invalid';
  // The editor role (spec/LPM.md §4.11) is ESM and browser-safe: the editor imports it. Read for the fences it brings a grammar for.
  const editorPath = path.join(dir, `${name}.editor.mjs`);
  if (fs.existsSync(editorPath)) {
    const ed = (await import(pathToFileURL(editorPath).href)).editor;
    out.editorGrammars = ed?.grammars && typeof ed.grammars === 'object'
      ? Object.entries(ed.grammars).filter(([, g]) => g && Array.isArray(g.alias) && g.keywords && Array.isArray(g.keywords.declare) && Array.isArray(g.keywords.flow) && g.parser && typeof g.parser.token === 'function').map(([f]) => f)
      : 'invalid';
  }
  // The bake module is Node-only and may be heavy (it drives a render worker), so it is read for
  // its export and never imported by anything the engine or a browser loads.
  const bakePath = path.join(dir, `${name}.bake.js`);
  if (fs.existsSync(bakePath)) out.hasBake = typeof require(bakePath).bake === 'function';
  // The source hook is ESM (the editor imports it as source); Node requires it synchronously, as it has no
  // top-level await.
  const sourcePath = path.join(dir, `${name}.source.mjs`);
  if (fs.existsSync(sourcePath)) out.hasSource = typeof require(sourcePath).compileSource === 'function';
  // The dispatch (a plugin that offers an extension point) is read for its presence only: it loads
  // every filler, and the resolver's question is only whether the plugin's folder holds it.
  out.hasDispatch = fs.existsSync(path.join(dir, `${name}.dispatch.js`));
  // Each VENDORED library copy's hash as it sits on disk ('' when missing) — a file's SHA-256 or a
  // directory's tree hash — keyed by its `file`, for the resolver to hold against the manifest's
  // record: the copy the plugin owns is the one that ships (lib/core/payload-path.js).
  const { copiesOf, copySha, walk } = require('../lib/core/payload-path.js');
  out.vendored = {};
  for (const { entry } of copiesOf(manifest)) out.vendored[entry.file] = copySha(path.join(dir, entry.file), entry.file.endsWith('/'));
  // Every file under the plugin's vendor/ folder, so the resolver can refuse one no manifest names:
  // the source gates skip vendor/ (it is not our source), and only a declared, hashed copy earns that.
  const vendorDir = path.join(dir, 'vendor');
  out.vendorFiles = fs.existsSync(vendorDir) ? walk(vendorDir).map((f) => `vendor/${f}`) : [];
  const stylesPath = path.join(dir, `${name}.styles.css`);
  if (fs.existsSync(stylesPath)) {
    out.hasStyles = true;
    out.stylesSource = fs.readFileSync(stylesPath, 'utf8');
  }
  const globalPath = path.join(dir, `${name}.global.css`);
  if (fs.existsSync(globalPath)) {
    out.hasGlobalStyles = true;
    out.globalSource = fs.readFileSync(globalPath, 'utf8');
  }
  return out;
}

/**
 * The fence names a plugin may NOT claim, because a code language already owns them: every
 * highlight.js language name and alias (claiming `json`, `tex` or `graph` would hijack every code
 * block in that language). `mermaid` is not here: it is the mermaid plugin's fence (phase D), so
 * the one-owner check covers it like any other plugin's. Read from the installed highlight.js, so an upgrade that adds a language reserves it.
 */
function reservedFenceNames() {
  const hljs = require('highlight.js');
  const names = new Set();
  for (const lang of hljs.listLanguages()) {
    names.add(lang);
    for (const alias of hljs.getLanguage(lang)?.aliases || []) names.add(alias);
  }
  return names;
}

/**
 * Every slide class a FIRST-PARTY modifier group owns (lib/components/index.js MODIFIER_GROUPS, less
 * the groups a plugin register added), so a plugin register cannot stamp one. Empty when the module
 * will not load, so a broken tree still regenerates its registry.
 */
function hostClasses() {
  try {
    const { MODIFIER_GROUPS } = require(path.join(ROOT, 'lib', 'components', 'index.js'));
    return new Set(MODIFIER_GROUPS.filter((g) => !g.plugin).flatMap((g) => g.tokens || []));
  } catch {
    return new Set();
  }
}

/**
 * The fence claims the COMMITTED registry already ships: fence name or alias → plugin. The
 * resolver grandfathers these against `reservedFenceNames()`, so a highlight.js upgrade that
 * adds a language named like a shipped fence warns instead of failing every build. Read from
 * the grammar this tool last wrote — the one record of what shipped — and empty when that file
 * is missing or will not load, so a broken registry still regenerates (strictly).
 */
async function shippedFenceClaims() {
  const claims = new Map();
  if (!fs.existsSync(GRAMMAR_FILE)) return claims;
  try {
    const { PLUGIN_GRAMMAR } = await import(pathToFileURL(GRAMMAR_FILE).href);
    for (const g of PLUGIN_GRAMMAR || []) {
      for (const [fence, decl] of Object.entries(g.fences || {})) {
        for (const claim of [fence, ...(decl.aliases || []).map((a) => a.name)]) claims.set(claim, g.name);
      }
    }
  } catch {
    return new Map();
  }
  return claims;
}

/**
 * Every component's `plugins` block, and the plugins its OWN gallery (`<name>.gallery.md`) USES —
 * found by parsing that gallery with each plugin's own rules, on a fresh markdown-it per plugin. That is what lets the
 * resolver fail a component that uses a plugin without declaring it, so the declaration is a
 * checked fact rather than a promise.
 *
 * The package spine's filesystem walk finds the components, not `loadAll`: `loadAll` reaches the
 * boundary parser, which imports what this tool writes — a registry that could not be
 * regenerated once broken. For the same reason the rules are installed here directly rather
 * than through lib/plugins/host-grammar.mjs, which imports the generated grammar.
 */
/** The state facade, loaded from its source (it imports nothing generated, so a broken registry can still rebuild). */
function requireStateFacade() {
  return require(path.join(ROOT, 'lib', 'plugins', 'state-facade.mjs'));
}

function componentsWithPlugins(listed, exportsByName) {
  const MarkdownIt = require('markdown-it');
  const { discoverPackages } = require(path.join(ROOT, 'lib', 'packages', 'fs.js'));
  const parsers = listed
    .filter((p) => Object.keys(p.manifest.contributes?.syntax || {}).length && exportsByName.get(p.manifest.name).module)
    .map((p) => {
      const md = new MarkdownIt('commonmark', { html: true });
      const mod = exportsByName.get(p.manifest.name).module;
      const syntax = p.manifest.contributes.syntax;
      for (const [token, rule] of Object.entries(syntax)) {
        if (typeof mod[token] !== 'function') continue; // the resolver reports the missing rule
        const ruler = rule.kind === 'inline' ? md.inline.ruler : md.block.ruler;
        const [side, anchor] = Object.entries(rule.anchor)[0];
        // As the host installs it: through the state facade (lib/plugins/state-facade.mjs).
        ruler[side](anchor, token, requireStateFacade().guardedRule(mod[token], p.manifest.name, new Set(Object.keys(syntax))));
      }
      return { name: p.manifest.name, md, tokens: new Set(Object.keys(syntax)) };
    });
  // A plugin's FENCES count as use too: a fence token whose name (or alias) the plugin declares.
  const fenceOwners = new Map();
  for (const p of listed) {
    for (const [fence, decl] of Object.entries(p.manifest.contributes?.fences || {})) {
      fenceOwners.set(fence, p.manifest.name);
      for (const a of decl.aliases || []) fenceOwners.set(a.name, p.manifest.name);
    }
  }
  const plain = new MarkdownIt('commonmark', { html: true });
  const uses = (src) => {
    const found = [];
    for (const { name, md, tokens } of parsers) {
      let hit = false;
      const walk = (list) => {
        for (const t of list) {
          if (tokens.has(t.type)) hit = true;
          if (!hit && t.children) walk(t.children);
        }
      };
      walk(md.parse(src, {}));
      if (hit) found.push(name);
    }
    for (const t of plain.parse(src, {})) {
      const owner = t.type === 'fence' && fenceOwners.get((t.info || '').trim().split(/\s+/, 1)[0]);
      if (owner && !found.includes(owner)) found.push(owner);
    }
    return found;
  };
  return discoverPackages({ root: ROOT, types: ['component'] })
    .filter((p) => p.result.pkg)
    .map((p) => {
      const { name, manifest } = p.result.pkg;
      const gallery = path.join(ROOT, p.path, `${name}.gallery.md`);
      return {
        name,
        // The bucket as the component loader reads it, and the manifest's blocks: what the
        // resolver's extension-point arm needs to find a slot's fillers (phase F).
        bucket: typeof manifest.bucket === 'string' && manifest.bucket ? manifest.bucket : manifest.function,
        blocks: Object.keys(manifest),
        requires: manifest.plugins?.requires || [],
        optional: manifest.plugins?.optional || [],
        uses: fs.existsSync(gallery) ? uses(fs.readFileSync(gallery, 'utf8')) : [],
      };
    });
}

const HEADER = (what) => `// GENERATED by tools/build-plugin-registry.js from lib/plugins/*/*.manifest.json — do not edit.
// ${what}
// Contract: engineering/decisions/2026-09-27-plugin-system.md. Regenerate: npm run build.
`;

const ident = (name) => `p_${name.replace(/-/g, '_')}`;

/**
 * The plugins' DETECTORS alone: each plugin's `detect` and `queries`, one named export per plugin, for
 * code that only asks "does this source use the plugin" (the Studio deciding what to load). The grammar
 * table answers too, but it carries every plugin's manifest data and syntax rules; a named export per
 * plugin lets a bundler keep only the detectors a caller imports (route budget, #2630).
 */
/**
 * The media PROVIDERS plugins declare (`contributes.providers`), as plain data keyed by plugin: the host's one matcher
 * (lib/core/video-providers.mjs) reads them, so it never imports a plugin's folder and a plugin never ships the matcher.
 * ESM, data only: Node requires it (require(esm)) and the docs site imports it.
 */
/**
 * The plugins' LINT roles (`contributes.lint`), in dependency order: lib/authoring/lint-core.js runs each over the deck
 * view it builds and refuses a finding whose rule the manifest does not declare. Light, like the inline kinds: the
 * linter bundles it into every surface that lints.
 */
function renderLint(ordered) {
  const lines = ordered.filter((p) => (p.manifest.contributes.lint || []).length)
    .map((p) => `  Object.freeze({ plugin: ${JSON.stringify(p.manifest.name)}, rules: Object.freeze(${JSON.stringify(p.manifest.contributes.lint)}), lint: require('./${p.folder}/${p.manifest.name}.lint.js').lint }),`);
  return `${HEADER('The plugins\' LINT roles, in dependency order: what lib/authoring/lint-core.js runs over its deck view.')}
const PLUGIN_LINT = Object.freeze([${lines.length ? `\n${lines.join('\n')}\n` : ''}]);

module.exports = { PLUGIN_LINT };
`;
}

/**
 * The trust rule for a declared provider's templates, enforced at build so no page carries the check: `embed` holds only
 * the validated `{id}` (a hostile address must never become an iframe src), `watch` is an https template with `{id}` or
 * exactly `{url}`, and `oembed` holds only `{watch}`. Returns the problems, one per bad template.
 */
function checkProviderTemplates(ordered) {
  const problems = [];
  const ID = /^https:\/\/[^{}]*\{id\}[^{}]*$/;
  for (const p of ordered) {
    for (const row of p.manifest.contributes.providers || []) {
      const at = `plugin "${p.manifest.name}" provider "${row.key}"`;
      if (row.embed !== null && !ID.test(row.embed)) problems.push(`${at}: embed may hold only {id}`);
      if (row.watch !== '{url}' && !ID.test(row.watch)) problems.push(`${at}: watch is an https template with {id}, or exactly {url}`);
      if (row.oembed !== null && !/^https:\/\/[^{}]*\{watch\}[^{}]*$/.test(row.oembed)) problems.push(`${at}: oembed may hold only {watch}`);
    }
  }
  return problems;
}

/**
 * Each plugin's document assets (`assets`, spec/LPM.md §12 0.15-draft), as STUDIO_ASSETS: its stylesheets and font directory
 * as paths beside the runtime (the vendor path less `vendor/`), when it needs them, and the output classes that say so. Its
 * own module, apart from studio.generated.mjs, because the preview builders import it eagerly (the drawn-library precedent).
 * Read through lib/plugins/plugin-assets.mjs.
 */
function renderAssets(ordered) {
  const assets = [];
  for (const p of ordered) {
    const m = p.manifest;
    if (!m.assets) continue;
    const staged = (key) => m.vendor[key].file.replace(/^vendor\//, '');
    // The plugin's FACES, by the file-name prefix every font in its directory shares (KaTeX's `KaTeX_`): a theme sheet that
    // bakes the plugin's `@font-face` rules in names them `url(fonts/<prefix>…)`, and the Studio strips, restores and
    // re-points exactly those (docs/src/lib/theme-font-urls.mjs), naming no plugin. A directory with no shared prefix of
    // four characters or more cannot be told apart from the theme's own faces, so the build refuses it.
    let faces = null;
    if (m.assets.fonts) {
      const dir = path.join(p.dir || path.join(PLUGINS_DIR, p.folder), m.vendor[m.assets.fonts].file);
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.woff2?$/.test(f)).sort() : [];
      faces = files.length ? files.reduce((pre, f) => { let i = 0; while (i < pre.length && pre[i] === f[i]) i += 1; return pre.slice(0, i); }) : '';
      if (faces.length < 4) throw new Error(`plugin "${m.name}": the fonts in ${path.relative(ROOT, dir)} share no file-name prefix of four characters or more, so the Studio cannot tell its faces from a theme's`);
      // A prefix one of the host's own face files also starts with would strip or re-point that face in every preview
      // (the inversion review on #3864): refused by name.
      const hostFaces = ['text-faces', 'symbol-faces', 'icon-faces', 'emoji-faces'].flatMap((f) => {
        const mod = require(path.join(ROOT, 'lib', 'fonts', `${f}.js`));
        return Object.values(mod).filter(Array.isArray).flat().map((r) => r?.file).filter((x) => typeof x === 'string');
      });
      const clash = hostFaces.find((f) => f.toLowerCase().startsWith(faces.toLowerCase()));
      if (clash) throw new Error(`plugin "${m.name}": its font prefix "${faces}" also starts the host's own face file "${clash}", so the Studio would treat a theme face as the plugin's`);
    }
    assets.push({ plugin: m.name, styles: (m.assets.styles || []).map(staged), fonts: m.assets.fonts ? staged(m.assets.fonts) : null, faces, when: m.assets.when, marks: m.assets.marks || [], library: m.assets.library ?? null, script: m.assets.library ? `lattice-${m.assets.library}.js` : null });
  }
  const freeze = (v) => (Array.isArray(v)
    ? `/* @__PURE__ */ Object.freeze([${v.map(freeze).join(', ')}])`
    : v && typeof v === 'object'
      ? `/* @__PURE__ */ Object.freeze({ ${Object.entries(v).map(([k, x]) => `${k}: ${freeze(x)}`).join(', ')} })`
      : JSON.stringify(v));
  return `${HEADER('Each plugin\'s document assets beside the runtime. Plain data; read through lib/plugins/plugin-assets.mjs.')}
export const STUDIO_ASSETS = ${freeze(assets)};
`;
}

/**
 * The plugins that check their own fences before they draw (`contributes.check`, spec/LPM.md §4.8, 0.16-draft), for the
 * Studio's `pluginChecks` (docs/src/components/studio/plugin-checks.ts): each plugin's `title` (the channel the model reads
 * its diagnostics under), every fence name it answers to (aliases included), whether it draws in a sandboxed frame (the
 * check is then handed `ctx.draw`), and its `check.mjs`, imported LAZILY so the Studio's startup JavaScript carries none.
 */
function renderChecks(ordered) {
  const rows = ordered.filter((p) => p.manifest.contributes.check === true).map((p) => {
    const m = p.manifest;
    const fences = Object.entries(m.contributes.fences || {}).flatMap(([tag, d]) => [tag, ...(d.aliases || []).map((a) => a.name)]);
    return `  /* @__PURE__ */ Object.freeze({ plugin: ${JSON.stringify(m.name)}, title: ${JSON.stringify(m.title)}, fences: /* @__PURE__ */ Object.freeze(${JSON.stringify(fences)}), draws: ${!!m.draw}, load: () => import('./${p.folder}/${m.name}.check.mjs') }),`;
  });
  return `${HEADER('The plugins that check their own fences before they draw, each check imported lazily.')}
export const PLUGIN_CHECKS = /* @__PURE__ */ Object.freeze([${rows.length ? `\n${rows.join('\n')}\n` : ''}]);
`;
}

/**
 * Each plugin's `remoteRefs` (spec/LPM.md §3.4, 0.17-draft) as require-free CommonJS, for the host's one fence scanner
 * (lib/core/web-ref-readers.js `fenceRemoteRefs`, which always reads its own floor and adds these to it;
 * engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3.3). Every regex is written as a
 * LITERAL, so the regex census (HARD RULE #32) decides each one and no reader builds a pattern from a string.
 *   FENCE_REFS   by plugin: the noun a refusal names, its library's extra entity names, and its added constructs as
 *                `[what, /literal/, before]` (`before`: the floor row it is named before, or null)
 *   DRAWN        each fence a browser runtime draws from its TEXT (`render.exec.hydrate: "pass"`), with its plugin and
 *                the three ways a reader finds one: `marks` (a class attribute, the runtime's own `[class*="language-…"]`
 *                and a Marp host's bare word), `info` (a fence's info string, the linter's) and `opener` (a fence-shaped
 *                line, the gallery gates'). A drawn fence whose plugin declares no `remoteRefs` is read against the floor.
 *   CLASS_PART   a class a package may not add by name: every fence a browser draws, and `language-` (lib/core/door-attr.mjs)
 *   DRAWN_HINT   any drawn fence's name, for the linter's cheap pre-filter
 * A fence name is checked plain (`[a-z][a-z0-9-]*`) before it is written into a pattern.
 */
function renderFenceRefs(ordered) {
  const plain = (name) => {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`fence-refs: fence name ${JSON.stringify(name)} is not lower-case letters, digits and hyphens; it cannot be written into a pattern`);
    return name;
  };
  const rows = ordered.filter((p) => p.manifest.remoteRefs).map((p) => {
    const r = p.manifest.remoteRefs;
    const forbidden = r.forbidden.map((f) => `      [${JSON.stringify(f.what)}, /${f.pattern}/${f.flags}, ${JSON.stringify(f.before ?? null)}],`).join('\n');
    return `  ${JSON.stringify(p.manifest.name)}: Object.freeze({
    noun: ${JSON.stringify(r.noun)},
    named: Object.freeze(${JSON.stringify(r.decode?.named || {})}),
    forbidden: Object.freeze([
${forbidden}
    ]),
  }),`;
  });
  const drawn = ordered
    .filter((p) => p.manifest.render?.exec?.hydrate === 'pass')
    .flatMap((p) => Object.keys(p.manifest.contributes.fences || {}).map((tag) => `  Object.freeze({ fence: ${JSON.stringify(plain(tag))}, plugin: ${JSON.stringify(p.manifest.name)}, marks: /language-(?:${tag})|(?:^|\\s)(?:${tag})(?:\\s|$)/i, info: /^${tag}\\b/i, opener: /^(\`{3,}|~{3,})\\s*(?:${tag})/ }),`));
  const drawnNames = ordered.filter((p) => p.manifest.render?.exec?.hydrate === 'pass').flatMap((p) => Object.keys(p.manifest.contributes.fences || {}));
  const stems = ordered.filter((p) => { const e = p.manifest.render?.exec?.hydrate; return e === 'pass' || e === 'browser' || p.manifest.contributes.hydrate; }).flatMap((p) => Object.keys(p.manifest.contributes.fences || {})).map(plain).sort();
  return `${HEADER('Each plugin\'s remoteRefs (what it adds to the host\'s floor for its fence text) and the drawn fences. Plain data, require-free.')}
'use strict';

/** @typedef {{ noun: string, named: Readonly<Record<string, string>>, forbidden: ReadonlyArray<readonly [string, RegExp, string | null]> }} FenceRefs */
/** @typedef {{ fence: string, plugin: string, marks: RegExp, info: RegExp, opener: RegExp }} DrawnFence */

/** @type {Readonly<Record<string, FenceRefs>>} */
const FENCE_REFS = Object.freeze({
${rows.join('\n')}
});

/** @type {ReadonlyArray<DrawnFence>} */
const DRAWN = Object.freeze([
${drawn.join('\n')}
]);

/** A class a code package may not add by name: every fence a browser draws, and \`language-\`. */
const CLASS_PART = /${[...stems, 'language-'].join('|')}/i;

/** Any runtime-drawn fence's name, for the linter's pre-filter (never matches when there is none). */
const DRAWN_HINT = /${drawnNames.map(plain).join('|') || '(?!)'}/i;

module.exports = { FENCE_REFS, DRAWN, CLASS_PART, DRAWN_HINT };
`;
}

/**
 * The plugins whose LIVE figure the Studio's Webpage export rebuilds into the baked shape (`contributes.figure`,
 * spec/LPM.md §4.9, 0.16-draft): each one's `<name>.figure.mjs`, browser-safe by contract, exporting `figure`
 * (`openTag`, `finishRoot`). The export (docs/src/components/studio/export/deck-export.js) reads this table, never the
 * plugin's folder (2026-11-29-studio-reaches-plugins-through-the-contract.md §3.4). A static import: the export took the
 * same code statically before, from the plugin's `hostApi`, which this replaces.
 */
function renderFigures(ordered) {
  const rows = ordered.filter((p) => p.manifest.contributes.figure === true).map((p) => ({ name: p.manifest.name, file: `./${p.folder}/${p.manifest.name}.figure.mjs` }));
  const imports = rows.map((r, i) => `import { figure as figure${i} } from '${r.file}';`).join('\n');
  const entries = rows.map((r, i) => `  /* @__PURE__ */ Object.freeze({ plugin: ${JSON.stringify(r.name)}, ...figure${i} }),`).join('\n');
  return `${HEADER('Each figure-baked plugin\'s browser-safe `figure`, for the Studio\'s Webpage export.')}
${imports ? `${imports}\n\n` : ''}export const STUDIO_FIGURES = /* @__PURE__ */ Object.freeze([${entries ? `\n${entries}\n` : ''}]);
`;
}

/** The Studio fields' cross-checks the schema cannot make: a layout names a component, an inline `insert` has a `label`. */
function checkStudioFields(ordered) {
  const problems = [];
  const components = new Set();
  const compRoot = path.join(ROOT, 'lib', 'components');
  for (const b of fs.readdirSync(compRoot, { withFileTypes: true })) {
    if (b.isDirectory()) for (const c of fs.readdirSync(path.join(compRoot, b.name), { withFileTypes: true })) if (c.isDirectory()) components.add(c.name);
  }
  for (const p of ordered) {
    for (const [tag, d] of Object.entries(p.manifest.contributes.fences || {})) {
      for (const [field, layout] of [['editor.layout', d.editor?.layout], ['insert.layout', d.insert?.layout]]) {
        if (layout !== undefined && !components.has(layout)) problems.push(`plugin "${p.manifest.name}" fence "${tag}": ${field} "${layout}" names no component in lib/components`);
      }
      if ((d.insert || d.editor) && !d.label) problems.push(`plugin "${p.manifest.name}" fence "${tag}": \`insert\` and \`editor\` need a \`label\``);
    }
    for (const [kind, d] of Object.entries(p.manifest.contributes.inline || {})) {
      if (d.insert && !d.label) problems.push(`plugin "${p.manifest.name}" inline kind "${kind}": \`insert\` needs a \`label\``);
    }
    const a = p.manifest.assets;
    if (a) {
      const vendor = p.manifest.vendor || {};
      for (const key of [...(a.styles || []), ...(a.fonts ? [a.fonts] : [])]) {
        if (!Object.hasOwn(vendor, key)) problems.push(`plugin "${p.manifest.name}": assets names vendor key "${key}", which its vendor block does not hold`);
      }
      for (const key of a.styles || []) {
        if (Object.hasOwn(vendor, key) && (vendor[key].file.endsWith('/') || !vendor[key].file.endsWith('.css'))) problems.push(`plugin "${p.manifest.name}": assets.styles "${key}" must be one .css file`);
      }
      if (a.fonts && Object.hasOwn(vendor, a.fonts) && !vendor[a.fonts].file.endsWith('/')) problems.push(`plugin "${p.manifest.name}": assets.fonts "${a.fonts}" must be a directory`);
      if (!(a.marks || []).length) problems.push(`plugin "${p.manifest.name}": assets needs \`marks\`, the output classes that say a document holds the plugin`);
    }
  }
  return problems;
}

function renderProviders(ordered) {
  const rows = ordered.filter((p) => (p.manifest.contributes.providers || []).length)
    .map((p) => `  ${JSON.stringify(p.manifest.name)}: ${JSON.stringify(p.manifest.contributes.providers)},`);
  return `${HEADER('The plugins\' declared media PROVIDERS, keyed by plugin name: data the host\'s matcher reads.')}
export const PROVIDER_TABLES = Object.freeze({${rows.length ? `\n${rows.join('\n')}\n` : ''}});
`;
}

function renderDetect(ordered, exportsByName) {
  const withDetect = ordered.filter((p) => {
    const exp = exportsByName.get(p.manifest.name);
    return exp.hasSyntax && (exp.detect || exp.queries);
  });
  const imports = withDetect.map((p) => {
    const exp = exportsByName.get(p.manifest.name);
    const names = [...(exp.detect ? ['detect'] : []), ...(exp.queries ? ['queries'] : [])];
    return `import { ${names.map((n) => `${n} as ${ident(p.manifest.name)}__${n}`).join(', ')} } from './${p.folder}/${p.manifest.name}.syntax.mjs';`;
  });
  const exportsOut = withDetect.map((p) => {
    const exp = exportsByName.get(p.manifest.name);
    const id = ident(p.manifest.name);
    return `export const ${p.manifest.name.replace(/-/g, '_')} = /* @__PURE__ */ Object.freeze({ detect: ${exp.detect ? `${id}__detect` : 'null'}, queries: ${exp.queries ? `${id}__queries` : 'null'} });`;
  });
  // BY QUERY, not by plugin (spec/LPM.md §3.5): a surface asks every plugin that answers a question (\`usedOutsideCode\`,
  // \`blockOpener\`) and never names the one that does. The query names are each syntax module's \`queries\` keys.
  const byQuery = new Map();
  for (const p of withDetect) {
    const exp = exportsByName.get(p.manifest.name);
    for (const q of exp.queryNames || []) {
      if (!byQuery.has(q)) byQuery.set(q, []);
      byQuery.get(q).push(`${JSON.stringify(p.manifest.name)}: ${ident(p.manifest.name)}__queries.${q}`);
    }
  }
  const detectRows = withDetect.filter((p) => exportsByName.get(p.manifest.name).detect).map((p) => `${JSON.stringify(p.manifest.name)}: ${ident(p.manifest.name)}__detect`);
  return `${HEADER('The plugins\' DETECTORS: each plugin\'s `detect` and `queries`, one named export per plugin, so a bundle keeps only the ones it imports.')}
${byModule(imports).join('\n')}

${exportsOut.join('\n')}

/** Every plugin's \`detect\`, by plugin name: a surface that iterates a table of plugins (their assets, their libraries) asks each. */
export const DETECT = /* @__PURE__ */ Object.freeze({ ${detectRows.join(', ')} });

/** Every plugin's answer to each named query, by query and then plugin: a surface asks a QUESTION, never a plugin by name. */
export const QUERIES = /* @__PURE__ */ Object.freeze({
${[...byQuery.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([q, rows]) => `  ${q}: /* @__PURE__ */ Object.freeze({ ${rows.join(', ')} }),`).join('\n')}
});
`;
}

function renderGrammar(ordered, exportsByName, components, fills) {
  const imports = ordered
    .filter((p) => {
      const exp = exportsByName.get(p.manifest.name);
      return exp.hasSyntax && (exp.rules.length || exp.detect);
    })
    .map((p) => {
      // Only names the module really exports: a plugin may ship a syntax module and declare no
      // syntax (so need no `detect`), and a named import of a missing export fails to LINK,
      // where the old `import * as` read undefined. Sorted, as the repo's formatter sorts them.
      const exp = exportsByName.get(p.manifest.name);
      const names = [...exp.rules, ...(exp.detect ? ['detect'] : [])].sort();
      return `import { ${names.map((n) => `${n} as ${ident(p.manifest.name)}__${n}`).join(', ')} } from './${p.folder}/${p.manifest.name}.syntax.mjs';`;
    });
  const entries = ordered.map((p) => {
    const m = p.manifest;
    const mod = exportsByName.get(p.manifest.name).hasSyntax ? ident(p.manifest.name) : null;
    const syntax = Object.entries(m.contributes.syntax || {}).map(([token, rule]) => {
      const fields = [
        `kind: ${JSON.stringify(rule.kind)}`,
        `anchor: Object.freeze(${JSON.stringify(rule.anchor)})`,
        `triggers: Object.freeze(${JSON.stringify(rule.triggers)})`,
        `opaque: ${rule.opaque === true}`,
        // The inline contract (spec/LPM.md §3.5): one unit to every editing surface, and whether the host marks the output.
        `atomic: ${rule.atomic === true}`,
        `marker: ${rule.marker === true}`,
        // What a source editor's node shows (\`editor.preview\`): the host's render, or the source; null without an editor.
        `preview: ${rule.editor ? JSON.stringify(rule.editor.preview ?? 'render') : 'null'}`,
        // Through the state facade, here where the table is built, so no reader of the table can run a rule raw
        // (lib/plugins/state-facade.mjs; 2026-11-01-plugin-contract-hollywood.md §4).
        `run: guardedRule(${mod}__${token}, ${JSON.stringify(m.name)}, new Set(${JSON.stringify(Object.keys(m.contributes.syntax))}))`,
      ];
      return `      ${token}: Object.freeze({ ${fields.join(', ')} }),`;
    });
    const fences = Object.entries(m.contributes.fences || {}).map(([fence, decl]) => {
      const aliases = (decl.aliases || []).map((a) => `Object.freeze({ name: ${JSON.stringify(a.name)}, deprecated: ${a.deprecated === true} })`);
      const as = decl.as ? `, as: ${JSON.stringify(decl.as)}` : '';
      return `      ${JSON.stringify(fence)}: Object.freeze({ body: ${JSON.stringify(decl.body)}${as}, aliases: Object.freeze([${aliases.join(', ')}]), marker: ${decl.marker === true} }),`;
    });
    return [
      '  Object.freeze({',
      `    name: ${JSON.stringify(m.name)},`,
      `    title: ${JSON.stringify(m.title)},`,
      `    requires: Object.freeze(${JSON.stringify(m.requires || [])}),`,
      `    embedded: ${m.embedded === true},`,
      `    optional: Object.freeze(${JSON.stringify(m.optional || [])}),`,
      `    degradesTo: ${JSON.stringify(m.render?.degradesTo || 'source')},`,
      // What the renderers emit, so the host picks the profile (lib/core/output-profiles.js OUTPUT_PROFILES), and the
      // bounds the manifest asked for, which the host lowers its ceilings to and never raises (effectiveLimits).
      `    output: ${JSON.stringify(m.render?.output || 'html')},`,
      `    limits: Object.freeze(${JSON.stringify(m.limits || {})}),`,
      `    diagnostics: Object.freeze(${JSON.stringify(m.contributes.diagnostics || {})}),`,
      `    syntax: Object.freeze({${syntax.length ? `\n${syntax.join('\n')}\n    ` : ''}}),`,
      `    fences: Object.freeze({${fences.length ? `\n${fences.join('\n')}\n    ` : ''}}),`,
      `    hydrate: ${m.contributes.hydrate ? 'true' : 'false'},`,
      `    pass: ${m.render?.exec?.hydrate === 'pass'},`,
      `    detect: ${mod && exportsByName.get(p.manifest.name).detect ? `${mod}__detect` : 'null'},`,
      '  }),',
    ].join('\n');
  });
  return `${HEADER('The plugins\' GRAMMAR, in dependency order: manifest data + syntax rules + detect. No renderer library is reachable from here.')}
${byModule([...imports, ...(ordered.some((p) => Object.keys(p.manifest.contributes.syntax || {}).length) ? [`import { guardedRule } from './state-facade.mjs';`] : [])]).join('\n')}

export const PLUGIN_GRAMMAR = Object.freeze([
${entries.join('\n')}
]);

// In-tree components that REQUIRE a plugin, keyed by component name — which is the slide class an
// author writes (\`_class: math\`). A required plugin is LOADED for a deck that uses the class
// (host-grammar.mjs \`admitPlugins\`, plugin-system §9 decision 6), and the engine reports a slide
// whose required plugin is switched off. A component that FILLS a plugin's extension point (a chart
// filling the chart family's \`kernel\` slot) requires that plugin by the act, with no \`plugins\` block.
// A user component's declaration joins with the data layer (plugin-system phase E).
export const COMPONENT_PLUGINS = Object.freeze(${JSON.stringify(componentRequirements(components, fills))});
`;
}

/** Each component's required plugins: its own \`plugins.requires\`, then the plugins whose slots it fills. */
function componentRequirements(components, fills) {
  const out = {};
  for (const c of components) {
    const all = [...new Set([...c.requires, ...(fills[c.name] || [])])];
    if (all.length) out[c.name] = all;
  }
  return out;
}

/**
 * The EXTENSION POINTS, keyed by slot name: which plugin offers it, which bucket fills it, and the
 * role and entry of a filler's module. JSON, because its readers are CommonJS that a browser also
 * bundles (lib/components/index.js validates a \`kernel\` block against it) and Node tools
 * (tools/build-chart-registry.js freezes the fills; tools/check-ownership.js checks them).
 */
function renderExtensionPoints(ordered) {
  // Keyed by the BLOCK a filler declares — what every reader is asking about ("who reads a
  // component's \`kernel\` block?") — with the plugin and its own slot name inside.
  const out = {};
  for (const p of ordered) {
    for (const [slot, point] of Object.entries(p.manifest.contributes.extensionPoints || {})) {
      out[point.block || slot] = { plugin: p.manifest.name, slot, bucket: point.bucket, role: point.role, entry: point.entry };
    }
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}

/**
 * The block rules as a straight-line installer. The order is the host's (host-grammar.mjs):
 * `before` anchors in dependency order, `after` anchors in reverse, so markdown-it's insertion
 * leaves them running in dependency order. Every plugin's block rules are installed — the
 * boundary parser never disables one, because it reads the source, not a render.
 */
function renderBlocks(ordered) {
  const entries = ordered.flatMap((p) =>
    Object.entries(p.manifest.contributes.syntax || {})
      .filter(([, rule]) => rule.kind === 'block')
      .map(([token, rule]) => ({ plugin: p, token, rule })));
  // One import line per plugin, names sorted, as the repo's formatter writes them.
  const byPlugin = new Map();
  for (const { plugin, token } of entries) byPlugin.set(plugin, [...(byPlugin.get(plugin) || []), token]);
  const imports = [...byPlugin].map(([plugin, tokens]) => `import { ${tokens.sort().join(', ')} } from './${plugin.folder}/${plugin.manifest.name}.syntax.mjs';`);
  imports.push(entries.length ? `import { guardedRule, memoHeld } from './state-facade.mjs';` : `import { memoHeld } from './state-facade.mjs';`);
  // Each rule through the state facade, with its plugin's declared token types, as host-grammar.mjs installs it.
  const guard = (e) => `guardedRule(${e.token}, ${JSON.stringify(e.plugin.manifest.name)}, new Set(${JSON.stringify(Object.keys(e.plugin.manifest.contributes.syntax))}))`;
  const calls = [
    ...entries.filter((e) => e.rule.anchor.before).map((e) => `  md.block.ruler.before(${JSON.stringify(e.rule.anchor.before)}, ${JSON.stringify(e.token)}, ${guard(e)});`),
    ...[...entries].reverse().filter((e) => e.rule.anchor.after).map((e) => `  md.block.ruler.after(${JSON.stringify(e.rule.anchor.after)}, ${JSON.stringify(e.token)}, ${guard(e)});`),
  ];
  const opaque = entries.filter((e) => e.rule.opaque).map((e) => e.token);
  const triggers = entries.map((e) => `${JSON.stringify(e.token)}: ${JSON.stringify(e.rule.triggers.join(''))}`);
  const ahead = entries.filter((e) => typeof e.rule.scansAhead === 'string').map((e) => `${JSON.stringify(e.token)}: ${JSON.stringify(e.rule.scansAhead)}`);
  return `${HEADER('Every plugin BLOCK rule, as the boundary parser installs it. Straight-line on purpose: it ships in the Studio\'s startup JavaScript.')}
${byModule(imports).join('\n')}${imports.length ? '\n' : ''}
/** Install every plugin block rule on \`md\`, in dependency order. */
export function installPluginBlocks(md) {
${calls.join('\n')}${calls.length ? '\n' : ''}}

/** Each plugin's block rules by name, so a host that admitted fewer plugins can switch a plugin's
 *  rules off (lib/core/boundary-parser.mjs \`setBoundaryPluginsOff\`). Only the CLI calls that today;
 *  a bundle that keeps the boundary parser's exports whole (authoring-core) carries the record too. */
export const PLUGIN_BLOCK_RULES = /* @__PURE__ */ Object.freeze({${[...byPlugin].map(([plugin, tokens]) => ` ${JSON.stringify(plugin.manifest.name)}: /* @__PURE__ */ Object.freeze(${JSON.stringify(tokens)})`).join(',')}${byPlugin.size ? ' ' : ''}});

/** Plugin block tokens whose body renders no inline Markdown (lint-core skips them). */
export const OPAQUE_BLOCK_TOKENS = Object.freeze(${JSON.stringify(opaque)});

/** Block rules that decide by reading lines past the block they open, each with a pattern for the
 *  lines that decision depends on (the manifest's \`scansAhead\`). The Studio's incremental slide
 *  index rebuilds the deck when an edit adds or removes such a line (docs/src/lib/deck-outline/deck-outline.ts). */
export const FORWARD_SCAN_LINES = Object.freeze({${ahead.length ? ` ${ahead.join(', ')} ` : ''}});

/** Whether a plugin rule wrote its per-parse memo (lib/plugins/state-facade.mjs), re-exported here so the deck model
 *  (lib/core/deck-model.mjs) reaches it through the generated table it already reads, not up into lib/plugins. */
export { memoHeld };

/** The characters each block rule starts on (the manifest's \`triggers\`), so a parser that knows the line's
 *  first character tries only the rules that can open there (the deck model, lib/core/deck-model.mjs). */
export const BLOCK_TRIGGERS = /* @__PURE__ */ Object.freeze({${triggers.length ? ` ${triggers.join(', ')} ` : ''}});

/** Every shipped plugin's name, in dependency order — for a reader that needs only the names
 *  (lint-core's \`unknown-plugin\`), so it does not pull every plugin's grammar into a bundle. */
export const PLUGIN_NAMES = Object.freeze(${JSON.stringify(ordered.map((p) => p.manifest.name))});

/** Every fence name a plugin claims, aliases included, lower-case: a fence the code plugin does not
 *  draw as a plain panel (lint-core's \`code-line-clipped\` leaves these out on a plain slide). Pure, so a
 *  startup bundle that imports this file for the block rules drops it. */
export const PLUGIN_FENCES = /* @__PURE__ */ Object.freeze(${JSON.stringify(ordered.flatMap((p) => Object.entries(p.manifest.contributes?.fences || {})
    .flatMap(([name, f]) => [name, ...(f.aliases || []).map((a) => (typeof a === 'string' ? a : a.name))]))
    .map((n) => String(n).toLowerCase()))});
`;
}

/**
 * The browser halves, in dependency order: what the runtime bundle requires and what
 * lib/plugins/hydrate-script.js serializes for the CLI export page. Requires only the hydrate
 * modules — never a renderer, whose library (KaTeX) the runtime must not carry.
 */
function renderHydrate(ordered) {
  const lines = ordered.filter((p) => p.manifest.contributes.hydrate && p.manifest.render?.exec?.hydrate !== 'pass').map((p) => {
    const m = p.manifest;
    const [payload] = Object.values(m.payload || {});
    const fields = [
      `name: ${JSON.stringify(m.name)}`,
      `hydrate: require('./${p.folder}/${m.name}.hydrate.js').hydrate`,
      `budgetMs: ${m.contributes.hydrate.budgetMs || 4000}`,
      `payload: ${payload ? `Object.freeze({ from: ${JSON.stringify(payload.from)}, file: ${JSON.stringify(payload.from.split('/').pop())}, global: ${JSON.stringify(payload.global)} })` : 'null'}`,
    ];
    return `  Object.freeze({ ${fields.join(', ')} }),`;
  });
  return `${HEADER('The plugins\' BROWSER halves, in dependency order: each hydrate function and the library it waits for.')}
const HYDRATORS = Object.freeze([${lines.length ? `\n${lines.join('\n')}\n` : ''}]);

module.exports = { HYDRATORS };
`;
}

/**
 * The document passes, in dependency order: each plugin whose browser half walks the whole
 * document (`render.exec.hydrate: "pass"` — Mermaid's diagram pass), with its fence names. What
 * lib/runtime/index.js drives; nothing else requires it, because a pass module requires the
 * kernels it shares with its bake and has no business in a Node-side or serialized path.
 */
function renderPasses(ordered) {
  const codeFences = (p) => Object.entries(p.manifest.contributes.fences || {}).filter(([, d]) => d.as === 'code').map(([f]) => f);
  const lines = ordered.filter((p) => p.manifest.render?.exec?.hydrate === 'pass').map((p) => {
    const m = p.manifest;
    return `  Object.freeze({ name: ${JSON.stringify(m.name)}, createPass: require('./${p.folder}/${m.name}.hydrate.js').createPass, fences: Object.freeze(${JSON.stringify(codeFences(p))}) }),`;
  });
  return `${HEADER('The plugins\' document PASSES, in dependency order: each pass factory and its fence names. Bundled by the runtime only.')}
const PASSES = Object.freeze([${lines.length ? `\n${lines.join('\n')}\n` : ''}]);

module.exports = { PASSES };
`;
}

/**
 * The fences a browser's RUNTIME draws from their highlighted code block (a code fence of a plugin
 * with `render.exec.hydrate: "pass"` — Mermaid). A surface that must tell "this render still
 * owes a drawing" reads this instead of naming a plugin. Plain data, so a lazily loaded view can
 * import it without the grammar behind it.
 */
function renderDrawn(ordered) {
  const drawn = ordered.filter((p) => p.manifest.render?.exec?.hydrate === 'pass');
  const codeFences = (p) => Object.entries(p.manifest.contributes.fences || {}).filter(([, d]) => d.as === 'code').map(([f]) => f);
  const fences = drawn.flatMap(codeFences);
  // Per plugin: its code fences and the library the runtime's host loads for it (`payload`), so
  // the runtime's pass for one plugin reads ITS fence names and library, and a browser surface
  // that needs the library's address derives it instead of threading a hand-named URL.
  const byPlugin = drawn.map((p) => {
    const [payload] = Object.values(p.manifest.payload || {});
    const lib = payload ? `/* @__PURE__ */ Object.freeze({ from: ${JSON.stringify(payload.from)}, file: ${JSON.stringify(payload.from.split('/').pop())}, global: ${JSON.stringify(payload.global)} })` : 'null';
    return `  ${JSON.stringify(p.manifest.name)}: /* @__PURE__ */ Object.freeze({ fences: /* @__PURE__ */ Object.freeze(${JSON.stringify(codeFences(p))}), payload: ${lib} }),`;
  });
  // The two probes lib/plugins/drawn-probe.mjs exports, written out here as LITERALS: they ship in
  // the Studio's and the Playground's startup JavaScript (docs/route-budget.json), and a literal is
  // smaller there than the map/join that would build it at run time. Fence names go into a CSS
  // selector and a RegExp unescaped, so anything but a plain name is refused rather than escaped.
  for (const f of fences) {
    if (!/^[a-z][a-z0-9-]*$/i.test(f)) throw new Error(`build-plugin-registry: runtime-drawn fence ${JSON.stringify(f)} is not a plain name`);
  }
  // No runtime-drawn fence → a selector and a pattern that match nothing, never `:is()` / `(?:)`.
  // `:not([data-lattice-off])`: a fence the engine marked as belonging to a plugin the deck did not
  // load is the author's code block, never a drawing owed (spec/LPM.md §3.2.1).
  const fenceCode = fences.length ? `:is(pre,marp-pre):not([data-lattice-off])>:is(${fences.map((f) => `code[class*="language-${f}"]`).join()})` : ':not(*)';
  const sourceFence = fences.length ? `/^[ \\t>]*(?:\`{3,}|~{3,})[^\\S\\n]*(?:${fences.join('|')})(?![\\w-])/m` : '/(?!)/';
  return `${HEADER('The code fences a browser runtime draws (render.exec.hydrate "pass"), and each such plugin\'s library. Plain data.')}
export const RUNTIME_DRAWN_FENCES = Object.freeze(${JSON.stringify(fences)});

// What the engine writes for such a fence when the deck did not load its plugin — the marked \`<pre>\`
// opening straight into its \`<code class="language-…\`, one per plugin. A markup count subtracts
// it: every marked \`<pre>\` holds exactly one fence the count saw. The whole serialization, not the
// bare attribute, so a comment or a span quoting the attribute does not zero a real fence's count.
export const RUNTIME_DRAWN_OFF = Object.freeze(${JSON.stringify(drawn.map((p) => `data-lattice-off="${p.manifest.name}"><code class="language-`))});

// A runtime-drawn fence's \`<code>\` at any state (\`[class*=]\` also matches the defanged
// \`language-<fence>-source\`), and a Markdown line that opens one. See lib/plugins/drawn-probe.mjs.
export const RUNTIME_DRAWN_FENCE_CODE = ${JSON.stringify(fenceCode)};
export const RUNTIME_DRAWN_SOURCE_FENCE = ${sourceFence};

// Pure-annotated: \`Object.freeze\` reads as a side effect, so without it a bundle that imports only
// the fence names (the Studio's startup JavaScript) would keep this unused record.
export const RUNTIME_DRAWN = /* @__PURE__ */ Object.freeze({${byPlugin.length ? `\n${byPlugin.join('\n')}\n` : ''}});
`;
}

/**
 * Each runtime-drawn plugin's library FILE NAME, and nothing else — for lib/plugins/drawn-library.mjs,
 * which a page reads only from lazily loaded code. Its own module, apart from drawn.generated.mjs,
 * because a bundler keeps a module whole in one chunk: the Studio's startup chunk carries the fence
 * names, and sharing a module with them would carry this record too (measured: ~100 bytes gz).
 */
function renderDrawnLibrary(ordered) {
  const files = {};
  for (const p of ordered.filter((q) => q.manifest.render?.exec?.hydrate === 'pass')) {
    const [payload] = Object.values(p.manifest.payload || {});
    if (payload) files[p.manifest.name] = payload.from.split('/').pop();
  }
  return `${HEADER('Each runtime-drawn plugin\'s library file name, staged beside the runtime. Plain data, for lazily loaded readers.')}
export const DRAWN_LIBRARY_FILES = Object.freeze(${JSON.stringify(files)});
`;
}

/**
 * The libraries a sandboxed DRAW FRAME runs (lib/packages/draw-frame-core.mjs): every plugin that draws in a browser, a
 * runtime pass's (Mermaid) or a hydrator's (function-plot), with the SHA-256 of its vendored copy. The frame runs a
 * small library by the hash of its text, so the pin rides with the file name: the host checks the staged bytes against it before
 * they are inlined. A library with a vendored ESM build (Mermaid) also carries `esm`: the staged folder, the entry, and the SHA-256 of
 * every module, which the frame's import map enforces. Its own module, apart from drawn-library.generated.mjs, which the preview frame builders import
 * EAGERLY: sharing a module put these pins in the Studio's startup bundle (measured: +171 bytes gz on three routes), and
 * only the lazily loaded draw host (docs/src/lib/code-packages/draw-host.ts) reads them.
 */
function renderDrawFrameLibraries(ordered, exportsByName) {
  const frameLibraries = {};
  for (const p of ordered.filter((q) => q.manifest.draw)) {
    const [payload] = Object.values(p.manifest.payload || {});
    const exp = exportsByName.get(p.manifest.name);
    const frame = p.manifest.draw.frame || {};
    // Everything the kernel needs to build this plugin's frame, so the kernel names no plugin: the library's pin and global, the policy bit,
    // the function that draws inside the frame (its text, hashed into the frame's script) and, when the manifest says so, the plugin's own
    // hydrate function (what the frame calls to draw, so the preview is made by the code every other surface runs).
    if (payload?.vendored?.sha256) {
      frameLibraries[p.manifest.name] = {
        file: payload.from.split('/').pop(),
        global: payload.global,
        sha256: payload.vendored.sha256,
        unsafeEval: frame.unsafeEval === true,
        adapter: exp.drawFrameText,
        ...(frame.usesHydrate ? { hydrateSource: exp.hydrateText } : {}),
      };
    }
    // A library that vendors its ESM build (`vendor.esm`: the entry; `vendor.esm-chunks`: the modules it loads lazily) is LOADED by the
    // frame as a module graph, not inlined: the frame needs the entry's name and the SHA-256 of every file under the vendored folder.
    // The per-file digests are computed here, from the committed copy, whose tree is pinned by its manifest (resolve.js refuses a
    // copy that stops matching), so these can only change when the pinned copy does.
    const esm = p.manifest.vendor?.esm;
    if (frameLibraries[p.manifest.name] && esm) {
      const root = path.join(PLUGINS_DIR, p.folder, path.dirname(esm.file));
      const integrity = {};
      const walkEsm = (dir, rel) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
          if (e.isDirectory()) walkEsm(path.join(dir, e.name), `${rel}${e.name}/`);
          else if (e.name.endsWith('.mjs')) integrity[`${rel}${e.name}`] = `sha256-${crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, e.name))).digest('base64')}`;
        }
      };
      walkEsm(root, '');
      // What to fetch at once when the frame opens: the entry's STATIC import closure (everything it needs before it can run, so the
      // browser sees the whole depth of it up front instead of one level per round trip) and the closure of the most common diagram's
      // chunk, which the first drawing of most decks loads next. Other diagram types load when they are drawn.
      const entry = path.basename(esm.file);
      const closure = (file, seen = new Set()) => {
        if (seen.has(file)) return seen;
        seen.add(file);
        const text = fs.readFileSync(path.join(root, file), 'utf8');
        for (const m of text.matchAll(/(?:from|import)\s*"\.\/([^"]+\.mjs)"/g)) closure(m[1].startsWith('chunks/') ? m[1] : path.posix.join(path.posix.dirname(file), m[1]), seen);
        return seen;
      };
      const preload = new Set(closure(entry));
      for (const name of frame.preload || []) {
        const file = Object.keys(integrity).find((f) => new RegExp(`/${name}-[A-Z0-9]+\\.mjs$`).test(f));
        if (file) for (const f of closure(file)) preload.add(f);
      }
      frameLibraries[p.manifest.name].esm = { dir: `frames/${p.manifest.name}/`, entry, integrity, preload: [...preload].sort() };
    }
  }
  return `${HEADER('The libraries a sandboxed draw frame runs, with the SHA-256 of each vendored copy (the staged file must match it).')}
export const DRAW_FRAME_LIBRARIES = Object.freeze(${JSON.stringify(frameLibraries)});
`;
}

/**
 * The HOST-PAGE halves of the plugins that draw in a sandboxed frame (`draw.host`): each plugin's `prepare` / `finish`, imported
 * LAZILY, so the Studio's startup JavaScript carries none of them (a deck with no figure never loads one). The host
 * (docs/src/lib/preview-draw-host-impl.ts) reads this by kind and names no plugin.
 */
function renderDrawHostAdapters(ordered) {
  const lines = ordered.filter((p) => p.manifest.draw?.host === true).map((p) => `  ${JSON.stringify(p.manifest.name)}: () => import('./${p.folder}/${p.manifest.name}.draw-host.mjs'),`);
  return `${HEADER('The host-page halves of the plugins a sandboxed draw frame draws for, each imported lazily.')}
export const DRAW_HOST_ADAPTERS = Object.freeze({${lines.length ? `\n${lines.join('\n')}\n` : ''}});

/** What each draw kind's answer IS, from its manifest's \`draw.output\`: the host picks the sanitizer for it, the plugin does not. */
export const DRAW_OUTPUTS = Object.freeze(${JSON.stringify(Object.fromEntries(ordered.filter((p) => p.manifest.draw).map((p) => [p.manifest.name, p.manifest.draw.output || 'html'])))});
`;
}

/**
 * The STAND-INS for the library globals of plugins whose browser half is a document pass (`draw.shim`): what a preview frame installs where
 * the library would have landed, when its page offers a draw host. The runtime bundles this, so it imports each shim statically.
 */
function renderDrawShims(ordered) {
  const shimmed = ordered.filter((p) => p.manifest.draw?.shim === true);
  const imports = shimmed.map((p, i) => `import { createShim as shim${i} } from './${p.folder}/${p.manifest.name}.draw-shim.mjs';`);
  const rows = shimmed.map((p, i) => `  ${JSON.stringify(p.manifest.name)}: shim${i},`);
  return `${HEADER('The stand-ins a preview frame installs for the libraries its page draws for it (a plugin whose browser half is a pass).')}
${byModule(imports).join('\n')}

export const DRAW_SHIMS = Object.freeze({${rows.length ? `\n${rows.join('\n')}\n` : ''}});
`;
}

/**
 * The names of the plugins a draw frame can draw for, and nothing else: the one module the Studio's startup JavaScript reads (the
 * host's \`kinds\`), so it holds a bare list. A pure-annotated freeze, so an importer that needs no list drops it.
 */
function renderDrawKinds(ordered) {
  const kinds = ordered.filter((p) => p.manifest.draw).map((p) => p.manifest.name);
  return `${HEADER('The plugins a sandboxed draw frame can draw for. Plain data.')}
export const DRAW_KINDS = /* @__PURE__ */ Object.freeze(${JSON.stringify(kinds)});
`;
}

/**
 * Per draw kind, the pattern that says "this markdown or markup holds a figure of this plugin", so the page can open the kind's frame
 * before the first draw asks (docs/src/lib/render-engine.ts). Built from the plugin's declared fences and their aliases: a fence line
 * in the source, the code block the engine writes for a fence drawn later, or the placeholder a browser half fills. Superset probes: a
 * deck that merely quotes a fence at line start gets a warm frame it never uses.
 */
function renderDrawWarm(ordered) {
  const rows = ordered.filter((p) => p.manifest.draw).map((p) => {
    const fences = Object.entries(p.manifest.contributes.fences || {}).flatMap(([f, d]) => [f, ...(d.aliases || []).map((a) => a.name)]);
    for (const f of [p.manifest.name, ...fences]) {
      if (!/^[a-z][a-z0-9-]*$/i.test(f)) throw new Error(`build-plugin-registry: draw warm word ${JSON.stringify(f)} is not a plain name`);
    }
    const alt = [...new Set(fences)].join('|');
    const source = alt ? `^[ \\t>]*(?:\`{3,}|~{3,})[^\\S\\n]*(?:${alt})(?![\\w-])|language-(?:${alt})(?![\\w-])|data-lattice-hydrate="${p.manifest.name}"` : `data-lattice-hydrate="${p.manifest.name}"`;
    return `  ${JSON.stringify(p.manifest.name)}: ${JSON.stringify(source)},`;
  });
  return `${HEADER('Per draw kind: the pattern (as source text, flags "m") that says a render holds a figure of the plugin.')}
export const DRAW_WARM = Object.freeze({${rows.length ? `\n${rows.join('\n')}\n` : ''}});
`;
}

/**
 * The Node-side bakes, in dependency order: what lib/plugins/host-bake.js runs on the CLI before
 * the engine renders. Each module is required LAZILY, so a deck that uses no baking plugin never
 * loads one, and nothing a browser bundles can reach this file.
 */
function renderBake(ordered) {
  const lines = ordered.filter((p) => p.manifest.contributes.bake).map((p) => {
    const m = p.manifest;
    return `  Object.freeze({ name: ${JSON.stringify(m.name)}, exec: ${JSON.stringify(m.render.exec.bake)}, load: () => require('./${p.folder}/${m.name}.bake.js') }),`;
  });
  return `${HEADER('The plugins\' Node-side BAKES, in dependency order. Required lazily; never bundled for a browser.')}
const BAKERS = Object.freeze([${lines.length ? `\n${lines.join('\n')}\n` : ''}]);

module.exports = { BAKERS };
`;
}

/**
 * The SOURCE HOOKS, in dependency order: what the engine runs over a deck's Markdown at entry, before admission and
 * the parse (lib/engine/index.js `prepareSource`). Required eagerly: every render runs them, so every surface that
 * renders bundles them. Only an embedded plugin may declare one (lib/plugins/resolve.js).
 */
function renderSource(ordered) {
  const lines = ordered.filter((p) => p.manifest.contributes.source).map((p) => {
    const m = p.manifest;
    return `  Object.freeze({ name: ${JSON.stringify(m.name)}, compileSource: require('./${p.folder}/${m.name}.source.mjs').compileSource }),`;
  });
  return `${HEADER('The plugins\' SOURCE HOOKS, in dependency order: run over the deck at engine entry, before admission.')}
const SOURCE_HOOKS = Object.freeze([${lines.length ? `\n${lines.join('\n')}\n` : ''}]);

module.exports = { SOURCE_HOOKS };
`;
}

/**
 * The plugins' stylesheets, in dependency order: what tools/build-css.js bundles into the plugin
 * slot of dist/lattice.css. Paths from the repo root, as build-css lists every other source.
 */
function renderStyles(ordered) {
  const files = ordered.filter((p) => p.manifest.contributes.styles).map((p) => `lib/plugins/${p.folder}/${p.manifest.name}.styles.css`);
  // Document-level sheets (contributes.globalStyles), keyed by plugin name so build-css can match a vendored copy to its plugin.
  const globals = Object.fromEntries(ordered.filter((p) => p.manifest.contributes.globalStyles).map((p) => [p.manifest.name, `lib/plugins/${p.folder}/${p.manifest.name}.global.css`]));
  return `${HEADER('The plugins\' stylesheets, in dependency order, for tools/build-css.js.')}
module.exports = { PLUGIN_STYLE_SOURCES: Object.freeze(${JSON.stringify(files)}), PLUGIN_GLOBAL_SOURCES: Object.freeze(${JSON.stringify(globals)}) };
`;
}

/**
 * The plugins' INLINE kinds, in dependency order: the rows lib/core/inline-code-directives.js
 * appends to its own (checks, pills, and the rest). Each row's module is light by contract — no data —
 * because every bundle that dispatches inline code (the linter, the runtime) carries it.
 */
/**
 * Import lines sorted by the module they import, as the repo's formatter (Biome's organizeImports) sorts them. The
 * registry is written in DEPENDENCY order, which is not alphabetical once a plugin requires one named after it (checks
 * requires pills), and the generated files must pass lint as written. The modules are pure, so their import order
 * changes nothing at runtime.
 */
const byModule = (lines) => [...lines].sort((a, b) => {
  const from = (l) => /from '([^']+)'/.exec(l)?.[1] || l;
  return from(a) < from(b) ? -1 : from(a) > from(b) ? 1 : 0;
});

function renderEditorGrammars(ordered) {
  const imports = [];
  const rows = [];
  for (const p of ordered) {
    const m = p.manifest;
    const fences = Object.entries(m.contributes.fences || {}).filter(([, d]) => d.editor?.grammar === true).map(([f]) => f);
    if (!fences.length) continue;
    const id = `${m.name.replace(/-([a-z0-9])/g, (_x, c) => c.toUpperCase())}Editor`;
    imports.push(`import { editor as ${id} } from './${p.folder}/${m.name}.editor.mjs';`);
    // A fence name that is an identifier reads as a property (`grammars.mermaid`), as the linter asks of generated code too.
    const key = (f) => (/^[A-Za-z_$][\w$]*$/.test(f) ? `.${f}` : `[${JSON.stringify(f)}]`);
    for (const f of fences) rows.push(`  Object.freeze({ plugin: ${JSON.stringify(m.name)}, fence: ${JSON.stringify(f)}, ...${id}.grammars${key(f)} }),`);
  }
  return `${HEADER('Each fence\'s editor grammar (its plugin\'s `editor.mjs`, spec/LPM.md §4.11), in dependency order: the playground\n// editor turns each into a language and completes its keywords inside the fence.')}
${imports.join('\n')}${imports.length ? '\n\n' : ''}export const EDITOR_GRAMMARS = Object.freeze([${rows.length ? `\n${rows.join('\n')}\n` : ''}]);
`;
}

/**
 * lib/core/content-policy.js, with its two GENERATED regions rewritten from the manifests: the vendored-script allowlist a
 * sample slide may load. The policy is a require-free leaf two pages inline as source (lib/core/policy-page-script.js), so
 * the data is written into it rather than required. Names: each payload library's `exportName` (the kit's file) and its
 * old `.min.js` spelling. Paths: its `from` (`npm:x` → node_modules/x) and its vendored copy under the plugin's folder.
 * Every value is an exact string the policy compares, never a pattern.
 */
function renderContentPolicy(ordered) {
  // Only a library an exported kit ships BY NAME (`exportName`) is a script a sample slide may load: another payload
  // library (function-plot) stays out, so the allowlist never widens because a plugin vendors something.
  const libs = ordered.flatMap((p) => Object.values(p.manifest.payload || {}).filter((lib) => lib.exportName).map((lib) => ({ folder: p.folder, lib })));
  const names = libs.flatMap(({ lib }) => [lib.exportName, lib.exportName.replace(/-min\.js$/, '.min.js')]);
  const paths = libs.flatMap(({ folder, lib }) => [
    ...(typeof lib.from === 'string' && lib.from.startsWith('npm:') ? [`node_modules/${lib.from.slice(4)}`] : []),
    ...(lib.vendored?.file ? [`lib/plugins/${folder}/${lib.vendored.file}`] : []),
  ]);
  // Each value lands in the policy's source as a quoted string, so it must be a plain relative script path: the schema
  // says so too, but a bare `npm run build` does not run the schema gate, and this file is a security allowlist.
  const SAFE = /^[A-Za-z0-9@][A-Za-z0-9._@/-]*\.js$/;
  for (const v of [...names, ...paths]) {
    if (!SAFE.test(v) || v.split('/').some((seg) => seg === '..' || seg === '.' || seg === '')) {
      throw new Error(`plugin registry: ${JSON.stringify(v)} cannot join the vendored-script allowlist: a library's exportName, from and vendored file must each be a plain relative .js path`);
    }
  }
  const quote = (v) => `'${v}'`;
  const region = (text, label, values, perLine) => {
    const open = `  // BEGIN GENERATED ${label}\n`;
    const close = `  // END GENERATED ${label}\n`;
    const a = text.indexOf(open);
    const b = text.indexOf(close);
    if (a < 0 || b < a) throw new Error(`lib/core/content-policy.js has no "${label}" region`);
    if (text.lastIndexOf(open) !== a || text.lastIndexOf(close) !== b) throw new Error(`lib/core/content-policy.js has the "${label}" region more than once`);
    const body = perLine ? values.map((v) => `  ${quote(v)},\n`).join('') : values.length ? `  ${values.map(quote).join(', ')},\n` : '';
    return text.slice(0, a + open.length) + body + text.slice(b);
  };
  const text = fs.readFileSync(CONTENT_POLICY_FILE, 'utf8');
  return region(region(text, 'PLUGIN SCRIPT NAMES', names, false), 'PLUGIN SCRIPT PATHS', paths, true);
}

function renderNarrate(ordered) {
  const rows = ordered.filter((p) => p.manifest.contributes?.narrate === true).map((p) => {
    const m = p.manifest;
    return `  Object.freeze({ plugin: ${JSON.stringify(m.name)}, fences: Object.freeze(${JSON.stringify(Object.keys(m.contributes.fences || {}))}), create: require('./${p.folder}/${m.name}.narrate.js').createNarrator }),`;
  });
  return `${HEADER('The plugins that read a fence aloud (their `narrate` role, spec/LPM.md §4.10), in dependency order. The host\'s narrator\n// (lib/core/chart-narration.js) reads a diagram slide\'s first fence of the first one present.')}
const NARRATORS = Object.freeze([${rows.length ? `\n${rows.join('\n')}\n` : ''}]);

module.exports = { NARRATORS };
`;
}

function renderInline(ordered) {
  const lines = ordered.flatMap((p) => Object.entries(p.manifest.contributes.inline || {}).map(([kind, decl]) => {
    const m = p.manifest;
    // An untagged kind (the bare record `{…}`, the pill) has no sigil; the dispatcher keeps its row between the marks and the sparks.
    // A SHORTCUT kind (`[x]`, a check) is not a record: the manifest's one opening character is the row's `lead`.
    const tag = decl.untagged ? `sigil: null, untagged: true` : decl.shortcut ? `sigil: null, shortcut: true, lead: ${decl.shortcut.charCodeAt(0)}` : decl.named ? `sigil: null, namedOnly: true${decl.address ? ', address: true' : ''}` : `sigil: ${JSON.stringify(decl.sigil)}${decl.address ? ', address: true' : ''}`;
    const embedded = m.embedded === true ? ', embedded: true' : '';
    return `  inlineRow(${JSON.stringify(m.name)}, ${JSON.stringify(kind)}, require('./${p.folder}/${m.name}.inline.js').inline, { name: ${JSON.stringify(kind)}, plugin: ${JSON.stringify(m.name)}${embedded}, ${tag} }),`;
  }));
  return `${HEADER('The plugins\' INLINE-CODE kinds, in dependency order: the rows the host\'s dispatcher appends to its own.')}
const { inlineRow } = require('../core/plugin-ctx.js');

// A plugin's \`inline\` export is a factory the host calls with the plugin's ctx (lib/core/plugin-ctx.js).
const INLINE = Object.freeze([${lines.length ? `\n${lines.join('\n')}\n` : ''}]);

module.exports = { INLINE };
`;
}

/**
 * The plugins' SERVICES, keyed by plugin: the named functions lib/core/plugin-services.js hands a
 * caller that asks the host, never the plugin. Light modules, like the inline kinds.
 */
function renderServices(ordered) {
  const lines = ordered.filter((p) => (p.manifest.contributes.services || []).length)
    .map((p) => `  ${JSON.stringify(p.manifest.name)}: require('./${p.folder}/${p.manifest.name}.services.js').services,`);
  return `${HEADER('The plugins\' SERVICES, keyed by plugin name: what lib/core/plugin-services.js hands a caller.')}
const SERVICES = Object.freeze({${lines.length ? `\n${lines.join('\n')}\n` : ''}});

module.exports = { SERVICES };
`;
}

/**
 * The plugins' DISPATCHES, keyed by plugin: each plugin that offers an extension point ships the
 * code that calls its fillers (`<name>.dispatch.js`), and the transformer that runs it reaches it
 * here, never by importing the plugin's folder (engineering/decisions/2026-10-11-codebase-structure.md).
 * Its own module, apart from the registry, because a dispatch loads every filler and the runtime
 * bundle that carries the chart transformer must not carry every plugin's renderer with it.
 */
function renderDispatch(ordered) {
  const lines = ordered.filter((p) => Object.keys(p.manifest.contributes.extensionPoints || {}).length)
    .map((p) => `  ${JSON.stringify(p.manifest.name)}: require('./${p.folder}/${p.manifest.name}.dispatch.js'),`);
  return `${HEADER('The plugins\' DISPATCHES, keyed by plugin name: the code that calls each extension point\'s fillers.')}
const DISPATCH = Object.freeze({${lines.length ? `\n${lines.join('\n')}\n` : ''}});

module.exports = { DISPATCH };
`;
}

/**
 * The plugins' front-matter REGISTERS, as data: the key (which is also the class prefix) and each
 * axis's words, default first. lib/core/register-factory.js builds each into a resolver exactly as
 * it builds \`spark:\`. Plain data, so the linter and the runtime read it for free.
 */
function renderRegisters(ordered) {
  const lines = ordered.flatMap((p) => Object.entries(p.manifest.contributes.registers || {}).map(([key, decl]) => {
    const axes = Object.entries(decl.axes).map(([axis, words]) => `Object.freeze({ axis: ${JSON.stringify(axis)}, names: Object.freeze(${JSON.stringify(words)}) })`);
    return `  Object.freeze({ key: ${JSON.stringify(key)}, plugin: ${JSON.stringify(p.manifest.name)}, axes: Object.freeze([${axes.join(', ')}]) }),`;
  }));
  return `${HEADER('The plugins\' front-matter REGISTERS, as data: key (= class prefix) and axes, each axis\'s default first.')}
const PLUGIN_REGISTERS = Object.freeze([${lines.length ? `\n${lines.join('\n')}\n` : ''}]);

module.exports = { PLUGIN_REGISTERS };
`;
}

/**
 * Each plugin's DATA, as a lazy loader the engine registers with lib/core/plugin-data.js, so a
 * Node render loads it on first use and never otherwise. A browser bundle that carries the engine
 * aliases THIS file to lib/plugins/data-browser-stub.js, and the data arrives as its own script.
 */
function renderData(ordered) {
  const lines = ordered.filter((p) => p.manifest.contributes.data === true)
    .map((p) => `  ${JSON.stringify(p.manifest.name)}: () => require('./${p.folder}/${p.manifest.name}.data.generated.js'),`);
  return `${HEADER('Each plugin\'s DATA, as a lazy loader. Engine-only; a browser bundle aliases this file to data-browser-stub.js.')}
const DATA_LOADERS = Object.freeze({${lines.length ? `\n${lines.join('\n')}\n` : ''}});

module.exports = { DATA_LOADERS };
`;
}

/**
 * Each data plugin's usage probe and the file its data ships in, for a BROWSER surface that must
 * fetch the data before it renders (docs/src/lib/render-engine.ts). ESM, importing only each
 * plugin's `detect` — never its data — so the Studio's render path pays a few bytes for it.
 */
function renderDataProbe(ordered, exportsByName) {
  const withData = ordered.filter((p) => p.manifest.contributes.data === true);
  const imports = withData.map((p) => `import { detect as ${ident(p.manifest.name)}__detect } from './${p.folder}/${p.manifest.name}.syntax.mjs';`);
  const rows = withData.map((p) => `  Object.freeze({ name: ${JSON.stringify(p.manifest.name)}, file: ${JSON.stringify(`lattice-plugin-${p.manifest.name}.js`)}, detect: ${ident(p.manifest.name)}__detect }),`);
  for (const p of withData) {
    if (!exportsByName.get(p.manifest.name).detect) throw new Error(`build-plugin-registry: plugin "${p.manifest.name}" declares data but its syntax module exports no detect(source)`);
  }
  return `${HEADER('Each data plugin\'s usage probe and on-demand data file, for a browser surface that fetches the data before it renders.')}
${byModule(imports).join('\n')}${imports.length ? '\n' : ''}
export const DATA_PLUGINS = Object.freeze([${rows.length ? `\n${rows.join('\n')}\n` : ''}]);
`;
}

function renderRegistry(ordered, exportsByName) {
  const lines = ordered.map((p) => {
    const hasRender = exportsByName.get(p.manifest.name).hasRender;
    return `  ${JSON.stringify(p.manifest.name)}: ${hasRender ? `require('./${p.folder}/${p.manifest.name}.render.js')` : 'Object.freeze({})'},`;
  });
  // Each plugin's highlight.js grammar (`contributes.highlight`), for the host to register under its
  // code fences. Only the plugins that declare one; the others read null.
  const highlights = ordered.filter((p) => p.manifest.contributes.highlight === true)
    .map((p) => `  ${JSON.stringify(p.manifest.name)}: require('./${p.folder}/${p.manifest.name}.highlight.js').highlight,`);
  return `${HEADER('The plugins the engine installs, in dependency order: the grammar plus each plugin\'s renderers, highlight grammar and code renderer.')}
const { PLUGIN_GRAMMAR, COMPONENT_PLUGINS } = require('./grammar.generated.mjs');

const RENDER_MODULES = {
${lines.join('\n')}
};

const HIGHLIGHT = {${highlights.length ? `\n${highlights.join('\n')}\n` : ''}};

const PLUGINS = Object.freeze(PLUGIN_GRAMMAR.map((g) => Object.freeze({
  ...g,
  renderers: RENDER_MODULES[g.name].renderers || Object.freeze({}),
  fenceRenderers: RENDER_MODULES[g.name].fences || Object.freeze({}),
  highlight: HIGHLIGHT[g.name] || null,
  codeRenderer: RENDER_MODULES[g.name].codeRenderer || null,
})));

module.exports = { PLUGINS, COMPONENT_PLUGINS };
`;
}


/**
 * The slide-metadata vocabulary as DATA: the `meta` plugin's fields and markers, in manifest order,
 * and every plugin's registers (record note §5.0). One generated file so the engine, the linter, the
 * notes extractor and the editor read the same list instead of each keeping a copy.
 */
function renderMeta(ordered) {
  // The host's own registers (`finish`, `headline-align`, …) as record fields, each value with its class words
  // (tools/lib/record-registers.js derives them from the resolvers, so the door reads data, not resolvers).
  // A value whose class is `<key>-<value>`, the common case, is written `0` and lib/core/meta-keys.mjs spells it
  // out at load: the table ships in the Studio's eager JS, which sits at its route-budget ceiling.
  const { recordRegisters } = require('./lib/record-registers');
  const providers = ordered.filter((p) => p.manifest.contributes.meta);
  const fields = {};
  const markers = [];
  const commentKeys = {};
  const notes = [];
  for (const p of providers) {
    notes.push(...Object.keys(p.manifest.contributes.meta.notes || {}));
    Object.assign(fields, p.manifest.contributes.meta.fields);
    markers.push(...(p.manifest.contributes.meta.markers || []));
    Object.assign(commentKeys, p.manifest.contributes.meta.comments || {});
  }
  // `describe` is prose for the manifest's readers; no runtime reads it, and this file ships in the
  // linter's browser bundle (docs/route-budget.json `lintCoreGz`), so it is left out. The
  // `/* @__PURE__ */` marks let a bundler drop every export a consumer does not import.
  const freeze = (v) => (Array.isArray(v)
    ? `/* @__PURE__ */ Object.freeze([${v.map(freeze).join(', ')}])`
    : v && typeof v === 'object'
      ? `/* @__PURE__ */ Object.freeze({ ${Object.entries(v).filter(([k, x]) => !(k === 'describe' && typeof x === 'string')).map(([k, x]) => `${JSON.stringify(k)}: ${freeze(x)}`).join(', ')} })`
      : JSON.stringify(v));
  const registers = ordered.flatMap((p) => Object.entries(p.manifest.contributes.registers || {}).map(([key, decl]) => ({
    key,
    plugin: p.manifest.name,
    axes: Object.entries(decl.axes).map(([axis, names]) => ({ axis, names })),
  })));
  return `${HEADER('The slide-metadata vocabulary: the `meta` plugin\'s fields and markers, and every plugin\'s registers. Read through lib/core/meta-keys.mjs.')}
export const META_FIELDS = ${freeze(fields)};

export const META_MARKERS = ${freeze(markers)};

export const META_COMMENTS = ${freeze(commentKeys)};

export const META_NOTES = ${freeze(notes)};

export const META_REGISTERS = ${freeze(registers)};

export const META_HOST_REGISTERS = ${freeze(recordRegisters().map(({ key, values }) => ({ key, values: Object.fromEntries(Object.entries(values).map(([word, cls]) => [word, cls === `${key}-${word}` ? 0 : cls])) })))};
`;
}

/**
 * `live`: a plugin's LIVE HOST for a preview frame, run by the page around the frame (the Studio, the Playground, the
 * home page's baked slides), never inside it (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md
 * §8.9). The manifest names a subpath of a private workspace library; the module exports `createLiveHost(options)`. The
 * table imports each statically, so a live host's entry must stay a cheap gate that lazy-loads its own heavy half.
 */
function checkLiveFields(ordered) {
  const errors = [];
  for (const p of ordered) {
    const mod = p.manifest.live?.module;
    if (!mod) continue;
    const m = /^(@laticent\/[a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)$/.exec(mod);
    if (!m) { errors.push(`${p.manifest.name}: live.module \`${mod}\` must be a subpath of a workspace library, \`@laticent/<library>/<entry>\``); continue; }
    let pkg = null;
    try { pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', m[1], 'package.json'), 'utf8')); } catch { /* reported below */ }
    if (!pkg) errors.push(`${p.manifest.name}: live.module names \`${m[1]}\`, which is not a workspace library (no node_modules/${m[1]}/package.json)`);
    else if (!pkg.private) errors.push(`${p.manifest.name}: live.module names \`${m[1]}\`, which is published; a live host comes from a private workspace library`);
    else if (!pkg.exports?.[`./${m[2]}`]) errors.push(`${p.manifest.name}: live.module \`${mod}\` is not in ${m[1]}'s package.json \`exports\``);
  }
  return errors;
}

function renderLive(ordered) {
  const rows = ordered.filter((p) => p.manifest.live?.module);
  const id = (n) => `live_${n.replace(/[^a-z0-9]/g, '_')}`;
  return [
    '// GENERATED by tools/build-plugin-registry.js from lib/plugins/*/*.manifest.json — do not edit.',
    "// Each plugin's LIVE HOST for a preview frame (the manifest's `live`). Read it through ./frame-hosts.ts; name no plugin.",
    '// Contract: engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §8.9. Regenerate: npm run build.',
    '',
    ...rows.map((p) => `import { createLiveHost as ${id(p.manifest.name)} } from '${p.manifest.live.module}';`).sort(),
    "import type { LiveHostFactory } from './frame-hosts';",
    '',
    'export const PLUGIN_LIVE_HOSTS: readonly { readonly plugin: string; readonly create: LiveHostFactory }[] = Object.freeze([',
    ...rows.map((p) => `\tObject.freeze({ plugin: ${JSON.stringify(p.manifest.name)}, create: ${id(p.manifest.name)} }),`),
    ']);',
    '',
  ].join('\n');
}

/**
 * What the Studio and the site show of each plugin, as one table (2026-11-29-studio-reaches-plugins-through-the-contract.md
 * §3): a surface reads this instead of naming a plugin. Plain frozen data; it ships in the Studio's startup JavaScript, so it
 * carries no prose a surface does not read.
 *   STUDIO_FENCES  every fence a plugin declares, in the resolver's order: its plugin, its body grammar (what colors it in an
 *                  editor), its alias names, and `drawn`: 'pass' or 'browser' when a browser draws it from its code block or
 *                  placeholder, else null. With S2's fields (spec/LPM.md §3.3, 0.14-draft): `label`, `layout` and `note`
 *                  (from `editor`) and `insert`. Every row carries every key, null where the manifest is silent, so a
 *                  TypeScript reader sees one row shape rather than a union that hides the optional keys.
 *   STUDIO_INLINE_INSERTS  every inline kind a plugin offers in the Insert menu: its kind, plugin, label, order, hint, icon.
 *   STUDIO_TYPED           every atomic typed rule: its token, plugin, kind, triggers, editor node and preview, marker, output kind.
 * Every plugin's document `assets` (0.15-draft) go to their own module, assets.generated.mjs (renderAssets): the preview's
 * eager JavaScript reads them, and sharing this module would carry every fence's words into it (measured: +802 B gz).
 */
function renderStudio(ordered) {
  const fences = [];
  const inline = [];
  const typed = [];
  for (const p of ordered) {
    const m = p.manifest;
    const exec = m.render?.exec?.hydrate;
    const drawn = exec === 'pass' ? 'pass' : (exec === 'browser' || m.contributes.hydrate) ? 'browser' : null;
    for (const [tag, d] of Object.entries(m.contributes.fences || {})) {
      fences.push({ tag, plugin: m.name, body: d.body, aliases: (d.aliases || []).map((a) => a.name), drawn, label: d.label ?? null, layout: d.editor?.layout ?? null, note: d.editor?.note ?? null, insert: d.insert ? { order: d.insert.order, hint: d.insert.hint, icon: d.insert.icon, starter: d.insert.starter, layout: d.insert.layout ?? null } : null });
    }
    for (const [kind, d] of Object.entries(m.contributes.inline || {})) {
      if (d.insert) inline.push({ kind, plugin: m.name, label: d.label, order: d.insert.order, hint: d.insert.hint, icon: d.insert.icon });
    }
    for (const [token, r] of Object.entries(m.contributes.syntax || {})) {
      if (r.atomic) typed.push({ token, plugin: m.name, kind: r.kind, triggers: r.triggers, node: r.editor?.node ?? null, preview: r.editor ? (r.editor.preview ?? 'render') : null, marker: r.marker === true, output: m.render?.output || 'html' });
    }
  }
  const freeze = (v) => (Array.isArray(v)
    ? `/* @__PURE__ */ Object.freeze([${v.map(freeze).join(', ')}])`
    : v && typeof v === 'object'
      ? `/* @__PURE__ */ Object.freeze({ ${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${/^[a-z]\w*$/i.test(k) ? k : JSON.stringify(k)}: ${freeze(x)}`).join(', ')} })`
      : JSON.stringify(v));
  return `${HEADER('What the Studio and the site show of each plugin. Plain data; read it instead of naming a plugin.')}
export const STUDIO_FENCES = ${freeze(fences)};

export const STUDIO_INLINE_INSERTS = ${freeze(inline)};

/** Every ATOMIC typed rule (spec/LPM.md §3.5): one unit to the editor, find and replace and the model's edits. \`node\` is how a source editor draws it. */
export const STUDIO_TYPED = ${freeze(typed)};

`;
}

/**
 * THE HOST'S OUTPUT PROFILES, censused at build time (spec/LPM.md §3.6, guarantee 3): every entry carries its reason, and
 * none admits an attribute that fetches, scripts or handles an event, an element the parser reads as raw text, a covering
 * position or a fetching style function (lib/core/output-profiles.js `outputProfileErrors`). And the kinds a manifest may
 * name in the schema are exactly the host's kinds, so a kind added to one and not the other fails here.
 */
function checkOutputProfiles() {
  const { outputProfileErrors, OUTPUT_KINDS } = require('../lib/core/output-profiles.js');
  const problems = outputProfileErrors().map((e) => `output profiles: ${e}`);
  const schemaKinds = JSON.parse(fs.readFileSync(path.join(__dirname, '../lib/plugins/plugin.schema.json'), 'utf8')).properties.render.properties.output.enum;
  if (JSON.stringify(schemaKinds) !== JSON.stringify(OUTPUT_KINDS)) problems.push(`output profiles: plugin.schema.json's render.output enum ${JSON.stringify(schemaKinds)} is not the host's kinds ${JSON.stringify(OUTPUT_KINDS)}`);
  return problems;
}

/** @param {{ reservedFences?: Set<string> }} [opts] — `reservedFences` overrides the installed highlight.js set (tests). */
async function build(opts = {}) {
  const listed = listPlugins();
  const exportsByName = new Map();
  for (const p of listed) exportsByName.set(p.manifest.name, await readExports(p.folder, p.manifest.name, p.manifest));
  const components = componentsWithPlugins(listed, exportsByName);
  // The OBJECT blocks a component manifest may carry: a slot's block must be one (a scalar such as
  // \`name\` would make every component in the bucket a filler — red team, phase F).
  const schemaProps = require(path.join(ROOT, 'lib', 'components', 'manifest.schema.json')).properties;
  const componentBlocks = new Set(Object.keys(schemaProps).filter((k) => schemaProps[k].type === 'object'));
  const { errors, warnings, order, fills } = resolvePlugins(
    listed.map((p) => ({ manifest: p.manifest, folder: p.folder, exports: exportsByName.get(p.manifest.name) })),
    { components, componentBlocks, reservedFences: opts.reservedFences || reservedFenceNames(), shippedFences: await shippedFenceClaims(), hostClasses: hostClasses(),
      // The pre-1.0 keys lint still rewrites, until those rules leave after 1.0.
      lintedKeys: new Set(require('../lib/authoring/retired-deck-keys.js').RETIRED_DECK_KEYS.map((r) => r.key)) },
  );
  if (errors.length) return { errors, warnings };
  const byName = new Map(listed.map((p) => [p.manifest.name, p]));
  const ordered = order.map((n) => byName.get(n));
  const providerProblems = [...checkProviderTemplates(ordered), ...checkStudioFields(ordered), ...checkLiveFields(ordered), ...checkOutputProfiles()];
  if (providerProblems.length) return { errors: providerProblems, warnings };
  return {
    errors: [],
    warnings,
    count: ordered.length,
    files: [
      [GRAMMAR_FILE, renderGrammar(ordered, exportsByName, components, fills)],
      [REGISTRY_FILE, renderRegistry(ordered, exportsByName)],
      [BLOCKS_FILE, renderBlocks(ordered)],
      [HYDRATE_FILE, renderHydrate(ordered)],
      [PASSES_FILE, renderPasses(ordered)],
      [STYLES_FILE, renderStyles(ordered)],
      [BAKE_FILE, renderBake(ordered)],
      [SOURCE_FILE, renderSource(ordered)],
      [DRAWN_FILE, renderDrawn(ordered)],
      [DRAWN_LIBRARY_FILE, renderDrawnLibrary(ordered)],
      [DRAW_FRAME_LIBRARIES_FILE, renderDrawFrameLibraries(ordered, exportsByName)],
      [DRAW_HOST_ADAPTERS_FILE, renderDrawHostAdapters(ordered)],
      [DRAW_SHIMS_FILE, renderDrawShims(ordered)],
      [DRAW_KINDS_FILE, renderDrawKinds(ordered)],
      [DRAW_WARM_FILE, renderDrawWarm(ordered)],
      [EXTENSION_POINTS_FILE, renderExtensionPoints(ordered)],
      [INLINE_FILE, renderInline(ordered)],
      [NARRATE_FILE, renderNarrate(ordered)],
      [EDITOR_GRAMMARS_FILE, renderEditorGrammars(ordered)],
      [SERVICES_FILE, renderServices(ordered)],
      [DISPATCH_FILE, renderDispatch(ordered)],
      [REGISTERS_FILE, renderRegisters(ordered)],
      [DATA_FILE, renderData(ordered)],
      [DATA_PROBE_FILE, renderDataProbe(ordered, exportsByName)],
      [META_FILE, renderMeta(ordered)],
      [DETECT_FILE, renderDetect(ordered, exportsByName)],
      [PROVIDERS_FILE, renderProviders(ordered)],
      [LINT_FILE, renderLint(ordered)],
      [STUDIO_FILE, renderStudio(ordered)],
      [ASSETS_FILE, renderAssets(ordered)],
      [CHECKS_FILE, renderChecks(ordered)],
      [FIGURES_FILE, renderFigures(ordered)],
      [FENCE_REFS_FILE, renderFenceRefs(ordered)],
      [CONTENT_POLICY_FILE, renderContentPolicy(ordered)],
      [LIVE_FILE, renderLive(ordered)],
    ],
  };
}

async function main() {
  const result = await build();
  for (const w of result.warnings || []) process.stderr.write(`plugin registry: warning: ${w}\n`);
  if (result.errors.length) {
    process.stderr.write(`plugin registry: ${result.errors.length} problem(s)\n${result.errors.map((e) => `  - ${e}`).join('\n')}\n`);
    process.exit(1);
  }
  if (check) {
    const stale = result.files.filter(([file, text]) => !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text);
    if (stale.length) {
      process.stderr.write(`plugin registry is stale: ${stale.map(([f]) => path.relative(ROOT, f)).join(', ')}. Run: node tools/build-plugin-registry.js\n`);
      process.exit(1);
    }
    return;
  }
  for (const [file, text] of result.files) {
    fs.mkdirSync(path.dirname(file), { recursive: true }); // the live table lives in the site, which a --root tree may lack
    fs.writeFileSync(file, text);
  }
  if (!silent) process.stdout.write(`plugin registry: ${result.count} plugin(s) → lib/plugins/{grammar,registry,blocks,hydrate,passes,styles,bake,source,drawn,drawn-library,draw-frame-libraries,draw-host-adapters,draw-shims,draw-kinds,draw-warm,extension-points,inline,services,dispatch,registers,data,data-probe,meta,detect,providers,lint,studio,assets,checks,figures}.generated.* + lib/core/fence-refs.generated.js + docs/src/lib/plugin-live.generated.ts\n`);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write(`plugin registry: ${e.message}\n`);
    process.exit(1);
  });
}

module.exports = { build, reservedFenceNames, shippedFenceClaims, renderStudio, checkStudioFields, renderContentPolicy, renderLive, checkLiveFields };
