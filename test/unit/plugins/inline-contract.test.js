/**
 * lib/plugins/inline-contract.mjs — the ranges an editing surface treats as one unit (spec/LPM.md §3.5, `atomic`). They come
 * from the plugins' own rules on the host's parser, so they must agree with the render: every span the engine typesets is
 * a range, and nothing else is (HARD RULE #1). Held against the engine over every line of the shipped decks.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '../../..');
let mod;
const load = async () => (mod ??= await import('../../../lib/plugins/inline-contract.mjs'));

test('a price stays text, code stays code, an escape stays an escape, as the render reads them', async () => {
  const { opaqueInlineRanges } = await load();
  assert.deepEqual(opaqueInlineRanges('Revenue $400M, up 28% YoY, ahead by $18M'), []);
  assert.deepEqual(opaqueInlineRanges('Write `$x$` for math'), []);
  assert.deepEqual(opaqueInlineRanges('Cost \\$5 and $y$'), [[13, 16, 'math']]);
  assert.deepEqual(opaqueInlineRanges('Euler: $e^{i\\pi}+1=0$.'), [[7, 21, 'math']]);
});

test('a display block is its lines, in a list item too, and an unclosed opener is prose', async () => {
  const { opaqueBlockLines } = await load();
  assert.deepEqual(opaqueBlockLines('a\n\n$$\nx\n$$\n'), [[2, 5, 'math']]);
  assert.deepEqual(opaqueBlockLines('- $$\n  y\n  $$\n'), [[0, 3, 'math']]);
  assert.deepEqual(opaqueBlockLines('$$ no closer\n\ntext\n'), []);
  // A `$$` that cannot open a block is inline math across lines, as the render draws it: its lines are opaque too.
  assert.deepEqual(opaqueBlockLines('para\n$$\nx = 1\n$$\n'), [[1, 4, 'math']]);
  assert.deepEqual(opaqueBlockLines('1. a\n   $$\n   x = 1\n   $$\n'), [[1, 4, 'math']]);
  assert.deepEqual(opaqueBlockLines('$5 and\n$6 more\n'), []);
});

test('every inline range is a span the engine typesets, over every line of the shipped decks', async () => {
  const { opaqueInlineRanges } = await load();
  const { createEngine } = require('../../../lib/engine');
  const engine = createEngine();
  const files = ['lib/plugins/math/math.fixtures.md', 'test/integration/baseline-decks/gallery.md',
    ...fs.readdirSync(path.join(ROOT, 'examples')).filter((f) => f.endsWith('.md')).map((f) => `examples/${f}`)];
  let lines = 0;
  for (const f of files) {
    for (const line of fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n')) {
      if (!line.includes('$') || /^\s*(?:```|~~~|\$\$)/.test(line)) continue;
      lines += 1;
      // The engine's own count of formulas on this line, as a paragraph.
      const typeset = (engine.render(line.replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s+/, '')).html.match(/data-lattice-inline="math"/g) || []).length;
      assert.equal(opaqueInlineRanges(line.replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s+/, '')).length, typeset, `${f}: ${line.slice(0, 80)}`);
    }
  }
  assert.ok(lines > 50, `only ${lines} lines with a $ were read: the corpus moved`);
});

test('a formula that does not typeset is not marked: the host marks only what the plugin drew', () => {
  // The red team on #3864: a failed typeset came back as the escaped source, which the host then marked, and the
  // relationship chips read the author's TeX as the formula's words. Nested deep enough to fail inside the wall.
  const { createEngine } = require('../../../lib/engine');
  const deep = `$${'\\frac{'.repeat(150)}${'a}{b}'.repeat(150)}$`;
  const { html } = createEngine().render(`A ${deep} b.\n\nAnd $x$ here.\n`);
  assert.equal((html.match(/data-lattice-inline="math"/g) || []).length, 1, 'only the formula that typeset is marked');
  assert.ok(html.includes('\\frac{\\frac{'), 'the failed formula shows its source');
});
