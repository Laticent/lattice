/**
 * Unit: tools/merge-eligible.mjs, the rules a merge without the owner must pass.
 *
 * RETIRED as a merge path (#3810): the merge gate no longer runs this check; followups.d/3810-p3-trim-merge-eligible.md.
 * Each rule the owner chose on 2026-11-21, and each hole the red team, the inversion and
 * the checker found in the first draft, is pinned here: a stranger's or a fork's PR, a
 * forged or edited card, a card that names an older head, the merging session's own PR,
 * a red main, a renamed path, visual and control-plane paths, a breaking fragment.
 */
const { test, before, describe } = require('node:test');
// The tools read the repository from the git remote (tools/lib/repo-slug.js). Pin it, so this test
// passes on the code alone, whatever remote the checkout has (#32).
process.env.FEYBON_REPO = 'Laticent/feybon';
const assert = require('node:assert/strict');
const path = require('node:path');

const TOOL = path.join(__dirname, '..', '..', '..', 'tools', 'merge-eligible.mjs');
let reasons;
let pathReason;
let isBreakingRecord;
let MAIN_GUARDS;
let proxyRerun;
let ejectedReason;
let queueFacts;
before(async () => {
  ({ reasons, pathReason, isBreakingRecord, MAIN_GUARDS, proxyRerun, ejectedReason, queueFacts } = await import(TOOL));
});

// Behind the cloud sandbox's HTTPS proxy, Node's fetch went to GitHub directly with a placeholder token and got 401
// on every PR (2026-11-30). The tool re-runs itself with NODE_USE_ENV_PROXY=1 so fetch goes through the proxy.
test('proxyRerun: behind a proxy, re-runs once with fetch sent through it', () => {
  const r = proxyRerun({ HTTPS_PROXY: 'http://proxy:8080', GITHUB_TOKEN: 't' }, ['--no-deprecation'], ['/usr/bin/node', 'tools/merge-eligible.mjs', '42', '--json']);
  assert.equal(r.env.NODE_USE_ENV_PROXY, '1');
  assert.equal(r.env.GITHUB_TOKEN, 't', 'the rest of the environment carries over');
  assert.deepEqual(r.args, ['--no-deprecation', '--disable-warning=UNDICI-EHPA', 'tools/merge-eligible.mjs', '42', '--json']);
  assert.equal(proxyRerun({ https_proxy: 'http://proxy:8080' }, [], ['node', 'x.mjs']).env.NODE_USE_ENV_PROXY, '1', 'the lower-case name counts too');
});

// The wiring in main(): the re-run's exit code reaches the caller, so a direct run fails closed. No token makes the
// child stop before any fetch, so this needs no network; the proxy address is never dialed.
test('a run behind a proxy passes the re-run\'s failure through, as clean JSON', () => {
  const { spawnSync } = require('node:child_process');
  const env = { ...process.env, HTTPS_PROXY: 'http://127.0.0.1:9' };
  delete env.GITHUB_TOKEN;
  delete env.NODE_USE_ENV_PROXY;
  const r = spawnSync(process.execPath, [TOOL, '42', '--json'], { env, encoding: 'utf8' });
  assert.equal(r.status, 3, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim()), { pr: 42, eligible: false, reasons: ['GITHUB_TOKEN is not set'] });
});

test('proxyRerun: no re-run without a proxy, or when this already is the re-run', () => {
  assert.equal(proxyRerun({ GITHUB_TOKEN: 't' }, [], ['node', 'x.mjs', '42']), null, 'CI and a laptop: fetch as before');
  assert.equal(proxyRerun({ HTTPS_PROXY: 'http://proxy:8080', NODE_USE_ENV_PROXY: '1' }, [], ['node', 'x.mjs', '42']), null, 'never loops');
});

const HEAD = 'abcdef1234567890';
const CARD = (level, graded = 'checker agent (Opus), 2 rounds', head = 'abcdef1', pick = 'MERGE: green and graded') =>
  `\`\`\`\n🚦 Pre-merge — #42 a fix\nreply: merge | hold\n\nBOTTOM LINE\n  pick\n    ${pick}\n  confidence\n    ${level} · limited by: none\n  graded by\n    ${graded}\n\nPROOF\n  ran\n    CI ${head}\n\`\`\``;
const comment = (body, over = {}) => ({ body, author: 'saden1', createdAt: '2026-11-21T23:00:00Z', updatedAt: '2026-11-21T23:00:00Z', ...over });

const good = (over = {}) => ({
  pr: 42,
  session: 'session_merger01',
  state: 'open',
  draft: false,
  mergeableState: 'clean',
  author: 'saden1',
  headRepo: 'Laticent/feybon',
  headRef: 'claude/fix',
  headSha: HEAD,
  title: 'fix(tools): a fix',
  labels: [],
  changedFiles: 1,
  files: [{ filename: 'tools/pr-overlap.mjs' }],
  breakingFragments: [],
  commitMessages: ['fix(tools): a fix\n\nClaude-Session: https://claude.ai/code/session_worker02'],
  checks: [{ name: 'ci', app: 'github-actions', status: 'completed', conclusion: 'success', startedAt: '2026-11-21T20:00:00Z' }],
  redOnMain: [],
  comments: [comment(CARD('VERY HIGH'))],
  ...over,
});
const why = (over) => reasons(good(over)).join(' | ');

