#!/usr/bin/env node
/**
 * How long do our `actions/checkout` steps take, and is that getting worse? Owner, 2026-12-27
 * (command center event ef560f2f-0144-4573-a390-cc7870198947, "A plus both extras"): nightly
 * tracking of checkout duration, with a threshold that flags a regression.
 *
 * It reads the newest completed workflow runs from the last `--hours`, every job in them, and every
 * checkout step in those jobs, sampled evenly across the window (a day is about 1,750 runs; reading
 * every job would spend the token's hourly budget). Then it reports the median and p95 step time, and
 * the STALLS: a step whose log shows the GIT_HTTP_LOW_SPEED_* abort and checkout's retry, a step over
 * 5 minutes (a stall the abort did not cut), or a sparse checkout whose retry step ran
 * (engineering/gotchas/ci.md, "A checkout sits in 'Fetching the repository'" and "A sparse checkout
 * fails …"). A long step alone is not a stall: release-publish fetches the whole history
 * (`fetch-depth: 0`) and takes 80-120 s on a healthy day, so only steps over 60 s have their log read.
 *
 * The verdict is REGRESSED when p95 is over `--p95` seconds or there are more than `--stalls` stalls.
 * Both limits are below, with the numbers behind them. Fewer than FLOOR steps is UNMEASURED, never
 * clean: a night that read nothing proves nothing.
 *
 *   node tools/checkout-time.mjs [--repo owner/name] [--hours 24] [--sample 150]
 *                                [--p95 40] [--stalls 3] [--md report.md] [--fixture steps.json]
 * Prints `checked=N`, `verdict=clean|regressed|unmeasured` and the numbers. Exit 0 clean, 1
 * regressed, 3 unmeasured, 2 the tool itself failed. `--fixture` reads the steps from a JSON file
 * instead of the API (the tests, and a dry run of the issue the nightly would file).
 * The nightly: .github/workflows/checkout-time-nightly.yml.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { ghApi } from './ci-stale-sweep.mjs';

/**
 * p95 LIMIT, seconds. Over 204 healthy jobs on 2026-12-27 a full checkout took 16 s at the median
 * and 20 s at p95 (engineering/gotchas/ci.md). Twice the healthy p95 is a real shift, not runner
 * noise. Sparse checkouts (about 2 s) only pull p95 down, so this limit stays safe as more jobs go
 * sparse.
 */
export const P95_LIMIT_S = 40;
/** Over this, a step's log is read for the abort-and-retry lines (the abort fires at 60 s). */
export const STALL_S = 60;
/** Over this, a step is a stall whatever its log says: a hang the abort did not cut. */
export const HANG_S = 300;
/** What git and actions/checkout print when the low-speed abort cut a fetch, or a lazy blob fetch failed. */
export const STALL_LOG = /Operation too slow|Waiting \d+ seconds before trying again|could not fetch [0-9a-f]+ from promisor remote/;
/**
 * STALLS per window before it is a regression. Two stalls on 2026-12-27 ejected two PRs from the merge
 * queue; with the abort and the retries each stall now costs about 75 s instead of 10 minutes, so a
 * few a day is noise and more than three is a trend worth a look.
 */
export const STALL_LIMIT = 3;
/** Fewer checkout steps than this is no verdict. A quiet day still runs 100+. */
export const FLOOR = 30;

const isCheckoutStep = (name) => /^Run actions\/checkout@|^Checkout\b/i.test(String(name || ''));
const seconds = (s) => (new Date(s.completed_at) - new Date(s.started_at)) / 1000;

/**
 * The checkout steps of one job, as { seconds, retried, stalled, job, url }. `logOf(jobId)` returns
 * the job's log text and is called only for a SUSPECT step: one over STALL_S, or one followed straight
 * away by another checkout that ran. That second shape is the sparse retry pair, but the API cannot
 * tell it apart from a job that checks out two repositories (skillspector-nightly), and it reports the
 * failed first attempt as `success` (continue-on-error). So the log decides: a stall is STALL_LOG in
 * THAT STEP's part of the log (another step's retry lines say nothing about this checkout), or a step
 * over HANG_S. PURE but for `logOf`.
 */
