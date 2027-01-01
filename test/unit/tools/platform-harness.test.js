/**
 * Unit: tools/platform-harness.js — the warm harness's pure parts: which comments are commands, which authors may drive
 * the runner, which rebuilds a change needs, and that no token reaches a job's environment. And the workflow's lanes:
 * which dispatches run together and which wait.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const yaml = require('js-yaml');
const { parseCommand, authorized, refusalNotice, checkoutDrift, commitLabel, reservedEnv, canWrite, rebuildFor, inlineAssignments, redact, tail, jobEnv, MARK } = require(path.join(__dirname, '..', '..', '..', 'tools', 'platform-harness.js'));

test('a comment that does not start with /harness is not a command', () => {
  assert.equal(parseCommand('looks good'), null);
  assert.equal(parseCommand('please run /harness suite x'), null);
  assert.equal(parseCommand('/harnessing'), null);
  assert.equal(parseCommand(undefined), null);
});

test('suite takes a name and KEY=value pairs', () => {
  assert.deepEqual(parseCommand('/harness suite ios-safari-undo-iphone PROBE=undo DEVICES=iPhone'), {
    verb: 'suite', noBuild: false, suite: 'ios-safari-undo-iphone', env: { PROBE: 'undo', DEVICES: 'iPhone' },
  });
  assert.equal(parseCommand('/harness suite --no-build export-confine').noBuild, true);
  assert.equal(parseCommand('/harness suite').verb, 'invalid');
  assert.equal(parseCommand('/harness suite ../x').verb, 'invalid');
  assert.equal(parseCommand('/harness suite x lower=1').verb, 'invalid');
});

test('a job cannot set the variables that change what runs, or a token', () => {
  // SHELLOPTS=xtrace with PS4=$(…) ran a command in bash before this list was a family (red-team review, 2026-11-21).
  for (const name of ['PATH', 'NODE_OPTIONS', 'BASH_ENV', 'GH_TOKEN', 'DYLD_INSERT_LIBRARIES', 'SHELLOPTS', 'PS4', 'BASHOPTS',
    'GIT_CONFIG_COUNT', 'NPM_CONFIG_SCRIPT_SHELL', 'LD_LIBRARY_PATH', 'PERL5OPT', 'RUBYOPT', 'PYTHONPATH', 'GITHUB_ENV', 'MY_SECRET']) {
    const r = parseCommand(`/harness suite x ${name}=y`);
    assert.equal(r.verb, 'invalid', name);
    assert.match(r.error, /cannot be set/);
  }
  for (const name of ['DEBUG', 'PROBE', 'DEVICES', 'SUITE_DEADLINE', 'GITLAB']) assert.equal(reservedEnv(name), false, name);
});

test('sh runs the first bash fence, CRLF or not', () => {
  assert.deepEqual(parseCommand('/harness sh\nwhy: check the temp dir\n```bash\necho $TMPDIR\nls\n```\n'), {
    verb: 'sh', noBuild: false, script: 'echo $TMPDIR\nls\n',
  });
  assert.equal(parseCommand('/harness sh\r\n```sh\r\nuname -a\r\n```').script, 'uname -a\n');
  assert.equal(parseCommand('/harness sh\n```js\nx\n```').verb, 'invalid');
});

test('the small verbs', () => {
  assert.equal(parseCommand('/harness stop').verb, 'stop');
  assert.equal(parseCommand('/harness status').verb, 'status');
  assert.equal(parseCommand('/harness rerun --no-build').noBuild, true);
  assert.equal(parseCommand('/harness watch off').watch, false);
  assert.equal(parseCommand('/harness watch maybe').verb, 'invalid');
  assert.match(parseCommand('/harness deploy').error, /unknown verb/);
  assert.match(parseCommand('/harness').error, /\(none\)/);
});

test('only the dispatching login, after the session started, drives the runner', () => {
  const since = Date.parse('2026-11-17T18:00:00Z');
  const at = '2026-11-17T18:05:00Z';
  const c = (over) => ({ body: '/harness stop', user: { login: 'owner', id: 7 }, author_association: 'CONTRIBUTOR', created_at: at, updated_at: at, ...over });
  const who = { actorId: 7, since };
  // The job token reads a private org member as CONTRIBUTOR (run 44163967462): the association must not decide.
  assert.equal(authorized(c({}), who), true);
  assert.equal(authorized(c({ user: { login: 'someone', id: 8 }, author_association: 'OWNER' }), who), false, 'another user');
  assert.equal(authorized(c({ user: { login: 'owner', id: 9 } }), who), false, 'the login, claimed by someone else after a rename');
  assert.equal(authorized(c({ updated_at: '2026-11-17T18:06:00Z' }), who), false, 'an edited comment');
  assert.equal(authorized(c({ created_at: '2026-11-17T17:59:59Z', updated_at: '2026-11-17T17:59:59Z' }), who), false, 'before the session');
  assert.equal(authorized(c({ body: `${MARK}\n/harness stop` }), who), false, 'its own reply');
  assert.equal(authorized(c({ user: null }), who), false);
  assert.equal(authorized(c({}), { since }), false, 'no resolved id serves nobody');
});

test('the dispatcher must be able to push', () => {
  for (const permission of ['admin', 'maintain', 'write']) assert.equal(canWrite({ permission }), true, permission);
  for (const permission of ['triage', 'read', 'none']) assert.equal(canWrite({ permission }), false, permission);
  assert.equal(canWrite({ permission: 'read', user: { permissions: { push: true } } }), true, 'a custom role with push');
  assert.equal(canWrite(null), false);
});

test('a change rebuilds unless every path is one no build reads', () => {
  const none = { install: false, docsInstall: false, build: false, docs: false };
  const both = { install: false, docsInstall: false, build: true, docs: true };
  assert.deepEqual(rebuildFor(['docs/scripts/ios-safari/studio-probe.js', 'followups.d/x.md', 'changelog.d/y.fixed.md']), none);
  // These all feed a build: build:e2e runs docs/scripts/*.mjs, .md feeds the site and layout docs, decks feed the portal.
  assert.deepEqual(rebuildFor(['docs/scripts/csp.mjs']), both);
  assert.deepEqual(rebuildFor(['docs/src/content/guide.md']), both);
  assert.deepEqual(rebuildFor(['lib/layouts/statement/quote/quote.docs.md']), both);
  assert.deepEqual(rebuildFor(['test/integration/baseline-decks/gallery.md']), both);
  assert.deepEqual(rebuildFor(['lib/core/pane-css.js']), both);
  assert.deepEqual(rebuildFor(['docs/package-lock.json']), { ...both, docsInstall: true });
  assert.deepEqual(rebuildFor(['package-lock.json']), { install: true, docsInstall: true, build: true, docs: true });
});

test('the variables a registry run sets inline, which a job value cannot beat', () => {
  assert.deepEqual(inlineAssignments('PROBE=undo DEVICES=iPhone bash docs/scripts/ios-safari/run.sh'), ['PROBE', 'DEVICES']);
  assert.deepEqual(inlineAssignments('bash x.sh FOO=1'), []);
  assert.deepEqual(inlineAssignments('node --test a.js'), []);
});

test('a reply never carries the token, raw or in the base64 forms git and checkout write', () => {
  const token = 'ghs_abcDEF123';
  const header = Buffer.from(`x-access-token:${token}`).toString('base64');
  const r = redact(`token ${token}\nextraheader = AUTHORIZATION: basic ${header}\n${Buffer.from(token).toString('base64')}`, token);
  assert.ok(!r.includes(token) && !r.includes(header) && !r.includes(Buffer.from(token).toString('base64')), r);
  assert.equal(redact('plain', ''), 'plain');
});

test('the tail fits a comment and cannot close its code fence', () => {
  const long = Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n');
  const t = tail(long);
  assert.equal(t.split('\n').length, 120);
  assert.match(t, /line 499$/);
  assert.ok(!tail('a\n```\nb').includes('```'));
  assert.ok(!/@[A-Za-z0-9]/.test(tail('ping @someone and @Laticent/team')), 'a log line cannot mention anyone');
  assert.ok(tail('x'.repeat(100000)).length <= 56000);
});

test('no token, and no handle on later steps, reaches a job', () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, { GH_TOKEN: 'a', GITHUB_TOKEN: 'b', ACTIONS_RUNTIME_TOKEN: 'c', NPM_TOKEN: 'd', SOME_SECRET: 'e', KEEP: 'f', GITHUB_ENV: '/x', GITHUB_PATH: '/y', GITHUB_OUTPUT: '/z' });
    const env = jobEnv({ PROBE: 'undo' });
    for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'ACTIONS_RUNTIME_TOKEN', 'NPM_TOKEN', 'SOME_SECRET', 'GITHUB_ENV', 'GITHUB_PATH', 'GITHUB_OUTPUT']) assert.equal(env[k], undefined, k);
    assert.equal(env.KEEP, 'f');
    assert.equal(env.PROBE, 'undo');
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  }
});

test('an edited command from the dispatcher gets a reply saying why it did not run; nobody else gets one', () => {
  // A silent refusal looks like a dead harness (inversion review, 2026-11-21).
  const since = Date.parse('2026-11-17T18:00:00Z');
  const at = '2026-11-17T18:05:00Z';
  const c = (over) => ({ body: '/harness stop', html_url: 'https://x/1', user: { login: 'owner', id: 7 }, created_at: at, updated_at: '2026-11-17T18:06:00Z', ...over });
  const who = { actorId: 7, since };
  assert.match(refusalNotice(c({}), who), /edited after it was posted.*Post it again/);
  assert.equal(refusalNotice(c({ updated_at: at }), who), null, 'not edited: refused for another reason');
  assert.equal(refusalNotice(c({ user: { login: 'x', id: 8 } }), who), null, 'another user never makes it talk');
  assert.equal(refusalNotice(c({ created_at: '2026-11-17T17:00:00Z' }), who), null, 'before the session');
  assert.equal(refusalNotice(c({ body: `${MARK}\n/harness stop` }), who), null, 'its own reply');
});

test('a reply names the code that ran: a job that moved HEAD or edited a tracked file is reported and undone', () => {
  const head = 'a'.repeat(40);
  assert.equal(checkoutDrift(head, head, ''), '');
  assert.match(checkoutDrift('b'.repeat(40), head, ''), /moved HEAD to `bbbbbbb`/);
  assert.match(checkoutDrift(head, head, ' M lib/x.js\n'), /changed tracked files/);
  assert.equal(commitLabel(head, head), '`aaaaaaa`');
  assert.equal(commitLabel(head, 'c'.repeat(40)), '`aaaaaaa` (dist/ built at `ccccccc`)', 'after --no-build or a failed build');
});

test('--on=<os> names the one harness a command is for, wherever it sits on the first line', () => {
  // One harness per OS can serve the same PR (owner, 2026-11-21), so a command reaches both unless it names one.
  assert.deepEqual(parseCommand('/harness --on=windows-2025 status'), { verb: 'status', noBuild: false, on: 'windows-2025' });
  assert.deepEqual(parseCommand('/harness suite x --on=macos-26 DEBUG=1'), { verb: 'suite', noBuild: false, suite: 'x', env: { DEBUG: '1' }, on: 'macos-26' });
  assert.equal(parseCommand('/harness sh --on=macos-26\n```bash\necho --on=x\n```').script, 'echo --on=x\n', 'only the first line is read');
  assert.equal(parseCommand('/harness status').on, undefined, 'no target: every harness');
});

/** Evaluate a workflow string as GitHub does for a dispatch: `&&`, `||`, `!`, `==` and `!=` on strings read the same in JavaScript. */
function evaluate(template, github) {
  const startsWith = (s, prefix) => String(s ?? '').toLowerCase().startsWith(prefix.toLowerCase());
  const format = (s, ...args) => s.replace(/\{(\d)\}/g, (_, i) => args[i]);
  const contains = (list, s) => list.includes(s);
  const value = (expr) => new Function('github', 'startsWith', 'format', 'contains', 'fromJSON', `return ${expr}`)(github, startsWith, format, contains, JSON.parse);
  const whole = template.match(/^\$\{\{((?:(?!\}\}).)*)\}\}$/);
  return whole ? value(whole[1]) : template.replace(/\$\{\{(.*?)\}\}/g, (_, expr) => value(expr) ?? '');
}

