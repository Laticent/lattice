// The collage packer moved from lib/core/collage-pack.js into @laticent/mosaico and was rewritten
// for speed. This pins that the move changed nothing a deck can see: 240 seeded random photo
// sets of 0-7 photos, 12 sets of repeated shapes (the ones that reach the tie-break) and 6 sets
// whose tile balance sits on a rounding boundary (the ones where a mirror can survive the
// dedupe), each in 16 variants (free/ordered × tight/fill × hero or not × bleed or
// not), return what the packer returned at 69b521f, byte for byte
// (engineering/decisions/2026-10-16-mosaico-layout-library.md §8 slice 1).
//
// The golden holds an 8-hex FNV-1a hash of `JSON.stringify(packCollage(...))` per case, so a
// failure names the case; print the result for that case to see what moved. Never regenerate
// the golden to make this pass: it is a record of the old packer, which no longer exists here.
//
// The collage has its own score now (collage.pack.js, PHOTO_WEIGHTS), so these cases ask for the old one.
// The old packer also gave up a layout that no grid can hold without trying its mirror image. Where the
// mirror won, the case is in `mirrored.json` with the result it has now.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { packCollage } = require('../../../lib/layouts/imagery/collage/collage.pack');
const { cases, hash, SETS } = require('../../fixtures/collage-golden/cases');
const mirrored = require('../../fixtures/collage-golden/mirrored.json');
const golden = require('../../fixtures/collage-golden/golden.json');

const OLD_BLEED = { empty: 4, smallTile: 5, smallTileFloor: 0.2 };

test('every golden case returns the bytes the old packer returned', () => {
  assert.equal(golden.sets.length, SETS);
  const want = golden.sets.map((s) => s.split(' '));
  const misses = [];
  let n = 0;
  for (const [si, v, aspects, opts] of cases()) {
    n++;
    const got = hash(JSON.stringify(packCollage(aspects, { ...opts, weights: opts.bleed ? OLD_BLEED : {} })));
    if (got !== (mirrored[`${si}.${v}`] ?? want[si][v])) misses.push(`set ${si} variant ${v}: ${JSON.stringify(aspects)} ${JSON.stringify(opts)}`);
  }
  assert.equal(n, 4128);
  assert.deepEqual(misses, [], `${misses.length} case(s) changed:\n${misses.slice(0, 10).join('\n')}`);
});
