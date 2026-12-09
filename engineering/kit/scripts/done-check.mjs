#!/usr/bin/env node
// done-check: is anything left only on this machine? Run before ending or archiving a session.
//
//   node done-check.mjs [--no-fetch]
//
// Exit 0 when nothing is left; exit 1 and list each leftover otherwise.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { git, parseArgs, repoRoot } from './lib.mjs';

/** Every leftover in the repository at `root`, as plain sentences. */
export function leftovers(root) {
  const out = [];
  const status = git(['status', '--porcelain'], root);
  if (status) out.push(`uncommitted changes:\n${status.split('\n').map((l) => `    ${l}`).join('\n')}`);
  const gitDir = path.resolve(root, git(['rev-parse', '--git-dir'], root));
  for (const [marker, what] of [['MERGE_HEAD', 'a merge'], ['rebase-merge', 'a rebase'], ['rebase-apply', 'a rebase or am'], ['CHERRY_PICK_HEAD', 'a cherry-pick'], ['REVERT_HEAD', 'a revert']]) {
    if (fs.existsSync(path.join(gitDir, marker))) out.push(`${what} is in progress`);
  }
  const stash = git(['stash', 'list'], root);
  if (stash) out.push(`stashed work (${stash.split('\n').length} entries)`);
  const branches = git(['for-each-ref', '--format=%(refname:short)|%(upstream:short)|%(upstream:track)', 'refs/heads'], root);
  for (const line of branches.split('\n').filter(Boolean)) {
    const [name, upstream, track] = line.split('|');
    if (!upstream) {
      // A branch with no upstream holds work only if it has commits no remote branch has.
      const unique = git(['rev-list', '--count', name, '--not', '--remotes'], root);
      if (unique !== '0') out.push(`branch ${name} has ${unique} commit(s) on no remote`);
    } else if (/gone/.test(track)) {
      const unique = git(['rev-list', '--count', name, '--not', '--remotes'], root);
      if (unique !== '0') out.push(`branch ${name}: its upstream is gone and ${unique} commit(s) are on no remote`);
    } else if (/ahead/.test(track)) out.push(`branch ${name} is ${track.replace(/[[\]]/g, '')} of ${upstream}: push it`);
  }
  const worktrees = git(['worktree', 'list', '--porcelain'], root).split('\n').filter((l) => l.startsWith('worktree ')).length;
  if (worktrees > 1) out.push(`${worktrees - 1} extra worktree(s): finish or remove them`);
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = repoRoot();
  if (!args['no-fetch']) git(['fetch', '--prune', '--quiet'], root, { allowFail: true });
  const found = leftovers(root);
  if (!found.length) {
    console.log('done-check: clean. Nothing is left only on this machine.');
    return;
  }
  console.log('done-check: NOT clean');
  for (const f of found) console.log(`  - ${f}`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`done-check: could not check (${err.message})`);
    process.exit(2);
  }
}
