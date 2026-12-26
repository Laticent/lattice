#!/usr/bin/env node
/**
 * stop-merges — make the owner's `stop` reach every PR it covers, queued ones included (owner, 2026-12-06,
 * Workflow 1.0; the red team found the gap).
 *
 * Turning GitHub's auto-merge off (`DELETE …/ccr/auto_merge`) is not enough: GitHub clears `auto_merge` once
 * it queues a PR (measured on #3259; .github/workflows/golden-bless.yml), so a PR waiting behind the
 * queue's build slots looks unarmed and still lands. A draft is not enough either: the live test on #3899
 * (2026-12-07) drafted it 7 s after it was queued, and the queue landed it 23 min later. For each PR named,
 * or every open PR when none is:
 *   1. when the PR's timeline says it is in the merge queue (its last queue event is
 *      `added_to_merge_queue`), take it out with GitHub's own `dequeuePullRequest` (GraphQL; owner,
 *      2026-12-07, option A on #3868). Proven live on #3931 (run 47744952894): it took out a PR whose queue
 *      build had started;
 *   2. turn auto-merge off when it is on, and convert a queued PR to a draft as a backup;
 *   3. where GraphQL is refused (a cloud session), hand the dequeue to the Stop merges workflow
 *      (.github/workflows/stop-merges.yml) through REST, and say the PR stays queued until that run ends;
 *   4. print one line per PR it touched, each step's failure on its own.
 * A PR it drafted goes back with `npm run pr:ready -- <N>` and the owner's new word.
 *
 * A stop does not pause the nightly golden bless (owner, 2026-12-06, on #3867's ❓ card: "No, keep it
 * running"): goldens keep blessing every night, and the last line says so.
 *
 * Usage:  node tools/stop-merges.mjs [N…] [--repo owner/name] [--dry-run]
 * Exit codes: 0 done (a PR handed to the workflow is still queued until its run ends) · 3 GitHub could not be
 * read or written, or a refused dequeue had nowhere to go · 64 bad arguments.
 */
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { createReader } from './gh-pr-reader.mjs';

// A sparse CI checkout carries only this file, and it passes --repo or GITHUB_REPOSITORY, so the resolver
// (tools/lib/repo-slug.js) loads only when neither names the repository.
const defaultRepo = () => process.env.GITHUB_REPOSITORY || createRequire(import.meta.url)('./lib/repo-slug.js').resolveRepo();

const execFileP = promisify(execFile);
export const WORKFLOW = 'stop-merges.yml';
export const DEQUEUE = 'mutation($id: ID!) { dequeuePullRequest(input: { id: $id }) { mergeQueueEntry { state } } }';

/** { prs, repo, dryRun } from argv, or throws. PURE. */
export function parseArgs(argv) {
  const prs = [];
  let repo = null;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') dryRun = true;
    else if (a === '--repo' && /^[\w.-]+\/[\w.-]+$/.test(argv[i + 1] || '')) repo = argv[++i];
    else if (/^#?\d+$/.test(a)) prs.push(Number(a.replace('#', '')));
    else throw new Error(`unexpected argument "${a}"; usage: node tools/stop-merges.mjs [N…] [--dry-run] [--repo <owner/name>]`);
  }
  return { prs: [...new Set(prs)], repo: repo ?? defaultRepo(), dryRun };
}

/** True when a PR's timeline (oldest first) says it is in the merge queue now. PURE. */
export function inQueue(events) {
  const q = (events || []).filter((e) => e?.event === 'added_to_merge_queue' || e?.event === 'removed_from_merge_queue' || e?.event === 'merged');
  return q.at(-1)?.event === 'added_to_merge_queue';
}

/** What to do for one PR: { disarm, dequeue, draft } from its state. PURE. */
export function plan(pr, events) {
  if (pr.merged_at || pr.state !== 'open') return { disarm: false, dequeue: false, draft: false };
  const queued = inQueue(events);
  return { disarm: Boolean(pr.auto_merge), dequeue: queued, draft: queued && !pr.draft };
}

/**
 * Act on every PR. `io` = { get, pages, dequeue, disarm, draft, dispatch? } (makeIo), so a test drives it with stubs.
 * `dispatch(prs)` hands dequeues this machine could not make to the Stop merges workflow; it is absent where
 * the stop already runs in that workflow, so a refused dequeue there is a failure. Returns one line per PR
 * touched. A PR whose GitHub call fails gets a FAILED line and the stop goes on to the rest (card grader on
 * 1266762); the returned array's `failed` is how many.
 */
