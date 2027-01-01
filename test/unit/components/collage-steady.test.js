// The same photos give the same slide on every device (#4887). An iPhone arranged four photos another way than Linux did, and one photo read a pixel too
// wide was enough to do that. Here every photo is read 1 and 2 pixels off, in each direction, and the slide's grid may not change by a byte.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planStamp, optionsFromClass } = require('../../../lib/layouts/imagery/collage/collage.transform');
const { steadyShapes } = require('../../../lib/layouts/imagery/collage/collage.pack');

const SETS = {
  'four alike': [[800, 500], [800, 500], [800, 500], [800, 500]],
  'five alike, of no common shape': Array(5).fill([1037, 613]),
  'six from one phone': Array(6).fill([4032, 3024]),
  'two kinds': [[1200, 800], [1200, 800], [800, 1200], [800, 1200]],
  'three kinds': [[1600, 1200], [1920, 1080], [1920, 1080], [1000, 1000], [1600, 1200]],
  // Shapes near the edge of a common one, where a rule that looks at each photo alone splits photos that are alike.
  'four A4 pages': Array(4).fill([1754, 1240]),
  'five upright A4 pages': Array(5).fill([1240, 1754]),
  'A4 beside 7:5': [[1754, 1240], [1400, 1000], [1920, 1080], [1000, 1000]],
  'four near 8:5': Array(4).fill([809, 500]),
  'squares and a wide one': [[1000, 1000], [1000, 1000], [1000, 1000], [1920, 1080]],
};
const SLIDES = [['', 'landscape', 1280, 720], ['ordered', 'landscape', 1280, 720], ['fill', 'landscape', 1280, 720], ['above', 'landscape', 1280, 720], ['bleed', 'landscape', 1280, 720], ['bleed', 'square', 1080, 1080], ['', 'portrait', 1080, 1920]];

function grid(photos, cls, orientation, w, h, hero = -1) {
  const plan = planStamp(photos.map(([a, b]) => a / b), photos.map(() => null), photos.map((_p, i) => i === hero), optionsFromClass(`collage ${cls}`), orientation, w / h);
  assert.equal(plan.mode, 'packed');
  return `${plan.listStyle} ${plan.tileStyles.join(' ')}`;
}

/** Each way one size of one of these boxes can be read 1 or 2 pixels off. */
function* misread(boxes) {
  for (let i = 0; i < boxes.length; i++) for (const side of [0, 1]) for (const off of [-2, -1, 1, 2]) yield boxes.map((box, k) => (k === i ? box.map((v, s) => (s === side ? v + off : v)) : box));
}

for (const [name, photos] of Object.entries(SETS)) {
  test(`${name}: a photo read 1 or 2 pixels off leaves the slide as it was`, () => {
    const moved = [];
    for (const [cls, orientation, w, h] of SLIDES) {
      for (const hero of [-1, 1]) {
        const want = grid(photos, cls, orientation, w, h, hero);
        for (const off of misread(photos)) if (grid(off, cls, orientation, w, h, hero) !== want) moved.push(`${cls || 'plain'} ${orientation} hero ${hero}: ${off.map((p) => p.join('x')).join(' ')}`);
      }
    }
    assert.deepEqual(moved, []);
  });
}

test('a full-bleed slide measured a pixel off keeps its arrangement', () => {
  const moved = [];
  for (const [name, photos] of Object.entries(SETS)) {
    for (const canvas of [[1280, 720], [1080, 1080], [1080, 1920], [960, 720], [1080, 1350], [1080, 2340]]) {
      const want = grid(photos, 'bleed', 'landscape', ...canvas);
      for (const [off] of misread([canvas])) if (grid(photos, 'bleed', 'landscape', ...off) !== want) moved.push(`${name} at ${off.join('x')}`);
    }
  }
  assert.deepEqual(moved, []);
});

test('a shape moves by 1% at most, photos that really differ stay apart, and the order written does not matter', () => {
  const shapes = [1.6, 1.607, 1.43, 1.436, 1.444, 0.751, 2.9, 0.4, 7, 0.2, 1.492, 1.4985];
  const steady = steadyShapes(shapes);
  steady.forEach((s, i) => { assert.ok(Math.max(s / shapes[i], shapes[i] / s) - 1 <= 0.01 + 1e-12, `${shapes[i]} became ${s}`); });
  assert.equal(new Set(steadyShapes([1.6, 1.55, 1.7])).size, 3);
  assert.deepEqual(steadyShapes([...shapes].reverse()).reverse(), steady);
});
