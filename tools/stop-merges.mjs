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
 * A full stop (no PR named) also creates the repository label `merges-stopped` (STOP_LABEL); the nightly
 * golden bless does not arm itself while it exists (owner, 2026-12-06, option A). A label, not an Actions
 * variable: a session's proxy refuses `actions/*` (card grader, 2026-12-06). `--clear` deletes it: the
 * command center runs that on the owner's next merge word. When the label cannot be written, the PR lines
 * still print and the last line says the bless is NOT held.
 *
 * Usage:  node tools/stop-merges.mjs [N…] [--repo owner/name] [--dry-run]
 *         node tools/stop-merges.mjs --clear [--repo owner/name]
 * Exit codes: 0 done · 3 GitHub could not be read or written · 64 bad arguments.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createReader } from './gh-pr-reader.mjs';

const execFileP = promisify(execFile);
export const DEFAULT_REPO = 'Laticent/lattice';
/** The label whose presence holds the nightly golden bless (.github/workflows/golden-bless.yml reads it). */
export const STOP_LABEL = 'merges-stopped';

/** { prs, repo, dryRun, clear } from argv, or throws. PURE. */
export function parseArgs(argv) {
  const prs = [];
  let repo = DEFAULT_REPO;
  let dryRun = false;
  let clear = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') dryRun = true;
    else if (a === '--clear') clear = true;
    else if (a === '--repo' && /^[\w.-]+\/[\w.-]+$/.test(argv[i + 1] || '')) repo = argv[++i];
    else if (/^#?\d+$/.test(a)) prs.push(Number(a.replace('#', '')));
    else throw new Error(`unexpected argument "${a}"; usage: node tools/stop-merges.mjs [N…] [--dry-run] [--repo <owner/name>] | --clear`);
  }
  if (clear && prs.length) throw new Error('--clear takes no PR numbers');
  return { prs: [...new Set(prs)], repo, dryRun, clear };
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
 * Act on every PR. `io` = { get, pages, del, draft, setStop, clearStop }, so a test drives it with stubs.
 * Returns one line per PR touched. A PR whose GitHub call fails gets a FAILED line and the stop goes on to
 * the rest and still holds the bless (card grader on 1266762); the returned array's `failed` is how many.
 */
export async function stopAll({ prs, repo, dryRun, clear }, io) {
  if (clear) {
    if (dryRun) return [`label ${STOP_LABEL} would be deleted: the nightly golden bless would arm itself again`];
    const failed = await tryHold(() => io.clearStop(repo));
    return [failed ? `label ${STOP_LABEL} could NOT be deleted (${failed}); delete it in the repository's labels, or the bless stays held` : `label ${STOP_LABEL} deleted: the nightly golden bless arms itself again`];
  }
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
  // A full stop holds the nightly golden bless too.
  if (!prs.length) {
    const failed = dryRun ? '' : await tryHold(() => io.setStop(repo));
    lines.push(
      failed
        ? `label ${STOP_LABEL} could NOT be created (${failed}): the nightly golden bless is NOT held; ask the owner to add the label`
        : `label ${STOP_LABEL} ${dryRun ? 'would be ' : ''}created: the nightly golden bless will not arm itself until \`node tools/stop-merges.mjs --clear\``,
    );
  }
  lines.push('A PR the queue is already building may still land; if one does, `revert #N`.');
  Object.defineProperty(lines, 'failed', { value: failed });
  return lines;
}

const firstLine = (err) => (err?.stderr || err?.message || 'failed').toString().trim().split('\n')[0];

/** Run one hold write; '' when it worked, else the first line of the error, so the PR lines still print. */
async function tryHold(fn) {
  try {
    await fn();
    return '';
  } catch (err) {
    return firstLine(err);
  }
}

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
  const setStop = async (repo) => {
    try {
      await execFileP('gh', ['api', '-X', 'POST', `repos/${repo}/labels`, '-f', `name=${STOP_LABEL}`, '-f', 'color=b60205', '-f', 'description=The owner stopped merges; the nightly golden bless holds']);
    } catch (err) {
      // 422 already_exists: the hold is already on.
      if (!/422|already_exists/i.test(String(err.stderr || err.message))) throw err;
    }
  };
  const clearStop = async (repo) => {
    try {
      await execFileP('gh', ['api', '-X', 'DELETE', `repos/${repo}/labels/${STOP_LABEL}`]);
    } catch (err) {
      if (!/404|Not Found/i.test(String(err.stderr || err.message))) throw err;
    }
  };
  const io = { get: reader.get, pages: reader.pages, del: write('DELETE'), draft: write('POST'), setStop, clearStop };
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
