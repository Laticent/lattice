'use strict';
// The stale `theme:` key (engineering/decisions/2026-12-16-vocabulary-rename.md §3.1): the Studio's rewrite on open
// (lib/core/stale-palette-key.js `renameStalePaletteKey`) and the linter's `key-renamed` fix must give the same deck, and a Marp bundle's
// `theme:` (Marp's key) is never touched.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renameStalePaletteKey } = require('../../../lib/core/stale-palette-key');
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
    // One finding per old line: the one renamed, and each other one deleted (lib/core/stale-palette-key.js `stalePaletteEdits`).
    assert.equal(found.length, src.split('\n').filter((l) => /^theme\s*:/.test(l)).length, 'the lint reports each old line once'); // rename-vocabulary: keep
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

test('stale theme: a palette: line that is only a comment is empty too, so the old line stays for the author', () => {
  // The checker's finding on #4403: the engine's scalar reader keeps a `#` that opens the value, so `palette: # later`
  // read as a palette, the old line "lost" to it, and both the Studio and --fix deleted `indaco`, the one color named.
  for (const src of ['---\ntheme: indaco\npalette: # pick one later\n---\n# A\n', '---\ntheme: indaco\npalette:   #x\n---\n# A\n']) { // rename-vocabulary: keep
    assert.equal(renameStalePaletteKey(src), src);
    assert.equal(lintFix(src).found[0].autofixable, false);
  }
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

// `theme:` names the whole look now (engineering/decisions/2026-12-16-vocabulary-rename.md §3.2): a value that is a theme
// name is the live key, and neither the Studio nor the lint moves it. Palette and theme names never overlap.
test('a theme name on theme: is the live key: left alone by both', () => {
  for (const src of [
    '---\ntheme: editorial\n---\n# A\n',
    '---\ntheme: Brand # the look\n---\n# A\n',
    "---\ntheme: 'minimal'\n---\n# A\n",
    '---\npalette: indaco\ntheme: classic\n---\n# A\n',
    '---\r\ntheme : editorial\r\n---\r\n# A\r\n',
  ]) {
    assert.equal(renameStalePaletteKey(src), src, `the Studio leaves ${JSON.stringify(src)}`);
    assert.equal(lintFix(src).found.length, 0, `the lint leaves ${JSON.stringify(src)}`);
  }
});

test('the old preset: key is renamed theme:, value and comment kept', () => {
  const src = '---\npreset: editorial # look\n---\n# A\n'; // rename-vocabulary: keep
  const { found, fixed } = lintFix(src);
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'error');
  assert.equal(fixed, '---\ntheme: editorial # look\n---\n# A\n');
  assert.equal(lintFix(fixed).found.length, 0, 'and the fixed deck is clean');
});

// `preset:` beside a stale `theme:` (a palette name): the look must survive `--fix`, in every order the lines can sit.
// `applyAllFixes` runs the fix driver to a fixed point, the way `lattice lint --fix` does.
test('preset: beside a stale theme: keeps the look: theme: brand, palette: cuoio, in every order', () => {
  const v = { themeNames: ['classic', 'editorial', 'brand', 'minimal'], paletteNames: ['cuoio', 'indaco'] };
  const read = (src) => {
    const fm = src.split('---\n')[1];
    return Object.fromEntries(fm.trim().split('\n').map((l) => l.split(': ')));
  };
  for (const [src, want] of [
    ['---\npreset: brand\ntheme: cuoio\n---\n# A\n', { theme: 'brand', palette: 'cuoio' }], // rename-vocabulary: keep
    ['---\ntheme: cuoio\npreset: brand\n---\n# A\n', { theme: 'brand', palette: 'cuoio' }], // rename-vocabulary: keep
    ['---\npreset: brand\npalette: indaco\ntheme: cuoio\n---\n# A\n', { theme: 'brand', palette: 'indaco' }], // rename-vocabulary: keep
  ]) {
    const fixed = lint.applyAllFixes(src, v);
    assert.deepEqual(read(fixed), want, `${JSON.stringify(src)} → ${JSON.stringify(fixed)}`);
    assert.equal(lint.applyAllFixes(fixed, v), fixed, 'a fixed point');
    assert.equal(lint.lintTextWith(fixed, v).filter((f) => f.rule === 'key-renamed' || f.rule === 'unknown-theme').length, 0);
  }
});

// The Studio's rewrite on open matches the lint: only a `theme:` line that names no theme is renamed or deleted.
test('a live theme: beside a stale one: the Studio keeps the look, as the lint does', () => {
  for (const [src, want] of [
    ['---\ntheme: editorial\ntheme: indaco\n---\n# A\n', '---\ntheme: editorial\npalette: indaco\n---\n# A\n'], // rename-vocabulary: keep
    ['---\ntheme: editorial\npalette: cuoio\ntheme: indaco\n---\n# A\n', '---\ntheme: editorial\npalette: cuoio\n---\n# A\n'], // rename-vocabulary: keep
  ]) {
    assert.equal(renameStalePaletteKey(src), want, 'the Studio rewrite');
    assert.equal(lint.applyAllFixes(src, {}), want, 'the lint --fix');
  }
});

// `theme: Indaco` is the old palette key in any case: key-renamed moves it, and unknown-theme stays quiet.
test('a palette name in another case on theme: is the old key, not an unknown theme', () => {
  const v = { themeNames: ['classic', 'editorial', 'brand', 'minimal'], paletteNames: ['cuoio', 'indaco'] };
  const src = '---\ntheme: Indaco\n---\n# A\n'; // rename-vocabulary: keep
  assert.deepEqual(lint.lintTextWith(src, v).map((f) => f.rule).filter((r) => r === 'key-renamed' || r === 'unknown-theme'), ['key-renamed']);
  assert.equal(renameStalePaletteKey(src), lint.applyAllFixes(src, {}), 'the Studio and the lint agree');
});

// ONE `theme:` LINE, ONE FIXER (lib/core/stale-palette-key.js `themeLineKind`): a theme is the live key; a known
// palette, or a word close to no theme, is the old color key (`key-renamed` → `palette:`); a near miss of a theme is a
// typo (`unknown-theme`'s fix; the Studio leaves it). `lint --fix` runs to a fixed point; the Studio rewrite is given
// the same palette list the lint has. Where the two differ it is by design, and the row says why.
test('the theme: decision table: lint --fix and the Studio rewrite, every case to a fixed point', () => {
  const vocabOf = require('../../../lib/authoring/lint').buildVocab;
  const base = vocabOf();
  const fm = (body) => `---\nheader: "Q3"\n${body}\n---\n\n# A\n`;
  const rows = [
    // [front matter, lint --fix, Studio rewrite (same as lint unless given), extra installed palettes]
    ['theme: verde', 'palette: verde'], // rename-vocabulary: keep
    ['theme: Indaco', 'palette: indaco'], // rename-vocabulary: keep
    ['theme: brina', 'palette: brina'], // a palette two edits from `brand`: palettes are checked first // rename-vocabulary: keep
    ['theme: indaco\ntheme: editorial', 'palette: indaco\ntheme: editorial'], // rename-vocabulary: keep
    ['theme: indaco\ntheme: editorial\ntheme: verde', 'theme: editorial\npalette: verde'], // rename-vocabulary: keep
    ['theme: MyBrand', 'palette: mybrand', null, ['mybrand']], // an installed palette, never `theme: brand` // rename-vocabulary: keep
    // A near miss of a theme: the lint fixes the look; the Studio leaves the author's line.
    ['theme: MyBrand', 'theme: brand', 'theme: MyBrand'],
    ['theme: editoral', 'theme: editorial', 'theme: editoral'],
    // `preset:` is the lint's alone: a near miss is renamed and then fixed; a word near no theme applied nothing and goes.
    ['preset: editoral', 'theme: editorial', 'preset: editoral'], // rename-vocabulary: keep
    ['preset: nosuch', '', 'preset: nosuch'], // rename-vocabulary: keep
  ];
  for (const [body, lintWant, studioWant, extra = []] of rows) {
    const v = { ...base, paletteNames: [...base.paletteNames, ...extra] };
    const src = fm(body);
    const want = (b) => (b ? fm(b) : '---\nheader: "Q3"\n---\n\n# A\n');
    const fixed = lint.applyAllFixes(src, v);
    assert.equal(fixed, want(lintWant), `lint --fix ${JSON.stringify(body)}`);
    assert.equal(lint.applyAllFixes(fixed, v), fixed, `a fixed point: ${JSON.stringify(body)}`);
    assert.equal(renameStalePaletteKey(src, v.paletteNames), want(studioWant ?? lintWant), `the Studio ${JSON.stringify(body)}`);
    // One fixer per line: never both `unknown-theme` and `key-renamed` on the same `theme:` line.
    const found = lint.lintTextWith(src, v).filter((f) => f.rule === 'unknown-theme' || (f.rule === 'key-renamed' && f.classToken === 'theme'));
    const lines = found.map((f) => f.line);
    assert.equal(new Set(lines).size, lines.length, `one fixer per line: ${JSON.stringify(body)} → ${found.map((f) => f.rule).join(', ')}`);
  }
});
