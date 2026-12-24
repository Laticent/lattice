/**
 * The `ci` job's Verify gate, run for real: the bash in `.github/workflows/ci.yml`, with each
 * `${{ … }}` expression filled in and a stub `gh` on PATH standing in for the PR read.
 *
 * What it pins (followups 2909-p2 and 2494-p1, engineering/gotchas/ci.md): a tier `cancelled`
 * on a PR run passes only when the PR's head has moved past the run's SHA, which is what a
 * supersession by `concurrency: cancel-in-progress` looks like. A tier cancelled on the PR's
 * current head was cut off by its own timeout or by hand, ran none of its remaining tests, and
 * fails the gate. #2909's `aa0302c` went green with integration shard 3/4 hung and cancelled.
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
const step = ci.jobs.ci.steps.find((s) => s.name === 'Verify gate');

const RUN_SHA = 'a'.repeat(40);
const NEWER = 'b'.repeat(40);

/** Run the gate with `results` for each tier, on `event`, with the PR's head reading `head` (null: the read fails). */
function gate({ results = {}, event = 'pull_request', head = RUN_SHA, deps = 'false', action = 'opened', verdict = null }) {
  const r = { changes: 'success', lint: 'success', unit: 'success', 'unit-build-check': 'success', 'unit-node24': 'skipped', integration: 'success', 'integration-venue': 'success', 'docs-build': 'success', 'docs-test': 'success', 'player-webkit': 'success', 'studio-journeys': 'success', 'closing-keywords': 'success', ...results };
  const values = {
    'github.event_name': event,
    'github.repository': 'Laticent/lattice',
    'github.event.pull_request.number': '1',
    'github.event.pull_request.head.sha': RUN_SHA,
    'needs.changes.outputs.deps': deps,
    'github.event.action': action,
  };
  for (const [k, v] of Object.entries(r)) values[`needs.${k}.result`] = v;
  const script = step.run.replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_m, expr) => {
    if (!(expr in values)) throw new Error(`the gate reads ${expr}, which this test does not fill in`);
    return values[expr];
  });
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-gate-'));
  // The stub answers only the call the gate makes: the PR's head SHA.
  // `verdict` answers the check-runs read: an array of check runs, served as JSON through the step's own `--jq`
  // filter (run by the real jq), or a bare conclusion string as shorthand for one completed github-actions run.
  // null: that read fails.
  const runs = verdict === null ? null : Array.isArray(verdict) ? verdict : verdict === 'none' ? [] : [{ status: 'completed', conclusion: verdict, started_at: '2026-11-29T20:00:00Z', app: { slug: 'github-actions' } }];
  if (runs) fs.writeFileSync(path.join(bin, 'check-runs.json'), JSON.stringify({ check_runs: runs }));
  const checks = runs === null ? 'exit 1' : `while [ "$1" != "--jq" ]; do shift; done; jq -r "$2" "${path.join(bin, 'check-runs.json')}"`;
  const pr = head === null ? 'exit 1' : `echo ${head}`;
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\ncase "$*" in\n  *check-runs*) ${checks} ;;\n  *) ${pr} ;;\nesac\n`, { mode: 0o755 });
  // The gate writes step outputs here; the beacon reads `superseded` to stay silent on a stale run.
  // GitHub runs a `run:` step as `bash --noprofile --norc -eo pipefail {0}`; the spawn below matches.
  const outputs = path.join(bin, 'github-output');
  fs.writeFileSync(outputs, '');
  const out = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_OUTPUT: outputs } });
  const written = fs.readFileSync(outputs, 'utf8');
  fs.rmSync(bin, { recursive: true, force: true });
  return { code: out.status, text: out.stdout + out.stderr, superseded: /^superseded=true$/m.test(written), carried: /^carried=true$/m.test(written) };
}

test('a full green run passes', () => {
  assert.equal(gate({}).code, 0);
});

test('a skipped tier passes, a failed one fails', () => {
  assert.equal(gate({ results: { integration: 'skipped' } }).code, 0);
  assert.equal(gate({ results: { unit: 'failure' } }).code, 1);
});

test('docs-test is a required tier: red fails the gate, skipped (no docs change) passes', () => {
  // Split out of docs-build on the owner's call (D1 A, PR #3157); the docs Vitest suite must still gate the merge.
  assert.equal(gate({ results: { 'docs-test': 'failure' } }).code, 1);
  assert.equal(gate({ results: { 'docs-test': 'skipped', 'docs-build': 'skipped' } }).code, 0);
});

test('a tier cancelled on the PR\'s current head fails: a timeout or a hand cancel', () => {
  const r = gate({ results: { integration: 'cancelled' } });
  assert.equal(r.code, 1);
  assert.match(r.text, /cancelled on the PR's current head/);
});

test('a tier cancelled because a newer push superseded the run still passes', () => {
  const r = gate({ results: { integration: 'cancelled', unit: 'cancelled' }, head: NEWER });
  assert.equal(r.code, 0);
  assert.match(r.text, /cancelled after the PR's head moved on/);
  assert.equal(r.superseded, true, 'the gate must tell the beacon this run was superseded');
});

test('a full green run is not marked superseded, so its beacon posts', () => {
  assert.equal(gate({}).superseded, false);
});

test('the CI-green beacon stays silent on a superseded run', () => {
  // A superseded run's gate passes, but a "green" beacon for a SHA that is no longer the head is a
  // false green, and with draft parking no newer beacon replaces it (#3314, 8aa411c).
  const beacon = ci.jobs.ci.steps.find((s) => s.name === 'CI-green beacon');
  assert.equal(step.id, 'gate');
  assert.match(beacon.if, /steps\.gate\.outputs\.superseded != 'true'/);
});

test('a ready_for_review or labeled run does not cancel an in-flight run on the same head', () => {
  // The gate fails a tier canceled on the current head, so a second signal on that head would paint ci red.
  assert.equal(ci.concurrency['cancel-in-progress'], `\${{ !contains(fromJSON('["ready_for_review", "labeled"]'), github.event.action) }}`);
});

test('when the PR cannot be read, a cancelled tier fails closed', () => {
  const r = gate({ results: { integration: 'cancelled' }, head: null });
  assert.equal(r.code, 1);
  assert.match(r.text, /could not read the PR's head/);
});

test('in the merge queue a cancelled tier fails, without reading any PR', () => {
  const r = gate({ results: { integration: 'cancelled' }, event: 'merge_group', head: NEWER });
  assert.equal(r.code, 1);
  assert.match(r.text, /cancelled in the merge queue/);
});

test('a path filter that did not succeed fails the gate', () => {
  assert.equal(gate({ results: { changes: 'failure' }, head: NEWER }).code, 1);
  assert.equal(gate({ results: { changes: 'skipped' }, head: NEWER }).code, 1);
});

test('a path filter cancelled on the current head fails: #2524, changes queued 19 min then canceled', () => {
  const r = gate({ results: { changes: 'cancelled', integration: 'cancelled' } });
  assert.equal(r.code, 1);
  assert.match(r.text, /path filter \(changes\) did not succeed/);
});

test('a whole run cancelled by a newer push passes and posts no beacon', () => {
  // #3314: a push cancelled 033d389's run before `changes` started, and the gate went red on a SHA
  // that was no longer the head, a false failure webhook. The tier-cancelled half of this path ran
  // live on #3314 as run 44462579450 (gate passed, beacon skipped).
  const all = Object.fromEntries(['changes', 'lint', 'unit', 'unit-build-check', 'unit-node24', 'integration', 'integration-venue', 'docs-build', 'docs-test', 'player-webkit'].map((k) => [k, 'cancelled']));
  const r = gate({ results: all, head: NEWER });
  assert.equal(r.code, 0);
  assert.equal(r.superseded, true);
});

test('in the merge queue a cancelled path filter fails', () => {
  assert.equal(gate({ results: { changes: 'cancelled' }, event: 'merge_group', head: NEWER }).code, 1);
});

test('in the merge queue a skipped integration fails: the queue is the only place it runs (D2)', () => {
  assert.equal(gate({ event: 'merge_group', results: { integration: 'skipped' } }).code, 1);
  assert.match(gate({ event: 'merge_group', results: { integration: 'skipped' } }).text, /integration was skipped in the merge queue, the only place it runs/);
  assert.equal(gate({ event: 'merge_group' }).code, 0, 'a green queue run still passes');
  assert.equal(gate({ event: 'merge_group', results: { 'docs-build': 'skipped' } }).code, 0, 'other tiers may still skip');
  assert.equal(gate({ results: { integration: 'skipped' } }).code, 0, 'on a pull request it is skipped by design');
});

test('a failed tier is named before a cancelled one, whatever the tier order', () => {
  // Once a failing job cancels the rest of a merge-group run, unit reads `cancelled` while integration
  // reads `failure`. The gate must blame the failure, not the tier it happens to check first.
  for (const event of ['merge_group', 'pull_request']) {
    const r = gate({ event, results: { unit: 'cancelled', integration: 'failure' } });
    assert.equal(r.code, 1, event);
    assert.match(r.text, /tier integration did not pass \(failure\)/, event);
    assert.doesNotMatch(r.text, /tier unit was cancelled/, `${event}: a cancellation must not be named while a tier failed`);
  }
});

test('every failed tier is named, not only the first', () => {
  const r = gate({ event: 'merge_group', results: { lint: 'failure', 'docs-test': 'failure', unit: 'cancelled' } });
  assert.equal(r.code, 1);
  assert.match(r.text, /tier lint did not pass/);
  assert.match(r.text, /tier docs-test did not pass/);
});

test('the venue ratchet is its own required leg, and the queue fails it on a skip, cancel or failure', () => {
  // It rode on integration shard 4 until #3656 slice 3; as its own leg it must gate exactly as the shards do.
  assert.ok(ci.jobs.ci.needs.includes('integration-venue'));
  assert.match(ci.jobs['integration-venue'].steps.at(-1).run, /check:venue-conformance -- --strict/);
  assert.ok(!ci.jobs.integration.steps.some((s) => /check:venue-conformance/.test(s.run || '')), 'the ratchet must not also run on a shard');
  for (const result of ['skipped', 'cancelled', 'failure']) {
    const r = gate({ event: 'merge_group', results: { 'integration-venue': result } });
    assert.equal(r.code, 1, result);
    assert.match(r.text, /integration-venue/, result);
  }
  assert.equal(gate({ results: { 'integration-venue': 'skipped' } }).code, 0, 'on a pull request it is skipped by design');
  assert.equal(gate({ results: { 'integration-venue': 'failure' } }).code, 1);
});

test('the Studio journeys run in the queue only, block a merge there, and fail on a skip, cancel or failure', () => {
  // The studio-watch plan (owner, 2026-12-14): the 13 core journeys and the typed-text invariants gate every merge.
  assert.ok(ci.jobs.ci.needs.includes('studio-journeys'));
  assert.equal(ci.jobs['studio-journeys'].if, "github.event_name == 'merge_group'");
  assert.match(ci.jobs['studio-journeys'].steps.find((s) => /journeys/.test(s.name)).run, /--grep @journey- --retries=0/);
  for (const result of ['skipped', 'cancelled', 'failure']) {
    const r = gate({ event: 'merge_group', results: { 'studio-journeys': result } });
    assert.equal(r.code, 1, result);
    assert.match(r.text, /studio-journeys/, result);
  }
  assert.equal(gate({ results: { 'studio-journeys': 'skipped' } }).code, 0, 'on a pull request it is skipped by design');
});

test('the closing-keyword check runs in the queue only, blocks a merge there, and fails on a skip, cancel or failure', () => {
  // Owner, 2026-12-15, "Block merges": a keyword naming an open PR closes it on merge (#4241 closed #4137).
  assert.ok(ci.jobs.ci.needs.includes('closing-keywords'));
  assert.equal(ci.jobs['closing-keywords'].if, "github.event_name == 'merge_group'");
  assert.match(ci.jobs['closing-keywords'].steps.at(-1).with.script, /queuePrNumber\(ref\)/);
  for (const result of ['skipped', 'cancelled', 'failure']) {
    const r = gate({ event: 'merge_group', results: { 'closing-keywords': result } });
    assert.equal(r.code, 1, result);
    assert.match(r.text, /closing-keywords/, result);
  }
  assert.equal(gate({ event: 'merge_group' }).code, 0, 'a passing check lets the queue merge');
  assert.equal(gate({ results: { 'closing-keywords': 'skipped' } }).code, 0, 'on a pull request it is skipped by design');
});

test('the queue script itself: fails on a keyword naming an open PR, passes on an issue', async () => {
  // Runs the job's github-script body with a stubbed client, so a wrong field name fails here, not in the queue.
  const script = ci.jobs['closing-keywords'].steps.at(-1).with.script;
  const AsyncFunction = (async () => {}).constructor;
  const run = async ({ body, commits = [], ref = 'refs/heads/gh-readonly-queue/main/pr-4241-abc123' }) => {
    const out = { failed: null, info: [] };
    const STATE = { 4137: { pull_request: {}, state: 'open' }, 4000: { state: 'open' } };
    const github = {
      paginate: async (fn, args) => (await fn(args)).data,
      rest: {
        pulls: {
          get: async () => ({ data: { body, title: 'test(ci): stabilize' } }),
          listCommits: async () => ({ data: commits.map((message) => ({ commit: { message } })) }),
        },
        issues: {
          get: async ({ issue_number: n }) => {
            if (!STATE[n]) throw Object.assign(new Error('Not Found'), { status: 404 });
            return { data: STATE[n] };
          },
        },
      },
    };
    const context = { repo: { owner: 'laticent', repo: 'lattice' }, payload: { merge_group: { head_ref: ref } } };
    const core = { setFailed: (m) => { out.failed = m; }, info: (m) => out.info.push(m) };
    process.env.GITHUB_WORKSPACE = ROOT;
    await new AsyncFunction('require', 'github', 'context', 'core', script)(require, github, context, core);
    return out;
  };
  const bad = await run({ body: 'Follow-up.', commits: ['The old note said `fix #4137`.'] });
  assert.match(bad.failed || '', /#4137 \(in a commit message\)/, 'the #4241 case blocks');
  const good = await run({ body: 'Closes #4000', commits: ['fix #9999'] });
  assert.equal(good.failed, null, 'an issue number and an unknown number pass');
  const noPr = await run({ body: '', ref: 'refs/heads/main' });
  assert.match(noPr.failed || '', /could not read the PR number/, 'an unreadable ref fails closed');
});

