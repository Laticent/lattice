// `positional-css-as-written` (lib/authoring/lint-core.js `findPositionalAsWritten`): a rule that picks a slide by its
// neighbor, which no export can place, is named at its line; a rule that picks a slide by its place is not.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../../lib/authoring/lint-core.js');

const vocab = { names: new Set(), modifiers: new Set() };

const ours = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'positional-css-as-written').map((f) => [f.slide, f.line]);

test('a neighbor rule in the front matter style is named at its line', () => {
  const src = '---\npalette: indaco\nstyle: |\n  section + section h1 { color: red }\n  section:nth-of-type(2) h1 { color: blue }\n---\n\n# One\n\n---\n\n# Two\n';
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

test('a `<style>` shown in a code fence, or commented out, is not read: neither renders a rule', () => {
  const fenced = '# One\n\n---\n\n```html\n<style>\nsection + section h1 { color: red }\n</style>\n```\n';
  const commented = '# One\n\n<!--\n<style>section + section h1 { color: red }</style>\n-->\n';
  assert.deepEqual(ours(fenced), []);
  assert.deepEqual(ours(commented), []);
});

test('each reason the rewrite gives has its own words; an unreadable count says so', () => {
  const words = (css) => core.lintTextWith(`# One\n\n<style>\n${css}\n</style>\n`, vocab).filter((f) => f.rule === 'positional-css-as-written').map((f) => f.message);
  assert.match(words('section + section h1 { color: red }')[0], /picks a slide by its neighbor \(`\+`\)/);
  assert.match(words('section:has(+ section) h1 { color: red }')[0], /picks a slide by its neighbor \(`:has/);
  assert.match(words('section:nth-child(2 of .x) h1 { color: red }')[0], /among those that match a selector/);
  const odd = words('section:nth-of-type(\\32) h1 { color: red }')[0];
  assert.match(odd, /counts slides in a form Lattice does not read/);
  assert.doesNotMatch(odd, /match a selector/);
});

test('a `<style>` written inside a paragraph is read: the engine applies it too', () => {
  assert.deepEqual(ours('# One\n\n---\n\nText <style>section + section h1 { color: red }</style> inline\n'), [[2, 'Text <style>section + section h1 { color: red }</style> inline']]);
});

test('a `<style>` shown in a code span is not read: it renders as code text', () => {
  assert.deepEqual(ours('# One\n\n---\n\nUse `<style>section + section h1 { color: red }</style>` to style.\n'), []);
});
