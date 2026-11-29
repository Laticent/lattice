/**
 * The fleet simulator (tools/fleet-sim.mjs): every scenario replays against the real merge gate,
 * merge-question builder, eligibility rules, card renderer and tag check, and its numbers are an
 * efficiency baseline (test/fixtures/fleet-sim-baseline.json).
 *
 * Fails when:
 *   - a scenario finds a defect: the gate refused an approval the owner gave, allowed one the
 *     owner never gave, or a PR the owner wanted never merged;
 *   - a number rose above the baseline without a bless (`node tools/fleet-sim.mjs --bless`, and
 *     the PR says why).
 * Deterministic: a fixed seed, a simulated clock, no network (HARD RULE #32).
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
  test('no scenario finds a defect, and no number rose above the baseline', () => {
    const baseline = JSON.parse(fs.readFileSync(sim.BASELINE, 'utf8'));
    const { rose, defects } = sim.compare(sim.simulate(), baseline);
    assert.deepEqual(defects, [], 'a defect: fix the code, never bless around it');
    assert.deepEqual(rose, [], 'a number rose: if the change is worth it, run node tools/fleet-sim.mjs --bless and say why in the PR');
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

  test('the check can fail: a rise over the baseline is reported, a fall is not', () => {
    const [r] = sim.simulate(['10 PRs']);
    const lower = { scenarios: { '10 PRs': { ...r.metrics, messages: r.metrics.messages - 1 } } };
    const higher = { scenarios: { '10 PRs': { ...r.metrics, wakes: r.metrics.wakes + 1 } } };
    assert.match(sim.compare([r], lower).rose.join(), /messages/);
    assert.deepEqual(sim.compare([r], higher).rose, []);
    assert.match(sim.compare([r], higher).fell.join(), /wakes/);
  });
});