test("the owner's clean, non-visual VERY HIGH PR whose card names its head may merge", () => {
  assert.deepEqual(reasons(good()), []);
  assert.deepEqual(reasons(good({ mergeableState: 'behind' })), [], 'behind main is fine: the queue re-tests it');
});

test("a stranger's PR, a fork, or a card from another account or edited after posting: no", () => {
  assert.match(why({ author: 'someone-else' }), /not the owner's account/);
  assert.match(why({ headRepo: 'someone/feybon' }), /not Laticent\/feybon/);
  assert.match(why({ comments: [comment(CARD('VERY HIGH'), { author: 'someone-else' })] }), /card was posted by someone-else/);
  assert.match(why({ comments: [comment(CARD('VERY HIGH'), { updatedAt: '2026-11-22T01:00:00Z' })] }), /edited after it was posted/);
});

test('the card is read by its structure: level line, grader line, and the head it names', () => {
  assert.match(why({ comments: [comment(CARD('HIGH'))] }), /not VERY HIGH/);
  assert.match(why({ comments: [comment(CARD('VERY HIGH', 'the maker, not a checker'))] }), /not graded by a checker/);
  const quoted = `${CARD('HIGH')}\nAn earlier round read:\n  confidence\n    VERY HIGH`;
  assert.match(why({ comments: [comment(quoted)] }), /not VERY HIGH/, 'a quoted VERY HIGH lower down does not count');
  assert.match(why({ comments: [comment(CARD('VERY HIGH', undefined, '1111111'))] }), /does not name its head abcdef1/);
  assert.match(why({ comments: [] }), /no 🚦 pre-merge card/);
  const newerHigh = [comment(CARD('VERY HIGH')), comment(CARD('HIGH'), { createdAt: '2026-11-21T23:30:00Z', updatedAt: '2026-11-21T23:30:00Z' })];
  assert.match(why({ comments: newerHigh }), /not VERY HIGH/, 'the NEWEST card decides');
});

test("the merging session's own PR, or a missing session id, is refused", () => {
  const own = ['x\n\nClaude-Session: https://claude.ai/code/session_merger01'];
  assert.match(why({ commitMessages: own }), /no self-approval/);
  assert.match(why({ session: '' }), /session id is missing/);
  assert.match(why({ session: 'caf08b78-bd62-5d23-b7a8-b8ef817cf86c' }), /session id is missing/, 'the local UUID is the wrong form');
});

test('red, missing or foreign ci, a red main, a draft, a closed or dirty PR: no', () => {
  assert.match(why({ checks: [{ name: 'ci', app: 'github-actions', conclusion: 'failure' }] }), /is failure/);
  assert.match(why({ checks: [{ name: 'ci', app: 'some-other-app', conclusion: 'success' }] }), /no `ci` check from GitHub Actions/);
  assert.match(why({ checks: [] }), /no `ci` check/);
  assert.match(why({ redOnMain: ['Golden bless (nightly)'] }), /Golden bless \(nightly\) run on main is red/);
  assert.match(why({ draft: true }), /draft/);
  assert.match(why({ state: 'closed' }), /is closed/);
  for (const state of ['dirty', 'unstable', 'unknown', null]) assert.match(why({ mergeableState: state }), /not clean/);
});

test('every path, old name and new, must be under an allowed root and outside every never-merge class', () => {
  for (const file of [
    '.github/workflows/ci.yml',
    'lefthook.yml',
    'tools/merge-brake.mjs',
    'engineering/roles/command-center.md',
    'tools/retired-words.mjs',
    'tools/queue-eject.js',
    'test/unit/tools/merge-brake.test.js',
    'test/unit/tools/retired-words.test.js',
    '.claude/hooks/owner-merge-gate.mjs',
    '.claude/settings.json',
    'engineering/owner-profile.md',
    '.claude/agents/checker.md',
    'CLAUDE.md',
    'feybon.js',
    'docs/package.json',
    'docs/src/components/studio/Studio.tsx',
    'palettes/indaco/indaco.css',
    'examples/fix.md',
    'engineering/workflow.md',
    'engineering/workflow/merging.md',
    'engineering/workflow/sub/x.md',
    'engineering/workflow/x.mdx',
    'engineering/workflow/README',
    'tools/merge-eligible.mjs',
    'tools/card.js',
    'tools/flaky-test-baseline.json',
    'lib/authoring/lint-core.js',
    'lib/core/sanitize-style-text.mjs',
    'lib/export/marp-bundle.js',
    'lib/layouts/chart/bar/bar.css',
    'lib/engine/x.css',
    'test/fixtures/golden.png',
    'test/unit/tools/owner-merge-gate.test.js',
    // the files that guard the gate itself (card checker, round 1)
    'test/unit/tools/owner-merge-gate.fuzz.test.js',
    'test/unit/tools/merge-eligible.fuzz.test.js',
    'test/fixtures/owner-merge-gate-fuzz.json',
    'test/fixtures/merge-eligible-fuzz.json',
    'tools/merge-question.mjs',
    'engineering/hard-rules.md',
    'engineering/operating-mode.md',
  ]) {
    assert.ok(pathReason(file), file);
  }
  for (const file of ['tools/pr-overlap.mjs', 'test/unit/tools/merge-order.test.js', 'engineering/decisions/x.md', 'lib/engine/render.js', 'followups.d/1-p1-x.md']) {
    assert.equal(pathReason(file), '', file);
  }
  assert.match(why({ files: [{ filename: 'tools/old-ci.yml', previous: '.github/workflows/ci.yml' }] }), /\.github\/workflows\/ci\.yml/, 'a rename out of a never path');
});

test('an incomplete or oversized file list, a breaking fragment, a release, a guarded label: no', () => {
  assert.match(why({ changedFiles: 2 }), /could not be read in full/);
  assert.match(why({ changedFiles: 301, files: [] }), /over the limit of/);
  assert.match(why({ breakingFragments: ['changelog.d/x.changed.md'] }), /breaking-change/);
  assert.match(why({ title: 'chore(release): v2.0.0' }), /is a release/);
  assert.match(why({ headRef: 'release/v1.2.0' }), /is a release/);
  for (const label of ['security', 'Type: Security', 'release', 'dependencies', 'Breaking change']) {
    assert.match(why({ labels: [label] }), /is labeled/, label);
  }
});

test('a VERY HIGH card that picks HOLD, or picks nothing: no', () => {
  assert.match(why({ comments: [comment(CARD('VERY HIGH', undefined, undefined, 'HOLD: waiting on the owner'))] }), /does not pick MERGE/);
  assert.match(why({ comments: [comment(CARD('VERY HIGH', undefined, undefined, ''))] }), /does not pick MERGE/);
});

test('250 or more commits, the most GitHub lists, cannot all be read: no', () => {
  assert.match(why({ commitMessages: Array(250).fill('fix: x') }), /250 or more commits/);
  assert.deepEqual(reasons(good({ commitMessages: Array(249).fill('fix: x') })), []);
});

test('with several `ci` runs on the head, the newest decides, whatever order GitHub lists them in', () => {
  const ok = { name: 'ci', app: 'github-actions', status: 'completed', conclusion: 'success', startedAt: '2026-11-21T22:00:00Z' };
  const bad = { name: 'ci', app: 'github-actions', status: 'completed', conclusion: 'failure', startedAt: '2026-11-21T23:00:00Z' };
  assert.match(why({ checks: [ok, bad] }), /`ci` on head abcdef1 is failure/);
  assert.match(why({ checks: [bad, ok] }), /`ci` on head abcdef1 is failure/);
  assert.deepEqual(reasons(good({ checks: [{ ...bad, startedAt: '2026-11-21T21:00:00Z' }, ok] })), []);
});

test('a .changeset file may merge without the owner, unless it bumps a package major (D3)', () => {
  assert.equal(pathReason('.changeset/small-fix.md'), '');
  assert.notEqual(pathReason('.changeset/README.md'), '', 'the contract file waits for the owner');
  assert.notEqual(pathReason('.changeset/config.json'), '', 'the release config waits for the owner');
  assert.notEqual(pathReason('.changeset/sub/x.md'), '');
  const cs = (bump) => `---\n"@laticent/feybon": ${bump}\n---\n\nA fix.\n`;
  assert.equal(isBreakingRecord('.changeset/a.md', cs('patch')), false);
  assert.equal(isBreakingRecord('.changeset/a.md', cs('minor')), false);
  assert.equal(isBreakingRecord('.changeset/a.md', cs('major')), true);
  assert.equal(isBreakingRecord('.changeset/a.md', cs('"major"')), true);
  assert.equal(isBreakingRecord('.changeset/a.md', '---\n---\n\nNo bump.\n'), false);
  assert.equal(isBreakingRecord('.changeset/a.md', `${cs('patch')}\n**Breaking:** x\n`), true);
  assert.equal(isBreakingRecord('changelog.d/a.changed.md', '"x": major'), false, 'a fragment has no front matter');
  assert.match(why({ files: [{ filename: '.changeset/a.md' }], changedFiles: 1, breakingFragments: ['.changeset/a.md'] }), /breaking-change changelog record/);
});

test("the main guards are the workflows that test main itself, not the merge queue's CI (D5)", () => {
  assert.deepEqual(Object.keys(MAIN_GUARDS).sort(), ['Golden bless (nightly)', 'Integration nightly (render-regression tier)']);
  for (const q of Object.values(MAIN_GUARDS)) assert.match(q, /branch=main$/, q);
});

test('the major-bump check agrees with @changesets/parse on the forms it accepts, and fails closed', () => {
  const parse = require('@changesets/parse').default;
  const samples = [
    '\uFEFF---\n"@laticent/feybon": major\n---\n\nA BOM first.\n',
    '\n---\n"@laticent/feybon": major\n---\n\nA blank line first.\n',
    '---\n"@laticent/feybon": major # yes\n---\n\nA YAML comment.\n',
    '---\r\n"@laticent/feybon": major\r\n---\r\n\r\nCRLF.\r\n',
    '---\n"@laticent/feybon": minor\n"@laticent/battuta": major\n---\n\nTwo packages.\n',
    '---\n"@laticent/feybon": patch # not major\n---\n\nA comment that says major.\n',
    '---\n"@laticent/feybon": minor\n---\n\nA minor.\n',
    '---\n---\n\nNo bump.\n',
  ];
  for (const text of samples) {
    const real = parse(text).releases.some((r) => r.type === 'major');
    assert.equal(isBreakingRecord('.changeset/a.md', text), real, JSON.stringify(text));
  }
  assert.equal(isBreakingRecord('.changeset/a.md', '"@laticent/feybon": major\nno front matter'), true, 'unreadable + major: fail closed');
});

// ── A head the merge queue already ejected (owner, 2026-11-29, #3656) ───────────────────────────────
const QREF = (pr) => `gh-readonly-queue/main/pr-${pr}-${'c'.repeat(40)}`;
const qrun = (createdAt, over = {}) => ({ id: 9, headBranch: QREF(42), conclusion: 'failure', createdAt, ...over });
const ci = (startedAt) => ({ name: 'ci', app: 'github-actions', status: 'completed', conclusion: 'success', startedAt });

test('a head the merge queue already ejected may not merge until it changes', () => {
  const checks = [ci('2026-11-29T10:00:00Z')];
  assert.match(why({ checks, queueRuns: [qrun('2026-11-29T11:00:00Z')] }), /merge queue already ejected #42 at head abcdef1/);
  assert.deepEqual(reasons(good({ checks, queueRuns: [qrun('2026-11-29T09:00:00Z')] })), [], 'an ejection from before this head is an older head');
  assert.deepEqual(reasons(good({ checks, queueRuns: [] })), []);
});

test('the ejection match: the PR number in the queue ref, and the newest run since the head is a failure', () => {
  const checks = [ci('2026-11-29T10:00:00Z')];
  assert.match(ejectedReason(42, HEAD, checks, [qrun('2026-11-29T10:00:00Z')]), /ejected/, 'a run at the same instant counts');
  assert.match(ejectedReason(42, HEAD, checks, [qrun('2026-11-29T09:56:00Z')]), /ejected/, 'within the 5-minute margin, timestamps can run early');
  assert.equal(ejectedReason(42, HEAD, checks, [qrun('2026-11-29T09:54:00Z')]), '', 'past the margin it is an older head');
  assert.equal(ejectedReason(42, HEAD, checks, [qrun('2026-11-29T11:00:00Z', { headBranch: QREF(420) })]), '', '#420 is not #42');
  assert.equal(ejectedReason(42, HEAD, checks, [qrun('2026-11-29T11:00:00Z', { headBranch: 'gh-readonly-queue/main/pr-42-short' })]), '', 'a malformed ref');
  assert.equal(ejectedReason(42, HEAD, checks, [qrun('2026-11-29T11:00:00Z', { conclusion: 'cancelled' })]), '', 'a cancelled group is a regrouping, not an ejection');
  // the FIRST ci check dates the head: a later re-run on the same head does not reset it
  assert.match(ejectedReason(42, HEAD, [ci('2026-11-29T12:00:00Z'), ci('2026-11-29T10:00:00Z')], [qrun('2026-11-29T11:00:00Z')]), /ejected/);
  // a head with no ci check cannot be dated: refused
  assert.match(ejectedReason(42, HEAD, [], []), /has no `ci` check/);
});

test('a failure caused by the PR ahead is cleared by the PR\'s later run; a repeat failure is not', () => {
  // #3627 and #3573 (2026-11-28): each failed on top of #3491, stayed in the queue, and merged at the same head.
  const checks = [ci('2026-11-29T10:00:00Z')];
  const first = qrun('2026-11-29T11:00:00Z', { id: 1 });
  assert.equal(ejectedReason(42, HEAD, checks, [first, qrun('2026-11-29T11:01:00Z', { id: 2, conclusion: 'success' })]), '', 'it passed on the next try');
  assert.equal(ejectedReason(42, HEAD, checks, [first, qrun('2026-11-29T11:01:00Z', { id: 2, conclusion: null })]), '', 'it is being tested again');
  assert.equal(ejectedReason(42, HEAD, checks, [first, qrun('2026-11-29T11:01:00Z', { id: 2, conclusion: 'cancelled' })]), '', 'regrouped');
  assert.match(ejectedReason(42, HEAD, checks, [first, qrun('2026-11-29T11:01:00Z', { id: 2 })]), /run 2,/, 'failed again: the newest failure is named');
  assert.match(ejectedReason(42, HEAD, checks, [qrun('2026-11-29T11:01:00Z', { id: 2, conclusion: 'success' }), qrun('2026-11-29T12:00:00Z', { id: 3 })]), /run 3,/, 'a pass then a new failure is an ejection');
});

test('queueFacts reads every ci check and every queue run since the bound, and fails closed', async () => {
  const seen = [];
  const api = async (p) => {
    seen.push(p);
    if (p.startsWith('commits/')) return { total_count: 2, check_runs: [{ name: 'ci', app: { slug: 'github-actions' }, started_at: '2026-11-29T12:00:00Z' }, { name: 'ci', app: { slug: 'github-actions' }, started_at: '2026-11-29T10:00:00Z' }] };
    return { total_count: 1, workflow_runs: [{ id: 5, head_branch: QREF(42), conclusion: 'failure', created_at: '2026-11-29T11:00:00Z' }] };
  };
  const f = await queueFacts(HEAD, 't', api);
  assert.match(seen[0], /filter=all/, 'every ci check, not only the latest');
  assert.match(seen[1], /event=merge_group&per_page=100&page=1/);
  assert.doesNotMatch(seen[1], /status=/, 'every outcome: a later run clears an earlier failure');
  assert.match(decodeURIComponent(seen[1]), /created=>=2026-11-29T09:55:00Z/, 'the FIRST ci check less the margin');
  assert.deepEqual(f.queueRuns, [{ id: 5, headBranch: QREF(42), conclusion: 'failure', createdAt: '2026-11-29T11:00:00Z' }]);
  // a head with no ci check needs no run list (the unbounded list is far over 100)
  const none = [];
  const f0 = await queueFacts(HEAD, 't', async (p) => { none.push(p); return { total_count: 0, check_runs: [] }; });
  assert.deepEqual(f0.queueRuns, []);
  assert.equal(none.length, 1);
  // more than five full pages: refuse rather than read part of the list
  const full = { workflow_runs: Array.from({ length: 100 }, (_, i) => ({ id: i, head_branch: QREF(1), conclusion: 'success', created_at: '2026-11-29T11:00:00Z' })) };
  const big = async (p) => (p.startsWith('commits/') ? { total_count: 1, check_runs: [{ name: 'ci', app: { slug: 'github-actions' }, started_at: '2026-11-29T10:00:00Z' }] } : full);
  await assert.rejects(queueFacts(HEAD, 't', big), /more than 500/);
});

// A narrow HIGH (owner, 2026-11-30, "narrow"): with --allow-high, which the merge gate passes.
const CEILED = (who, extra = '') =>
  CARD('HIGH').replace('\n\nPROOF', `\n  ceiling why\n    only a real iPhone shows it\n  ceiling takes\n    one pinch on Safari\n  ceiling who\n    ${who}${extra}\n\nPROOF`);
const high = (body, over = {}) => reasons(good({ comments: [comment(body)], ...over }), { allowHigh: true }).join(' | ');

test('a HIGH card merges without the owner only when its ceiling names the owner or a real device', () => {
  assert.equal(high(CEILED('owner')), '', 'the owner');
  assert.equal(high(CEILED('device: iPhone 15')), '', 'a real device');
  assert.equal(high(CEILED('device: iPad Pro')), '', 'a real tablet');
  // Checker, 2026-11-30: a blocklist let these through; the allowlist names real devices only.
  for (const who of ['device: sessions', 'device: agents', 'device: subagent', 'device: the sandbox', 'device: headless Chrome', 'device: Playwright emulation', 'device: localhost', 'device: c.i.', 'device: nobody', 'device: x', 'device: iPhone sessions', 'device: Mac', 'device: Windows PC']) {
    assert.match(high(CEILED(who)), /which a session could raise/, who);
  }
  // A ceiling pair quoted inside another field makes the block ambiguous.
  const smuggled = CEILED('a session could run the render').replace('  graded by\n', '  raised\n    ceiling who\n    owner\n  graded by\n');
  assert.match(high(smuggled), /more than one ceiling block|which a session could raise/);
  const lone = CARD('HIGH').replace('\n\nPROOF', '\n  raised\n    ceiling who\n    owner\n\nPROOF');
  assert.match(high(lone), /no ceiling block/, 'a lone who with no why or takes');
  const outOfOrder = CARD('HIGH').replace('\n\nPROOF', '\n  ceiling who\n    owner\n  ceiling why\n    a phone only\n  ceiling takes\n    one pinch\n\nPROOF');
  assert.match(high(outOfOrder), /out of order/, 'labels out of order');
  for (const who of ['a session', 'checker', 'the command center', 'owner or a session', 'device:', 'Owner', 'device: iPhone 15; or a checker', 'device: iPhone 15 or a session', 'device: any session with a browser', 'device: CI runner', 'device: Pixel 9']) {
    assert.match(high(CEILED(who)), /which a session could raise|no ceiling block/, who);
  }
  assert.match(high(CARD('HIGH')), /no ceiling block/, 'no ceiling at all');
  assert.match(high(CEILED('owner').replace('  ceiling takes\n    one pinch on Safari\n', '')), /no ceiling block/, 'a ceiling without takes');
  assert.match(high(CARD('MEDIUM').replace('\n\nPROOF', '\n  ceiling who\n    owner\n\nPROOF')), /not VERY HIGH/, 'MEDIUM never merges this way');
  // Without --allow-high (the gate always passes it) the same card waits.
  assert.match(reasons(good({ comments: [comment(CEILED('owner'))] })).join(' | '), /not VERY HIGH/);
  // A visual HIGH is refused by the path rule, ceiling or not.
  assert.match(high(CEILED('owner'), { files: [{ filename: 'lib/layouts/statement/premise/premise.styles.css' }] }), /premise\.styles\.css/);
  // Every other rule still holds.
  assert.match(high(CEILED('owner').replace('checker agent (Opus), 2 rounds', 'the maker')), /not graded by a checker/);
});

test('the card tool renders a ceiling that reads back exactly (tools/agent-card.js)', async () => {
  const { renderCard } = require(path.join(__dirname, '..', '..', '..', 'tools', 'agent-card.js'));
  const { loadPlainWords } = require(path.join(__dirname, '..', '..', '..', 'tools', 'fleet-meta.js'));
  const words = { plainWords: loadPlainWords() };
  const card = {
    card: 'pre-merge', pr: 42, pick: { verdict: 'merge', why: 'green' },
    confidence: { level: 'high', limited_by: 'a real iPhone', graded_by: 'checker agent' },
    raise_it: 'one pinch on a real iPhone', raised: '1 round: MEDIUM to HIGH', first_grade: 'medium', code_review: 'checker agent',
    ceiling: { why: 'only a real iPhone shows the pinch', takes: 'one pinch on Safari', who: 'device: iPhone 15' },
    change: { what: 'x', why: 'y' }, proof: { ran: 'CI abcdef1' }, risk: { if_wrong: 'a', revert: 'b', left_behind: 'none' },
    browsers: 'no browser surface: a test card',
  };
  const out = renderCard(card, words);
  assert.deepEqual(out.errors || [], []);
  const { ceilingReason } = await import(path.join(__dirname, '..', '..', '..', 'tools', 'merge-eligible.mjs'));
  assert.equal(ceilingReason(out.text), '');
  const vh = renderCard({ ...card, confidence: { ...card.confidence, level: 'very high' } }, words);
  assert.match((vh.errors || []).join(' '), /VERY HIGH card has no ceiling/);
});

// ── A small size-limit raise (owner, 2026-12-01, events c09dafb9 and 47ad5cdd: option "c") ──────────────────
describe('a small size-limit raise', () => {
  let raiseReasons;
  let parseDeclarations;
  before(async () => {
    ({ raiseReasons, parseDeclarations } = await import(TOOL));
  });
  const ledger = (hard = 648876, extra = {}) => ({
    _comment: 'c',
    routes: { studio: { eagerJsGz: { soft: 571778, hard }, htmlRaw: { soft: 226628, hard: 249000 } }, home: { eagerJsGz: { soft: 300000, hard: 333824 } } },
    ...extra,
  });
  const FILES = [
    { filename: 'docs/route-budget.json', status: 'modified' },
    { filename: 'docs/route-budget.history.md', status: 'modified' },
  ];
  const DECL = { filename: 'docs/route-budget.d/3636-gallery-caret-return.md', status: 'added', text: 'studio: +427\nThe caret hand-back and its guard sit on the shared overlay chunk.' };
  // #3693 as it stood on 2026-11-30: +512 B on studio, for the open #3636, whose own file declared +427. With
  // option "c" the declaration must cover the raise, so the covered fixture declares the full 512.
  const raise = (over = {}) => ({
    commitMessages: ['chore(route-budget): raise studio by 512 B\n\nraise-for: #3636\n\nClaude-Session: https://claude.ai/code/session_worker02'],
    baseLedger: ledger(),
    headLedger: ledger(648876 + 512),
    mainLedger: ledger(),
    feature: { number: 3636, state: 'open', merged: false, headRepo: 'Laticent/feybon', declarations: [{ ...DECL, text: DECL.text.replace('427', '512') }] },
    recent: [],
    now: '2026-11-30T20:00:00Z',
    files: FILES,
    ...over,
  });
  const no = (over) => raiseReasons(raise(over), 3693).join(' | ');

  test('a #3693-style raise its open feature PR declares in full may merge', () => {
    assert.deepEqual(raiseReasons(raise(), 3693), []);
    assert.deepEqual(raiseReasons(raise({ files: [...FILES, { filename: '.changeset/raise.md', status: 'added' }] }), 3693), [], 'one changeset rides along');
    // Failing arm: the same raise one byte larger than the declaration is refused.
    assert.match(no({ headLedger: ledger(648876 + 513) }), /1 to 512 bytes up/);
  });

  test('under-covered: the feature PR declares less than the raise (#3693 itself: +427 against +512)', () => {
    assert.match(no({ feature: { ...raise().feature, declarations: [DECL] } }), /declares 427 bytes for studio .* less than the 512-byte raise/);
    assert.match(no({ feature: { ...raise().feature, declarations: [] } }), /declares 0 bytes for studio/);
    const other = { filename: 'docs/route-budget.d/x.md', text: 'home: +900\nhome grew.' };
    assert.match(no({ feature: { ...raise().feature, declarations: [other] } }), /declares 0 bytes for studio/, 'bytes for another route do not count');
    const bare = { filename: 'docs/route-budget.d/x.md', text: 'studio: +900' };
    assert.match(no({ feature: { ...raise().feature, declarations: [bare] } }), /declares 0 bytes/, 'a number with no reason counts for nothing');
  });

  test('no named feature PR, or more than one, or itself: no', () => {
    assert.match(no({ commitMessages: ['chore: raise'], feature: null }), /names exactly one feature PR in its commit messages.*names none/);
    assert.match(no({ commitMessages: ['raise-for: #3636', 'raise-for: #3692'], feature: null }), /names #3636, #3692/);
    assert.match(no({ commitMessages: ['raise-for: #3693'], feature: { ...raise().feature, number: 3693 } }), /cannot name itself/);
    assert.match(no({ feature: null }), /#3636 could not be read/);
  });

  test('a named PR that is closed or already merged: no', () => {
    assert.match(no({ feature: { ...raise().feature, state: 'closed' } }), /#3636 is closed/);
    assert.match(no({ feature: { ...raise().feature, state: 'closed', merged: true } }), /#3636 is merged/);
    assert.match(no({ feature: { ...raise().feature, headRepo: 'someone/feybon' } }), /not Laticent\/feybon/);
  });

  test('a declaration only in the raise PR itself never counts: its route-budget.d file refuses the PR', () => {
    const f = good({ files: [...FILES, { filename: 'docs/route-budget.d/3693-self.md', status: 'added' }], changedFiles: 3, commitMessages: raise().commitMessages, raise: raise() });
    assert.match(reasons(f).join(' | '), /docs\/route-budget\.d\/3693-self\.md is outside the roots/);
    assert.match(no({ files: [...FILES, { filename: 'docs/route-budget.d/3693-self.md', status: 'added' }] }), /touches only .* not docs\/route-budget\.d\/3693-self\.md/);
    // Failing arm: without that file the same PR passes.
    assert.deepEqual(reasons(good({ files: FILES, changedFiles: 2, commitMessages: raise().commitMessages, raise: raise() })), []);
  });

  test('a second raise on the route within 24 hours: no; one on another route, or older, is fine', () => {
    const studioUp = { sha: '7c5b25ebf1e5690ad10ba2c902afa4fd8e1cb845', date: '2026-11-30T01:28:31Z', before: ledger(), after: ledger(649000) };
    assert.match(no({ recent: [studioUp] }), /7c5b25e changed the studio budget on main .* one raise per route a day/);
    const homeUp = { ...studioUp, after: { ...ledger(), routes: { ...ledger().routes, home: { eagerJsGz: { soft: 300000, hard: 334336 } } } } };
    assert.deepEqual(raiseReasons(raise({ recent: [homeUp] }), 3693), []);
    assert.deepEqual(raiseReasons(raise({ recent: [{ ...studioUp, date: '2026-11-29T19:59:59Z' }] }), 3693), [], 'just over 24 hours ago');
  });

  test('only the three files, one route, one ceiling, upward; anything else is no', () => {
    assert.match(no({ files: [FILES[0]] }), /edits docs\/route-budget\.history\.md/);
    assert.match(no({ files: [...FILES, { filename: 'tools/x.js', status: 'modified' }] }), /not tools\/x\.js/);
    assert.match(no({ files: [...FILES, { filename: '.changeset/a.md', status: 'added' }, { filename: '.changeset/b.md', status: 'added' }] }), /at most one changeset/);
    assert.match(no({ files: [FILES[0], { filename: 'docs/route-budget.history.md', status: 'renamed', previous: 'docs/old.md' }] }), /renamed from docs\/old\.md/);
    const soft = ledger(648876 + 100);
    soft.routes.studio.eagerJsGz.soft += 1;
    assert.match(no({ headLedger: soft }), /changes one route's eagerJsGz ceiling and nothing else; this one changes routes\.studio\.eagerJsGz\.soft, routes\.studio\.eagerJsGz\.hard/);
    const two = ledger(648876 + 100);
    two.routes.home.eagerJsGz.hard += 100;
    assert.match(no({ headLedger: two }), /nothing else/);
    assert.match(no({ headLedger: ledger(648876 + 100, { _comment: 'changed' }) }), /_comment/);
    assert.match(no({ headLedger: ledger(648876 - 100) }), /1 to 512 bytes up/, 'a cut is not a raise');
    assert.match(no({ headLedger: ledger() }), /this one changes nothing/);
    assert.match(no({ mainLedger: ledger(649000) }), /main changed the studio budget after this branch left it/);
  });

  test('a raise-shaped PR whose raise facts were not read is refused (fail closed)', () => {
    assert.match(reasons(good({ files: FILES, changedFiles: 2 })).join(' | '), /raise facts were not read/);
    // The docs/ paths stay refused for any PR that is not raise-shaped.
    assert.match(reasons(good({ files: [{ filename: 'docs/route-budget.d/x.md' }] })).join(' | '), /outside the roots/);
  });

  test('a key holding a dot cannot hide a raise (checker, 2026-12-01)', () => {
    const head = ledger(648876 + 100000);
    head['routes.studio'] = { eagerJsGz: { soft: 571778, hard: 648876 + 100 }, htmlRaw: { soft: 226628, hard: 249000 } };
    assert.match(no({ headLedger: head }), /changes one route's eagerJsGz ceiling and nothing else/);
    const hidden = ledger(648876 + 100);
    hidden.routes.home.eagerJsGz.hard += 1000000;
    hidden['routes.home'] = ledger().routes.home;
    assert.match(no({ headLedger: hidden }), /nothing else/);
  });

  test('only a declaration file the feature PR adds counts; one it edits is already spent on main (checker)', () => {
    assert.match(no({ feature: { ...raise().feature, declarations: [{ ...raise().feature.declarations[0], status: 'modified' }] } }), /declares 0 bytes/);
    assert.deepEqual(raiseReasons(raise({ feature: { ...raise().feature, declarations: [{ ...raise().feature.declarations[0], status: 'renamed' }] } }), 3693), []);
  });

  test('a declaration backs its bytes once: a raise already merged for the same PR spends them (checker)', () => {
    const earlier = { sha: '37a2fb0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', date: '2026-11-29T18:00:00Z', before: ledger(648876 - 512), after: ledger(), raiseFor: [3636] };
    assert.match(no({ recent: [earlier] }), /declares 512 bytes for studio .* 512 of them already raised on main for it, less than the 512-byte raise/);
    // Failing arm: the same commit raised for another PR spends nothing of #3636's.
    assert.deepEqual(raiseReasons(raise({ recent: [{ ...earlier, raiseFor: [3592] }] }), 3693), []);
  });

  test('raise-for is read from commit messages only, and never from a comment, a code fence or the PR body (checker)', async () => {
    const { raiseFor } = await import(TOOL);
    assert.deepEqual(raiseFor(['x\n\nraise-for: #12']), [12]);
    assert.deepEqual(raiseFor(['<!--\nraise-for: #12\n-->']), []);
    assert.deepEqual(raiseFor(['```\nraise-for: #12\n```']), []);
    assert.deepEqual(raiseFor(['Raise-For: #12', '  raise-for: #12', '> raise-for: #12', 'raise-for: #12 and #13']), []);
    assert.deepEqual(raiseFor(['raise-for: #12', 'raise-for: #12']), [12], 'the same line in two commits names one PR');
    assert.match(no({ commitMessages: ['chore: raise'], body: 'raise-for: #3636' }), /names none/, 'a body line is not read');
  });

  test("parseDeclarations agrees with the docs build's on every declaration on main and on edge cases", async () => {
    const fs = require('node:fs');
    const docs = await import(path.join(__dirname, '..', '..', '..', 'docs', 'scripts', 'check-route-budget.mjs'));
    const dir = path.join(__dirname, '..', '..', '..', 'docs', 'route-budget.d');
    const texts = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
    // A reset folds the pending files into the history, one bullet each, so the real corpus is
    // both: the folder alone can be empty right after a reset.
    const history = fs.readFileSync(path.join(dir, '..', 'route-budget.history.md'), 'utf8');
    for (const m of history.matchAll(/^- \*\*[^*]+\.md\*\* — (.*)$/gm)) texts.push(m[1]);
    texts.push('studio: +5', 'studio: +5\nwhy', '- `studio: +7`\nwhy', 'plan: https://github.com/a/b/pull/1#issuecomment-2\nallowance: studio +5 of 9\nstudio: +5', 'plan: none yet\nstudio: +5', 'studio: +1\nstudio: +2\nr');
    assert.ok(texts.length > 10);
    for (const t of texts) assert.deepEqual(parseDeclarations(t), docs.parseDeclarations(t), t.slice(0, 60));
  });
});
