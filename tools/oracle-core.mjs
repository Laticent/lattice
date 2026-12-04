/**
 * The oracle: one view of the whole fleet's work, so two sessions do not build the same thing,
 * build on code that is about to change, or wait on a gate that already opened (owner, 2026-12-01,
 * event 7dc70b5e-3811-47e2-ab7a-d80550b4d718: "approve oracle").
 *
 * PURE. Every input arrives in one snapshot (`OracleSnap` below); tools/oracle.mjs and
 * tools/cc-query.mjs read GitHub, git and the files, and pass it in.
 *   - `ledger(snap)`: each line of work: its goal, sessions, open PRs, files, what it waits on
 *     and what depends on it. Built on demand, never committed.
 *   - `pass(snap)`: at most ~25 lines under six headings, each item tagged `decide` (the owner) or
 *     `route` (the command center): overlaps, duplicate goals, stale plans, work about to be
 *     superseded, expired facts, gates that just opened. It also flags a feature PR a merged raise
 *     named (`raise-for: #N`) that then closed unmerged.
 *   - `priorHits(sources, words)`: where earlier work on the same words is written down.
 * Goals are data: the living comment's BATON block carries `goal:`, `waits on:` and `unblocks:`
 * (tools/relay-core.js `parseLiving`); a 🗺️ plan card carries the same fields.
 * Contract: engineering/workflow/fleet.md §🔮 Oracle.
 *
 * @typedef {object} OracleSnap
 * @property {string} now ISO time
 * @property {object[]} [sessions] get_session records: id, title, tags
 * @property {Record<string, {title: string, state: string, head?: string, created_at?: string,
 *   merged_at?: string|null, pushed_at?: string|null, living?: {body: string}|null,
 *   closed_at?: string|null, plan?: {body: string, at?: string}|null}>} prs open PRs, and the closed ones something names, by number
 * @property {{where: number, at: string, body: string}[]} [planCards] plans kept on issues a session's `plan:issue-N` tag names
 * @property {{prs: {number: number, files?: string[]}[], pairs: {a: number, b: number, files: string[]}[]}} [overlap]
 *   `npm run conflicts -- --json`
 * @property {{number: number, merged_at: string, files: string[]}[]} [merged] PRs merged lately, with their files
 * @property {{raise: number, feature: number}[]|null} [raises] merged raise PRs and the feature PR each names
 * @property {number[]} [unreadPrs] PRs a plan row or a `waits on` line names that could not be read
 * @property {Record<string, string>} [unread] why a source could not be read, by heading; its value is null in the snapshot
 * @property {{key: string, text: string, expires: string, source: string}[]} [facts] the shared facts (oracle PR 2)
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseLiving } = require('./relay-core.js');
const { parseTags } = require('./fleet-meta.js');

const MAX_PER_HEADING = 3;
/** Work is active when its PR was pushed in the last week; older open PRs are the stale desk's, not the oracle's. */
const ACTIVE_DAYS = 7;