const workflow = yaml.load(fs.readFileSync(path.join(__dirname, '..', '..', '..', '.github', 'workflows', 'platform-suites.yml'), 'utf8'));
const LANES = workflow.on.workflow_dispatch.inputs.harness_lane;
/** The run's own group and the harness job's group for one dispatch; an input left out takes its default, as on GitHub. */
function groups({ harness = '', harness_os = 'macos-26', harness_lane = LANES.default, pr = null } = {}, runId = 1) {
  const github = { run_id: runId, event: { pull_request: { number: pr }, inputs: { harness, harness_os, harness_lane } } };
  return {
    run: evaluate(workflow.concurrency.group, github),
    cancels: evaluate(workflow.concurrency['cancel-in-progress'], github),
    lane: evaluate(workflow.jobs.harness.concurrency.group, github),
  };
}

test('three macOS harnesses run at once, one per lane, and Windows stays at one', () => {
  assert.deepEqual(LANES.options, ['1', '2', '3']);
  const macs = LANES.options.map((harness_lane, i) => groups({ harness: String(10 + i), harness_lane }).lane);
  assert.equal(new Set(macs).size, 3, 'each lane has its own group');
  assert.equal(macs[0], 'platform-harness-macos-26', 'lane 1 keeps the name a branch without lanes uses, so the two take turns');
  assert.equal(groups({ harness: '9' }).lane, macs[0], 'no lane named: lane 1');
  assert.equal(groups({ harness: '9', harness_lane: '' }).lane, macs[0], 'an empty lane is lane 1, never a fourth');
  const windows = LANES.options.map((harness_lane) => groups({ harness: '9', harness_os: 'windows-2025', harness_lane }).lane);
  assert.deepEqual([...new Set(windows)], ['platform-harness-windows-2025'], 'a lane does nothing on Windows');
  assert.equal(workflow.jobs.harness.concurrency['cancel-in-progress'], false);
});

