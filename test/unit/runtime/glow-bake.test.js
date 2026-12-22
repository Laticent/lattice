// lib/runtime/glow-bake.mjs: the glow bake's pure half (spec parsing, the dithered opacity field, the palette picture, the
// cache), and the generator's `--fin-bake` numbers pinned to the CSS they mirror.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');

let m;
before(async () => {
  m = await import(path.join(__dirname, '../../../lib/runtime/glow-bake.mjs'));
});

const NIMBUS = '"w 60 60 12 18 15 60;w 58 58 88 24 11 58;w 64 64 78 90 9 62;w 50 50 28 88 9 58;e 78 78 50 50 60 8"';

test('parseBakeSpec: blooms top first, the vignette apart; none and malformed answer null', () => {
  const s = m.parseBakeSpec(NIMBUS);
  assert.equal(s.blooms.length, 4);
  assert.deepEqual(s.blooms[0], { rx: 60, ry: 60, x: 12, y: 18, pct: 15, end: 60 });
  assert.deepEqual(s.edge, { rx: 78, ry: 78, x: 50, y: 50, from: 60, pct: 8 });
  for (const bad of ['none', '', '"w 1 2 3"', '"q 1 2 3 4 5 6"', '"w 1 2 x 4 5 6"', '"w 60 12 18 15 60"', '"e 78 78 50 50 60 8"']) assert.equal(m.parseBakeSpec(bad), null, bad);
});

test('glowOpacity: the peak at a bloom center, nothing past every bloom, layers composite as 1 - Π(1 - a)', () => {
  const op = m.glowOpacity({ blooms: [{ rx: 60, ry: 60, x: 50, y: 50, pct: 20, end: 60 }, { rx: 60, ry: 60, x: 50, y: 50, pct: 10, end: 60 }] }, 1000, 1000);
  assert.ok(Math.abs(op(500, 500) - (1 - 0.8 * 0.9)) < 1e-3);
  assert.equal(op(0, 0), 0);
});

test('edgeOpacity: clear inside `from`, the full rim strength at the rim and past it', () => {
  const op = m.edgeOpacity(m.parseBakeSpec(NIMBUS), 1000, 1000);
  assert.equal(op(500, 500), 0);
  assert.ok(Math.abs(op(500 + 780, 500) - 0.08) < 1e-9);
});

test('bakeInkIndices: the dither averages to the exact opacity (no bias), and the palette is one ink', () => {
  const want = 0.1234;
  const { palette, alpha, indices } = m.bakeInkIndices({ width: 64, height: 64, ink: [130, 200, 229], opacityAt: () => want });
  let sum = 0;
  for (const i of indices) sum += alpha[i];
  assert.ok(Math.abs(sum / indices.length / 255 - want) < 0.5 / 255, `mean ${sum / indices.length / 255}`);
  for (let i = 0; i < palette.length; i += 3) assert.deepEqual([...palette.subarray(i, i + 3)], [130, 200, 229]);
});

test('bakeInkIndices: each 2×2 block tracks a ramp within a quarter level (plain rounding is off by up to half)', () => {
  const W = 1200;
  const exact = (px) => 0.15 * (px / W);
  const { alpha, indices } = m.bakeInkIndices({ width: W, height: 2, ink: [0, 0, 0], opacityAt: exact });
  let worst = 0;
  let worstRounded = 0;
  for (let x = 0; x < W; x += 2) {
    const mean = (alpha[indices[x]] + alpha[indices[x + 1]] + alpha[indices[W + x]] + alpha[indices[W + x + 1]]) / 4;
    const truth = ((exact(x + 0.5) + exact(x + 1.5)) / 2) * 255;
    worst = Math.max(worst, Math.abs(mean - truth));
    worstRounded = Math.max(worstRounded, Math.abs(Math.round(truth) - truth));
  }
  assert.ok(worstRounded > 0.45, 'the ramp crosses whole levels, so plain rounding is off by nearly half a level');
  assert.ok(worst <= 0.3, `worst 2×2 block error ${worst.toFixed(3)} levels`);
});

test('bakeInkIndices: grain still breaks the steps after a half-pixel redraw; the 2×2 pattern does not', () => {
  // A browser that scales a slide, or draws it half a pixel off, averages each 2×2 neighborhood before the screen rounds
  // to whole levels. The 2×2 pattern averages back to the undithered value, so the rounded steps return at full width.
  const W = 1920, H = 1080;
  const opacityAt = m.glowOpacity(m.parseBakeSpec(NIMBUS), W, H);
  const C = 51, A = 229; // a dark canvas and a light accent, one channel: the widest span a Nimbus glow covers
  const meanRun = (dither) => {
    const { indices } = m.bakeInkIndices({ width: W, height: H, ink: [130, 200, A], opacityAt, dither });
    const at = (x, y) => indices[y * W + x] / 255;
    let runs = 0, n = 0;
    for (const y of [200, 300, 900]) {
      let prev = null;
      for (let x = 40; x < 900; x++, n++) {
        const v = Math.round(C + (A - C) * ((at(x, y) + at(x + 1, y) + at(x, y + 1) + at(x + 1, y + 1)) / 4));
        if (v !== prev) runs++;
        prev = v;
      }
    }
    return n / runs;
  };
  const ordered = meanRun('ordered');
  assert.ok(ordered > 30, `the 2×2 pattern should leave wide flat bands after the redraw, got ${ordered.toFixed(1)} px`);
  for (const dither of ['grain', 'grain2']) {
    const r = meanRun(dither);
    assert.ok(r < 8, `${dither} should keep the flat runs short after the redraw, got ${r.toFixed(1)} px`);
  }
});