const tagsOf = (s) => parseTags(Array.isArray(s?.tags) ? s.tags : []);
/** `2026-11-30 15:11 UTC`: when a plan was edited or a PR merged. */
const day = (ms) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const nameOf = (s) => s?.title || s?.id || '?';
/** The same goal: lower case, no punctuation, one space. */
export const normalizeGoal = (g) =>
  String(g || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
/** `#12, #34` or `none` → [12, 34]. */
export const prNumbers = (text) => [...String(text || '').matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
const empty = (v) => !v || /^\s*(none|n\/a|-)(\s+written)?\s*[.!]?\s*$/i.test(v);

/** Each open PR with its goal lines (from its living comment), its holder session and its line. */
function openWork(snap, { all = false } = {}) {
  const cutoff = Date.parse(snap.now) - ACTIVE_DAYS * 24 * 3600e3;
  const sessions = (snap.sessions || []).filter((s) => !/ARCHIVED/.test(s.session_status || ''));
  return Object.entries(snap.prs || {})
    .filter(([, p]) => p.state === 'open')
    .map(([n, p]) => {
      const number = Number(n);
      const living = parseLiving(p.living?.body) || {};
      const holder = sessions.find((s) => tagsOf(s).prs.includes(number)) || (living.session ? sessions.find((s) => s.id === living.session) : null) || null;
      const files = (snap.overlap?.prs || []).find((x) => x.number === number)?.files || [];
      return {
        number,
        title: p.title,
        // The push time alone: updated_at moves on every comment edit, so it would hide a newer merge.
        pushed_at: p.pushed_at || null,
        active_at: p.pushed_at || p.updated_at || p.created_at || null,
        goal: empty(living.goal) ? null : living.goal,
        waitsOn: prNumbers(living.waitsOn),
        unblocks: prNumbers(living.unblocks),
        session: holder ? { id: holder.id, name: nameOf(holder) } : living.session ? { id: living.session, name: living.session } : null,
        // No live session names it: its living comment's session stands for its line, so two PRs of one
        // session are never an overlap or a duplicate goal.
        line: (holder ? tagsOf(holder).line : null) || (holder?.id || living.session ? `session ${holder?.id || living.session}` : null),
        files,
        plan: p.plan?.body || null,
      };
    })
    .filter((w) => all || Date.parse(w.active_at) >= cutoff)
    .sort((a, b) => a.number - b.number);
}

/**
 * The ledger: one block per line of work (a session's `line:` tag; a PR no session names is its
 * own line, `#N`). Text, about 4 lines per line of work.
 */
export function ledger(snap, { all = false } = {}) {
  const work = openWork(snap, { all });
  const lines = new Map();
  for (const w of work) {
    const key = w.line || `#${w.number}`;
    if (!lines.has(key)) lines.set(key, { goals: new Set(), sessions: new Map(), prs: [], files: new Set(), waitsOn: new Set(), unblocks: new Set() });
    const l = lines.get(key);
    if (w.goal) l.goals.add(w.goal);
    if (w.session) l.sessions.set(w.session.id, w.session.name);
    l.prs.push(w.number);
    for (const f of w.files) l.files.add(f);
    for (const n of w.waitsOn) l.waitsOn.add(n);
    for (const n of w.unblocks) l.unblocks.add(n);
  }
  // What depends on a line: another line that waits on one of its PRs.
  const dependents = (l) =>
    [...lines]
      .filter(([, o]) => o !== l && [...o.waitsOn].some((n) => l.prs.includes(n)))
      .map(([k]) => k);
  const out = [`LEDGER — ${lines.size} lines of work, ${work.length} open PRs pushed in ${all ? 'any time' : `${ACTIVE_DAYS} days`} (${snap.now.slice(0, 16).replace('T', ' ')} UTC)`];
  for (const [key, l] of [...lines].sort((a, b) => a[0].localeCompare(b[0]))) {
    const nums = (xs) => (xs.length ? [...xs].map((n) => `#${n}`).join(' ') : 'none');
    out.push(
      '',
      key,
      `  goal       ${l.goals.size ? [...l.goals].join(' · ') : 'none written (add goal: to the living comment)'}`,
      `  sessions   ${l.sessions.size ? [...l.sessions.values()].join(', ') : 'none live'}`,
      `  open PRs   ${nums(l.prs)} · ${l.files.size} files`,
      `  waits on   ${nums([...l.waitsOn])}`,
      `  unblocks   ${nums([...l.unblocks])}`,
      `  needed by  ${dependents(l).join(', ') || 'none'}`,
    );
  }
  return out.join('\n');
}

/** A plan card's rows that claim a PR state (`PR 1 · #3581 open`, tools/agent-card.js renderPlan). */
/**
 * Every PR or issue a plan card names (`#N`), read from its fenced card only, so the prose after the
 * card never counts. Real plans name PRs as `(#3616)`, `gated on #2354` or `· #3590 open`; the plan's
 * own issue or PR is left out by the caller.
 */
export function planRefs(body) {
  const card = /```[^\n]*\n([\s\S]*?)```/.exec(String(body || ''));
  return [...new Set(prNumbers(card ? card[1] : ''))];
}

export function planClaims(body) {
  return [...String(body || '').matchAll(/·\s*#(\d+)\s+(open|merged|closed)\b/g)].map((m) => ({ number: Number(m[1]), state: m[2] }));
}

const who = (w) => (w?.session ? w.session.name : `#${w?.number}'s session`);
const list = (xs, n = 3) => xs.slice(0, n).join(', ') + (xs.length > n ? `, +${xs.length - n}` : '');

/**
 * The pass: what the owner or the command center should act on now. Each heading prints at most
 * MAX_PER_HEADING items and `none` when empty, so the pass stays around 25 lines.
 * @returns {{text: string, items: {heading: string, tag: 'decide'|'route', text: string}[]}}
 */
export function pass(snap, { all = false } = {}) {
  const work = openWork(snap, { all });
  const byNumber = new Map(work.map((w) => [w.number, w]));
  const now = Date.parse(snap.now);
  const items = [];
  const add = (heading, tag, text) => items.push({ heading, tag, text });

  // 1. Overlaps: two open PRs on different lines in the same files.
  for (const p of snap.overlap?.pairs || []) {
    const a = byNumber.get(p.a);
    const b = byNumber.get(p.b);
    if (!a || !b || (a.line && a.line === b.line)) continue;
    add('overlaps', 'route', `#${p.a} and #${p.b} share ${p.files.length} files (${list(p.files, 2)}): tell ${who(b)} to merge after #${p.a}`);
  }

  // 2. Duplicate goals: the same written goal on two lines.
  const goals = new Map();
  for (const w of work.filter((x) => x.goal)) {
    const k = normalizeGoal(w.goal);
    if (!goals.has(k)) goals.set(k, []);
    goals.get(k).push(w);
  }
  for (const ws of goals.values()) {
    const linesOf = new Set(ws.map((w) => w.line || `#${w.number}`));
    if (linesOf.size > 1) add('duplicate goals', 'decide', `"${ws[0].goal}" is the goal of ${ws.map((w) => `#${w.number}`).join(' and ')}: keep one`);
  }

  // 3. Stale plans. A plan lives on an open PR (`prs[n].plan`) or on the issue a line's sessions name
  // with a `plan:issue-N` tag (`planCards`). It is stale when a row claims a state GitHub no longer
  // agrees with, or when a PR it names merged or closed after the plan's last edit: real plans were
  // written before their PRs existed and name them only as `(#3616)` or `gated on #2354` (the #3581
  // plan, 2026-11-30, named #3616 "at the merge gate" for two days after it merged).
  const plans = [
    ...Object.entries(snap.prs || {})
      .filter(([, p]) => p.plan?.body)
      .map(([n, p]) => ({ where: Number(n), at: p.plan.at || null, body: p.plan.body })),
    ...(snap.planCards || []),
  ];
  const planOwner = (where) => {
    const s = (snap.sessions || []).find((x) => !/ARCHIVED/.test(x.session_status || '') && tagsOf(x).plan?.n === where);
    return s ? nameOf(s) : who(byNumber.get(where));
  };
  for (const plan of plans) {
    const claimed = new Set();
    for (const c of planClaims(plan.body)) {
      claimed.add(c.number);
      const real = snap.prs?.[c.number]?.state;
      if (real && real !== c.state) add('stale plans', 'route', `#${plan.where}'s plan says #${c.number} is ${c.state}; it is ${real}: tell ${planOwner(plan.where)} to repost the plan`);
    }
    const edited = Date.parse(plan.at);
    if (!Number.isFinite(edited)) continue;
    for (const n of planRefs(plan.body)) {
      if (n === plan.where || claimed.has(n)) continue;
      const pr = snap.prs?.[n];
      const changed = pr?.merged_at || (pr?.state === 'closed' ? pr.closed_at : null);
      const t = Date.parse(changed);
      if (Number.isFinite(t) && t > edited && t <= now) {
        add('stale plans', 'route', `#${plan.where}'s plan (last edited ${day(edited)}) names #${n}, which ${pr.merged_at ? 'merged' : 'closed'} ${day(t)}: tell ${planOwner(plan.where)} to repost the plan`);
      }
    }
  }

  // 4. About to be superseded: PRs merged after an open PR's last push rewrote its files. One line per open PR.
  for (const w of work) {
    const since = Date.parse(w.pushed_at);
    if (!Number.isFinite(since) || !w.files.length) continue;
    const mine = new Set(w.files);
    const newer = (snap.merged || []).filter((m) => Date.parse(m.merged_at) > since && (m.files || []).some((f) => mine.has(f)));
    if (!newer.length) continue;
    const shared = [...new Set(newer.flatMap((m) => m.files.filter((f) => mine.has(f))))].sort();
    add('superseded', 'route', `${list(newer.map((m) => `#${m.number}`), 3)} merged after #${w.number}'s last push and rewrote ${list(shared, 2)}: tell ${who(w)} to merge main in and retest`);
  }

  // 5. Expired facts (oracle PR 2 fills `facts`).
  for (const f of snap.facts || []) {
    if (Date.parse(f.expires) <= now) add('expired facts', 'route', `"${f.key}" expired ${f.expires.slice(0, 10)}: confirm it or drop it (${f.source})`);
  }

  // 6. Gates that just opened: a PR some open work waits on has merged.
  for (const w of work) {
    for (const n of w.waitsOn) {
      if (snap.prs?.[n]?.state === 'merged') add('gates opened', 'route', `tell ${who(w)}: #${n} merged (#${w.number} waits on it)`);
    }
  }
  // A raise merged for a feature PR that then closed unmerged: the raise's budget was spent for nothing.
  for (const r of snap.raises || []) {
    if (snap.prs?.[r.feature]?.state === 'closed') add('gates opened', 'decide', `#${r.raise} raised the budget for #${r.feature}, which closed unmerged: revert the raise or keep it`);
  }

  const HEADINGS = ['overlaps', 'duplicate goals', 'stale plans', 'superseded', 'expired facts', 'gates opened'];
  // What each heading needs; one that could not be read (null) says so instead of "none".
  const unread = { overlaps: snap.overlap === null, superseded: snap.overlap === null || snap.merged === null, 'gates opened': snap.raises === null };
  const out = [`ORACLE — ${items.length} ${items.length === 1 ? 'item' : 'items'} on PRs pushed in ${all ? 'any time' : `${ACTIVE_DAYS} days`} (${snap.now.slice(0, 16).replace('T', ' ')} UTC)`];
  for (const h of HEADINGS) {
    const mine = items.filter((i) => i.heading === h);
    out.push(`${h} (${mine.length})`);
    if (unread[h]) out.push(`  not read: ${snap.unread?.[h] || 'its source failed'}; the items below may be incomplete`);
    // A PR a plan row or a `waits on` line names that could not be read leaves its own item out: say which.
    if ((h === 'stale plans' || h === 'gates opened') && snap.unreadPrs?.length) out.push(`  not read: ${snap.unreadPrs.map((n) => `#${n}`).join(' ')}; any item about them is missing`);
    if (!mine.length && !unread[h]) out.push(h === 'expired facts' && !snap.facts ? '  none (shared facts land with oracle PR 2)' : '  none');
    const cap = all ? Infinity : MAX_PER_HEADING;
    for (const i of mine.slice(0, cap)) out.push(`  ${i.tag.padEnd(6)} ${i.text}`);
    if (mine.length > cap) out.push(`  … ${mine.length - cap} more: /oracle all`);
  }
  return { text: out.join('\n'), items };
}

/**
 * The merged raises and the feature PR each names, from `git log --format=%s%n%b%x00`: each commit's
 * subject ends in its PR (`(#N)`), and a raise's body carries `raise-for: #N` (option c of the raise
 * rule). git puts a newline after each NUL, so each record is trimmed before its subject is read.
 * @returns {{raise: number, feature: number}[]}
 */
export function raiseLinks(log) {
  return String(log || '')
    .split('\0')
    .map((c) => c.replace(/^\n+/, ''))
    .map((c) => ({ raise: Number(/\(#(\d+)\)\s*$/.exec(c.split('\n')[0])?.[1]), feature: Number(/^raise-for:\s*#(\d+)/im.exec(c)?.[1]) }))
    .filter((r) => r.raise && r.feature);
}

/**
 * Where earlier work on these words is written down. `sources` is `[{name, text}]` (a decision
 * note, the capabilities list, a follow-up, a closed PR's title); a hit is a source whose text holds
 * every word (case-insensitive), with the first line that holds one.
 * @returns {{name: string, line: string}[]}
 */
export function priorHits(sources, words) {
  const terms = String(words || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);
  if (!terms.length) return [];
  const hits = [];
  for (const s of sources || []) {
    const text = String(s.text || '');
    const lower = text.toLowerCase();
    if (!terms.every((t) => lower.includes(t))) continue;
    const line = text.split('\n').find((l) => terms.some((t) => l.toLowerCase().includes(t))) || '';
    hits.push({ name: s.name, line: line.trim().slice(0, 100) });
  }
  return hits;
}
