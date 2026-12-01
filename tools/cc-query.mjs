#!/usr/bin/env node
/**
 * The command center's shortcut words: `node tools/cc-query.mjs <word> [args] --snapshot <file>`.
 * Every answer is printed by tools/cc-query-core.mjs from one snapshot; this wrapper only fills the
 * snapshot's GitHub half. The skill (`.claude/skills/<word>/SKILL.md`) passes the session and usage
 * half it read with the session tools, and pastes the output verbatim, then makes exactly the calls
 * under `CALLS`. Contract: engineering/workflow/communication.md §Shortcut words.
 *
 *   --snapshot <file|->   the session/usage JSON (`Snapshot` in tools/cc-query-core.mjs); `-` is stdin
 *   --no-github           answer from the snapshot alone (its `prs` as given): tests and dry runs
 *   --no-cache            ignore and do not write the cache
 *   --repo owner/name     default Laticent/lattice
 *
 * GitHub reads, per run: the open-PR list (one call per 100, revalidated by ETag: a 304 when the
 * queue is unchanged); for each open PR whose head or update time moved since the last run, the PR
 * itself, its comments (the newest 🚦 card and the living comment) and its `ci` check run; one read
 * for each PR a session's `pr:<N>` tag names that is no longer open (kept once merged or closed); and
 * a fresh read of each PR about to go into a merge question, since GitHub's mergeable state can change
 * when `main` moves without the PR's own update time changing. The cache is
 * `.scratch/cc-query-cache.json`. Usage readings are kept in `.scratch/cc-usage.json` for a day, so
 * `/meter` can work out the burn from two of them.
 *
 * Exit: 0 printed (an unknown word included: its answer is the list) · 2 bad arguments or snapshot ·
 * 3 GitHub could not be read.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { autoMode, turboBlock } from '../.claude/hooks/owner-merge-gate.mjs';
import { answer, inMergeQueue, keptSamples, nextBatch, notReady, readCard, readyPrs, render, resolveWord } from './cc-query-core.mjs';
import { createReader, pool } from './gh-pr-reader.mjs';
import { filterAsked } from './merge-question.mjs';
import { planClaims, prNumbers, raiseLinks } from './oracle-core.mjs';

const require = createRequire(import.meta.url);
const { MARKER, parseLiving } = require('./relay-core.js');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CACHE = path.join(ROOT, '.scratch', 'cc-query-cache.json');
const USAGE = path.join(ROOT, '.scratch', 'cc-usage.json');
/** tools/merge-question.mjs's record of what the owner was already asked, at which head and level. */
const ASKED = path.join(ROOT, '.scratch', 'merge-asked.json');
const CACHE_VERSION = 1;
const CONCURRENCY = 6;

function parseArgs(argv) {
  const o = { words: [], snapshot: null, github: true, cache: true, repo: 'Laticent/lattice' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--snapshot' || a === '--repo') {
      if (!argv[i + 1]) throw new Error(`${a} needs a value`);
      o[a.slice(2)] = argv[++i];
    } else if (a === '--no-github') o.github = false;
    else if (a === '--no-cache') o.cache = false;
    else if (a.startsWith('--')) throw new Error(`unknown argument ${a}`);
    else o.words.push(a);
  }
  if (!o.snapshot) throw new Error('--snapshot <file|-> is required');
  return o;
}

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
};

