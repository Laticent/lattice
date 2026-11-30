/**
 * The Marp-prepared engine stylesheet (tools/build-marp-sheet.js, lib/export/marp-bundle.js `MARP_SHEET`): the build
 * works it out once, and an export uses that pair only when both fingerprints match the sheets on disk. A stale or
 * missing pair falls back to working it out live, so a bundle never ships a sheet from another build.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { MARP_SHEET, prepareMarpSheet } = require('../../../lib/export/marp-bundle.js');
const { codeFiles, codeFingerprint, fingerprint, marpSheetFiles } = require('../../../tools/build-marp-sheet.js');
const { marpSheet } = require('../../../tools/export-marp.js');

// A small engine sheet: one text face whose file the bundle ships, and one emoji face the bundle drops.
const SOURCE = [
  '@font-face{font-family:"Inter";src:url(fonts/inter-400.woff2) format("woff2")}',
  '@font-face{font-family:"Noto Color Emoji";src:url(fonts/noto-emoji-0.woff2) format("woff2")}',
  'section{font-family:Inter}',
].join('\n');

/** A checkout with `source` as dist/lattice-min.css and the pair `files` beside it. */
function checkout(source, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marp-sheet-'));
  fs.mkdirSync(path.join(root, 'dist'));
  fs.writeFileSync(path.join(root, MARP_SHEET.from), source);
  if (files) {
    fs.writeFileSync(path.join(root, MARP_SHEET.prepared), files.css);
    fs.writeFileSync(path.join(root, MARP_SHEET.facts), files.json);
  }
  return root;
}

test('the built pair is the live answer, with both sheets fingerprinted', () => {
  const { css, json } = marpSheetFiles(SOURCE);
  const live = prepareMarpSheet(SOURCE);
  const facts = JSON.parse(json);
  assert.equal(css, live.css);
  assert.deepEqual(facts.fonts, live.fonts);
  assert.deepEqual(facts.fonts, [{ from: 'dist/fonts/inter-400.woff2', to: 'fonts/inter-400.woff2' }], 'the emoji face is gone');
  assert.deepEqual(facts.source, fingerprint(SOURCE));
  assert.deepEqual(facts.prepared, fingerprint(css));
});

test('an export uses a pair whose fingerprints match, without reading the sheet again', () => {
  // A marked pair, fingerprinted as built: only a read of the pair can return the mark.
  const css = `${prepareMarpSheet(SOURCE).css}\n/* from the pair */`;
  const code = codeFingerprint(codeFiles());
  const json = JSON.stringify({ source: fingerprint(SOURCE), prepared: fingerprint(css), code, fonts: [{ from: 'dist/fonts/x.woff2', to: 'fonts/x.woff2' }] });
  const got = marpSheet(checkout(SOURCE, { css, json }));
  assert.equal(got.css, css);
  assert.deepEqual(got.fonts, [{ from: 'dist/fonts/x.woff2', to: 'fonts/x.woff2' }]);
});

test('a pair from another build of the sheet is not used', () => {
  const built = marpSheetFiles(SOURCE);
  const changed = `${SOURCE}\n.new{color:red}`;
  const got = marpSheet(checkout(changed, built));
  assert.deepEqual(got, prepareMarpSheet(changed), 'the stale pair is ignored and the sheet is read live');
});

test('a pair whose prepared sheet was changed after the build is not used', () => {
  const built = marpSheetFiles(SOURCE);
  const got = marpSheet(checkout(SOURCE, { css: `${built.css}x`, json: built.json }));
  assert.deepEqual(got, prepareMarpSheet(SOURCE));
});

test('a pair built before an edit to the code that prepares the sheet is not used', () => {
  // A marked pair whose sheets match: only the code fingerprint can refuse it.
  const css = `${prepareMarpSheet(SOURCE).css}\n/* from the pair */`;
  const code = codeFingerprint(codeFiles());
  assert.ok(code.files.includes('lib/export/marp-bundle.js') && code.files.includes('lib/core/css-tokens.js'));
  const pair = (c) => ({ css, json: JSON.stringify({ source: fingerprint(SOURCE), prepared: fingerprint(css), code: c, fonts: [] }) });
  assert.deepEqual(marpSheet(checkout(SOURCE, pair({ ...code, sha256: '0'.repeat(64) }))), prepareMarpSheet(SOURCE));
  assert.deepEqual(marpSheet(checkout(SOURCE, pair({ files: [...code.files, 'lib/no-such-file.js'], sha256: code.sha256 }))), prepareMarpSheet(SOURCE));
  assert.equal(marpSheet(checkout(SOURCE, pair(code))).css, css, 'the same pair with the right code is used');
});

test('no pair, or a broken one, reads the sheet live', () => {
  assert.deepEqual(marpSheet(checkout(SOURCE)), prepareMarpSheet(SOURCE));
  assert.deepEqual(marpSheet(checkout(SOURCE, { css: 'x', json: '{' })), prepareMarpSheet(SOURCE));
});

test('MARP_SHEET reads the sheet the bundle ships as lattice.css', () => {
  const { STATIC_ASSETS } = require('../../../lib/export/marp-bundle.js');
  assert.equal(STATIC_ASSETS.find((a) => a.to === 'lattice.css').from, MARP_SHEET.from);
});
