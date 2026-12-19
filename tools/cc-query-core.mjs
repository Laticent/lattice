/**
 * The pure half of the command center's shortcut words (tools/cc-query.mjs). Every answer is
 * printed from code, never improvised: the same word, given the same snapshot, prints the same
 * bytes. The owner approved the ten words in the command center on 2026-11-30 (events
 * 440a6aa7-5d48-4fbc-949f-89af708d76d4 and f39fd1e0-f584-4e0b-8187-6fba10b6f98c); the table and
 * the unknown-word rule live in engineering/workflow/communication.md §Shortcut words.
 *
 * No gh, no fs, no clock: the CLI reads GitHub and the command center passes the session and
 * usage data as one JSON snapshot (the shape is `Snapshot` below), so a test drives every word
 * offline. The pieces it reuses: the 🚦 card reader (`cardField`, `readCard`, tools/cabina/core/card-format.mjs), the
 * living comment reader (`parseLiving`, tools/relay-core.js), the session tags and the archive
 * verdict (`parseTags`, `archiveVerdict`, tools/fleet-meta.js) and the meter bar (`meterBar`,
 * tools/agent-card.js). A word that acts never acts itself: it prints the exact calls under
 * `CALLS`, and the skill makes those calls and no others. A merge always ENDS as the question
 * `tools/merge-question.mjs` builds, sent exactly as built: the merge gate accepts only that or a
 * typed `merge #N` (engineering/workflow/merging.md §Merging).
 *
 * @typedef {object} Snapshot
 * @property {string} now ISO time the snapshot was taken (the only clock this module reads)
 * @property {string} [me] this session's `session_<id>` (cc:boot's ROLE line; the CLI fills it)
 * @property {object[]} [triggers] list_triggers rows (cc:boot); absent means not read, never none
 * @property {(string|{from?: string, ask: string})[]} [asks] ❓ items sent to the command center with no card on a PR (cc:boot); absent means not read
 * @property {object[]} sessions get_session / list_sessions records: id, title, tags,
 *   session_status, external_metadata (context_usage, unpushed_work, current_branches,
 *   post_turn_summary), post_turn_summary
 * @property {Record<string, object>} prs open (and recently merged) PRs by number: { title, state
 *   ("open"|"merged"|"closed"), draft, head, created_at, merged_at, ci ("success"|…),
 *   mergeable_state, card: { level, pick, graded_by, raise_it, body } | null, living: { body } | null,
 *   holder: { sha, session, actor } | null (the tip's baton holder, tools/relay-core.js `tipHolder`),
 *   decision: { body, at } | null (the newest ❓ decision card), armed_at, head_pushed_at (cc:boot),
 *   pushed_at }
 * @property {{ utilization: number|null, resets_at: string|null, read_at?: string, samples: {at:string, utilization:number}[] }} [usage]
 * @property {Record<string, { prsDone?: boolean, liveChildren?: number, batonsHeld?: number, logged?: boolean, callsLeft?: number }>} [facts]
 *   what the command center read per session (fleet.md "When a session can be archived")
 * @property {{ started: number, cap: number }} [budget] new sessions started today and the day's cap
 */
import { createRequire } from 'node:module';
import { cardField, LEVELS, readCard } from './cabina/core/card-format.mjs';
import { ledger, pass } from './oracle-core.mjs';

const require = createRequire(import.meta.url);
const { parseTags, archiveVerdict, isDeskSession, taskMeter } = require('./fleet-meta.js');
const { parseLiving, batonVerdict, trustedLiving, livingLists } = require('./relay-core.js');
const { meterBar } = require('./agent-card.js');

// ── The words ──────────────────────────────────────────────────────────────────────────────

/** word -> the aliases it also accepts. Order is the order the unknown-word answer lists. */
export const WORDS = {
  fleet: ['board', 'fleet'],
  meter: ['meter', 'usage'],
  progress: ['progress', 'meters', 'status'],
  queue: ['queue', 'pending', "what's pending", 'whats pending'],
  confidence: ['confidence', 'conf'],
  merge: ['merge'],
  raise: ['raise'],
  checkpoint: ['checkpoint'],
  rotate: ['rotate'],
  archive: ['archive'],
  oracle: ['oracle'],
};

/** What each word answers with, one line, for the unknown-word answer and the doc table. */
export const SUMMARY = {
  fleet: 'the fleet board (its own skill, unchanged)',
  meter: 'weekly usage, reset time, burn per hour, projected at reset; spend by line, session and activity',
  progress: 'one row per line of work: tasks done out of total, the next task, every owner',
  queue: 'what waits on you: merge-ready PRs by level, open decisions, the merge question',
  confidence: 'one row per PR: card level, what limits it, current or stale, who can raise it',
  merge: 'the gate-checked merge question for the PRs named, or "very high"',
  raise: "asks each PR's session to run the raise loop",
  checkpoint: 'per session: last push, living comment current or not; "go" asks for checkpoints',
  rotate: 'per session: context, break-even calls, verdict; "go" asks for rotations',
  archive: 'per session: the four archive checks; "go" archives those that pass all four',
  oracle: 'overlaps, duplicate goals, stale plans, superseded work, expired facts, gates opened; "ledger", "all"',
};

/** The owner's other words, which keep working as they are and are not shortcuts. */
export const OTHER_WORDS = ['approve / change', 'release all', 'merge #N (anywhere in a message)'];