export async function stopAll({ prs, repo, dryRun }, io) {
  const numbers = prs.length ? prs : (await io.pages(`repos/${repo}/pulls?state=open`)).map((p) => p.number);
  const lines = [];
  const handOff = [];
  let failed = 0;
  for (const n of numbers) {
    let pr;
    let p;
    try {
      pr = await io.get(`repos/${repo}/pulls/${n}`);
      p = plan(pr, await io.pages(`repos/${repo}/issues/${n}/timeline`));
    } catch (err) {
      failed++;
      lines.push(`#${n}: FAILED to read (${firstLine(err)}); it may still be armed or queued: run the stop again for #${n}`);
      continue;
    }
    if (!p.disarm && !p.dequeue) continue;
    if (dryRun) {
      lines.push(`#${n}: would be ${[p.dequeue && 'taken out of the queue', p.disarm && 'auto-merge off', p.draft && 'a draft'].filter(Boolean).join(', ')}`);
      continue;
    }
    // Each step on its own: the dequeue first, since it is the one that stops a queued PR; a failed backup
    // step never loses the dequeue or its hand-off (checker on the first cut of option A).
    const did = [];
    const problems = [];
    let refused = '';
    if (p.dequeue) {
      try {
        await io.dequeue(pr.node_id);
        did.push('taken out of the queue');
      } catch (err) {
        refused = firstLine(err);
        handOff.push(n);
      }
    }
    if (p.disarm) {
      try {
        await io.disarm(n);
        did.push('auto-merge off');
      } catch (err) {
        problems.push(`auto-merge still on (${firstLine(err)})`);
      }
    }
    if (p.draft) {
      try {
        await io.draft(n);
        did.push('now a draft');
      } catch (err) {
        problems.push(`not a draft (${firstLine(err)})`);
      }
    }
    if (problems.length) failed++;
    const head = refused ? `STILL QUEUED here (dequeue refused: ${refused})` : '';
    lines.push(`#${n}: ${[head, ...did, ...problems].filter(Boolean).join('; ')}${problems.length ? `: run the stop again for #${n}` : ''}`);
  }
  if (handOff.length) {
    const list = handOff.map((n) => `#${n}`).join(' ');
    const them = handOff.length > 1 ? 'them' : 'it';
    if (!io.dispatch) {
      failed += handOff.length;
      lines.push(`${list}: still in the queue; take ${them} out on the PR page (Remove from queue)`);
    } else {
      try {
        await io.dispatch(handOff);
        lines.push(
          `${list}: handed to the Stop merges workflow, since this machine cannot reach GitHub's GraphQL. ${list} stays queued until its run finishes: https://github.com/${repo}/actions/workflows/${WORKFLOW}`,
        );
      } catch (err) {
        failed += handOff.length;
        lines.push(`${list}: FAILED to start the Stop merges workflow (${firstLine(err)}); take ${them} out on the PR page (Remove from queue)`);
      }
    }
  }
  if (!lines.length) lines.push('nothing was armed or queued');
  if (handOff.length) lines.push('Until the workflow\'s run ends, a handed-off PR may still land; if one does, `revert #N`.');
  if (!prs.length) lines.push('The nightly golden bless keeps running: a stop does not pause it.');
  Object.defineProperty(lines, 'failed', { value: failed });
  return lines;
}

/** The first line of a gh error, cut to 160 characters: a proxy refusal runs to about 900 on one line. */
const firstLine = (err) => {
  const line = (err?.stderr || err?.message || 'failed').toString().trim().split('\n')[0];
  return line.length > 160 ? `${line.slice(0, 159)}…` : line;
};

/** Throws unless GitHub answered the mutation with a result: a second check behind gh's own non-zero exit on errors. */
export function checkDequeue(stdout) {
  const out = JSON.parse(stdout || '{}');
  if (out.errors?.length) throw new Error(out.errors.map((e) => e.message).join('; '));
  if (!out.data?.dequeuePullRequest) throw new Error('GitHub returned no dequeue result');
  return out.data.dequeuePullRequest;
}

/**
 * The real GitHub calls. A cloud session reaches GitHub only through its proxy: REST, with the `…/ccr/…` routes
 * for auto-merge and drafts, and no GraphQL. The Stop merges workflow talks to GitHub itself, where those routes do
 * not exist, so there the disarm and the draft go through `gh pr` (GraphQL), as disarm-on-push.yml does, and a
 * refused dequeue has nowhere further to go (no `dispatch`).
 */
export function makeIo(repo, { actions = process.env.GITHUB_ACTIONS === 'true', exec = execFileP, reader = createReader() } = {}) {
  const gh = (...args) => exec('gh', args);
  const url = (n) => `https://github.com/${repo}/pull/${n}`;
  return {
    get: reader.get,
    pages: reader.pages,
    dequeue: async (id) => {
      const { stdout } = await gh('api', 'graphql', '-f', `query=${DEQUEUE}`, '-f', `id=${id}`);
      checkDequeue(stdout);
    },
    disarm: actions ? (n) => gh('pr', 'merge', '--disable-auto', url(n)) : (n) => gh('api', '-X', 'DELETE', `repos/${repo}/pulls/${n}/ccr/auto_merge`),
    draft: actions ? (n) => gh('pr', 'ready', '--undo', url(n)) : (n) => gh('api', '-X', 'POST', `repos/${repo}/pulls/${n}/ccr/convert_to_draft`),
    dispatch: actions
      ? undefined
      : (prs) => gh('api', '-X', 'POST', `repos/${repo}/actions/workflows/${WORKFLOW}/dispatches`, '-f', 'ref=main', '-f', `inputs[prs]=${prs.join(' ')}`),
  };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`stop-merges: ${err.message}`);
    process.exit(64);
  }
  try {
    const lines = await stopAll(opts, makeIo(opts.repo));
    console.log(lines.join('\n'));
    if (lines.failed) process.exit(3);
  } catch (err) {
    console.error(`stop-merges: GitHub failed: ${(err.stderr || err.message || '').trim().split('\n')[0]}`);
    process.exit(3);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
