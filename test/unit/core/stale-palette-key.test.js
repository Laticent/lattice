'use strict';
// The stale `theme:` key (engineering/decisions/2026-12-16-vocabulary-rename.md §3.1): the Studio's rewrite on open
// (lib/core/settings-block-fold.js `renameStalePaletteKey`) and the linter's `key-renamed` fix must give the same deck, and a Marp bundle's
// `theme:` (Marp's key) is never touched.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renameStalePaletteKey } = require('../../../lib/core/settings-block-fold');
const lint = require('../../../lib/authoring/lint-core');
const { withRuntimeScripts } = require('../../../lib/export/marp-bundle');

const lintFix = (src) => {
  const found = lint.lintTextWith(src, {}).filter((f) => f.rule === 'key-renamed');
  return { found, fixed: found.length ? lint.applyAllFixes(src, found, {}) : src };
};

const CASES = [
  ['renames the key in place, value and comment kept', '---\ntheme: indaco # brand\npagination: false\n---\n\n# A\n', '---\npalette: indaco # brand\npagination: false\n---\n\n# A\n'], // rename-vocabulary: keep
  ['a deck that also sets palette: keeps it, and the old line goes', '---\npalette: cuoio\ntheme: indaco\n---\n\n# A\n', '---\npalette: cuoio\n---\n\n# A\n'], // rename-vocabulary: keep
  ['two theme: lines: the last is renamed and the other goes, in one pass', '---\ntheme: a\nclass: x\ntheme: b\n---\n# A\n', '---\nclass: x\npalette: b\n---\n# A\n'], // rename-vocabulary: keep
  ['CRLF and a spaced colon', '---\r\ntheme : indaco\r\n---\r\n# A\r\n', '---\r\npalette : indaco\r\n---\r\n# A\r\n'], // rename-vocabulary: keep
];

for (const [name, src, want] of CASES) {
  test(`stale theme: ${name}`, () => {
    assert.equal(renameStalePaletteKey(src), want, 'the Studio rewrite');
    const { found, fixed } = lintFix(src);
    assert.equal(found.length, 1, 'the lint reports it once');
    assert.equal(found[0].severity, 'error');
    assert.equal(fixed, want, 'the lint --fix gives the same deck');
    assert.equal(renameStalePaletteKey(want), want, 'and the rewrite is done once');
  });
}

test('stale theme: an empty palette: beside it is left for the author, by both', () => {
  const src = '---\npalette:\ntheme: indaco\n---\n# A\n'; // rename-vocabulary: keep
  assert.equal(renameStalePaletteKey(src), src);
  assert.equal(lintFix(src).found[0].autofixable, false);
});

test('stale theme: no front matter, no theme:, a nested theme: and a Marp bundle are untouched', () => {
  for (const src of [
    '# A\n',
    '---\npalette: indaco\n---\n# A\n',
    '---\nstyle: |\n  theme: x\n---\n# A\n',
    withRuntimeScripts('---\npalette: indaco\n---\n# A\n'),
  ]) {
    assert.equal(renameStalePaletteKey(src), src, JSON.stringify(src.slice(0, 40)));
    assert.equal(lintFix(src).found.length, 0, `no finding: ${JSON.stringify(src.slice(0, 40))}`);
  }
});
