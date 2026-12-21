#!/usr/bin/env node
/**
 * The codebase's PARTS, their LAYERS, and the measurements that keep them apart
 * (engineering/decisions/2026-10-11-codebase-structure.md).
 *
 * A part is a folder that should make sense on its own: `lib/core`, `lib/engine`, one plugin,
 * one workspace library, the Studio. Each part sits on a layer, and a part may import only parts
 * on its own layer or below. This tool builds the import graph with dependency-cruiser, maps
 * every file to its part, and reports:
 *
 *   - part LOOPS: groups of parts that can each reach the others through imports. A loop has no
 *     bottom, so nothing in it can be released, tested or understood on its own. Budget 0.
 *   - UPWARD imports: a part importing a part on a higher layer. Budget 0, plus the
 *     SANCTIONED_UPWARD list, each entry with its reason; a stale entry fails.
 *   - the PLUGIN BOUNDARY: a plugin (`lib/plugins/<name>/`) imports only its own folder, the
 *     workspace libraries and the plugins its manifest `requires`; the host hands it everything
 *     else through `ctx`. Nothing else imports a plugin's folder except the generated tables.
 *     Both counts 0 beyond the counted sanctions, so a plugin can move out of the repo as a folder.
 *   - per-part SIZE and SHAPE: files, lines, Ca (parts that import it), Ce (parts it imports),
 *     instability I = Ce/(Ca+Ce), and cohesion = imports that stay inside the part / all of the
 *     part's imports. Reported and snapshotted, not gated: they move with every honest change.
 *
 *   node tools/structure.js            # the table, the loops, the violations
 *   node tools/structure.js --check    # exit 1 on a loop, an upward import or a boundary break
 *   node tools/structure.js --json     # machine-readable
 *   node tools/structure.js --bless    # rewrite the snapshot, test/quality/structure.json
 *
 * The `--check` arm runs in build:check as a preflight gate (tools/build.js). The generated
 * registries (`lib/plugins/*.generated.*`) are SEAMS: the one place the engine is wired to its
 * plugins, so edges out of them are exempt from the layer and loop rules. That is the point of a
 * registry: code below asks for a plugin by name, and only the build-time list knows which exist.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SNAPSHOT = path.join(ROOT, 'test', 'quality', 'structure.json');

// The workspace libraries in docs/src/lib/ that publish on their own (CLAUDE.md, the npm release):
// every folder there with its own `@laticent/*` package.json. Read from disk, not listed, so a new
// workspace lands on layer 0 the day it is added instead of failing as an upward import from lib/.
const LIBRARIES = fs.readdirSync(path.join(ROOT, 'docs', 'src', 'lib'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .filter((d) => {
    try {
      return /^@laticent\//.test(JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'src', 'lib', d.name, 'package.json'), 'utf8')).name);
    } catch {
      return false;
    }
  })
  .map((d) => d.name)
  .sort();

/**
 * Every part, bottom layer first. `match` is a path prefix (or a function); the first match wins.
 * `about` is the part's one-line purpose and `where` its paths when `match` is a function: both feed
 * the code map (tools/build-codemap.js, dist/engineering/codemap.md), whose --check fails on a part
 * with no `about`, or a function `match` with no `where`. A plugin's and a workspace library's
 * purpose come from their own manifests. Write an `about` as what the folder is FOR, never a list of
 * what it holds: the check sees that a line exists, not that it is true, so a list goes stale
 * silently the day a file is added.
 * Layers: 0 leaves and libraries · 1 core · 2 contracts over core · 3 the catalog · 4 adapters and
 * plugins · 5 the engine · 6 what uses the engine · 10+ the docs site · 20 tools.
 */
