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
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { formatPlan, LIVING_MARKER, landBlock, planArming, waitsOn } from './arm-batch-core.mjs';
import { createReader, pool } from './gh-pr-reader.mjs';

const CONCURRENCY = 6;
const execFileP = promisify(execFile);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const GATE = '.claude/hooks/owner-merge-gate.mjs';

/**
 * Whether the owner's words allow arming each PR, as a Map of PR → '' (it may arm) or why not. The words
 * are the events the command center names (`--word <event id>`, from `list_events` on its own session):
 * for each PR, one of them must be an approval the owner gave and has not taken back (`approvals`, from
 * the merge gate's word rules), and the PR's head must have been pushed no later than that approval.
 * `rows` is this session's record (null when it could not be read). PURE given `approvals` and `pushedAt`.
 */
export function wordCheck({ prs, words, rows, approvals, pushedAt, repo }) {
  const out = new Map();
  const known = new Set((rows || []).map((r) => r?.uuid).filter(Boolean));
  for (const pr of prs) {
    if (!rows) {
      out.set(pr, "this session's record could not be read, so the owner's word cannot be checked");
      continue;
    }
    const missing = words.filter((w) => !known.has(w));
    if (missing.length) {
      out.set(pr, `${missing.join(', ')} is not in this session's record; pass the event id of the owner's "merge #${pr}" from this session`);
      continue;
    }
    const live = approvals(rows, pr);
    const hits = live.filter((a) => words.includes(a.uuid));
    if (!hits.length) {
      // Name the events that do approve it, so a pick or a queued message is easy to find.
      const found = [...new Set(live.map((a) => a.uuid).filter(Boolean))];
      out.set(pr, `the owner's word ${words.join(', ')} does not approve #${pr}, or a later stop took it back${found.length ? `; the owner's events that approve #${pr} now: ${found.join(', ')}` : ''}`);
      continue;
    }
    if (hits.every((a) => Number.isNaN(a.at))) {
      out.set(pr, `the owner's word for #${pr} has no time in this session's record, so its head cannot be checked; ask again`);
      continue;
    }
    let pushed;
    try {
      pushed = pushedAt(repo, pr);
    } catch (err) {
      out.set(pr, `GitHub could not say when #${pr}'s head was pushed (${err.message}), so it is not armed; try again`);
      continue;
    }
    // NaN (a push time that does not parse, or a word with no time) refuses too.
    out.set(pr, hits.some((a) => pushed <= a.at) ? '' : `#${pr}'s head was pushed after the owner's word; ask once more about the new head`);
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
async function gateFromMain() {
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
  if (typeof gate.approvals !== 'function' || typeof gate.githubPushedAt !== 'function') {
    throw new Error(`${GATE} on origin/main has no word check yet; git fetch origin main`);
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
  const o = { prs: [], json: false, arm: false, repo: 'Laticent/lattice', words: [] };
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
  const { open, merged } = await snapshot(batch, { repo: opts.repo });
  const plan = planArming({ batch, open, merged });
  if (opts.arm) {
    const gate = await gateFromMain();
    const why = wordCheck({ prs: plan.arm.map((a) => a.number), words: opts.words, rows: sessionRows(), approvals: gate.approvals, pushedAt: gate.githubPushedAt, repo: opts.repo });
    const refused = plan.arm.filter((a) => why.get(a.number)).map((a) => ({ number: a.number, ok: false, why: why.get(a.number) }));
    plan.armed = [...refused, ...(await armAll(plan.arm.filter((a) => !why.get(a.number)), opts.repo))];
  }
  if (opts.json) console.log(JSON.stringify(plan, null, 2));
  else console.log(formatPlan(plan) + (plan.armed ? `\n${formatArmed(plan.armed)}` : ''));
  if (plan.armed?.some((r) => !r.ok)) process.exit(4);
}

/** Arm each PR (squash), one at a time, re-reading its head first. Returns one row per PR. */
async function armAll(arms, repo, reader = createReader()) {
  const out = [];
  for (const { number, sha } of arms) {
    try {
      const now = (await reader.get(`repos/${repo}/pulls/${number}`)).head.sha;
      const why = armSkip(number, sha, now);
      if (why) {
        out.push({ number, ok: false, why });
        continue;
      }
      await execFileP('gh', ['api', '-X', 'PUT', `repos/${repo}/pulls/${number}/ccr/auto_merge`, '-f', 'merge_method=squash']);
      out.push({ number, ok: true, why: `armed at ${sha.slice(0, 7)}` });
    } catch (err) {
      out.push({ number, ok: false, why: `gh failed: ${(err.stderr || err.message || '').trim().split('\n')[0]}` });
    }
  }
  return out;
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
