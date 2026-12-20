/**
 * The Lattice adapter for `tools/style-needs.js`: the two things the generic core is handed.
 *
 *  - `RUNTIME_TOKENS`: classes and attributes that script adds after a document is scanned (the
 *    player prune's own keep-lists, solved once: HARD RULE #15, plus the two the checker found that
 *    no list named: the code-copy `data-copied` flag and the fluid view switch).
 *  - `buildLatticeIndex`: the index over `dist/styles/` (unminified: the selectors are the same as in
 *    `dist/styles-min/`, and the minified copy has the same ids in the same order), in the shape the
 *    docs Playground's loader fetches (`docs/scripts/sync-playground-assets.mjs` stages it).
 *
 * Shared by `tools/style-needs-audit.mjs` and the docs sync, so the audited index and the shipped
 * index are one function's output.
 */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { buildIndex } = require('./style-needs.js');
const { PLAYER_PRUNE_SAFELIST, GUIDE_PRUNE_SAFELIST } = require('../lib/export/player-prune.js');

const ROOT = path.resolve(__dirname, '..');

function runtimeTokens() {
  const runtime = { c: [], a: ['data-copied', 'data-lattice-view'] };
  for (const sel of [...PLAYER_PRUNE_SAFELIST, ...GUIDE_PRUNE_SAFELIST]) {
    const m = sel.match(/^\.([\w-]+)$/) || sel.match(/^\[([\w-]+)\]$/);
    if (!m) throw new Error(`style-needs-lattice: cannot read runtime token ${sel}`);
    (sel.startsWith('.') ? runtime.c : runtime.a).push(m[1]);
  }
  runtime.c.push('lat-guide-dim');
  // Classes a third-party library builds in the browser, after any scan of the HTML could see them: function-plot's
  // SVG (found on plugin-system-phase-b.md in WebKit: `.functionplot .function-plot` rules were dropped).
  // Mermaid's internals are deliberately NOT listed: generic names (`node`, `edge`) pulled the whole sheet in, and the
  // gate is clean on every Mermaid deck without them.
  runtime.c.push('function-plot', 'domain', 'tick', 'line-0', 'line-1', 'line-2', 'line-3', 'line-4', 'line-5');
  return runtime;
}
const RUNTIME_TOKENS = runtimeTokens();

/**
 * Every class and attribute the shipped runtime and the Playground host WRITE into a slide after it is
 * scanned, found in their source, kept only when a module's selectors key on the name (so the list stays
 * bounded by what could matter). A hand-kept list missed `.overflow`, which the runtime toggles on a slide
 * that overflows and which draws the author's red outline (found by the inversion review, 2026-10-19), and
 * listed ~20 more that happened to sit in always-loaded modules. Reading the source makes the list a
 * property of the code that writes the tokens. It is a regex over `classList.add/toggle`, `setAttribute`
 * and `dataset.x =` calls, so a token built at run time from a variable is invisible to it: the live-frame
 * comparison (docs/e2e/playground-style-loader.spec.ts) is the check on that.
 */
