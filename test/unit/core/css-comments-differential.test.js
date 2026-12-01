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
  '"https://e.x/c"', '\\\n', '\\\r', '\\\f', '\\\nurl(', '1', '1.', '.5', 'é', '#")', '#', '<!--', ' <!--', '\\"', '@media x{', '<!--', '-->', '\0',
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

// OFF the device, which is what #22 guards: a scheme other than data:, or a protocol-relative `//`. A relative target is
// a same-origin fetch, and css-scan's reading of one spelled with escaped quotes (`u\72l(\"#f…\")`) is logged for P5c's
// second PR (followups.d/3596-p2-segno-p5c-variant-sweep.md), not tested here.
const remote = (value) => {
  const s = String(value).trim().replace(/^["']|["']$/g, '').trim().toLowerCase();
  return /^[a-z][a-z0-9+.-]*:/.test(s) ? !s.startsWith('data:') : s.startsWith('//') || s.startsWith('\\\\');
};
/** The sheets that hold a fetch the tokenizer reads, but draw no finding from the scan over `mask`. */
const unseen = (scan) =>
  SHEETS.filter((css) => {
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

test('a backslash before a newline is not an escape, so it cannot open a comment that hides a fetch (the red team)', () => {
  // CSS Syntax §4.3.8. The tokenizer once read `\<newline>url(` as one function token, and the `/*` after its `(` hid the
  // second rule's beacon from every gate; Chromium fetched it. The old hand-written walk read it right.
  for (const nl of ['\n', '\r', '\f']) {
    const css = `.x{color:var(--fg)}\n.x .c{content:\\${nl}url(/*)}\n.x .bg{background:url(https://evil.test/leak.png)}\n/**/`;
    assert.equal(gateCss(css, 'x').ok, false, JSON.stringify(nl));
    assert.ok(maskCssComments(css).includes('https://evil.test/leak.png'), 'the beacon stays visible');
  }
});

test('the walk masks every shipped sheet exactly as the walk it replaced', async () => {
  const legacy = await import('../../../tools/segno-legacy/css-comments.mjs');
  let checked = 0;
  for (const rel of ['dist/lattice.css', 'dist/lattice-default.css', 'dist/slides.css']) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    checked++;
    const css = fs.readFileSync(file, 'utf8');
    assert.ok(legacy.maskCssComments(css) === maskCssComments(css), `${rel} masks differently`);
  }
  assert.ok(checked > 0, 'no shipped sheet to compare: run `npm run build` first');
});

/** The sheets where `mask` blanks a fetch the tokenizer reads: the gates scan the masked text, so a blanked fetch is invisible. */
const blanked = (mask) =>
  SHEETS.filter((css) => {
    const masked = mask(css);
    // An `@import` is checked at its at-keyword (its span runs on over whatever follows a missing target), a url whole.
    const spans = [...cssImports(css).map((r) => ({ from: r.from, to: r.from + 2 })), ...cssUrls(css).filter((u) => remote(u.value))];
    return spans.some((t) => masked.slice(t.from, t.to) !== css.slice(t.from, t.to));
  });

test('a digit or non-ASCII prefix makes no url, so its quote cannot hide a later fetch (the red team)', async () => {
  // CSS reads `1url(` as a dimension and `éurl(` as a function. The tokenizer once read both as `url(`, so `#")` was an
  // on-device url and the leftover quote swallowed the next rule's beacon, past gateCss and the diagram sanitizer;
  // Chromium fetched it from both.
  const { diagramStyleText } = await import('../../../lib/core/sanitize-diagram-svg.mjs');
  for (const prefix of ['1', '.5', 'é']) {
    const css = `.x .a{--q:${prefix}url(#")")} .x .bg{background:url(https://evil.test/leak.png)} .x .z{--e:""}`;
    assert.equal(gateCss(css, 'x').ok, false, prefix);
    assert.equal(diagramStyleText(css), '', prefix);
  }
  // The other direction: a `.` with no digit after it ends the number, so `1.url(` is a real url token whose `/*` is
  // text, and the rule after it stays visible. Reading `1.url` as one dimension hid it (the red team's last pass).
  // A `#` takes the name after it and `<!--` is one CDO token, as CSS reads them, in the gates' grammar too: as text,
  // each left a phantom url or a `--url(` function that hid the next rule's beacon from gateCss (the #3729 grader).
  for (const [prefix, tail] of [['#', '#")")'], ['<!--', '/*)']]) {
    const css = `.x .a{--q: ${prefix}url(${tail}} .x .bg{background:url(https://evil.test/leak.png)} .x .z{--e:""} /**/`;
    assert.equal(gateCss(css, 'x').ok, false, prefix);
    assert.equal(diagramStyleText(css), '', prefix);
  }
  for (const prefix of ['1.', '1..']) {
    const css = `.x .a{--q:${prefix}url(/*)} .x .bg{background:url(https://evil.test/leak.png)} /**/`;
    assert.equal(gateCss(css, 'x').ok, false, prefix);
    assert.equal(diagramStyleText(css), '', prefix);
  }
});

test('a malformed unquoted url() is refused, so no reading of what follows it can hide a fetch (the checker)', async () => {
  // `url(#")")` is a bad url and a string to the spec, yet Chromium 158 kept the next rule live and fetched its remote
  // url(), past gateCss and the diagram sanitizer, with no prefix at all. Both now refuse a sheet holding a bad url.
  const { diagramStyleText } = await import('../../../lib/core/sanitize-diagram-svg.mjs');
  for (const value of ['url(#")")', 'url(#"x)y"z)', "url(#')')", 'url(a b)', 'url(a(b))']) {
    const css = `.x .a{--q:${value}} .x .bg{background:url(https://evil.test/plain.png)} .x .z{--e:""}`;
    assert.equal(gateCss(css, 'x').ok, false, value);
    assert.equal(diagramStyleText(css), '', value);
  }
  assert.equal(diagramStyleText('.m{marker-end:url( #arrow )}'), '.m{marker-end:url( #arrow )}', 'whitespace around the address is fine');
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
