'use strict';
// The leaf list of theme names (lib/core/theme-names.js) is the theme table's keys, so the names a palette may not take
// are exactly the names `theme:` reads.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { THEME_NAMES } = require('../../../lib/core/theme-names');
const { DECK_THEMES } = require('../../../lib/core/front-matter-key');

test('the leaf theme names are the theme table, in order', () => {
  assert.deepEqual([...THEME_NAMES], Object.keys(DECK_THEMES));
});

test('a theme\'s house-default palette leaves the palette to a surface with its own; any other palette does not', () => {
  const { themeValue, themeValueOverSite, withThemeTable } = require('../../../lib/core/front-matter-key');
  const { DEFAULT_PALETTE } = require('../../../lib/core/default-palette');
  for (const name of THEME_NAMES) {
    assert.equal(themeValue(name, 'palette'), DEFAULT_PALETTE, `${name} names the house default, which the command line renders`);
    assert.equal(themeValueOverSite(name, 'palette'), null, `${name} leaves the palette to the Studio's site palette`);
  }
  assert.equal(themeValueOverSite('editorial', 'finish'), 'ledger', 'every other key is the theme\'s');
  withThemeTable({ ...DECK_THEMES, probe: { label: 'Probe', desc: '', values: { palette: 'atelier' } } }, () => {
    assert.equal(themeValueOverSite('probe', 'palette'), 'atelier');
  });
});
