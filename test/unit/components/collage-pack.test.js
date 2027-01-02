const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pack } = require('@laticent/mosaico');
const { packCollage, stageAspectEstimate, MAX_PHOTOS, FILL_MAX, PHOTO_WEIGHTS } = require('../../../lib/layouts/imagery/collage/collage.pack');

// The owner's six shoe photos: 9:16, 4:5, 3:2, 1:1, 4:5, 1:1.
const SHOES = [9 / 16, 0.8, 1.5, 1, 0.8, 1];
const GAP = 0.02;

// Width and height of each tile, rebuilt from the emitted tracks the way CSS grid lays them out.
function tileSizes(res, gap) {
  const sum = (arr, a, b) => arr.slice(a, b).reduce((x, y) => x + y, 0) + (b - a - 1) * gap;
  return res.areas.map(([r1, c1, r2, c2]) => ({
    w: sum(res.cols, c1 - 1, c2 - 1),
    h: sum(res.rows, r1 - 1, r2 - 1),
  }));
}

test('the same photos always give the same layout, byte for byte', () => {
  const a = JSON.stringify(packCollage(SHOES, { stageAspect: 1.41, gap: GAP }));
  const b = JSON.stringify(packCollage(SHOES, { stageAspect: 1.41, gap: GAP }));
  assert.equal(a, b);
});

test('tight: every tile keeps its photo\'s exact shape, with gaps solved inside the tree', () => {
  for (const order of ['free', 'ordered']) {
    const res = packCollage(SHOES, { stageAspect: 1.41, gap: GAP, order });
    assert.equal(res.fallback, false);
    assert.equal(res.crop, 0);
    tileSizes(res, GAP).forEach((t, i) => {
      assert.ok(Math.abs(t.w / t.h - SHOES[i]) < 1e-6, `${order}: tile ${i} aspect ${t.w / t.h} vs ${SHOES[i]}`);
    });
  }
});

test('the emitted tracks add up to the layout\'s natural aspect', () => {
  const res = packCollage(SHOES, { stageAspect: 1.41, gap: GAP });
  const width = res.cols.reduce((x, y) => x + y, 0) + (res.cols.length - 1) * GAP;
  const height = res.rows.reduce((x, y) => x + y, 0) + (res.rows.length - 1) * GAP;
  assert.ok(Math.abs(width / height - res.ar) < 1e-6);
  assert.ok(res.cols.every((c) => c > 0) && res.rows.every((r) => r > 0));
});

test('tiles never overlap and cover every photo exactly once', () => {
  const res = packCollage(SHOES, { stageAspect: 1.41, gap: GAP });
  const taken = new Set();
  for (const [r1, c1, r2, c2] of res.areas) {
    for (let r = r1; r < r2; r++) for (let c = c1; c < c2; c++) {
      const k = `${r}:${c}`;
      assert.ok(!taken.has(k), `cell ${k} used twice`);
      taken.add(k);
    }
  }
  assert.equal(res.areas.length, SHOES.length);
});

test('ordered keeps the written order: the layout tree reads the photos 0..n-1 left to right', () => {
  for (let n = 2; n <= MAX_PHOTOS; n++) {
    const res = packCollage(SHOES.slice(0, n), { stageAspect: 1.41, gap: GAP, order: 'ordered' });
    assert.deepEqual(res.tree.match(/\d/g).map(Number), [...Array(n).keys()], `n=${n}`);
  }
});

test('free order may reorder; written order still indexes the result', () => {
  const res = packCollage(SHOES, { stageAspect: 1.41, gap: GAP, order: 'free' });
  assert.equal(res.areas.length, SHOES.length);
  // areas[i] belongs to photo i: its tile has photo i's shape, wherever it sits.
  tileSizes(res, GAP).forEach((t, i) => {
    assert.ok(Math.abs(t.w / t.h - SHOES[i]) < 1e-6);
  });
});

test('free order is never worse than ordered on the score that picks layouts', () => {
  for (const stage of [1.0, 1.41, 1.9, 3.4]) {
    const free = pack(SHOES, { aspect: stage }, { gap: GAP, order: 'free', weights: PHOTO_WEIGHTS });
    const ordered = pack(SHOES, { aspect: stage }, { gap: GAP, order: 'ordered', weights: PHOTO_WEIGHTS });
    assert.ok(free.score <= ordered.score + 1e-9, `stage ${stage}`);
  }
});

test('fill stretches by at most 8% and lowers the empty share', () => {
  const tight = packCollage([1, 1, 1, 1], { stageAspect: 1.3, gap: GAP, fit: 'tight' });
  const fill = packCollage([1, 1, 1, 1], { stageAspect: 1.3, gap: GAP, fit: 'fill' });
  assert.ok(fill.crop <= FILL_MAX + 1e-9);
  assert.ok(fill.empty <= tight.empty + 1e-9);
});

