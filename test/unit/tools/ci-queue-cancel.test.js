/**
 * The merge queue's cross-job cancel (`queue-cancel-<tier>` in `.github/workflows/ci.yml`, plan #3656).
 *
 * What it pins: every tier the `ci` gate requires has a job that cancels the rest of a merge-group run
 * once that tier fails, and only then; `actions: write` lives in those jobs' own blocks and nowhere
 * else; the cancel jobs stay outside the gate's `needs`; and the step calls the run-cancel API for
 * THIS run. The gate naming the failed tier rather than the canceled ones is pinned in
 * ci-gate-cancelled-tier.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const YAML = require('yaml');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const ci = YAML.parse(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'));
const required = ci.jobs.ci.needs.filter((j) => j !== 'changes');
const cancelJobs = Object.entries(ci.jobs).filter(([name]) => name.startsWith('queue-cancel-'));

test('every required tier has a queue-cancel job that needs only that tier', () => {
  for (const tier of required) {
    const job = ci.jobs[`queue-cancel-${tier}`];
    assert.ok(job, `no queue-cancel-${tier}: a failure in ${tier} would leave the rest of the queue run spending minutes`);
    assert.deepEqual([job.needs].flat(), [tier]);
  }
  assert.equal(cancelJobs.length, required.length, 'a queue-cancel job for a tier the gate does not require');
});

test('a cancel job runs only on a failure, and only in the merge queue', () => {
  for (const [name, job] of cancelJobs) {
    assert.match(job.if, /^failure\(\) && github\.event_name == 'merge_group'$/, name);
  }
});

test('actions: write sits only in the cancel jobs, each of which runs one step and no repo code', () => {
  assert.equal(ci.permissions.actions, undefined, 'the workflow-level block must stay read-only');
  for (const [name, job] of Object.entries(ci.jobs)) {
    const writes = job.permissions?.actions === 'write';
    assert.equal(writes, name.startsWith('queue-cancel-'), `${name}: actions: write is for the cancel jobs only`);
  }
  for (const [name, job] of cancelJobs) {
    assert.deepEqual(job.permissions, { actions: 'write' }, name);
    assert.equal(job.steps.length, 1, `${name}: one step`);
    assert.equal(job.steps[0].uses, undefined, `${name}: no action, no checkout`);
  }
});

test('no cancel job is in the gate\'s needs, so a failed cancel changes no verdict', () => {
  for (const [name] of cancelJobs) assert.ok(!ci.jobs.ci.needs.includes(name), name);
});

/** Run a cancel job's step with a stub `gh` that records its arguments and exits `ghExit`. */
function runCancel(job, ghExit) {
  const values = { 'github.token': 'T', 'github.repository': 'Laticent/lattice', 'github.run_id': '4242' };
  const script = job.steps[0].run.replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_m, expr) => {
    if (!(expr in values)) throw new Error(`the step reads ${expr}, which this test does not fill in`);
    return values[expr];
  });
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-cancel-'));
  const log = path.join(bin, 'calls');
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho "$@" >> "${log}"\nexit ${ghExit}\n`, { mode: 0o755 });
  const out = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  fs.rmSync(bin, { recursive: true, force: true });
  return { code: out.status, text: out.stdout + out.stderr, calls };
}

test('the step cancels THIS run through the run-cancel API', () => {
  for (const [name, job] of cancelJobs) {
    const r = runCancel(job, 0);
    assert.equal(r.code, 0, name);
    assert.equal(r.calls.trim(), 'api -X POST repos/Laticent/lattice/actions/runs/4242/cancel', name);
  }
});

test('a cancel call that fails warns and does not fail the job', () => {
  const r = runCancel(ci.jobs['queue-cancel-unit'], 1);
  assert.equal(r.code, 0);
  assert.match(r.text, /::warning::the cancel call failed/);
});
