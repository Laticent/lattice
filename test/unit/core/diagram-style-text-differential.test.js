/**
 * Segno P5c, Family A: the `@import` strip in the diagram sanitizer (lib/core/sanitize-diagram-svg.mjs
 * `diagramStyleText`), held to the one CSS tokenizer (lib/core/css-tokens.js, a copy of @laticent/segno-languages/css).
 *
 * The strip stays a pattern, reviewed and kept (design note 2026-10-22-segno-deck-pipeline.md §P5c): it refuses more than
 * a token read would (it cuts an `@import` inside a string, and drops the whole sheet for an escaped one), and a diagram
 * sheet has no use for either. What it must never do is leave a fetch, so the property is: whatever goes in, the
 * tokenizer reads no `@import` rule in what comes out. CSS reads the at-keyword's name with its escapes decoded and
 * without case, so an `@\69mport` or `@IMPORT` the strip leaves would count.
 *
 * The failing arm is the strip as it was before P5c, one pass: cutting an `@import` joined the text on either side into
 * a new one (`@im@import x;port url(…);`), and Chromium fetched it.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cssImports } = require('../../../lib/core/css-tokens.js');
const { prng } = require('../../fixtures/web-ref-fuzz.js');

const load = () => import('../../../lib/core/sanitize-diagram-svg.mjs');

const PIECES = [
  '@im', '@import', '@IMPORT', 'port', ' x', ' ', ';', 'url(https://e.x/a)', '"https://e.x/b"', '"', "'", '@\\69mport',
  '@\\69m', '\\5c ', '\\69', '\\', '/*', '*/', '{', '}', '\n', '\r', '\f', '.n{fill:red}', 'content:"@import"', '@media x{',
  'i', 'm', '@',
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
const survivors = (strip) => SHEETS.map((css) => [css, strip(css)]).filter(([, out]) => cssImports(out).length > 0);

test('no @import the tokenizer reads survives diagramStyleText', async () => {
  const { diagramStyleText } = await load();
  const left = survivors(diagramStyleText);
  assert.deepEqual(left.slice(0, 5), [], `${left.length} sheets keep an @import`);
  assert.ok(SHEETS.filter((css) => cssImports(css).length && diagramStyleText(css)).length > 1000, 'the corpus keeps sheets that held one');
});

test('the splice Chromium fetched is cut, and an ordinary sheet is kept', async () => {
  const { diagramStyleText } = await load();
  assert.equal(diagramStyleText('@im@import x;port url(https://e.x/a);.n{fill:red}'), '.n{fill:red}');
  assert.equal(diagramStyleText('@import "a";.n{fill:red}'), '.n{fill:red}');
  assert.equal(diagramStyleText('@\\69mport "a";.n{fill:red}'), '');
  assert.equal(diagramStyleText('@\\69m@import x;port "a";'), '', 'a cut that splices an escaped @import drops the sheet');
});

test('failing arm: the one-pass strip it replaced leaves a spliced @import', async () => {
  const { default: sanitizeStyleText } = await import('../../../lib/core/sanitize-style-text.mjs');
  const unescapeCss = (css) =>
    css.replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gis, (_m, hex, ch) => (hex ? String.fromCodePoint(Math.min(Number.parseInt(hex, 16) || 0xfffd, 0x10ffff)) : ch));
  const countImports = (css) => (css.match(/@import\b/gi) || []).length;
  const onePass = (css) => {
    const text = String(css ?? '').replace(/\r\n?|\f/g, '\n');
    if (countImports(unescapeCss(text)) > countImports(text)) return '';
    return sanitizeStyleText(text.replace(/@import\b[^;]*;?/gi, ''));
  };
  assert.ok(survivors(onePass).length > 0, 'the old strip must leave an @import on the corpus');
});

test('a sheet that fetches by url() or a fetching function is dropped; fragments and data: URIs stay (the red team)', async () => {
  const { diagramStyleText } = await load();
  // A remote url() in a label's class fetched in Chromium from the sanitized SVG. Mermaid's own sheets name none
  // (12 diagram types in 4 themes, measured): markers and gradients are `url(#id)`.
  for (const css of [
    '.lbl{background-image:url(https://evil.test/leak.png)}',
    '.lbl{background:url("//evil.test/a")}',
    '.lbl{background:u\\72l(https://evil.test/b)}',
    '.lbl{background:image-set("https://evil.test/c" 1x)}',
    '@font-face{font-family:x;src:url(https://evil.test/f.woff2)}',
    '.lbl{background:url(relative.png)}',
  ]) assert.equal(diagramStyleText(css), '', css);
  assert.equal(diagramStyleText('.m{marker-end:url(#arrow)}.n{fill:red}'), '.m{marker-end:url(#arrow)}.n{fill:red}');
  assert.equal(diagramStyleText('.n{background:url(data:image/png,AA)}'), '.n{background:url(data:image/png,AA)}');
});

test('failing arm: the strip before P5c kept a remote url()', async () => {
  const { default: sanitizeStyleText } = await import('../../../lib/core/sanitize-style-text.mjs');
  const importsOnly = (css) => sanitizeStyleText(String(css).replace(/@import\b[^;]*;?/gi, ''));
  assert.notEqual(importsOnly('.lbl{background-image:url(https://evil.test/leak.png)}'), '');
});
