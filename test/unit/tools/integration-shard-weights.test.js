/**
 * Unit: the integration shard weights (test/integration/shard-weights.json) are COLD timings.
 *
 * CI renders with the test render cache off (CI=true; test/helpers/render.js), so a weight timed with a warm local
 * cache undercounts a rendering file. On 2026-12-11 two files carried warm weights, frame-identity-agrees at 2.2 s
 * and slide-contrast at 17.5 s. Cold they take 255–269 s and 176 s here. The planner packed them into leg 1 as if
 * they were free, and that leg ran 797–1,252 s of tests against its peers' ~590–720 s, hitting the 25-minute leg cap
 * in the merge queue (run 48811726415 ejected #4045).
 *
 * Each floor below is a cold measurement: `CI=true LATTICE_TEST_NO_CACHE=1 node --test <file>`, file alone, on a 4-vCPU
 * sandbox. A weight may differ by machine, so the floor is half the measurement: a warm weight is 10x or more below
 * it, and a cold re-bless is never refused.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const WEIGHTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/integration/shard-weights.json'), 'utf8'));

/**
 * Cold seconds, measured 2026-12-11 (file alone, render cache off): every integration file that took 100 s or more
 * in the full cold re-bless. These are the files a warm timing hurts most, since the planner balances legs on them.
 */
const COLD = {
  'test/integration/export/export-formats.test.js': 350.6,
  'test/integration/export/html-player.test.js': 254.7,
  'test/integration/export/marp-vscode-css-parity.test.js': 196.9,
  'test/integration/export/office-conformance.test.js': 247.1,
  'test/integration/export/strip-notes-every-format.test.js': 111.2,
  'test/integration/export/strip-notes-no-fingerprint.test.js': 140.4,
  'test/integration/invariants/axe-a11y.test.js': 280,
  'test/integration/invariants/frame-identity-agrees.test.js': 257.2,
  'test/integration/invariants/jank-sweep.test.js': 144.3,
  'test/integration/invariants/palette-sweep-gallery.test.js': 240.6,
  'test/integration/invariants/read-export.test.js': 112.4,
  'test/integration/invariants/slide-contrast.test.js': 205,
  'test/integration/parity/content-clipped-pill.test.js': 161.9,
};

describe('integration shard weights are cold timings', () => {
  for (const [file, cold] of Object.entries(COLD)) {
    it(`${path.basename(file)} weighs at least half its cold time (${cold} s)`, () => {
      assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} is gone: drop it from COLD`);
      const w = WEIGHTS[file];
      assert.ok(Number.isFinite(w), `${file} has no weight, so the planner gives it the median`);
      assert.ok(w >= cold / 2, `${file} weighs ${w} s, under half its cold ${cold} s: a warm-cache timing? Re-time it with LATTICE_TEST_NO_CACHE=1`);
    });
  }
});
