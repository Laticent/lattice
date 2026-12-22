// `positional-css-as-written` (lib/authoring/lint-core.js `findPositionalAsWritten`): a rule that picks a slide by its
// neighbor, which no export can place, is named at its line; a rule that picks a slide by its place is not.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../../lib/authoring/lint-core.js');

const vocab = { names: new Set(), modifiers: new Set() };

const ours = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'positional-css-as-written').map((f) => [f.slide, f.line]);

test('a neighbor rule in the front matter style is named at its line', () => {
  const src = '---\ntheme: indaco\nstyle: |\n  section + section h1 { color: red }\n  section:nth-of-type(2) h1 { color: blue }\n---\n\n# One\n\n---\n\n# Two\n';
  assert.deepEqual(ours(src), [[0, 'section + section h1 { color: red }']]);
});

test('each refused shape in a slide style block is named, on its slide', () => {
  const src = '# One\n\n---\n\n<style>\nsection:first-of-type ~ section p { display: none }\nsection:has(+ section) h1 { color: red }\nsection:nth-child(2 of .x) h1 { color: red }\n</style>\n\n# Two\n';
  const got = ours(src);
  assert.deepEqual(got.map(([slide]) => slide), [2, 2, 2]);
  assert.deepEqual(got.map(([, line]) => line), ['section:first-of-type ~ section p { display: none }', 'section:has(+ section) h1 { color: red }', 'section:nth-child(2 of .x) h1 { color: red }']);
});

test('a rule that picks a slide by its place, or by a class, is not named', () => {
  const src = '---\nstyle: |\n  section:nth-of-type(3) h1 { color: red }\n  section:last-of-type h1 { color: red }\n  section.closing h1 { color: red }\n---\n\n# One\n';
  assert.deepEqual(ours(src), []);
});

test('a deck with no CSS of its own is not read', () => {
  assert.deepEqual(ours('# One\n\n---\n\n# Two\n'), []);
});
