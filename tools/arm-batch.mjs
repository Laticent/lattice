#!/usr/bin/env node
/**
 * `node tools/arm-batch.mjs <N…>`: the one way to arm an approved batch of PRs. It reads GitHub
 * fresh (every open PR, which are armed or in the merge queue, each PR's files and each batch PR's
 * `waits on:` line), orders the batch so PRs that share a file land one after another, and prints
 * which PRs to arm now (with each head) and which to hold and why. The rule is in
 * tools/arm-batch-core.mjs; the merge gate runs this same file, as it is on origin/main, before it
 * lets an arm through (`--check`), so an arm the plan holds back is refused however it is typed.
 *
 *   node tools/arm-batch.mjs 3716 3719 3721     the plan, as text
 *   node tools/arm-batch.mjs … --json           the plan, as JSON
 *   node tools/arm-batch.mjs 3716 3719 --arm    the plan, then arm each "arm now" PR (squash)
 *   node tools/arm-batch.mjs --check 3719       may #3719 arm now? One JSON line; the gate's call
 *   flags: --repo owner/name
 *
 * `--arm` is the only way a session arms a PR, and the merge gate (.claude/hooks/owner-merge-gate.mjs)
 * runs it, not the session: on the typed command `node tools/arm-batch.mjs <N…> --arm` the gate checks
 * the owner approved every PR named, then runs this file as it is on origin/main with `--arm`,
 * ARM_GATE_ENV set and `--expect N@sha` for each head the owner saw, and shows the report. Run any
 * other way, `--arm` refuses. A hand-typed `gh api … /auto_merge` write is refused by the gate. Each
 * arm re-reads the head first and skips a PR that moved since the plan read it or since the owner saw it.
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
import { formatPlan, LIVING_MARKER, planArming, waitsOn } from './arm-batch-core.mjs';
import { createReader, pool } from './gh-pr-reader.mjs';

const CONCURRENCY = 6;
/** Set only by the merge gate when it runs `--arm` (owner-merge-gate.mjs ARM_GATE_ENV, the same name). */
export const ARM_GATE_ENV = 'LATTICE_ARM_FROM_GATE';
const execFileP = promisify(execFile);
const FAILED = new Set(['failure', 'cancelled', 'timed_out', 'action_required']);

/** The newest `ci` run's conclusion on a commit ('' while running or absent), as the merge gate reads it. */
async function ciConclusion(reader, repo, sha) {
  const r = await reader.get(`repos/${repo}/commits/${sha}/check-runs?check_name=ci&per_page=100`);
  const runs = (r.check_runs || []).filter((c) => c.app?.slug === 'github-actions');
  if (!runs.length || runs.some((c) => c.status !== 'completed')) return '';
  return runs.sort((a, b) => (a.started_at < b.started_at ? -1 : 1)).at(-1).conclusion || '';
}

export function parseArgs(argv) {
  const o = { prs: [], json: false, arm: false, check: null, expect: {}, repo: 'Laticent/lattice' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a === '--arm') o.arm = true;
    else if (a === '--expect') {
      const m = /^(\d+)@([0-9a-f]{7,40})$/.exec(argv[i + 1] || '');
      if (!m) throw new Error('--expect needs <N>@<sha>');
      o.expect[Number(m[1])] = m[2];
      i++;
    }
    else if (a === '--repo') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('--repo needs owner/name');
      o.repo = argv[++i];
    } else if (a === '--check') {
      const n = Number(String(argv[i + 1] || '').replace(/^#/, ''));
      if (!Number.isInteger(n) || n < 1) throw new Error('--check needs one PR number');
      o.check = n;
      i++;
    } else if (/^#?\d+$/.test(a)) o.prs.push(Number(a.replace(/^#/, '')));
    else throw new Error(`unknown argument ${a}`);
  }
  if (o.check && (o.prs.length || o.arm)) throw new Error('--check takes one PR, no batch and no --arm');
  if (!o.check && !o.prs.length) throw new Error('name the PRs to arm: node tools/arm-batch.mjs <N…>');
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
    // Armed but not queued: does it still have a way in? Not when CI failed on its head.
    const stuck = p.armed && !queued.has(p.number) && FAILED.has(await ciConclusion(reader, repo, p.sha));
    return {
      ...p,
      queued: queued.has(p.number),
      stuck,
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
  if (opts.arm && process.env[ARM_GATE_ENV] !== '1') {
    console.error('arm-batch: --arm runs only inside the merge gate. Type exactly `node tools/arm-batch.mjs <N…> --arm` as its own command, nothing before or after it; the gate checks the owner approved each PR, then arms (engineering/workflow/merging.md §Merging)');
    process.exit(2);
  }
  const batch = opts.check ? [opts.check] : opts.prs;
  const { open, merged } = await snapshot(batch, { repo: opts.repo });
  const plan = planArming({ batch, open, merged });
  if (opts.check) {
    const n = opts.check;
    const held = plan.held.find((h) => h.number === n);
    const why = held ? held.why : plan.gone.includes(n) ? `#${n} is not open` : '';
    const armable = !why && (plan.already.includes(n) || plan.arm.some((a) => a.number === n));
    return console.log(JSON.stringify({ pr: n, armable, why: armable ? '' : why || 'the plan does not arm it' }));
  }
  if (opts.arm) plan.armed = await armAll(plan.arm, opts.repo, opts.expect);
  if (opts.json) console.log(JSON.stringify(plan, null, 2));
  else console.log(formatPlan(plan) + (plan.armed ? `\n${formatArmed(plan.armed)}` : ''));
  if (plan.armed?.some((r) => !r.ok)) process.exit(4);
}

/**
 * Arm each PR (squash), one at a time, re-reading its head first. `expect` maps a PR to the head the
 * owner saw: a head that differs is skipped, so a push between the gate's check and the arm never
 * arms. Returns one row per PR.
 */
async function armAll(arms, repo, expect = {}, reader = createReader()) {
  const out = [];
  for (const { number, sha } of arms) {
    try {
      const now = (await reader.get(`repos/${repo}/pulls/${number}`)).head.sha;
      const why = armSkip(number, sha, now, expect);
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
export function armSkip(number, planned, now, expect = {}) {
  if (now !== planned) return `its head moved from ${planned.slice(0, 7)} to ${now.slice(0, 7)} after the plan read it; ask about the new head`;
  const seen = expect[number];
  if (seen && !now.startsWith(seen)) return `its head is ${now.slice(0, 7)}, not ${seen.slice(0, 7)}, the head the owner approved; ask about the new head`;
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