test('the generated-file check is its own job beside the unit legs, and the gate requires it', () => {
  // Owner's pick, 2026-12-23 ("Check gets own job"): it ran on unit leg 1 only, which put that leg at its cap (#4504).
  const job = ci.jobs['unit-build-check'];
  assert.ok(job, 'the job exists');
  assert.equal(job.if, ci.jobs.unit.if, 'it runs exactly when the unit legs run');
  assert.equal(job.needs, undefined, 'like unit, it never waits on changes');
  assert.ok(job.steps.some((s) => s.run === 'npm run build:check:all'), 'it runs the check');
  assert.ok(!ci.jobs.unit.steps.some((s) => /build:check:all/.test(s.run || '')), 'no unit leg runs the check any more');
  assert.ok(ci.jobs.ci.needs.includes('unit-build-check'));
  assert.equal(gate({ results: { 'unit-build-check': 'failure' } }).code, 1, 'a failed check fails the gate');
  assert.match(gate({ results: { 'unit-build-check': 'failure' } }).text, /tier unit-build-check did not pass/);
  assert.equal(gate({ event: 'merge_group', results: { 'unit-build-check': 'cancelled' } }).code, 1, 'cancelled in the queue fails');
  assert.equal(gate({ results: { 'unit-build-check': 'success' } }).code, 0);
});

