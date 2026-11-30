/**
 * `cssAtRuleBlocks` remembers the last sheet it read (lib/export/css-at-rules.js), so the player's three font readers
 * share one tokenizer pass over the font block (Segno speed-up, #3596 D5). The memo must not leak: each caller gets its
 * own copy, and a different sheet or name reads afresh.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cssAtRuleBlocks } = require('../../../lib/export/css-at-rules.js');
const { tokenWork } = require('../../../lib/core/css-tokens.js');

const SHEET = '@font-face{font-family:A}/* @font-face{} */@media print{a{b:c}}@font-face{src:"}"}';

test('a second read of the same sheet and name costs no tokenizer pass', () => {
  const first = cssAtRuleBlocks(`${SHEET} `, 'font-face');
  const before = tokenWork.parses;
  const again = cssAtRuleBlocks(`${SHEET} `, 'font-face');
  assert.equal(tokenWork.parses, before);
  assert.deepEqual(again, first);
  assert.equal(first.length, 2, 'the face in the comment is not one; the } in the string does not end the second');
});

test('each caller gets its own copy', () => {
  const a = cssAtRuleBlocks(SHEET, 'font-face');
  a[0][0] = -1;
  a.pop();
  assert.deepEqual(cssAtRuleBlocks(SHEET, 'font-face'), [[0, 25, 10], [63, 82, 73]]);
});

test('another name or another sheet reads afresh', () => {
  assert.deepEqual(cssAtRuleBlocks(SHEET, 'media'), [[43, 63, 55]]);
  const before = tokenWork.parses;
  assert.deepEqual(cssAtRuleBlocks('@font-face{}', 'font-face'), [[0, 12, 10]]);
  assert.ok(tokenWork.parses > before);
});
