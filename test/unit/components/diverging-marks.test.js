/**
 * Unit: THE DIVERGING MARKS (lib/plugins/chart-family/shared/diverging-marks.js). A minus below zero, a plus above it, none at the neutral
 * middle; placed whole inside each shape, clear of its edge, never tiled across it.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const M = require('../../../lib/plugins/chart-family/shared/diverging-marks.js');

/** The marks a `<path class="div-marks">` draws: each as its strokes' endpoints. */
function marksOf(svg) {
  const d = (/ d="([^"]*)"/.exec(svg) || [])[1] || '';
  const nums = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  const cmds = d.match(/[MHV]/g) || [];
  const pts = [];
  let x = 0;
  let y = 0;
  let k = 0;
  for (const c of cmds) {
    if (c === 'M') { x = nums[k]; y = nums[k + 1]; k += 2; pts.push([x, y]); }
    else if (c === 'H') { x = nums[k]; k += 1; pts.push([x, y]); }
    else { y = nums[k]; k += 1; pts.push([x, y]); }
  }
  return { pts, minus: (d.match(/H/g) || []).length - (d.match(/V/g) || []).length, plus: (d.match(/V/g) || []).length };
}
/** Every stroke end, padded by half the stroke, sits inside the box. */
const insideBox = (pts, { x, y, w, h }, pad) => pts.every(([px, py]) => px - pad >= x && px + pad <= x + w && py - pad >= y && py + pad <= y + h);
/** Every stroke end sits inside the region. */
const insideRegion = (pts, d) => pts.every(([px, py]) => M.inside(M.ringsOf(d), px, py));

describe('which mark', () => {
  test('minus below the middle, plus above it, none at it', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(M.markKind), ['minus', 'minus', 'minus', 'minus', null, 'plus', 'plus', 'plus', 'plus']);
  });
});

describe('a rectangle (a heatmap cell, a key swatch)', () => {
  const box = { x: 10, y: 20, w: 60, h: 40 };

  test('every mark is whole and clear of the edge, an even checkerboard of them', () => {
    for (const step of [1, 9]) {
      const { svg, slots } = M.rectMarks(step, box, 1);
      const { pts } = marksOf(svg);
      assert.ok(insideBox(pts, box, M.STROKE / 2), `step ${step}: a mark crosses the cell's edge`);
      assert.equal(slots.nx % 2, 0);
      assert.equal(slots.ny % 2, 0);
      assert.equal(marksOf(svg).plus + marksOf(svg).minus, (slots.nx * slots.ny) / 2);
    }
  });

  test('the middle step draws nothing; the ink is the theme\'s, by step', () => {
    assert.equal(M.rectMarks(5, box, 1).svg, '');
    assert.match(M.rectMarks(3, box, 1).svg, /class="div-marks" aria-hidden="true" data-div-marks="3"/);
  });

  test('a key swatch shows exactly the marks its cells show, shrunk to fit', () => {
    const cell = M.rectMarks(7, box, 1);
    const swatch = M.rectMarks(7, { x: 0, y: 0, w: 12, h: 12 }, Infinity, cell.slots);
    assert.equal(marksOf(swatch.svg).plus, marksOf(cell.svg).plus);
    assert.ok(insideBox(marksOf(swatch.svg).pts, { x: 0, y: 0, w: 12, h: 12 }, 0));
  });

  test('marks keep their size as the venue grows them: fewer of them, never smaller', () => {
    const laptop = M.rectMarks(2, box, 1);
    const hall = M.rectMarks(2, box, 2.67);
    assert.ok(marksOf(hall.svg).minus < marksOf(laptop.svg).minus);
    assert.match(hall.svg, new RegExp(`stroke-width="${Math.round(M.STROKE * 2.67 * 100) / 100}"`));
  });
});

describe('a map region', () => {
  const square = 'M0,0L100,0L100,100L0,100Z';
  // An L: a mark tiled across its box would land in the notch.
  const ell = 'M0,0L100,0L100,30L30,30L30,100L0,100Z';
  // A diagonal border: a mark whose center is inside can still cross it.
  const wedge = 'M0,0L100,0L0,100Z';

  test('every mark sits whole inside the region, a concave one included', () => {
    for (const d of [square, ell, wedge]) {
      const { pts } = marksOf(M.regionMarks(8, d, 2));
      assert.ok(pts.length > 0);
      assert.ok(insideRegion(pts, d), `a mark crosses the border of ${d}`);
    }
  });

  test('a small region takes closer, then smaller marks before it takes none', () => {
    const small = 'M0,0L14,0L14,9L0,9Z';
    const { plus } = marksOf(M.regionMarks(9, small, 2));
    assert.ok(plus >= 1, 'a small region keeps its sign');
    assert.equal(M.regionMarks(9, 'M0,0L1,0L1,1L0,1Z', 2), '', 'a region far too small for a mark gets none, and the key carries it');
  });

  test('failing arm: a mark tiled across the box, as a page-wide pattern draws it, is caught leaving the L', () => {
    const tiled = `<path class="div-marks" d="M50 60H60M60 55V65"/>`;
    assert.equal(insideRegion(marksOf(tiled).pts, ell), false);
  });

  test('failing arm: a marked middle step is caught', () => {
    assert.notEqual(M.markKind(5), 'minus');
    assert.equal(M.regionMarks(5, square, 1), '');
  });
});