test('tight never crops', () => {
  assert.equal(packCollage(SHOES, { stageAspect: 1.2, fit: 'tight' }).crop, 0);
});

test('hero holds the largest tile', () => {
  const res = packCollage(SHOES, { stageAspect: 1.41, gap: GAP, hero: 3 });
  const areas = tileSizes(res, GAP).map((t) => t.w * t.h);
  assert.equal(areas.indexOf(Math.max(...areas)), 3);
});

test('more than six photos is refused and returns the even grid without searching', () => {
  const work = {};
  const res = packCollage(new Array(9).fill(1), { stageAspect: 1.41, work });
  assert.equal(res.fallback, 'too-many');
  assert.deepEqual(work, { arrangements: 0, scored: 0 });
  assert.equal(res.cols.length, 3);
  assert.equal(res.areas.length, 9);
});

// The search is exponential in the photo count, so it is bounded by WORK, not by a clock (HARD RULE #32, F1):
// six photos build 5,497 arrangements and score 519 today, and seven are refused before the search starts.
// With mosaico's MAX_TREE_ITEMS raised to 7 (the failing arm), seven photos build 10,781 and score 1,862, which
// both halves of this test catch. The count is deterministic, so the bound only needs room for a search change.
test('six photos stay inside the search budget; seven are refused, not searched', () => {
  const work = {};
  assert.equal(packCollage(SHOES, { stageAspect: 1.41, gap: GAP, work }).fallback, false);
  assert.ok(work.arrangements > 0 && work.arrangements <= 10_000, `six photos built ${work.arrangements} arrangements`);
  assert.ok(work.scored <= work.arrangements);
  const refused = {};
  assert.equal(packCollage([...SHOES, 1], { stageAspect: 1.41, gap: GAP, work: refused }).fallback, 'too-many');
  assert.deepEqual(refused, { arrangements: 0, scored: 0 });
  // The count rides beside the result, never in it: the packed layout is the same with or without it.
  assert.deepEqual(packCollage(SHOES, { stageAspect: 1.41, gap: GAP, work: {} }), packCollage(SHOES, { stageAspect: 1.41, gap: GAP }));
});

test('an unusable aspect becomes a 1:1 tile; nothing non-finite is emitted', () => {
  const res = packCollage([NaN, 0, -2, 1e9, 0.8, 1.5], { stageAspect: 1.41, gap: GAP });
  for (const v of [...res.cols, ...res.rows, res.ar, res.empty, res.crop, res.ratio]) assert.ok(Number.isFinite(v));
  const sizes = tileSizes(res, GAP);
  for (const i of [0, 1, 2, 3]) assert.ok(Math.abs(sizes[i].w / sizes[i].h - 1) < 1e-6);
});

test('one photo is one tile; no photos is the empty grid', () => {
  assert.deepEqual(packCollage([1.5], { stageAspect: 1.41 }).areas, [[1, 1, 2, 2]]);
  assert.equal(packCollage([]).fallback, 'empty');
});

test('a portrait-heavy set on a landscape stage fills it with a side-by-side root', () => {
  const res = packCollage([0.8, 0.8, 0.5625, 0.8], { stageAspect: 1.9, gap: GAP });
  assert.ok(res.cols.length >= 3, `cols ${res.cols.length}`);
});

test('stage aspect table: known rows, and an unknown one falls back to landscape beside', () => {
  assert.equal(stageAspectEstimate({ orientation: 'landscape', composition: 'beside' }), 1.41);
  assert.equal(stageAspectEstimate({ orientation: 'nonsense', composition: 'nonsense' }), 1.41);
  assert.ok(stageAspectEstimate({ orientation: 'portrait', composition: 'beside' }) < 1);
});

// ── regressions an independent checker reproduced ────────────────────────────────────────
// A small seeded generator so the cases are the same on every run.
function seeded(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; }
const COMMON = [9 / 16, 0.8, 0.8, 1, 1, 1.5, 1.5, 4 / 3, 3 / 4, 16 / 9, 2 / 3, 1.5654, 1.778, 1.333, 2.667, 0.4];
const STAGES = [1.0, 1.41, 1.9, 3.4];
const randomSet = (rnd) => Array.from({ length: 4 + Math.floor(rnd() * 3) }, () => COMMON[Math.floor(rnd() * COMMON.length)]);

test('every emitted track is positive on 300 random sets (cuts closer than one gutter used to give a negative fr)', () => {
  const rnd = seeded(11);
  for (let k = 0; k < 300; k++) {
    const a = randomSet(rnd);
    const stage = STAGES[Math.floor(rnd() * STAGES.length)];
    for (const order of ['free', 'ordered']) {
      const r = packCollage(a, { stageAspect: stage, order });
      assert.ok([...r.cols, ...r.rows].every((v) => v > 0), `${order} ${JSON.stringify(a)} @${stage}: ${r.cols} | ${r.rows}`);
    }
  }
});