const PARTS = [
  ...LIBRARIES.map((name) => ({ part: `@laticent/${name}`, layer: 0, library: true, match: `docs/src/lib/${name}/` })),
  { part: 'lib/adaptive', layer: 0, match: 'lib/adaptive/', about: 'The four box families (structural breakpoints) a component reflows across.' },
  { part: 'lib/fonts', layer: 0, match: 'lib/fonts/', about: 'Self-hosted fonts: the text, emoji and icon font faces every render path loads, and the subsetter that cuts a color font down to the glyphs a deck uses.' },
  { part: 'lib/finishes', layer: 0, match: 'lib/finishes/', about: 'Finish packages (layered, palette-blind backdrops) and the generator that turns a recipe into finish CSS.' },
  { part: 'lib/exemplars', layer: 0, match: 'lib/exemplars/', about: 'Trims a worked example deck to a tier: short, standard or full.' },
  { part: 'lib/ui', layer: 0, match: 'lib/ui/', about: 'The one source for how a UI control looks (button, menu, toolbar): palette-blind tokens and plain-CSS rules the Studio and the exported player both read.' },
  { part: 'lib/typography', layer: 0, match: 'lib/typography/', about: 'The `--fs-*` type scale: the coefficient sets and the math that sizes them.' },
  { part: 'lib/motion', layer: 0, match: 'lib/motion/', about: 'Motion packages: the Anima scenes (art, poster, scene spec) an animated slide plays.' },
  // A JSON Schema is a contract both sides read (the component, theme, plugin and package
  // formats), and imports nothing: its own part, at the bottom, wherever its folder is.
  // The treatment vocabulary (`tint-*`, `mark-*`) as data: pure, require-free, read by the linter.
  { part: 'lib/base', layer: 0, match: 'lib/base/', about: 'The CSS every component inherits: tokens, element defaults, universal modifiers, the finish compositor, and the treatment vocabulary as data.' },
  // The two manifests, read as data: the root's (scripts, devDependencies, workspaces) and the
  // engine's publish folder (a build stamps its version into the player core).
  { part: 'package.json', layer: 0, match: (f) => f === 'package.json' || f === 'packages/lattice/package.json', where: 'package.json', about: 'The manifests: the private root (npm scripts, devDependencies, workspaces) and the engine\'s publish folder (name, version, exports, dependencies).' },
  // The skill index (tools/skill-index.js output), read as data by the Studio chat's guide list.
  { part: 'design/skills', layer: 0, match: (f) => f === 'design/skills/index.json' || f === 'design/skills/verbs.json', where: 'design/skills/index.json', about: 'The generated skill index the Studio chat lists its guides from, and the verb table that maps each `lattice` command a skill names to the Studio tool and the repo script.' },
  { part: 'design/kit', layer: 0, match: (f) => f === 'design/kit/index.json', where: 'design/kit/index.json', about: 'The generated design-kit index the Studio chat lists the kit skills from.' },
  { part: 'lib/schemas', layer: 0, match: (f) => /^lib\/(?!plugins\/[^/]+\/).*\.schema\.json$/.test(f), where: 'lib/**/*.schema.json', about: 'The JSON Schemas for the engine\'s data formats, each kept beside the code that reads it.' },
  { part: 'lib/core', layer: 1, match: 'lib/core/', about: 'Pure transform kernels every render path shares: slide splitting, resolvers, list and section walkers, color.' },
  { part: 'lib/theme', layer: 2, match: 'lib/theme/', about: 'Palette derivation and color math, behind the Studio Theme panel and the theme tools.' },
  { part: 'lib/tokens', layer: 2, match: 'lib/tokens/', about: 'Token names: the permanent old-to-new rename table, and the contrast floor each token name implies.' },
  { part: 'lib/integrations', layer: 2, match: 'lib/integrations/', about: 'Config, CSS and docs for the libraries Lattice embeds: markdown-it, KaTeX, Mermaid, highlight.js.' },
  { part: 'lib/components', layer: 3, match: 'lib/components/', about: 'The component catalog: one folder per `_class:` layout, grouped in buckets. Pick one with `dist/docs/components.pick.md`.' },
  { part: 'lib/forms', layer: 3, match: 'lib/forms/', about: 'The Form model (Frame + Cell + Tile), one folder per noun.' },
  { part: 'lib/layout', layer: 3, match: 'lib/layout/', about: 'The deterministic gates and scaffolds a proposed layout must pass in the Studio.' },
  // The package FORMAT: how a component, theme, finish or plugin folder is read, written and
  // stored. The commands that act on packages (add, gate, render) are lib/cli.
  { part: 'lib/packages', layer: 3, match: 'lib/packages/', about: 'The package format: how a theme, component, finish, motion or plugin folder is read, written and indexed.' },
  { part: 'lib/transformers', layer: 4, match: 'lib/transformers/', about: 'The ordered transformer list every render path runs over rendered HTML.' },
  { part: 'lib/plugins', layer: 4, match: (f) => /^lib\/plugins\/[^/]+$/.test(f), where: 'lib/plugins/', about: 'The plugin host: resolves, orders and installs plugins, and holds the generated registries. Each plugin is its own folder, listed under Plugins.' },
  { part: (f) => `lib/plugins/${f.split('/')[2]}`, layer: 4, plugin: true, match: 'lib/plugins/' },
  { part: 'lib/engine', layer: 5, match: 'lib/engine/', about: 'The owned Markdown-to-slides engine: the canonical render path.' },
  { part: 'lib/authoring', layer: 6, match: 'lib/authoring/', about: 'Deck lint, review and scorecard cores. Pure, shared by the CLI, `validate()` and the browser; every lint rule runs through `lint-core.js`.' },
  { part: 'lib/cli', layer: 6, match: 'lib/cli/', about: 'The commands behind `lattice.js` that work on packages and deck metadata, and its option parsing and shell completion.' },
  { part: 'lib/concepts', layer: 6, match: 'lib/concepts/', about: 'The design-vocabulary graph, checked against the live catalogs.' },
  { part: 'lib/use-cases', layer: 6, match: 'lib/use-cases/', about: 'The actions a host offers (the Studio chat first): one manifest per action, and the dispatcher that gates and runs it.' },
  { part: 'lib/diagnostics', layer: 6, match: 'lib/diagnostics/', about: 'Does a slide rendered alone match the same slide rendered inside its deck? The pure core both surfaces share.' },
  { part: 'lib/export', layer: 6, match: 'lib/export/', about: 'The export pipeline: every format a deck leaves Lattice in, and the assets each one embeds.' },
  { part: 'lib/playground', layer: 6, match: 'lib/playground/', about: 'The browser entry: renders a deck client-side through the owned engine.' },
  { part: 'lib/runtime', layer: 6, match: 'lib/runtime/', about: 'The VS Code preview runtime, built to `dist/lattice-runtime.js`.' },
  { part: 'lattice.js', layer: 7, match: (f) => f === 'lattice.js', where: 'lattice.js', about: 'The `lattice` command: render, export, check and share a deck.' },
  // The Marp kit's VS Code extension and its packager (kit/vscode): reads the catalog to list the layouts,
  // and is read only by tools/build-marp-kit.js. Not in the npm package: the extension loads `vscode`.
  { part: 'kit/vscode', layer: 7, match: 'kit/vscode/', about: "The Marp kit's VS Code extension and its packager." },
  // The docs site. The bundles in docs/src/playground/*.generated.* are lib/ compiled for the
  // browser: built, never scanned, and the site's way into the engine.
  { part: 'site/bundles', layer: 9, match: (f) => /^docs\/src\/playground\/.*\.generated\./.test(f), where: 'docs/src/playground/*.generated.*', about: "`lib/` compiled for the browser: the site's only way into the engine. Built, not committed." },
  { part: 'site/styles', layer: 10, match: 'docs/src/styles/', about: 'Docs-site CSS, including the token bridge that maps shadcn onto the Lattice themes.' },
  { part: 'site/lib', layer: 10, match: 'docs/src/lib/', about: 'Site logic shared by pages and islands. The `@laticent/*` folders in it are workspace libraries, listed under Workspace libraries.' },
  { part: 'site/ui', layer: 11, match: 'docs/src/components/ui/', about: "shadcn primitives plus house additions such as the pane splitter. Extend these; don't fork a widget." },
  { part: 'site/playground', layer: 12, match: 'docs/src/playground/', about: 'The browser render and editing layer the Playground and Studio share: deck render and preview, the editor, completion, data sources, preview-frame hosts.' },
  { part: 'site/components', layer: 13, match: 'docs/src/components/', about: 'Site components: the header, sidebar, catalog, landing page, diagnostics and the rest.' },
  { part: 'site/studio', layer: 14, match: 'docs/src/components/studio/', about: 'Lattice Studio, the deck editor.' },
  // The Craft lab is a page-sized tool built on Studio pieces (the code field), so it sits above.
  { part: 'site/craft', layer: 15, match: 'docs/src/components/craft/', about: 'The Craft lab, a page-sized tool built on Studio pieces.' },
  // So is the Playground's UI (its deck setup reuses the Studio's catalogs, pickers and slide pool),
  // and the prototype bake-offs, which stage Studio pieces side by side. Nothing below imports them.
  { part: 'site/playground-ui', layer: 15, match: 'docs/src/components/playground/', about: "The Playground's UI." },
  { part: 'site/proto', layer: 15, match: 'docs/src/components/proto/', about: 'Prototype bake-offs that stage Studio pieces side by side.' },
  // Pages, layouts, content collections and the site's build plugins; a NEW folder under docs/src/
  // matches nothing, so it fails until it is placed on a layer here.
  {
    part: 'site/pages',
    layer: 16,
    match: (f) => /^docs\/src\/(?:pages|layouts|content|plugins)\/|^docs\/src\/[^/]+$/.test(f),
    where: ['docs/src/pages/', 'docs/src/layouts/', 'docs/src/content/', 'docs/src/plugins/'],
    about: "The site's pages, page layouts, content collections and build plugins.",
  },
  // The conformance contracts: a harness over the engine that reads tools/ (the component-docs and
  // schema builders) and is run only by tools/. Each side imports the other, so it is part of tools.
  { part: 'tools', layer: 20, match: 'lib/conformance/', about: 'The conformance contracts, one per kind, found by listing the folder and run by `tools/`.' },
  { part: 'tools', layer: 20, match: 'tools/', about: 'Build, check, lint, render and audit scripts. Search `dist/engineering/capabilities.md` before writing a new one.' },
  { part: 'tools', layer: 20, match: '.claude/hooks/', about: 'Claude Code hooks: sandbox setup at session start, the merge gate and warnings before a tool call, and the rebase check at stop.' },
];
// site/studio must win over site/components: order by specificity, not by layer.
const MATCH_ORDER = [...PARTS].sort((a, b) => specificity(b) - specificity(a));
function specificity(p) {
  return typeof p.match === 'string' ? p.match.length : 1000;
}

