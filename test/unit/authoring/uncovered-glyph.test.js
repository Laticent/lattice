// `uncovered-glyph` (lib/authoring/lint-core.js findUncoveredGlyphs): a character no font Lattice ships draws.
// It warns once per slide and kind (CJK or not), skips what never reaches the slide as text (comments, math),
// reads the front matter's rendered keys, and stays silent on everything Lattice Symbols and the text faces cover.
// Pure: lint-core only, no fs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { lintTextWith } = require('../../../lib/authoring/lint-core.js');
const { findUncoveredGlyphs } = require('../../../lib/authoring/lint-core.js');

const deck = (...slides) => ['---', 'palette: indaco', '---', '', slides.join('\n\n---\n\n'), ''].join('\n');

test('covered symbols and accented prose raise nothing', () => {
  const src = deck('## Growth → 12% ≥ plan\n\n- ① Δ 4% · ⌘K · ✓ · 12 € · café · ∈ ◎', '## Tree\n\n```text\n└─ child\n```');
  assert.deepEqual(findUncoveredGlyphs(src), []);
});

test('a CJK label warns once, with its own message and the code points', () => {
  const src = deck('## Plain', '## States\n\n- 状態遷移\n- 待機 → 開始');
  const f = findUncoveredGlyphs(src);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'uncovered-glyph');
  assert.equal(f[0].severity, 'warning');
  assert.equal(f[0].slide, 2);
  assert.match(f[0].message, /Chinese, Japanese or Korean/);
  assert.match(f[0].message, /`状` \(U\+72B6\)/);
  assert.equal(f[0].line, '- 状態遷移');
});

test('a non-CJK character no font draws warns separately from CJK', () => {
  const src = deck('## Index\n\nx⸘ child 中');
  const f = findUncoveredGlyphs(src);
  assert.deepEqual(f.map((x) => /Chinese/.test(x.message)), [false, true]);
  assert.match(f[0].message, /`⸘` \(U\+2E18\)/);
  assert.match(f[0].message, /changes from machine to machine/);
});

test('comments, math and a math fence are not slide text', () => {
  const src = deck('## Notes\n\n<!-- @note{状態} -->\n\nInline $x ∈ 中$ and display:\n\n$$\n中\n$$\n\n```math\n中\n```');
  assert.deepEqual(findUncoveredGlyphs(src), []);
});

test("the front matter's header is read; other keys are not", () => {
  const src = ['---', 'palette: indaco', 'header: "季度 review"', 'terms:', '  QA: "品質"', '---', '', '## One', ''].join('\n');
  const f = findUncoveredGlyphs(src);
  assert.equal(f.length, 1);
  assert.equal(f[0].slide, 1);
  assert.match(f[0].message, /`季`/);
  assert.doesNotMatch(f[0].message, /`品`/);
});

test('a letter outside the faces gets its own advice, never "use another character"', () => {
  const f = findUncoveredGlyphs(deck('## Zespół Łódź'));
  assert.equal(f.length, 1);
  assert.match(f[0].message, /Western European letters/);
  assert.match(f[0].fix, /Keep the spelling/);
});

test('link targets, tag attributes and dollar amounts are read as what they are', () => {
  assert.deepEqual(findUncoveredGlyphs(deck('## Links\n\n[site](https://例え.jp/パス) <img alt="東京" src="a.png">')), []);
  assert.equal(findUncoveredGlyphs(deck('## Price $5 and 東京 $10')).length, 1);
  assert.deepEqual(findUncoveredGlyphs(deck('## Fence\n\n```math\n中\n````\n\nplain')), []);
});

test('a numeric reference counts as its character', () => {
  assert.equal(findUncoveredGlyphs(deck('## Ref &#x72B6;')).length, 1);
  assert.equal(findUncoveredGlyphs(deck('## Ref &#x2192;')).length, 0);
});

test('the rule reaches the full lint', () => {
  const ids = lintTextWith(deck('## 状態'), { names: new Set(), modifiers: new Set() }).map((x) => x.rule);
  assert.ok(ids.includes('uncovered-glyph'), ids.join(', '));
});
