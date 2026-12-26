/**
 * Unit: tools/revert.mjs — `revert #N` opens the revert of #N's squash commit as a PR (owner, 2026-12-06,
 * Workflow 1.0). The git step runs on a throwaway repository with a local origin, so no network.
 */
const { test, before } = require('node:test');
// The tools read the repository from the git remote (tools/lib/repo-slug.js). Pin it, so this test
// passes on the code alone, whatever remote the checkout has (#32).
process.env.FEYBON_REPO = 'Laticent/feybon';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

let r;
before(async () => {
  r = await import(path.join(__dirname, '..', '..', '..', 'tools', 'revert.mjs'));
});

test('arguments: one PR, --arm with --word, --repo; anything else is refused', () => {
  assert.deepEqual(r.parseArgs(['3790']), { pr: 3790, arm: false, repo: 'Laticent/feybon', words: [] });
  assert.deepEqual(r.parseArgs(['#3790', '--arm', '--word', 'e1', '--repo', 'a/b']), { pr: 3790, arm: true, repo: 'a/b', words: ['e1'] });
  // --arm needs the owner's word (owner, 2026-12-06, event 50bf219e).
  for (const bad of [[], ['3790', '3791'], ['3790', '--force'], ['x'], ['3790', '--arm'], ['3790', '--arm', '--word']]) {
    assert.throws(() => r.parseArgs(bad), (e) => e.code === 64, JSON.stringify(bad));
  }
});

test('only a PR merged into main can be reverted', () => {
  const sha = 'a'.repeat(40);
  assert.equal(r.refusal({ number: 1, merged_at: '2026-12-06T00:00:00Z', base: { ref: 'main' }, merge_commit_sha: sha }), '');
  assert.match(r.refusal({ number: 1, merged_at: null, base: { ref: 'main' }, merge_commit_sha: sha }), /not merged/);
  assert.match(r.refusal({ number: 1, merged_at: 'x', base: { ref: 'dev' }, merge_commit_sha: sha }), /not main/);
  assert.match(r.refusal({ number: 1, merged_at: 'x', base: { ref: 'main' }, merge_commit_sha: null }), /no merge commit/);
  assert.equal(r.branchFor(3790), 'revert/pr-3790');
  assert.match(r.prText({ number: 3790, title: 'feat(x): y', merge_commit_sha: sha }).title, /^Revert #3790: feat\(x\): y$/);
});

function sh(cwd, ...args) {
  const out = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  if (out.status !== 0) throw new Error(out.stderr);
  return out.stdout.trim();
}

/** A repository whose origin/main holds base → A (the PR to revert) → B, where B touches `clash` only when asked. */
function repoWith({ clash }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revert-test-'));
  const origin = path.join(dir, 'origin.git');
  const work = path.join(dir, 'work');
  sh(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  sh(dir, 'init', '-q', '-b', 'main', work);
  sh(work, 'config', 'core.hooksPath', path.join(dir, 'no-hooks')); // a test repo of our own, not this project's hooks
  sh(work, 'config', 'user.name', 't');
  sh(work, 'config', 'user.email', 't@t');
  fs.writeFileSync(path.join(work, 'a.txt'), 'one\n');
  sh(work, 'add', '.');
  sh(work, 'commit', '-qm', 'base');
  fs.writeFileSync(path.join(work, 'a.txt'), 'two\n');
  sh(work, 'commit', '-qam', 'A');
  const a = sh(work, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(work, clash ? 'a.txt' : 'b.txt'), 'three\n');
  sh(work, 'add', '.');
  sh(work, 'commit', '-qm', 'B');
  sh(work, 'remote', 'add', 'origin', origin);
  sh(work, 'push', '-q', 'origin', 'main');
  sh(work, 'fetch', '-q', 'origin');
  return { work, a };
}

test('the revert commit undoes exactly the PR, on top of origin/main, in a worktree it removes', () => {
  const { work, a } = repoWith({ clash: false });
  const made = r.revertCommit(work, a);
  try {
    assert.equal(fs.readFileSync(path.join(made.dir, 'a.txt'), 'utf8'), 'one\n', 'A is undone');
    assert.equal(fs.readFileSync(path.join(made.dir, 'b.txt'), 'utf8'), 'three\n', 'B is kept');
    assert.equal(sh(made.dir, 'rev-parse', 'HEAD~1'), sh(work, 'rev-parse', 'origin/main'), 'one commit on origin/main');
    assert.equal(made.head, sh(made.dir, 'rev-parse', 'HEAD'));
  } finally {
    sh(work, 'worktree', 'remove', '--force', made.dir);
  }
});

test('a revert that conflicts stops with code 3 and leaves no worktree behind', () => {
  const { work, a } = repoWith({ clash: true });
  assert.throws(() => r.revertCommit(work, a), (e) => e.code === 3);
  assert.equal(sh(work, 'worktree', 'list').split('\n').length, 1);
});

test('a branch is reused only when it holds exactly the revert of the PR (red team, 2026-12-06)', () => {
  const { work, a } = repoWith({ clash: false });
  const made = r.revertCommit(work, a, 1);
  try {
    assert.equal(r.notTheRevert(work, made.head, a, 1), '', 'the revert itself passes');
    // Any other single commit on main is refused.
    fs.writeFileSync(path.join(made.dir, 'evil.txt'), 'x\n');
    sh(made.dir, 'add', '.');
    sh(made.dir, 'commit', '-qm', 'one more');
    assert.match(r.notTheRevert(work, sh(made.dir, 'rev-parse', 'HEAD'), a, 1), /not one plain commit|not built on main|something other/);
    const foreign = sh(made.dir, 'commit-tree', `${sh(made.dir, 'rev-parse', 'HEAD^{tree}')}`, '-p', sh(work, 'rev-parse', 'origin/main'), '-m', 'foreign');
    assert.match(r.notTheRevert(work, foreign, a, 1), /something other than the revert/);
  } finally {
    sh(work, 'worktree', 'remove', '--force', made.dir);
  }
});

test('an --arm run is refused before anything opens unless the owner said "revert #N" in that event', async () => {
  const gate = await import(require('node:path').join(__dirname, '..', '..', '..', '.claude', 'hooks', 'owner-merge-gate.mjs'));
  const row = (text, uuid) => ({ type: 'user', uuid, origin: { kind: 'human' }, timestamp: '2026-12-06T10:00:00.000Z', message: { content: text } });
  const rows = [row('revert #3790', 'e1'), row('merge #3791', 'e2')];
  await r.checkWord(['3790', '--arm', '--word', 'e1'], { gate, rows });
  await r.checkWord(['3790'], { gate, rows: null }, 'opening the PR without --arm needs no word');
  for (const [argv, why] of [
    [['3790', '--arm', '--word', 'e2'], /does not revert #3790/],
    [['3791', '--arm', '--word', 'e2'], /does not revert #3791/],
    [['3790', '--arm', '--word', 'nope'], /not in this session's record/],
  ]) {
    await assert.rejects(r.checkWord(argv, { gate, rows }), (e) => e.code === 5 && why.test(e.message), argv.join(' '));
  }
  await assert.rejects(r.checkWord(['3790', '--arm', '--word', 'e1'], { gate, rows: null }), (e) => e.code === 5);
});
