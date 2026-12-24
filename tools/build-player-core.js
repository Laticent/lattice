#!/usr/bin/env node
/**
 * Bundle the pure HTML-player assembly core for the browser.
 *
 *   lib/export/player-core.mjs  (+ lib/core/lattice-doc.js,
 *     lib/core/present-transport.mjs, lib/transformers/prose-projection.mjs)
 *     →  docs/src/playground/player-core.generated.js   (ESM, named exports)
 *
 * WHY a bundle: `player-core.mjs` imports `buildEnvelope` from the CJS
 * `lib/core/lattice-doc.js` and dynamic-imports `present-transport.mjs` +
 * `prose-projection.mjs`. Vite's dev server doesn't transform CJS `require` in
 * arbitrary source, so esbuild resolves the whole graph into one browser ESM
 * module the Studio's "Download as webpage" export imports. Same packaging step
 * as tools/build-theme-core.js — the assembly LOGIC has exactly one source
 * (lib/export/player-core.mjs, shared byte-identically with the CLI adapter);
 * this only makes it reachable from the browser.
 *
 * Flags:
 *   --check    Build to a temp buffer and diff against the committed file.
 *              Exits 1 on drift (the freshness gate).
 *   --silent   Suppress the success log line.
 */

const esbuild = require('esbuild');
const { lastraClosure } = require('./lib/lastra-closure.js');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'lib', 'export');
const OUT_FILE = path.join(ROOT, 'docs', 'src', 'playground', 'player-core.generated.js');

const argv = process.argv.slice(2);
const check = argv.includes('--check');
const silent = argv.includes('--silent') || check;

// player-core.mjs is already ESM with named exports, so re-export them directly.
// esbuild's bundler pulls in the CJS lattice-doc and the two dynamically-imported
// ESM deps (present-transport, prose-projection) — all pure — into one module.
// prose-projection's projectDeckTo{Prose,Speech} are ALSO named-exported at the top
// level (they were already bundled, only reachable internally via buildArticle) so
// the browser can run the same DOM speech projection live — the Studio Present
// read-aloud path, not just the CLI export (2026-07-11-manifest-speech-contract).
// The export document's scaffold, the deck's own `style:` CSS and the texture defs are exported
// for the Studio's Webpage export, which builds its document from the CLI's own functions
// (decisions/2026-10-16-player-as-library-audit.md §11.9).
const ENTRY_CONTENTS = `
export {
  assemblePlayer, playerCss, playerJs, buildArticle, minifyCss, escapeText, escapeAttr, rehostContainerCss,
} from './player-core.mjs';
export { projectDeckToProse, projectDeckToScript, projectDeckToSpeech } from '../transformers/prose-projection.mjs';
export { exportDeckStyleText } from './export-scaffold.js';
export { exportGlobalCss } from './author-css.js';
export { texturePatternDefs, texturePrefixesReferencedIn } from '../core/accessibility-textures.js';
export { PLAYER_VERSION } from './player-version.js';
// A plugin's stylesheet made self-contained (the math plugin's KaTeX sheet today), under names that say what it does.
export { katexFontFiles as sheetFontFiles, inlineKatexFonts as inlineSheetFonts, splitKatexSheet as splitSheet } from './katex-inline.js';
export { parseFrontMatter } from '../engine/directives.js';
// The engine's version, which the CLI reads from package.json and the browser cannot: the record's
// \`build\` field (lattice-doc.js), so a Studio export stamps the same engine version a CLI one does.
export const ENGINE_BUILD = ${JSON.stringify(require('../packages/lattice/package.json').version || '')};
`;

const BUILD_OPTIONS = {
  stdin: { contents: ENTRY_CONTENTS, resolveDir: SRC_DIR, loader: 'js', sourcefile: 'player-core.entry.js' },
  bundle: true,
  // Pin the TS config INLINE so esbuild never auto-discovers docs/tsconfig.json — the SAME
  // hazard tools/build-read-along-core.js and tools/lib/build-workspace-lib.js already guard, reached
  // here through a third path: player-core.mjs now imports @laticent/cadenza (for the caption
  // cursor the exported player inlines), so esbuild's tsconfig walk-up from the resolved
  // docs/src/lib/cadenza/dist/index.mjs can reach docs/tsconfig.json, whose
  // `extends: astro/tsconfigs/strict` resolves only where the DOCS workspace is installed.
  //
  // Left unpinned the emitted bytes are environment-dependent, and the failure is remote: CI's
  // lint job runs `npm ci` at the root only, so it emits one `"use strict"` fewer than every
  // developer machine and calls the committed artifact STALE — eighteen bytes, green locally,
  // red on CI, pointing at the wrong file. Nothing in this graph is TypeScript, so there is no
  // tsconfig setting this bundle legitimately needs.
  tsconfigRaw: '{}',
  // The image library as CommonJS, as tools/build-cli.js reads it: it stays inside its own function, so none of its
  // top-level names can make esbuild rename a same-named local elsewhere in this bundle (tools/lib/lastra-closure.js).
  plugins: [lastraClosure()],
  format: 'esm',
  platform: 'browser',
  target: ['chrome109'],
  minify: false, // readable: this is committed source the docs build serves
  legalComments: 'none',
  banner: {
    js: '/* Auto-generated by tools/build-player-core.js — DO NOT EDIT.\n   Source: lib/export/player-core.mjs. Rebuild: npm run player-core:build */',
  },
};

