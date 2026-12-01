/**
 * The component gate's rule walk (lib/layout/gate.js `eachRule`, behind `findUnscopedSelectors` and `gateCss`) reads the
 * CSS tokenizer's tokens (Segno P5c), so a rule boundary is one only where CSS draws it. The hand-written walk matched
 * braces by count: an escaped `\{` opened a block and a `}` inside a `(` block closed one, so a top-level rule was read as
 * nested and passed. Chromium applied it to every slide (the P5c scope oracle: 315 of 3,000 accepted sheets escaped their
 * class before this change, 0 of 6,000 after, over two seeds).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { gateCss, findUnscopedSelectors } = require('../../../lib/layout/gate.js');

const unscoped = (css) => findUnscopedSelectors(css, 'xq').map((s) => s.selector);

test('an escaped brace opens no block, so the rule after it is read at the top level and refused', () => {
  for (const junk of ['\\{', '\\{x', '\\{;', 'a:b*/,\\{', '\\"\\{section', ')\\{', '\\{\n']) {
    const css = `section.xq .a{color:var(--fg);--q:${junk}} section{visibility:hidden}`;
    assert.deepEqual(unscoped(css), ['section'], JSON.stringify(junk));
    assert.equal(gateCss(css, 'xq').ok, false, JSON.stringify(junk));
  }
});

test('a brace inside a string or a ( block is not a rule boundary, as CSS reads it', () => {
  assert.deepEqual(unscoped('section.xq .a{content:"}"} section{x:y}'), ['section'], 'a string ends nothing');
  // `(` consumes to its own `)`, `}` included, so the second "rule" is part of the first value: there is no rule to refuse.
  assert.deepEqual(unscoped('section.xq .a{--q:(}} section{visibility:hidden}'), []);
  assert.deepEqual(unscoped('section.xq .a{--q:[}} section{visibility:hidden}'), []);
});

test('nested @media and @supports rules are still read, and a scoped sheet passes', () => {
  assert.deepEqual(unscoped('section.xq .a{color:red} @media x{section.xq .b{color:red} .leak{color:red}}'), ['.leak']);
  assert.deepEqual(unscoped('@supports (a:b){@media x{.deep{color:red}}}'), ['.deep']);
  assert.deepEqual(unscoped('section.xq .a{color:red} section.xq .b:is(.c,.d){color:blue}'), []);
  assert.equal(gateCss('section.xq .a{color:var(--fg)}', 'xq').ok, true);
});

test('every at-rule that holds rules is entered, by its real name, and an unknown one fails closed (the #3746 trio)', () => {
  // Each wraps `section{visibility:hidden}`, and Chromium applied it to every slide past the old walk, which named an
  // at-rule by splitting its head on whitespace and entered only a literal `@media` or `@supports`.
  for (const at of ['@media(min-width:1px)', '@supports(display:grid)', '@layer foo', '@layer', '@container (min-width:0px)',
    '@scope (body)', '@\\6d edia screen', '@MEDIA x', '@starting-style', '<!-- @supports selector(.xq)']) {
    const css = `section.xq .a{color:var(--fg)} ${at} {section{visibility:hidden}}`;
    assert.deepEqual(unscoped(css), ['section'], at);
    assert.equal(gateCss(css, 'xq').ok, false, at);
  }
  assert.deepEqual(unscoped('section.xq .a{color:red} @unknown x {section{color:red}}'), ['@unknown x'], 'an unknown at-rule fails closed');
  let deep = 'section{visibility:hidden}';
  for (let i = 0; i < 40; i++) deep = `@media all{${deep}}`;
  assert.equal(gateCss(`section.xq .a{color:red} ${deep}`, 'xq').ok, false, 'past the nesting cap it fails closed');
  assert.equal(gateCss('section.xq .a{color:var(--fg)} @keyframes k{from{opacity:0}to{opacity:1}}', 'xq').ok, true, 'keyframes hold no selector');
});