test('node 24 runs in the queue only when a dependency or CI path changed, and the gate holds it to that', () => {
  // #3656 slice 6, the owner's option 2. A skip passes only when `changes` reported no dependency path.
  const job = ci.jobs['unit-node24'];
  assert.deepEqual([job.needs].flat(), ['changes']);
  assert.match(job.if, /github\.event_name == 'merge_group' && needs\.changes\.outputs\.deps == 'true'/);
  assert.ok(ci.jobs.ci.needs.includes('unit-node24'));
  assert.equal(ci.jobs.unit.needs, undefined, 'unit must never wait on changes');
  const skippedWithDeps = gate({ event: 'merge_group', deps: 'true', results: { 'unit-node24': 'skipped' } });
  assert.equal(skippedWithDeps.code, 1, 'a dependency path changed and node 24 skipped: the gate must fail');
  assert.match(skippedWithDeps.text, /unit-node24 was skipped although the group changes a dependency/);
  assert.equal(gate({ event: 'merge_group', deps: 'false', results: { 'unit-node24': 'skipped' } }).code, 0, 'no dependency path: the skip passes');
  assert.equal(gate({ event: 'merge_group', deps: 'true', results: { 'unit-node24': 'success' } }).code, 0);
  assert.equal(gate({ event: 'merge_group', deps: 'true', results: { 'unit-node24': 'failure' } }).code, 1);
  assert.equal(gate({ event: 'merge_group', deps: 'true', results: { 'unit-node24': 'cancelled' } }).code, 1);
});

