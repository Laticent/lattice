#!/usr/bin/env node
/**
 * The weekly ci-images prune: drop the image folders of PRs that are no longer open.
 *
 * golden-diff (ci.yml) pushes each PR's before/after montages to `pr-<N>/<sha>/` in the public
 * Laticent/ci-images repository, so a PR comment can show them inline. Once a PR merges or closes,
 * nobody opens those images again. This lists the `pr-<N>` folders in a clone of ci-images, reads
 * the open PRs of the source repository, and deletes every folder whose PR is not open.
 * .github/workflows/ci-images-prune.yml runs it, then squashes the clone into one new root commit
 * and lease-pushes it, so the repository does not grow without bound.
 *
 * Fail safe: if the open-PR list cannot be read, it deletes nothing and exits 1. Each folder the list
 * marks for dropping is confirmed closed with its own read first (a PR can slide between list pages while
 * the list is walked); one that reads open, or cannot be read, is kept. A folder name that is not
 * `pr-<N>` is left alone.
 *
 *   node tools/ci-images-prune.mjs --dir <ci-images clone> --repo <owner/name> [--dry-run]
 *
 * `--repo` is the repository whose PRs the folders belong to (Laticent/lattice). `gh` reads it with
 * `$PR_READ_TOKEN` when set (the workflow's GITHUB_TOKEN; the App token covers only ci-images),
 * else with gh's own login. Contract: engineering/workflow/automation.md §CI images.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createReader } from './gh-pr-reader.mjs';

const FOLDER = /^pr-(\d+)$/;

/**
 * PURE. Split folder names into those to keep and those to drop. `open` is a Set of open PR numbers.
 * Only `pr-<N>` folders whose N is not open are dropped; anything else is kept.
 */
export function planPrune(names, open) {
  const keep = [];
  const drop = [];
  for (const name of [...names].sort()) {
    const m = FOLDER.exec(name);
    if (m && !open.has(Number(m[1]))) drop.push(name);
    else keep.push(name);
  }
  return { keep, drop };
}

/** The top-level folders of a ci-images clone, `.git` excluded. */
export function listFolders(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== '.git')
    .map((e) => e.name);
}

function ghExec() {
  const base = promisify(execFile);
  const token = process.env.PR_READ_TOKEN;
  return (cmd, args, opts) => base(cmd, args, token ? { ...opts, env: { ...process.env, GH_TOKEN: token } } : opts);
}

/** The open PR numbers of `repo`, every page. Throws when a page cannot be read. */
export async function openNumbers(repo, { exec } = {}) {
  const { prs } = await createReader({ exec: exec || ghExec() }).openPrs(repo);
  return new Set(prs.map((p) => p.number));
}

/** True only when PR `n` of `repo` reads `closed` (merged PRs read closed too). Unreadable is false. */
export async function isClosed(repo, n, { exec } = {}) {
  try {
    const pr = await createReader({ exec: exec || ghExec() }).get(`repos/${repo}/pulls/${n}`);
    return pr.state === 'closed';
  } catch {
    return false;
  }
}

function parseArgs(argv) {
  const args = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dir') args.dir = argv[++i];
    else if (a === '--repo') args.repo = argv[++i];
    else if (a === '--dry-run') args.dryRun = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!args.dir || !args.repo) throw new Error('usage: node tools/ci-images-prune.mjs --dir <clone> --repo <owner/name> [--dry-run]');
  return args;
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const { dir, repo, dryRun } = parseArgs(argv);
  const open = await (deps.openNumbers || openNumbers)(repo);
  const plan = planPrune(listFolders(dir), open);
  const closed = deps.isClosed || isClosed;
  const keep = [...plan.keep];
  const drop = [];
  for (const name of plan.drop) {
    if (await closed(repo, Number(name.slice(3)))) drop.push(name);
    else keep.push(name);
  }
  for (const name of drop) {
    if (!dryRun) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  }
  const verb = dryRun ? 'would drop' : 'dropped';
  console.log(`${repo}: ${open.size} open PRs; ${verb} ${drop.length} folders, kept ${keep.length}`);
  if (drop.length) console.log(`${verb}: ${drop.join(' ')}`);
  return { keep, drop };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => {
    console.error(`ci-images-prune: ${err.message}`);
    process.exit(1);
  });
}
