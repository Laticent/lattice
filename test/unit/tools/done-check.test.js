/**
 * Unit: the worker's `done` check (tools/done-check.js; engineering/workflow/fleet.md §Desks, Auto-archive
 * check 4). Real git against a throwaway bare "origin" in a temp directory, never this repo (#32).
 *
 * The case that matters is #3657's: a branch GitHub deleted after the merge keeps its local
 * `origin/<branch>` ref until a prune, so `git log --branches --not --remotes` reads clean while the
 * branch's commits exist nowhere else. The check prunes stale remote refs (git remote prune origin) and sees them.
 */
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { check, run } = require('../../../tools/done-check');
const { scratchRepo, isolateProcess } = require('../../helpers/scratch-git.js');

// Only scratch repos here: no hook variable or global git config reaches the script under test.
isolateProcess();

describe('done-check (real git, throwaway origin)', () => {
  let root;
  let work;
  const gitIn = (dir) => (args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  const git = (...args) => {
    const r = gitIn(work)(args);
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  const commit = (msg) => {
    fs.writeFileSync(path.join(work, `${msg.replace(/\W/g, '')}.txt`), msg);
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', msg);
  };
  const items = (opts = {}) => check({ git: gitIn(work), ...opts }).items.join('\n');

  before(() => {
    root = scratchRepo('done-check-', { init: false }).dir;
    work = path.join(root, 'work');
    spawnSync('git', ['init', '-q', '--bare', '-b', 'main', path.join(root, 'origin.git')]);
    spawnSync('git', ['init', '-q', '-b', 'main', work]);
    git('remote', 'add', 'origin', path.join(root, 'origin.git'));
    commit('base');
    git('push', '-q', '-u', 'origin', 'main');
  });
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  test('a synced checkout reads clean (exit 0)', () => {
    assert.equal(items(), '');
    const lines = [];
    assert.equal(run([], { git: gitIn(work), baton: null, out: (l) => lines.push(l) }), 0);
    assert.deepEqual(lines, ['done-check: clean']);
  });

  test('an untracked file and a stash each read dirty', () => {
    fs.writeFileSync(path.join(work, 'stray.txt'), 'x');
    assert.match(items(), /uncommitted changes:\n {4}\?\? stray\.txt/);
    fs.writeFileSync(path.join(work, 'base.txt'), 'changed');
    assert.match(items(), /uncommitted changes:\n {4} M base\.txt/, 'the leading space of an unstaged line survives (checker F3)');
    git('checkout', '-q', '--', 'base.txt');
    git('stash', '-u', '-q');
    assert.match(items(), /^stash:/);
    git('stash', 'drop', '-q');
    assert.equal(items(), '');
  });

  test('#3657: a branch deleted on the remote hides its commits from --not --remotes until a prune', () => {
    git('checkout', '-q', '-b', 'feat/merged');
    commit('feature work');
    git('push', '-q', '-u', 'origin', 'feat/merged');
    git('checkout', '-q', 'main');
    // GitHub deletes the head branch after the squash-merge; this checkout keeps origin/feat/merged.
    spawnSync('git', ['-C', path.join(root, 'origin.git'), 'branch', '-q', '-D', 'feat/merged']);
    assert.equal(git('log', '--oneline', '--branches', '--not', '--remotes').trim(), '', 'the old five-command check reads clean');
    assert.equal(items({ fetch: false }), '', 'and so does this check without its prune');
    assert.match(items(), /local branches reach commits that no remote has:\n {4}\w+ feature work/, 'the prune finds them');
    git('branch', '-q', '-D', 'feat/merged');
    assert.equal(items(), '');
  });

  test('an unpushed commit on HEAD reads dirty, and exits 1 with each item listed', () => {
    commit('local only');
    const lines = [];
    assert.equal(run([], { git: gitIn(work), baton: null, out: (l) => lines.push(l) }), 1);
    assert.match(lines.join('\n'), /NOT clean[\s\S]*commits on HEAD that no remote has:\n {4}\w+ local only/);
    git('push', '-q', 'origin', 'main');
  });

  test('an unfinished operation, an extra worktree and a held baton each read dirty', () => {
    const exists = (p) => p.endsWith('MERGE_HEAD');
    assert.match(items({ exists }), /unfinished operation: MERGE_HEAD/);
    git('worktree', 'add', '-q', path.join(root, 'wt'));
    assert.match(items(), /extra worktrees:/);
    git('worktree', 'remove', path.join(root, 'wt'));
    git('branch', '-q', '-D', 'wt');
    assert.match(items({ baton: () => ({ held: true, branch: 'chore/x', pr: 12 }) }), /baton: you still hold chore\/x \(PR #12\)/);
    assert.equal(items({ baton: () => ({ held: false }) }), '');
  });

  test('the real baton read: no session id is "could not check", never clean (checker F4)', () => {
    const lines = [];
    assert.equal(run(['--no-fetch'], { git: gitIn(work), env: {}, out: (l) => lines.push(l) }), 3);
    assert.match(lines.join('\n'), /no session id/);
    const ok = [];
    assert.equal(run(['--no-fetch'], { git: gitIn(work), env: { LATTICE_SESSION: 'session_X1' }, out: (l) => ok.push(l) }), 0, 'on main, with an id: no baton to hold');
  });

  test('a shallow clone with "unpushed" commits says so and how to fix a stale main (2026-11-30)', () => {
    const fake = (args) => {
      if (args[0] === 'rev-parse' && args[1] === '--is-shallow-repository') return { status: 0, stdout: 'true\n' };
      if (args[0] === 'log' && args.includes('--branches')) return { status: 0, stdout: '77bcad9 an old main commit\n' };
      return gitIn(work)(args);
    };
    assert.match(items({ git: fake, fetch: false }), /this clone is shallow[\s\S]*git branch -f main origin\/main/);
    assert.doesNotMatch(items({ fetch: false }), /shallow/, 'a full clone with nothing unpushed says nothing');
  });

  test('a git failure is "could not check" (exit 3), never clean', () => {
    const lines = [];
    const broken = (args) => (args[0] === 'stash' ? { status: 128, stdout: '', stderr: 'fatal: boom' } : gitIn(work)(args));
    assert.equal(run(['--no-fetch'], { git: broken, baton: null, out: (l) => lines.push(l) }), 3);
    assert.match(lines.join('\n'), /could not check: git stash list failed: fatal: boom/);
  });
});