test('the mq step classifies dependency and CI paths for the node 24 leg', () => {
  const step = ci.jobs.changes.steps.find((s) => s.id === 'mq');
  const m = step.run.match(/grep -qE '([^']+)' <<<"\$files"; then\n\s+echo "deps=true"/);
  assert.ok(m, 'the deps classifier is missing from the mq step');
  const re = new RegExp(m[1]);
  for (const f of ['package.json', 'package-lock.json', 'docs/package-lock.json', 'packages/lattice/package.json', '.nvmrc', '.github/workflows/ci.yml', '.github/actions/apt-cached/action.yml']) {
    assert.ok(re.test(f), `${f} must trigger node 24`);
  }
  for (const f of ['lib/engine/index.js', 'test/unit/core/x.test.js', 'docs/src/pages/index.astro', 'mypackage.json.md']) {
    assert.ok(!re.test(f), `${f} must not trigger node 24`);
  }
});

test('a nightly runs the full unit suite on node 24 on main, where the deps desk reads it', () => {
  const nightly = YAML.parse(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'unit-node24-nightly.yml'), 'utf8'));
  assert.ok(nightly.on.schedule?.length, 'it must run on a schedule');
  const job = nightly.jobs.unit;
  assert.equal(job.steps.find((s) => s.uses?.startsWith('actions/setup-node')).with['node-version'], 24);
  assert.equal(job.steps.at(-1).run, 'npm run test:unit:shard', 'the full suite: no SHARD set');
});

