// @vitest-environment node
// png.ts `encodeIndexedPng`: the palette writer. Round-trips through lastra's own decoder, which validates PLTE and the
// index range, so a file it accepts is a file a viewer accepts.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { decodePng } from './decode/index.js';
import { encodeIndexedPng } from './png.js';

const PAL = new Uint8Array([0, 29, 51, 10, 40, 60, 130, 200, 229]);

test('encodeIndexedPng: every pixel decodes to its palette color, across band boundaries', async () => {
  const W = 37;
  const H = 150; // more than two 64-row bands
  const idx = (x: number, y: number) => (x * 7 + y * 3) % 3;
  const png = await encodeIndexedPng(W, H, PAL, (y0, rows) => {
    const d = new Uint8Array(rows * W);
    for (let r = 0; r < rows; r++) for (let x = 0; x < W; x++) d[r * W + x] = idx(x, y0 + r);
    return d;
  });
  assert.equal(png[25], 3, 'IHDR color type 3: a palette image');
  const img = await decodePng(png);
  assert.equal(img.width, W);
  assert.equal(img.height, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const k = idx(x, y) * 3;
    assert.deepEqual([...img.data.subarray(i, i + 4)], [PAL[k], PAL[k + 1], PAL[k + 2], 255], `pixel ${x},${y}`);
  }
});

test('encodeIndexedPng: an index past the palette is refused, not written as a broken file', async () => {
  await assert.rejects(encodeIndexedPng(4, 4, PAL, (_y0, rows) => new Uint8Array(rows * 4).fill(3)), /past the 3-color palette/);
});

test('encodeIndexedPng: a palette that is not whole RGB triples, or over 256 colors, is refused', async () => {
  await assert.rejects(encodeIndexedPng(2, 2, new Uint8Array(4), (_y0, rows) => new Uint8Array(rows * 2)), /3 to 768 bytes/);
  await assert.rejects(encodeIndexedPng(2, 2, new Uint8Array(771), (_y0, rows) => new Uint8Array(rows * 2)), /3 to 768 bytes/);
});

test('encodeIndexedPng: an alpha table decodes as each palette entry’s transparency', async () => {
  const png = await encodeIndexedPng(3, 1, PAL, () => new Uint8Array([0, 1, 2]), { alpha: new Uint8Array([0, 128]) });
  const img = await decodePng(png);
  assert.deepEqual([img.data[3], img.data[7], img.data[11]], [0, 128, 255], 'entries past the table stay opaque');
  await assert.rejects(encodeIndexedPng(1, 1, PAL, () => new Uint8Array(1), { alpha: new Uint8Array(4) }), /4 alpha values for a 3-color palette/);
});
