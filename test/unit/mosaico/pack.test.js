// @laticent/mosaico's public contract, through its built CommonJS entry (the one Feybon's lib/
// requires). The collage's own behavior, and the byte-identical pin against the old packer, live
// in test/unit/components/collage-pack.test.js and collage-golden.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const mosaico = require('@laticent/mosaico');

const { pack, toGrid, itemAspect, MAX_TREE_ITEMS, DEFAULT_TREE_WEIGHTS } = mosaico;
const PHOTOS = [1.5, 0.67, 1, 1.78, 0.75, 2];
const GAP = 0.02;

// mulberry32, so a failure reproduces.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('refuses with a reason instead of throwing for an empty or oversized set', () => {
  assert.deepEqual(pack([], { aspect: 1 }), { ok: false, reason: 'empty' });
  assert.deepEqual(pack(new Array(MAX_TREE_ITEMS + 1).fill(1), { aspect: 1 }), { ok: false, reason: 'too-many' });
  assert.equal(MAX_TREE_ITEMS, 6);
});

test('a container with no usable shape is a caller error', () => {
  for (const aspect of [0, -1, NaN, Infinity, undefined]) {
    assert.throws(() => pack([1, 1], { aspect }), RangeError, String(aspect));
  }
});

test('an item with no usable shape is read as 1:1; numbers and { aspect } are the same item', () => {
  for (const bad of [0, -2, NaN, Infinity, 0.05, 20, 50, undefined, null]) assert.equal(itemAspect(bad), 1, String(bad));
  assert.equal(itemAspect({ aspect: 1.5 }), 1.5);
  assert.equal(itemAspect({}), 1);
  const a = pack([1.5, 0.67, 1], { aspect: 1.41 }, { gap: GAP });
  const b = pack([{ aspect: 1.5 }, { aspect: 0.67 }, { aspect: 1 }], { aspect: 1.41 }, { gap: GAP });
  assert.deepEqual(a, b);
});

test('tight: every rect keeps its item\'s exact shape, inside the layout, with no overlap', () => {
  const r = rng(7);
  for (let k = 0; k < 120; k++) {
    const n = 1 + (k % 6);
    const items = Array.from({ length: n }, () => 0.3 + r() * 3);
    const order = k % 2 ? 'ordered' : 'free';
    const res = pack(items, { aspect: 0.5 + r() * 3 }, { gap: GAP, order });
    assert.equal(res.ok, true);
    assert.equal(res.crop, 0);
    assert.equal(res.rects.length, n);
    res.rects.forEach((t, i) => {
      assert.ok(Math.abs(t.w / t.h - items[i]) < 1e-9, `case ${k} item ${i}`);
      assert.ok(t.x >= -1e-9 && t.y >= -1e-9 && t.x + t.w <= res.aspect + 1e-9 && t.y + t.h <= 1 + 1e-9, `case ${k} item ${i} outside`);
    });
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const A = res.rects[i], B = res.rects[j];
        const apartX = A.x + A.w + GAP - 1e-9 <= B.x || B.x + B.w + GAP - 1e-9 <= A.x;
        const apartY = A.y + A.h + GAP - 1e-9 <= B.y || B.y + B.h + GAP - 1e-9 <= A.y;
        assert.ok(apartX || apartY, `case ${k}: items ${i} and ${j} are closer than one gutter`);
      }
    }
  }
});

test('toGrid rebuilds every rect from its tracks, gutters included', () => {
  const res = pack(PHOTOS, { aspect: 1.41 }, { gap: GAP });
  const { cols, rows, areas } = toGrid(res);
  const span = (arr, a, b) => arr.slice(a, b).reduce((x, y) => x + y, 0) + (b - a - 1) * GAP;
  const start = (arr, a) => span(arr, 0, a) + (a > 0 ? GAP : 0);
  areas.forEach(([r1, c1, r2, c2], i) => {
    const t = res.rects[i];
    assert.ok(Math.abs(span(cols, c1 - 1, c2 - 1) - t.w) < 1e-9, `w ${i}`);
    assert.ok(Math.abs(span(rows, r1 - 1, r2 - 1) - t.h) < 1e-9, `h ${i}`);
    assert.ok(Math.abs((c1 > 1 ? start(cols, c1 - 1) : 0) - t.x) < 1e-9, `x ${i}`);
    assert.ok(Math.abs((r1 > 1 ? start(rows, r1 - 1) : 0) - t.y) < 1e-9, `y ${i}`);
  });
  assert.ok(cols.every((c) => c > 0) && rows.every((r) => r > 0));
});

