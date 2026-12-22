#!/usr/bin/env node
// A pull request may not add or change a committed PDF. Run by the `lint` job in ci.yml.
//
// Golden PDFs have one writer: the nightly bless bot (.github/workflows/golden-bless.yml),
// which re-renders what drifted on `main` and commits it on `chore/golden-bless`. A PR shows
// its visual change through golden-diff's rendered before/after instead of committed bytes.
// PDFs were in 11 of 19 real merge conflicts in the week to 2026-10-06, and this is the
// change that takes them off the conflict path
// (engineering/decisions/2026-10-06-goldens-bot-blessed.md §2.3, owner decision 2026-10-07).
//
// What counts: a PDF the PR adds, modifies, copies or renames with any change. DELETING one is allowed,
// so a PR that removes a deck can remove its PDF too. So is a byte-identical rename: a rename
// whose old and new blob ids are equal (git's `R100` score alone does not prove it, since chunks
// moved inside a file still score 100). Moving a folder moves no pixels and writes no new bytes
// (the owner's call, 2026-12-22, #4403, when the vocabulary rename moved 137 goldens).
// branch is `chore/golden-bless` IN THIS REPOSITORY (a fork can name a branch anything).
// So are the families the bless never writes, which a person still commits by hand: the
// rows of PDF_OWNERSHIP (tools/check-ownership.js) flagged `prCommitted` — decision-record
// evidence, the Marp kit sample, the chart-theme gallery.
//
// It runs on pull_request only. Auto-merge needs the PR's own run green, so a PR pushed
// after this check landed cannot enter the queue with a PDF. A PR whose last run is OLDER
// than the check keeps its green result and is not re-checked in the queue (the red team
// counted 8 such open PRs on 2026-10-08); running it on merge_group too is the owner's call.
// GitHub checks out its test merge commit, whose first parent is the base, so the diff is
// HEAD^1..HEAD and the job's checkout needs fetch-depth: 2.
//
// Usage: node tools/check-no-pdf-in-pr.mjs [--base <ref>]   (default HEAD^1)

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const { PDF_OWNERSHIP } = createRequire(import.meta.url)('./check-ownership.js');
/** True for a PDF the bless never writes, so a pull request still commits it. */
export const prCommitted = (f) => PDF_OWNERSHIP.some((r) => r.prCommitted && r.test(f));

export const BLESS_BRANCH = 'chore/golden-bless';
/**
 * @param {{ status: string, path: string, same?: boolean }[]} changes  `git diff --raw` rows, PDFs only
 *   (`same`: the old and new blob ids are equal)
 * @param {{ headRef?: string, sameRepo?: boolean }} ctx
 * @returns {{ ok: boolean, exempt: boolean, offending: string[] }}
 */
export function judge(changes, { headRef = '', sameRepo = false } = {}) {
  const exempt = headRef === BLESS_BRANCH && sameRepo;
  const offending = changes.filter((c) => !c.status.startsWith('D') && !(c.status.startsWith('R') && c.same) && !prCommitted(c.path)).map((c) => c.path);
  return { ok: exempt || offending.length === 0, exempt, offending };
}

/**
 * Parse `git diff --raw` output (`:<mode> <mode> <old blob> <new blob> <status>\t<path>[\t<new path>]`);
 * a rename row's new path is the one that counts, and `same` says its bytes did not change.
 */
export function parseRaw(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const [meta, ...paths] = line.split('\t');
    const [, , oldBlob, newBlob, status] = meta.split(' ');
    return { status, path: paths[paths.length - 1], same: oldBlob === newBlob && !/^0+$/.test(oldBlob) };
  });
}

/** Parse `git diff --name-status` output; a rename row's new path is the one that counts. */
export function parseNameStatus(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const cols = line.split('\t');
    return { status: cols[0], path: cols[cols.length - 1] };
  });
}

function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--base');
  const base = i >= 0 ? args[i + 1] : 'HEAD^1';
  const git = (a) => execFileSync('git', a, { encoding: 'utf8' });
  const changes = parseRaw(git(['diff', '--raw', '--abbrev=40', '-M', base, 'HEAD', '--', ':(icase)*.pdf']));
  const r = judge(changes, {
    headRef: process.env.GITHUB_HEAD_REF || '',
    sameRepo: process.env.PR_FROM_SAME_REPO === 'true',
  });
  if (r.exempt) {
    process.stdout.write(`check-no-pdf-in-pr: the nightly bless PR is the one writer of PDFs; ${r.offending.length} allowed.\n`);
    return;
  }
  if (r.ok) {
    process.stdout.write('check-no-pdf-in-pr: no committed PDF added or changed.\n');
    return;
  }
  process.stderr.write(
    `check-no-pdf-in-pr: this PR adds or changes ${r.offending.length} committed PDF(s):\n` +
      r.offending.map((f) => `  ${f}\n`).join('') +
      '\nPull requests do not commit PDFs: the nightly bless bot renders and commits them\n' +
      'after merge, and golden-diff shows your visual change on this PR meanwhile.\n' +
      'Take them out of the PR: for a file main already has, put main\'s copy back with\n' +
      '  git checkout origin/main -- <file>\n' +
      'and for a new or renamed file, untrack it (the file stays on disk) with\n' +
      '  git rm --cached <file>\n' +
      'See engineering/decisions/2026-10-06-goldens-bot-blessed.md.\n',
  );
  process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) main();
