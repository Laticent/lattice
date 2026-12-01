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
// "main only" means main's own ref, not "anything but a pull request": a dispatch on another branch runs that branch's
// unapproved copy (checker 4 on #3659). Compared as exact strings, so a loosened gate cannot hide inside a longer one.
const MAIN = "github.ref == 'refs/heads/main' && github.event_name != 'pull_request'";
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
    assert.ok(saves[0].if.endsWith(`&& ${MAIN}`) && !/\|\|/.test(saves[0].if), `${family}: only main saves (got ${saves[0].if})`);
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
    assert.match(up.with.name, /^misfit-\$\{\{ github\.job \}\}-\$\{\{ strategy\.job-index \}\}-\$\{\{ github\.run_attempt \}\}$/, `${job}: one artifact name per leg and attempt`);
  }
});

test('a pull request never deletes main\'s entries: the real repair runs off pull requests only', () => {
  // #3659's own pull-request run deleted three real misfit families on main before the change was approved.
  const repairSteps = warm.jobs.repair.steps;
  const real = repairSteps.find((s) => s.name === 'Delete every entry of each family');
  assert.equal(real.if, `steps.found.outputs.count != '0' && ${MAIN}`);
  assert.doesNotMatch(real.run, /--fresh-ok/, 'the real repair keeps the fresh-misfit guard, so it cannot loop');
  for (const s of repairSteps.filter((x) => /--fresh-ok/.test(x.run || ''))) {
    assert.match(s.if, /github\.event_name == 'pull_request'/, `${s.name}: --fresh-ok is the self-test's only`);
    assert.match(JSON.stringify(s.env || {}), /apt-repairtest-/, s.name);
  }
  const dispatchStep = repairSteps.find((s) => /gh workflow run/.test(s.run || ''));
  assert.equal(dispatchStep.if, `always() && steps.deleted.outputs.deleted != '' && steps.deleted.outputs.deleted != '0' && ${MAIN}`, 'a fresh run only after a real delete, on main');
  const dispatch = repairSteps.find((s) => /gh workflow run/.test(s.run || ''));
  assert.ok(dispatch.if.endsWith(`&& ${MAIN}`));
  // Every other step that runs the script is main-only, a dry run, or the self-test on its own throwaway family.
  for (const s of repairSteps.filter((x) => /cache-repair\.mjs/.test(x.run || '') && x !== real)) {
    if (String(s.if || '').endsWith(`&& ${MAIN}`) && !/\|\|/.test(s.if)) continue;
    assert.match(s.if, /github\.event_name == 'pull_request'/, s.name);
    const dry = /--dry-run/.test(s.run);
    const throwaway = /apt-repairtest-\$\{\{ github\.run_id \}\}/.test(JSON.stringify(s.env || {}));
    assert.ok(dry || throwaway, `${s.name}: on a pull request, only a dry run or the throwaway family`);
  }
  const prune = repairSteps.find((s) => /--prune-codeql(?! --dry-run)/.test(s.run || '') && !/--dry-run/.test(s.run || ''));
  assert.equal(prune.if, `always() && ${MAIN}`, 'the real CodeQL prune runs on main only, and a red family repair cannot skip it');
  assert.ok(repairSteps.indexOf(prune) < repairSteps.indexOf(real), 'the cap runs before the family repair');
});

test('ci-pins checks that each save landed, as the other warmer jobs do', () => {
  const s = warm.jobs['ci-pins'].steps;
  for (const id of ['pw-landed', 'marp-landed']) {
    const look = s.find((x) => x.id === id);
    assert.ok(look, id);
    assert.equal(look.with['lookup-only'], true);
    assert.ok(s.some((x) => /exit 1/.test(x.run || '') && (x.if || '').includes(`steps.${id}.outputs.cache-hit != 'true'`)), `${id}: a missing entry fails the job`);
  }
});

test('the repair reads only this attempt\'s misfits', () => {
  const up = warm.jobs.apt.steps.find((x) => /^actions\/upload-artifact@/.test(x.uses || ''));
  assert.match(up.with.name, /-\$\{\{ github\.run_attempt \}\}$/);
  const dl = warm.jobs.repair.steps.find((x) => /^actions\/download-artifact@/.test(x.uses || ''));
  assert.equal(dl.with.pattern, 'misfit-*-${{ github.run_attempt }}');
});

test('a lockfile change on main warms its entries at once, not at the next scheduled run', () => {
  // Owner, 2026-11-30 (event 0f006eff): the schedule ran 5 to 9 hours apart, so a pin bump left PRs installing from
  // the network until then. Every file hashed into a ci.yml restore-only key must trigger the warmer on main, read from
  // ci.yml itself so a third restore-only cache cannot slip past (maker-checker on #3683).
  const push = warm.on.push;
  assert.deepEqual(push.branches, ['main']);
  const keyed = steps(ci)
    .filter((s) => /^actions\/cache\/restore@/.test(s.uses || ''))
    // The queue's puppeteer restore (#3656 D) is not a warmer pin: integration-nightly, golden-bless and three other
    // nightlies save that key on main. The queue never had a readable copy of its own, so a lockfile bump costs it
    // a Chrome download until the next nightly, as before.
    .filter((s) => String(s.with?.path || '') !== '~/.cache/puppeteer')
    .flatMap((s) => [...String(s.with?.key || '').matchAll(/hashFiles\('([^']+)'\)/g)].map((m) => m[1]));
  assert.deepEqual([...new Set(keyed)].sort(), ['docs/package-lock.json', 'test/fixtures/marp-cli/package-lock.json']);
  for (const lock of keyed) assert.ok(push.paths.includes(lock), `${lock} keys a ci.yml restore-only cache, so it must trigger a warm run on main`);
});
