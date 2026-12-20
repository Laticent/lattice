/**
 * The fence (tools/lib/fence.js): which edits touch a record or a measuring tool, so the pre-merge card
 * must carry the owner's line. engineering/decisions/2026-11-16-blessing-invariants-attribution.md §7 and
 * engineering/decisions/2026-11-29-check-the-seam.md §6 (T3). Pure: fed parseDiff-shaped records.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FENCE, fenceHits, sanctionedRanges } = require('../../../tools/lib/fence.js');

const edit = (p, { added = [1], removed = [] } = {}) => ({ oldPath: p, newPath: p, binary: false, added, removed });
const none = () => '';

test('the golden-kernel records are fenced, and so is the fence', () => {
  for (const p of ['lib/palette/contract.js', 'test/unit/palette/seam.baseline.json', 'test/unit/palette/theme-contract.baseline.json', 'tools/check-seam.js', 'tools/lib/fence.js']) {
    assert.deepEqual(fenceHits([edit(p)], none).map((h) => h.path), [p], p);
  }
});

test('the 16 Nov paths are fenced; an ordinary source file is not', () => {
  const paths = ['test/oracle/x.json', 'docs/route-budget.json', 'exceptions.d/a.md', 'tools/regression-gate.mjs', 'tools/lib/golden-set.mjs'];
  assert.equal(fenceHits(paths.map((p) => edit(p)), none).length, paths.length);
  assert.deepEqual(fenceHits([edit('lib/components/anchor/title/title.styles.css'), edit('tools/card.js')], none), []);
  assert.ok(FENCE.length >= 10);
});

test('a rename out of a fenced path is still fenced', () => {
  assert.equal(fenceHits([{ oldPath: 'test/unit/palette/seam.baseline.json', newPath: 'tmp/x.json', binary: false, added: [1], removed: [1] }], none).length, 1);
});

test('an edit inside a SANCTIONED_* list is fenced wherever it lives; an edit beside it is not', () => {
  const text = "const a = 1;\nconst SANCTIONED_THINGS = new Set([\n  'x',\n  'y',\n]);\nconst b = 2;\n";
  assert.deepEqual(sanctionedRanges(text), [[2, 5]]);
  const read = () => text;
  assert.deepEqual(fenceHits([edit('lib/a.js', { added: [4] })], read).map((h) => h.why), ['a SANCTIONED_* list']);
  assert.deepEqual(fenceHits([edit('lib/a.js', { added: [6] })], read), []);
  assert.deepEqual(fenceHits([edit('lib/a.js', { added: [], removed: [3] })], read).map((h) => h.why), ['a SANCTIONED_* list']);
  // The name inside a string is not a declaration: this very test file must not fence itself.
  const quoted = "const t = 'const SANCTIONED_X = [1];';\n";
  assert.deepEqual(sanctionedRanges(quoted), []);
});