/**
 * A generated file under lib/ is a SEAM: a build step reads the parts above and writes a table or a
 * registry that the parts below read by name (the plugin registries, the pane and coda catalogs,
 * the reserved-class list). That is how a lower layer learns about a higher one without importing
 * it, so imports into and out of a seam are exempt from the layer and loop rules.
 *
 * The name alone does not make a seam, or any file called `x.generated.js` would bypass every rule.
 * A generated JSON file is pure data and imports nothing, so it is one. A generated JS file is one
 * only when its header names a `tools/` script that exists AND whose source names the file's whole
 * repo path: proof that a build step writes THIS file. The base name is not enough: a hand-written
 * `lib/core/dispatch.generated.js` would borrow the plugin registry's tool, and a substring match let
 * `registry.generated.js` borrow `chart-registry.generated.js`'s (the red team, #2997). Note what the
 * exemption costs: through the registries the engine is still WIRED to its plugins at runtime, by
 * design; the gate holds the source-level dependencies.
 *
 * `root` is the tree both files are read from: the repository, unless a test hands it a copy, so a
 * planted file never lands in the real `lib/` where other tests walk (testing.md §A test that writes
 * into the tree).
 */
const seamCache = new Map();
function isSeam(file, root = ROOT) {
  if (!/^lib\/.*\.generated\.[a-z]+$/.test(file)) return false;
  if (file.endsWith('.json')) return true;
  const key = `${root}\0${file}`;
  if (seamCache.has(key)) return seamCache.get(key);
  let ok = false;
  try {
    const head = fs.readFileSync(path.join(root, file), 'utf8').slice(0, 600);
    const tool = /tools\/[\w./-]+\.(?:c|m)?js/.exec(head)?.[0];
    if (tool && fs.existsSync(path.join(root, tool))) ok = namesPath(fs.readFileSync(path.join(root, tool), 'utf8'), file);
  } catch {
    ok = false;
  }
  seamCache.set(key, ok);
  return ok;
}

/**
 * Whether a tool's source names `file` (a repo path) as a whole path: written out
 * (`lib/plugins/dispatch.generated.js`), or as `path.join` segments from the root
 * (`path.join(ROOT, 'lib', 'core', 'x.generated.js')`), directly or through a folder constant
 * (`const DIR = path.join(ROOT, 'lib', 'plugins')` … `path.join(DIR, 'x.generated.js')`).
 */
function namesPath(src, file) {
  // Code only: a comment that names a path proves nothing (the red team named a hand-written
  // lib/core/dispatch.generated.js after this file's own comment, #2997).
  let s = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1').replace(/(['"])\s*,\s*['"]/g, '/');
  const dirs = [...s.matchAll(/\b([A-Z_][A-Z0-9_]*)\s*=\s*path\.(?:join|resolve)\(\s*ROOT\s*,\s*['"]([^'"]+)['"]\s*\)/g)];
  for (const [, name, dir] of dirs) s = s.replace(new RegExp(`\\b${name}\\s*,\\s*['"]`, 'g'), `'${dir}/`);
  const esc = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\w./-])${esc}(?![\\w.-])`).test(s);
}

/**
 * A plugin reaching past its folder, or code outside importing a plugin's folder, admitted on purpose. Each entry is
 * keyed `from-part -> to-part` with its reason, and the EXACT imports it admits live in
 * tools/structure.sanctioned.json, one `file -> file` line each. The gate fails on an import under a sanctioned pair
 * that is not listed (new debt, even if another import went away), on a listed import that no longer exists (prune it:
 * `node tools/structure.js --prune-sanctions` removes those lines and never adds one), and on an entry nothing matches.
 * Adding a line is a hand edit a reviewer sees as the exact new import.
 *
 * chart-family is the one plugin today. Its kinds moved in from the chart bucket with their lib/core imports intact
 * (12a, engineering/decisions/2026-11-01-charts-one-plugin.md §8); each conversion to the slide tree removes some, and
 * the last one deletes the entries (engineering/decisions/2026-11-02-slide-facts-for-kinds.md §6, §7).
 */
const SANCTIONED_EDGES_FILE = path.join(ROOT, 'tools', 'structure.sanctioned.json');
const SANCTIONED_EDGES = fs.existsSync(SANCTIONED_EDGES_FILE) ? JSON.parse(fs.readFileSync(SANCTIONED_EDGES_FILE, 'utf8')).edges : {};
const FOLLOWUP_READERS = 'https://github.com/Laticent/lattice/issues/3009';
const withEdges = (list) => Object.fromEntries(Object.entries(list).map(([k, why]) => [k, { why, edges: SANCTIONED_EDGES[k] || [] }]));
const SANCTIONED_PLUGIN_REACH = withEdges({
  'lib/plugins/chart-family -> lib/core': `the chart kinds read the engine's HTML with the engine's readers; each kind that moves to the slide tree drops its imports (${FOLLOWUP_READERS})`,
});

/** Code outside a plugin importing the plugin's folder directly: same rules, same file. */
const SANCTIONED_PLUGIN_ENTRY = withEdges({
  'lattice.js -> lib/plugins/chart-family': `the CLI reaches the chart layout engines, the SVG export and the label drops; they become plugin roles (${FOLLOWUP_READERS})`,
  'lib/runtime -> lib/plugins/chart-family': `the browser runtime imports the state-chart and flowchart layout engines; they become a plugin role (${FOLLOWUP_READERS})`,
  'lib/playground -> lib/plugins/chart-family': `the playground preloads the callout placer; it loads through the plugin table (${FOLLOWUP_READERS})`,
  'lib/authoring -> lib/plugins/chart-family': `the linter reads the map basemaps; map lint moves into the plugin's lint role (${FOLLOWUP_READERS})`,
  'site/playground -> lib/plugins/chart-family': `the Playground's map completion reads the basemaps; they are served as plugin data (${FOLLOWUP_READERS})`,
});

/**
 * Upward imports admitted on purpose. Each entry is `from -> to` (part names) with its reason;
 * the check fails on an entry that no longer matches any import, so the list cannot rot.
 */
const SANCTIONED_UPWARD = {};

/** The lowest layer a host tool sits on (lib/authoring, lib/cli, lib/export, …): see `viaHostApi`. */
const HOST_TOOL_LAYER = 6;

/**
 * How many files the plugins' `hostApi` lists hold together. Lower it in the commit that empties an
 * entry (followups.d/2630-p2-host-tools-read-plugins-as-data.md); raising it is a design change for the
 * owner, not a fix for a failing gate.
 */
const HOST_API_CEILING = 11;

/**
 * How many lib/core files serve exactly one other part and no file in core: each is a candidate to
 * move beside its one user. Same-layer imports are free, so core is the gate's easiest way out
 * (decision note §5, the "two consumers" rule); this holds that rule as a ratchet like HOST_API_CEILING.
 * More fail; fewer fail too, until the number is lowered to match (an honest change elsewhere that gives
 * a core file its second consumer just lowers it), so a file that left cannot quietly come back.
 * `npm run structure` lists them.
 *
 * 35, not 34, since lente-build PR 1 (the owner's choice A, 2026-12-12, in the Lente A session): Lente's Lattice adapter,
 * lib/core/lente-host.mjs, lives in core so the CLI and the Studio share one file (HARD RULE #1; slide spine §1), and
 * only the Studio's outliner imports it until PR 2's render readers or PR 4's CLI `--lens` do. The PR that gives it a
 * second consumer lowers this back to 34.
 *
 * 33 since #4279: lib/export/cli-pdf.js reads the pinned PDF clock from lib/core/pdf-timestamps.js, its second consumer.
 */