/** One PR's facts in the snapshot's `prs` shape, from GitHub. */
async function prFacts(reader, repo, n) {
  const p = await reader.get(`repos/${repo}/pulls/${n}`);
  const base = {
    title: p.title,
    state: p.merged_at ? 'merged' : p.state,
    draft: Boolean(p.draft),
    head: p.head.sha,
    created_at: p.created_at,
    updated_at: p.updated_at,
    merged_at: p.merged_at,
    mergeable_state: p.mergeable_state,
  };
  if (base.state !== 'open') return { ...base, card: null, living: null };
  const [comments, runs] = await Promise.all([
    reader.pages(`repos/${repo}/issues/${n}/comments`),
    reader.get(`repos/${repo}/commits/${p.head.sha}/check-runs?check_name=ci&per_page=100`),
  ]);
  const card = comments.filter((c) => new RegExp(`🚦 Pre-merge — #${n}\\b`).test(c.body || '')).pop();
  const living = comments.find((c) => (c.body || '').startsWith(MARKER));
  // The newest 🗺️ plan card, for the oracle's stale-plan check.
  const plan = comments.filter((c) => /^```\n🗺️ Plan/m.test(c.body || '')).pop();
  const ci = (runs.check_runs || [])
    .filter((r) => r.app?.slug === 'github-actions')
    .sort((a, b) => String(b.started_at || '').localeCompare(String(a.started_at || '')))[0];
  return {
    ...base,
    ci: ci ? ci.conclusion || ci.status : 'none',
    // The newest `ci` run on the head starts when the head is pushed: the closest free reading of "last push".
    pushed_at: ci?.started_at || null,
    card: card ? { body: card.body } : null,
    living: living ? { body: living.body } : null,
    plan: plan ? { body: plan.body } : null,
  };
}

/** Fill `snap.prs` from GitHub, refetching only what moved. */
async function fillPrs(snap, o, reader) {
  const cache = o.cache ? readJson(CACHE, {}) : {};
  const fresh = cache.version === CACHE_VERSION ? cache : { version: CACHE_VERSION };
  const { prs: open, pages } = await reader.openPrs(o.repo, fresh.list);
  const prs = fresh.prs || {};
  const authored = open.filter((p) => !p.bot);
  const openSet = new Set(authored.map((p) => p.number));
  const moved = authored.filter((p) => prs[p.number]?.key !== `${p.sha}|${p.updated_at}`);
  // PRs a session names that are not open: merged or closed, read once and kept.
  const tagged = new Set((snap.sessions || []).flatMap((s) => (s.tags || []).filter((t) => /^pr:\d+$/.test(t)).map((t) => Number(t.slice(3)))));
  const gone = [...tagged].filter((n) => !openSet.has(n) && !['merged', 'closed'].includes(prs[n]?.facts?.state));
  await pool([...moved.map((p) => ({ n: p.number, key: `${p.sha}|${p.updated_at}` })), ...gone.map((n) => ({ n, key: 'closed' }))], CONCURRENCY, async ({ n, key }) => {
    prs[n] = { key, facts: await prFacts(reader, o.repo, n) };
  });
  // A PR that is about to go into a merge question is read again: its mergeable state can change
  // when main moves, and joining the merge queue does not change its update time.
  const candidates = authored.filter((p) => {
    const f = prs[p.number]?.facts;
    return f && !notReady({ ...f, queued: false, armed: false, asked: false }, readCard(f.card?.body, f.head));
  });
  await pool(candidates, CONCURRENCY, async (p) => {
    const [now, events] = await Promise.all([reader.get(`repos/${o.repo}/pulls/${p.number}`), reader.pages(`repos/${o.repo}/issues/${p.number}/timeline`)]);
    const f = prs[p.number].facts;
    f.mergeable_state = now.mergeable_state;
    f.armed = Boolean(now.auto_merge);
    f.queued = inMergeQueue(events);
  });
  // Keep open PRs and the closed ones a live session still names; drop the rest.
  for (const k of Object.keys(prs)) if (!openSet.has(Number(k)) && !tagged.has(Number(k))) delete prs[k];
  if (o.cache) writeJson(CACHE, { version: CACHE_VERSION, list: pages, prs });
  snap.prs = Object.fromEntries(Object.entries(prs).map(([n, v]) => [n, v.facts]));
}

/** Mark each open PR the owner was already asked about at this head and card level. */
function withAsked(snap, o) {
  const ledger = o.cache ? readJson(ASKED, {}) : {};
  for (const [n, f] of Object.entries(snap.prs || {})) {
    const level = readCard(f.card?.body, f.head)?.level;
    if (f.state === 'open' && level && filterAsked([{ number: Number(n), head: f.head, level }], ledger).skipped.length) f.asked = true;
  }
}

/**
 * /turbo's facts. The mode comes from the merge gate's own code (autoMode, turboBlock) over this
 * session's transcript, so the word shows exactly what the gate would decide; merges since the mode
 * started, from GitHub; and the next batch that may merge in parallel, from `npm run conflicts --json`.
 */
async function withTurbo(snap, o, reader) {
  const id = process.env.CLAUDE_CODE_SESSION_ID || '';
  const file = process.env.CC_TRANSCRIPT || path.join(os.homedir(), '.claude', 'projects', ROOT.replace(/[^A-Za-z0-9]/g, '-'), `${id}.jsonl`);
  const now = Date.parse(snap.now);
  let rows = null;
  try {
    rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    snap.mode = { unknown: true };
  }
  if (rows) {
    // A PR number no one writes: the mode for the fleet, not one PR's holds.
    const m = autoMode(rows, 999999999, now);
    snap.mode = { armed: m.armed, turbo: Boolean(m.turbo), at: m.at, carried: Boolean(m.carried) };
    if (m.turbo) snap.mode.block = turboBlock(m.at, readJson(USAGE, []), now);
  }
  if (o.github && snap.mode.armed && Number.isFinite(Date.parse(snap.mode.at))) {
    const closed = await reader.get(`repos/${o.repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100`);
    snap.merged = (closed || []).filter((p) => p.merged_at && p.merged_at >= new Date(Date.parse(snap.mode.at)).toISOString()).map((p) => p.number).sort((a, b) => a - b);
  }
  if (o.github) {
    try {
      const out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'pr-overlap.mjs'), '--json', '--repo', o.repo], { encoding: 'utf8', timeout: 120_000 });
      snap.batch = nextBatch(JSON.parse(out).order, readyPrs(snap));
    } catch {
      snap.batch = null;
    }
  }
}

/**
 * The oracle's inputs beyond the PRs: the file overlap (`npm run conflicts -- --json`), the PRs merged
 * in the last two days with their files, and each merged raise's `raise-for: #N` (from main's log).
 * A part that cannot be read is left out, and its heading says none.
 */
async function withOracle(snap, o, reader) {
  snap.unread = {};
  const why = (err) => String(err?.stderr || err?.message || err).trim().split('\n')[0].slice(0, 80);
  try {
    const out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'pr-overlap.mjs'), '--json', '--repo', o.repo], { encoding: 'utf8', timeout: 120_000 });
    snap.overlap = JSON.parse(out);
  } catch (err) {
    snap.overlap = null;
    snap.unread.overlaps = snap.unread.superseded = `npm run conflicts failed (${why(err)})`;
  }
  const since = Date.parse(snap.now) - 2 * 24 * 3600e3;
  try {
    const closed = await reader.get(`repos/${o.repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100`);
    const merged = (closed || []).filter((p) => p.merged_at && Date.parse(p.merged_at) >= since);
    snap.merged = await pool(merged, CONCURRENCY, async (p) => ({
      number: p.number,
      merged_at: p.merged_at,
      files: (await reader.pages(`repos/${o.repo}/pulls/${p.number}/files`)).map((f) => f.filename),
    }));
  } catch (err) {
    snap.merged = null;
    snap.unread.superseded = `the merged PRs could not be read (${why(err)})`;
  }
  // The PRs the pass checks a state for, `waits on: #N` and plan rows, may be merged or closed and so
  // missing from the open list: read each one once.
  const named = new Set();
  for (const p of Object.values(snap.prs)) {
    for (const n of prNumbers(parseLiving(p.living?.body)?.waitsOn)) named.add(n);
    for (const c of planClaims(p.plan?.body)) named.add(c.number);
  }
  await pool([...named].filter((n) => !snap.prs[n]), CONCURRENCY, async (n) => {
    try {
      const p = await reader.get(`repos/${o.repo}/pulls/${n}`);
      snap.prs[n] = { title: p.title, state: p.merged_at ? 'merged' : p.state };
    } catch {
      (snap.unreadPrs ||= []).push(n);
    }
  });
  // A raise names its feature PR in its commit message (`raise-for: #N`, merging.md); squash merges keep it.
  try {
    const log = execFileSync('git', ['log', 'origin/main', '--since=7.days', '--format=%s%n%b%x00'], { cwd: ROOT, encoding: 'utf8' });
    snap.raises = raiseLinks(log);
  } catch (err) {
    snap.raises = null;
    snap.unread['gates opened'] = `main's log could not be read (${why(err)})`;
  }
  for (const r of snap.raises || []) {
    if (snap.prs[r.feature]) continue;
    try {
      const p = await reader.get(`repos/${o.repo}/pulls/${r.feature}`);
      snap.prs[r.feature] = { title: p.title, state: p.merged_at ? 'merged' : p.state };
    } catch {
      // One unreadable feature PR leaves only its own item out.
    }
  }
}

