/**
 * `hunkEdits` (lib/authoring/squadra/lattice-line.js): a whole-deck rewrite lowered to one edit per changed run of
 * lines, so no edit spans a code fence it does not change. Seeded, so a failure replays (HARD RULE #32).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { hunkEdits } = require('../../../lib/authoring/squadra/lattice-line.js');

const apply = (text, edits) => edits.slice().sort((a, b) => b.from - a.from).reduce((s, e) => s.slice(0, e.from) + e.text + s.slice(e.to), text);

function rng(seed) {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

test('every edit set rebuilds the target, without overlapping or touching edits', () => {
  const r = rng(20261207);
  const words = ['a', 'b', '', ' ', '```'];
  for (let it = 0; it < 20000; it++) {
    const a = Array.from({ length: 1 + r(8) }, () => words[r(words.length)]);
    const b = a.slice();
    for (let e = r(4); e > 0; e--) {
      const op = r(3);
      const i = r(b.length + 1);
      if (op === 0) b.splice(i, 0, ['a', '', 'z'][r(3)]);
      else if (op === 1 && b.length > 1) b.splice(Math.min(i, b.length - 1), 1);
      else b[Math.min(i, b.length - 1)] = 'q';
    }
    const edits = hunkEdits(a, b);
    const where = `${JSON.stringify(a)} → ${JSON.stringify(b)}`;
    assert.equal(apply(a.join('\n'), edits), b.join('\n'), where);
    const sorted = edits.slice().sort((x, y) => x.from - y.from);
    for (let k = 1; k < sorted.length; k++) assert.ok(sorted[k].from > sorted[k - 1].to, `edits touch: ${where}`);
  }
});

test('two changes either side of a fence stay two edits, clear of the fence', () => {
  const a = ['---', 'say:', '  2: x', '---', '', '```', 'code', '```', '', '---', '# Two'];
  const b = ['---', '---', '', '```', 'code', '```', '', '---', '# Two', '', '<!-- @say{x} -->'];
  const edits = hunkEdits(a, b);
  assert.equal(edits.length, 2);
  const text = a.join('\n');
  const fence = [text.indexOf('```'), text.lastIndexOf('```') + 3];
  for (const e of edits) assert.ok(e.to <= fence[0] || e.from >= fence[1]);
  assert.equal(apply(text, edits), b.join('\n'));
});
