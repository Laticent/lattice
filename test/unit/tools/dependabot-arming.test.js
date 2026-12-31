/**
 * Which Dependabot PRs merge on their own (owner, 2026-12-14, via the command center: "Security+patch auto",
 * "Scheduled workflow"; engineering/workflow/automation.md § Dependency updates).
 *
 * One workflow arms them, dependabot-arm.yml, on a schedule with AUTOMATION_PAT: the retired
 * dependabot-auto-merge.yml armed on Dependabot's own events with the built-in token, and the queue never
 * took a PR armed that way (#3767). The rule lives in tools/dependabot-arm.mjs and is tested here: security
 * and patch on green, minor once labeled `deps:reviewed`, never the reviewed group or a major. A rebase still
 * disarms a Dependabot PR (disarm-on-push.yml); the next scheduled run re-reads the new head.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const YAML = require('yaml');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const WORKFLOWS = path.join(ROOT, '.github', 'workflows');
const ARMER = 'dependabot-arm.yml';

test('no other workflow or tool arms a Dependabot PR, and the armer runs on a schedule with AUTOMATION_PAT', () => {
  for (const f of fs.readdirSync(WORKFLOWS).filter((n) => /\.ya?ml$/.test(n))) {
    // Join continued lines, so a `gh pr merge \` split over lines still reads as one command.
    const text = fs.readFileSync(path.join(WORKFLOWS, f), 'utf8').replace(/\\\n\s*/g, ' ');
    const arms = /gh pr merge[^\n]*--auto\b/.test(text) || /enablePullRequestAutoMerge/.test(text) || /-X\s+PUT[^\n]*\/auto_merge|\/auto_merge[^\n]*-X\s+PUT/.test(text);
    // Naming dependabot-arm.yml only to START it (sync-backlog's start-dependency-armer job) is not arming a Dependabot PR.
    const armsDependabot = text.replace(/^\s*#.*$/gm, '').replace(/gh workflow run dependabot-arm\.yml/g, '');
    if (arms && f !== ARMER) assert.doesNotMatch(armsDependabot, /dependabot\[bot\]|dependabot-arm/, `${f} arms PRs and names Dependabot`);
  }
  assert.equal(fs.existsSync(path.join(WORKFLOWS, 'dependabot-auto-merge.yml')), false);
  // The arming call itself lives in a script, so scan the tools too: only dependabot-arm.mjs may arm and name Dependabot.
  const TOOLS = path.join(ROOT, 'tools');
  for (const f of fs.readdirSync(TOOLS).filter((n) => /\.(c|m)?js$/.test(n) && n !== 'dependabot-arm.mjs')) {
    const text = fs.readFileSync(path.join(TOOLS, f), 'utf8');
    const arms = /['"]--auto['"]/.test(text) || /enablePullRequestAutoMerge/.test(text);
    if (arms) assert.doesNotMatch(text, /dependabot\[bot\]/, `tools/${f} arms PRs and names Dependabot`);
  }
  const wf = YAML.parse(fs.readFileSync(path.join(WORKFLOWS, ARMER), 'utf8'));
  assert.deepEqual(Object.keys(wf.on).sort(), ['schedule', 'workflow_dispatch'], 'never on a PR event: those runs cannot read AUTOMATION_PAT');
  const run = JSON.stringify(wf.jobs.arm.steps);
  assert.match(run, /secrets\.AUTOMATION_PAT/);
  // AUTOMATION_PAT lives in the `automation` environment; a job outside it reads the secret as empty.
  assert.equal(wf.jobs.arm.environment, 'automation', 'the job must run in the automation environment to read AUTOMATION_PAT');
  assert.match(run, /node tools\/dependabot-arm\.mjs/);
});