test('unit runs four legs on a pull request and two in the queue, split by the matrix size', () => {
  // #3656 slice 7. A literal leg count in SHARD could leave a file in no leg, or in two, once the matrix changes.
  const unit = ci.jobs.unit;
  assert.equal(unit.strategy.matrix.shard, "${{ fromJSON(github.event_name == 'merge_group' && '[1, 2]' || '[1, 2, 3, 4]') }}");
  const tests = unit.steps.find((s) => s.name === 'Unit tests (full suite, one shard)');
  assert.equal(tests.env.SHARD, '${{ matrix.shard }}/${{ strategy.job-total }}');
  assert.ok(!unit.steps.some((s) => /build:check:all/.test(s.run || '')), 'build:check:all runs in its own job, unit-build-check (owner, 2026-12-23), not on a leg');
  assert.match(unit.name, /strategy\.job-total/);
});

// ── Build on a signal (#3656 slice 8) ─────────────────────────────────────
// On a ready PR, `changes` skips exactly when a run carries no build signal, and every tier skips with
// it. GitHub counts a skipped required check as passing, so the gate itself must fail.

const UNSIGNALLED = Object.fromEntries(['changes', 'lint', 'unit', 'unit-build-check', 'unit-node24', 'integration', 'integration-venue', 'docs-build', 'docs-test', 'player-webkit'].map((k) => [k, 'skipped']));

