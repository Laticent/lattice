'use strict';
// `latticeplot-fence` (lib/authoring/rules.md, pre-1.0 migration rules): the function plot's pre-1.0 fence name is
// reported and renamed. Failing arms: drop `findLatticeplotFences` from the lint run and the first test fails; drop
// the outer-fence tracking and the quoted copy is reported (the second test fails).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../../lib/authoring/lint-core.js');
const { buildVocab } = require('../../../lib/authoring/lint');

const vocab = buildVocab();
const deck = (body) => `---\npalette: indaco\n---\n\n## Growth bends after the second quarter\n\n${body}\n`;
const found = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'latticeplot-fence');

test('a ```latticeplot fence is an error the fix renames to ```functionplot', () => {
  const src = deck('```latticeplot\n{ "data": [{ "fn": "x^2" }] }\n```');
  const [f] = found(src);
  assert.equal(f.severity, 'error');
  assert.equal(f.autofixable, true);
  const fixed = core.applyAllFixes(src, vocab);
  assert.match(fixed, /^```functionplot$/m);
  assert.doesNotMatch(fixed, /latticeplot/);
  assert.deepEqual(found(fixed), []);
});

test('a copy quoted inside another fence is code, and ```functionplot is clean', () => {
  assert.deepEqual(found(deck('````md\n```latticeplot\n{}\n```\n````')), []);
  assert.deepEqual(found(deck('```functionplot\n{}\n```')), []);
  assert.deepEqual(found(deck('```latticeplotter\n{}\n```')), []);
});

test('the engine draws ```latticeplot as a plain code block', () => {
  const { render } = require('../../../lib/engine');
  assert.match(render(deck('```latticeplot\n{}\n```')).html, /<pre/);
});

// The checker on #3873: an opener right after another fence's closing line is still an opener. Failing arm: test the
// previous line's fenced flag instead of fenceOpenerLines, and the fix is silently skipped.
test('a ```latticeplot fence right after another fence is fixed too', () => {
  const src = deck('```js\na\n```\n```latticeplot\n{}\n```');
  const out = core.fixAllDetailed(src, vocab);
  assert.match(out.text, /^```functionplot$/m);
  assert.deepEqual(found(out.text), []);
});
