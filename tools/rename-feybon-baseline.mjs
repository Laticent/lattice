#!/usr/bin/env node
// The Feybon rename's render baseline (#4223, plan v2 §5, rows S0 and S7).
//
// Renders every committed gallery and deck golden FRESH from the tree it runs in, through the regression gate's own
// render functions (tools/lib/golden-render.mjs: renderGallery, renderDeck), and keeps each PDF and its text
// (`pdftotext -layout`) in a folder OUTSIDE the tree. S0 runs it on the pre-rename tree; S7 runs it on the renamed
// tree and compares the two folders page by page (tools/pixel-check.js), expecting pixel-identical pages except where a
// page shows the name, whose text diff shows only the old name becoming the new one.
//
//   node tools/rename-feybon-baseline.mjs --out <dir>                     every golden, one at a time
//   node tools/rename-feybon-baseline.mjs --out <dir> --shard 2/4         every 4th unit, starting at the 2nd
//   node tools/rename-feybon-baseline.mjs --out <dir> --deck <file.md>    also one extra deck (repeatable)
//   node tools/rename-feybon-baseline.mjs --list                          the units, without rendering
//
// Writes <out>/<golden path>.pdf and .txt, and <out>/manifest.<shard>.json (unit → pages, sha256, or the error).
// The committed PDFs no producer makes (kit/, the chart-theme set; the frozen evidence once in engineering/decisions/ was deleted at S7) are
// not in the regression gate's golden set, so they are not rendered here; S7 handles them as the plan says.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { galleryDecks, goldenForGallery, renderDeck, renderGallery, THEMES } from './lib/golden-render.mjs';
import { deckGoldenPdfs } from './lib/golden-set.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const SHOWCASES = ['examples/data-viz-gallery.md'];

/** Every unit to render, in a fixed order: [kind, source deck (absolute), golden path (repo-relative), theme]. */
export function units(root = ROOT, extra = []) {
  const out = [];
  for (const md of galleryDecks(root)) for (const theme of THEMES) out.push(['gallery', md, path.relative(root, goldenForGallery(md, theme)), theme]);
  // The showcase galleries (tools/build-showcase-galleries.js) render like a gallery but live outside lib/.
  for (const md of SHOWCASES) for (const theme of THEMES) out.push(['gallery', path.join(root, md), md.replace(/\.md$/, `.${theme}.pdf`), theme]);
  for (const pdf of deckGoldenPdfs(root)) out.push(['deck', path.join(root, pdf.replace(/\.pdf$/, '.md')), pdf, null]);
  for (const md of extra) out.push(['deck', path.resolve(md), `extra/${path.basename(md, '.md')}.pdf`, null]);
  return out;
}

function main(argv) {
  const arg = (flag) => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const extra = argv.flatMap((a, i) => (argv[i - 1] === '--deck' ? [a] : []));
  const all = units(ROOT, extra);
  if (argv.includes('--list')) {
    for (const [kind, , golden, theme] of all) console.log(`${kind}\t${golden}${theme ? `\t${theme}` : ''}`);
    console.log(`${all.length} units`);
    return 0;
  }
  const out = arg('--out');
  if (!out) throw new Error('rename-feybon-baseline: --out <dir> is required, outside the tree');
  const outDir = path.resolve(out);
  if (!path.relative(ROOT, outDir).startsWith('..')) throw new Error('rename-feybon-baseline: --out must be outside the repository');
  const [k, n] = (arg('--shard') ?? '1/1').split('/').map(Number);
  const mine = all.filter((_, i) => i % n === k - 1);
  const manifest = {};
  delete process.env.FEYBON_PALETTE;
  for (const [kind, md, golden, theme] of mine) {
    const dest = path.join(outDir, golden);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    let cleanup = [];
    try {
      const r = kind === 'gallery' ? renderGallery(ROOT, md, theme) : renderDeck(ROOT, md);
      cleanup = r.cleanup;
      fs.copyFileSync(r.outPdf, dest);
      execFileSync('pdftotext', ['-layout', dest, dest.replace(/\.pdf$/, '.txt')]);
      const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [dest], { encoding: 'utf8' }))?.[1]);
      manifest[golden] = { pages, sha256: createHash('sha256').update(fs.readFileSync(dest)).digest('hex') };
    } catch (err) {
      manifest[golden] = { error: String(err.message ?? err).split('\n')[0].slice(0, 300) };
    } finally {
      for (const p of cleanup) fs.rmSync(p, { force: true });
    }
    process.stdout.write(`${manifest[golden].error ? 'x' : '.'}`);
  }
  fs.writeFileSync(path.join(outDir, `manifest.${k}of${n}.json`), `${JSON.stringify(manifest, null, 1)}\n`);
  const failed = Object.values(manifest).filter((m) => m.error).length;
  console.log(`\nrename-feybon-baseline: shard ${k}/${n}: ${mine.length - failed} rendered, ${failed} failed`);
  return failed ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