const CORE_SINGLE_CONSUMER_CEILING = 33;
/**
 * The grammar compiler. A lib/core file this script imports, and nothing outside tools/ imports, is a grammar
 * source, compiled into a `*.generated.js` parser that sits beside it and that core's own reader imports.
 * It is not counted as single-consumer: it belongs beside the parser it defines and ships with it in the
 * npm package (the same convention as tree-sitter's grammar.js, ANTLR's .g4 and Lezer's .grammar). Counting
 * it pushed lib/core/html-ref-grammar.js out to tools/ on #3002, splitting the four grammars and dropping
 * one from the package; the owner chose this refinement (#3002), which also lowered the ceiling from 47.
 */
const GRAMMAR_COMPILER = 'tools/build-segno-grammar.js';

/** The repository's own package name: a self-import by name resolves at runtime but not in the graph. */
const SELF_NAME = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', 'lattice', 'package.json'), 'utf8')).name;

function partOf(file) {
  for (const p of MATCH_ORDER) {
    const hit = typeof p.match === 'function' ? p.match(file) : file.startsWith(p.match);
    if (hit) return { name: typeof p.part === 'function' ? p.part(file) : p.part, layer: p.layer, plugin: !!p.plugin, library: !!p.library };
  }
  return null;
}

// A `createRequire(<repo root>)` specifier (`./lib/…` in a tool) resolves from the root, not the file.
const rootRelative = (spec) => spec.startsWith('./') && ['', '.js', '.mjs', '.cjs', '.json'].some((ext) => fs.existsSync(path.join(ROOT, spec + ext)));

function cruise(fresh = false) {
  const bin = path.join(ROOT, 'node_modules', '.bin', 'depcruise');
  // The cache makes a repeat run about 1.3s instead of about 6.5s (measured on a 4-core sandbox);
  // dependency-cruiser re-reads any file whose content changed, committed or not.
  const cache = path.join(ROOT, 'node_modules', '.cache', 'dependency-cruiser-structure');
  // It does NOT notice a file that appears where an import used to resolve to nothing: a cached "could not resolve"
  // outlives the build that writes the file (measured: remove a docs/src/playground bundle, check, rebuild it with its
  // own builder, check again; the second check still failed, with either cache strategy). So a cached run that reports
  // an unresolved local import runs once more from an empty cache. A passing run never pays for it.
  // A first run with no cache is already a full read: re-running it would only read everything twice.
  // The cache's change detection is git's, and git does not see a gitignored file come or go. So the build-made
  // bundles present (`*.generated.*` files git ignores, listed by git in about 10 ms) are a key kept beside the cache:
  // a bundle deleted after a build would otherwise pass from a warm cache, and one written would keep failing.
  const keyFile = path.join(cache, 'build-made-bundles.txt');
  const listed = spawnSync('git', ['ls-files', '--others', '--ignored', '--exclude-standard', '--', 'docs/src/playground', 'lib'], { cwd: ROOT, encoding: 'utf8' });
  const key = listed.status === 0 ? listed.stdout.split('\n').filter((f) => /\.generated\./.test(f)).sort().join('\n') : null;
  const keyMoved = key !== null && fs.existsSync(cache) && (!fs.existsSync(keyFile) || fs.readFileSync(keyFile, 'utf8') !== key);
  if (fresh || keyMoved) fs.rmSync(cache, { recursive: true, force: true });
  const cached = !fresh && !keyMoved && fs.existsSync(cache);
  const r = spawnSync(bin, ['--config', 'tools/structure.cruise.cjs', '--cache', cache, '--output-type', 'json', 'lib', 'lattice.js', 'docs/src', 'tools'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 256,
  });
  if (r.error) throw r.error;
  if (!r.stdout) throw new Error(`dependency-cruiser produced no output:\n${r.stderr}`);
  const graph = JSON.parse(r.stdout);
  if (key !== null && fs.existsSync(cache)) fs.writeFileSync(keyFile, key);
  // The same test `analyze` applies to `unresolved`, so the tolerated root-relative specifiers in tools/ never trigger it.
  const unresolvedLocal = graph.modules.some((m) => partOf(m.source) && !/\/dist\//.test(m.source) && m.dependencies.some((d) => d.couldNotResolve && /^(\.{1,2}|@)\//.test(d.module || '') && !d.module.includes('node_modules') && !rootRelative(d.module)));
  if (unresolvedLocal && cached) return cruise(true);
  graph.unread = unreadModules(graph);
  graph.excludedImports = excludedImports(graph);
  graph.modules.push(...astroModules());
  graph.computedImports = computedImports(graph);
  return graph;
}

// A relative or `@/` import specifier in source text: `from '…'`, `import '…'`, `require('…')`,
// `import('…')`. Comments are stripped first, so a path quoted in prose is not one.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]((?:\.{1,2}|@)\/[^'"]+)['"]/g;
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1').replace(/`[^`]*`/g, '``');

// A relative specifier counts toward the unread-file rule only when it names a file dependency-cruiser
// scans: one that exists (a string that merely LOOKS like an import, such as esbuild's `stdin` source,
// names none) and is not in a tree the cruise config excludes (tests, examples), whose edges it drops.
const CRUISE_EXCLUDE = require('./structure.cruise.cjs').options.exclude.path.map((re) => new RegExp(re));
// The files the cruise scans but does not follow (`doNotFollow`, such as the site bundles under docs/src/playground).
// dependency-cruiser lists one with no edges BY CONFIG, not after a parse error, so the unread-file rule skips it,
// as it skips `/dist/` and node_modules, which are not followed either.
const CRUISE_NO_FOLLOW = require('./structure.cruise.cjs').options.doNotFollow.path.map((re) => new RegExp(re));
const SPEC_EXTS = ['', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.json', '/index.js', '/index.ts'];
function scannedTarget(from, spec, root = ROOT) {
  if (spec.startsWith('@/')) return true;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const hit = SPEC_EXTS.map((e) => base + e).find((f) => fs.existsSync(path.join(root, f)) && fs.statSync(path.join(root, f)).isFile());
  return !!hit && !CRUISE_EXCLUDE.some((re) => re.test(hit));
}

/**
 * Modules dependency-cruiser listed with no local imports although their source has some. It exits
 * 0 on a parse error and reports the file with no dependencies, which would hide every edge the
 * file has, so the gate fails instead of passing a file it could not read. `root` is the tree the
 * sources are read from: the repo, or a test's temp copy, so a test never writes into the repo.
 */
function unreadModules(graph, root = ROOT) {
  const out = [];
  for (const m of graph.modules) {
    if (m.coreModule || m.couldNotResolve || /node_modules|\/dist\/|\.json$|\.css$/.test(m.source)) continue;
    if (CRUISE_NO_FOLLOW.some((re) => re.test(m.source))) continue;
    if (m.dependencies.some((d) => !d.coreModule && !/node_modules/.test(d.resolved || ''))) continue;
    let src;
    try {
      src = fs.readFileSync(path.join(root, m.source), 'utf8');
    } catch {
      continue;
    }
    const specs = [...stripComments(src).matchAll(SPECIFIER)].map((x) => x[1]).filter((spec) => !spec.includes('node_modules') && scannedTarget(m.source, spec, root));
    if (specs.length) out.push(m.source);
  }
  return out;
}

/**
 * `require(…)` and `import(…)` calls whose argument is not a string literal, per file, in every part but
 * tools/. No static reader can follow one, and a file with one visible import passes the unread-file
 * check however many it hides (the red team, #2997). Each file's count is listed, with the reason the
 * call must be computed, in tools/structure.computed-imports.json: a file not listed, or with more than
 * its count, fails; one with fewer fails until the count is lowered.
 */
const COMPUTED_IMPORT = /\b(?:require|import)\s*\(\s*(?!['"][^'"`$]*['"]\s*\))(?=\S)(?!\))/g;
const COMPUTED_FILE = path.join(ROOT, 'tools', 'structure.computed-imports.json');
const COMPUTED_LISTED = fs.existsSync(COMPUTED_FILE) ? JSON.parse(fs.readFileSync(COMPUTED_FILE, 'utf8')).files : {};
function computedImports(graph) {
  const out = {};
  for (const m of graph.modules) {
    if (m.coreModule || m.couldNotResolve || /node_modules|\/dist\/|\.json$|\.css$/.test(m.source)) continue;
    const part = partOf(m.source);
    if (!part || part.name === 'tools') continue;
    let src;
    try {
      src = fs.readFileSync(path.join(ROOT, m.source), 'utf8');
    } catch {
      continue;
    }
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
    const n = [...code.matchAll(COMPUTED_IMPORT)].length;
    if (n) out[m.source] = n;
  }
  return out;
}

/**
 * Imports from a part into a tree the cruise config excludes (`test/`, `examples/`, …). dependency-cruiser
 * drops those edges, so `lib/core -> test/x.js -> lib/authoring` would pass every rule unseen (the red
 * team, #2997). Shipping code has no reason to import a test or an example; `tools/` (the top layer,
 * where an extra edge cannot hide an upward import or a loop) may, for its test helpers.
 */
function excludedImports(graph) {
  const out = [];
  for (const m of graph.modules) {
    if (m.coreModule || m.couldNotResolve || /node_modules|\/dist\//.test(m.source)) continue;
    const part = partOf(m.source);
    if (!part || part.name === 'tools') continue;
    let src;
    try {
      src = fs.readFileSync(path.join(ROOT, m.source), 'utf8');
    } catch {
      continue;
    }
    for (const [, spec] of stripComments(src).matchAll(SPECIFIER)) {
      if (!/^\.{1,2}\//.test(spec) || spec.includes('node_modules')) continue;
      const base = path.posix.normalize(path.posix.join(path.posix.dirname(m.source), spec));
      const hit = SPEC_EXTS.map((e) => base + e).find((f) => fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).isFile());
      if (hit && CRUISE_EXCLUDE.some((re) => re.test(hit))) out.push(`${m.source} -> ${hit}`);
    }
  }
  return out;
}

/**
 * The imports in every `.astro` file's front matter (the `---` block), which dependency-cruiser
 * does not read: a component or layout in an `.astro` file sits on its folder's layer like any other
 * file, so its imports are held to the same rules.
 */
/**
 * The bodies of every `<script …>` element, found by scanning a lower-cased copy for the open and close tags (any
 * case, attributes, whitespace before `>`), not by a pattern: an HTML filter written as a regex misses `</SCRIPT >`.
 */
function scriptBodies(text) {
  const lower = text.toLowerCase();
  const bodies = [];
  for (let at = lower.indexOf('<script'); at >= 0; at = lower.indexOf('<script', at + 7)) {
    const next = lower[at + 7];
    if (next !== '>' && !/\s/.test(next || '')) continue;
    const open = lower.indexOf('>', at);
    if (open < 0) break;
    const close = lower.indexOf('</script', open + 1);
    bodies.push(text.slice(open + 1, close < 0 ? text.length : close));
    if (close < 0) break;
    at = close;
  }
  return bodies.join('\n');
}

function astroModules() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith('.astro')) out.push(rel);
    }
  };
  walk('docs/src');
  const resolve = (from, spec) => {
    const base = spec.startsWith('@/') ? path.join('docs/src', spec.slice(2)) : path.join(path.dirname(from), spec);
    const clean = base.replace(/\?.*$/, '');
    for (const ext of ['', '.ts', '.tsx', '.js', '.mjs', '.astro', '.json', '/index.ts', '/index.js']) {
      if (fs.existsSync(path.join(ROOT, clean + ext)) && fs.statSync(path.join(ROOT, clean + ext)).isFile()) return (clean + ext).split(path.sep).join('/');
    }
    return null;
  };
  return out.map((file) => {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    // The front matter runs at build time; a `<script>` block is bundled for the browser. Both import
    // (the red team counted 43 imports in script blocks the gate did not read, #2997).
    const scripts = scriptBodies(text);
    const fm = `${/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''}\n${scripts}`;
    const deps = [];
    SPECIFIER.lastIndex = 0;
    for (const m of stripComments(fm).matchAll(SPECIFIER)) {
      const to = resolve(file, m[1]);
      if (to && !/\.test\./.test(to)) deps.push({ resolved: to });
    }
    return { source: file, dependencies: deps };
  });
}