export function checkoutSteps(job, logOf = () => '') {
  const all = job.steps || [];
  const ran = (s) => s && isCheckoutStep(s.name) && s.started_at && s.completed_at && s.conclusion !== 'skipped';
  let sections = null;
  const out = [];
  for (const [k, s] of all.filter(ran).entries()) {
    const secs = seconds(s);
    const next = all.find((n) => n.number === s.number + 1);
    const pair = Boolean(ran(next));
    let stalled = secs > HANG_S;
    if (!stalled && (secs > STALL_S || pair)) {
      sections ??= checkoutSections(String(logOf(job.id) || ''));
      stalled = STALL_LOG.test(sections[k] || '');
    }
    out.push({ seconds: secs, retried: pair && stalled, stalled, job: job.name, url: job.html_url });
  }
  return out;
}

/**
 * A job log cut into its checkout steps' parts, in order: each part runs from a
 * `##[group]Run actions/checkout@…` line to the next step's `##[group]Run …` line (a checkout's own
 * groups, "Fetching the repository" and the rest, do not start with `Run `). A skipped step writes no
 * group, so the k-th part is the k-th checkout step that ran. PURE.
 */
export function checkoutSections(log) {
  const parts = [];
  let cur = null;
  for (const line of log.split('\n')) {
    const m = /##\[group\](Run .*)$/.exec(line);
    if (m) {
      cur = isCheckoutStep(m[1]) ? [] : null;
      if (cur) parts.push(cur);
      continue;
    }
    if (/##\[group\]Post /.test(line) || /^\S*\s*Post job cleanup\./.test(line)) cur = null;
    if (cur) cur.push(line);
  }
  return parts.map((p) => p.join('\n'));
}

/** The q-quantile of sorted numbers, nearest rank. PURE. */
export function quantile(sorted, q) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

/** The verdict on a list of checkout steps. PURE. */
export function summarize(steps, { p95Limit = P95_LIMIT_S, stallLimit = STALL_LIMIT, floor = FLOOR } = {}) {
  const secs = steps.map((s) => s.seconds).sort((a, b) => a - b);
  const stalls = steps.filter((s) => s.stalled);
  const median = quantile(secs, 0.5);
  const p95 = quantile(secs, 0.95);
  const reasons = [];
  let verdict;
  if (steps.length < floor) {
    verdict = 'unmeasured';
    reasons.push(`only ${steps.length} checkout steps (need ${floor})`);
  } else {
    if (p95 > p95Limit) reasons.push(`p95 ${p95} s is over ${p95Limit} s`);
    if (stalls.length > stallLimit) reasons.push(`${stalls.length} stalls is over ${stallLimit}`);
    verdict = reasons.length ? 'regressed' : 'clean';
  }
  return { verdict, checked: steps.length, median, p95, stalls, reasons, p95Limit, stallLimit };
}

/** `n` items spread evenly over `items`, first and last included. PURE. */
export function spread(items, n) {
  if (items.length <= n) return items;
  if (n <= 1) return items.slice(0, n);
  return Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))]);
}

