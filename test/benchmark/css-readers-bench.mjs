#!/usr/bin/env node
/**
 * css-readers-bench — each CSS reader Segno P5b (PR #3596) moved onto the one CSS reader, timed against the hand-written
 * reader it replaced (frozen in tools/segno-legacy/), on the sheets the readers meet: a palette (small), the
 * 1.2 MB `dist/lattice-min.css` and the 3 MB `dist/lattice.css`. HARD RULE #19.
 *
 *   node test/benchmark/css-readers-bench.mjs           # the markdown table
 *   node test/benchmark/css-readers-bench.mjs --json    # the raw medians
 *
 * COLD is a fresh Node process per run: load the reader's module, then time its first call (the module load is reported
 * apart, since the new reader's is the one CSS reader every engine path already loads). WARM is the median of 15 calls
 * in one process after 3 untimed ones. Every figure is the median of 5 runs. On demand only: about two minutes.
 * `npm run build` first (it writes dist/).
 *
 * Calco and the Mermaid stand-in read single computed values, not sheets, so their rows time one pass over a set of
 * the values they meet (a computed `background-image`, `mask-image`, a paint, a face's `src`).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const RUNS = 5;

const SHEETS = {
  small: 'palettes/indaco/indaco.css',
  '1.2 MB': 'dist/lattice-min.css',
  '3 MB': 'dist/lattice.css',
};

// Computed values as Chromium serializes them (always `url("…")`), for the two value readers.
const VALUES = [
  'none',
  'url("https://example.test/photo.jpg")',
  'linear-gradient(rgb(0, 0, 0), rgba(0, 0, 0, 0))',
  'url("data:image/svg+xml;utf8,<svg xmlns=\\"http://www.w3.org/2000/svg\\" viewBox=\\"0 0 24 24\\"><path d=\\"M6 12l4 4 8-9\\"/></svg>")',
  'radial-gradient(circle, rgb(255, 255, 255) 0%, rgba(0, 0, 0, 0) 70%), url("fonts/x.png")',
  'url("fonts/outfit-400.woff2") format("woff2")',
  'rgb(10, 20, 30)',
];

const valueReaders = (fn) => (vs) => {
  let n = 0;
  for (let k = 0; k < 200; k++) for (const v of vs) if (fn(v)) n++;
  return n;
};

/** Each reader: the module each arm loads, and the call to time on `css`. */
const READERS = {
  'cli-deck-sheet importsTheme': {
    before: () => require(path.join(ROOT, 'tools/segno-legacy/cli-theme-import.js')).importsTheme,
    after: () => require(path.join(ROOT, 'lib/export/cli-deck-sheet.js')).importsTheme,
  },
  'katex-inline katexFontFiles': {
    before: () => require(path.join(ROOT, 'tools/segno-legacy/katex-inline.js')).katexFontFiles,
    after: () => require(path.join(ROOT, 'lib/export/katex-inline.js')).katexFontFiles,
  },
  'player-fonts faces': {
    before: () => require(path.join(ROOT, 'tools/segno-legacy/player-fonts.js')).faces,
    after: () => {
      const { cssAtRuleBlocks, faceFamily, cssBase64Urls } = require(path.join(ROOT, 'lib/export/css-at-rules.js'));
      return (css) =>
        cssAtRuleBlocks(css, 'font-face').map(([from, to]) => ({ family: faceFamily(css, from, to), payloads: cssBase64Urls(css, 'font/woff2', from, to) }));
    },
  },
  'player-prune fontFaceFamilies': {
    before: () => require(path.join(ROOT, 'tools/segno-legacy/player-prune-fonts.js')).fontFaceFamilies,
    after: () => require(path.join(ROOT, 'lib/export/player-prune.js')).fontFaceFamilies,
  },
  'player-prune prunePlayerFontFaces': {
    before: () => {
      const f = require(path.join(ROOT, 'tools/segno-legacy/player-prune-fonts.js')).prunePlayerFontFaces;
      return (css) => f(css, new Set(['Outfit']));
    },
    after: () => {
      const f = require(path.join(ROOT, 'lib/export/player-prune.js')).prunePlayerFontFaces;
      return (css) => f(css, new Set(['Outfit']));
    },
  },
  'pdf-asset-reader fontFaceBlocks': {
    before: () => require(path.join(ROOT, 'tools/segno-legacy/pdf-font-faces.js')).fontFaceBlocks,
    after: () => require(path.join(ROOT, 'lib/export/pdf-asset-reader.js')).fontFaceBlocks,
  },
  'author-css rootTokenCopy': {
    before: () => require(path.join(ROOT, 'tools/segno-legacy/author-css.js')).tokenCopy,
    after: () => require(path.join(ROOT, 'lib/export/author-css.js')).rootTokenCopy,
  },
  'marp-bundle fontAssetsFor': {
    before: () => require(path.join(ROOT, 'tools/segno-legacy/marp-bundle-fonts.js')).fontAssetsFor,
    after: () => require(path.join(ROOT, 'lib/export/marp-bundle.js')).fontAssetsFor,
  },
  'marp-bundle withoutEmojiFont': {
    before: () => require(path.join(ROOT, 'tools/segno-legacy/marp-bundle-fonts.js')).withoutEmojiFont,
    after: () => require(path.join(ROOT, 'lib/export/marp-bundle.js')).withoutEmojiFont,
  },
  'marp-vscode-stub stubOf': {
    before: () => require(path.join(ROOT, 'tools/segno-legacy/marp-vscode-stub.js')).stubOf,
    after: () => require(path.join(ROOT, 'lib/export/marp-vscode-stub.js')).stubOf,
  },
  'Calco url checks (values)': {
    values: true,
    before: () => valueReaders((v) => /url\(/i.test(v)),
    after: () => {
      const { cssUrls } = require(path.join(ROOT, 'lib/core/css-tokens.js'));
      return valueReaders((v) => cssUrls(v).length > 0);
    },
  },
  'Mermaid stand-in face src (values)': {
    values: true,
    before: () => valueReaders((v) => /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(v)?.[1]),
    after: () => {
      const { cssUrls } = require(path.join(ROOT, 'lib/core/css-tokens.js'));
      return valueReaders((v) => cssUrls(v)[0]?.value);
    },
  },
};

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ms = () => Number(process.hrtime.bigint()) / 1e6;

/** One process: load the reader, time the first call, then the warm calls. Prints JSON. */
function child(name, arm, sheet) {
  const r = READERS[name];
  const input = r.values ? VALUES : fs.readFileSync(path.join(ROOT, sheet), 'utf8');
  let t = ms();
  const fn = r[arm]();
  const load = ms() - t;
  t = ms();
  fn(input);
  const cold = ms() - t;
  for (let k = 0; k < 3; k++) fn(input);
  const warm = [];
  for (let k = 0; k < 15; k++) {
    t = ms();
    fn(input);
    warm.push(ms() - t);
  }
  process.stdout.write(JSON.stringify({ load, cold, warm: median(warm) }));
}

function main() {
  const rows = [];
  for (const name of Object.keys(READERS)) {
    const sheets = READERS[name].values ? { values: null } : SHEETS;
    for (const [size, sheet] of Object.entries(sheets)) {
      const row = { reader: name, size };
      for (const arm of ['before', 'after']) {
        const runs = [];
        for (let k = 0; k < RUNS; k++) {
          const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--child', name, arm, sheet ?? ''], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 20 });
          runs.push(JSON.parse(out));
        }
        row[arm] = { load: median(runs.map((x) => x.load)), cold: median(runs.map((x) => x.cold)), warm: median(runs.map((x) => x.warm)) };
      }
      rows.push(row);
    }
  }
  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
    return;
  }
  const f = (x) => (x < 1 ? x.toFixed(2) : x < 10 ? x.toFixed(1) : Math.round(x).toString());
  const ratio = (a, b) => (b / a).toFixed(2);
  console.log('| Reader | Sheet | Cold before ms | Cold after ms | Warm before ms | Warm after ms | Warm after/before |');
  console.log('|---|---|---|---|---|---|---|');
  for (const r of rows) {
    console.log(`| ${r.reader} | ${r.size} | ${f(r.before.cold)} | ${f(r.after.cold)} | ${f(r.before.warm)} | ${f(r.after.warm)} | ${ratio(r.before.warm, r.after.warm)}× |`);
  }
}

const at = process.argv.indexOf('--child');
if (at > 0) child(process.argv[at + 1], process.argv[at + 2], process.argv[at + 3]);
else main();