const countLines = (file) => {
  try {
    return fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').length;
  } catch {
    return 0;
  }
};

/** Every import between two known files, as { from, to, a, b } with a and b their parts. */
function edgesOf(graph) {
  const edges = [];
  const files = new Map();
  for (const m of graph.modules) {
    if (m.coreModule || m.couldNotResolve || /node_modules/.test(m.source)) continue;
    const a = partOf(m.source);
    if (!a) continue;
    files.set(m.source, a);
    for (const d of m.dependencies) {
      if (d.coreModule || d.couldNotResolve || /node_modules/.test(d.resolved)) continue;
      const b = partOf(d.resolved);
      if (b) edges.push({ from: m.source, to: d.resolved, a, b });
    }
  }
  return { edges, files };
}

function tarjan(nodes, adj) {
  let i = 0;
  const idx = new Map();
  const low = new Map();
  const stack = [];
  const on = new Set();
  const out = [];
  const visit = (v) => {
    idx.set(v, i);
    low.set(v, i++);
    stack.push(v);
    on.add(v);
    for (const w of adj.get(v) || []) {
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const c = [];
      let w;
      do {
        w = stack.pop();
        on.delete(w);
        c.push(w);
      } while (w !== v);
      if (c.length > 1) out.push(c.sort());
    }
  };
  for (const v of nodes) if (!idx.has(v)) visit(v);
  return out;
}

/** The whole analysis, from a dependency-cruiser graph (exported so the unit test can feed one). */
/**
 * What each plugin's manifest says about its edges, by part:
 *
 *   requires — the plugins it depends on. A plugin may import a plugin it requires (the host only
 *              ever admits it with them, and on npm it is a declared package dependency), and no
 *              other; `checks` composes its pill through `pills` that way.
 *   hostApi  — IN-TREE ONLY, and a bridge: the plugin's own files that host tools ABOVE the plugin
 *              layer (the linter, the inline editors, the Marp export, the Studio) may import, because
 *              they still call a first-party plugin's code to author a deck. Each entry is a file to
 *              turn into manifest data, generic host code or a sandboxed call (the one-model decision,
 *              followups.d/2630-p2-host-tools-read-plugins-as-data.md); the list only shrinks.
 */
