const { test } = require('node:test');
const assert = require('node:assert/strict');
const { IDENTITY, matrixOf, overlap, ownBox, placed, times } = require('../../../lib/export/logo-extent.js');

const VIEW = { width: 200, height: 80 };
const box = (name, style) => ownBox(name, style, VIEW);
const path = (d) => box('path', { d });
const near = (got, want) => assert.deepEqual(got?.map((n) => Math.round(n * 1000) / 1000 + 0), want);

test('a path reaches as far as its corners, absolute or from where the pen is', () => {
  near(path('M0 0h200v80H0z'), [0, 0, 200, 80]);
  near(path('m10,10 5 5-10 20z m1 1 l2 2'), [5, 10, 15, 35]);
  near(path('M1.5.5-2 3L1e1 4'), [-2, 0.5, 10, 4]);
  near(path('M0 0V8 9 10H-3'), [-3, 0, 0, 10]);
});

test('a curve counts with its control points, and an arc with its whole circle', () => {
  near(path('M0 0c0 50 10 50 10 0s10-20 10 0'), [0, -50, 20, 50]);
  near(path('M0 0q5 10 10 0t10 0'), [0, -10, 20, 10]);
  near(path('M10 10a5 5 0 0110 0'), [0, 0, 30, 20]);
  near(path('M10 10A5 5 0 1 1 20 10'), [0, 0, 30, 20]);
});

test('a path it cannot read is not guessed at', () => {
  for (const d of ['', 'M0', '10 10 L5 5', 'M0 0 L1 2 3', 'M0 0 A5 5 0 2 1 10 10']) assert.equal(path(d), null, d);
});

test('the plain shapes, with percentages of the view', () => {
  near(box('rect', { x: '10', y: '5px', width: '100%', height: '50%' }), [10, 5, 210, 45]);
  near(box('circle', { cx: '50%', cy: '40', r: '10' }), [90, 30, 110, 50]);
  near(box('ellipse', { rx: '3', ry: '4' }), [-3, -4, 3, 4]);
  near(box('line', { x1: '9', y1: '1', x2: '2', y2: '7' }), [2, 1, 9, 7]);
  near(box('polygon', { points: '0,0 200,0 200,80 0,80' }), [0, 0, 200, 80]);
  for (const [name, style] of [['rect', { width: '2em', height: '3' }], ['text', {}], ['use', {}], ['polygon', { points: '' }]]) assert.equal(box(name, style), null, name);
});

test('a transform moves the box, one in another too, and the pen makes it larger', () => {
  near(placed([0, 0, 10, 10], matrixOf('translate(5 6) scale(2)'), 0), [5, 6, 25, 26]);
  near(placed([0, 0, 10, 4], matrixOf('rotate(90)'), 0), [-4, 0, 0, 10]);
  near(placed([0, 0, 10, 4], matrixOf('rotate(180 5 2)'), 0), [0, 0, 10, 4]);
  near(placed([0, 0, 1, 1], times(matrixOf('matrix(1 0 0 1 3 4)'), matrixOf('translate(1)')), 2), [2, 2, 7, 7]);
  for (const value of ['skewX(10)', 'translate(a)', 'matrix(1 2)', 'none']) assert.equal(matrixOf(value), null, value);
  assert.equal(placed(null, IDENTITY, 0), null);
  assert.equal(placed([0, 0, 1, 1], IDENTITY, Number.NaN), null);
});

test('two boxes that only touch do not overlap, a thin line across one does, and what it cannot tell of overlaps all', () => {
  assert.equal(overlap([0, 0, 10, 10], [10, 0, 20, 10]), false);
  assert.equal(overlap([0, 0, 10, 10], [20, 0, 30, 10]), false);
  assert.equal(overlap([0, 0, 100, 100], [0, 50, 100, 51]), true);
  assert.equal(overlap(null, [0, 0, 1, 1]), true);
});