test('a push with no build signal fails the gate: the head was not built', () => {
  const r = gate({ action: 'synchronize', results: UNSIGNALLED });
  assert.equal(r.code, 1);
  assert.match(r.text, /head not built: a push does not run CI/);
  assert.match(r.text, /ci:run/);
});

test('an unrelated label carries the head\'s newest ci verdict: success stands, anything else fails', () => {
  const ok = gate({ action: 'labeled', results: UNSIGNALLED, verdict: 'success' });
  assert.equal(ok.code, 0);
  assert.equal(ok.carried, true, 'a carried pass must keep the beacon quiet');
  for (const verdict of ['failure', 'skipped', 'cancelled', 'none']) {
    const r = gate({ action: 'labeled', results: UNSIGNALLED, verdict });
    assert.equal(r.code, 1, verdict);
    assert.match(r.text, /head not built: no passing ci verdict/, verdict);
  }
  const unreadable = gate({ action: 'labeled', results: UNSIGNALLED, verdict: null });
  assert.equal(unreadable.code, 1, 'a check-runs read that fails is a no');
  assert.match(unreadable.text, /newest: unreadable/);
});

test('the beacon stays silent on a carried pass', () => {
  const beacon = ci.jobs.ci.steps.find((s) => s.name === 'CI-green beacon');
  assert.match(beacon.if, /steps\.gate\.outputs\.carried != 'true'/);
});

test('a build that finishes on a head the PR has moved past passes for its SHA but posts no beacon', () => {
  const r = gate({ head: NEWER });
  assert.equal(r.code, 0);
  assert.equal(r.superseded, true);
});

test('merge-eligible refuses a head pushed after a green run with no new signal', async () => {
  // The failing arm the brief asks for: if the unsignalled head is built anyway (the gate passes), this goes red.
  const { reasons } = await import(path.join(ROOT, 'tools', 'merge-eligible.mjs'));
  const r = gate({ action: 'synchronize', results: UNSIGNALLED });
  const conclusion = r.code === 0 ? 'success' : 'failure';
  // check-runs are read per head SHA: the earlier green run sits on the previous head and is not in this list.
  const facts = {
    pr: 42, session: 'session_night01', state: 'open', draft: false, mergeableState: 'blocked', author: 'saden1',
    headRepo: 'Laticent/lattice', headRef: 'claude/fix', headSha: 'abcdef1234567890', title: 'fix(tools): a fix', labels: [],
    changedFiles: 1, files: [{ filename: 'tools/merge-order.mjs' }], breakingFragments: [],
    commitMessages: ['fix(tools): a fix\n\nClaude-Session: https://claude.ai/code/session_worker02'],
    checks: [{ name: 'ci', app: 'github-actions', status: 'completed', conclusion, startedAt: '2026-11-29T21:00:00Z' }],
    redOnMain: [], comments: [],
  };
  assert.match(reasons(facts).join(' | '), /`ci` on head abcdef1 is failure/);
});

