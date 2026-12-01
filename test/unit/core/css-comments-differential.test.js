/**
 * Segno P5c, Family A: the canonical CSS comment walk (lib/core/css-comments.mjs `eachCssRun`) reads the one CSS
 * tokenizer (lib/core/css-tokens.js, a copy of @laticent/segno-languages/css), and the security gates that mask comments
 * with it see every fetch the tokenizer reads.
 *
 * The property is the gate's, not the walk's: for every seeded sheet, each remote `url()` target and each `@import`
 * the tokenizer reads draws a finding from `findCssExfil` (lib/core/css-scan.js), which lib/theme/gate.js and
 * lib/layout/gate.js both run. The walk it replaced (frozen in tools/segno-legacy/css-comments.mjs) is the failing arm:
 * it opened a comment at `\/*`, an escaped `/` to CSS, and masked a live `url()` behind it, so
 * `.x\/*{} section{background:url(https://evil.example/leak.png)}` passed `gateCss` and Chromium fetched the beacon.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cssImports, cssUrls } = require('../../../lib/core/css-tokens.js');
const { findCssExfil } = require('../../../lib/core/css-scan.js');
const { gateCss } = require('../../../lib/layout/gate.js');
const { maskCssComments } = require('../../../lib/core/css-comments.mjs');
const { prng } = require('../../fixtures/web-ref-fuzz.js');

const ROOT = path.join(__dirname, '../../..');
const PIECES = [
  '@import', '@imp', 'ort', '@\\69mport', '\\69', '\\', '\\/', '/*', '*/', '"', "'", '\n', '\r', '\f', ' ', ';', '{', '}',
  '(', ')', 'url(', 'u\\72l(', 'URL(', 'https://e.x/a', '//e.x/b', 'a.png', 'data:x', '#f', 'x', 'a{b:', 'image-set(',
  '"https://e.x/c"', '\\\n', '\\"', '@media x{', '<!--', '-->', '\0',
];
const corpus = (seed, count) => {
  const rnd = prng(seed);
  const out = [];
  for (let n = 0; n < count; n++) {
    let s = '';
    const len = 1 + Math.floor(rnd() * 10);
    for (let k = 0; k < len; k++) s += PIECES[Math.floor(rnd() * PIECES.length)];
    out.push(s);
  }
  return out;
};
const SHEETS = corpus(0x35c, 40000);

const remote = (value) => {
  const s = String(value).trim().toLowerCase();
  return s !== '' && !s.startsWith('#') && !s.startsWith('data:');
};
// A backslash before a newline is not an escape outside a string (CSS Syntax §4.3.8), but the tokenizer's name decoding
// drops the pair, so it reads `@imp\<newline>ort` as `@import` where Chromium reads `@imp`, a delim and `ort`, and fetches
// nothing (measured on the three shapes the corpus found). Those sheets would test the oracle, not the gate, so they are
// left out here; the grammar's reading is logged in followups.d/segno-css-backslash-newline.md.
const ORACLE_OVER_READS = /\\[\n\r\f]/;
/** The sheets that hold a fetch the tokenizer reads, but draw no finding from the scan over `mask`. */
const unseen = (scan) =>
  SHEETS.filter((css) => {
    if (ORACLE_OVER_READS.test(css)) return false;
    const fetches = cssImports(css).length + cssUrls(css).filter((u) => remote(u.value)).length;
    return fetches > 0 && scan(css).length === 0;
  });

test('every @import and remote url() the tokenizer reads draws a finding from the gates', () => {
  const left = unseen(findCssExfil);
  assert.deepEqual(left.slice(0, 5), [], `${left.length} sheets hide a fetch`);
  assert.ok(SHEETS.filter((css) => cssImports(css).length).length > 3000, 'the corpus reaches @import');
});

test('the escaped-slash beacon Chromium fetched is refused by the component gate', () => {
  const css = '.x\\/*{color:red} section{background:url(https://evil.example/leak.png)}';
  assert.equal(gateCss(css, 'x').ok, false);
  assert.equal(maskCssComments(css), css, 'no comment opens at an escaped slash');
  assert.equal(maskCssComments('u\\72l(a/*) b'), 'u\\72l(a/*) b', 'an escaped url token keeps its /* as text');
});

test('the walk masks every shipped sheet exactly as the walk it replaced', async () => {
  const legacy = await import('../../../tools/segno-legacy/css-comments.mjs');
  for (const rel of ['dist/lattice.css', 'dist/lattice-default.css', 'dist/slides.css']) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    const css = fs.readFileSync(file, 'utf8');
    assert.ok(legacy.maskCssComments(css) === maskCssComments(css), `${rel} masks differently`);
  }
});

/** The sheets where `mask` blanks a fetch the tokenizer reads: the gates scan the masked text, so a blanked fetch is invisible. */
const blanked = (mask) =>
  SHEETS.filter((css) => {
    const masked = mask(css);
    // An `@import` is checked at its at-keyword (its span runs on over whatever follows a missing target), a url whole.
    const spans = [...cssImports(css).map((r) => ({ from: r.from, to: r.from + 2 })), ...cssUrls(css).filter((u) => remote(u.value))];
    return spans.some((t) => masked.slice(t.from, t.to) !== css.slice(t.from, t.to));
  });

test('the walk never blanks a fetch the tokenizer reads', () => {
  const left = blanked(maskCssComments);
  assert.deepEqual(left.slice(0, 5), [], `${left.length} sheets blank a fetch`);
});

test('failing arm: the hand-written walk blanks fetches, behind escapes', async () => {
  const legacy = await import('../../../tools/segno-legacy/css-comments.mjs');
  const left = blanked(legacy.maskCssComments);
  assert.ok(left.length > 0, 'the old walk must blank a fetch on the corpus');
  assert.ok(left.some((css) => css.includes('\\/*')), 'an escaped slash opened a comment');
});
