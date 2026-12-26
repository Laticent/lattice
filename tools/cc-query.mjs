#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
/**
 * The command center's shortcut words: `node tools/cc-query.mjs <word> [args] --snapshot <file>`.
 * Every answer is printed by tools/cc-query-core.mjs from one snapshot; this wrapper only fills the
 * snapshot's GitHub half. The skill (`.claude/skills/<word>/SKILL.md`) passes the session and usage
 * half it read with the session tools, and pastes the output verbatim, then makes exactly the calls
 * under `CALLS`. Contract: engineering/workflow/communication.md §Shortcut words.
 *
 *   --boot                print the command center's cold-start state (`npm run cc:boot`: board, owner
 *                         questions, ready, armed and queued PRs, stale claims, scheduled tasks, budgets,
 *                         NEXT) instead of a word; the snapshot may add `triggers` (list_triggers)
 *                         and `me` (else read from the session id in the environment)
 *   --snapshot <file|->   the session/usage JSON (`Snapshot` in tools/cc-query-core.mjs); `-` is stdin
 *   --no-github           answer from the snapshot alone (its `prs` as given): tests and dry runs
 *   --no-cache            ignore and do not write the cache
 *   --repo owner/name     default: the git remote origin's repository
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
import { fileURLToPath } from 'node:url';
import { pushedAtOf } from './arm-batch.mjs';
import { isCardFor, newestCardOf } from './cabina/core/card-read.mjs';
import { answer, armedAt, boot, cardHistory, inMergeQueue, keptSamples, notReady, readCard, render, resolveWord, unseenHolders } from './cc-query-core.mjs';
import { createReader, pool } from './gh-pr-reader.mjs';
import { filterAsked } from './merge-question.mjs';
import { planClaims, planRefs, prNumbers, raiseLinks } from './oracle-core.mjs';

const { resolveRepo } = createRequire(import.meta.url)('./lib/repo-slug.js');

const require = createRequire(import.meta.url);
const { MARKER, parseLiving, sessionId, tipHolder } = require('./relay-core.js');
const { loadProject, parseTags } = require('./fleet-meta.js');

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CACHE = path.join(ROOT, '.scratch', 'cc-query-cache.json');
const USAGE = path.join(ROOT, '.scratch', 'cc-usage.json');
/** tools/merge-question.mjs's record of what the owner was already asked, at which head and level. */
const ASKED = path.join(ROOT, '.scratch', 'merge-asked.json');
const CACHE_VERSION = 4; // 2: each PR carries its tip `holder` (2026-12-01); 3: its newest ❓ `decision` card; 4: `living.at` (#4062)
const CONCURRENCY = 6;