test('the carried verdict is the newest COMPLETED ci run from GitHub Actions, read by the real jq filter', () => {
  const run = (conclusion, started, extra = {}) => ({ status: 'completed', conclusion, started_at: started, app: { slug: 'github-actions' }, ...extra });
  const carried = (verdict) => gate({ action: 'labeled', results: UNSIGNALLED, verdict });
  // a later failure outranks an earlier success
  assert.equal(carried([run('success', '2026-11-29T10:00:00Z'), run('failure', '2026-11-29T11:00:00Z')]).code, 1);
  // an in-progress run (this one, or a build still going) does not count
  assert.equal(carried([run('success', '2026-11-29T10:00:00Z'), run(null, '2026-11-29T12:00:00Z', { status: 'in_progress' })]).code, 0);
  // another app's success does not count
  assert.equal(carried([run('failure', '2026-11-29T10:00:00Z'), run('success', '2026-11-29T12:00:00Z', { app: { slug: 'someone-else' } })]).code, 1);
  // newest by started_at, whatever the list order
  assert.equal(carried([run('success', '2026-11-29T12:00:00Z'), run('failure', '2026-11-29T10:00:00Z')]).code, 0);
  const none = carried([]);
  assert.equal(none.code, 1);
  assert.match(none.text, /newest: none/);
});

test('a failing leg cancels its siblings in the merge queue only, and only the stale-run job holds actions: write', () => {
  // Owner, 2026-11-29 (#3656, "Drop them and compare"): GitHub's built-in fail-fast per matrix, no cancel jobs.
  // Owner, 2026-12-02 ("Go with A", event 55c9f46d): one small job may hold it, to re-run a stale run.
  for (const job of ['unit', 'integration']) {
    assert.equal(ci.jobs[job].strategy['fail-fast'], "${{ github.event_name == 'merge_group' }}", job);
  }
  assert.equal(ci.permissions.actions, undefined);
  for (const [name, job] of Object.entries(ci.jobs)) if (name !== 'ci-clear-stale') assert.notEqual(job.permissions?.actions, 'write', name);
  assert.deepEqual(ci.jobs['ci-clear-stale'].permissions, { actions: 'write' });
  assert.deepEqual(ci.jobs.ci.permissions, { 'pull-requests': 'write' });
  // fail-fast leaves cancelled legs beside the failed one; the gate still names the failure.
  const r = gate({ event: 'merge_group', results: { unit: 'failure', integration: 'cancelled' } });
  assert.equal(r.code, 1);
  assert.match(r.text, /tier unit did not pass \(failure\)/);
});

// ── A stale head-not-built run never blocks a green PR (owner, 2026-12-02, "Go with A", event 55c9f46d) ──
// #3751 and #3762: a push's failed run was filed as the newer check suite than the ci:run build after it.

test('any run that built nothing carries the head\'s finished green ci forward: a push, a re-run, a label', () => {
  for (const action of ['synchronize', 'labeled', 'opened']) {
    const r = gate({ action, results: UNSIGNALLED, verdict: 'success' });
    assert.equal(r.code, 0, action);
    assert.equal(r.carried, true, action);
  }
  // A head with no green verdict still fails, with the push wording on a push.
  const push = gate({ action: 'synchronize', results: UNSIGNALLED, verdict: 'none' });
  assert.equal(push.code, 1);
  assert.match(push.text, /head not built: a push does not run CI/);
  assert.equal(gate({ action: 'synchronize', results: UNSIGNALLED, verdict: 'failure' }).code, 1);
});

