// What may reach feybon.studio: a release, and nothing else (engineering/decisions/2027-01-01-app-updates.md §2). The
// three workflows that publish and check the Studio name each other by their titles and share one recipe; a rename or a
// new trigger breaks that without an error anywhere, so it is held here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parse } = require('yaml');
const { STUDIO_SOURCES } = require('../../../tools/release.js');

const read = (f) => parse(readFileSync(join(__dirname, '../../../.github', f), 'utf8'));
const release = read('workflows/studio-publish.yml');
const toTest = read('workflows/studio-test-publish.yml');
const live = read('workflows/live-check.yml');
const counts = read('workflows/page-count-canary.yml');
const npmRelease = read('workflows/release-publish.yml');
const action = read('actions/publish-studio/action.yml');
const publishStep = (wf) => wf.jobs.publish.steps.find((s) => s.uses === './.github/actions/publish-studio');

test('a push to main publishes the test address only', () => {
  assert.deepEqual(Object.keys(release.on).sort(), ['workflow_dispatch', 'workflow_run']);
  assert.equal(release.on.workflow_dispatch.inputs.tag.required, true);
  assert.deepEqual(toTest.on.push.branches, ['main']);
  assert.ok(toTest.on.push.paths.includes('packages/feybon/package.json'));
  assert.equal(publishStep(toTest).with.target, 'test');
  assert.equal(publishStep(release).with.target, 'release');
});

test('what publishes the test Studio is what a release counts as a Studio change', () => {
  // Besides the sources: the built dist/, the version file, and the publish itself.
  const own = ['dist/**', 'packages/feybon/package.json', '.github/workflows/studio-test-publish.yml', '.github/actions/publish-studio/**'];
  const paths = toTest.on.push.paths.filter((p) => !own.includes(p)).map((p) => p.replace(/\/\*\*$/, ''));
  assert.deepEqual(paths.sort(), [...STUDIO_SOURCES].sort());
});

test('feybon.studio is published only from the release the script chose', () => {
  assert.equal(publishStep(release).if, "steps.release.outputs.tag != ''");
  const steps = release.jobs.publish.steps;
  const at = (re) => steps.findIndex((s) => re.test(s.run ?? ''));
  assert.ok(at(/studio-release\.js/) >= 0 && at(/studio-release\.js/) < at(/git checkout --detach "\$COMMIT"/));
  assert.ok(at(/git checkout --detach/) < steps.indexOf(publishStep(release)));
  assert.notEqual(release.jobs.publish.concurrency.group, toTest.concurrency.group);
});

test('a failed release run, or one from another branch, publishes nothing', () => {
  const cond = release.jobs.publish.if;
  const runs = (event_name, run, ref = 'refs/heads/main') => Function('github', `return ${cond}`)({ ref, event_name, event: { workflow_run: run } });
  assert.equal(runs('workflow_run', { conclusion: 'success', head_branch: 'main' }), true);
  for (const conclusion of ['failure', 'cancelled', 'skipped', 'timed_out']) assert.equal(runs('workflow_run', { conclusion, head_branch: 'main' }), false, conclusion);
  assert.equal(runs('workflow_run', { conclusion: 'success', head_branch: 'feature' }), false);
  assert.equal(runs('workflow_dispatch', undefined), true);
  assert.equal(runs('workflow_dispatch', undefined, 'refs/heads/feature'), false);
});

test('no run that holds the Cloudflare key starts from a pull request, and the token can only read', () => {
  for (const wf of [release, toTest]) {
    assert.deepEqual(wf.permissions, { contents: 'read' });
    assert.equal(wf.jobs.publish.permissions, undefined);
    for (const t of ['pull_request', 'pull_request_target', 'issue_comment']) assert.equal(wf.on[t], undefined);
    // Only the last step of the recipe sees the key: no build step, and so no package script, has it.
    const users = action.runs.steps.filter((s) => JSON.stringify(s).includes('cloudflare-token'));
    assert.deepEqual(users.map((s) => s.uses), ['cloudflare/wrangler-action@v3']);
  }
});

test('the shared recipe sends each target to its own branch, and refuses any other word', () => {
  const script = action.runs.steps.find((s) => s.id === 'to').run;
  // A scratch file stands in for the runner's output file; the wrapper prints what the script wrote there.
  const wrapper = 'export GITHUB_OUTPUT=$(mktemp); bash -e -c "$SCRIPT" >/dev/null; code=$?; cat "$GITHUB_OUTPUT"; rm "$GITHUB_OUTPUT"; exit $code';
  const run = (TARGET) => {
    const r = spawnSync('bash', ['-c', wrapper], { encoding: 'utf8', env: { PATH: process.env.PATH, SCRIPT: script, TARGET } });
    return [r.status, r.stdout];
  };
  assert.deepEqual(run('release'), [0, 'branch=main\nflag=\n']);
  assert.deepEqual(run('test'), [0, 'branch=test\nflag=--test\n']);
  for (const bad of ['', 'main', 'Release']) assert.deepEqual(run(bad), [1, '']);
});

test('the files of earlier versions are added after staging, before the deploy, and a failure there stops nothing', () => {
  const steps = action.runs.steps;
  const at = (re) => steps.findIndex((s) => re.test(s.run ?? s.uses ?? ''));
  const keep = at(/keep-old-files\.mjs/);
  assert.ok(at(/stage-studio-origin\.mjs/) < keep && keep < at(/wrangler-action/));
  assert.equal(steps[keep]['continue-on-error'], true);
  // The target picks the address the old files come from, so the two addresses cannot mix.
  assert.match(steps[keep].env.TARGET, /^\$\{\{ inputs\.target \}\}$/);
  assert.match(steps[keep].env.TAKE_AWAY, /^\$\{\{ inputs\.take-away \}\}$/);
  assert.match(steps[keep].env.ALSO_FROM, /^\$\{\{ inputs\.also-from \}\}$/);
  assert.equal(steps[keep].run, 'node docs/scripts/keep-old-files.mjs "$TARGET" --take-away "$TAKE_AWAY" --also-from "$ALSO_FROM"');
  for (const wf of [release, toTest]) {
    assert.equal(wf.on.workflow_dispatch.inputs.take_away.required, false);
    assert.match(publishStep(wf).with['take-away'], /^\$\{\{ inputs\.take_away \}\}$/);
    assert.equal(wf.on.workflow_dispatch.inputs.also_from.required, false);
    assert.match(publishStep(wf).with['also-from'], /^\$\{\{ inputs\.also_from \}\}$/);
  }
});

test('the workflows that start each other use the titles that exist', () => {
  assert.deepEqual(release.on.workflow_run.workflows, [npmRelease.name]);
  for (const name of [release.name, toTest.name]) assert.ok(live.on.workflow_run.workflows.includes(name), name);
  assert.ok(counts.on.workflow_run.workflows.includes(release.name));
  assert.ok(!counts.on.workflow_run.workflows.includes(toTest.name));
  const text = JSON.stringify(live.jobs);
  assert.ok(text.includes(`'${release.name}'`) && text.includes(`'${toTest.name}'`));
});

test('the page count still runs after a release, whose publish is not started by a push', () => {
  assert.match(Object.values(counts.jobs)[0].if, /"push", "workflow_run", "workflow_dispatch"/);
});