/** Keep a day of usage readings, so the burn can be worked out from two of them. */
function withSamples(snap, o) {
  const u = snap.usage;
  if (!u || !Number.isFinite(u.utilization)) return;
  const samples = keptSamples(o.cache ? readJson(USAGE, []) : [], u, snap.now);
  if (o.cache) writeJson(USAGE, samples);
  u.samples = [...(u.samples || []), ...samples].filter((s, i, all) => all.findIndex((x) => x.at === s.at) === i);
}

async function main() {
  let o;
  let snap;
  try {
    o = parseArgs(process.argv.slice(2));
    snap = JSON.parse(o.snapshot === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(o.snapshot, 'utf8'));
    if (!snap || typeof snap !== 'object' || !Number.isFinite(Date.parse(snap.now))) throw new Error('the snapshot needs "now" as an ISO time');
    if (!Array.isArray(snap.sessions)) snap.sessions = [];
  } catch (err) {
    console.error(`cc-query: ${err.message}`);
    process.exit(2);
  }
  const reader = createReader();
  if (o.github) await fillPrs(snap, o, reader);
  withAsked(snap, o);
  if (resolveWord(o.words.join(' ').split(/\s+/)[0] || '') === 'turbo') await withTurbo(snap, o, reader);
  withSamples(snap, o);
  if (resolveWord(o.words.join(' ').split(/\s+/)[0] || '') === 'oracle' && o.github) await withOracle(snap, o, reader);
  console.log(render(answer(o.words.join(' '), snap)));
}

main().catch((err) => {
  console.error(`cc-query: ${(err.stderr || err.message || String(err)).trim().split('\n')[0]}`);
  process.exit(3);
});
