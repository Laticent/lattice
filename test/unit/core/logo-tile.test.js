/**
 * The tile a logo needs (lib/core/logo-tile.js; engineering/decisions/2027-01-01-logo-tiles.md §2). Pictures are drawn
 * here as pixels, so no browser is needed.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cornerBox, cornerStyle, TILE_ASPECT, TURN, factsFromPixels, groundOf, placeOf, sizeFor, stampOf, steadySvg } = require('../../../lib/core/logo-tile.js');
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

const near = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

describe('the ground a logo gets', () => {
  test('a dark logo gets a light tile, a light one a deep tile', () => {
    assert.equal(mark(20, 20, 20).ground, 'light');
    assert.equal(mark(255, 255, 255).ground, 'deep');
    assert.equal(mark(255, 205, 0).ground, 'deep');
  });
  test('black and white side by side get the middle tile, which leans nowhere', () => {
    const f = picture((x, y) => inside(x, y) && (x < 30 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    assert.deepEqual([f.ground, f.whole, f.a, f.b], ['mid', true, 0, 0]);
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
    assert.deepEqual([f.ground, f.own, f.a, f.b, f.whole], ['own', '#f0ece4', 0, 0, true]);
  });
  test('a see-through logo is judged by what shows over the tile', () => {
    assert.equal(picture((x, y) => inside(x, y) && [0, 0, 0, 200]).ground, 'light');
    assert.equal(picture((x, y) => inside(x, y) && [255, 255, 255, 200]).ground, 'deep');
  });
  test('two middle tones no ground can serve get the ground most of the logo stands out from, and say so', () => {
    const f = picture((x, y) => inside(x, y) && (x < 24 ? [150, 150, 150, 255] : [70, 70, 70, 255]));
    assert.deepEqual([f.ground, f.whole], ['light', false]);
  });
  test('a thin light ring with the longer edge does not outvote the mark it belongs to: Feybon’s own logo', () => {
    assert.deepEqual(groundOf({ light: [{ y: 0.043, area: 0.26, edge: 0.39 }, { y: 0.93, area: 0.16, edge: 0.61 }] }), { ground: 'light', whole: false });
  });
  test('a picture with nothing in it has no answer', () => assert.equal(picture(() => null), null));
});

describe('the lean', () => {
  test('a gray logo has none; a red one leans to red by a fixed most', () => {
    assert.deepEqual([mark(90, 90, 90).a, mark(90, 90, 90).b], [0, 0]);
    const red = mark(150, 10, 20);
    assert.ok(red.a > 0.015 && Math.abs(Math.hypot(red.a, red.b) - 0.022) < 1e-6, JSON.stringify(red));
  });
  test('two colors of nearly the same weight cancel, and a few pixels cannot flip the lean', () => {
    const two = (at) => factsFromPixels(Uint8ClampedArray.from({ length: 60 * 40 * 4 }, (_, i) => {
      const x = (i >> 2) % 60;
      const y = Math.floor((i >> 2) / 60);
      if (x < 6 || x >= 54 || y < 8 || y >= 32) return 0;
      return (x < at ? [30, 60, 160, 255] : [120, 84, 0, 255])[i % 4];
    }), 60, 40);
    const [p, q] = [two(26), two(27)];
    assert.ok(Math.hypot(p.a - q.a, p.b - q.b) < 0.008, JSON.stringify([p, q]));
    assert.ok(two(46).b < -0.015 && two(12).b > 0.008, 'a clear main color still leads');
  });
  test('the stamp holds no color, except a file’s own background', () => {
    assert.deepEqual(stampOf({ ground: 'light', a: 0.02, b: -0.00001 }), { tile: 'light', style: '--tile-k:0.5;--tile-a:0.02;--tile-b:0' });
    assert.deepEqual(stampOf({ ground: 'own', own: '#f0ece4' }), { tile: 'own', style: '--tile-own:#f0ece4' });
    assert.equal(stampOf(null), null);
  });
  test('no lean, or a wall: the deck’s own card color, with nothing to add', () => {
    assert.deepEqual(stampOf({ ground: 'deep', a: 0, b: 0 }), { tile: 'deep', style: '' });
    assert.deepEqual(stampOf({ ground: 'light', a: 0.02, b: 0.01 }, { calm: true }), { tile: 'light', style: '' });
    assert.deepEqual(stampOf({ ground: 'own', own: '#f0ece4' }, { calm: true }), { tile: 'own', style: '--tile-own:#f0ece4' });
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
  // Without a lean the tint is whole (`k` 1).
  const tile = (c, lo, hi, a, b, k = 0.5) => relativeLuminance(oklabToLinearRgb({ L: Math.min(hi, Math.max(lo, c.L)), a: c.a * k + a, b: c.b * k + b }).map((v) => {
    const x = Math.min(1, Math.max(0, v));
    return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
  }));
  const palettes = themeEntries(path.join(REPO, 'palettes')).filter((f) => f.endsWith('.css')).map((f) => f.slice(0, -4));

  test('every lean on every palette', () => {
    assert.ok(palettes.length > 30, `only ${palettes.length} palettes found`);
    for (const name of palettes) {
      const light = card(name, false);
      const deep = card(name, true);
      assert.ok(ratio(tile(light, 0.91, 1, 0, 0, 1), TURN) >= 3, `${name}: light tile, no lean`);
      assert.ok(ratio(tile(deep, 0.27, 0.32, 0, 0, 1), TURN) >= 3, `${name}: deep tile, no lean`);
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
    assert.equal(groundOf({ light: [{ y: 0.025, area: 0.5 }, { y: 0.66, area: 0.5 }] }).ground, 'mid');
    assert.ok(ratio(0.18, 0.025) >= 3 && ratio(0.18, 0.66) >= 3);
  });
});

describe('where the logo goes', () => {
  /** The middle and the size of the drawn part, in the tile, for a file 60 × 40. */
  const drawn = (f, aspect = 1.5) => {
    const at = placeOf(f.box, aspect);
    return { x: at.left + (f.box.x + f.box.w / 2) * at.width, y: at.top + (f.box.y + f.box.h / 2) * at.height, w: f.box.w * at.width, h: f.box.h * at.height };
  };

  test('the drawn part is in the middle, whatever empty margins the file has', () => {
    const f = picture((x, y) => x >= 2 && x < 20 && y >= 22 && y < 38 && [20, 20, 20, 255]);
    assert.deepEqual([f.box.x * 60, f.box.y * 40, f.box.w * 60, f.box.h * 40, f.box.fill].map((v) => Math.round(v * 100) / 100), [2, 22, 18, 16, 1]);
    near(drawn(f).x, 0.5);
    near(drawn(f).y, 0.5);
  });
  test('a file with its own background is centered by what stands on it', () => {
    const f = picture((x, y) => (x >= 4 && x < 24 && y >= 4 && y < 14 ? [180, 20, 20, 255] : [250, 250, 250, 255]));
    assert.equal(f.ground, 'own');
    assert.deepEqual([f.box.x * 60, f.box.w * 60].map(Math.round), [4, 20]);
    near(drawn(f).x, 0.5);
  });
  test('the file keeps its shape', () => {
    for (const aspect of [0.4, 1, 3, 9]) {
      const at = placeOf({ x: 0, y: 0, w: 1, h: 1, fill: 1 }, aspect);
      near((at.width * TILE_ASPECT) / at.height, aspect, 1e-9);
    }
  });
  test('logos of every shape weigh the same, until the margins stop one', () => {
    const weight = (aspect, fill) => {
      const at = placeOf({ x: 0, y: 0, w: 1, h: 1, fill }, aspect);
      assert.ok(at.height <= 0.72 + 1e-9 && at.width * TILE_ASPECT <= TILE_ASPECT - 0.35 + 1e-9, `${aspect}: inside the margins`);
      return at.width * TILE_ASPECT * at.height * Math.sqrt(fill);
    };
    for (const [aspect, fill] of [[1, 1], [1.5, 0.6], [2, 0.8], [3, 0.5]]) near(weight(aspect, fill), 0.31);
    assert.ok(weight(12, 0.5) < 0.31, 'a very long name is held by the sides');
    assert.ok(weight(0.3, 0.5) < 0.31, 'a tall crest is held by the height');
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

describe('the corner tile (`cornerBox`)', () => {
  const whole = { x: 0, y: 0, w: 1, h: 1, fill: 1 };
  /** Where the drawn part's middle falls in the tile, in tile heights, and its size. */
  const drawnIn = (box, aspect) => {
    const at = cornerBox(box, aspect);
    return { ...at, cx: at.left + (box.x + box.w / 2) * aspect * at.scale, cy: at.top + (box.y + box.h / 2) * at.scale, w: box.w * aspect * at.scale, h: box.h * at.scale };
  };
  test('the drawn part is in the middle and the file never leaves the tile', () => {
    for (const aspect of [0.3, 1, 2.5, 6, 14]) {
      for (const box of [whole, { x: 0, y: 0, w: 0.3, h: 0.9, fill: 0.5 }, { x: 0.5, y: 0.6, w: 0.5, h: 0.3, fill: 0.4 }]) {
        const d = drawnIn(box, aspect);
        near(d.cx, d.tile / 2);
        near(d.cy, 0.5);
        for (const side of ['top', 'right', 'bottom', 'left']) assert.ok(d[side] > -1e-9, `${aspect}: ${side} ${d[side]}`);
        assert.ok(d.tile >= 1 - 1e-9 && d.tile <= 3.75 + 1e-9, `${aspect}: ${d.tile} wide`);
        assert.ok(d.w <= d.tile - 0.4 + 1e-9 && d.h <= 0.72 + 1e-9, `${aspect}: inside the margins`);
      }
    }
  });
  test('the style is four paddings, and the width follows the size word', () => {
    assert.deepEqual(cornerStyle({ box: whole }, 1), { style: '--logo-pt:0.2216;--logo-pr:0.2216;--logo-pb:0.2216;--logo-pl:0.2216;--logo-ink:0.5568', width: 'calc(4cqi * var(--logo-scale, 1) * 1)' });
  });
});
