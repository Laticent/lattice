// lib/core/glow-bake.mjs: the glow bake's pure half (spec parsing, the dithered opacity field, the palette picture).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bakeInkIndices, bakeInkPng, edgeOpacity, glowOpacity, parseBakeSpec, parseCssColor } from '../../../lib/core/glow-bake.mjs';

const NIMBUS = '"w 60 12 18 15 60;w 58 88 24 11 58;w 64 78 90 9 62;w 50 28 88 9 58;e 78 50 50 60 8"';

test('parseBakeSpec: blooms top first, the vignette apart; none and malformed answer null', () => {
  const s = parseBakeSpec(NIMBUS);
  assert.equal(s.blooms.length, 4);
  assert.deepEqual(s.blooms[0], { size: 60, x: 12, y: 18, pct: 15, end: 60 });
  assert.deepEqual(s.edge, { size: 78, x: 50, y: 50, from: 60, pct: 8 });
  for (const bad of ['none', '', '"w 1 2 3"', '"q 1 2 3 4 5"', '"w 1 2 x 4 5"', '"e 78 50 50 60 8"']) assert.equal(parseBakeSpec(bad), null, bad);
});

test('glowOpacity: the peak at a bloom center, nothing past every bloom, layers composite as 1 - Π(1 - a)', () => {
  const op = glowOpacity({ blooms: [{ size: 60, x: 50, y: 50, pct: 20, end: 60 }, { size: 60, x: 50, y: 50, pct: 10, end: 60 }] }, 1000, 1000);
  assert.ok(Math.abs(op(500, 500) - (1 - 0.8 * 0.9)) < 1e-3);
  assert.equal(op(0, 0), 0);
});

test('edgeOpacity: clear inside `from`, the full rim strength at the rim and past it', () => {
  const op = edgeOpacity(parseBakeSpec(NIMBUS), 1000, 1000);
  assert.equal(op(500, 500), 0);
  assert.ok(Math.abs(op(500 + 780, 500) - 0.08) < 1e-9);
});

test('bakeInkIndices: the dither averages to the exact opacity (no bias), and the palette is one ink', () => {
  const W = 64;
  const H = 64;
  const want = 0.1234;
  const { palette, alpha, indices } = bakeInkIndices({ width: W, height: H, ink: [130, 200, 229], opacityAt: () => want });
  let sum = 0;
  for (const i of indices) sum += alpha[i];
  assert.ok(Math.abs(sum / indices.length / 255 - want) < 0.5 / 255, `mean ${sum / indices.length / 255}`);
  for (let i = 0; i < palette.length; i += 3) assert.deepEqual([...palette.subarray(i, i + 3)], [130, 200, 229]);
});

test('bakeInkIndices: each 2×2 block tracks a ramp within a quarter level (plain rounding is off by up to half)', () => {
  const W = 1200;
  const exact = (px) => 0.15 * (px / W);
  const { alpha, indices } = bakeInkIndices({ width: W, height: 2, ink: [0, 0, 0], opacityAt: exact });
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

test('bakeInkPng: a palette PNG with transparency, small for a full-HD glow', async () => {
  const spec = parseBakeSpec(NIMBUS);
  const png = await bakeInkPng({ width: 1920, height: 1080, ink: [130, 200, 229], opacityAt: glowOpacity(spec, 1920, 1080) });
  assert.equal(png[25], 3, 'color type 3: palette');
  assert.ok(png.length < 80 * 1024, `${png.length} bytes`);
});

test('parseCssColor: rgb(), rgba() and color(srgb …)', () => {
  assert.deepEqual(parseCssColor('rgb(1, 2, 3)'), [1, 2, 3]);
  assert.deepEqual(parseCssColor('rgba(1, 2, 3, 0.5)'), [1, 2, 3]);
  assert.deepEqual(parseCssColor('color(srgb 0 0.5 1)'), [0, 127.5, 255]);
  assert.equal(parseCssColor('transparent'), null);
});
