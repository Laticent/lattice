/**
 * The engine's import patterns (themes.js THEME_NAME_IMPORT_RE, css.js THEME_IMPORT_RE and URL_IMPORT_RE) act only on a
 * real `@import` rule, read by the CSS tokenizer (lib/engine/real-imports.js, Segno P5c). A pattern alone matched text CSS
 * never reads as a rule: `content:"@import 'onyx';"` spliced a registered palette into a string, `@import 'lattice'` in a
 * string inlined the whole base sheet there, and a url or an escaped `\@` did the same. Real imports splice exactly as before.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ThemeStore } = require('../../../lib/engine/themes.js');
const { composeCss, hoistImports } = require('../../../lib/engine/css.js');

const store = new ThemeStore();
store.add('/* @theme pal */ :root{--pal:1}');
const spliced = (css) => store.resolveThemeImports(css, new Set()).includes('--pal');

test('a theme name in a string, a url or after an escaped @ is not an import', () => {
  for (const css of [':root{} section::after{content:"@import \'pal\';"}', ':root{} \\@import \'pal\';', ":root{--a:url(x'@import 'pal';)}"]) {
    assert.equal(spliced(css), false, css);
  }
});

test('a real theme-name import still splices, in every spelling it did', () => {
  for (const css of ["@import 'pal';", '@import "pal";', "@import'pal';:root{}", "@import 'pal'"]) assert.equal(spliced(css), true, css);
});

test('the base is inlined for a real @import lattice only, and a url import hoists only when real', () => {
  const base = '.BASE{color:red}';
  assert.equal(composeCss({ themeCss: ':root{} section::after{content:"@import \'lattice\';"}', baseLatticeCss: base }).includes('.BASE'), false);
  assert.equal(composeCss({ themeCss: "@import 'lattice';", baseLatticeCss: base }).includes('.BASE'), true);
  assert.equal(hoistImports('a{content:"@import url(x.css);"}'), 'a{content:"@import url(x.css);"}', 'text in a string stays where it is');
  assert.match(hoistImports('a{color:red}\n@import url(x.css);'), /^@import url\(x\.css\);/, 'a real one hoists');
});

test('a rejected look-alike cannot hide a real url import after it (the #3746 red team)', () => {
  const out = hoistImports('@import "lattice";\nsection{content:"@import url(a)"}\n@import url("data:text/css,x");');
  assert.match(out, /^@import url\("data:text\/css,x"\);/, 'the real one hoists');
  assert.match(out, /content:"@import url\(a\)"/, 'the look-alike stays where it is');
});

test('a hoisted import ends at its own `;`, not at one inside a string (the #3746 red team, round 2)', () => {
  // The pattern's `[^;]*;` cut at the string's `;`, and the hoisted half opened a string that swallowed every rule after.
  const out = hoistImports('section{color:red} @import url(./ok.css) supports(content:";"); section{color:blue}');
  assert.equal(out, '@import url(./ok.css) supports(content:";");\nsection{color:red}  section{color:blue}');
  assert.equal(hoistImports('a{} @import url(x.css);\n@import "y.css" screen; b{}'), '@import url(x.css);\n@import "y.css" screen;\na{} \n b{}');
});

test('an import with no `;` of its own is left where it is (the #3746 red team, round 3)', () => {
  // An unclosed `(` runs the prelude to the end of the sheet; hoisting it carried every rule after it to the top.
  assert.equal(hoistImports('a{} @import url(./a.css) ( ; b{}'), 'a{} @import url(./a.css) ( ; b{}');
});

test('a `{` at the top level cuts an import, so it is not hoisted (the #3746 checker)', () => {
  assert.equal(hoistImports('a{} @import url(x.css) {color:red} b{c:d;}'), 'a{} @import url(x.css) {color:red} b{c:d;}');
});