/** Run the cleanup step with a stub gh: `runs` are this head's failed runs, `changes` maps run id to its `changes` conclusion. */
function cleanup({ runs = [], changes = {}, listFails = false }) {
  const s = ci.jobs['ci-clear-stale'].steps.find((x) => x.name === 'Clear a stale head-not-built run');
  const values = { 'github.repository': 'Laticent/lattice', 'github.event.pull_request.head.sha': RUN_SHA, 'github.run_id': '900' };
  const script = s.run.replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_m, expr) => {
    if (!(expr in values)) throw new Error(`the step reads ${expr}, which this test does not fill in`);
    return values[expr];
  });
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-clean-'));
  fs.writeFileSync(path.join(bin, 'runs.json'), JSON.stringify({ workflow_runs: runs }));
  for (const [id, c] of Object.entries(changes)) fs.writeFileSync(path.join(bin, `jobs-${id}.json`), JSON.stringify({ jobs: [{ name: 'changes', conclusion: c }, { name: 'ci', conclusion: 'failure' }] }));
  const log = path.join(bin, 'reruns');
  fs.writeFileSync(log, '');
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/bash
args="$*"
jqf() { while [ "$1" != "--jq" ]; do shift; done; echo "$2"; }
case "$args" in
  *rerun-failed-jobs*) echo "$args" | grep -o 'runs/[0-9]*' >> "${log}" ;;
  *actions/runs?head_sha*) ${listFails ? 'exit 1' : `jq -r "$(jqf "$@")" "${path.join(bin, 'runs.json')}"`} ;;
  *actions/runs/*/jobs*) id=$(echo "$args" | sed -E 's#.*actions/runs/([0-9]+)/jobs.*#\\1#'); jq -r "$(jqf "$@")" "${bin}/jobs-$id.json" ;;
esac
`, { mode: 0o755 });
  const out = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const reran = fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  fs.rmSync(bin, { recursive: true, force: true });
  return { code: out.status, text: out.stdout + out.stderr, reran };
}

test('a green build re-runs only the failed runs on its head that built nothing, and is never fatal', () => {
  const run = (id, p = '.github/workflows/ci.yml') => ({ id, path: p });
  const r = cleanup({ runs: [run(901), run(902), run(900), run(903, '.github/workflows/other.yml')], changes: { 901: 'skipped', 902: 'success', 900: 'skipped' } });
  assert.equal(r.code, 0, r.text);
  // 901 built nothing: re-run. 902 failed for real: left alone. 900 is this run. 903 is another workflow.
  assert.deepEqual(r.reran, ['runs/901']);
  const unread = cleanup({ listFails: true });
  assert.equal(unread.code, 0, 'a list that fails never turns a green build red');
  assert.match(unread.text, /could not list this head's runs/);
});

test('the cleanup is its own job after ci FINISHES, on a real build of the PR\'s current head only', () => {
  // After `ci` completes, so its green check run is finished before any re-run reads it (checker, 2026-12-02:
  // inside the ci job, a re-run could start first, see only the stale failure, and fail again).
  const job = ci.jobs['ci-clear-stale'];
  assert.deepEqual(job.needs, ['changes', 'ci']);
  // always(): the merge-queue-only tiers skip on every PR, and a plain success() would skip this job with them.
  assert.equal(job.if, "always() && github.event_name == 'pull_request' && needs.changes.result == 'success' && needs.ci.result == 'success' && needs.ci.outputs.superseded != 'true'");
  assert.equal(ci.jobs.ci.outputs.superseded, '${{ steps.gate.outputs.superseded }}');
  assert.ok(!ci.jobs.ci.steps.some((x) => x.name === 'Clear a stale head-not-built run'), 'not inside the ci job');
});

test('integration runs five legs, named and split by the matrix size, with one 25-minute cap', () => {
  // Owner's pick, 2026-12-23 ("Five groups", command center event 52394fbe): four legs left a slow runner's leg at ~95%
  // of its 25-minute cap. The cap is the owner's number: 25 on every leg since 2026-12-24.
  const job = ci.jobs.integration;
  assert.deepEqual(job.strategy.matrix.shard, [1, 2, 3, 4, 5]);
  assert.match(job.name, /shard \$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}/);
  const tests = job.steps.find((s) => s.run === 'npm run test:integration:shard');
  assert.ok(tests, 'the integration job runs npm run test:integration:shard');
  assert.equal(tests.env.SHARD, '${{ matrix.shard }}/${{ strategy.job-total }}');
  // One cap on every leg since 2026-12-24 (owner's pick, "25 min for all", command center event 849f9698).
  assert.equal(job['timeout-minutes'], 25);
});
