#!/usr/bin/env node
/**
 * Bundle the pure read-along CAPTIONS + NARRATION kernel for the browser.
 *
 *   lib/core/read-along-build.js + read-along-vtt.js  (the .vtt producer)
 *   lib/core/slide-speech.js + chart-narration.js     (WHAT to say — narration)
 *     (chart-narration require('@laticent/cadenza') — the built workspace package)
 *     →  docs/src/playground/read-along-core.generated.js   (ESM, named exports)
 *
 * WHY a bundle: all four source modules are CJS (`require`/`module.exports`), and
 * Vite's dev server doesn't transform CJS `require` in arbitrary source. esbuild
 * resolves the whole graph (including the `require('@laticent/cadenza')` →
 * its built `dist/index.mjs`) into one browser ESM module. Same packaging step as
 * tools/build-player-core.js — each kernel has exactly one source (shared
 * byte-identically with the CLI `--captions` flag AND the export's chart-narration
 * substitution); this only makes it reachable from the browser (HARD RULE #1 — no
 * re-derived serialization or narration logic in a second, docs-side copy).
 *
 * The narration kernel (slideToSpeech + the chart narrators) rides ALONG with the
 * .vtt producer here rather than in its own bundle deliberately: chart-narration
 * needs cadenza (numberToWords / toSpokenText), which read-along-vtt already inlines
 * — so adding it REUSES that one inlined cadenza copy instead of a dedicated bundle
 * inlining a SECOND. See #902 Gap 1 Phase 3.
 *
 * Flags:
 *   --check    Build to a temp buffer and diff against the committed file.
 *              Exits 1 on drift (the freshness gate).
 *   --silent   Suppress the success log line.
 */

const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'lib', 'core');
const OUT_FILE = path.join(ROOT, 'docs', 'src', 'playground', 'read-along-core.generated.js');

const argv = process.argv.slice(2);
const check = argv.includes('--check');
const silent = argv.includes('--silent') || check;

// Both source modules are CJS — re-export their named exports as ESM. esbuild's
// bundler resolves `require('@laticent/cadenza')` through the workspace
// package's `default` export (its built dist/index.mjs; the libraries are ES modules only), inlining the whole
// (zero-dep) engine into this one file.
const ENTRY_CONTENTS = `
const { buildReadAlong, emphasisForResolved, mergeNarration, plainSay } = require('./read-along-build.js');
const { readAlongToVtt, readAlongToVttParts } = require('./read-along-vtt.js');
const { slideToSpeech } = require('./slide-speech.js');
const {
  narrateChart, narrateChartScript, narrateFunnel, narrateJourneyWeighted, narrateJourneyMood, narrateRadar,
  narrateQuadrant, narrateStateChart, narrateStateChartInference, narrateDiagram,
  narrateBullet, narrateWordCloud, narrateDataSeries,
} = require('./chart-narration.js');
const { spokenValue } = require('./chart-values-speech.js');
export {
  buildReadAlong, emphasisForResolved, mergeNarration, plainSay, readAlongToVtt, readAlongToVttParts,
  slideToSpeech,
  narrateChart, narrateChartScript, narrateFunnel, narrateJourneyWeighted, narrateJourneyMood, narrateRadar,
  narrateQuadrant, narrateStateChart, narrateStateChartInference, narrateDiagram,
  narrateBullet, narrateWordCloud, narrateDataSeries,
  spokenValue,
};
`;

const { shareEsm: createShareEsm } = require('./lib/share-esm');
// The Studio's own ES modules stay shared imports, never a second copy here (tools/lib/share-esm.js, #4165).
const shareEsm = createShareEsm({ root: ROOT, outFile: OUT_FILE });

const BUILD_OPTIONS = {
  stdin: { contents: ENTRY_CONTENTS, resolveDir: SRC_DIR, loader: 'js', sourcefile: 'read-along-core.entry.js' },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  // MARKDOWN-IT STAYS EXTERNAL, as in tools/build-authoring-core.js. The narrators reach the engine's block parser
  // (lib/core/boundary-parser.mjs) through chart-source-bridge.js to read where a chart row's record sits; inlined,
  // markdown-it and its dependencies add ~270 KB to this bundle and ship a second copy to a site that already
  // imports markdown-it eagerly. Left external this file emits a bare `import` and Vite resolves it to that one copy.
  external: ['markdown-it'],
  plugins: [shareEsm],
  target: ['chrome109'],
  minify: false, // readable: this is committed source the docs build serves
  legalComments: 'none',
  // Pin the TS config INLINE so esbuild never auto-discovers docs/tsconfig.json —
  // the require() chain resolves into docs/src/lib/cadenza/dist/index.mjs (the
  // Cadenza workspace package), and esbuild's tsconfig walk-up from THAT resolved
  // path can reach docs/tsconfig.json (whose `extends: astro/tsconfigs/strict`
  // resolves unevenly across environments — astro is a docs-only dep). Left
  // unpinned this makes the emitted bytes environment-dependent and flaps the
  // freshness gate in CI (the exact hazard tools/lib/build-workspace-lib.js already
  // guards against — this bundle reaches the same file through a different path).
  tsconfigRaw: '{}',
  banner: {
    js: '/* Auto-generated by tools/build-read-along-core.js — DO NOT EDIT.\n   Source: lib/core/read-along-build.js + read-along-vtt.js + slide-speech.js + chart-narration.js. Rebuild: npm run read-along-core:build */',
  },
};

async function build() {
  const result = await esbuild.build({ ...BUILD_OPTIONS, write: false });
  return result.outputFiles[0].text;
}

async function main() {
  const out = await build();
  if (check) {
    const current = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : '';
    if (current !== out) {
      console.error('[build-read-along-core] STALE — run `npm run read-along-core:build` and commit docs/src/playground/read-along-core.generated.js');
      process.exit(1);
    }
    if (!silent) console.log('[build-read-along-core] up to date.');
    return;
  }
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, out);
  if (!silent) console.log(`[build-read-along-core] wrote ${path.relative(ROOT, OUT_FILE)} (${out.length} bytes)`);
}

main().catch((e) => {
  console.error('[build-read-along-core] failed:', e.message);
  process.exit(1);
});
