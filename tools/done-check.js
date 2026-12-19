#!/usr/bin/env node
/**
 * The worker's `done` check: is anything left only in this sandbox? (engineering/workflow/fleet.md §Desks,
 * "Pinned desks, self-archiving workers" and "Auto-archive" check 4.)
 *
 * A worker sends `done` with this output, then archives itself only if it reads `clean`. It checks
 * what the cloud harness checks before it reports `external_metadata.unpushed_work` (read from the
 * CLI, 2026-11-29: uncommitted changes, an unfinished operation, unpushed commits, a stash, and local
 * branches that reach commits no remote has), plus two the harness does not: an extra worktree, and a
 * baton this session still holds on the CURRENT branch's open PR (§Relay rule 7, "Every stop
 * releases"). A baton on another branch is the command center's `batonsHeld` check in archiveVerdict.
 *
 * Why it exists (#3657's self-archive, 2026-11-29): that worker's five git commands read clean, and
 * get_session still showed `unpushed_work: true`. The harness reports the flag only when its value
 * changes, after the session's turn, so a session that archives itself mid-turn leaves the last value
 * it reported. And `git log --branches --not --remotes` trusts the local `origin/*` refs: a branch
 * GitHub deleted after the merge still hides its commits until a prune. So this runs
 * `git remote prune origin` first, and the worker archives itself only when this reads clean AND its own get_session
 * reads `unpushed_work: false` (archiveVerdict's rule); otherwise it sends `done` and ends its turn,
 * and the command center archives it once the flag catches up.
 *
 * Usage: npm run done-check [-- --no-fetch]
 * Exit: 0 clean · 1 something is left (each item prints) · 3 could not check.
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/** Files git leaves while an operation is half done (the harness's `unfinished_operation`). */
const UNFINISHED = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'REBASE_HEAD', 'rebase-merge', 'rebase-apply', 'BISECT_LOG'];

const realGit = (args) => spawnSync('git', args, { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });

/**
 * Read every signal. `git` and `exists` are injected so tests run on a throwaway repo.
 * @returns {{items: string[], errors: string[]}}
 */
function check({ git = realGit, fetch = true, exists = fs.existsSync, baton = null } = {}) {
  const items = [];
  const errors = [];
  const read = (args) => {
    const r = git(args);
    if (r.status !== 0) {
      errors.push(`git ${args.join(' ')} failed: ${(r.stderr || '').trim().split('\n').pop()}`);
      return null;
    }
    // Trailing whitespace only: `git status --porcelain` starts a line with a space (" M" is unstaged).
    return r.stdout.replace(/\s+$/, '');
  };
  // Drop `origin/*` refs for branches the remote deleted (one ls-remote, no objects). A full
  // `git fetch --prune` of this repo outlived its 120 s limit in a live run (2026-11-30), so the check
  // could never read clean.
  if (fetch) read(['remote', 'prune', 'origin']);
  const gitDir = read(['rev-parse', '--absolute-git-dir']);
  if (gitDir) for (const f of UNFINISHED) if (exists(path.join(gitDir, f))) items.push(`unfinished operation: ${f} (finish or abort it)`);
  const status = read(['status', '--porcelain']);
  if (status) items.push(`uncommitted changes:\n${indent(status)}`);
  const stash = read(['stash', 'list']);
  if (stash) items.push(`stash:\n${indent(stash)}`);
  const head = read(['log', '--oneline', 'HEAD', '--not', '--remotes']);
  if (head) items.push(`commits on HEAD that no remote has:\n${indent(head)}`);
  const branches = read(['log', '--oneline', '--branches', '--not', '--remotes']);
  if (branches && branches !== head) items.push(`local branches reach commits that no remote has:\n${indent(branches)}`);
  // A shallow clone cannot prove an old commit is on the remote: a stale local `main` past the
  // shallow boundary reads as unpushed, to this check and to the harness's flag (this session's
  // sandbox, 2026-11-30: `main` "ahead 50" of a 56-commit origin/main).
  if ((head || branches) && read(['rev-parse', '--is-shallow-repository']) === 'true') {
    items.push('this clone is shallow: a stale local branch can read as unpushed. If it only trails its remote (git branch -vv), move it there: git branch -f main origin/main');
  }
  const worktrees = read(['worktree', 'list']);
  if (worktrees && worktrees.split('\n').length > 1) items.push(`extra worktrees:\n${indent(worktrees)}`);
  if (baton) {
    const b = baton();
    if (b.error) errors.push(b.error);
    else if (b.held) items.push(`baton: you still hold ${b.branch} (PR #${b.pr}): npm run baton -- release`);
  }
  return { items, errors };
}

const indent = (text) => text.split('\n').map((l) => `    ${l}`).join('\n');

/** Does this session still hold the baton of the current branch's open PR? */
function batonHeld({ git = realGit, env = process.env } = {}) {
  const relay = require('./relay-core');
  const branch = (git(['branch', '--show-current']).stdout || '').trim();
  const me = relay.sessionId(env);
  if (!me) return { error: 'no session id (LATTICE_SESSION or CLAUDE_CODE_REMOTE_SESSION_ID), so the baton cannot be read' };
  if (!branch || branch === 'main') return { held: false };
  // A branch GitHub deleted after its merge holds no baton; its commits, if any, show as unpushed above.
  if (git(['rev-parse', '--verify', '--quiet', `origin/${branch}`]).status !== 0) return { held: false };
  try {
    const { open, pr, verdict } = relay.readBaton({ branch, me, fetch: false });
    return { held: Boolean(open && verdict.state === 'yours'), branch, pr };
  } catch (e) {
    return { error: `baton for ${branch}: ${e.message}` };
  }
}

function run(argv, { out = console.log, ...deps } = {}) {
  const fetch = !argv.includes('--no-fetch');
  const { items, errors } = check({ fetch, baton: () => batonHeld(deps), ...deps });
  for (const e of errors) out(`done-check: could not check: ${e}`);
  if (errors.length) return 3;
  if (!items.length) {
    out('done-check: clean');
    return 0;
  }
  out(`done-check: NOT clean (${items.length}):`);
  for (const i of items) out(`  - ${i}`);
  return 1;
}

module.exports = { check, run, batonHeld, UNFINISHED };

if (require.main === module) process.exit(run(process.argv.slice(2)));