function pluginManifests(dir = path.join(ROOT, 'lib', 'plugins')) {
  const requires = new Map();
  const hostApi = new Map();
  const nameToPart = new Map();
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const file = fs.readdirSync(path.join(dir, e.name)).find((f) => f.endsWith('.manifest.json'));
    if (!file) continue;
    const m = JSON.parse(fs.readFileSync(path.join(dir, e.name, file), 'utf8'));
    const part = `lib/plugins/${e.name}`;
    nameToPart.set(m.name, part);
    requires.set(part, m.requires || []);
    hostApi.set(part, new Set((m.hostApi || []).map((f) => `${part}/${f}`)));
  }
  for (const [part, names] of requires) requires.set(part, new Set(names.map((n) => nameToPart.get(n)).filter(Boolean)));
  return { requires, hostApi };
}
const pluginRequires = (dir) => pluginManifests(dir).requires;

/**
 * Split `edges` by a listed sanction (`{ [key]: { why, edges: ['file -> file', …] } }`): the edges no entry admits, the
 * entries nothing matches, the imports under a sanctioned pair that are not listed (`added`), and the listed imports
 * that no longer exist (`gone`).
 */
function listed(edges, sanctions, keyOf) {
  const line = (e) => `${e.from} -> ${e.to}`;
  const found = new Map();
  for (const e of edges) {
    const k = keyOf(e);
    if (Object.hasOwn(sanctions, k)) (found.get(k) || found.set(k, new Set()).get(k)).add(line(e));
  }
  const added = [];
  const gone = [];
  for (const [k, v] of Object.entries(sanctions)) {
    const live = found.get(k) || new Set();
    const list = new Set(v.edges || []);
    for (const l of live) if (!list.has(l)) added.push({ key: k, edge: l });
    if (live.size) for (const l of list) if (!live.has(l)) gone.push({ key: k, edge: l });
  }
  return {
    unsanctioned: edges.filter((e) => !Object.hasOwn(sanctions, keyOf(e))),
    stale: Object.keys(sanctions).filter((k) => !found.has(k)),
    added,
    gone,
  };
}