test('ordered reads the items in written order; free may not', () => {
  for (let n = 2; n <= 6; n++) {
    const res = pack(PHOTOS.slice(0, n), { aspect: 1.41 }, { order: 'ordered', gap: GAP });
    assert.deepEqual(res.arrangement.match(/\d/g).map(Number), [...Array(n).keys()], `n=${n}`);
  }
  assert.notDeepEqual(pack(PHOTOS, { aspect: 1.41 }, { gap: GAP }).arrangement.match(/\d/g).map(Number), [0, 1, 2, 3, 4, 5]);
});

test('the hero holds the largest tile when an arrangement allows it', () => {
  for (let hero = 0; hero < PHOTOS.length; hero++) {
    const res = pack(PHOTOS, { aspect: 1.41 }, { gap: GAP, hero });
    const areas = res.rects.map((t) => t.w * t.h);
    assert.ok(areas[hero] >= Math.max(...areas) - 1e-9, `hero ${hero}`);
  }
});

test('fill may stretch by at most `stretch`, and the stretch is the crop', () => {
  for (const stretch of [0, 0.04, 0.08, 0.2]) {
    const res = pack(PHOTOS.slice(0, 4), { aspect: 3.4 }, { fit: 'fill', stretch, gap: GAP });
    assert.ok(res.crop <= stretch / (1 + stretch) + 1e-9, `stretch ${stretch}: crop ${res.crop}`);
  }
  assert.equal(pack(PHOTOS.slice(0, 4), { aspect: 3.4 }, { fit: 'fill', stretch: 0 }).crop, 0);
});

test('weights steer the goal: a heavier empty-space weight never leaves more empty space', () => {
  const r = rng(11);
  for (let k = 0; k < 40; k++) {
    const items = Array.from({ length: 4 + (k % 3) }, () => 0.4 + r() * 2.5);
    const container = { aspect: 0.6 + r() * 2.5 };
    const plain = pack(items, container, { gap: GAP });
    const heavy = pack(items, container, { gap: GAP, weights: { empty: 50, smallTile: 0 } });
    assert.ok(heavy.empty <= plain.empty + 1e-9, `case ${k}: ${heavy.empty} > ${plain.empty}`);
  }
  assert.deepEqual(DEFAULT_TREE_WEIGHTS, { empty: 1, smallTile: 1.5, smallTileFloor: 0.4, hero: 0.5, tiedHero: 0, share: 0 });
  assert.ok(Object.isFrozen(DEFAULT_TREE_WEIGHTS));
});

// Every arrangement of items `ids`, as the strings `pack` reports.
function everyTree(ids) {
  if (ids.length === 1) return [String(ids[0])];
  const out = [];
  for (let m = 1; m < (1 << ids.length) - 1; m++) {
    const [left, right] = [1, 0].map((side) => everyTree(ids.filter((_id, i) => ((m >> i) & 1) === side)));
    for (const l of left) for (const r of right) out.push(`V(${l},${r})`, `H(${l},${r})`);
  }
  return out;
}

test('with `share` and `tiedHero`, the search finds the best of every arrangement that can be drawn', () => {
  const r = rng(29);
  const shapes = [1.5, 4 / 3, 16 / 9, 1, 0.75, 0.4628, 1.4145];
  const weights = { ...DEFAULT_TREE_WEIGHTS, empty: 1.5, share: 0.3, tiedHero: 0.2 };
  const trees = everyTree([0, 1, 2, 3]);
  for (let k = 0; k < 24; k++) {
    const items = Array.from({ length: 4 }, () => shapes[Math.floor(r() * shapes.length)]);
    const F = [1.41, 3.4, 1, 0.62][k % 4];
    const hero = (k % 5) - 1;
    const scoreOf = (template) => {
      const drawn = pack(items.map((aspect) => ({ aspect, minWidth: 0, minHeight: 0 })), { width: 40, height: 1 }, { strategy: 'template', template, gap: GAP });
      if (!drawn.ok || ![...toGrid(drawn).cols, ...toGrid(drawn).rows].every((v) => v > 1e-6)) return Infinity;
      const areas = drawn.rects.map((b) => b.w * b.h);
      const empty = 1 - Math.min(drawn.aspect, F) / Math.max(drawn.aspect, F);
      const [lo, hi] = [Math.min(...areas), Math.max(...areas)];
      const parts = areas.map((a) => (a / drawn.aspect) * (1 - empty));
      const heavy = areas.map((_a, i) => (i === hero ? 2 : 1));
      const mean = parts.reduce((t, p, i) => t + heavy[i] * 2 * (1 / Math.sqrt(4 * p) - 1), 0) / heavy.reduce((a, b) => a + b);
      const next = Math.max(...areas.filter((_a, i) => i !== hero));
      const led = hero < 0 ? 0 : (areas[hero] < hi - 1e-9 ? weights.hero : 0) + (areas[hero] < 1.02 * next ? weights.tiedHero : 0);
      return weights.empty * empty + weights.smallTile * Math.max(0, weights.smallTileFloor - lo / hi) + led + weights.share * mean;
    };
    const best = Math.min(...trees.map(scoreOf));
    const found = pack(items, { aspect: F }, { gap: GAP, hero, weights });
    assert.ok(Math.abs(found.score - best) < 1e-6, `case ${k}: ${items.map((a) => a.toFixed(3))} @${F} hero ${hero}: ${found.score} (${found.arrangement}), best ${best}`);
  }
});