/** One job's log text, or '' when it cannot be read (an expired log is not a stall). */
export function jobLog(repo, jobId) {
  const r = spawnSync('gh', ['api', `repos/${repo}/actions/jobs/${jobId}/logs`], { encoding: 'utf8', timeout: 60_000, maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : '';
}

/** The API's runs list stops at this many results for one filter (a day here is about 1,800). */
export const LIST_CAP = 1000;
const iso = (t) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');

/**
 * Read the steps from the API. Lists every completed run in the window one HOUR at a time, because a
 * single `created>=` query stops at LIST_CAP results and would cover only the newest few hours. An
 * hour that still hits the cap is reported, not hidden. Drops skipped runs (no job ran), reads the jobs
 * of `sample` runs spread evenly across the rest, and skips (and counts) a run whose jobs it cannot
 * read: one 5xx must not cost the night its verdict.
 */
export function collect({ repo, hours = 24, sample = 150, api = ghApi, logOf = (id) => jobLog(repo, id), now = Date.now() }) {
  const runs = [];
  const capped = [];
  for (let h = hours; h > 0; h--) {
    const from = iso(now - h * 3600_000);
    const to = iso(now - (h - 1) * 3600_000 - 1000);
    let seen = 0;
    for (let page = 1; page <= LIST_CAP / 100; page++) {
      const got = api(`repos/${repo}/actions/runs?status=completed&created=${from}..${to}&per_page=100&page=${page}`)?.workflow_runs || [];
      seen += got.length;
      runs.push(...got.filter((r) => r.conclusion !== 'skipped'));
      if (got.length < 100) break;
    }
    if (seen >= LIST_CAP) capped.push(from);
  }
  const picked = spread(runs, sample);
  const steps = [];
  let unread = 0;
  for (const run of picked) {
    let jobs;
    try {
      jobs = api(`repos/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`)?.jobs || [];
    } catch {
      unread++;
      continue;
    }
    for (const job of jobs) steps.push(...checkoutSteps(job, logOf));
  }
  return { steps, runs: picked.length - unread, of: runs.length, unread, capped, since: iso(now - hours * 3600_000) };
}

/** The markdown report: the issue body on a regression, the job summary every night. PURE. */
export function report(s, { window = '' } = {}) {
  const lines = [];
  const head = { clean: 'Checkout time is healthy', regressed: 'Checkout time REGRESSED', unmeasured: 'Checkout time: NO VERDICT' }[s.verdict];
  lines.push(`### ${head}`, '');
  if (window) lines.push(window, '');
  lines.push('| checkout steps | median | p95 (limit) | stalls (limit) |', '|---|---|---|---|');
  lines.push(`| ${s.checked} | ${s.median ?? '—'} s | ${s.p95 ?? '—'} s (${s.p95Limit} s) | ${s.stalls.length} (${s.stallLimit}) |`, '');
  if (s.reasons.length) lines.push(...s.reasons.map((r) => `- ${r}`), '');
  if (s.stalls.length) {
    lines.push('Stalls (the abort-and-retry in the log, a step over 5 minutes, or a sparse checkout whose retry ran):', '');
    for (const st of s.stalls.slice(0, 20)) lines.push(`- ${st.job}: ${st.seconds} s${st.retried ? ', retried' : ''} — ${st.url}`);
    lines.push('');
  }
  if (s.verdict === 'regressed') {
    lines.push(
      'Read engineering/gotchas/ci.md ("A checkout sits in \'Fetching the repository\'" and "A sparse checkout fails …") first.',
      'A slower p95 with no stalls is usually a bigger repository or a job that lost its sparse checkout; stalls are GitHub\'s git service.',
      'Raise a limit in tools/checkout-time.mjs only with the numbers that justify it, in the PR.',
    );
  }
  return lines.join('\n');
}

function arg(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
}

function main(argv) {
  const opts = { p95Limit: Number(arg(argv, '--p95', P95_LIMIT_S)), stallLimit: Number(arg(argv, '--stalls', STALL_LIMIT)) };
  let steps;
  let window = '';
  const fixture = arg(argv, '--fixture', null);
  if (fixture) {
    steps = JSON.parse(fs.readFileSync(fixture, 'utf8'));
    window = `Steps from \`${fixture}\` (a fixture, not the API).`;
  } else {
    const repo = arg(argv, '--repo', process.env.GITHUB_REPOSITORY);
    if (!repo) throw new Error('pass --repo owner/name or set GITHUB_REPOSITORY');
    const hours = Number(arg(argv, '--hours', 24));
    const got = collect({ repo, hours, sample: Number(arg(argv, '--sample', 150)) });
    steps = got.steps;
    window = `${got.runs} of the ${got.of} completed runs of ${repo} since ${got.since} (the last ${hours} h, read hour by hour), spread evenly.`;
    if (got.unread) window += ` ${got.unread} run(s) whose jobs could not be read were skipped.`;
    if (got.capped.length) window += ` The hour(s) from ${got.capped.join(', ')} hit the API's ${LIST_CAP}-run cap and are only partly read.`;
  }
  const s = summarize(steps, opts);
  const md = report(s, { window });
  const out = arg(argv, '--md', null);
  if (out) fs.writeFileSync(out, `${md}\n`);
  console.log(md);
  console.log(`checked=${s.checked}`);
  console.log(`verdict=${s.verdict}`);
  return { clean: 0, regressed: 1, unmeasured: 3 }[s.verdict];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`checkout-time: ${e.message}`);
    process.exitCode = 2;
  }
}