function analyze(graph, { sanctioned = SANCTIONED_UPWARD, pluginSanctioned = SANCTIONED_PLUGIN_REACH, entrySanctioned = SANCTIONED_PLUGIN_ENTRY, requires, hostApi, hostApiCeiling, coreSingleConsumerCeiling, computedListed } = {}) {
  if (!requires || !hostApi) {
    const m = pluginManifests();
    requires ??= m.requires;
    // The ratchet holds the live manifests; a synthetic graph passes its own hostApi and ceiling.
    if (!hostApi) {
      hostApiCeiling ??= HOST_API_CEILING;
      coreSingleConsumerCeiling ??= CORE_SINGLE_CONSUMER_CEILING;
    }
    hostApi ??= m.hostApi;
  }
  const { edges, files } = edgesOf(graph);
  const parts = new Map();
  const get = (p) => parts.get(p.name) || parts.set(p.name, { ...p, files: 0, lines: 0, internal: 0, out: new Map(), inc: new Set() }).get(p.name);
  for (const [file, p] of files) {
    // A built bundle stands for the code it was built from; its size is not ours to count twice.
    const row = get(p);
    if (p.name === 'site/bundles' || /\/dist\//.test(file)) continue;
    row.files += 1;
    row.lines += countLines(file);
  }
  for (const e of edges) {
    if (/\/dist\//.test(e.from)) continue;
    const row = get(e.a);
    get(e.b);
    if (e.a.name === e.b.name) row.internal += 1;
    else {
      row.out.set(e.b.name, (row.out.get(e.b.name) || 0) + 1);
      parts.get(e.b.name).inc.add(e.a.name);
    }
  }

  const ruled = edges.filter((e) => e.a.name !== e.b.name && !isSeam(e.from) && !isSeam(e.to) && !/\/dist\//.test(e.from));
  const adj = new Map();
  for (const e of ruled) (adj.get(e.a.name) || adj.set(e.a.name, new Set()).get(e.a.name)).add(e.b.name);
  const loops = tarjan([...parts.keys()], adj).map((members) => ({
    members,
    // The imports inside the loop that point UP a layer (or across, inside one layer): the ones to cut.
    cut: ruled.filter((e) => members.includes(e.a.name) && members.includes(e.b.name) && e.a.layer <= e.b.layer).map((e) => `${e.from} -> ${e.to}`),
  }));

  const upward = ruled.filter((e) => e.b.layer > e.a.layer);
  const sanctionKey = (e) => `${e.a.name} -> ${e.b.name}`;
  const unsanctioned = upward.filter((e) => !Object.hasOwn(sanctioned, sanctionKey(e)));
  const usedSanctions = new Set(upward.map(sanctionKey));
  const staleSanctions = Object.keys(sanctioned).filter((k) => !usedSanctions.has(k));

  const reachKey = (e) => `${e.a.name} -> ${e.b.name}`;
  // A workspace library (`@laticent/segno`, …) publishes on its own: a plugin on npm would depend on it
  // from npm, as it would on any package, so reaching it is not reaching past the kit.
  const declared = (e) => e.b.plugin && !!requires.get(e.a.name)?.has(e.b.name);
  const pluginReach = edges.filter((e) => e.a.plugin && e.a.name !== e.b.name && !e.b.library && !declared(e));
  const reach = listed(pluginReach, pluginSanctioned, reachKey);
  // A host tool importing a file the plugin lists in `hostApi` (the bridge, see pluginManifests). Host
  // tools sit on HOST_TOOL_LAYER or above: the linter, the exports, the CLI, the site. The engine (layer
  // 5) renders every plugin through tables and services, so it asks for a service like code below it.
  const viaHostApi = (e) => !e.a.plugin && e.b.plugin && e.a.layer >= HOST_TOOL_LAYER && !!hostApi.get(e.b.name)?.has(e.to);
  const pluginInAll = edges.filter((e) => e.b.plugin && e.a.name !== e.b.name && !isSeam(e.from) && e.a.name !== 'tools' && !declared(e) && !viaHostApi(e));
  const entry = listed(pluginInAll, entrySanctioned, reachKey);
  // A listed file nothing outside imports is stale: the list only shrinks, so the entry goes.
  const hostApiUsed = new Set(edges.filter(viaHostApi).map((e) => e.to));
  const staleHostApi = [...hostApi.values()].flatMap((set) => [...set]).filter((f) => !hostApiUsed.has(f)).sort();
  // "Only shrinks", held by a ratchet like the route budget's: more entries than HOST_API_CEILING fail,
  // and so do fewer, until the ceiling is lowered to match, so a removed entry cannot quietly come back.
  const hostApiCount = [...hostApi.values()].reduce((n, set) => n + set.size, 0);

  const inside = insideParts(edges, files);

  const rows = [...parts.values()]
    .filter((p) => p.files > 0)
    .map((p) => {
      const ce = p.out.size;
      const ca = p.inc.size;
      const outEdges = [...p.out.values()].reduce((s, n) => s + n, 0);
      return {
        part: p.name,
        layer: p.layer,
        files: p.files,
        lines: p.lines,
        Ca: ca,
        Ce: ce,
        I: ce + ca ? +(ce / (ce + ca)).toFixed(2) : 0,
        cohesion: p.internal + outEdges ? +(p.internal / (p.internal + outEdges)).toFixed(2) : 1,
      };
    })
    .sort((a, b) => a.layer - b.layer || a.part.localeCompare(b.part));

  return {
    rows,
    loops,
    upward: unsanctioned.map((e) => `${e.from} (${e.a.name}, layer ${e.a.layer}) -> ${e.to} (${e.b.name}, layer ${e.b.layer})`),
    staleSanctions: [...staleSanctions, ...reach.stale.map((k) => `${k} (SANCTIONED_PLUGIN_REACH)`), ...entry.stale.map((k) => `${k} (SANCTIONED_PLUGIN_ENTRY)`)],
    sanctionAdded: [...reach.added, ...entry.added],
    sanctionGone: [...reach.gone, ...entry.gone],
    unread: graph.unread || [],
    // A relative import that resolves to nothing: a file that moved and an importer that did not.
    // A path into node_modules is a dependency question, not a structure one (and is absent where a
    // CI job skips that install), so it is not counted.
    unresolved: graph.modules.flatMap((m) =>
      partOf(m.source) && !/\/dist\//.test(m.source)
        ? m.dependencies.filter((d) => d.couldNotResolve && /^(\.{1,2}|@)\//.test(d.module || '') && !d.module.includes('node_modules') && !rootRelative(d.module)).map((d) => `${m.source} -> ${d.module}`)
        : [],
    ),
    inside,
    pluginOut: reach.unsanctioned.map((e) => `${e.from} -> ${e.to}`),
    pluginIn: entry.unsanctioned.map((e) => `${e.from} -> ${e.to}`),
    staleHostApi,
    hostApiCount,
    hostApiCeiling,
    excludedImports: graph.excludedImports || [],
    computedImports: graph.computedImports || null,
    computedListed: computedListed ?? COMPUTED_LISTED,
    coreSingleConsumer: inside['lib/core']?.singleConsumer.length ?? 0,
    coreSingleConsumerCeiling,
    // `require('@laticent/lattice')` from inside the repo is Node's self-reference: it loads the engine
    // (package.json `exports`), but dependency-cruiser cannot resolve it, so the edge is invisible and
    // core could reach the engine unseen (the red team, #2997). Inside the repo, import by path.
    selfImports: graph.modules.flatMap((m) =>
      partOf(m.source) ? m.dependencies.filter((d) => d.module === SELF_NAME || String(d.module || '').startsWith(`${SELF_NAME}/`)).map((d) => `${m.source} -> ${d.module}`) : [],
    ),
    unmapped: graph.modules.filter((m) => !m.coreModule && !m.couldNotResolve && !/node_modules/.test(m.source) && !partOf(m.source)).map((m) => m.source),
  };
}

/**
 * Inside each large part (50+ files): how its files connect. Cross-part cohesion cannot see a folder
 * of unrelated files, since a low layer imports little outside itself whatever it holds; these two
 * numbers can. ISLANDS are groups of files with no import between them, and SINGLE-CONSUMER files
 * are imported by no file in their own part and by exactly one other part: each is a candidate to
 * move beside its one user rather than sit in a shared layer. Reported, never gated.
 */
function insideParts(edges, files) {
  const byPart = new Map();
  for (const [file, p] of files) {
    if (/\/dist\//.test(file) || p.name === 'site/bundles') continue;
    (byPart.get(p.name) || byPart.set(p.name, []).get(p.name)).push(file);
  }
  const out = {};
  for (const [name, members] of byPart) {
    if (members.length < 50) continue;
    const set = new Set(members);
    const adj = new Map(members.map((f) => [f, new Set()]));
    const importers = new Map(members.map((f) => [f, { inside: 0, parts: new Set(), from: new Set() }]));
    for (const e of edges) {
      if (!set.has(e.to)) continue;
      if (set.has(e.from)) {
        adj.get(e.from).add(e.to);
        adj.get(e.to).add(e.from);
        importers.get(e.to).inside += 1;
      } else if (e.a.name !== name) {
        importers.get(e.to).parts.add(e.a.name);
        importers.get(e.to).from.add(e.from);
      }
    }
    const seen = new Set();
    const sizes = [];
    for (const f of members) {
      if (seen.has(f)) continue;
      let n = 0;
      const stack = [f];
      seen.add(f);
      while (stack.length) {
        const v = stack.pop();
        n += 1;
        for (const w of adj.get(v)) {
          if (seen.has(w)) continue;
          seen.add(w);
          stack.push(w);
        }
      }
      sizes.push(n);
    }
    sizes.sort((x, y) => y - x);
    // A grammar the grammar compiler reads, and nothing outside tools/ imports, is a build input, not runtime
    // code parked in core: the compiler writes its parser beside it, and core's own reader imports that
    // (GRAMMAR_COMPILER above). A benchmark in tools/ that also reads it (the parser bake-off) does not change that.
    const buildInput = (f) => importers.get(f).from.has(GRAMMAR_COMPILER) && [...importers.get(f).parts].every((x) => x === 'tools');
    const singleConsumer = members
      .filter((f) => importers.get(f).inside === 0 && importers.get(f).parts.size === 1 && !buildInput(f))
      .map((f) => `${f} <- ${[...importers.get(f).parts][0]}`)
      .sort();
    out[name] = { files: members.length, islands: sizes.length, largestIsland: sizes[0], isolated: sizes.filter((n) => n === 1).length, singleConsumer };
  }
  return out;
}

/** Everything --check fails on, as one message per problem; [] when the structure holds. */
// An unresolved import into a file the build makes and git never saves (a `*.generated.*` path .gitignore covers: the
// site's docs/src/playground bundles, and lib/'s dagre, callout-browser and picture-callouts-page bundles) is a checkout
// that has not been built since the file was added, not a moved file. It still fails, and says what to do: a vague
// "moved or misspelled" sent a session chasing an import path that was right (owner, 2026-12-12, command center event
// ca3ab2e7). A committed generated file (lib/core/axis-catalog.generated.js) keeps the old message: if it is missing,
// it moved. `u` is `importer -> specifier`, the specifier relative to the importer or `@/` (docs/src/). git runs only
// here, on a check that is already failing; without git the old message stands.
const gitIgnores = (file) => spawnSync('git', ['check-ignore', '-q', file], { cwd: ROOT }).status === 0;
// `ignored` is the .gitignore test, passed in by the unit test so it runs on the code alone, not on the machine's git.
// git ignores any name in an ignored folder, a misspelled one too, so the message names that case as well.
function unresolvedProblem(u, ignored = gitIgnores) {
  const [from, spec] = u.split(' -> ');
  const target = spec?.startsWith('@/') ? path.posix.join('docs/src', spec.slice(2)) : spec ? path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)) : '';
  if (/\.generated\./.test(target) && ignored(target))
    return `import resolves to a file the build creates, and this checkout has not built it yet: ${u}\n      run \`npm run build\`, then push again; if the build does not create it, the import is misspelled`;
  return `import resolves to no file (moved or misspelled): ${u}`;
}

function structureProblems(result) {
  const problems = [];
  for (const l of result.loops) problems.push(`part loop: ${l.members.join(' <-> ')}${l.cut.length ? `\n      cut one of:\n        ${l.cut.join('\n        ')}` : ''}`);
  for (const u of result.upward) problems.push(`upward import: ${u}`);
  for (const s of result.staleSanctions) problems.push(`stale sanction (no import matches it any more): ${s}`);
  for (const e of result.pluginOut) problems.push(`plugin reaches outside its folder (take it through ctx, a service or a workspace library): ${e}`);
  for (const d of result.sanctionAdded || []) problems.push(`a new import under a sanctioned pair (${d.key}), not in tools/structure.sanctioned.json; take it through ctx, a service or a workspace library instead: ${d.edge}`);
  for (const d of result.sanctionGone || []) problems.push(`a sanctioned import is gone; remove its line (\`node tools/structure.js --prune-sanctions\`), so it cannot come back: ${d.edge}`);
  for (const e of result.pluginIn) problems.push(`code imports a plugin's folder directly (use the registry or a service): ${e}`);
  for (const f of result.staleHostApi || []) problems.push(`stale hostApi entry (nothing outside the plugin imports it, or the file is gone; remove it from the manifest): ${f}`);
  if (result.hostApiCeiling != null && result.hostApiCount > result.hostApiCeiling) problems.push(`hostApi grew: the manifests list ${result.hostApiCount} files, over HOST_API_CEILING (${result.hostApiCeiling}); the bridge only shrinks, so read the plugin through a service or its manifest instead`);
  if (result.hostApiCeiling != null && result.hostApiCount < result.hostApiCeiling) problems.push(`hostApi shrank to ${result.hostApiCount} files: lower HOST_API_CEILING in tools/structure.js from ${result.hostApiCeiling} to ${result.hostApiCount}, so it cannot grow back`);
  if (result.coreSingleConsumerCeiling != null && result.coreSingleConsumer > result.coreSingleConsumerCeiling) problems.push(`lib/core grew a single-consumer file: ${result.coreSingleConsumer} files there serve exactly one other part, over CORE_SINGLE_CONSUMER_CEILING (${result.coreSingleConsumerCeiling}); keep a file beside its one user, and move it down when a second part needs it (\`npm run structure\` lists them)`);
  if (result.coreSingleConsumerCeiling != null && result.coreSingleConsumer < result.coreSingleConsumerCeiling) problems.push(`lib/core has fewer single-consumer files (${result.coreSingleConsumer}): lower CORE_SINGLE_CONSUMER_CEILING in tools/structure.js from ${result.coreSingleConsumerCeiling} to ${result.coreSingleConsumer}, so they cannot come back`);
  if (result.computedImports) {
    const listed = result.computedListed || {};
    for (const [file, n] of Object.entries(result.computedImports)) {
      const want = listed[file]?.count ?? 0;
      if (n > want) problems.push(`a computed require/import the gate cannot follow (${n} in the file, ${want} listed); use a string literal, or list it with its reason in tools/structure.computed-imports.json: ${file}`);
      else if (n < want) problems.push(`fewer computed imports than listed (${n}, listed ${want}); lower its count in tools/structure.computed-imports.json: ${file}`);
    }
    for (const file of Object.keys(listed)) if (!result.computedImports[file]) problems.push(`stale entry in tools/structure.computed-imports.json (no computed import left): ${file}`);
  }
  for (const e of result.selfImports || []) problems.push(`imports the repository by its package name, which the gate cannot follow; import it by path: ${e}`);
  for (const e of result.excludedImports || []) problems.push(`imports a file the gate does not read (tests, examples and other excluded trees hide their edges; only tools/ may): ${e}`);
  for (const f of result.unmapped) problems.push(`file belongs to no part (add it to PARTS in tools/structure.js): ${f}`);
  for (const u of result.unresolved || []) problems.push(unresolvedProblem(u));
  for (const f of result.unread) problems.push(`dependency-cruiser read no imports from a file that has some (a parse error hides its edges): ${f}`);
  return problems;
}

function printTable(result) {
  const pad = (s, n) => String(s).padStart(n);
  console.log(`${'part'.padEnd(26)}${pad('layer', 6)}${pad('files', 6)}${pad('lines', 8)}${pad('Ca', 4)}${pad('Ce', 4)}${pad('I', 6)}${pad('cohesion', 9)}`);
  for (const r of result.rows) {
    console.log(`${r.part.padEnd(26)}${pad(r.layer, 6)}${pad(r.files, 6)}${pad(r.lines, 8)}${pad(r.Ca, 4)}${pad(r.Ce, 4)}${pad(r.I.toFixed(2), 6)}${pad(r.cohesion.toFixed(2), 9)}`);
  }
}

module.exports = { unresolvedProblem, PARTS, SANCTIONED_UPWARD, SANCTIONED_PLUGIN_REACH, SANCTIONED_PLUGIN_ENTRY, HOST_TOOL_LAYER, HOST_API_CEILING, CORE_SINGLE_CONSUMER_CEILING, pluginManifests, pluginRequires, partOf, isSeam, analyze, structureProblems, cruise, astroModules, unreadModules };

if (require.main === module) {
  const args = new Set(process.argv.slice(2));
  const result = analyze(cruise());
  if (args.has('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else if (args.has('--prune-sanctions')) {
    // Removes listed imports that no longer exist. Never adds one: a new sanctioned import is a hand edit.
    const gone = new Set((result.sanctionGone || []).map((d) => d.edge));
    const file = JSON.parse(fs.readFileSync(SANCTIONED_EDGES_FILE, 'utf8'));
    for (const k of Object.keys(file.edges)) file.edges[k] = file.edges[k].filter((l) => !gone.has(l));
    fs.writeFileSync(SANCTIONED_EDGES_FILE, `${JSON.stringify(file, null, 2)}\n`);
    console.log(`pruned ${gone.size} import(s) from ${path.relative(ROOT, SANCTIONED_EDGES_FILE)}`);
  } else if (args.has('--bless')) {
    const snapshot = {
      note: 'Per-part size and shape, from `node tools/structure.js --bless`. A record, not a gate: build:check fails on loops, upward imports and plugin-boundary breaks only. engineering/decisions/2026-10-11-codebase-structure.md.',
      parts: result.rows,
      inside: Object.fromEntries(Object.entries(result.inside).map(([k, v]) => [k, { files: v.files, islands: v.islands, largestIsland: v.largestIsland, isolated: v.isolated, singleConsumer: v.singleConsumer.length }])),
    };
    fs.writeFileSync(SNAPSHOT, `${JSON.stringify(snapshot, null, 2)}\n`);
    console.log(`wrote ${path.relative(ROOT, SNAPSHOT)}`);
  } else {
    const problems = structureProblems(result);
    if (!args.has('--check')) {
      printTable(result);
      console.log('\ninside the large parts (islands = file groups with no import between them):');
      for (const [name, x] of Object.entries(result.inside)) {
        console.log(`  ${name.padEnd(18)} ${x.files} files, ${x.islands} islands (largest ${x.largestIsland}, ${x.isolated} isolated), ${x.singleConsumer.length} single-consumer files`);
      }
    }
    if (problems.length) {
      console.error(`\nstructure: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
      if (args.has('--check')) process.exit(1);
    } else console.log(args.has('--check') ? 'structure: no part loops, no upward imports, plugin boundary holds' : '\nno part loops, no upward imports, plugin boundary holds');
  }
}