test('bakeInkPng: a palette PNG with transparency, small for a full-HD glow, the same with or without breathing', async () => {
  const spec = m.parseBakeSpec(NIMBUS);
  const o = { width: 1920, height: 1080, ink: [130, 200, 229], opacityAt: m.glowOpacity(spec, 1920, 1080) };
  const png = await m.bakeInkPng(o);
  assert.equal(png[25], 3, 'color type 3: palette');
  assert.ok(png.length < 64 * 1024, `${png.length} bytes`);
  let breaths = 0;
  const again = await m.bakeInkPng({ ...o, breathe: async () => { breaths++; } });
  assert.ok(breaths > 5, 'yields between bands');
  assert.deepEqual([...again], [...png]);
});

test('parseCssColor: rgb(), rgba(), color(srgb …); a fully transparent color (an unset token) is null', () => {
  assert.deepEqual(m.parseCssColor('rgb(1, 2, 3)'), [1, 2, 3]);
  assert.deepEqual(m.parseCssColor('rgba(1, 2, 3, 0.5)'), [1, 2, 3]);
  assert.deepEqual(m.parseCssColor('color(srgb 0 0.5 1)'), [0, 127.5, 255]);
  assert.equal(m.parseCssColor('rgba(0, 0, 0, 0)'), null);
  assert.equal(m.parseCssColor('color(srgb 0 0 0 / 0)'), null);
  assert.equal(m.parseCssColor('transparent'), null);
});

test('remember: the shared cache keeps finished pictures and drops the oldest past its character cap', () => {
  const cache = new Map();
  const big = 'x'.repeat(m.CACHE_CHAR_CAP / 2 - 1);
  m.remember(cache, 'a', big);
  m.remember(cache, 'b', big);
  m.remember(cache, 'a', big); // touched: now the newest
  m.remember(cache, 'c', big);
  assert.deepEqual([...cache.keys()], ['a', 'c']);
});

test('--fin-bake mirrors the CSS it stands in for, for every radial wash, strength, spread and position', () => {
  const gen = require('../../../lib/finishes/finish-generate.js');
  const { layerPlan, ENGINE_TOKENS } = gen._presetInternals;
  const { bakeSpec } = require('../../../lib/finishes/finish-bake-spec.js');
  const num = String.raw`([\d.]+)`;
  const bloomRe = new RegExp(String.raw`radial-gradient\((?:ellipse )?${num}% ${num}% at ${num}% ${num}%, color-mix\(in srgb, [^)]*\) ${num}%, transparent\) 0%, (?:transparent|[^ ]+) ${num}%\)`);
  const edgeRe = /radial-gradient\(78% 78% at 50% 50%, transparent 60%, color-mix\(in srgb, var\(--text-heading\) ([\d.]+)%, transparent\) 100%\)/;
  let baked = 0;
  for (const type of ['mesh', 'corner-glow', 'spotlight', 'duotone', 'bands', 'none'])
    for (let i = 0; i <= 30; i += 1.5)
      for (const spread of [40, 100, 200])
        for (const [x, y] of [[0, 0], [100, 0], [50, 42], [-5, 120]]) {
          const recipe = { wash: { type, intensity: i, x, y, spread }, texture: { type: 'none' }, mark: { type: 'none' }, edge: { type: 'vignette', intensity: i } };
          const plan = layerPlan(gen.coerceRecipe(recipe), 'rich', ENGINE_TOKENS);
          const spec = m.parseBakeSpec(bakeSpec(recipe));
          if (!['mesh', 'corner-glow', 'spotlight'].includes(type)) {
            assert.equal(spec, null, `${type} is not baked`);
            continue;
          }
          baked++;
          const css = plan.wash.map((g) => (g.match(bloomRe) || []).slice(1).map(Number));
          assert.deepEqual(css, spec.blooms.map((b) => [b.rx, b.ry, b.x, b.y, b.pct, b.end]), `${type} ${i} ${spread} ${x},${y}`);
          assert.equal(Number(String(plan.edge).match(edgeRe)[1]), spec.edge.pct);
        }
  assert.ok(baked > 600, `${baked} recipes checked`);
});

test('glow-bake-lazy: hands the page to a bake already loaded; with no runtime URL of its own it loads nothing', async () => {
  const lazy = await import(path.join(__dirname, '../../../lib/runtime/glow-bake-lazy.mjs'));
  const calls = [];
  const doc = { defaultView: { LatticeGlowBake: { bakeGlows: async (d, o) => calls.push([d, o]) } } };
  await lazy.bakeGlows(doc, { cache: 'c' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].cache, 'c');
  let created = 0;
  const bare = { defaultView: {}, createElement: () => { created++; return {}; } };
  assert.equal(await lazy.bakeGlows(bare), undefined);
  assert.equal(created, 0, 'no <script> without the runtime URL to resolve it against');
});
