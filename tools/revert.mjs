#!/usr/bin/env node
/**
 * revert — undo a merged PR in one step: the owner types `revert #N` (owner, 2026-12-06, Workflow 1.0:
 * "easy rollback").
 *
 *   1. reads #N from GitHub: it must be merged into main, and its squash commit must be on origin/main;
 *   2. in a temporary worktree on origin/main, runs `git revert` of that commit (a conflict stops here:
 *      #N's session resolves it by hand, and that PR merges on the owner's word like any other);
 *   3. pushes `revert/pr-N` and opens the PR "Revert #N: <title>" (or finds the one already open);
 *   4. with --arm, checks the PR's head is exactly the commit it made, then arms GitHub's auto-merge, so
 *      the merge queue builds and lands it.
 *
 * `--arm` needs `--word <event id>`: the event of the owner's own `revert #N` in this session. Before it
 * does anything, the tool checks that event with the merge gate's `armDecision` (kind 'revert'), loaded
 * from origin/main (owner, 2026-12-06, event 50bf219e: the words are checked where they are recorded, not
 * by scanning command text). Without --arm it only opens the PR.
 *
 * Usage:  node tools/revert.mjs <N> [--arm --word <event id>] [--repo owner/name]
 * Exit codes: 0 done · 2 #N is not a merged PR on main · 3 the revert conflicts · 4 GitHub or git failed
 *             · 5 the owner's word does not cover it · 64 bad arguments.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gateFromMain, sessionRows } from './arm-batch.mjs';

const { resolveRepo } = createRequire(import.meta.url)('./lib/repo-slug.js');

export const DEFAULT_REPO = resolveRepo();

export class RevertError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** { pr, arm, repo, words } from argv, or a RevertError (64). PURE. */
export function parseArgs(argv) {
  let pr = null;
  let arm = false;
  let repo = DEFAULT_REPO;
  const words = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--arm') arm = true;
    else if (a === '--word') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new RevertError('--word needs the event id of the owner\'s "revert #N"', 64);
      words.push(argv[++i]);
    }
    else if (a === '--repo' && /^[\w.-]+\/[\w.-]+$/.test(argv[i + 1] || '')) repo = argv[++i];
    else if (/^#?\d+$/.test(a) && pr === null) pr = Number(a.replace('#', ''));
    else throw new RevertError(`unexpected argument "${a}"; usage: node tools/revert.mjs <N> [--arm]`, 64);
  }
  if (pr === null) throw new RevertError('name the PR to revert: node tools/revert.mjs <N> [--arm]', 64);
  if (arm && !words.length) throw new RevertError('--arm needs --word <event id>: the event of the owner\'s "revert #N" in this session', 64);
  return { pr, arm, repo, words };
}

/** Why #N cannot be reverted from what GitHub says about it, or ''. PURE. */
export function refusal(pull) {
  if (!pull?.merged_at) return `#${pull?.number} is not merged`;
  if (pull.base?.ref !== 'main') return `#${pull.number} merged into ${pull.base?.ref}, not main`;
  if (!/^[0-9a-f]{40}$/.test(pull.merge_commit_sha || '')) return `#${pull.number} has no merge commit`;
  return '';
}

export const branchFor = (pr) => `revert/pr-${pr}`;

/** The revert PR's title and body. PURE. */
export function prText(pull) {
  const title = `Revert #${pull.number}: ${pull.title}`.slice(0, 250);
  const body = [
    `Reverts #${pull.number} (squash commit \`${pull.merge_commit_sha.slice(0, 9)}\`), on the owner's \`revert #${pull.number}\`.`,
    '',
    `Made by \`tools/revert.mjs\`: one \`git revert\` of that commit on \`origin/main\`, nothing else. If #${pull.number} carried an unreleased changeset, the revert removes it with the rest of the change.`,
    '',
    '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
  ].join('\n');
  return { title, body };
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26, ...opts });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || r.error?.message || '').trim() };
}

