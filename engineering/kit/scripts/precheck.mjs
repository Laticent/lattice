#!/usr/bin/env node
// precheck: does this branch actually conflict with the base? Rebase only if it does.
// Uses `git merge-tree --write-tree` (git 2.38+): no checkout, no working-tree changes.
//
//   node precheck.mjs [--base origin/main] [--no-fetch]
//
// Exit 0: merges cleanly, do NOT rebase. Exit 1: conflicts, listed. Exit 2: could not tell.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { baseRef, git, parseArgs, readProject, repoRoot } from './lib.mjs';

/**
 * Pure: read `merge-tree --write-tree --name-only` output and its exit status into a verdict. On a
 * conflict the output is the tree id, then one conflicted path per line, then a blank line, then the
 * messages. The paths come from that block, never from the messages, whose wording varies by kind.
 */
export function verdict(status, stdout) {
  if (status === 0) return { clean: true, conflicts: [] };
  const lines = (stdout || '').split('\n');
  const end = lines.indexOf('', 1);
  const conflicts = [...new Set(lines.slice(1, end === -1 ? undefined : end).filter(Boolean))];
  return { clean: false, conflicts };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = repoRoot();
  const base = baseRef(args, readProject(root));
  if (!args['no-fetch'] && base.startsWith('origin/')) git(['fetch', '--quiet', 'origin', base.slice('origin/'.length)], root);
  const r = spawnSync('git', ['merge-tree', '--write-tree', '--name-only', '--messages', base, 'HEAD'], { cwd: root, encoding: 'utf8' });
  // merge-tree exits 1 for conflicts and >1 (or with no CONFLICT line) when it could not merge at all.
  if (r.status !== 0 && !(r.status === 1 && /CONFLICT/.test(r.stdout))) throw new Error((r.stderr || r.stdout || 'merge-tree failed').trim());
  const v = verdict(r.status, r.stdout);
  if (v.clean) {
    console.log(`clean: merges into ${base} without conflict. Do not rebase on drift.`);
    return;
  }
  console.log(`CONFLICT with ${base}: merge or rebase now.`);
  for (const f of v.conflicts) console.log(`  ${f}`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`precheck: could not tell (${err.message})`);
    process.exit(2);
  }
}
