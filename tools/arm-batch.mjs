#!/usr/bin/env node
/**
 * `node tools/arm-batch.mjs <N…>`: the one way to arm an approved batch of PRs. It reads GitHub
 * fresh (every open PR, which are armed or in the merge queue, each PR's files and each batch PR's
 * `waits on:` line), orders the batch so PRs that share a file land one after another, and prints
 * which PRs to arm now (with each head) and which to hold and why. The rule is in
 * tools/arm-batch-core.mjs.
 *
 *   node tools/arm-batch.mjs 3716 3719 3721     the plan, as text
 *   node tools/arm-batch.mjs … --json           the plan, as JSON
 *   node tools/arm-batch.mjs 3716 3719 --arm    the plan, then arm each "arm now" PR (squash)
 *   flags: --repo owner/name
 *
 * The merge gate (.claude/hooks/owner-merge-gate.mjs) lets `--arm` run only when the owner said
 * "merge #N" for every PR named, at the head the PR has now. Each arm re-reads the head first and
 * skips a PR that moved since the plan read it.
 *
 * Re-run it when a PR lands (`#N merged`, or the command center's check-in): a held PR arms once
 * the PR ahead of it has merged.
 *
 * Exit: 0 printed (and armed) · 2 bad arguments · 3 gh failed (nothing printed as a result) · 4 an arm
 * failed or was skipped (the report says which).
 * Contract: engineering/workflow/merging.md §Merging.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { formatPlan, LIVING_MARKER, landBlock, planArming, waitsOn } from './arm-batch-core.mjs';
import { createReader, pool } from './gh-pr-reader.mjs';
import { inQueue, makeIo, stopAll } from './stop-merges.mjs';

const CONCURRENCY = 6;
const execFileP = promisify(execFile);

/**
 * Why an armed PR that is not queued cannot land, or '' (arm-batch-core.mjs `landBlock`): its
 * mergeable state from `pulls/{n}`, and every `ci` run on its head, since GitHub counts each suite.
 */
async function blockedWhy(reader, repo, number, sha) {
  const [pull, r] = await Promise.all([
    reader.get(`repos/${repo}/pulls/${number}`),
    reader.get(`repos/${repo}/commits/${sha}/check-runs?check_name=ci&per_page=100`),
  ]);
  return landBlock(pull, (r.check_runs || []).filter((c) => c.app?.slug === 'github-actions'));
}

export function parseArgs(argv) {
  const o = { prs: [], json: false, arm: false, repo: 'Laticent/lattice' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a === '--arm') o.arm = true;
    else if (a === '--repo') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('--repo needs owner/name');
      o.repo = argv[++i];
    } else if (/^#?\d+$/.test(a)) o.prs.push(Number(a.replace(/^#/, '')));
    else throw new Error(`unknown argument ${a}`);
  }
  if (!o.prs.length) throw new Error('name the PRs to arm: node tools/arm-batch.mjs <N…>');
  return o;
}

/** The PR numbers in the merge queue now, from its `gh-readonly-queue/main/pr-<N>-<sha>` branches. */
export function queuedFrom(refs) {
  const out = new Set();
  for (const r of refs || []) {
    const m = /^refs\/heads\/gh-readonly-queue\/[^/]+\/pr-(\d+)-/.exec(r.ref || '');
    if (m) out.add(Number(m[1]));
  }
  return out;
}

/** Read everything the plan needs from GitHub, fresh (no cache: the gate trusts no file a session can write). */
export async function snapshot(batch, { repo, reader = createReader() }) {
  const { prs: listed } = await reader.openPrs(repo);
  const queued = queuedFrom(await reader.get(`repos/${repo}/git/matching-refs/heads/gh-readonly-queue`));
  const inBatch = new Set(batch);
  const needed = listed.filter((p) => inBatch.has(p.number) || p.armed || queued.has(p.number));
  const open = await pool(needed, CONCURRENCY, async (p) => {
    const files = await reader.pages(`repos/${repo}/pulls/${p.number}/files`);
    let deps = [];
    if (inBatch.has(p.number)) {
      const comments = await reader.pages(`repos/${repo}/issues/${p.number}/comments`);
      const living = comments.find((c) => typeof c.body === 'string' && c.body.startsWith(LIVING_MARKER));
      deps = living ? waitsOn(living.body) : [];
    }
    // Armed but not queued: can it still get in? A dead entry must not hold the PRs behind it.
    const blocked = p.armed && !queued.has(p.number) ? await blockedWhy(reader, repo, p.number, p.sha) : '';
    return {
      ...p,
      queued: queued.has(p.number),
      blocked,
      files: files.map((f) => f.filename),
      changes: files.reduce((n, f) => n + f.additions + f.deletions, 0),
      waitsOn: deps,
    };
  });
  // A `waits on` PR that is not open: count it only when GitHub says it merged.
  const openNumbers = new Set(listed.map((p) => p.number));
  const named = [...new Set(open.flatMap((p) => p.waitsOn))].filter((m) => !openNumbers.has(m));
  const merged = new Set();
  await pool(named, CONCURRENCY, async (m) => {
    const pr = await reader.get(`repos/${repo}/pulls/${m}`);
    if (pr.merged_at) merged.add(m);
  });
  return { open, merged };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`arm-batch: ${err.message}`);
    process.exit(2);
  }
  const batch = opts.prs;
  const startedAt = Date.now();
  const { open, merged } = await snapshot(batch, { repo: opts.repo });
  const plan = planArming({ batch, open, merged });
  if (opts.arm) plan.armed = await armAll(plan.arm, opts.repo, undefined, undefined, startedAt);
  if (opts.json) console.log(JSON.stringify(plan, null, 2));
  else console.log(formatPlan(plan) + (plan.armed ? `\n${formatArmed(plan.armed)}` : ''));
  if (plan.armed?.some((r) => !r.ok)) process.exit(4);
}