function gh(args, what) {
  const r = run('gh', ['api', ...args]);
  if (!r.ok) throw new RevertError(`GitHub refused ${what}: ${r.err.split('\n')[0]}`, 4);
  return r.out ? JSON.parse(r.out) : null;
}

function git(args, what, cwd) {
  const r = run('git', args, { cwd });
  if (!r.ok) throw new RevertError(`git could not ${what}: ${r.err.split('\n').slice(-1)[0]}`, 4);
  return r.out;
}

/**
 * Push `sha` to `branch` from the repository root, where the push hooks find their tools (a bare
 * worktree has no node_modules). Up to 4 retries on a network error, backing off 2, 4, 8, 16 s.
 */
function push(root, sha, branch) {
  for (let i = 0; ; i++) {
    const r = run('git', ['push', 'origin', `${sha}:refs/heads/${branch}`], { cwd: root });
    if (r.ok) return;
    const network = /could not resolve|timed out|connection|reset|RPC failed|early EOF|unable to access/i.test(r.err);
    if (i === 4 || !network) throw new RevertError(`git could not push ${branch}: ${r.err.split('\n').slice(-1)[0]}`, 4);
    spawnSync('sleep', [String(2 ** (i + 1))]);
  }
}

/**
 * Make the revert commit in a temporary worktree on `base` (origin/main by default). Returns { dir, head };
 * the caller removes `dir`. Throws a RevertError (3) on a conflict, and removes the worktree itself then.
 */
export function revertCommit(root, sha, pr = 'N', base = 'origin/main', commit = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'revert-'));
  try {
    git(['worktree', 'add', '--detach', dir, base], 'make a worktree', root);
    const r = run('git', ['revert', ...(commit ? ['--no-edit'] : ['--no-commit']), sha], { cwd: dir });
    if (!r.ok) {
      run('git', ['revert', '--abort'], { cwd: dir });
      throw new RevertError(`the revert of #${pr} (${sha.slice(0, 9)}) conflicts with main; #${pr}'s session resolves it by hand`, 3);
    }
    return { dir, head: git(['rev-parse', 'HEAD'], 'read the revert commit', dir) };
  } catch (err) {
    run('git', ['worktree', 'remove', '--force', dir], { cwd: root });
    throw err;
  }
}

/**
 * Why `head` is not exactly the revert of `sha`, or ''. It must be one commit whose parent is on origin/main,
 * and its tree must equal what `git revert` of `sha` gives on that parent. So a branch or PR this tool left
 * behind is reused only when it holds that revert and nothing else (red team, 2026-12-06).
 */
export function notTheRevert(root, head, sha, pr) {
  const parents = git(['rev-list', '--parents', '-n', '1', head], 'read the branch head', root).split(' ').slice(1);
  if (parents.length !== 1) return `revert/pr-${pr} is not one plain commit`;
  if (!run('git', ['merge-base', '--is-ancestor', parents[0], 'origin/main'], { cwd: root }).ok) return `revert/pr-${pr} is not built on main`;
  let made;
  try {
    made = revertCommit(root, sha, pr, parents[0], false);
    const want = git(['write-tree'], 'write the expected tree', made.dir);
    const got = git(['rev-parse', `${head}^{tree}`], 'read the branch tree', root);
    return want === got ? '' : `revert/pr-${pr} holds something other than the revert of #${pr}`;
  } catch (err) {
    if (err instanceof RevertError && err.code === 3) return `revert/pr-${pr} cannot be checked: the revert conflicts on its base`;
    throw err;
  } finally {
    if (made) run('git', ['worktree', 'remove', '--force', made.dir], { cwd: root });
  }
}