test('two harnesses never serve one pull request on one OS, whatever their lanes', () => {
  // Both would run every `/harness` comment. The second dispatch waits; it never cancels the first.
  const first = groups({ harness: '9', harness_lane: '1' }, 1);
  const second = groups({ harness: '9', harness_lane: '2' }, 2);
  assert.equal(first.run, second.run);
  assert.equal(second.cancels, false);
  assert.notEqual(groups({ harness: '10', harness_lane: '2' }).run, first.run, 'another PR does not wait');
  assert.notEqual(groups({ harness: '9', harness_os: 'windows-2025' }).run, first.run, 'the other OS does not wait');
});

test('a suite dispatch gets a group of its own, and a push to a pull request replaces its older run', () => {
  assert.equal(groups({}, 71).run, 'platform-suites-71');
  assert.equal(groups({}, 71).cancels, true);
  assert.equal(groups({ pr: 12 }, 71).run, 'platform-suites-12');
  assert.equal(groups({ pr: 12 }, 71).cancels, true);
});

test('every harness polling at once stays within half of GITHUB_TOKEN\'s 1,000 requests an hour', () => {
  const step = workflow.jobs.harness.steps.find((s) => s.run === 'node tools/platform-harness.js');
  const harnesses = LANES.options.length + 1; // and the Windows one
  assert.ok(harnesses * (3600 / Number(step.env.POLL_SECONDS)) <= 500);
});

