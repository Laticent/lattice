// One pixel does not rearrange a collage (#4887). An iPhone arranged four photos another way than Linux did, and one photo read a pixel too
// wide was enough to do that. Here every photo is 1 and 2 pixels off, in each direction: the arrangement may not change, and no photo is cropped
// by more than the half percent that lines two nearly meeting cuts up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { planStamp, optionsFromClass, structureSection } = require('../../../lib/layouts/imagery/collage/collage.transform');
const { stampCollage } = require('../../../lib/transformers/collage-stamp');
const { DEFAULT_GAP, steadyShapes } = require('../../../lib/layouts/imagery/collage/collage.pack');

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

const planOf = (photos, cls, orientation, w, h, hero = -1) => {
  const plan = planStamp(photos.map(([a, b]) => a / b), photos.map(() => null), photos.map((_p, i) => i === hero), optionsFromClass(`collage ${cls}`), orientation, w / h);
  assert.equal(plan.mode, 'packed');
  return plan.result;
};

/** The box each photo gets, in stage heights, from the tracks the slide is drawn with. */
const boxes = ({ cols, rows, areas }) => {
  const at = (tracks, k) => tracks.slice(0, k).reduce((sum, v) => sum + v + DEFAULT_GAP, 0);
  return areas.map(([r1, c1, r2, c2]) => ({ x: at(cols, c1 - 1), y: at(rows, r1 - 1), w: at(cols, c2 - 1) - at(cols, c1 - 1) - DEFAULT_GAP, h: at(rows, r2 - 1) - at(rows, r1 - 1) - DEFAULT_GAP }));
};
/** The largest share of a side any photo loses to its box. */
const worstCrop = (result, photos) => Math.max(...boxes(result).map(({ w, h }, i) => 1 - Math.min((w / h) / (photos[i][0] / photos[i][1]), (photos[i][0] / photos[i][1]) / (w / h))));
/** The farthest any edge moved between two layouts, in stage heights. */
const moved = (a, b) => Math.max(...boxes(a).map((p, i) => Math.max(...['x', 'y', 'w', 'h'].map((k) => Math.abs(p[k] - boxes(b)[i][k])))));

/** Each way one size of one of these boxes can be read 1 or 2 pixels off. */
function* misread(sizes) {
  for (let i = 0; i < sizes.length; i++) for (const side of [0, 1]) for (const off of [-2, -1, 1, 2]) yield sizes.map((size, k) => (k === i ? size.map((v, s) => (s === side ? v + off : v)) : size));
}

for (const [name, photos] of Object.entries(SETS)) {
  test(`${name}: a photo 1 or 2 pixels off leaves every other photo where it was, whole`, () => {
    const wrong = [];
    for (const [cls, orientation, w, h] of SLIDES) {
      for (const hero of [-1, 1]) {
        const want = planOf(photos, cls, orientation, w, h, hero);
        for (const off of misread(photos)) {
          const got = planOf(off, cls, orientation, w, h, hero);
          // 2% of the stage's height: a pixel in one photo moves its neighbors by about as much, never to another place.
          if (got.tree !== want.tree || moved(got, want) > 0.02 || worstCrop(got, off) > 0.0055) wrong.push(`${cls || 'plain'} ${orientation} hero ${hero}: ${off.map((p) => p.join('x')).join(' ')}`);
        }
      }
    }
    assert.deepEqual(wrong, []);
  });
}

test('photos that differ for real are drawn in their own exact shape', () => {
  const photos = [[3000, 1999], [1003, 1000], [1600, 903]];
  const got = planOf(photos, '', 'landscape', 1280, 720);
  assert.ok(worstCrop(got, photos) < 1e-6, String(worstCrop(got, photos)));
});

test('a very long strip is drawn in the shape it was chosen with, never with a tile of no size', () => {
  for (const strip of [[6000, 280], [280, 6000], [6000, 320]]) {
    const got = planOf([strip, [800, 500], [801, 500]], '', 'landscape', 1280, 720);
    for (const b of boxes(got)) assert.ok(b.w > 0 && b.h > 0, JSON.stringify(got));
    assert.ok(got.ar < 4, `${strip.join('x')}: ${got.ar}`);
  }
});

test('shapes count as one within about half a percent, photos that really differ stay apart, and the order written does not matter', () => {
  const shapes = [1.6, 1.607, 1.43, 1.436, 1.444, 0.751, 2.9, 0.4, 7, 0.2, 1.492, 1.4985];
  const steady = steadyShapes(shapes);
  steady.forEach((s, i) => { assert.ok(Math.max(s / shapes[i], shapes[i] / s) - 1 <= 0.01 + 1e-12, `${shapes[i]} became ${s}`); });
  assert.equal(new Set(steadyShapes([1.6, 1.55, 1.7])).size, 3);
  assert.deepEqual(steadyShapes([...shapes].reverse()).reverse(), steady);
});

test('the command line packs a photo carried in the deck\'s text as it packs the file', () => {
  const dir = path.join(__dirname, '../../../examples/media/steady-photos');
  const files = ['canoe.jpg', 'mug.jpg', 'canoe-one-pixel-wider.jpg'].map((f) => path.join(dir, f));
  const slide = (addresses) => {
    const inner = structureSection(`<ul>${addresses.map((src) => `<li><img src="${src}" alt="A"></li>`).join('')}</ul>`);
    const out = stampCollage(`<section class="collage" data-orientation="landscape">${inner}</section>`, null, 16 / 9);
    return out.replace(/ src="[^"]*"/g, '');
  };
  const fromFiles = slide(files);
  assert.match(fromFiles, /data-collage="packed"/);
  assert.equal(slide(files.map((f) => `data:image/jpeg;base64,${fs.readFileSync(f, 'base64')}`)), fromFiles);
});