// The kernels the player's CSP-hashed script inlines with `${fn.toString()}`. esbuild reprints
// every function it bundles (tabs become spaces, `undefined` becomes `void 0`, a colliding name
// gains a `2`), so in the bundle each `.toString()` returned a different TEXT from the one Node
// returns from the source module. The player script, and the CSP hash over it, then differed
// between the CLI and the Studio for the same deck: the first host-parity break the
// player-host-parity golden found (engineering/decisions/2026-10-16-player-as-library-audit.md
// §11). So each call is replaced in the bundle with the source text Node itself returns, as a
// string literal, which no later minifier can rename. The list is read from player-core.mjs, so
// a new inlined kernel is covered without an edit here, and the build fails on one it cannot map.
async function verbatimKernels() {
  const src = fs.readFileSync(path.join(SRC_DIR, 'player-core.mjs'), 'utf8');
  const names = [...new Set([...src.matchAll(/\$\{([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)\.toString\(\)\}/g)].map((m) => m[1]))];
  const out = new Map();
  for (const name of names) {
    const [head, tail] = name.split('.');
    let spec;
    if (tail) {
      // `ltt.makeCursor`: a namespace bound by `const ltt = … await import('<spec>')`.
      spec = src.match(new RegExp(`\\b${head}\\s*=[^;\\n]*?await import\\('([^']+)'\\)`))?.[1];
    } else {
      spec = src.match(new RegExp(`const \\{[^}]*\\b${head}\\b[^}]*\\}\\s*=[^;\\n]*?await import\\('([^']+)'\\)`))?.[1];
    }
    if (!spec) throw new Error(`cannot find the module that binds the inlined kernel \`${name}\``);
    const file = spec.startsWith('.') ? path.join(SRC_DIR, spec) : require.resolve(spec, { paths: [SRC_DIR] });
    const mod = await import(pathToFileURL(file).href);
    const fn = mod[tail || head];
    if (typeof fn !== 'function') throw new Error(`\`${name}\` is not a function export of ${spec}`);
    out.set(name, fn.toString());
  }
  return out;
}

// The same reprint reaches a rule carried as TEXT with `${String(ns.fn)}` from a CommonJS module:
// lib/core/link-open.mjs puts content-policy.js `linkHrefKind` into every exported player that way, and the
// bundle printed it as `linkHrefKind2`, without its comments, so the Studio's player differed from the CLI's
// by 216 bytes and its CSP hash (#4352, caught by the merge queue's player-host-parity golden). Each such
// call becomes the source text Node returns, the same fix as above. Only a call through that module's own binding
// (esbuild names it `import_content_policy`) is replaced, so a `${String(x.y)}` elsewhere is never touched, and the
// build fails unless each expected rule was replaced exactly as often as the sources carry it.
const TEXT_KERNELS = [{ file: path.join(ROOT, 'lib', 'core', 'content-policy.js'), binding: 'import_content_policy', rules: { linkHrefKind: 1 } }];
function verbatimTextKernels(text) {
  for (const { file, binding, rules } of TEXT_KERNELS) {
    const mod = require(file);
    for (const [name, want] of Object.entries(rules)) {
      const fn = mod[name];
      if (typeof fn !== 'function') throw new Error(`\`${name}\` is not a function export of ${file}`);
      let got = 0;
      const re = new RegExp(`\\$\\{String\\(${escapeRe(binding)}\\d*(?:\\.default)?\\.${escapeRe(name)}\\)\\}`, 'g');
      text = text.replace(re, () => {
        got++;
        return `\${${JSON.stringify(fn.toString())}}`;
      });
      if (got !== want) throw new Error(`the bundle carries \`${name}\` as text ${got} time(s), expected ${want}; update TEXT_KERNELS`);
    }
  }
  return text;
}

/** Every regular-expression metacharacter, escaped, so a name is matched as written. */
const escapeRe = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

async function build() {
  const result = await esbuild.build({ ...BUILD_OPTIONS, write: false });
  let text = result.outputFiles[0].text;
  for (const [name, source] of await verbatimKernels()) {
    const [head, tail] = name.split('.');
    // esbuild may suffix a bundled binding (`keyAction2`); a namespace keeps its name.
    const re = new RegExp(`\\$\\{${escapeRe(head)}${tail ? '' : '\\d*'}${tail ? `\\.${escapeRe(tail)}` : ''}\\.toString\\(\\)\\}`, 'g');
    const before = text;
    text = text.replace(re, () => `\${${JSON.stringify(source)}}`);
    if (text === before) throw new Error(`the bundle no longer inlines \`${name}\` with .toString(); update verbatimKernels`);
  }
  return verbatimTextKernels(text);
}

async function main() {
  const out = await build();
  if (check) {
    const current = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : '';
    if (current !== out) {
      console.error('[build-player-core] STALE — run `npm run player-core:build` and commit docs/src/playground/player-core.generated.js');
      process.exit(1);
    }
    if (!silent) console.log('[build-player-core] up to date.');
    return;
  }
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, out);
  if (!silent) console.log(`[build-player-core] wrote ${path.relative(ROOT, OUT_FILE)} (${out.length} bytes)`);
}

main().catch((e) => {
  console.error('[build-player-core] failed:', e.message);
  process.exit(1);
});
