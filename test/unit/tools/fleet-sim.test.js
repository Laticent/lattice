/**
 * The fleet simulator (tools/fleet-sim.mjs): every scenario replays against the real merge gate,
 * merge-question builder, eligibility rules, card renderer and tag check, and its numbers are an
 * efficiency baseline (test/fixtures/fleet-sim-baseline.json).
 *
 * Fails when:
 *   - a scenario finds a defect: the gate refused an approval the owner gave, allowed one the
 *     owner never gave, or a PR the owner wanted never merged;
 *   - a number, or a known finding's count, moved either way without a bless (`node
 *     tools/fleet-sim.mjs --bless`, and the PR says why): a fall that is not blessed would let a
 *     later regression back to the old number pass.
 * Deterministic: fixed scenarios, a simulated clock, no network and no randomness (HARD RULE #32).
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..', '..', '..');
let sim;
before(async () => {
  sim = await import(path.join(REPO, 'tools', 'fleet-sim.mjs'));
});

describe('fleet-sim', () => {
  test('no scenario finds a defect, and every number matches the baseline', () => {
    const baseline = JSON.parse(fs.readFileSync(sim.BASELINE, 'utf8'));
    const { rose, fell, defects } = sim.compare(sim.simulate(), baseline);
    assert.deepEqual(defects, [], 'a defect: fix the code, never bless around it');
    assert.deepEqual(rose, [], 'a number rose: if the change is worth it, run node tools/fleet-sim.mjs --bless and say why in the PR');
    assert.deepEqual(fell, [], 'a number fell: lock the gain in with node tools/fleet-sim.mjs --bless');
  });

  test('the baseline names every scenario, and nothing else', () => {
    const baseline = JSON.parse(fs.readFileSync(sim.BASELINE, 'utf8'));
    assert.deepEqual(Object.keys(baseline.scenarios).sort(), Object.keys(sim.SCENARIOS).sort());
  });

  test('two runs give the same numbers and findings', () => {
    assert.deepEqual(sim.simulate(), sim.simulate());
  });

  test('the check can fail: a gate that refuses every merge is caught', () => {
    const refuse = () => ({ allow: false, reason: 'refused by the test' });
    const [r] = sim.simulate(['10 PRs'], { gate: refuse });
    const kinds = new Set(r.findings.filter((x) => x.severity === 'defect').map((x) => x.kind));
    assert.ok(kinds.has('valid-approval-refused'), [...kinds].join());
    assert.ok(kinds.has('left-open'), [...kinds].join());
  });

  test('the check can fail: a gate that allows every merge is caught', () => {
    const allow = () => ({ allow: true, reason: 'allowed by the test' });
    const [r] = sim.simulate(['auto on and off'], { gate: allow });
    assert.ok(r.findings.some((x) => x.kind === 'approval-never-given'), 'the held PR merged');
  });

  test('the check can fail: a rise and a fall are each reported, numbers and known findings alike', () => {
    const [r] = sim.simulate(['two sessions on one test']);
    const base = { ...r.metrics, known: r.known };
    const lower = { scenarios: { [r.name]: { ...base, messages: r.metrics.messages - 1 } } };
    const higher = { scenarios: { [r.name]: { ...base, wakes: r.metrics.wakes + 1 } } };
    const fewerKnown = { scenarios: { [r.name]: { ...base, known: { ...r.known, 'duplicate-blocker': 0 } } } };
    assert.match(sim.compare([r], lower).rose.join(), /messages/);
    assert.match(sim.compare([r], higher).fell.join(), /wakes/);
    assert.match(sim.compare([r], fewerKnown).rose.join(), /known duplicate-blocker 0 -> 1/);
    assert.deepEqual(sim.compare([r], { scenarios: { [r.name]: base } }), { rose: [], fell: [], defects: [] });
  });

  test('the sweep reruns every scenario at three paces, and messages do not depend on the pace', () => {
    const out = sim.sweep();
    assert.deepEqual(Object.keys(out).sort(), Object.keys(sim.SCENARIOS).sort());
    for (const [name, m] of Object.entries(out)) assert.equal(new Set(m.messages).size, 1, name);
  });
});
