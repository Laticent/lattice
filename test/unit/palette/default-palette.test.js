/**
 * Unit: one default palette, on every path.
 *
 * A deck that names no theme rendered in indaco through the CLI chain and the Marp and Studio
 * exports, and in cuoio through the default CSS bundle and the Playground (#1895). The owner set
 * cuoio as the default (2026-12-04). `lib/core/default-palette.js` declares it once; this file
 * fails if any path falls back to a different palette.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const { DEFAULT_PALETTE } = require('../../../lib/core/default-palette');

describe('default palette', () => {
  test('the declared default is cuoio, the owner\'s choice', () => {
    assert.equal(DEFAULT_PALETTE, 'cuoio');
    assert.ok(fs.existsSync(path.join(ROOT, 'palettes', DEFAULT_PALETTE, `${DEFAULT_PALETTE}.css`)), 'the default names a shipped theme');
  });

  test('the CLI chain falls back to it', () => {
    const { resolvePalette, DEFAULT } = require('../../../lib/core/resolve-palette');
    assert.equal(DEFAULT, DEFAULT_PALETTE);
    assert.deepEqual(resolvePalette({ md: '# No theme\n', env: {} }), { name: DEFAULT_PALETTE, source: 'default' });
  });

  test('the deck-settings table reports it as the palette default', () => {
    const { deckSetting } = require('../../../lib/core/deck-settings');
    assert.equal(deckSetting('palette').default, DEFAULT_PALETTE);
  });

  test('the default CSS bundle is built from it', () => {
    assert.equal(require('../../../tools/build-default-bundle').DEFAULT_THEME, DEFAULT_PALETTE);
  });

  // The Marp export, the Studio export and the Playground fall back inside large functions that a
  // unit test cannot reach without a browser. They read DEFAULT_PALETTE; this scan fails if any
  // source falls back to a palette literal other than the default (`x || 'indaco'`).
  test('no source falls back to another palette literal', () => {
    const themes = fs.readdirSync(path.join(ROOT, 'palettes'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    const fallback = new RegExp(String.raw`(\|\||\?\?)\s*['"\`](${themes.join('|')})['"\`]`, 'g');
    const SKIP = new Set(['node_modules', 'dist', '.astro', 'e2e', 'test']);
    const files = [path.join(ROOT, 'lattice.js')];
    const walk = (dir) => {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP.has(d.name)) continue;
        const p = path.join(dir, d.name);
        if (d.isDirectory()) walk(p);
        else if (/\.(c|m)?[jt]sx?$|\.astro$/.test(d.name) && !/\.test\.|\.spec\./.test(d.name)) files.push(p);
      }
    };
    for (const dir of ['lib', 'tools', 'docs/src']) walk(path.join(ROOT, dir));
    const found = [];
    for (const file of files) {
      for (const m of fs.readFileSync(file, 'utf8').matchAll(fallback)) {
        if (m[2] !== DEFAULT_PALETTE) found.push(`${path.relative(ROOT, file)}: ${m[0]}`);
      }
    }
    assert.deepEqual(found, [], 'fall back to DEFAULT_PALETTE (lib/core/default-palette.js), not a palette literal');
  });
});
