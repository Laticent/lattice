/**
 * CI runs the real-install test on the exact Node version `engines.node` promises.
 *
 * Why: every other CI leg pins `node-version: 22`, the newest 22.x, so a floor stated too low passes
 * CI unseen. Node 22.13 to 22.16 mishandle the package's ES entry (engineering/development/setup.md §Node).
 * The owner approved one step for this on 2026-11-30: shard 2 of `ci.yml`'s integration job switches
 * to the floor and re-runs test/integration/export/installed-package.test.js.
 *
 * The contract: that step exists, it pins exactly the floor in packages/lattice/package.json's
 * `engines.node`, it checks `node -v`, and it runs the installed-package test. Raise the floor and
 * this fails until ci.yml follows.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CI = path.join(ROOT, '.github', 'workflows', 'ci.yml');
const MANIFEST = path.join(ROOT, 'packages', 'lattice', 'package.json');
const INSTALLED = 'test/integration/export/installed-package.test.js';

/** The floor from `engines.node`, which must read `>=X.Y.Z`. */
function floorOf(manifest) {
  const m = /^>=(\d+\.\d+\.\d+)$/.exec(manifest.engines?.node ?? '');
  assert.ok(m, `engines.node must read ">=X.Y.Z", got ${JSON.stringify(manifest.engines?.node)}`);
  return m[1];
}

/** The integration job's floor steps: the setup-node switch, then the run that follows it. */
function floorSteps(doc) {
  const steps = doc.jobs?.integration?.steps ?? [];
  const at = steps.findIndex((s) => /^actions\/setup-node@/.test(s.uses ?? '') && s.if);
  return at < 0 ? null : { setup: steps[at], run: steps[at + 1] };
}

/** Problems with the floor steps, empty when they hold the contract. */
function check(doc, floor) {
  const found = floorSteps(doc);
  if (!found) return ['no conditional actions/setup-node step in jobs.integration'];
  const { setup, run } = found;
  const problems = [];
  if (String(setup.with?.['node-version']) !== floor) {
    problems.push(`the floor step pins ${setup.with?.['node-version']}, engines.node says ${floor}`);
  }
  if (!run || run.if !== setup.if) problems.push('the step after the switch must run under the same `if:`');
  // The `if:` must name a leg that exists, or the step never runs and nothing says so.
  const shard = /^matrix\.shard == (\d+)$/.exec(String(setup.if).trim());
  const legs = doc.jobs.integration.strategy?.matrix?.shard ?? [];
  if (!shard || !legs.includes(Number(shard[1]))) {
    problems.push(`the floor steps' if: (${setup.if}) must be "matrix.shard == N" for a shard in [${legs}]`);
  }
  if (setup['continue-on-error'] || run?.['continue-on-error']) problems.push('a floor step may not continue on error');
  const script = String(run?.run ?? '');
  if (!script.includes(`v${floor}`)) problems.push(`the run step must check node -v is v${floor}`);
  if (!script.includes(INSTALLED)) problems.push(`the run step must run ${INSTALLED}`);
  return problems;
}

test('ci.yml runs the installed-package test on the engines.node floor', () => {
  const doc = YAML.parse(fs.readFileSync(CI, 'utf8'));
  const floor = floorOf(JSON.parse(fs.readFileSync(MANIFEST, 'utf8')));
  assert.deepEqual(check(doc, floor), []);
});

test('failing arms: each broken shape is caught', () => {
  const doc = YAML.parse(fs.readFileSync(CI, 'utf8'));
  const floor = floorOf(JSON.parse(fs.readFileSync(MANIFEST, 'utf8')));
  const mutate = (fn) => {
    const copy = structuredClone(doc);
    fn(floorSteps(copy), copy);
    return check(copy, floor);
  };
  // The floor rises and ci.yml does not follow.
  assert.notDeepEqual(check(doc, '22.18.0'), []);
  // The pin drifts to a range.
  assert.notDeepEqual(mutate(({ setup }) => { setup.with['node-version'] = 22; }), []);
  // The version check goes.
  assert.notDeepEqual(mutate(({ run }) => { run.run = `node --test ${INSTALLED}`; }), []);
  // The test goes.
  assert.notDeepEqual(mutate(({ run }) => { run.run = `test "$(node -v)" = v${floor}`; }), []);
  // The run loses its condition, so it would run on a leg still on the newest 22.x.
  assert.notDeepEqual(mutate(({ run }) => { delete run.if; }), []);
  // The steps target a leg the matrix does not have, so they never run.
  assert.notDeepEqual(mutate(({ setup, run }) => { setup.if = 'matrix.shard == 9'; run.if = setup.if; }), []);
  // A red floor run is swallowed.
  assert.notDeepEqual(mutate(({ run }) => { run['continue-on-error'] = true; }), []);
  // The steps go.
  assert.notDeepEqual(mutate((_, copy) => {
    copy.jobs.integration.steps = copy.jobs.integration.steps.filter((s) => !s.if || !/setup-node/.test(s.uses ?? ''));
  }), []);
  // A floor that is not ">=X.Y.Z" is refused.
  assert.throws(() => floorOf({ engines: { node: '>=22' } }));
});
