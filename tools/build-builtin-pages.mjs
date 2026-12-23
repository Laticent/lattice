#!/usr/bin/env node
/**
 * build-builtin-pages — the exact page count of each Studio built-in deck, measured by the PDF's own render.
 *
 * WHY: the deck switcher and the deck chip name a deck's pages with no hedge (owner, 2026-12-22, events a4895bb3 and
 * bad7dac7: "we already know the page count of the initial decks"). A built-in deck ships with its text, so its count
 * can ship with it: this step renders each deck in docs/src/components/studio/decks.ts to a PDF with this repo's own
 * engine (dist/lattice.js, the CLI's render, HARD RULE #1), counts the PDF's pages, and writes
 * docs/src/components/studio/builtin-pages.json as `{ "<fnv of the deck text>": pages }`. The Studio trusts a count
 * only for text with that fingerprint (studio-store.ts `deckPages`), so an edited built-in falls back to its
 * own measured count. The key is the deck's text, not the engine: after an engine change that splits a built-in slide,
 * run this with `--force`. Until then the preview's own measurement of that slide wins over the shipped count.
 *
 * A plain build renders only when a deck's fingerprint is missing from the file (a deck changed or was added), so it
 * costs nothing on most builds. `--check` (build:check, pre-push and CI) reads sources only: it fails when the file
 * does not hold exactly the current decks' fingerprints, and needs no browser. `--force` renders every deck again.
 *
 * Usage: node tools/build-builtin-pages.mjs [--check] [--force]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'docs/src/components/studio/builtin-pages.json');
const ENGINE = path.join(ROOT, 'dist/lattice.js');

/** The Studio's text fingerprint, studio-store.ts `fnv`: the text's length and its 32-bit FNV-1a hash in base 36. */
export function fnv(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

/** A PDF's page count, read by pdf-lib (the PDF writer the export uses): object streams hide a plain page scan. */
export async function pdfPageCount(bytes) {
  const { PDFDocument } = (await import('pdf-lib')).default ?? (await import('pdf-lib'));
  return (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount();
}

/** Each built-in deck's id and text, as the Studio joins it (decks.ts `deckSource`). */
async function builtinDecks() {
  const mod = await import(pathToFileURL(path.join(ROOT, 'docs/src/components/studio/decks.ts')).href);
  return mod.DECKS.map((d) => ({ id: d.id, text: mod.deckSource(d) }));
}

async function render(text, dir, id) {
  if (!fs.existsSync(ENGINE)) throw new Error(`${path.relative(ROOT, ENGINE)} is missing: run npm run build first`);
  const md = path.join(dir, `${id}.md`);
  const pdf = path.join(dir, `${id}.pdf`);
  fs.writeFileSync(md, text);
  execFileSync(process.execPath, [ENGINE, md, pdf], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  return pdfPageCount(fs.readFileSync(pdf));
}

async function main() {
  const argv = process.argv.slice(2);
  const decks = await builtinDecks();
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
  const want = decks.map((d) => fnv(d.text));
  const stale = decks.filter((_d, i) => argv.includes('--force') || !Number.isInteger(prev[want[i]]));
  const extra = Object.keys(prev).filter((k) => !want.includes(k));
  if (argv.includes('--check')) {
    if (!stale.length && !extra.length) return;
    console.error(`builtin-pages: ${path.relative(ROOT, OUT)} is stale (${stale.map((d) => d.id).join(', ') || 'a removed deck'}): run node tools/build-builtin-pages.mjs and commit it`);
    process.exit(1);
  }
  if (!stale.length && !extra.length) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'builtin-pages-'));
  try {
    const next = {};
    for (const [i, d] of decks.entries()) {
      next[want[i]] = stale.includes(d) ? await render(d.text, dir, d.id) : prev[want[i]];
      if (!(next[want[i]] > 0)) throw new Error(`builtin-pages: ${d.id} rendered no pages`);
      console.log(`builtin-pages: ${d.id} ${next[want[i]]} pages`);
    }
    fs.writeFileSync(OUT, `${JSON.stringify(next, null, 2)}\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