function derivedRuntimeTokens(index, root = ROOT) {
  const vocab = { c: new Set(), a: new Set() };
  for (const m of index) {
    for (const alt of m.alts) {
      for (const x of alt[0]) vocab.c.add(x);
      for (const x of alt[1]) vocab.a.add(x);
    }
  }
  const files = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) {
        if (f.name !== 'node_modules' && f.name !== 'dist') walk(p);
      } else if (/\.(m?js|ts|tsx)$/.test(f.name) && !/\.(test|generated)\./.test(f.name)) files.push(p);
    }
  };
  for (const d of ['lib/runtime', 'docs/src/playground', 'docs/src/components/playground', 'docs/src/lib/anima']) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d));
  const c = new Set();
  const a = new Set();
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/classList\.(?:add|toggle|replace)\(\s*['"]([\w-]+)['"]/g)) c.add(m[1].toLowerCase());
    for (const m of text.matchAll(/(?:setAttribute|toggleAttribute)\(\s*['"]([\w-]+)['"]/g)) a.add(m[1].toLowerCase());
    for (const m of text.matchAll(/\.dataset\.(\w+)\s*=/g)) a.add(`data-${m[1].replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)}`);
  }
  // The host's own transforms of the HTML between the engine and the frame write ATTRIBUTES through string
  // rewrites and template literals, which the call patterns above cannot see: the rough-ink layer
  // (`svg[data-lattice-rough-ink]`) and the blocked-web-image placeholder (`data-lattice-web-src`). Only
  // `data-lattice-*` names are read from those files, because a broader read (every word) made the average
  // deck "need" 720 KB of the 936 KB sheet and gave the loader nothing to save. The CLASSES the structural split
  // adds (`lat-split-cover`, ...) are not listed at all: the loader scans the HTML after the split, so they are
  // in the document it reads.
  const coreDir = path.join(root, 'lib/core');
  if (fs.existsSync(coreDir)) {
    for (const f of fs.readdirSync(coreDir)) {
      if (!/(split|rough-ink|remote-ref|surface-registers)[\w.-]*\.(m?js)$/.test(f) || /\.test\./.test(f)) continue;
      for (const m of fs.readFileSync(path.join(coreDir, f), 'utf8').matchAll(/data-lattice-[a-z0-9]+(?:-[a-z0-9]+)*/g)) a.add(m[0]);
    }
  }
  // The DOM adapters the runtime applies (`applyToDom`) build markup from HTML strings, not from classList calls:
  // the progress rail (`<div class="tile-progress">`), the masthead bay, the code-copy button, the overflow tab.
  // The structural split can rebuild a slide without the rails the engine put in it, and the runtime puts them
  // back, so a scan of the HTML never sees them (found on dark-canvas-ownership.md in WebKit: the progress rail
  // lost its rules). Read the `class="..."` literals of the lib/core and lib/forms files the runtime requires.
  const rtFile = path.join(root, 'lib/runtime/index.js');
  if (fs.existsSync(rtFile)) {
    const rtDir = path.dirname(rtFile);
    for (const m of fs.readFileSync(rtFile, 'utf8').matchAll(/require\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g)) {
      const base = path.resolve(rtDir, m[1]);
      const file = [base, `${base}.js`, `${base}.mjs`].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      const rel = file ? path.relative(root, file) : '';
      if (!file || !/^lib\/(core|forms)\//.test(rel) || /\.test\./.test(rel)) continue;
      // Comments are not markup: a comment quoting `<section class="image">` once put the whole image module on every deck's floor.
      const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`\\])\/\/[^\n]*/gm, '$1');
      for (const q of text.matchAll(/class=\\?["']([^"'<>$]*?)\\?["']/g)) for (const w of q[1].split(/\s+/)) if (w) c.add(w.toLowerCase());
      // A marker class kept in a constant (`const MARKER = 'tile-watermark'`) and written with it.
      for (const q of text.matchAll(/\b(?:MARKER|[A-Z][A-Z_]*_CLASS)\s*=\s*['"]([\w-]+)['"]/g)) c.add(q[1].toLowerCase());
      for (const q of text.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) for (const w of q[1].split(/\s+/)) if (w) c.add(w.toLowerCase());
    }
  }
  // Bleed ink (lib/core/bleed-ink.mjs, run by the runtime's bleed-ink transformer) writes a color-mode class it computes
  // from the photo, a returned string the call patterns above cannot see: `bleed-auto-ink.md` lost `section.color-light`'s
  // `color-scheme` in the live frame (the loader gate, 2026-12-01). Asked of the module itself, for both inks.
  const bleedInk = path.join(root, 'lib/core/bleed-ink.mjs');
  if (fs.existsSync(bleedInk)) {
    const { modeForInk } = require(bleedInk);
    for (const ink of ['light', 'dark']) c.add(modeForInk(ink));
  }
  return { c: [...c].filter((x) => vocab.c.has(x)).sort(), a: [...a].filter((x) => vocab.a.has(x)).sort() };
}

/**
 * Every custom property SCRIPT reads after the scan, found in the source. `tools/style-needs.js` keys a rule that declares
 * only custom properties on the properties' readers as well as its selector; a reader in script is invisible to the CSS, so
 * a rule declaring one of these stays keyed on its selector alone. Three sources:
 *  - `getPropertyValue('--x')` anywhere in lib/ and docs/src outside vendor code (a template literal `--cat-${i}` yields the
 *    prefix `--cat-`): script that reads a computed token, wherever it runs;
 *  - `var(--x)` in the code that writes into a slide AFTER the scan: lib/runtime and the Playground host, the directories
 *    `derivedRuntimeTokens` reads. Engine and kernel code is not read: its markup is the HTML the loader scans, and the scan
 *    reads `var()` in every attribute (`fill="var(--x)"`), so its reads are the document's own. A runtime redraw re-runs a
 *    kernel the engine already ran, so it writes the names the scan saw;
 *  - the palette tokens the Mermaid hydrator reads by name (`'--' + name`), from the theme map's own list.
 * Like `derivedRuntimeTokens`, a regex: a name built any other way is invisible to it, and the live-frame comparison
 * (docs/e2e/playground-style-loader.spec.ts) is the check on that.
 *
 * @returns {string[]} names, and prefixes ending in `-`, sorted
 */
function runtimeReadProps(root = ROOT) {
  const out = new Set();
  // `generated`: skipped in lib/ (bundles of code read here from source), read in the Playground host, whose generated copies
  // (`player-core.generated.js`, ...) are code that writes into the frame.
  const walk = (dir, re, generated) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) {
        if (!['node_modules', 'dist', 'vendor'].includes(f.name)) walk(p, re, generated);
      } else if (/\.(m?js|cjs|ts|tsx)$/.test(f.name) && !/\.test\./.test(f.name) && (generated || !/\.generated\./.test(f.name))) {
        for (const m of fs.readFileSync(p, 'utf8').matchAll(re)) out.add(m[1].toLowerCase());
      }
    }
  };
  const READ = /getPropertyValue\(\s*['"`](--[\w-]+)/g;
  const READ_OR_WRITE = /(?:getPropertyValue\(\s*['"`]|var\(\s*)(--[\w-]+)/g;
  for (const d of ['lib', 'docs/src']) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d), READ);
  for (const d of ['lib/runtime', 'docs/src/playground', 'docs/src/components/playground', 'docs/src/lib/anima']) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d), READ_OR_WRITE, true);
  const { diagramThemeTokens } = require(path.join(root, 'lib/plugins/mermaid/shared/mermaid-theme-map.js'));
  for (const name of diagramThemeTokens()) out.add(`--${name}`.toLowerCase());
  return [...out].sort();
}

/**
 * What each class word IMPLIES: the modules (beyond the start-up floor) the engine's HTML needs when a deck uses that word.
 * Reading a deck's Markdown finds a component's class (`kpi`) but not what the engine builds from it (a chart family's
 * `.fc-*` markup, a pill from inline code), so the guess misses those modules and the loader renders twice. Each component's
 * own exemplar slides (the gallery plan: its sample and every variant) are rendered once, here, and every class word on a slide
 * gets the modules that slide needs; a word seen on several slides keeps the INTERSECTION, so a word that rides along with
 * another does not inherit that word's modules. Shipped in the index as `implies` (`word -> module indexes`).
 *
 * @param {{index: object[], modules: {id: string}[], floor: number[]}} built  a `buildLatticeIndex` result
 * @returns {Promise<Record<string, number[]>>}
 */
async function impliesFor(built, root = ROOT) {
  const { JSDOM } = require('jsdom');
  const latticeEngine = require(path.join(root, 'lib/engine'));
  const { loadAll } = require(path.join(root, 'lib/components'));
  const { galleryPlan } = require(path.join(root, 'tools/build-component-docs.js'));
  const { neededModules, scanDocument } = await import(pathToFileURL(path.join(root, 'lib/core/style-needs-scan.mjs')).href);
  const { scanMarkdown } = await import(pathToFileURL(path.join(root, 'lib/core/style-markdown-scan.mjs')).href);
  const engine = latticeEngine.createEngine({});
  engine.addThemes([
    { name: 'lattice', css: fs.readFileSync(path.join(root, 'dist/lattice-min.css'), 'utf8') },
    { name: 'indaco', css: fs.readFileSync(path.join(root, 'dist/palettes-min/indaco-min.css'), 'utf8') },
  ]);
  const floor = new Set(built.floor);
  built.index.forEach((m, i) => {
    if (m.always) floor.add(i);
  });
  for (const i of floor) for (const j of built.index[i].requires) floor.add(j);
  const runtime = runtimeTokensFor(built.index, root);
  const byWord = new Map();
  for (const m of loadAll()) {
    for (const slide of galleryPlan(m)) {
      if (slide.kind === 'title') continue;
      let html;
      try {
        html = engine.render(slide.md, 'indaco').html;
      } catch {
        continue;
      }
      const flags = neededModules(built.index, scanDocument(new JSDOM(html).window.document.documentElement), undefined, runtime);
      const ids = new Set(flags.flatMap((f, i) => (f && !floor.has(i) ? [i] : [])));
      for (const w of scanMarkdown(slide.md).c) {
        const prev = byWord.get(w);
        byWord.set(w, prev ? new Set([...prev].filter((i) => ids.has(i))) : ids);
      }
    }
  }
  const out = {};
  for (const [w, ids] of byWord) if (ids.size) out[w] = [...ids].sort((a, b) => a - b);
  return out;
}

/** The static player-prune list plus what the runtime and host source write, for one index. */
function runtimeTokensFor(index, root = ROOT) {
  const derived = derivedRuntimeTokens(index, root);
  return { c: [...new Set([...RUNTIME_TOKENS.c, ...derived.c])].sort(), a: [...new Set([...RUNTIME_TOKENS.a, ...derived.a])].sort() };
}

/** `dist/styles/manifest.json` with each module's text read in. */
function readModules(root = ROOT) {
  const dir = path.join(root, 'dist/styles');
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('dist/styles/ is missing; run `npm run css:build` first');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  return manifest.modules.map((m) => ({ ...m, text: fs.readFileSync(path.join(dir, m.file), 'utf8') }));
}

/**
 * The index a browser loader fetches. `floor` lists the module indexes (besides the always-needed ones) to
 * load at start. `modules[i]` and `index[i]` describe the same module, in
 * `lattice.css` order; `file` is a name under `dist/styles-min/`. `verified` adds the selector text
 * behind each alternative so the loader can ask the document (about 2.4x the bytes, fewer modules).
 */
function buildLatticeIndex({ verified = true, root = ROOT, commonList } = {}) {
  const modules = readModules(root);
  const index = buildIndex(modules, { selectors: verified, readProps: runtimeReadProps(root) });
  const min = JSON.parse(fs.readFileSync(path.join(root, 'dist/styles-min/manifest.json'), 'utf8'));
  if (min.modules.length !== modules.length || min.modules.some((m, i) => m.id !== modules[i].id)) {
    throw new Error('style-needs-lattice: dist/styles and dist/styles-min list different modules; run `npm run css:build`');
  }
  // The modules most decks need, loaded with the always-needed ones at start (tools/style-needs-common.js).
  // An optimization only: an id this build does not have is skipped, and a missing file means no floor.
  let common = [];
  try {
    const list = commonList || JSON.parse(fs.readFileSync(path.join(__dirname, 'style-needs-common.json'), 'utf8'));
    // An id counts only when this build's module has the CSS that was measured (see unknownIds in style-needs-common.js).
    common = list.ids.filter((id) => {
      const have = modules.find((m) => m.id === id);
      return have && (!list.sha?.[id] || list.sha[id] === have.sha256);
    });
  } catch {
    /* no committed list: the floor is the always-needed modules alone */
  }
  const floor = min.modules.flatMap((m, i) => (common.includes(m.id) ? [i] : []));
  return {
    version: 1,
    verified,
    floor,
    runtime: runtimeTokensFor(index, root),
    modules: min.modules.map((m) => ({ id: m.id, file: m.file, bytes: m.bytes })),
    index,
  };
}

module.exports = {
  impliesFor, RUNTIME_TOKENS, runtimeTokensFor, derivedRuntimeTokens, runtimeReadProps, readModules, buildLatticeIndex };