/** The word an input names (slash or not, any case, aliases folded), or null. */
export function resolveWord(input) {
  const w = String(input || '')
    .trim()
    .replace(/^\//, '')
    .toLowerCase()
    .replace(/[’]/g, "'");
  for (const [word, aliases] of Object.entries(WORDS)) if (w === word || aliases.includes(w)) return word;
  return null;
}

/** The answer to a word that is not a shortcut: never an improvised answer. */
export function unknownWord(input) {
  const out = [`not a shortcut: "${String(input).trim()}"`, 'Shortcuts:'];
  for (const word of Object.keys(WORDS)) out.push(`  /${word.padEnd(11)} ${SUMMARY[word]}`);
  out.push(`Also: ${OTHER_WORDS.join(' · ')}`);
  return out.join('\n');
}

// ── Shared readers ─────────────────────────────────────────────────────────────────────────

// The card reader is the approval core's (tools/cabina/core/card-format.mjs); re-exported for this tool's callers.
export { readCard };

const short = (sha) => String(sha || '').slice(0, 7);
export const isLive = (s) => !/ARCHIVED/.test(s.session_status || '');
export const isWorking = (s) => /RUNNING|WORKING/.test(s.session_status || '') || s.status_bucket === 'SESSION_STATUS_BUCKET_WORKING';
const summaryOf = (s) => s.post_turn_summary ?? s.external_metadata?.post_turn_summary ?? {};
const tagsOf = (s) => parseTags(Array.isArray(s.tags) ? s.tags : []);
const nameOf = (s) => s.title || s.id;

/** The live session holding PR #n (its `pr:<n>` tag), or null. */
function holderOf(sessions, n) {
  return sessions.find((s) => isLive(s) && tagsOf(s).prs.includes(Number(n))) || null;
}

/** Why a PR is not ready for a merge question, or '' when it is. */
export function notReady(pr, card) {
  if (pr.state !== 'open') return `it is ${pr.state}`;
  if (pr.draft) return 'it is a draft';
  if (pr.ci !== 'success') return `ci is ${pr.ci || 'unknown'}`;
  if (!['clean', 'behind', 'unstable', 'has_hooks'].includes(pr.mergeable_state)) return `GitHub reports it ${pr.mergeable_state || 'unknown'}`;
  if (!card) return 'it has no 🚦 card';
  if (!card.current) return `its card does not name head ${short(pr.head)}`;
  if (card.pick !== 'MERGE') return 'its card does not pick MERGE';
  if (!card.level) return 'its card has no level';
  return waiting(pr);
}

/** In the merge queue: the newest merge-queue event on the timeline is an add. */
export function inMergeQueue(events) {
  const q = (events || []).filter((e) => e?.event === 'added_to_merge_queue' || e?.event === 'removed_from_merge_queue');
  return q.length > 0 && q[q.length - 1].event === 'added_to_merge_queue';
}

/**
 * Why a PR that is otherwise ready must not be asked about again, or '': it is in the merge queue,
 * auto-merge is armed on it, or the owner was already asked at this head and card level (the
 * tools/merge-question.mjs ledger). Asking again would be the double ask the owner calls jank.
 */
export function waiting(pr) {
  if (pr.queued) return 'it is in the merge queue';
  if (pr.armed) return 'auto-merge is armed on it';
  if (pr.asked) return 'the owner was asked at this head; it waits for their word';
  return '';
}

/** Every PR in the snapshot with its card read, oldest first. */
function cardsOf(snap) {
  return Object.entries(snap.prs || {})
    .map(([n, pr]) => ({ n: Number(n), pr, card: readCard(pr.card?.body, pr.head) }))
    .sort((a, b) => String(a.pr.created_at || '~').localeCompare(String(b.pr.created_at || '~')) || a.n - b.n);
}

/** One merge-question call asks about at most this many PRs (tools/merge-question.mjs: 4 questions of 2). */
export const MAX_ASK = 8;

/** A title cut to fit one line, at a word where it can. */
export function clip(title, max = 48) {
  const t = String(title || '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : cut.length)}…`;
}

/** The exact merge-question command for these ready PRs (the first MAX_ASK); the skill sends its output as built. */
function mergeQuestionCall(rows) {
  const input = rows.slice(0, MAX_ASK).map(({ n, pr, card }) => ({ number: n, head: short(pr.head), title: pr.title || '', level: card.level }));
  return `RUN node tools/merge-question.mjs '${JSON.stringify(input).replace(/'/g, "'\\''")}'`;
}

/** PR numbers named in the arguments (`#3690`, `3690`, `#1, #2`). */
function prArgs(args) {
  return args.flatMap((a) => String(a).split(/[\s,]+/)).filter((a) => /^#?\d+$/.test(a)).map((a) => Number(a.replace('#', '')));
}

// ── /meter ─────────────────────────────────────────────────────────────────────────────────

/**
 * Burn per hour from the samples of the last `windowH` hours, or null with fewer than two. Only samples
 * since the window began count: those after `since` (the week's start, when known), and after the last
 * drop, since usage falls only at a reset.
 */
export function burnPerHour(samples, now, windowH = 6, since = null) {
  const t = Date.parse(now);
  // Every usable reading this week, oldest first, cut at the last drop (usage falls only at a reset).
  let week = (samples || [])
    .filter((s) => Number.isFinite(s.utilization) && Date.parse(s.at) <= t)
    .filter((s) => since === null || Date.parse(s.at) > since)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const drop = week.findLastIndex((s, i) => i > 0 && s.utilization < week[i - 1].utilization);
  if (drop > 0) week = week.slice(drop);
  if (week.length < 2) return null;
  const last = week[week.length - 1];
  const recent = week.filter((s) => t - Date.parse(s.at) <= windowH * 3600e3);
  let first = recent[0];
  // The window holds no two readings MIN_SPAN_H apart (a quiet afternoon, or one reading and its
  // near-duplicate): measure from the newest older reading instead (command center, 2026-12-01: "burn 0.0
  // points/h" from readings 04:09 and 15:33).
  if (!first || (Date.parse(last.at) - Date.parse(first.at)) / 3600e3 < MIN_SPAN_H) {
    first = week.filter((s) => Date.parse(last.at) - Date.parse(s.at) >= MIN_SPAN_H * 3600e3).at(-1);
  }
  if (!first) return null;
  const hours = (Date.parse(last.at) - Date.parse(first.at)) / 3600e3;
  if (hours <= 0) return null;
  return { perHour: ((last.utilization - first.utilization) * 100) / hours, hours };
}

/**
 * The owner's deadline, next to the reset (engineering/fleet/project.json `deadline`: { at, label }), and
 * the usage projected at it when it falls before the reset. No line when no deadline is set, or it has
 * passed. PURE.
 */
export function deadlineLines(deadline, { now, reset, used, burn }) {
  const at = Date.parse(deadline?.at);
  if (!Number.isFinite(at) || at <= now) return [];
  const when = `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC (in ${span(at - now)})`;
  const lines = [`deadline      ${when}${deadline.label ? `, ${deadline.label}` : ''}`];
  if (used !== null && burn && (reset === null || at <= reset)) {
    const projected = used + burn.perHour * ((at - now) / 3600e3);
    lines.push(`at deadline   ${pct(projected)} projected${projected >= 100 ? ' — over the limit before the deadline' : ''}`);
  }
  return lines;
}

/** Two readings closer than this give no burn: their difference is mostly rounding. */
const MIN_SPAN_H = 0.5;

/**
 * The day of usage readings to keep (`.scratch/cc-usage.json`): the kept ones under a day old, plus
 * this one, stamped with when it was measured (`usage.read_at`, its event's created_at), never when
 * /meter ran, so a reading is dated by when it was taken. A reading with
 * no such time, or one in the future, is shown but not kept. PURE.
 */
export function keptSamples(kept, usage, nowIso) {
  const now = Date.parse(nowIso);
  const t = Date.parse(usage?.read_at);
  const at = Number.isFinite(t) && t <= now ? new Date(t).toISOString() : null;
  const old = (Array.isArray(kept) ? kept : []).filter((s) => s && now - Date.parse(s.at) < 24 * 3600e3 && s.at !== at);
  return [...old, ...(at ? [{ at, utilization: usage.utilization }] : [])].sort((a, b) => a.at.localeCompare(b.at));
}

const pct = (x) => `${Math.round(x)}%`;

function span(ms) {
  const h = Math.max(0, Math.round(ms / 3600e3));
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h`;
}

const WEEK_MS = 7 * 24 * 3600e3;

export function meter(snap) {
  const u = snap.usage || {};
  const now = Date.parse(snap.now);
  const at = Number.isFinite(u.resets_at && Date.parse(u.resets_at)) ? Date.parse(u.resets_at) : null;
  // A reading whose reset has passed is from an earlier week: none of it describes this one.
  const stale = at !== null && at <= now;
  const known = !stale && Number.isFinite(u.utilization);
  const reset = stale ? null : at;
  const burn = stale ? null : burnPerHour(u.samples, snap.now, 6, reset === null ? null : reset - WEEK_MS);
  const lines = [
    `weekly usage  ${known ? pct(u.utilization * 100) : stale ? 'unknown (the last reading is from before the reset)' : 'unknown'}`,
    `resets        ${reset ? `${new Date(reset).toISOString().slice(0, 16).replace('T', ' ')} UTC (in ${span(reset - now)})` : 'unknown'}`,
    `burn          ${burn ? `${burn.perHour.toFixed(1)} points/h (last ${burn.hours.toFixed(1)} h)` : 'unknown (needs two readings 30 min apart)'}`,
  ];
  if (known && reset && burn) {
    const projected = u.utilization * 100 + burn.perHour * ((reset - now) / 3600e3);
    lines.push(`at reset      ${pct(projected)} projected${projected >= 100 ? ' — over the limit before the reset' : ''}`);
  } else lines.push('at reset      unknown');
  lines.push(...deadlineLines(snap.deadline, { now, reset, used: known ? u.utilization * 100 : null, burn }));
  lines.push(...spendLines(snap.sessions));
  return { text: lines.join('\n'), calls: [] };
}

/** A session's spend as its metadata reports it (`external_metadata.usage`), or null when it reports none. */
export function spendOf(s) {
  const u = s?.external_metadata?.usage;
  if (!u || !Number.isFinite(u.cost_usd)) return null;
  const tokens = ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens'].reduce((a, k) => a + (Number.isFinite(u[k]) ? u[k] : 0), 0);
  return { cost: u.cost_usd, tokens };
}

/**
 * What a session was doing, as an ESTIMATE from its tags and title: a raise, a rotation, a desk, or
 * the command center, or the line's own work. Reading and agents are inside each session's cost and are not split out.
 */
export function activityOf(s) {
  const t = tagsOf(s);
  const title = nameOf(s);
  if (/\braise\b|\braising\b/i.test(title)) return 'raises';
  if (/\brotat/i.test(title) || (s.tags || []).some((x) => /^origin:rotat/.test(x))) return 'rotations';
  if (t.commandCenter) return 'command center';
  // A desk carries its lane tag and often its lines too; its title names it a desk ("⚡ Optimization Desk").
  if (t.desk && (!t.line || /\bdesk\b/i.test(title))) return 'desks';
  return 'line work';
}

const money = (x) => `$${x.toFixed(2)}`;
const mtok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}k`);
const SPEND_ROWS = 5;
/** Columns a monospace view gives `s`: an emoji takes two, a variation selector none. */
const cols = (s) => [...s].reduce((n, ch) => n + (/\p{Extended_Pictographic}/u.test(ch) ? 2 : /[\uFE0F\u200D]/.test(ch) ? 0 : 1), 0);
const padCols = (s, width) => s + ' '.repeat(Math.max(0, width - cols(s)));

/**
 * /meter's second block: where the usage goes, by line of work and by session, from the sessions'
 * own metadata (read, never woken), and by activity as an estimate. Empty when no session reports spend.
 */
export function spendLines(sessions) {
  const rows = (sessions || []).map((s) => ({ s, spend: spendOf(s) })).filter((r) => r.spend);
  if (!rows.length) return [];
  const total = rows.reduce((a, r) => a + r.spend.cost, 0);
  const tokens = rows.reduce((a, r) => a + r.spend.tokens, 0);
  const out = ['', `spend         ${money(total)} · ${mtok(tokens)} tokens · ${rows.length} ${rows.length === 1 ? 'session' : 'sessions'} (session metadata)`];
  const group = (key) => {
    const m = new Map();
    for (const r of rows) {
      const k = key(r.s);
      const g = m.get(k) || { cost: 0, tokens: 0, n: 0 };
      g.cost += r.spend.cost;
      g.tokens += r.spend.tokens;
      g.n++;
      m.set(k, g);
    }
    return [...m].sort((a, b) => b[1].cost - a[1].cost);
  };
  const row = (name, g) => `  ${padCols(clip(name, 24), 26)} ${money(g.cost).padStart(8)} ${mtok(g.tokens).padStart(6)}${g.n ? ` · ${g.n} ${g.n === 1 ? 'session' : 'sessions'}` : ''}`;
  out.push('by line');
  // A session with no line is still somewhere: the command center, or a desk by its lane.
  const lineOf = (s) => {
    const t = tagsOf(s);
    return t.line || (t.commandCenter ? 'command center' : t.desk ? `desk:${t.desk}` : '(no line)');
  };
  const lines = group(lineOf);
  for (const [name, g] of lines.slice(0, SPEND_ROWS)) out.push(row(name, g));
  if (lines.length > SPEND_ROWS) out.push(`  … ${lines.length - SPEND_ROWS} more ${lines.length - SPEND_ROWS === 1 ? 'line' : 'lines'}`);
  out.push('by session');
  const top = [...rows].sort((a, b) => b.spend.cost - a.spend.cost);
  for (const r of top.slice(0, SPEND_ROWS)) out.push(row(nameOf(r.s), { ...r.spend, n: 0 }));
  if (top.length > SPEND_ROWS) out.push(`  … ${top.length - SPEND_ROWS} more ${top.length - SPEND_ROWS === 1 ? 'session' : 'sessions'}`);
  out.push('by activity   estimate, from tags and titles; reading and agents sit inside each session');
  for (const [name, g] of group(activityOf)) out.push(row(name, g));
  return out;
}

// ── /progress ──────────────────────────────────────────────────────────────────────────────

const countLabel = (t) => (t ? `${t.done}/${t.total} tasks` : 'no task tag');
const meterLabel = (s) => (taskMeter(s).bad ? 'task tags conflict' : countLabel(taskMeter(s).task));
const ownerName = (s) => clip(taskMeter(s).title);

/** A session's current step, from its own list_sessions row (never get_session's external_metadata). */
function stepOf(s) {
  const sum = s.post_turn_summary || {};
  return taskMeter(s).next || sum.needs_action || sum.status_detail || s.task_summary || sum.recent_action || '';
}

/** The next task: the first working owner's step, then idle owners', so a stale idle tag never wins. */
function nextOf(group) {
  const order = [...group.filter(isWorking), ...group.filter((x) => !isWorking(x))];
  return clip(order.map(stepOf).find(Boolean) || '—', 60);
}

/** The line's meter: its owners' task tags summed, a conflict, or plainly none. */
function lineMeter(sessions) {
  const own = sessions.map((x) => taskMeter(x).task).filter(Boolean);
  if (own.length) {
    const sum = own.reduce((m, t) => ({ done: m.done + t.done, total: m.total + t.total }), { done: 0, total: 0 });
    return `${meterBar(Math.round((sum.done / sum.total) * 100))} ${countLabel(sum)}`;
  }
  return sessions.some((x) => taskMeter(x).bad) ? 'task tags conflict' : countLabel(null);
}

/** One line of work: its meter and next task, a 🟠 on 2+ owners, then each owner. */
function lineRows(slug, l) {
  const many = l.sessions.length > 1;
  const rows = [`${slug.padEnd(22)} ${lineMeter(l.sessions)} · next: ${nextOf(l.sessions)}`];
  if (many) rows.push(`  🟠 ${l.sessions.length} owners${l.planned ? ' · planned' : ', no plan'}`);
  for (const x of l.sessions) rows.push(`  · ${ownerName(x)}${many ? ` · ${meterLabel(x)}` : ''}`);
  return rows;
}

/** A live session with no line: tag, naming its desk (a lone desk worker carries none, fleet.md §🛰️ Fleet board). */
function looseRow(x) {
  const desk = tagsOf(x).desk || (x.tags || []).find((t) => t.startsWith('origin:desk-'))?.slice('origin:desk-'.length);
  const next = taskMeter(x).task ? ` · next: ${nextOf([x])}` : '';
  return `  · ${ownerName(x)}${desk ? ` · ${desk} desk` : ''} · ${meterLabel(x)}${next}`;
}

export function progress(snap) {
  // Everything comes from ONE list_sessions page (owner, 2026-12-19: no wake, no transcript read): each row's
  // tags, title, session_status, status_bucket, task_summary and post_turn_summary. The meter is the
  // `task:<done>/<total>` tag, else a ` · 3/5` title postfix (taskMeter); plan cards and PR counts went stale.
  const lines = new Map();
  const loose = [];
  for (const s of (snap.sessions || []).filter(isLive)) {
    const t = tagsOf(s);
    // The command center and the desks own lanes, not lines: /fleet shows them.
    if (t.commandCenter || isDeskSession(t, s.title)) continue;
    if (!t.line) {
      loose.push(s);
      continue;
    }
    if (!lines.has(t.line)) lines.set(t.line, { sessions: [], planned: false });
    const l = lines.get(t.line);
    l.planned ||= Boolean(t.plan);
    l.sessions.push(s);
  }
  if (!lines.size && !loose.length) return { text: 'No live session outside the desks and the command center.', calls: [] };
  const out = [...lines].sort((a, b) => (a[0] < b[0] ? -1 : 1)).flatMap(([slug, l]) => lineRows(slug, l));
  if (loose.length) out.push(`no line tag (${loose.length})`, ...loose.map(looseRow));
  return { text: out.join('\n'), calls: [] };
}

// ── /queue, /confidence, /merge ────────────────────────────────────────────────────────────

export function queue(snap) {
  const rows = cardsOf(snap).filter((r) => r.pr.state === 'open' && !notReady(r.pr, r.card));
  const out = [];
  const groups = [
    ['VERY HIGH', (l) => l === 'VERY HIGH'],
    ['HIGH', (l) => l === 'HIGH'],
    ['lower', (l) => l !== 'VERY HIGH' && l !== 'HIGH'],
  ];
  out.push(`Merge-ready (${rows.length}):`);
  if (!rows.length) out.push('  none');
  for (const [name, test] of groups) {
    const g = rows.filter((r) => test(r.card.level));
    for (const r of g) out.push(`  ${name.padEnd(9)} #${r.n} ${clip(r.pr.title)}`);
  }
  // Ready but not asked again: queued, armed, or asked at this head.
  const held = cardsOf(snap).filter((r) => r.pr.state === 'open' && waiting(r.pr) && !notReady({ ...r.pr, queued: false, armed: false, asked: false }, r.card));
  if (held.length) {
    out.push(`Not asked again (${held.length}):`);
    for (const r of held) out.push(`  #${r.n} ${clip(r.pr.title, 36)}: ${r.pr.queued ? 'in the merge queue' : r.pr.armed ? 'auto-merge armed' : 'asked, waits for your word'}`);
  }
  const decisions = (snap.sessions || [])
    .filter(isLive)
    .filter((s) => tagsOf(s).needsOwner || summaryOf(s).status_category === 'need_input')
    .map((s) => `  ${nameOf(s)}: ${summaryOf(s).needs_action || summaryOf(s).status_detail || 'waits on you'}`);
  out.push(`Open decisions (${decisions.length}):`, ...(decisions.length ? decisions : ['  none']));
  const rank = (r) => (r.card.level === 'VERY HIGH' ? 0 : r.card.level === 'HIGH' ? 1 : 2);
  const ordered = [...rows].sort((a, b) => rank(a) - rank(b)); // stable: oldest first within a level
  if (rows.length > MAX_ASK) out.push(`One question asks ${MAX_ASK}; the other ${rows.length - MAX_ASK} wait for the next one.`);
  const calls = rows.length ? [mergeQuestionCall(ordered)] : [];
  return { text: out.join('\n'), calls };
}

/** What a miss is tagged with when no card on its PR names the kinds (cards from before 2026-12-20). */
export const NO_KIND = 'kind not on the card';

/**
 * How a PR's 🚦 cards went, from their bodies in posting order (workflow/pre-merge-card.md §Proof plan
 * first): the first card's level, the checker's first grade, the raise rounds the newest card names,
 * how many cards were posted, and the misses. A miss is a later card that rose above an earlier one
 * whose ceiling a session could have crossed (no `ceiling who`, or one that is neither the owner nor
 * a device): the first card was not the last, and the gap was the session's to close. Each miss is
 * tagged with the PR's kinds of work, from the newest card's `kinds` row (§Verification profiles), so
 * a kind that keeps missing shows up; a PR whose cards carry no `kinds` row tags its misses NO_KIND.
 */
export function cardHistory(bodies = []) {
  const cards = bodies.map((b) => ({
    level: readCard(b)?.level || null,
    first: LEVELS.find((l) => cardField(b, 'first grade').toUpperCase().startsWith(l)) || null,
    rounds: /^(\d+)\s+rounds?\b/i.exec(cardField(b, 'raised'))?.[1],
    who: cardField(b, 'ceiling who'),
    kinds: cardField(b, 'kinds'),
  }));
  if (!cards.length) return null;
  const rank = (l) => (l ? LEVELS.length - LEVELS.indexOf(l) : 0);
  let misses = 0;
  for (let i = 1; i < cards.length; i++) {
    const prev = cards[i - 1];
    if (rank(cards[i].level) > rank(prev.level) && !/^(owner|device:)/i.test(prev.who.trim())) misses++;
  }
  const last = cards[cards.length - 1];
  const kinds = [...cards].reverse().find((c) => c.kinds)?.kinds || NO_KIND;
  return { first: cards[0].level, graded: cards[0].first, rounds: Number(last.rounds || 0), cards: cards.length, misses, kinds };
}

/** `studio ui 2, export 1`: the misses by kind, most first. A PR spanning several kinds counts once for each. */
function missesByKind(hs) {
  const counts = {};
  for (const h of hs.filter((x) => x.misses)) {
    for (const k of (h.kinds || NO_KIND).split(/,\s*/)) counts[k] = (counts[k] || 0) + h.misses;
  }
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');
}

/** One line over every PR with a card history: first-card levels, raise rounds and misses. */
export function historyTally(histories, scope = 'open and merged in 2 days') {
  const hs = histories.filter(Boolean);
  if (!hs.length) return '';
  const by = LEVELS.map((l) => `${hs.filter((h) => h.first === l).length} ${l}`).join(' · ');
  const rounds = hs.reduce((a, h) => a + h.rounds, 0);
  const misses = hs.reduce((a, h) => a + h.misses, 0);
  const byKind = misses ? ` (${missesByKind(hs)})` : '';
  return `first cards (${hs.length} ${hs.length === 1 ? 'PR' : 'PRs'}, ${scope}): ${by}; raise rounds ${rounds}; misses ${misses}${byKind} (target: MEDIUM rare, misses 0)`;
}

const historyText = (h) =>
  h ? `  first: ${h.first || '?'}${h.graded && h.graded !== h.first ? ` (graded ${h.graded})` : ''}, ${h.rounds} ${h.rounds === 1 ? 'round' : 'rounds'}, ${h.cards} ${h.cards === 1 ? 'card' : 'cards'}${h.misses ? `, ${h.misses} ${h.misses === 1 ? 'miss' : 'misses'} (${h.kinds || NO_KIND})` : ''}` : '';

/**
 * The tally under an unasked /confidence (none when PRs are named): the open PRs' histories, and the merged PRs' when they were
 * read (snap.mergedHistory is null when they could not be, so the line says it covers open PRs only).
 */
function confidenceTally(snap, open, want) {
  if (want.length) return []; // a named PR gets its row, not the tally
  const merged = snap.mergedHistory || [];
  const tally = historyTally([...open.map((r) => r.pr.history), ...merged], snap.mergedHistory ? 'open and merged in 2 days' : 'open only');
  return tally ? [tally] : [];
}

export function confidence(snap, args = []) {
  const want = prArgs(args);
  const open = cardsOf(snap).filter((r) => r.pr.state === 'open' && (!want.length || want.includes(r.n)));
  // Unasked, only PRs with a card in today's format; the rest are counted on one line.
  const rows = want.length ? open : open.filter((r) => r.card?.level);
  const missing = want.filter((n) => !open.some((r) => r.n === n));
  const out = [];
  for (const { n, pr, card } of rows) {
    if (!card?.level) {
      out.push(`#${n}  ${card ? 'card unreadable (an older format)' : 'no card'}`);
      continue;
    }
    const cur = card.current ? 'current' : `stale (head ${short(pr.head)})`;
    const holder = holderOf(snap.sessions || [], n);
    let raise;
    if (card.level === 'VERY HIGH') raise = 'none needed';
    else if (!card.current) raise = holder ? `re-grade at the new head: ${nameOf(holder)}` : 're-grade at the new head: no live session holds it';
    else if (/^\s*(nothing|none|n\/a)\b/i.test(card.raiseIt)) raise = `not possible: ${card.limitedBy || 'nothing left to raise'}`;
    else raise = holder ? `yes, by ${nameOf(holder)}: ${card.raiseIt}` : `yes (${card.raiseIt}), but no live session holds it`;
    out.push(`#${n}  ${card.level || '?'}  limited by: ${card.limitedBy || '?'}  card: ${cur}  raise: ${raise}${historyText(pr.history)}`);
  }
  for (const n of missing) out.push(`#${n}  not an open PR in the snapshot`);
  const rest = open.filter((r) => !rows.includes(r)).map((r) => `#${r.n}`);
  if (rest.length) out.push(`${rest.length} more open PR(s) have no readable card: ${rest.join(' ')}`);
  if (!out.length) out.push('No open PR.');
  out.push(...confidenceTally(snap, open, want));
  return { text: out.join('\n'), calls: [] };
}

export function merge(snap, args = []) {
  const veryHigh = args.join(' ').toLowerCase().replace(/\s+/g, ' ').trim() === 'very high';
  const want = prArgs(args);
  if (!veryHigh && !want.length) return { text: 'merge needs PR numbers (#N …) or "very high".', calls: [] };
  const all = cardsOf(snap);
  const picked = veryHigh ? all.filter((r) => r.pr.state === 'open' && r.card?.level === 'VERY HIGH') : all.filter((r) => want.includes(r.n));
  const ready = picked.filter((r) => !notReady(r.pr, r.card));
  const askedNow = ready.slice(0, MAX_ASK);
  const out = [];
  for (const r of picked) {
    const why = notReady(r.pr, r.card);
    out.push(why ? `#${r.n}  not asked: ${why}` : `#${r.n}  ${r.card.level}  head ${short(r.pr.head)}  ready`);
  }
  for (const n of want.filter((n) => !all.some((r) => r.n === n))) out.push(`#${n}  not asked: not in the snapshot`);
  if (!picked.length && veryHigh) out.push('No open PR has a VERY HIGH card.');
  if (ready.length > MAX_ASK) out.push(`One question asks ${MAX_ASK}; the other ${ready.length - MAX_ASK} wait for the next one.`);
  out.push(ready.length ? 'Ask with the merge question below, sent exactly as built. Nothing merges on this word alone.' : 'Nothing to ask.');
  return { text: out.join('\n'), calls: askedNow.length ? [mergeQuestionCall(askedNow)] : [] };
}

// ── /raise ─────────────────────────────────────────────────────────────────────────────────

export const RAISE_MESSAGE = (n) => `raise #${n}: run the raise loop (engineering/workflow/pre-merge-card.md §The raise loop) and add the gap to the proof plan, then post the new card and send card ready.`;

export function raise(snap, args = []) {
  const want = prArgs(args);
  const rows = cardsOf(snap).filter((r) => r.pr.state === 'open' && (want.length ? want.includes(r.n) : r.card && r.card.level !== 'VERY HIGH'));
  const out = [];
  const calls = [];
  for (const { n, card } of rows) {
    const holder = holderOf(snap.sessions || [], n);
    if (card?.level === 'VERY HIGH' && card.current) out.push(`#${n}  already VERY HIGH; not asked`);
    else if (!holder) out.push(`#${n}  no live session holds it; not asked`);
    else {
      out.push(`#${n}  asked: ${nameOf(holder)}`);
      calls.push(`CALL send_message ${holder.id} ${JSON.stringify(RAISE_MESSAGE(n))}`);
    }
  }
  if (!out.length) out.push('No PR below VERY HIGH.');
  return { text: out.join('\n'), calls };
}

// ── /checkpoint, /rotate, /archive: a target, a plan, and "go" ─────────────────────────────

/** Split the arguments into the target and whether the owner said go. */
export function targetArgs(args = []) {
  const go = args.some((a) => String(a).toLowerCase() === 'go');
  const rest = args.filter((a) => String(a).toLowerCase() !== 'go');
  return { go, target: rest.join(' ').trim() };
}

/** The live sessions a target names: all (empty), the holder of #N, or a title match. */
export function sessionsFor(snap, target) {
  const live = (snap.sessions || []).filter(isLive);
  if (!target) return live;
  const n = prArgs([target]);
  if (n.length) return live.filter((s) => n.some((x) => tagsOf(s).prs.includes(x)));
  const t = target.toLowerCase();
  return live.filter((s) => (s.title || '').toLowerCase().includes(t) || s.id === target);
}

/** A desk, the command center and a pinned session are never archived or rotated. */
export function protectedReason(s) {
  const t = tagsOf(s);
  if (t.commandCenter) return 'the command center';
  if ((s.tags || []).includes('ui:pinned')) return 'pinned';
  if (isDeskSession(t, s.title)) return 'a desk';
  return '';
}

/** The PR a session holds (its first pr:<N> tag) with its living comment read. */
function prOf(snap, s) {
  const n = tagsOf(s).prs[0];
  const pr = n ? snap.prs?.[n] : null;
  return { n, pr, living: pr?.living?.body ? parseLiving(pr.living.body) : null };
}

/** Is the living comment current: its head is the PR's head. */
export function livingCurrent(pr, living) {
  if (!pr || !living?.head || !pr.head) return false;
  return pr.head.startsWith(living.head) || living.head.startsWith(short(pr.head));
}

export const CHECKPOINT_MESSAGE = 'checkpoint now: push, then edit the living comment (relay.md §Checkpoint rules, HARD RULE #35).';

export function checkpoint(snap, args = []) {
  const { go, target } = targetArgs(args);
  const out = [];
  const calls = [];
  for (const s of sessionsFor(snap, target)) {
    const { n, pr, living } = prOf(snap, s);
    if (!n) {
      out.push(`${nameOf(s)}  no PR`);
      continue;
    }
    const current = livingCurrent(pr, living);
    const state = living?.pause ? 'parked (usage)' : living?.gate ? 'parked at the gate' : living?.released ? 'released' : 'held';
    const pushed = pr?.pushed_at ? pr.pushed_at.slice(0, 16).replace('T', ' ') : 'unknown';
    const verdict = current ? 'current' : isWorking(s) ? 'stale: ask' : 'stale, idle: not woken';
    const at = living?.checkpoint ? ` @ ${living.checkpoint.slice(0, 16).replace('T', ' ')}` : '';
    out.push(`${nameOf(s)}  #${n}  pushed ${pushed}  living: ${living ? `${state}${at}` : 'none'}  ${verdict}`);
    if (go && !current && isWorking(s)) calls.push(`CALL send_message ${s.id} ${JSON.stringify(CHECKPOINT_MESSAGE)}`);
  }
  if (!out.length) out.push(`No live session matches "${target}".`);
  if (!go && out.length) out.push('Say "go" to ask each working, stale session to checkpoint.');
  return { text: out.join('\n'), calls };
}

/** relay.md §Session rotation: the prices, kept there; mirrored here and tested against that text. */
export const ROTATION = { freshTokens: 50_000, cacheReadPerMillion: 0.2, restartUsd: 1, defaultCallsLeft: 10 };

/** Calls left at which a restart pays for itself, or null when the context is no bigger than fresh. */
export function breakEven(tokens) {
  const extra = tokens - ROTATION.freshTokens;
  if (!Number.isFinite(extra) || extra <= 0) return null;
  return Math.ceil(ROTATION.restartUsd / ((extra * ROTATION.cacheReadPerMillion) / 1e6));
}

export const ROTATE_MESSAGE = 'rotate: run npm run self-check on your own get_session; on ROTATE, start your successor (relay.md §Session rotation) and reply "rotated #N → <session id>".';

export function rotate(snap, args = []) {
  const { go, target } = targetArgs(args);
  const out = [];
  const calls = [];
  for (const s of sessionsFor(snap, target)) {
    const tokens = s.external_metadata?.context_usage?.used_tokens;
    const be = breakEven(tokens);
    const { pr, living } = prOf(snap, s);
    const sum = summaryOf(s);
    const atCheckpoint = livingCurrent(pr, living) && !isWorking(s) && ['completed', 'need_input'].includes(sum.status_category);
    const left = snap.facts?.[s.id]?.callsLeft ?? ROTATION.defaultCallsLeft;
    const guard = protectedReason(s);
    let verdict;
    if (guard) verdict = `never rotated (${guard})`;
    else if (!Number.isFinite(tokens)) verdict = 'finish where it is (context not read)';
    else if (!atCheckpoint) verdict = 'not at a checkpoint';
    else if (be !== null && left >= be) verdict = 'rotate';
    else verdict = 'finish where it is';
    const ctx = Number.isFinite(tokens) ? `${Math.round(tokens / 1000)}k` : '?';
    out.push(`${nameOf(s)}  context ${ctx}  break-even ${be ?? '—'} calls (left ~${left})  ${verdict}`);
    if (go && verdict === 'rotate') calls.push(`CALL send_message ${s.id} ${JSON.stringify(ROTATE_MESSAGE)}`);
  }
  if (!out.length) out.push(`No live session matches "${target}".`);
  const n = out.filter((l) => l.endsWith('  rotate')).length;
  const b = snap.budget;
  out.push(`${n} rotation(s) = ${n} new session(s)${b ? `; today ${b.started} of ${b.cap} started, ${b.started + n} after` : '; today\'s budget not given'}.`);
  if (!go && n) out.push('Say "go" to ask them; each starts its own successor and replies "rotated".');
  return { text: out.join('\n'), calls };
}

/**
 * The archive facts the snapshot itself can settle, so the command center reads nothing twice:
 * `prsDone` (every PR the session's pr:<N> tags name is merged or closed, as read on GitHub),
 * `liveChildren` (live sessions whose parent it is) and `batonsHeld` (open PRs whose living
 * comment names it as holder and is not released). `logged` (nothing lives only in chat) needs
 * a reading of the session's briefs, so it comes only from `snap.facts`; unread, it fails.
 * A fact given in `snap.facts` wins over a derived one.
 */
/**
 * Whether `child` is the successor a rotated worker handed a PR to: the parent carries `handed:N` and the
 * child holds `pr:N` (relay.md §Session rotation, step 2). That one live child does not keep the parent
 * (fleet.md §Desks, Auto-archive check 6).
 */
function isSuccessor(parent, child) {
  const handed = (parent.tags || []).filter((t) => /^handed:\d+$/.test(t)).map((t) => Number(t.slice(7)));
  return handed.some((n) => tagsOf(child).prs.includes(n));
}

export function deriveFacts(snap, s) {
  const prs = tagsOf(s).prs;
  const known = prs.every((n) => snap.prs?.[n]?.state);
  const derived = {
    prsDone: known ? prs.every((n) => ['merged', 'closed'].includes(snap.prs[n].state)) : undefined,
    liveChildren: (snap.sessions || []).filter((c) => isLive(c) && c.parent_session_id === s.id && !isSuccessor(s, c)).length,
    // A held baton is the baton's own verdict (tools/relay-core.js), never the living comment's text alone.
    batonsHeld: known && prs.every((n) => snap.prs[n].state !== 'open' || snap.prs[n].holder)
      ? prs.filter((n) => {
          const pr = snap.prs[n];
          return pr.state === 'open' && batonOf(snap, pr).holder === s.id;
        }).length
      : undefined,
  };
  return { ...derived, ...(snap.facts?.[s.id] || {}) };
}

/**
 * The baton on an open PR as `npm run baton -- status` reads it, from no session's seat: `{state, holder}`
 * with holder null unless the baton is held. A released baton at the tip, or a holder the snapshot shows
 * archived, holds nothing (engineering/workflow/relay.md §Relay rule 3).
 */
export function batonOf(snap, pr) {
  // An open PR whose holder was not read (missing or null: a tip GitHub's commit list did not hold) is
  // unknown, never "no commits beyond main": callers check `pr.holder` first, and this throws if they do not.
  if (pr.state === 'open' && !pr.holder) throw new Error('batonOf: the PR\'s holder was not read');
  const head = pr.holder ? { sha: pr.head, session: pr.holder.session, actor: pr.holder.actor } : null;
  const living = trustedLiving(pr.living?.body ? parseLiving(pr.living.body) : null, pr.living, head);
  const row = head?.session ? (snap.sessions || []).find((x) => x.id === head.session) : null;
  const v = batonVerdict({ head, living, me: null, holderArchived: Boolean(row && !isLive(row)) });
  return { state: v.state, holder: v.state === 'held' ? v.holder : null };
}

/** fleet.md "When a session can be archived": the four checks, each pass or fail. */
export function archiveChecks(s, facts = {}) {
  const v = archiveVerdict(s, { prsDone: facts.prsDone, liveChildren: facts.liveChildren, batonsHeld: facts.batonsHeld });
  const has = (re) => v.keep.some((k) => re.test(k));
  const guard = protectedReason(s);
  return {
    done: !has(/not merged or closed|not completed|needs_action|not idle|waits on the owner/),
    chat: facts.logged === true,
    pushed: !has(/unpushed_work|current_branches|baton/),
    free: !guard && !has(/live child|command center|a desk|pinned/),
  };
}

export function archive(snap, args = []) {
  const { go, target } = targetArgs(args);
  const out = [];
  const calls = [];
  const mark = (ok) => (ok ? 'pass' : 'FAIL');
  for (const s of sessionsFor(snap, target)) {
    const guard = protectedReason(s);
    if (guard) {
      out.push(`${nameOf(s)}  never archived (${guard})`);
      continue;
    }
    const c = archiveChecks(s, deriveFacts(snap, s));
    const failing = [['work done', c.done], ['nothing only in chat', c.chat], ['nothing unpushed', c.pushed], ['nothing depends on it', c.free]].filter(([, ok]) => !ok);
    const verdict = failing.length ? `stays: ${failing.map(([name]) => name).join(', ')}` : 'archive';
    out.push(`${nameOf(s)}  done ${mark(c.done)} · chat ${mark(c.chat)} · pushed ${mark(c.pushed)} · free ${mark(c.free)}  ${verdict}`);
    if (go && !failing.length) calls.push(`CALL archive_session ${s.id}`);
  }
  if (!out.length) out.push(`No live session matches "${target}".`);
  if (!go && out.some((l) => l.endsWith('  archive'))) out.push('Say "go" to archive the sessions that pass all four.');
  return { text: out.join('\n'), calls };
}

// ── Boot: the command center's cold start ─────────────────────────────────────────────────

/**
 * Stale claims a cold start must not act on (#4058 S1). Each finding says what to do instead.
 * - stale card: a 🚦 card that does not name the PR's head (the same reading as /queue).
 * - no artifact: a `ran` line where the agent claims a device or browser run and shows no artifact,
 *   or says only that it is fine with no number at all (HARD RULE #23; `unproven` below).
 * - expired approval: a PR armed or queued before its head was last pushed (`armed_at` before
 *   `head_pushed_at`, both read by tools/cc-query.mjs), so the word that armed it covered another head.
 *   Owner words typed in an earlier command center never carry over: merging.md §Merging asks again.
 * @returns {{kind: 'stale card'|'no artifact'|'expired approval', n: number, text: string}[]}
 */
export function staleClaims(snap) {
  const out = [];
  for (const { n, pr, card } of cardsOf(snap)) {
    if (pr.state !== 'open') continue;
    if (card && !card.current) out.push({ kind: 'stale card', n, text: `#${n} card does not name head ${short(pr.head)}: ask its session to re-grade; never merge on it` });
    const ran = card ? cardField(pr.card.body, 'ran') : '';
    if (unproven(ran)) out.push({ kind: 'no artifact', n, text: `#${n} card says "${clip(ran, 40)}" with no artifact: treat it as UNVERIFIED and ask for the artifact (#23)` });
    if ((pr.armed || pr.queued) && pr.armed_at && pr.head_pushed_at && Date.parse(pr.head_pushed_at) > Date.parse(pr.armed_at) + PUSH_MARGIN_MS) {
      out.push({ kind: 'expired approval', n, text: `#${n} was ${pr.queued ? 'queued' : 'armed'} before its head ${short(pr.head)} was pushed: node tools/stop-merges.mjs ${n}, then ask about this head` });
    }
  }
  return out;
}

/**
 * The margin a push must beat to count as after the arm: the head's first check suite, which stands
 * for the push, can be created seconds after it. tools/arm-batch.mjs `PUSH_MARGIN_MS`, the same value.
 */
export const PUSH_MARGIN_MS = 120_000;

/**
 * When the PR's current arm began, from its timeline (oldest first): the first `auto_*_enabled` since
 * the last `auto_merge_disabled`, else the current merge-queue entry's `added_to_merge_queue`. On this
 * repository auto-merge queues a PR minutes after the arm, so the queue entry alone would hide an arm
 * made before a push (arm on A, push B, B queued). Null when nothing is armed or queued. PURE.
 */
export function armedAt(events) {
  let auto = null;
  let queue = null;
  for (const e of events || []) {
    const ev = e?.event || '';
    if (/^auto_(merge|squash|rebase)_enabled$/.test(ev)) auto ??= e.created_at;
    else if (ev === 'auto_merge_disabled') auto = null;
    else if (ev === 'added_to_merge_queue') queue ??= e.created_at;
    else if (ev === 'removed_from_merge_queue') queue = null;
  }
  return auto || queue || null;
}

/** A device or browser named in the line: the agent says it ran there. */
const SURFACE_CLAIM = /\b(i?phones?|ipads?|android|safari|webkit|firefox|gecko|chrome|edge|windows|macos|real devices?|tablets?)\b/i;
/** A device, OS or browser name followed by its model or version number. */
const MODEL_NUMBER = /\b(i?phones?|ipads?( (air|pro|mini))?|ios|ipados|android|macos|windows|safari|chrome|firefox|edge|pixel|galaxy)\s+\d+(\.\d+)*\b/gi;
/** Only "it is fine". */
const FINE_ONLY = /\b(all good|looks good|works( fine)?|fine|ok|okay|no issues|correct(ly)?|as expected)\b/i;
/** The owner's own run counts, named first: "your iPhone: export and print saved" (#4044). */
const OWNERS = /^\s*(your|the owner'?s|owner'?s)\s+\w+/i;
/**
 * An artifact: a link, a capture file, a commit (hex with a letter), a count of runs such as 10/10 or
 * 48 checks (a count of surfaces, "5 browsers", is not one), or evidence placed in the PR body.
 */
const ARTIFACT = /https?:\/\/|\b[\w./-]+\.(png|jpe?g|pdf|webm|mp4|log|txt|json|html)\b|\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b|\b\d+\s*\/\s*\d+\b|\b\d+\s+(tests?|checks?|runs?|specs?|goldens?|claims?|slides?|decks?)\b|\b(in|on) (the )?PR( body)?\b/i;

/**
 * Does a `ran` line claim more than it shows? With no artifact: true when it says only that it is
 * fine ("tested on a real iPhone and iPad, all good"), or names a device or browser with no number at
 * all ("checked in Firefox and WebKit"). Tuned on 28 merged cards (#3890 to #4059) and checked on 56
 * more (#3869 to #3941), test/fixtures/cold-start/real-ran.json: it flags 1 of the 84, #3938, "phone
 * and desktop start-up runs against main", which names a phone run and shows nothing from it. PURE.
 */
export function unproven(ran) {
  if (!ran || OWNERS.test(ran)) return false;
  if (ARTIFACT.test(ran)) return false;
  // A model or version number ("iPhone 15", "iOS 18") is part of the device's name, not a count.
  const sansModels = ran.replace(MODEL_NUMBER, '');
  return FINE_ONLY.test(ran) || (SURFACE_CLAIM.test(ran) && !/\d/.test(sansModels));
}

/** The board's order, loudest first (the /fleet skill's buckets). */
const BUCKETS = [
  ['needs you', (s) => tagsOf(s).needsOwner || summaryOf(s).status_category === 'need_input' || /BLOCKED/.test(s.status_bucket || '')],
  ['failed', (s) => /FAILED/.test(s.status_bucket || '') || summaryOf(s).status_category === 'failed'],
  ['working', (s) => isWorking(s)],
  ['review-ready', (s) => /REVIEW_READY/.test(s.status_bucket || '') || tagsOf(s).prs.some((n) => s._open?.has(n))],
  ['idle', () => true],
];
const BOARD_MAX = 24;

/** The UTC day of an ISO time, for "started today". */
const dayOf = (iso) => String(iso || '').slice(0, 10);

/**
 * `npm run cc:boot`: the command center's live state in about 2k tokens, from the same snapshot as the
 * shortcut words. It replaces reading the board, the queue and the budgets from prose at a cold start;
 * the rules stay in engineering/roles/command-center.md and the docs it links. Ends with NEXT: the one
 * action to take first.
 */
/**
 * The open PRs whose baton holder no session read saw, when the read stopped early (`sessions_stop`,
 * tools/cc-snapshot.mjs STOP). Pages run newest-created first, so a holder created long ago can sit
 * below the stop; cc:boot refuses until each has a get_session read. PURE.
 * @returns {{pr: number, session: string}[]}
 */
export function unseenHolders(snap) {
  if (!snap.sessions_stop) return [];
  const seen = new Set((snap.sessions || []).map((s) => s.id));
  if (snap.me) seen.add(snap.me);
  const read = new Set(snap.read_below_stop || []);
  return Object.entries(snap.prs || {})
    .filter(([, p]) => p.state === 'open' && p.holder?.session && !seen.has(p.holder.session) && !read.has(p.holder.session))
    .map(([n, p]) => ({ pr: Number(n), session: p.holder.session }));
}

export function boot(snap) {
  const live = (snap.sessions || []).filter(isLive);
  const open = new Set(Object.entries(snap.prs || {}).filter(([, p]) => p.state === 'open').map(([n]) => Number(n)));
  const out = [`BOOT · command center · ${snap.now}`];

  // Role: one command center, claimed only when free (.claude/skills/fleet/SKILL.md, "One command center").
  const holders = live.filter((s) => tagsOf(s).commandCenter);
  const mine = holders.length === 1 && snap.me && holders[0].id === snap.me;
  let role;
  if (!holders.length && snap.sessions_stop) role = 'free as far as read: the read stopped at an all-archived page, and a command center bound to no scheduled task below it would not show';
  else if (!holders.length) role = 'free: tag this session command-center and ui:pinned on its first board';
  else if (mine) role = 'yours';
  else if (holders.length > 1) role = `held by ${holders.length} live sessions (${holders.map((s) => s.id).join(', ')}): ask the owner which one is the command center`;
  else role = `held by ${clip(nameOf(holders[0]), 34)} [${holders[0].id}]${snap.me ? '' : ' (this session\'s id is unknown)'}`;
  out.push(`ROLE ${role}`);
  const readOnly = holders.length > 0 && !mine;

  // Board
  const rows = live.filter((s) => !tagsOf(s).commandCenter).map((s) => {
    const bucket = BUCKETS.find(([, test]) => test({ ...s, _open: open }))[0];
    const prs = tagsOf(s).prs.filter((n) => open.has(n)).map((n) => `#${n}`).join(' ');
    const sum = summaryOf(s);
    const detail = sum.needs_action || sum.status_detail || sum.recent_action || '';
    return { bucket, line: `  ${bucket.padEnd(12)} ${clip(nameOf(s), 34)}${prs ? ` ${prs}` : ''}${detail ? `: ${clip(detail, 48)}` : ''} [${s.id}]` };
  });
  rows.sort((a, b) => BUCKETS.findIndex(([k]) => k === a.bucket) - BUCKETS.findIndex(([k]) => k === b.bucket));
  out.push(`BOARD (${rows.length} live)`, ...(rows.length ? rows.slice(0, BOARD_MAX).map((r) => r.line) : ['  none']));
  if (rows.length > BOARD_MAX) out.push(`  … ${rows.length - BOARD_MAX} more idle: /fleet for all`);

  // Owner questions. Fail closed: what was not read prints "not read", never "none" (the command
  // center's live run, 2026-12-12: 0 shown, at least 5 open). A session row with no post_turn_summary
  // was not read, and the ❓ items the command center holds come only from `snap.asks`.
  const others = live.filter((s) => !tagsOf(s).commandCenter);
  // The ❓ cards on open PRs are read from GitHub, so a fresh command center that never received the
  // old one's `ask #N` lines still sees them (decision-card.md: the card on the PR is the durable copy).
  // A card is never edited once answered (decision-card.md), so one the PR's living comment has since
  // answered (an OWNER ANSWERS list in a comment edited after the card) is shown apart and not asked again.
  const cardRows = cardsOf(snap)
    .filter((r) => r.pr.state === 'open' && r.pr.decision?.body)
    .map((r) => {
      const d = r.pr.decision;
      const subject = ((/❓ Decisions — (.+)/.exec(d.body) || [])[1] || 'decision').replace(new RegExp(`^#${r.n}\\b\\s*`), '');
      const waiting = cardField(d.body, 'waiting');
      const lv = r.pr.living;
      const answered = Boolean(lv?.at && d.at && Date.parse(lv.at) > Date.parse(d.at) && livingLists(lv.body)['OWNER ANSWERS']?.length);
      return { answered, line: `  ❓ #${r.n} ${clip(subject, 36)}${waiting ? `: ${waiting}` : ''} (card of ${String(d.at || '').slice(0, 10) || '?'})` };
    });
  const cards = cardRows.filter((c) => !c.answered).map((c) => c.line);
  const answeredCards = cardRows.filter((c) => c.answered).map((c) => `${c.line.replace(/^ {2}❓/, '  answered?')}: its living comment, edited after the card, lists owner answers; read it before asking`);
  const asks = [
    ...others
      // A list_sessions row says it waits on the owner by `status_bucket: BLOCKED`, with no `status_category`
      // (the live run, 2026-12-12: 7 desks blocked on the owner, 0 counted). The BOARD's "needs you" agrees.
      .filter((s) => tagsOf(s).needsOwner || summaryOf(s).status_category === 'need_input' || /BLOCKED/.test(s.status_bucket || ''))
      .map((s) => `  ${clip(nameOf(s), 34)}: ${clip(summaryOf(s).needs_action || summaryOf(s).status_detail || 'waits on you', 60)}`),
    ...cards,
    ...(snap.asks || []).map((a) => `  ${clip(typeof a === 'string' ? a : `${a.from || '❓'}: ${a.ask || ''}`, 96)}`),
  ];
  // A working session is not waiting on anyone, so its missing summary hides no question (14 of 24 live rows had none).
  const unreadRows = others.filter((s) => !s.post_turn_summary && !s.external_metadata?.post_turn_summary && !isWorking(s));
  const unread = [
    ...(unreadRows.length ? [`  not read for ${unreadRows.length} session(s): their rows carry no post_turn_summary; read each with get_session`] : []),
    ...(snap.asks ? [] : ['  not read: the ❓ items sent to the command center; add them to the snapshot as `asks`']),
  ];
  out.push(`OWNER QUESTIONS (${asks.length}${unread.length || answeredCards.length ? ' found, more to check' : ''})`, ...asks, ...answeredCards, ...unread, ...(asks.length || unread.length || answeredCards.length ? [] : ['  none']));

  // Ready merges, then armed and queued
  const all = cardsOf(snap).filter((r) => r.pr.state === 'open');
  const rank = (r) => LEVELS.indexOf(r.card.level);
  // A PR whose card claims a run with no artifact is not ready: its level rests on an unchecked claim.
  const stale = staleClaims(snap);
  const noArtifact = new Set(stale.filter((c) => c.kind === 'no artifact').map((c) => c.n));
  const ready = all.filter((r) => !notReady(r.pr, r.card) && !noArtifact.has(r.n)).sort((a, b) => rank(a) - rank(b));
  out.push(`READY MERGES (${ready.length})`, ...(ready.length ? ready.map((r) => `  ${r.card.level.padEnd(9)} #${r.n} ${clip(r.pr.title)} @ ${short(r.pr.head)}`) : ['  none']));
  const held = all.filter((r) => r.pr.queued || r.pr.armed);
  out.push(`ARMED OR QUEUED (${held.length})`, ...(held.length ? held.map((r) => `  #${r.n} ${r.pr.queued ? 'in the merge queue' : 'auto-merge armed'} @ ${short(r.pr.head)}`) : ['  none']));

  // Stale claims
  out.push(`STALE CLAIMS (${stale.length})`, ...(stale.length ? stale.map((c) => `  ${c.kind}: ${c.text}`) : ['  none']));
  // A baton holder get_session reported gone (below the stop): the PR has no session to drive it.
  const gone = new Set(snap.gone || []);
  const orphaned = Object.entries(snap.prs || {}).filter(([, p]) => p.state === 'open' && gone.has(p.holder?.session));
  if (orphaned.length) out.push(`HOLDER GONE (${orphaned.length})`, ...orphaned.map(([n, p]) => `  #${n} ${clip(p.title || '')}: its session ${p.holder.session} is gone; hand it over or close it`));

  // Scheduled tasks
  // The command center's own tasks: those bound to the role's holder (or this session). Workers' check-ins are theirs.
  const owner = holders.length === 1 ? holders[0].id : snap.me;
  const enabled = (snap.triggers || []).filter((t) => t.enabled !== false);
  const tasks = enabled.filter((t) => !t.persistent_session_id || t.persistent_session_id === owner);
  const elsewhere = enabled.length - tasks.length;
  if (!Array.isArray(snap.triggers)) out.push('SCHEDULED TASKS not read: add list_triggers to the snapshot as `triggers` before you create any');
  else {
    out.push(
      `SCHEDULED TASKS (${tasks.length})`,
      ...(tasks.length ? tasks.map((t) => `  ${clip(t.name || t.id, 40)}: next ${t.next_run_at || 'never'}`) : ['  none: the check-in is not running (.claude/skills/fleet/SKILL.md, "Auto-archive")']),
      ...(elsewhere ? [`  and ${elsewhere} bound to other sessions`] : []),
    );
  }
  // A command center's own task left bound to another session (a rotation that did not move it): re-bind
  // it, never create a second one (fleet.md, "The command center's scheduled tasks move with the role").
  // Each role task by name: a check-in stranded on an old session while the usage watch moved still counts.
  const ROLE_TASKS = [/^command center check-in/i, /^usage watch/i];
  const stranded = ROLE_TASKS.flatMap((re) => (tasks.some((t) => re.test(t.name || '')) ? [] : enabled.filter((t) => re.test(t.name || ''))));
  if (stranded.length) {
    const where = [...new Set(stranded.map((t) => t.persistent_session_id))].map((id) => `${id}${(snap.sessions || []).some((x) => x.id === id && isLive(x)) ? '' : ' (not live)'}`);
    out.push(`  ${stranded.length} command-center task(s) bound to ${where.join(', ')}: move them here; do not create new ones`);
  }

  // Budgets: sessions started today, the command center's own and each desk's (fleet.md §Desks)
  const today = dayOf(snap.now);
  const started = (snap.sessions || []).filter((s) => dayOf(s.created_at) === today);
  const desks = new Map();
  for (const s of started) {
    const m = (s.tags || []).map((t) => /^origin:desk-([a-z0-9-]+)$/.exec(t)).find(Boolean);
    if (m) desks.set(m[1], (desks.get(m[1]) || 0) + 1);
  }
  const cc = snap.budget ? `${snap.budget.started}/${snap.budget.cap}` : `${started.filter((s) => (s.tags || []).includes('origin:command-center')).length}/2+3`;
  out.push(`BUDGETS today: command center ${cc}${[...desks].sort().map(([d, k]) => ` · ${d} ${k}/4`).join('')}`);
  if (snap.usage && Number.isFinite(snap.usage.utilization)) out.push(`USAGE ${Math.round(snap.usage.utilization * 100)}% of the week, resets ${snap.usage.resets_at || '?'}`);

  // Next: the first action, in the order a stale claim, an owner question, a merge would cost most if missed
  let next;
  if (readOnly) next = 'stay read-only: tag, arm, start and act on nothing until the owner says in this session that it is the command center (.claude/skills/fleet/SKILL.md, "One command center"); then untag the old holder in the same step';
  else if (stale.length) next = `act on none of the ${stale.length} stale claim(s) above; route each as its line says, then look again`;
  // Unread owner questions come before any round: asking now would need a second round for them.
  // An "answered?" card is a hint, not a verdict (live, #4006: the living comment's answers were a takeover,
  // not the card's), so it is read like an unread part: never skipped, never asked twice.
  else if (unread.length || answeredCards.length) next = 'read what OWNER QUESTIONS marks not read or answered?, then ask everything in ONE round';
  else if (asks.length) next = 'put the open owner questions to the owner in ONE AskUserQuestion round (command-center.md, "a blocker or a ❓ card arrives")';
  else if (ready.length) next = `run /queue and send its merge question as built (${ready.length} ready)`;
  else if (!Array.isArray(snap.triggers)) next = 'read list_triggers before you create any scheduled task';
  else if (stranded.length) next = 'move the command center\'s scheduled tasks to this session (fleet.md, "The command center\'s scheduled tasks move with the role"); create none';
  else if (!tasks.length) next = 'create the check-in (.claude/skills/fleet/SKILL.md, "Auto-archive"), then wait for the owner';
  else next = 'nothing waits on you: wait for the owner or the next check-in';
  out.push(`NEXT ${next}`);
  return out.join('\n');
}

// ── Dispatch ───────────────────────────────────────────────────────────────────────────────

const HANDLERS = {
  fleet: () => ({ text: 'fleet: run the /fleet skill; the board is built by `npm run card` from its YAML, unchanged.', calls: [] }),
  meter,
  progress,
  queue,
  confidence,
  merge,
  raise,
  checkpoint,
  rotate,
  archive,
  // The oracle (tools/oracle-core.mjs): the pass, or `ledger` for one block per line of work.
  oracle: (snap, args) => {
    const all = args.includes('all');
    return { text: args.includes('ledger') ? ledger(snap, { all }) : pass(snap, { all }).text, calls: [] };
  },
};

/**
 * Answer one shortcut. `input` is what the owner typed after the slash or alone: the first
 * word(s) name the shortcut (an alias may be two words: "what's pending"), the rest are args.
 * Returns { word, text, calls } where `calls` lists exactly what the skill does next.
 */
export function answer(input, snap) {
  const parts = String(input || '').trim().split(/\s+/).filter(Boolean);
  for (let k = Math.min(2, parts.length); k >= 1; k--) {
    const word = resolveWord(parts.slice(0, k).join(' '));
    if (word) {
      const r = HANDLERS[word](snap, parts.slice(k));
      return { word, ...r };
    }
  }
  return { word: null, text: unknownWord(input), calls: [] };
}

/** The text the skill pastes: the answer, then a CALLS block when there is anything to do. */
export function render(r) {
  return r.calls.length ? `${r.text}\n\nCALLS\n${r.calls.join('\n')}` : r.text;
}
