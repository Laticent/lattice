/**
 * Only `main` saves what pull requests and the merge queue read (#3656 slices A11 and A12).
 *
 * A cache saved on a pull request lands under refs/pull/<N>/merge, which no other PR reads; one saved in a merge-queue run
 * lands under its gh-readonly-queue ref, which nothing reads. So ci.yml restores its studio-smoke Chromium and its pinned
 * marp-cli and never saves them, and apt-cache-warm.yml keeps both on main under the very same key and path. The warmer's
 * repair is the one job there with `actions: write`.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = (f) => YAML.parse(fs.readFileSync(path.join(ROOT, '.github', 'workflows', f), 'utf8'));
const ci = read('ci.yml');
const warm = read('apt-cache-warm.yml');
const FAMILIES = ['playwright-chromium-', 'marp-cli-pin-'];
const steps = (wf) => Object.entries(wf.jobs).flatMap(([job, j]) => (j.steps || []).map((s) => ({ job, ...s })));
const cacheSteps = (wf, family) => steps(wf).filter((s) => /^actions\/cache(\/(save|restore))?@/.test(s.uses || '') && String(s.with?.key || '').startsWith(family));

test('ci.yml restores these entries and never saves them', () => {
  for (const family of FAMILIES) {
    const found = cacheSteps(ci, family);
    assert.ok(found.length, `ci.yml has no ${family} step`);
    for (const s of found) assert.match(s.uses, /^actions\/cache\/restore@/, `${s.job}: ${family} must be restore-only (actions/cache saves at the end of the job)`);
  }
});

test('the warmer saves each on main under the same key and path, and nowhere else', () => {
  for (const family of FAMILIES) {
    const ours = cacheSteps(ci, family)[0];
    const saves = cacheSteps(warm, family).filter((s) => /^actions\/cache\/save@/.test(s.uses));
    assert.equal(saves.length, 1, `apt-cache-warm.yml must save ${family} once`);
    assert.equal(saves[0].with.key, ours.with.key, `${family}: the warmer's key must be ci.yml's, or it warms an entry ci.yml never reads`);
    assert.equal(saves[0].with.path, ours.with.path, `${family}: same path`);
    assert.match(saves[0].if, /github\.event_name != 'pull_request'/, `${family}: a pull request run must not save into its own scope`);
    const restore = cacheSteps(warm, family).find((s) => /^actions\/cache\/restore@/.test(s.uses));
    assert.equal(restore.with.key, ours.with.key);
  }
});

test('in the warmer, only the repair job holds actions: write, and it runs only tools/cache-repair.mjs', () => {
  assert.equal(warm.permissions.actions, undefined, 'never at workflow level');
  for (const [name, j] of Object.entries(warm.jobs)) {
    assert.equal(j.permissions?.actions === 'write', name === 'repair', `${name}: actions: write belongs to repair only`);
  }
  const runs = warm.jobs.repair.steps.map((s) => s.run || '').join('\n');
  assert.match(runs, /node tools\/cache-repair\.mjs/);
  assert.doesNotMatch(runs, /npm (ci|install)|apt-get/, 'the write token never sits beside an install');
  assert.deepEqual(warm.jobs.repair.needs, ['apt', 'apt-container', 'browsers']);
});

test('every job that can hit a misfit records it for the repair job instead of failing', () => {
  for (const job of ['apt', 'apt-container', 'browsers']) {
    const s = warm.jobs[job].steps;
    assert.ok(!s.some((x) => /Fail on a repair/.test(x.name || '')), `${job}: no fail-and-wait step`);
    const up = s.find((x) => /^actions\/upload-artifact@/.test(x.uses || '') && /misfit/.test(x.with?.name || ''));
    assert.ok(up, `${job}: uploads its misfit family`);
    assert.match(up.with.name, /^misfit-\$\{\{ github\.job \}\}-\$\{\{ strategy\.job-index \}\}$/, `${job}: one artifact name per leg`);
  }
});

test('a pull request never deletes main\'s entries: the real repair runs off pull requests only', () => {
  // #3659's own pull-request run deleted three real misfit families on main before the change was approved.
  const repairSteps = warm.jobs.repair.steps;
  const real = repairSteps.find((s) => s.name === 'Delete every entry of each family');
  assert.match(real.if, /github\.event_name != 'pull_request'/);
  assert.doesNotMatch(real.run, /--fresh-ok/, 'the real repair keeps the fresh-misfit guard, so it cannot loop');
  for (const s of repairSteps.filter((x) => /--fresh-ok/.test(x.run || ''))) {
    assert.match(s.if, /github\.event_name == 'pull_request'/, `${s.name}: --fresh-ok is the self-test's only`);
    assert.match(JSON.stringify(s.env || {}), /apt-repairtest-/, s.name);
  }
  const dispatchStep = repairSteps.find((s) => /gh workflow run/.test(s.run || ''));
  assert.match(dispatchStep.if, /steps\.deleted\.outputs\.deleted != '0'/, 'a fresh run only after a real delete');
  const dispatch = repairSteps.find((s) => /gh workflow run/.test(s.run || ''));
  assert.match(dispatch.if, /github\.event_name != 'pull_request'/);
  // Every other step that runs the script is main-only, a dry run, or the self-test on its own throwaway family.
  for (const s of repairSteps.filter((x) => /cache-repair\.mjs/.test(x.run || '') && x !== real)) {
    if (/github\.event_name != 'pull_request'/.test(s.if || '')) continue;
    assert.match(s.if, /github\.event_name == 'pull_request'/, s.name);
    const dry = /--dry-run/.test(s.run);
    const throwaway = /apt-repairtest-\$\{\{ github\.run_id \}\}/.test(JSON.stringify(s.env || {}));
    assert.ok(dry || throwaway, `${s.name}: on a pull request, only a dry run or the throwaway family`);
  }
  const prune = repairSteps.find((s) => /--prune-codeql(?! --dry-run)/.test(s.run || '') && !/--dry-run/.test(s.run || ''));
  assert.match(prune.if, /github\.event_name != 'pull_request'/, 'the real CodeQL prune runs on main only');
});