test('the exact set the checker found with a negative track packs cleanly', () => {
  const r = packCollage([1, 0.8, 1.778, 1.333, 1.5654, 0.8], { order: 'ordered', stageAspect: 1.9 });
  assert.ok([...r.cols, ...r.rows].every((v) => v > 0));
});

test('free order scores at least as well as ordered on 300 random sets (the dedupe used to drop the better layout)', () => {
  const rnd = seeded(11);
  for (let k = 0; k < 300; k++) {
    const a = randomSet(rnd);
    const aspect = STAGES[Math.floor(rnd() * STAGES.length)];
    const score = (order) => pack(a, { aspect }, { order, gap: 0.012, weights: PHOTO_WEIGHTS }).score;
    assert.ok(score('free') <= score('ordered') + 1e-9, `${JSON.stringify(a)} @${aspect}: free ${score('free')} vs ordered ${score('ordered')}`);
  }
});

test('hero on three equal photos packs as tightly as with no hero (the dedupe used to leave 53% empty)', () => {
  const base = packCollage([1, 1, 1], { stageAspect: 1.41 });
  for (const hero of [0, 1, 2]) {
    const r = packCollage([1, 1, 1], { stageAspect: 1.41, hero });
    assert.ok(r.empty <= base.empty + 0.1, `hero ${hero}: ${r.empty} vs ${base.empty}`);
    const areas = tileSizes(r, 0.012).map((t) => t.w * t.h);
    assert.equal(areas.indexOf(Math.max(...areas)), hero, `hero ${hero} holds the largest tile`);
  }
});

// The slides the old score left half empty: it compared the photos only with each other (§13 of the note).
const SHAPES = { wide: 3 / 2, hd: 16 / 9, tall: 9 / 16, four: 4 / 3, page: 1754 / 1240 };
const shares = (r, stage) => tileSizes(r, 0.012).map((t) => (t.w * t.h * Math.min(1, stage / r.ar) ** 2) / stage);
test('a lead photo is not put in a thin column beside two others, two thirds of the slide empty', () => {
  const r = packCollage([SHAPES.wide, SHAPES.wide, SHAPES.hd], { stageAspect: 1.41, order: 'ordered', hero: 1 });
  assert.ok(r.empty < 0.3, `${r.empty} empty`);
});
test('a lead photo leads: it is clearly larger than every other, not tied with them', () => {
  for (const [photos, hero, stageAspect, bleed] of [
    [[SHAPES.wide, SHAPES.wide, SHAPES.wide, SHAPES.wide], 2, 1, false],
    [[1, 1, 1], 1, 1, true],
    [[SHAPES.hd, SHAPES.wide, SHAPES.hd, SHAPES.wide], 2, 1, false],
  ]) {
    const areas = shares(packCollage(photos, { stageAspect, hero, bleed }), stageAspect);
    const others = areas.filter((_a, i) => i !== hero);
    assert.ok(areas[hero] >= 1.02 * Math.max(...others), `${photos.map((p) => p.toFixed(2))} @${stageAspect}: ${areas.map((a) => a.toFixed(3))}`);
  }
});
test('five photos of one shape, which cannot come out even, do not leave a third of the space empty', () => {
  // The score alone picks 31.5% empty with a smaller smallest photo. Another layout beats it on both.
  const pack = packCollage(Array(5).fill(0.8), { stageAspect: 1.41 });
  assert.ok(pack.empty < 0.2, `${(pack.empty * 100).toFixed(1)}% empty`);
});

test('photos of one shape with no lead stay even', () => {
  for (const [n, shape, stageAspect, fit] of [[6, SHAPES.wide, 3.4, 'tight'], [4, 4 / 5, 1.41, 'fill'], [4, SHAPES.wide, 1, 'tight']]) {
    const r = packCollage(new Array(n).fill(shape), { stageAspect, fit });
    assert.ok(r.ratio > 0.9, `${n} of ${shape} @${stageAspect}: smallest is ${r.ratio} of the largest`);
  }
});

test('the constants the CSS mirrors are the CSS values', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', '..', 'lib', 'layouts', 'imagery', 'collage', 'collage.styles.css'), 'utf8');
  const { DEFAULT_GAP } = require('../../../lib/layouts/imagery/collage/collage.pack');
  assert.equal(Number(/--collage-gap-ratio:\s*([\d.]+)/.exec(css)[1]), DEFAULT_GAP, 'gap ratio');
  assert.equal(Number(/section\.collage\.fill\s*\{[^}]*--collage-snap:\s*([\d.]+)/.exec(css)[1]), FILL_MAX, 'fill snap');
});
