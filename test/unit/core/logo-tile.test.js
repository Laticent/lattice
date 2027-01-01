/**
 * The tile a logo needs (lib/core/logo-tile.js; engineering/decisions/2027-01-01-logo-tiles.md §2). Pictures are drawn
 * here as pixels, so no browser is needed.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { TURN, factsFromPixels, groundOf, sizeFor, stampOf, steadySvg } = require('../../../lib/core/logo-tile.js');
const { hexToOklab, oklabToLinearRgb, relativeLuminance } = require('../../../lib/core/color.js');
const { resolveTokenExpr } = require('../../../lib/core/resolve-token-expr');
const { themeEntries } = require('../../../lib/palette/files.js');

const REPO = path.join(__dirname, '..', '..', '..');
const ratio = (p, q) => (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);

/** A 60 × 40 picture: `paint(x, y)` answers `[r, g, b, a]`, or nothing for a clear pixel. */
function picture(paint, w = 60, h = 40) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y) || [0, 0, 0, 0], (y * w + x) * 4);
  return factsFromPixels(data, w, h);
}
const inside = (x, y, m = 8) => x >= m && x < 60 - m && y >= m && y < 40 - m;
const mark = (...rgb) => picture((x, y) => inside(x, y) && [...rgb, 255]);

describe('the ground a logo gets', () => {
  test('a dark logo gets a light tile, a light one a deep tile', () => {
    assert.equal(mark(20, 20, 20).ground, 'light');
    assert.equal(mark(255, 255, 255).ground, 'deep');
    assert.equal(mark(255, 205, 0).ground, 'deep');
  });
  test('black and white side by side get the middle tile, which leans nowhere', () => {
    const f = picture((x, y) => inside(x, y) && (x < 30 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    assert.deepEqual(f, { ground: 'mid', whole: true, a: 0, b: 0 });
  });
  test('white letters inside a dark badge do not touch the tile, so the badge alone decides', () => {
    const f = picture((x, y) => inside(x, y) && (inside(x, y, 15) ? [255, 255, 255, 255] : [20, 40, 90, 255]));
    assert.equal(f.ground, 'light');
  });
  test('the rim of a hole touches the tile: a white ring round a clear middle counts', () => {
    const f = picture((x, y) => inside(x, y) && !inside(x, y, 15) && [255, 255, 255, 255]);
    assert.equal(f.ground, 'deep');
  });
  test('a file with a background of its own keeps it, also when its last row is partly clear', () => {
    const f = picture((_x, y) => [240, 236, 228, y === 39 ? 120 : 255]);
    assert.deepEqual(f, { ground: 'own', own: '#f0ece4', a: 0, b: 0, whole: true });
  });
  test('a see-through logo is judged by what shows over the tile', () => {
    assert.equal(picture((x, y) => inside(x, y) && [0, 0, 0, 200]).ground, 'light');
    assert.equal(picture((x, y) => inside(x, y) && [255, 255, 255, 200]).ground, 'deep');
  });
  test('two middle tones no ground can serve get the ground most of the edge stands out from, and say so', () => {
    const f = picture((x, y) => inside(x, y) && (x < 24 ? [150, 150, 150, 255] : [70, 70, 70, 255]));
    assert.deepEqual([f.ground, f.whole], ['light', false]);
  });
  test('a picture with nothing in it has no answer', () => assert.equal(picture(() => null), null));
});

describe('the lean', () => {
  test('a gray logo has none; a red one leans to red by a fixed most', () => {
    assert.deepEqual([mark(90, 90, 90).a, mark(90, 90, 90).b], [0, 0]);
    const red = mark(150, 10, 20);
    assert.ok(red.a > 0.015 && Math.abs(Math.hypot(red.a, red.b) - 0.022) < 1e-6, JSON.stringify(red));
  });
  test('the stamp holds no color, except a file’s own background', () => {
    assert.deepEqual(stampOf({ ground: 'light', a: 0.02, b: -0.00001 }), { tile: 'light', style: '--tile-a:0.02;--tile-b:0' });
    assert.deepEqual(stampOf({ ground: 'own', own: '#f0ece4' }), { tile: 'own', style: '--tile-own:#f0ece4' });
    assert.equal(stampOf(null), null);
  });
});

describe('one brightness decides between light and deep, in every palette', () => {
  const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
  const source = (name) => {
    if (name === 'feybon') return fs.readFileSync(path.join(REPO, 'lib/base/base.tokens.css'), 'utf8');
    const file = path.join(REPO, 'palettes', name, `${name}.css`);
    if (!fs.existsSync(file)) return '';
    const css = strip(fs.readFileSync(file, 'utf8'));
    return [...css.matchAll(/@import\s+['"]([^'"]+)['"]/g)].map((m) => source(m[1])).join('\n') + css;
  };
  const card = (name, dark) => {
    const vars = Object.create(null);
    for (const m of source(name).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[m[1].slice(2)] = m[2].trim();
    return hexToOklab(resolveTokenExpr('var(--bg-alt)', vars, dark));
  };
  // The tile as §3 of the note makes it in CSS: the card's lightness inside two limits, half its tint, plus the lean.
  const tile = (c, lo, hi, a, b) => relativeLuminance(oklabToLinearRgb({ L: Math.min(hi, Math.max(lo, c.L)), a: c.a / 2 + a, b: c.b / 2 + b }).map((v) => {
    const x = Math.min(1, Math.max(0, v));
    return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
  }));
  const palettes = themeEntries(path.join(REPO, 'palettes')).filter((f) => f.endsWith('.css')).map((f) => f.slice(0, -4));

  test('every lean on every palette', () => {
    assert.ok(palettes.length > 30, `only ${palettes.length} palettes found`);
    for (const name of palettes) {
      const light = card(name, false);
      const deep = card(name, true);
      for (let h = 0; h < 360; h += 3) {
        for (const k of [0, 0.5, 1]) {
          const a = Math.cos((h * Math.PI) / 180) * k;
          const b = Math.sin((h * Math.PI) / 180) * k;
          assert.ok(ratio(tile(light, 0.91, 1, a * 0.022, b * 0.022), TURN) >= 3, `${name}: light tile, lean ${h}°`);
          assert.ok(ratio(tile(deep, 0.27, 0.32, a * 0.042, b * 0.042), TURN) >= 3, `${name}: deep tile, lean ${h}°`);
        }
      }
    }
  });
  test('the middle tile serves the colors the rule sends to it', () => {
    assert.equal(groundOf({ light: [{ y: 0.025, edge: 0.5 }, { y: 0.66, edge: 0.5 }] }).ground, 'mid');
    assert.ok(ratio(0.18, 0.025) >= 3 && ratio(0.18, 0.66) >= 3);
  });
});

test('a logo is looked at with the same number of pixels whatever its shape', () => {
  assert.deepEqual(sizeFor(100, 100), { width: 240, height: 240 });
  assert.deepEqual(sizeFor(1200, 100), { width: 831, height: 69 });
  assert.equal(sizeFor(0, 40), null);
});

test('an SVG’s own dark mode is switched off, and its light rule kept on', () => {
  assert.equal(steadySvg('@media (prefers-color-scheme: dark){a{}} @media screen and ( prefers-color-scheme:LIGHT ){b{}}'), '@media (max-width: 0px){a{}} @media screen and ( min-width: 0px ){b{}}');
  assert.equal(steadySvg('<svg><text>dark</text></svg>'), '<svg><text>dark</text></svg>');
});