export function main(argv = process.argv.slice(2), root = process.cwd()) {
  const { pr, arm, repo } = parseArgs(argv);
  const pull = gh([`repos/${repo}/pulls/${pr}`], `the read of #${pr}`);
  const why = refusal(pull);
  if (why) throw new RevertError(why, 2);
  const sha = pull.merge_commit_sha;
  // Named destination, so origin/main moves in a clone whose refspec covers only its branch (#3957).
  git(['fetch', '-q', 'origin', '+refs/heads/main:refs/remotes/origin/main'], 'fetch main', root);
  if (!run('git', ['merge-base', '--is-ancestor', sha, 'origin/main'], { cwd: root }).ok) {
    throw new RevertError(`#${pr}'s commit ${sha.slice(0, 9)} is not on origin/main`, 2);
  }
  // A squash merge is one commit with one parent; a merge or rebase merge would be reverted only in part.
  if (git(['rev-list', '--parents', '-n', '1', sha], 'read the merge commit', root).split(' ').length !== 2) {
    throw new RevertError(`#${pr} was not squash-merged, so one revert would not undo all of it; revert it by hand`, 2);
  }
  const branch = branchFor(pr);
  const open = gh([`repos/${repo}/pulls?state=open&head=${repo.split('/')[0]}:${branch}`], 'the list of open PRs');
  let number;
  let head;
  const remote = run('git', ['ls-remote', 'origin', `refs/heads/${branch}`], { cwd: root }).out.split(/\s/)[0];
  if (open?.length || remote) {
    // A branch or PR left by an earlier run: reuse it only when it is exactly the revert.
    head = open?.length ? open[0].head.sha : remote;
    git(['fetch', '-q', 'origin', head], `fetch ${branch}`, root);
    const bad = notTheRevert(root, head, sha, pr);
    if (bad) throw new RevertError(`${bad}; close it and delete the branch, then ask again`, 4);
  } else {
    const made = revertCommit(root, sha, pr);
    try {
      head = made.head;
      push(root, head, branch);
    } finally {
      run('git', ['worktree', 'remove', '--force', made.dir], { cwd: root });
    }
  }
  if (open?.length) number = open[0].number;
  else {
    const { title, body } = prText(pull);
    number = gh(['-X', 'POST', `repos/${repo}/pulls`, '-f', `title=${title}`, '-f', `head=${branch}`, '-f', 'base=main', '-f', `body=${body}`], 'the new PR').number;
  }
  if (!arm) return `#${pr}: revert PR #${number} is open (not armed)`;
  // The owner's word covers exactly that revert: a PR whose head moved since the check is not armed.
  const now = gh([`repos/${repo}/pulls/${number}`], `the read of #${number}`);
  if (now.head.sha !== head) throw new RevertError(`#${number}'s head moved after it was checked; ask the owner again`, 4);
  if (now.base?.ref !== 'main') throw new RevertError(`#${number} is not based on main`, 4);
  if (Number(now.commits) !== 1) throw new RevertError(`#${number} holds ${now.commits} commits, not the one revert commit; ask the owner again`, 4);
  gh(['-X', 'PUT', `repos/${repo}/pulls/${number}/ccr/auto_merge`, '-f', 'merge_method=squash'], `the arm of #${number}`);
  return `#${pr}: revert PR #${number} is armed; the merge queue lands it`;
}

const isMain = (() => {
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1] || '');
  } catch {
    return false;
  }
})();
/** Refuses (RevertError 5) unless the owner's `revert #N` covers an --arm run; checked before anything is opened. */
export async function checkWord(argv, { gate, rows } = {}) {
  const { pr, arm, repo, words } = parseArgs(argv);
  if (!arm) return;
  const g = gate || (await gateFromMain());
  const why = g.armDecision({ rows: rows === undefined ? sessionRows() : rows, repo, pr, words, kind: 'revert' });
  if (why) throw new RevertError(why, 5);
}

if (isMain) {
  try {
    await checkWord(process.argv.slice(2));
    console.log(main());
  } catch (err) {
    console.error(`revert: ${err.message}`);
    process.exit(err instanceof RevertError ? err.code : 4);
  }
}