function parseArgs(argv) {
  const o = { words: [], snapshot: null, github: true, cache: true, boot: false, repo: resolveRepo() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--snapshot' || a === '--repo') {
      if (!argv[i + 1]) throw new Error(`${a} needs a value`);
      o[a.slice(2)] = argv[++i];
    } else if (a === '--no-github') o.github = false;
    else if (a === '--boot') o.boot = true;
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

/** The login the reader acts as: only its living comment counts, as in `npm run baton` (relay-core `livingComment`). */
const logins = new WeakMap();
const loginOf = (reader) => {
  if (!logins.has(reader)) logins.set(reader, reader.get('user').then((u) => u.login));
  return logins.get(reader);
};

/** The 🚦 card bodies for #n in posting order; the living relay comment quotes a heading and is not one. */
const cardBodies = (comments, n) => (comments || []).map((c) => String(c.body || '')).filter((b) => !b.startsWith(MARKER) && isCardFor(b, n));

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
  const [comments, runs, commits, login] = await Promise.all([
    reader.pages(`repos/${repo}/issues/${n}/comments`),
    reader.get(`repos/${repo}/commits/${p.head.sha}/check-runs?check_name=ci&per_page=100`),
    reader.pages(`repos/${repo}/pulls/${n}/commits`),
    loginOf(reader),
  ]);
  const card = newestCardOf(comments, n);
  const living = comments.find((c) => (c.body || '').startsWith(MARKER) && c.user?.login === login);
  // The newest 🗺️ plan card, for the oracle's stale-plan check.
  const plan = comments.filter((c) => /^```\n🗺️ Plan/m.test(c.body || '')).pop();
  // The newest ❓ decision card: where a worker's owner question lives (decision-card.md), read by cc:boot.
  const decision = comments.filter((c) => /^```\n❓ Decisions — /m.test(c.body || '')).pop();
  const ci = (runs.check_runs || [])
    .filter((r) => r.app?.slug === 'github-actions')
    .sort((a, b) => String(b.started_at || '').localeCompare(String(a.started_at || '')))[0];
  return {
    ...base,
    ci: ci ? ci.conclusion || ci.status : 'none',
    // The newest `ci` run on the head starts when the head is pushed: the closest free reading of "last push".
    pushed_at: ci?.started_at || null,
    card: card ? { body: card.body } : null,
    // Every 🚦 card in posting order, summed up: first level, rounds, misses (/confidence).
    history: cardHistory(cardBodies(comments, n)),
    living: living ? { body: living.body, at: living.updated_at } : null,
    plan: plan ? { body: plan.body, at: plan.updated_at } : null,
    decision: decision ? { body: decision.body, at: decision.updated_at } : null,
    // The baton's holder, as `npm run baton` reads it: /archive judges a held baton by the verdict, not the comment's text.
    holder: tipHolder(commits, p.head.sha),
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

/**
 * cc:boot's expired-approval check, for EVERY open PR (not only merge candidates: a PR armed and then
 * pushed is often red or carded at the old head, and that is the one to catch). Per PR: armed (the
 * PR's auto_merge), queued (the timeline), when it was last armed or queued, and when its head was
 * pushed (arm-batch's `pushedAtOf`: the head's first check suite, or a later force-push, so a CI
 * re-run does not count as a push).
 */
async function withArmFacts(snap, o, reader) {
  const open = Object.entries(snap.prs || {}).filter(([, f]) => f.state === 'open');
  await pool(open, CONCURRENCY, async ([n, f]) => {
    const [now, events] = await Promise.all([reader.get(`repos/${o.repo}/pulls/${n}`), reader.pages(`repos/${o.repo}/issues/${n}/timeline`)]);
    f.armed = Boolean(now.auto_merge);
    f.queued = inMergeQueue(events);
    if (!f.armed && !f.queued) return;
    f.armed_at = armedAt(events);
    const pushed = await pushedAtOf(reader, o.repo, Number(n), now.head.sha);
    f.head_pushed_at = Number.isFinite(pushed) ? new Date(pushed).toISOString() : null;
  });
}

/** Mark each open PR the owner was already asked about at this head and card level. */
function withAsked(snap, o) {
  const ledger = o.cache ? readJson(ASKED, {}) : {};
  for (const [n, f] of Object.entries(snap.prs || {})) {
    const level = readCard(f.card?.body, f.head)?.level;
    if (f.state === 'open' && level && filterAsked([{ number: Number(n), head: f.head, level }], ledger).skipped.length) f.asked = true;
  }
}

/** The GitHub reads only one word needs: /oracle's overlap and merged files, /confidence's merged history. */
async function withWordFacts(snap, o, reader) {
  const word = resolveWord(o.words.join(' ').split(/\s+/)[0] || '');
  if (word === 'oracle') await withOracle(snap, o, reader);
  if (word === 'confidence') await withMergedHistory(snap, o, reader);
}

/**
 * /confidence's tally reaches past the open PRs: the card history of each PR merged in the last two
 * days (workflow/pre-merge-card.md §Proof plan first). One comments read per merged PR; unread, the
 * tally covers the open PRs alone and says so.
 */
async function withMergedHistory(snap, o, reader) {
  const since = Date.parse(snap.now) - 2 * 24 * 3600e3;
  try {
    const closed = await reader.get(`repos/${o.repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100`);
    const merged = (closed || []).filter((p) => p.merged_at && Date.parse(p.merged_at) >= since);
    snap.mergedHistory = await pool(merged, CONCURRENCY, async (p) => cardHistory(cardBodies(await reader.pages(`repos/${o.repo}/issues/${p.number}/comments`), p.number)));
  } catch {
    snap.mergedHistory = null;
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
    for (const n of planRefs(p.plan?.body)) named.add(n);
  }
  // Plans kept on issues: each live session's `plan:issue-N` tag names one (#3581's plan lives there).
  const issues = [...new Set((snap.sessions || []).filter((s) => !/ARCHIVED/.test(s.session_status || '')).map((s) => parseTags(s.tags || []).plan).filter((t) => t?.kind === 'issue').map((t) => t.n))];
  snap.planCards = [];
  await pool(issues, CONCURRENCY, async (n) => {
    try {
      const card = (await reader.pages(`repos/${o.repo}/issues/${n}/comments`)).filter((c) => /^```\n🗺️ Plan/m.test(c.body || '')).pop();
      if (card) snap.planCards.push({ where: n, at: card.updated_at, body: card.body });
    } catch {
      (snap.unreadPrs ||= []).push(n);
    }
  });
  for (const c of snap.planCards) for (const n of planRefs(c.body)) if (n !== c.where) named.add(n);
  await pool([...named].filter((n) => !snap.prs[n]), CONCURRENCY, async (n) => {
    try {
      const p = await reader.get(`repos/${o.repo}/issues/${n}`);
      const merged = p.pull_request?.merged_at || null;
      snap.prs[n] = { title: p.title, state: merged ? 'merged' : p.state, merged_at: merged, closed_at: p.closed_at };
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
  if (o.github && o.boot) await withArmFacts(snap, o, reader);
  // A read stopped early may have missed a PR's holder created long ago: refuse, naming each read.
  const unseen = o.boot ? unseenHolders(snap) : [];
  if (unseen.length) {
    console.error('cc:boot: not booted. The session read stopped at an all-archived page, and these baton holders are on no page read:');
    for (const u of unseen) console.error(`  - #${u.pr}: get_session(${u.session}) and add its summaries line (\`id|ARCHIVED|COMPLETED|\` if a page read showed it archived; \`id|GONE||\` if get_session says not found), then run cc:boot again`);
    process.exit(2);
  }
  withAsked(snap, o);
  withSamples(snap, o);
  if (o.github) await withWordFacts(snap, o, reader);
  // cc:boot's ROLE line: which live session holds the command-center tag, and whether it is this one.
  if (o.boot && !snap.me) snap.me = sessionId(process.env);
  // The owner's deadline, a project value like the repo URL (engineering/fleet/project.json).
  if (!snap.deadline) snap.deadline = loadProject().deadline || null;
  console.log(o.boot ? boot(snap) : render(answer(o.words.join(' '), snap)));
}

main().catch((err) => {
  console.error(`cc-query: ${(err.stderr || err.message || String(err)).trim().split('\n')[0]}`);
  process.exit(3);
});
