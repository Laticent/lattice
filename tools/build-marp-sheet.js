#!/usr/bin/env node
/**
 * build-marp-sheet — the engine stylesheet as a Marp bundle ships it, worked out once per build.
 *
 * Every Export-to-Marp bundle carries `dist/lattice-min.css` after two passes (`withoutEmojiFont`, then
 * `marpScopableCss`) and copies the fonts that sheet asks for (`fontAssetsFor`). All three read the 1.2 MB sheet on
 * the one CSS tokenizer, which cost about 200 ms an export (Segno speed-up, #3596 D5). The sheet is a build output,
 * so the answer is too: this writes it once, and both producers read it (lib/export/marp-bundle.js `MARP_SHEET`).
 *
 * Writes, under the ignored dist/:
 *   dist/lattice-marp-min.css   the prepared sheet
 *   dist/lattice-marp-min.json  { source, prepared, code, fonts }: the byte count and SHA-256 of both sheets, and of
 *                               the lib/ code that worked them out, so a producer can tell this pair is what the
 *                               sheet and the code it is about to use would make; and the font list
 *
 * Runs after lattice-min.css (tools/build-runtime.js writes it). Usage: node tools/build-marp-sheet.js
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MARP_SHEET, prepareMarpSheet } = require('../lib/export/marp-bundle.js');

const ROOT = path.join(__dirname, '..');
const LIB = path.join(ROOT, 'lib') + path.sep;

/** The byte count and SHA-256 of `text`, as the producers check it. */
function fingerprint(text) {
  const buf = Buffer.from(text, 'utf8');
  return { bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
}

/** Every lib/ file this process has loaded, repo-relative and sorted: after `prepareMarpSheet`, the code it ran on. */
function codeFiles() {
  return Object.keys(require.cache).filter((f) => f.startsWith(LIB)).map((f) => path.relative(ROOT, f).split(path.sep).join('/')).sort();
}

/**
 * One SHA-256 over `files` (repo-relative), names and contents. An export recomputes it, so a pair built before an
 * edit to the code that prepares the sheet is not used (a lib/ edit takes effect without a rebuild, as it did before).
 * Throws when a file is gone.
 */
function codeFingerprint(files) {
  const h = crypto.createHash('sha256');
  for (const f of files) h.update(`${f}\0`).update(fs.readFileSync(path.join(ROOT, f))).update('\0');
  return { files, sha256: h.digest('hex') };
}

/** The pair for the sheet `source`: `{ css, json }`. */
function marpSheetFiles(source) {
  const { css, fonts } = prepareMarpSheet(source);
  const facts = { source: fingerprint(source), prepared: fingerprint(css), code: codeFingerprint(codeFiles()), fonts };
  return { css, json: `${JSON.stringify(facts, null, 2)}\n` };
}

function main() {
  const from = path.join(ROOT, MARP_SHEET.from);
  if (!fs.existsSync(from)) {
    process.stderr.write(`error: ${MARP_SHEET.from} is missing; build it first (npm run build).\n`);
    return 1;
  }
  const { css, json } = marpSheetFiles(fs.readFileSync(from, 'utf8'));
  fs.writeFileSync(path.join(ROOT, MARP_SHEET.prepared), css);
  fs.writeFileSync(path.join(ROOT, MARP_SHEET.facts), json);
  process.stdout.write(`[build-marp-sheet] ${MARP_SHEET.prepared} (${(css.length / 1024).toFixed(0)} KB), ${MARP_SHEET.facts}\n`);
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = { fingerprint, codeFiles, codeFingerprint, marpSheetFiles };
