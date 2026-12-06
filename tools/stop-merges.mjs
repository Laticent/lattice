#!/usr/bin/env node
/**
 * stop-merges — make the owner's `stop` reach every PR it covers, queued ones included (owner, 2026-12-06,
 * Workflow 1.0; the red team found the gap).
 *
 * Turning GitHub's auto-merge off (`DELETE …/ccr/auto_merge`) is not enough: GitHub clears `auto_merge` once
 * it queues a PR (measured on #3259; .github/workflows/golden-bless.yml), so a PR waiting behind the
 * queue's build slots looks unarmed and still lands. For each PR named, or every open PR when none is:
 *   1. turn auto-merge off when it is on;
 *   2. when the PR's timeline says it is in the merge queue (its last queue event is
 *      `added_to_merge_queue`), convert it to a draft, which takes it out of the queue
 *      (engineering/workflow/merging.md §Merge queue);
 *   3. print one line per PR it touched, and say plainly that a PR the queue is already BUILDING may still
 *      land (UNVERIFIED that a draft stops a run in flight), so the answer there is `revert #N`.
 * A PR it drafted goes back with `npm run pr:ready -- <N>` and the owner's new word.
 *
 * A stop does not pause the nightly golden bless (owner, 2026-12-06, on #3867's ❓ card: "No, keep it
 * running"): goldens keep blessing every night, and the last line says so.
 *
 * Usage:  node tools/stop-merges.mjs [N…] [--repo owner/name] [--dry-run]
 * Exit codes: 0 done · 3 GitHub could not be read or written · 64 bad arguments.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createReader } from './gh-pr-reader.mjs';

const execFileP = promisify(execFile);
export const DEFAULT_REPO = 'Laticent/lattice';
/** { prs, repo, dryRun } from argv, or throws. PURE. */
export function parseArgs(argv) {
  const prs = [];
  let repo = DEFAULT_REPO;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') dryRun = true;
    else if (a === '--repo' && /^[\w.-]+\/[\w.-]+$/.test(argv[i + 1] || '')) repo = argv[++i];
    else if (/^#?\d+$/.test(a)) prs.push(Number(a.replace('#', '')));
    else throw new Error(`unexpected argument "${a}"; usage: node tools/stop-merges.mjs [N…] [--dry-run] [--repo <owner/name>]`);
  }
  return { prs: [...new Set(prs)], repo, dryRun };
}

/** True when a PR's timeline (oldest first) says it is in the merge queue now. PURE. */
export function inQueue(events) {
  const q = (events || []).filter((e) => e?.event === 'added_to_merge_queue' || e?.event === 'removed_from_merge_queue' || e?.event === 'merged');
  return q.at(-1)?.event === 'added_to_merge_queue';
}

/** What to do for one PR: { disarm, draft } from its state. PURE. */
export function plan(pr, events) {
  if (pr.merged_at || pr.state !== 'open') return { disarm: false, draft: false };
  return { disarm: Boolean(pr.auto_merge), draft: inQueue(events) && !pr.draft };
}

/**
 * Act on every PR. `io` = { get, pages, del, draft }, so a test drives it with stubs. Returns one line per
 * PR touched. A PR whose GitHub call fails gets a FAILED line and the stop goes on to the rest (card grader
 * on 1266762); the returned array's `failed` is how many.
 */
export async function stopAll({ prs, repo, dryRun }, io) {
  const numbers = prs.length ? prs : (await io.pages(`repos/${repo}/pulls?state=open`)).map((p) => p.number);
  const lines = [];
  let failed = 0;
  for (const n of numbers) {
    try {
      const pr = await io.get(`repos/${repo}/pulls/${n}`);
      const events = await io.pages(`repos/${repo}/issues/${n}/timeline`);
      const p = plan(pr, events);
      if (!p.disarm && !p.draft) continue;
      if (!dryRun && p.disarm) await io.del(`repos/${repo}/pulls/${n}/ccr/auto_merge`);
      if (!dryRun && p.draft) await io.draft(`repos/${repo}/pulls/${n}/ccr/convert_to_draft`);
      const did = [p.disarm && 'auto-merge off', p.draft && 'taken out of the queue (now a draft)'].filter(Boolean).join(', ');
      lines.push(`#${n}: ${dryRun ? 'would be ' : ''}${did}`);
    } catch (err) {
      failed++;
      lines.push(`#${n}: FAILED (${firstLine(err)}); it may still be armed or queued: run the stop again for #${n}`);
    }
  }
  if (!lines.length) lines.push('nothing was armed or queued');
  lines.push('A PR the queue is already building may still land; if one does, `revert #N`.');
  if (!prs.length) lines.push('The nightly golden bless keeps running: a stop does not pause it.');
  Object.defineProperty(lines, 'failed', { value: failed });
  return lines;
}

const firstLine = (err) => (err?.stderr || err?.message || 'failed').toString().trim().split('\n')[0];

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`stop-merges: ${err.message}`);
    process.exit(64);
  }
  const reader = createReader();
  const write = (method) => async (endpoint) => {
    await execFileP('gh', ['api', '-X', method, endpoint]);
  };
  const io = { get: reader.get, pages: reader.pages, del: write('DELETE'), draft: write('POST') };
  try {
    const lines = await stopAll(opts, io);
    console.log(lines.join('\n'));
    if (lines.failed) process.exit(3);
  } catch (err) {
    console.error(`stop-merges: GitHub failed: ${(err.stderr || err.message || '').trim().split('\n')[0]}`);
    process.exit(3);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
