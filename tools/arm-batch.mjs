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
 *   node tools/arm-batch.mjs 3716 3719 --arm --word <event id>
 *                                               the plan, then arm each "arm now" PR (squash)
 *   flags: --repo owner/name · --word <event id>, once per event
 *
 * The one merge path (owner, 2026-12-06, event 50bf219e-598d-458e-af02-3405dc11921a: "merges go
 * through arm-batch, which checks my "merge #N" words"). `--arm` needs `--word`: the event of the
 * owner's words in this session (a typed turn, or the answer to the merge question). Before it arms a
 * PR, `wordCheck` reads this session's record and requires that event to approve that PR, with no later
 * stop, and the PR's head to be older than the words. It uses the merge gate's word rules
 * (.claude/hooks/owner-merge-gate.mjs `approvals`) as they are on origin/main. Each arm re-reads the
 * head first and skips a PR that moved since the plan read it.
 *
 * Re-run it when a PR lands (`#N merged`, or the command center's check-in): a held PR arms once
 * the PR ahead of it has merged.
 *
 * Exit: 0 printed (and armed) · 2 bad arguments · 3 gh failed (nothing printed as a result) · 4 an arm
 * failed or was skipped (the report says which).
 * Contract: engineering/workflow/merging.md §Merging.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { formatPlan, LIVING_MARKER, landBlock, planArming, waitsOn } from './arm-batch-core.mjs';
import { createReader, pool } from './gh-pr-reader.mjs';
import { inQueue, makeIo, stopAll } from './stop-merges.mjs';

const { resolveRepo } = createRequire(import.meta.url)('./lib/repo-slug.js');

const CONCURRENCY = 6;
const execFileP = promisify(execFile);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const GATE = '.claude/hooks/owner-merge-gate.mjs';

/**
 * Whether the owner's words allow arming each PR, as a Map of PR → '' (it may arm) or why not. The one
 * decision is the merge gate's `armDecision`, loaded from origin/main (`gateFromMain`), so the rules that
 * decide never come from this working tree: the named event must be the owner's `merge #N` for that PR
 * with an older head, or the owner's `afk` with a card that passes. PURE given `gate`.
 */
export function wordCheck({ prs, words, rows, gate, repo, now = Date.now() }) {
  const out = new Map();
  for (const pr of prs) {
    out.set(pr, gate.armDecision({ rows, repo, pr, words, kind: 'merge', pushedAt: gate.githubPushedAt, newestCard: gate.githubNewestCard, now }));
  }
  return out;
}

/** This session's record, one row per line, or null when it cannot be found or read. */
export function sessionRows(sessionId = process.env.CLAUDE_CODE_SESSION_ID, home = os.homedir()) {
  if (!sessionId || !/^[\w-]+$/.test(sessionId)) return null;
  try {
    const projects = path.join(home, '.claude', 'projects');
    for (const dir of fs.readdirSync(projects)) {
      const file = path.join(projects, dir, `${sessionId}.jsonl`);
      if (!fs.existsSync(file)) continue;
      return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    }
  } catch {}
  return null;
}

/**
 * The merge gate's word rules as they are on origin/main, not in this working tree, so an edit on a
 * branch cannot loosen what arming checks (the hook itself runs the same way).
 */
export async function gateFromMain() {
  const { stdout } = await execFileP('git', ['-C', ROOT, 'show', `refs/remotes/origin/main:${GATE}`], { maxBuffer: 8 * 1024 * 1024 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-gate-'));
  let gate;
  try {
    const file = path.join(dir, 'gate.mjs');
    fs.writeFileSync(file, stdout);
    gate = await import(pathToFileURL(file).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (['armDecision', 'wordsFor', 'githubPushedAt', 'githubNewestCard'].some((k) => typeof gate[k] !== 'function')) {
    throw new Error(`${GATE} on origin/main has no word check yet; git fetch origin +refs/heads/main:refs/remotes/origin/main`);
  }
  return gate;
}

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
  const o = { prs: [], json: false, arm: false, repo: resolveRepo(), words: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a === '--arm') o.arm = true;
    else if (a === '--word') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('--word needs the event id of the owner\'s "merge #N"');
      o.words.push(argv[++i]);
    } else if (a === '--repo') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('--repo needs owner/name');
      o.repo = argv[++i];
    } else if (/^#?\d+$/.test(a)) o.prs.push(Number(a.replace(/^#/, '')));
    else throw new Error(`unknown argument ${a}`);
  }
  if (!o.prs.length) throw new Error('name the PRs to arm: node tools/arm-batch.mjs <N…>');
  if (o.arm && !o.words.length) throw new Error('--arm needs --word <event id>: the event of the owner\'s "merge #N" in this session');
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
  if (opts.arm) plan.armed = await armApproved({ arms: plan.arm, words: opts.words, rows: sessionRows(), gate: await gateFromMain(), repo: opts.repo, startedAt });
  // A plan run names the owner's events that would arm each PR, so the command center copies one into
  // --word instead of looking it up (inversion, 2026-12-07). Best effort: a plan never fails on it.
  if (!opts.arm) {
    try {
      const gate = await gateFromMain();
      const rows = sessionRows();
      plan.words = Object.fromEntries(batch.map((n) => [n, gate.wordsFor(rows, n)]));
    } catch {}
  }
  if (opts.json) console.log(JSON.stringify(plan, null, 2));
  else console.log(formatPlan(plan) + (plan.armed ? `\n${formatArmed(plan.armed)}` : '') + (plan.words ? `\n${formatWords(plan.words)}` : ''));
  if (plan.armed?.some((r) => !r.ok)) process.exit(4);
}

/**
 * The --arm step: check the owner's words for each PR the plan would arm (`wordCheck`), and arm only those
 * the words cover. A refused PR gets a row with the reason and no arm call. `arm` is armAll; a test passes a
 * stub (checker, 2026-12-07: nothing held this filter before).
 */
export async function armApproved({ arms, words, rows, gate, repo, startedAt, arm = armAll }) {
  const why = wordCheck({ prs: arms.map((a) => a.number), words, rows, gate, repo });
  const refused = arms.filter((a) => why.get(a.number)).map((a) => ({ number: a.number, ok: false, why: why.get(a.number) }));
  return [...refused, ...(await arm(arms.filter((a) => !why.get(a.number)), repo, undefined, undefined, startedAt))];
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
 *
 * It does NOT check the owner's words: call armApproved, never this alone.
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

/** The plan's word lines: per PR, the owner's events that approve it and the afk that holds. PURE. */
export function formatWords(words) {
  const lines = Object.entries(words).map(([n, w]) => {
    const parts = [w.merge.length ? `merge: ${w.merge.join(', ')}` : 'no merge word', w.afk ? `afk: ${w.afk}` : ''].filter(Boolean);
    return `  #${n}  ${parts.join(' · ')}`;
  });
  return ['owner words (pass one with --word):', ...lines].join('\n');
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