test('`unbeaten`: no arrangement that can be drawn beats the choice on everything a viewer sees, and without it some do', () => {
  const r = rng(31);
  const shapes = [1.5, 4 / 3, 16 / 9, 1, 0.75, 0.4628, 1.4145];
  const trees = everyTree([0, 1, 2, 3]);
  const beaten = { true: 0, false: 0 };
  const sets = [{ items: [1.5, 1.5, 1.5, 1.5], F: 1, hero: 0 }]; // one large photo over three small: a plainer score shrinks both the lead and the smallest
  for (let k = 0; k < 60; k++) sets.push({ items: Array.from({ length: 4 }, () => shapes[Math.floor(r() * shapes.length)]), F: [1.41, 3.4, 1, 0.62][k % 4], hero: (k % 5) - 1 });
  for (const { items, F, hero } of sets) {
    const seen = (template) => {
      const drawn = pack(items.map((aspect) => ({ aspect, minWidth: 0, minHeight: 0 })), { width: 40, height: 1 }, { strategy: 'template', template, gap: GAP });
      if (!drawn.ok || ![...toGrid(drawn).cols, ...toGrid(drawn).rows].every((v) => v > 1e-6)) return null;
      const empty = 1 - Math.min(drawn.aspect, F) / Math.max(drawn.aspect, F);
      const parts = drawn.rects.map((b) => ((b.w * b.h) / drawn.aspect) * (1 - empty));
      const lead = hero < 0 ? 0 : parts[hero];
      return { full: 1 - empty, small: Math.min(...parts), lead, margin: hero < 0 ? 0 : Math.min(1.02, lead / Math.max(...parts.filter((_p, i) => i !== hero))) };
    };
    const all = trees.map(seen).filter(Boolean);
    for (const unbeaten of [true, false]) {
      const got = seen(pack(items, { aspect: F }, { gap: GAP, hero, unbeaten, weights: { empty: 1.5, share: 0.3, tiedHero: 0.2 } }).arrangement);
      const keys = Object.keys(got);
      // A little more than the search's own margins, so a case on the edge of one cannot fail.
      if (all.some((o) => keys.every((m) => o[m] >= got[m] - 1e-9) && (o.full > got.full + 0.006 || ['small', 'lead', 'margin'].some((m) => o[m] > got[m] * 1.021)))) beaten[unbeaten]++;
    }
  }
  assert.equal(beaten.true, 0);
  assert.ok(beaten.false > 0, 'the sets hold no case the option changes');
});

test('deterministic, and the work it reports is deterministic too', () => {
  const a = pack(PHOTOS, { aspect: 1.41 }, { gap: GAP });
  const b = pack([...PHOTOS], { aspect: 1.41 }, { gap: GAP });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.ok(a.work.arrangements > a.work.scored && a.work.scored > 0);
  // ordered searches far fewer arrangements than free
  assert.ok(pack(PHOTOS, { aspect: 1.41 }, { gap: GAP, order: 'ordered' }).work.arrangements < a.work.arrangements / 5);
});

test('the ESM entry is the same library as the CommonJS one', async () => {
  const pkg = path.dirname(require.resolve('@laticent/mosaico/package.json'));
  const esm = await import(pathToFileURL(path.join(pkg, 'dist', 'index.mjs')).href);
  assert.equal(JSON.stringify(esm.pack(PHOTOS, { aspect: 1.41 }, { gap: GAP })), JSON.stringify(pack(PHOTOS, { aspect: 1.41 }, { gap: GAP })));
  assert.deepEqual(Object.keys(esm).sort(), Object.keys(mosaico).filter((k) => k !== 'default').sort());
});

test('weights must be finite and non-negative: the search prunes on a bound that needs it', () => {
  for (const bad of [-0.5, NaN, Infinity]) {
    assert.throws(() => pack(PHOTOS.slice(0, 2), { aspect: 1.41 }, { weights: { hero: bad } }), RangeError, String(bad));
  }
  assert.equal(pack(PHOTOS.slice(0, 2), { aspect: 1.41 }, { weights: { hero: 0, smallTile: 0 } }).ok, true);
});

test('a key term on a rounding boundary keeps the mirror the old search kept (3:2 beside 16:9)', () => {
  // The two photos' area ratio is exactly 0.84375, so the balance term is 8437.5.
  assert.equal(pack([1.5, 16 / 9], { aspect: 1.41 }, { gap: 0.012 }).arrangement, 'H(0,1)');
});
