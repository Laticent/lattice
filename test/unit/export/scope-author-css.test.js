/**
 * Unit: lib/export/author-css.js `scopeAuthorCss`, the deck's front-matter `style:` raised for a document that holds the
 * SCOPED engine sheet (the Studio's frames and exports, #4485). Each case is a shape the #4485 red team found the old
 * route (`packTheme`, a theme-sheet brace scanner) wrote wrong: the rule then matched nothing, or matched what the CLI
 * does not. The claim: every top-level slide selector gains `article.lattice ` and nothing else changes.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { scopeAuthorCss } = require('../../../lib/export/author-css.js');

const cases = [
  ['a comment ahead of a rule', '/* house */\nsection h1{color:red}', '\narticle.lattice section h1{color:red}'],
  ['a bare class that names the slide', '.content h1{color:red}', 'article.lattice .content h1{color:red}'],
  ['a nested rule, which resolves against its raised parent', 'section{ & h2{color:red} }', 'article.lattice section{ & h2{color:red} }'],
  ['a brace inside a string', 'h2::before{content:"{"}\nsection h2{color:blue}', 'article.lattice h2::before{content:"{"}\narticle.lattice section h2{color:blue}'],
  ["a slide's own ::after content, which the CLI applies", 'section::after{content:"DRAFT"}', 'article.lattice section::after{content:"DRAFT"}'],
  ['a selector list, each part raised', 'section h2 , li {a:b}', 'article.lattice section h2, article.lattice li{a:b}'],
  ['a comma inside :is() is not a list break', ':is(h1, h2) b{a:b}', 'article.lattice :is(h1, h2) b{a:b}'],
  ['the document itself stays as written', ':root{--a:1}\nhtml body{x:1}\n:where(:root) p{y:1}\nbody > h2{z:1}', ':root{--a:1}\nhtml body{x:1}\n:where(:root) p{y:1}\nbody > h2{z:1}'],
  [
    'a rule that opens on the document takes the prefix after it',
    ':root h2{a:1}\nhtml body .x{b:2}\n:root[data-mode] p, li{c:3}',
    ':root article.lattice h2{a:1}\nhtml body article.lattice .x{b:2}\n:root[data-mode] article.lattice p, article.lattice li{c:3}',
  ],
  ['grouping rules are entered', '@media print{section h2{a:b} @supports (x:y){p{c:d}}}', '@media print{article.lattice section h2{a:b} @supports (x:y){article.lattice p{c:d}}}'],
  [
    'other at-rules stay byte for byte',
    '@font-face{font-family:x;src:url(a)} @keyframes k{from{a:b}to{a:c}} @property --q{syntax:"*";inherits:false} @scope (section){:scope h2{a:b}}',
    '@font-face{font-family:x;src:url(a)} @keyframes k{from{a:b}to{a:c}} @property --q{syntax:"*";inherits:false} @scope (section){:scope h2{a:b}}',
  ],
  ['a statement ahead of a rule', '@import url(x.css);\nsection{a:b}', '@import url(x.css);\narticle.lattice section{a:b}'],
  ['the positional class the rewrite writes', 'section.lattice-pos-n0p3 h2{a:b}', 'article.lattice section.lattice-pos-n0p3 h2{a:b}'],
];

for (const [name, input, want] of cases) {
  test(`scopeAuthorCss: ${name}`, () => {
    assert.equal(scopeAuthorCss(input), want);
  });
}

test('scopeAuthorCss: nothing in, nothing out', () => {
  assert.equal(scopeAuthorCss(''), '');
  assert.equal(scopeAuthorCss(undefined), '');
});

test('scopeAuthorCss: never builds a </style> out of what it was given (HARD RULE #22 is still the sink)', () => {
  // A comment between `<` and `/style>` becomes a space, never a join (stripCssComments).
  assert.doesNotMatch(scopeAuthorCss('p{a:"<"/**//style>"}'), /<\/style/i);
});