/** The disarm job's `if:`, evaluated for one PR with the few operators it uses. */
function disarms(pr) {
  const wf = YAML.parse(fs.readFileSync(path.join(WORKFLOWS, 'disarm-on-push.yml'), 'utf8'));
  const expr = wf.jobs.disarm.if
    .replace(/github\.event\.pull_request\.auto_merge\.enabled_by\.login/g, JSON.stringify(pr.armedBy ?? null))
    .replace(/github\.event\.pull_request\.auto_merge/g, pr.armedBy ? '"on"' : 'null')
    .replace(/github\.event\.pull_request\.user\.login/g, JSON.stringify(pr.author))
    .replace(/github\.event\.pull_request\.head\.ref/g, JSON.stringify(pr.ref || 'dependabot/npm/x'))
    .replace(/github\.event\.pull_request\.head\.repo\.full_name/g, '"o/r"')
    .replace(/github\.repository/g, '"o/r"')
    .replace(/'/g, '"');
  assert.match(expr, /^[\s"\w[\]/.!=&|()-]*$/, `unexpected token in: ${expr}`);
  return Function(`return (${expr});`)();
}

test('the backlog nightly starts the armer every day, with the built-in token', () => {
  // dependabot-arm.yml's own schedule made no run in its first 5 slots (owner, 2026-12-15: "From the nightly").
  const wf = YAML.parse(fs.readFileSync(path.join(WORKFLOWS, 'sync-backlog.yml'), 'utf8'));
  assert.ok(wf.on.schedule, 'sync-backlog.yml runs on a schedule');
  const job = wf.jobs['start-dependency-armer'];
  assert.ok(job, 'sync-backlog.yml has a start-dependency-armer job');
  assert.match(String(job.if), /schedule/, 'it starts the armer only from the scheduled run');
  assert.equal(job.permissions?.actions, 'write', 'creating a workflow_dispatch event needs actions: write');
  const run = job.steps.map((st) => st.run ?? '').join('\n');
  assert.match(run, /gh workflow run dependabot-arm\.yml .*--ref main/);
  assert.doesNotMatch(JSON.stringify(job.steps), /AUTOMATION_PAT/, 'the dispatch needs no PAT; the armer reads it in its own job');
  const armer = YAML.parse(fs.readFileSync(path.join(WORKFLOWS, ARMER), 'utf8'));
  assert.ok('workflow_dispatch' in armer.on, 'the armer must accept a dispatch');
});

test('a rebase disarms a Dependabot PR the owner armed, and leaves the old workflow-armed ones', () => {
  assert.equal(disarms({ author: 'dependabot[bot]', armedBy: 'saden1' }), true);
  assert.equal(disarms({ author: 'dependabot[bot]', armedBy: 'github-actions[bot]' }), false);
  assert.equal(disarms({ author: 'dependabot[bot]', armedBy: null }), false, 'not armed: nothing to disarm');
  assert.equal(disarms({ author: 'saden1', armedBy: 'saden1' }), true);
  assert.equal(disarms({ author: 'saden1', armedBy: 'saden1', ref: 'chore/golden-bless' }), false);
});

const msg = (deps) =>
  `Bumps things.\n---\nupdated-dependencies:\n${deps
    .map((d) => `- dependency-name: "${d.name}"\n  dependency-version: 1.0.0\n  dependency-type: direct:production\n${d.type ? `  update-type: version-update:semver-${d.type}\n` : ''}${d.group ? `  dependency-group: ${d.group}\n` : ''}`)
    .join('')}...\n\nSigned-off-by: dependabot[bot] <support@github.com>`;

test('the policy: security and patch on green, minor once reviewed, never the reviewed group or a major', async () => {
  const { classify, reviewedPatterns, titleStep } = await import('../../../tools/dependabot-arm.mjs');
  const reviewed = reviewedPatterns(fs.readFileSync(path.join(ROOT, '.github', 'dependabot.yml'), 'utf8'));
  for (const p of ['dompurify', 'puppeteer', 'puppeteer-core', 'harfbuzzjs', 'esbuild']) assert.ok(reviewed.includes(p), `${p} waits for the owner`);
  const go = (deps, title = 'build(deps): bump the patch group with 3 updates', labels = []) => classify({ message: msg(deps), title, labels, reviewed }).arm;

  assert.equal(go([{ name: 'a', type: 'patch', group: 'patch' }, { name: 'b', type: 'patch', group: 'patch' }]), true);
  assert.equal(go([{ name: 'a', group: 'security' }], 'bump the security group across 1 directory with 2 updates'), true);
  assert.equal(go([{ name: 'a', group: 'security' }], 'bump a from 3.4.17 to 3.5.1 in the security group'), true);
  assert.equal(go([{ name: 'cross-spawn' }], 'bump cross-spawn from 7.0.6 to 7.1.2 in /docs'), true, 'an ungrouped typeless update is a security fix');

  assert.equal(go([{ name: 'a', type: 'minor', group: 'minor' }]), false, 'a minor waits for the desk');
  assert.equal(go([{ name: 'a', type: 'minor', group: 'minor' }], 't', ['deps:reviewed']), true);
  assert.equal(go([{ name: 'dompurify', group: 'security' }], 'bump dompurify from 3.4.17 to 3.4.18'), false, 'the sanitizer waits, even for a security fix');
  assert.equal(go([{ name: 'a', type: 'patch', group: 'patch' }, { name: 'puppeteer', type: 'patch', group: 'reviewed' }]), false);
  assert.equal(go([{ name: 'a', type: 'major' }], 'bump a from 1.0.0 to 2.0.0'), false);
  assert.equal(go([{ name: 'a' }], 'bump a from 1.2.0 to 2.0.1'), false, 'a security fix that needs a major waits');
  assert.equal(go([{ name: 'a' }], 'bump a from 0.26.0 to 0.27.0'), false, 'in 0.x a minor step is a major');
  assert.equal(go([{ name: 'a' }], 'bump a'), false, 'an ungrouped update whose step the title hides');
  assert.equal(go([{ name: 'a', type: 'patch' }], 'bump a from 1.0.0 to 1.0.1'), false, 'an ungrouped version update is not a kind the policy names');
  assert.equal(classify({ message: 'no metadata', title: 't', labels: [], reviewed }).arm, false);
  assert.equal(go([{ name: 'a', type: 'patch', group: 'patch' }, { name: 'b', type: 'minor', group: 'minor' }]), false, 'one unlabeled minor holds the PR');
  assert.equal(go([{ name: 'not-listed', type: 'patch', group: 'reviewed' }]), false, 'the reviewed group holds by group, not only by name');
  assert.equal(classify({ message: msg([{ name: 'a', type: 'patch', group: 'patch' }]).replace(/\n/g, '\r\n'), title: 't', labels: [], reviewed }).arm, false, 'a block it cannot read is held');
  // The real shape of #3791's head commit (security group, no update-type), with a package outside the reviewed group.
  const real = 'Bumps the security group with 1 update in the / directory: [x](https://github.com/x/x).\n\nUpdates `x` from 3.4.17 to 3.5.1\n- [Release notes](https://github.com/x/x/releases)\n\n---\nupdated-dependencies:\n- dependency-name: x\n  dependency-version: 3.5.1\n  dependency-type: direct:production\n  dependency-group: security\n...\n\nSigned-off-by: dependabot[bot] <support@github.com>';
  assert.equal(classify({ message: real, title: 'build(deps): bump x from 3.4.17 to 3.5.1 in the security group across 1 directory', labels: [], reviewed }).arm, true);
  assert.equal(classify({ message: real.replace(/dependency-name: x/, 'dependency-name: dompurify'), title: 'bump dompurify from 3.4.17 to 3.5.1', labels: [], reviewed }).arm, false);

  assert.equal(titleStep('bump x from 1.2.3 to 1.2.4'), 'patch');
  assert.equal(titleStep('bump x from 1.2.3 to 1.3.0'), 'minor');
  assert.equal(titleStep('bump x from 1.2.3 to 2.0.0'), 'major');
});

test('a head arms only when every check run finished and none failed', async () => {
  const { checksGreen } = await import('../../../tools/dependabot-arm.mjs');
  const r = (status, conclusion) => ({ status, conclusion });
  assert.equal(checksGreen([]), false);
  assert.equal(checksGreen([r('completed', 'success'), r('in_progress', null)]), false);
  assert.equal(checksGreen([r('completed', 'success'), r('completed', 'failure')]), false);
  assert.equal(checksGreen([r('completed', 'success'), r('completed', 'cancelled')]), false);
  assert.equal(checksGreen([r('completed', 'success'), r('completed', 'skipped'), r('completed', 'neutral')]), true);
});

test('a head is armed once, and a review label counts only for the head it was given on', async () => {
  const { armedBefore, reviewedForHead, MARKER } = await import('../../../tools/dependabot-arm.mjs');
  assert.equal(armedBefore(['hi', `Armed.\n\n${MARKER('abc')}`], 'abc'), true);
  assert.equal(armedBefore([`Armed.\n\n${MARKER('abc')}`], 'def'), false, 'a new head is judged afresh');
  assert.equal(armedBefore([null, 'nothing'], 'abc'), false);
  const labeled = (at, name = 'deps:reviewed') => ({ event: 'labeled', label: { name }, created_at: at });
  assert.equal(reviewedForHead([labeled('2026-12-02T10:00:00Z')], '2026-12-01T09:00:00Z'), true);
  assert.equal(reviewedForHead([labeled('2026-12-02T10:00:00Z')], '2026-12-03T09:00:00Z'), false, 'Dependabot pushed after the review');
  assert.equal(reviewedForHead([labeled('2026-12-02T10:00:00Z'), labeled('2026-12-04T10:00:00Z')], '2026-12-03T09:00:00Z'), true, 'reviewed again');
  assert.equal(reviewedForHead([labeled('2026-12-04T10:00:00Z', 'ci:run')], '2026-12-03T09:00:00Z'), false);
  assert.equal(reviewedForHead([], '2026-12-03T09:00:00Z'), false);
});

// ---------------------------------------------------------------- answers past Node's default 1 MB child-process buffer
// The list of open PRs reached 1.39 MB with 53 of them, and every run from 2026-12-30 14:28 UTC died with "spawnSync gh
// ENOBUFS". The merge gate reads PR comments the same way.

const BIG = 'x'.repeat(2 * 1024 * 1024);

/**
 * Run node with a stub `gh` first on PATH. It answers the first `answers` key its endpoint contains, as GitHub does: every
 * field, cut by the call's own `--jq` filter. It logs each call.
 */
function withGh(t, answers, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-large-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'answers.json'), JSON.stringify(answers));
  fs.writeFileSync(
    path.join(dir, 'gh'),
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(path.join(dir, 'calls'))}, JSON.stringify(args) + '\\n');
const hit = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(dir, 'answers.json'))}, 'utf8')).find(([part]) => args.join(' ').includes(part));
if (!hit) { console.error('no answer for ' + args.join(' ')); process.exit(1); }
const cut = require('node:child_process').spawnSync('jq', ['-rc', args[args.indexOf('--jq') + 1]], { input: JSON.stringify(hit[1]), maxBuffer: 1 << 28 });
if (cut.status !== 0) { console.error(String(cut.error || cut.stderr)); process.exit(1); }
process.stdout.write(cut.stdout, () => process.exit(0));
`,
    { mode: 0o755 },
  );
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, GITHUB_STEP_SUMMARY: '' },
  });
  const calls = fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  return { ...r, calls };
}

const MESSAGE = 'build(deps): bump x\n\nupdated-dependencies:\n- dependency-name: x\n  update-type: version-update:semver-patch\n  dependency-group: patch\n...\n';
const pull = { number: 7, title: 'bump x from 1.0.0 to 1.0.1', html_url: 'https://github.com/o/r/pull/7', draft: false, user: { login: 'dependabot[bot]' }, labels: [{ id: 1, name: 'dependencies' }], head: { sha: 'abc' }, auto_merge: null, body: 'not used' };

test('the Dependabot armer reads a list of open PRs larger than 1 MB, and keeps only the fields it uses', (t) => {
  const dryRun = (comments, conclusion = 'success') => withGh(
    t,
    [
      ['check-runs', { total_count: 1, check_runs: [{ name: 'ci', status: 'completed', conclusion }] }],
      ['commits/abc', { sha: 'abc', commit: { message: MESSAGE, committer: { date: '2026-12-30T00:00:00Z' } } }],
      ['issues/7/comments', comments],
      ['pulls?state=open', [{ ...pull, title: BIG, user: { login: 'someone' } }, pull]],
    ],
    ['tools/dependabot-arm.mjs', '--dry-run', '--repo', 'o/r'],
  );
  const r = dryRun([{ id: 1, body: BIG }, { id: 2, body: null }]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^would arm {6}#7 bump x from 1\.0\.0 to 1\.0\.1: x \(patch\)$/m);
  assert.equal(r.calls.length, 4);
  for (const c of r.calls) assert.ok(c.includes('--jq'), `gh ${c.join(' ')} keeps every field`);
  // What GitHub says about the checks reaches the verdict.
  assert.match(dryRun([], 'failure').stdout, /^not green yet  #7 /m);
  // A stop still holds: the marker of an earlier arming is read out of the comments.
  assert.match(dryRun([{ id: 1, body: '<!-- dependabot-arm:abc -->' }]).stdout, /^held .*armed on this head before/m);
});

test('the merge gate reads a page of PR comments larger than 1 MB', (t) => {
  const r = withGh(
    t,
    [
      ['issues/7/comments', [{ body: BIG, user: { login: 'a' }, created_at: 'x', updated_at: 'y' }]],
      ['pulls/7/files', [{ filename: 'a.md', patch: '' }]],
      ['pulls/7', { changed_files: 1, head: { sha: 'abc' }, user: { type: 'User', login: 'someone' } }],
    ],
    ['--input-type=module', '-e', "const { githubNewestCard } = await import('./tools/cabina/adapters/github.mjs'); const c = githubNewestCard('o/r', 7); console.log(c.head, c.comments[0].body.length, c.filesIncomplete);"],
  );
  assert.equal(r.stdout.trim(), `abc ${BIG.length} false`, r.stderr);
});
