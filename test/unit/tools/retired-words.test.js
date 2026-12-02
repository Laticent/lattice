/**
 * Unit: the retired-word check (tools/retired-words.mjs). The old merge modes were retired on
 * 2026-12-01 (owner, phase 1 "A", event 88a9ec6d); a word left in a skill, a doc or a tool would
 * teach a session a switch that no longer exists. This test runs the check over the tracked tree,
 * so CI fails on a hit, and proves the check can fail.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const TOOL = path.join(__dirname, '..', '..', '..', 'tools', 'retired-words.mjs');
let rw;
before(async () => {
  rw = await import(TOOL);
});

test('no retired word is left in the tree', () => {
  const hits = rw.scan();
  assert.deepEqual(hits.map((h) => `${h.file}:${h.line}: ${h.word}`), []);
});

test('failing arm: each retired word is caught, in every spelling a doc would use', () => {
  // The words themselves are the input here, on purpose. retired-word-ok
  for (const line of ['type auto on here', 'Auto-off ends it', 'see "Auto mode"', 'turbo on', 'the /turbo shortcut', 'Night mode', 'night desk', '/desk-night', 'desk:night', 'tools/night-eligible.mjs', 'good night', 'goodnight', 'afk']) { // retired-word-ok
    assert.equal(rw.hitsIn(line).length > 0, true, line);
  }
});

test('ordinary words stay: nightly runs, auto-merge, automation, libjpeg-turbo, and a marked line', () => {
  for (const line of ['the nightly golden bless', 'GitHub auto-merge', 'full automation', 'libjpeg-turbo', 'turbo.json', 'automatic', 'a night', 'tonight']) {
    assert.deepEqual(rw.hitsIn(line), [], line);
  }
  assert.deepEqual(rw.hitsIn("assert('auto on') // retired-word-ok"), []); // retired-word-ok
});

test('the scope: skills, docs, tools and workflow tests; never dated decision records or third-party text', () => {
  for (const f of ['.claude/skills/fleet/SKILL.md', 'CLAUDE.md', 'engineering/workflow/merging.md', 'tools/fleet-sim.mjs', 'test/unit/tools/x.test.js', '.github/workflows/ci.yml']) {
    assert.equal(rw.inScope(f), true, f);
  }
  for (const f of ['engineering/decisions/2026-11-21-night.md', 'docs/src/lib/lastra/decode/jpeg.ts', 'followups.d/3661-p2.md', '.changeset/x.md', 'lib/engine/a.js']) {
    assert.equal(rw.inScope(f), false, f);
  }
});
