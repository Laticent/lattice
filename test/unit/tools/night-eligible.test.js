/**
 * Unit: tools/night-eligible.mjs, the rules a night merge must pass.
 *
 * The merge gate runs this check itself (from origin/main) before each night-mode merge.
 * Each rule the owner chose on 2026-11-21, and each hole the red team, the inversion and
 * the checker found in the first draft, is pinned here: a stranger's or a fork's PR, a
 * forged or edited card, a card that names an older head, the night session's own PR,
 * a red main, a renamed path, visual and control-plane paths, a breaking fragment.
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const TOOL = path.join(__dirname, '..', '..', '..', 'tools', 'night-eligible.mjs');
let reasons;
let pathReason;
let isBreakingRecord;
let MAIN_GUARDS;
let proxyRerun;
before(async () => {
  ({ reasons, pathReason, isBreakingRecord, MAIN_GUARDS, proxyRerun } = await import(TOOL));
});

// Behind the cloud sandbox's HTTPS proxy, Node's fetch went to GitHub directly with a placeholder token and got 401
// on every PR (2026-11-30). The tool re-runs itself with NODE_USE_ENV_PROXY=1 so fetch goes through the proxy.
test('proxyRerun: behind a proxy, re-runs once with fetch sent through it', () => {
  const r = proxyRerun({ HTTPS_PROXY: 'http://proxy:8080', GITHUB_TOKEN: 't' }, ['--no-deprecation'], ['/usr/bin/node', 'tools/night-eligible.mjs', '42', '--json']);
  assert.equal(r.env.NODE_USE_ENV_PROXY, '1');
  assert.equal(r.env.GITHUB_TOKEN, 't', 'the rest of the environment carries over');
  assert.deepEqual(r.args, ['--no-deprecation', '--disable-warning=UNDICI-EHPA', 'tools/night-eligible.mjs', '42', '--json']);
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
  session: 'session_night01',
  state: 'open',
  draft: false,
  mergeableState: 'clean',
  author: 'saden1',
  headRepo: 'Laticent/lattice',
  headRef: 'claude/fix',
  headSha: HEAD,
  title: 'fix(tools): a fix',
  labels: [],
  changedFiles: 1,
  files: [{ filename: 'tools/merge-order.mjs' }],
  breakingFragments: [],
  commitMessages: ['fix(tools): a fix\n\nClaude-Session: https://claude.ai/code/session_worker02'],
  checks: [{ name: 'ci', app: 'github-actions', status: 'completed', conclusion: 'success' }],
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
  assert.match(why({ headRepo: 'someone/lattice' }), /not Laticent\/lattice/);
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

test("the night session's own PR, or a missing session id, is refused", () => {
  const own = ['x\n\nClaude-Session: https://claude.ai/code/session_night01'];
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
    '.claude/hooks/owner-merge-gate.mjs',
    '.claude/settings.json',
    'engineering/owner-profile.md',
    '.claude/agents/checker.md',
    'CLAUDE.md',
    'lattice.js',
    'docs/package.json',
    'docs/src/components/studio/Studio.tsx',
    'themes/indaco/indaco.css',
    'examples/fix.md',
    'engineering/workflow.md',
    'engineering/workflow/merging.md',
    'engineering/workflow/sub/x.md',
    'engineering/workflow/x.mdx',
    'engineering/workflow/README',
    'tools/night-eligible.mjs',
    'tools/card.js',
    'tools/flaky-test-baseline.json',
    'lib/authoring/lint-core.js',
    'lib/core/sanitize-style-text.mjs',
    'lib/export/marp-bundle.js',
    'lib/components/chart/bar/bar.css',
    'lib/engine/x.css',
    'test/fixtures/golden.png',
    'test/unit/tools/owner-merge-gate.test.js',
    // the files that guard the gate itself (card checker, round 1)
    'test/unit/tools/owner-merge-gate.fuzz.test.js',
    'test/unit/tools/night-eligible.fuzz.test.js',
    'test/fixtures/owner-merge-gate-fuzz.json',
    'test/fixtures/night-eligible-fuzz.json',
    'tools/merge-question.mjs',
    'engineering/hard-rules.md',
    'engineering/operating-mode.md',
  ]) {
    assert.ok(pathReason(file), file);
  }
  for (const file of ['tools/merge-order.mjs', 'test/unit/tools/merge-order.test.js', 'engineering/decisions/x.md', 'lib/engine/render.js', 'followups.d/1-p1-x.md']) {
    assert.equal(pathReason(file), '', file);
  }
  assert.match(why({ files: [{ filename: 'tools/old-ci.yml', previous: '.github/workflows/ci.yml' }] }), /\.github\/workflows\/ci\.yml/, 'a rename out of a never path');
});

test('an incomplete or oversized file list, a breaking fragment, a release, a guarded label: no', () => {
  assert.match(why({ changedFiles: 2 }), /could not be read in full/);
  assert.match(why({ changedFiles: 301, files: [] }), /over the night limit/);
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

test('a .changeset file may merge at night, unless it bumps a package major (D3)', () => {
  assert.equal(pathReason('.changeset/night-fix.md'), '');
  assert.notEqual(pathReason('.changeset/README.md'), '', 'the contract file waits for the owner');
  assert.notEqual(pathReason('.changeset/config.json'), '', 'the release config waits for the owner');
  assert.notEqual(pathReason('.changeset/sub/x.md'), '');
  const cs = (bump) => `---\n"@laticent/lattice": ${bump}\n---\n\nA fix.\n`;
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
    '\uFEFF---\n"@laticent/lattice": major\n---\n\nA BOM first.\n',
    '\n---\n"@laticent/lattice": major\n---\n\nA blank line first.\n',
    '---\n"@laticent/lattice": major # yes\n---\n\nA YAML comment.\n',
    '---\r\n"@laticent/lattice": major\r\n---\r\n\r\nCRLF.\r\n',
    '---\n"@laticent/lattice": minor\n"@laticent/ltt": major\n---\n\nTwo packages.\n',
    '---\n"@laticent/lattice": patch # not major\n---\n\nA comment that says major.\n',
    '---\n"@laticent/lattice": minor\n---\n\nA minor.\n',
    '---\n---\n\nNo bump.\n',
  ];
  for (const text of samples) {
    const real = parse(text).releases.some((r) => r.type === 'major');
    assert.equal(isBreakingRecord('.changeset/a.md', text), real, JSON.stringify(text));
  }
  assert.equal(isBreakingRecord('.changeset/a.md', '"@laticent/lattice": major\nno front matter'), true, 'unreadable + major: fail closed');
});