test('the run checks out the PR\'s own branch, from `main` or from that branch, and never a fork\'s', (t) => {
  const steps = workflow.jobs.harness.steps;
  const find = steps.find((s) => s.id === 'pr');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-pr-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // A stand-in `gh` that answers with the head the test names.
  fs.writeFileSync(path.join(dir, 'gh'), '#!/bin/sh\n[ -n "$HEAD_ANSWER" ] || exit 1\necho "$HEAD_ANSWER"\n', { mode: 0o755 });
  const resolve = (env) => {
    const out = path.join(dir, 'out');
    fs.writeFileSync(out, '');
    const r = spawnSync('bash', ['-eo', 'pipefail', '-c', find.run], {
      encoding: 'utf8',
      env: { PATH: `${dir}${path.delimiter}${process.env.PATH}`, GITHUB_OUTPUT: out, REPO: 'o/r', PR: '9', RUN_REF: 'main', MAIN: 'main', HEAD_ANSWER: 'o/r fix/a', ...env },
    });
    return r.status === 0 ? fs.readFileSync(out, 'utf8').trim() : 'refused';
  };
  assert.equal(resolve({}), 'branch=fix/a');
  assert.equal(resolve({ RUN_REF: 'fix/a' }), 'branch=fix/a');
  assert.equal(resolve({ RUN_REF: 'fix/b' }), 'refused', 'another branch');
  assert.equal(resolve({ HEAD_ANSWER: 'fork/r fix/a' }), 'refused', 'a fork');
  assert.equal(resolve({ HEAD_ANSWER: 'null fix/a' }), 'refused', 'a deleted fork');
  assert.equal(resolve({ HEAD_ANSWER: '' }), 'refused', 'no such PR');
  assert.equal(resolve({ PR: '9/../8' }), 'refused', 'not a number');

  const checkout = steps.findIndex((s) => String(s.uses).startsWith('actions/checkout@'));
  assert.ok(steps.indexOf(find) < checkout, 'refused before the code is on the machine');
  assert.match(steps[checkout].with.ref, /^refs\/heads\/\$\{\{ steps\.pr\.outputs\.branch \}\}$/);
  assert.match(steps.find((s) => s.run === 'node tools/platform-harness.js').env.BRANCH, /^\$\{\{ steps\.pr\.outputs\.branch \}\}$/);
});

test('the harness never saves a cache: from `main` it would reach every branch and the release workflows', () => {
  assert.equal(workflow.jobs.harness['cache-mode'], 'read');
});