const ghWrite = (method) => async (endpoint, ...fields) => {
  await execFileP('gh', ['api', '-X', method, endpoint, ...fields.flatMap((f) => ['-f', f])]);
};
/** How long before this run a head may have been pushed and still be trusted: the gate checked the owner's word just before. */
export const PUSH_MARGIN_MS = 120_000;

/**
 * Arm each PR (squash), one at a time (red team, 2026-12-06: a push between the gate and the arm was armed,
 * and disarm-on-push only acts on a PR already armed when the push lands):
 *   1. before arming, re-read the head and when it was pushed: the later of its first check suite and the
 *      PR's last force-push (a force-push back to an old commit makes no new suite). A head that moved, or
 *      one pushed within PUSH_MARGIN_MS of this run (after the gate may have checked the owner's word on the
 *      head before it), is not armed;
 *   2. after arming, re-read the head: one that moved is disarmed, and when it is queued it goes through the
 *      owner's stop (tools/stop-merges.mjs: dequeue, then a draft as a backup), since GitHub clears a queued
 *      PR's auto-merge flag and a draft alone does not dequeue (#3899).
 * Returns one row per PR. `startedAt` defaults to now.
 */
export async function armAll(arms, repo, reader = createReader(), write = { put: ghWrite('PUT'), del: ghWrite('DELETE'), stop: (n) => stopAll({ prs: [n], repo, dryRun: false }, makeIo(repo, { reader })) }, startedAt = Date.now()) {
  const out = [];
  for (const { number, sha } of arms) {
    try {
      const now = (await reader.get(`repos/${repo}/pulls/${number}`)).head.sha;
      const why = armSkip(number, sha, now) || pushReason(now, await pushedAtOf(reader, repo, number, now), startedAt);
      if (why) {
        out.push({ number, ok: false, why });
        continue;
      }
      await write.put(`repos/${repo}/pulls/${number}/ccr/auto_merge`, 'merge_method=squash');
      const after = (await reader.get(`repos/${repo}/pulls/${number}`)).head.sha;
      const moved = afterArmReason(sha, after);
      if (moved) {
        await write.del(`repos/${repo}/pulls/${number}/ccr/auto_merge`);
        const queued = inQueue(await reader.pages(`repos/${repo}/issues/${number}/timeline`));
        const stopped = queued ? await write.stop(number) : [];
        out.push({ number, ok: false, why: queued ? `${moved}; it was queued, so it was stopped: ${stopped.join(' ')} (\`npm run pr:ready -- ${number}\` after the owner's word)` : moved });
        continue;
      }
      out.push({ number, ok: true, why: `armed at ${sha.slice(0, 7)}` });
    } catch (err) {
      out.push({ number, ok: false, why: `gh failed: ${(err.stderr || err.message || '').trim().split('\n')[0]}` });
    }
  }
  return out;
}

/** When head `sha` reached the PR: the later of its first check suite and the PR's last force-push. Infinity when no suite exists yet. */
export async function pushedAtOf(reader, repo, number, sha) {
  const suites = await reader.get(`repos/${repo}/commits/${sha}/check-suites?per_page=100`);
  const firstSuite = Math.min(...(suites.check_suites || []).map((x) => Date.parse(x.created_at)).filter(Number.isFinite));
  const events = await reader.pages(`repos/${repo}/issues/${number}/timeline`);
  const forced = (events || []).filter((e) => e?.event === 'head_ref_force_pushed').map((e) => Date.parse(e.created_at)).filter(Number.isFinite);
  return Math.max(firstSuite, ...forced);
}

/** Why a head must not be armed because it was pushed too recently, or ''. `pushedAt` is Infinity when unknown. PURE. */
export function pushReason(sha, pushedAt, startedAt) {
  if (!(pushedAt < startedAt - PUSH_MARGIN_MS)) return `its head ${sha.slice(0, 7)} was pushed just before arming, after the owner's word may have been checked, so it was not armed; ask about this head`;
  return '';
}

/** Why a PR just armed must be disarmed again, or ''. PURE. */
export function afterArmReason(planned, after) {
  if (after !== planned) return `its head moved to ${after.slice(0, 7)} while it was armed, so it was disarmed; ask about the new head`;
  return '';
}

/** Why one PR must not arm at head `now`, or '' when it may. PURE. */
export function armSkip(number, planned, now) {
  if (now !== planned) return `its head moved from ${planned.slice(0, 7)} to ${now.slice(0, 7)} after the plan read it; ask about the new head`;
  return '';
}

export function formatArmed(rows) {
  if (!rows.length) return 'armed: nothing (no PR is free to arm now)';
  return ['armed:', ...rows.map((r) => `  #${r.number}  ${r.ok ? '' : 'NOT ARMED: '}${r.why}`)].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(`arm-batch: ${(err.stderr || err.message || String(err)).trim().split('\n')[0]}`);
    process.exit(3);
  });
}
