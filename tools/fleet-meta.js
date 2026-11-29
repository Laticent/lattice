/**
 * Fleet metadata: the desk registry (engineering/fleet/desks.json).
 *
 * One file names every desk: its lane, emoji, title, kind and skill. A desk's
 * session tag is `desk:<lane>` and a session it starts also carries
 * `origin:desk-<lane>`, so neither is stored: both come from the lane. The card
 * renderer (`npm run card`), /fleet and the desk skills read this registry, and
 * test/unit/tools/fleet-meta.test.js keeps it in sync with .claude/skills/desk-*,
 * the §Desks table in engineering/workflow.md and the /fleet argument list.
 * Contract: engineering/workflow.md §Desks.
 */

const fs = require('node:fs');
const path = require('node:path');

const REGISTRY_PATH = path.join(__dirname, '..', 'engineering', 'fleet', 'desks.json');
const LANE = /^[a-z][a-z0-9-]*$/;
const KINDS = ['standing', 'line'];

/** An emoji without its variation selectors (U+FE0E, U+FE0F): how two spellings of one glyph compare. */
const bareGlyph = (text) => text.replace(/[\uFE0E\uFE0F]/g, '');

/**
 * Check a parsed registry and return its desks with `tag` and `origin` filled in.
 * PURE. Throws with every problem listed, so a bad registry never renders a card.
 */
function validateRegistry(json) {
  const problems = [];
  const desks = Array.isArray(json?.desks) ? json.desks : [];
  if (!desks.length) problems.push('desks.json: "desks" must be a non-empty list');
  const seen = { lane: new Map(), emoji: new Map(), title: new Map(), skill: new Map() };
  desks.forEach((d, i) => {
    const at = `desks[${i}]${d?.lane ? ` (${d.lane})` : ''}`;
    if (!LANE.test(d?.lane || '')) problems.push(`${at}: lane must be lower-case kebab-case`);
    if (typeof d?.emoji !== 'string' || !d.emoji.trim() || /\s/.test(d.emoji)) problems.push(`${at}: emoji must be one glyph with no spaces`);
    if (typeof d?.title !== 'string' || !d.title.trim()) problems.push(`${at}: title is required`);
    if (!KINDS.includes(d?.kind)) problems.push(`${at}: kind must be ${KINDS.join(' or ')}`);
    if (d?.kind === 'standing' && d.skill !== `desk-${d.lane}`) problems.push(`${at}: a standing desk runs the skill desk-${d.lane}`);
    if (d?.kind === 'line' && d.skill !== null) problems.push(`${at}: a line desk has no skill (null)`);
    for (const key of Object.keys(seen)) {
      // Two emojis that differ only by the variation selector (🛡️ and 🛡) look the same, so they are one.
      const v = key === 'emoji' && typeof d?.emoji === 'string' ? bareGlyph(d.emoji) : d?.[key];
      if (v === null || v === undefined) continue;
      if (seen[key].has(v)) problems.push(`${at}: ${key} "${d[key]}" is already used by ${seen[key].get(v)}`);
      else seen[key].set(v, d.lane);
    }
    const extra = Object.keys(d || {}).filter((k) => !['lane', 'emoji', 'title', 'kind', 'skill'].includes(k));
    if (extra.length) problems.push(`${at}: unknown field(s) ${extra.join(', ')}`);
  });
  if (problems.length) throw new Error(`engineering/fleet/desks.json is invalid:\n  ${problems.join('\n  ')}`);
  return desks.map((d) => ({ ...d, tag: `desk:${d.lane}`, origin: `origin:desk-${d.lane}` }));
}

let cached;
/** The registry's desks, read once. */
function loadDesks() {
  if (!cached) cached = validateRegistry(JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8')));
  return cached;
}

/** The desk for a lane, or undefined. */
const deskByLane = (lane) => loadDesks().find((d) => d.lane === lane);

/** How a desk is named on every card and board: `🚢 Release desk`. */
const deskName = (d) => `${d.emoji} ${d.title} desk`;


// ── The tag scheme (engineering/workflow.md §🛰️ Fleet board, "Tags") ──────────────
//
// Every session carries one role tag: `command-center`, `desk:<lane>` (a desk, or a
// session a desk started, which also carries `origin:desk-<lane>`), or `line:<slug>`
// (a session on a line of work; a desk's worker carries both). It adds `pr:<N>` once
// it has a PR, so the board joins sessions to PRs by tag instead of by head branch.
// A desk keeps its ledger as `item:<id>:pr-<N>` or `item:<id>:<stage>` tags on its
// own session, so the board reads the meter without a message. A line of work that
// needs a plan (§🗺️ Plan gate) carries `plan:pr-<N>` or `plan:issue-<N>`: where the
// approved 🗺️ plan card is.

const SLUG = '[a-z0-9][a-z0-9-]*';
const ITEM_ID = '[A-Za-z0-9][A-Za-z0-9._-]{0,11}';
const ITEM_TAG = new RegExp(`^item:(${ITEM_ID}):(pr-([1-9]\\d*)|not-started|working)((?::(?:blocking|dropped))*)$`);
const PLAN_TAG = /^plan:(pr|issue)-([1-9]\d*)$/;
const PR_TAG = /^pr:([1-9]\d*)$/;
const DESK_TAG = new RegExp(`^desk:(${SLUG})$`);
const LINE_TAG = new RegExp(`^line:(${SLUG})$`);

/**
 * Read one session's tags. PURE. Returns what the board needs, and `errors` for a
 * tag in one of these families that does not parse (other tags are left alone).
 */
function parseTags(tags = []) {
  const out = { commandCenter: false, desk: null, deskWorker: false, line: null, prs: [], plan: null, items: [], errors: [] };
  const desks = [];
  const lines = [];
  for (const tag of tags) {
    if (tag === 'command-center') out.commandCenter = true;
    else if (tag.startsWith('desk:')) {
      const m = tag.match(DESK_TAG);
      if (m) desks.push(m[1]);
      else out.errors.push(`"${tag}" is not desk:<lane>`);
    } else if (tag.startsWith('line:')) {
      const m = tag.match(LINE_TAG);
      if (m) lines.push(m[1]);
      else out.errors.push(`"${tag}" is not line:<slug>`);
    } else if (tag.startsWith('pr:')) {
      const m = tag.match(PR_TAG);
      if (m) out.prs.push(Number(m[1]));
      else out.errors.push(`"${tag}" is not pr:<N>`);
    } else if (tag.startsWith('plan:')) {
      const m = tag.match(PLAN_TAG);
      if (!m) out.errors.push(`"${tag}" is not plan:pr-<N> or plan:issue-<N>`);
      else if (out.plan) out.errors.push(`two plan tags: ${out.plan.tag} and ${tag}`);
      else out.plan = { tag, kind: m[1], n: Number(m[2]) };
    } else if (tag.startsWith('item:')) {
      const m = tag.match(ITEM_TAG);
      if (!m) {
        out.errors.push(`"${tag}" is not item:<id>:pr-<N> or item:<id>:<not-started|working>, with :blocking or :dropped after`);
        continue;
      }
      const flags = m[4].split(':').filter(Boolean);
      const item = { id: m[1], ...(m[3] ? { pr: Number(m[3]) } : { stage: m[2] }) };
      if (flags.includes('blocking')) item.blocking = true;
      if (flags.includes('dropped')) {
        if (!item.pr) out.errors.push(`"${tag}": only an item with a PR can be dropped`);
        item.dropped = true;
      }
      if (out.items.some((x) => x.id === item.id)) out.errors.push(`item "${item.id}" is tagged twice`);
      else out.items.push(item);
    }
  }
  if (desks.length > 1) out.errors.push(`two desk tags: ${desks.map((d) => `desk:${d}`).join(', ')}`);
  if (lines.length > 1) out.errors.push(`two line tags: ${lines.map((l) => `line:${l}`).join(', ')}`);
  out.desk = desks[0] ?? null;
  out.line = lines[0] ?? null;
  out.deskWorker = Boolean(out.desk && tags.includes(`origin:desk-${out.desk}`));
  out.hasRole = out.commandCenter || Boolean(out.desk) || Boolean(out.line);
  return out;
}

/**
 * Turn a desk's `item:` tags into the meter's ledger items. PURE. An item with a PR
 * takes its title, stage and merged date from `prs` (what the board read on GitHub:
 * `{ "<N>": { title, stage, merged? } }`); an item with no PR is titled by its id.
 * Returns { items, errors }.
 */
function ledgerFromTags(tags, prs = {}) {
  const { items, errors } = parseTags(tags);
  const out = [];
  for (const x of items) {
    if (!x.pr) {
      out.push({ id: x.id, title: x.id, stage: x.stage, ...(x.blocking ? { blocking: true } : {}) });
      continue;
    }
    const facts = prs[String(x.pr)];
    if (!facts) {
      errors.push(`item "${x.id}": #${x.pr} has no entry under prs (read it on GitHub)`);
      continue;
    }
    const item = { id: x.id, title: facts.title, pr: x.pr, stage: facts.stage };
    if (facts.merged) item.merged = facts.merged;
    if (x.dropped) item.dropped = 'dropped by the desk';
    if (x.blocking) item.blocking = true;
    out.push(item);
  }
  return { items: out, errors };
}

// ── `npm run fleet:tags`: the tag check the board runs on list_sessions ────────────

const MAX_PARALLEL = 2; // owner, 2026-11-29: at most 2 parallel sessions per line of work
const PLAN_AT_SESSIONS = 2; // a line with 2+ sessions …
const PLAN_AT_PRS = 3; // … or 3+ PRs needs an approved 🗺️ plan first (workflow.md §🗺️ Plan gate)

const archived = (s) => /ARCHIVED/.test(s.session_status || '') || s.status === 'archived';
const working = (s) => /WORKING/.test(s.status_bucket || '') || /RUNNING/.test(s.session_status || '');

/**
 * Check a page of `list_sessions` rows against the tag scheme and the plan gate.
 * PURE. Returns one finding per line, `<session id> <what is wrong>` or
 * `line:<slug> <what is wrong>`. Archived sessions count toward a line's size and
 * PRs, never toward its parallel sessions, the one-holder rules or the tag findings.
 */
function checkFleet(rows, desks = loadDesks()) {
  const findings = [];
  const lanes = new Set(desks.map((d) => d.lane));
  const holders = { cc: [], desk: new Map() };
  const lines = new Map();
  for (const s of rows) {
    const t = parseTags(s.tags || []);
    const live = !archived(s);
    // An archived row is history: it still counts toward its line's size and PRs,
    // but nobody can retag it, so its tags are not findings.
    if (live) {
      for (const e of t.errors) findings.push(`${s.id} ${e}`);
      if (t.desk && !lanes.has(t.desk)) findings.push(`${s.id} desk:${t.desk} is not a lane in engineering/fleet/desks.json`);
      if (!t.hasRole) findings.push(`${s.id} has no role tag (command-center, desk:<lane> or line:<slug>)`);
      if (t.commandCenter) holders.cc.push(s.id);
      if (t.desk && !t.deskWorker) holders.desk.set(t.desk, [...(holders.desk.get(t.desk) || []), s.id]);
    }
    if (t.line) {
      const l = lines.get(t.line) || { sessions: 0, working: [], prs: new Set(), planned: false };
      l.sessions += 1;
      if (live && working(s)) l.working.push(s.id);
      for (const n of t.prs) l.prs.add(n);
      if (t.plan) l.planned = true;
      lines.set(t.line, l);
    }
  }
  if (holders.cc.length > 1) findings.push(`${holders.cc.length} live sessions hold command-center: ${holders.cc.join(', ')}; the owner picks one`);
  for (const [lane, ids] of holders.desk) {
    if (ids.length > 1) findings.push(`${ids.length} live desk:${lane} desks: ${ids.join(', ')}; at most one desk per lane`);
  }
  for (const [slug, l] of lines) {
    if (l.working.length > MAX_PARALLEL) {
      findings.push(`line:${slug} has ${l.working.length} sessions working at once (${l.working.join(', ')}); at most ${MAX_PARALLEL}`);
    }
    if (!l.planned && (l.sessions >= PLAN_AT_SESSIONS || l.prs.size >= PLAN_AT_PRS)) {
      findings.push(`line:${slug} has ${l.sessions} session(s) and ${l.prs.size} PR(s) but no plan:pr-<N> or plan:issue-<N> tag; it needs an approved 🗺️ plan`);
    }
  }
  return findings;
}

/** list_sessions output as saved to a file: bare JSON, `{ data }`, `{ ccr: { data } }`, or wrapped in a note. */
function sessionRows(text) {
  const start = text.indexOf('{');
  const startArr = text.indexOf('[');
  const from = startArr !== -1 && (start === -1 || startArr < start) ? startArr : start;
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (from === -1 || end < from) throw new Error('no JSON found');
  const json = JSON.parse(text.slice(from, end + 1));
  const rows = Array.isArray(json) ? json : (json.ccr?.data ?? json.data ?? json.sessions);
  if (!Array.isArray(rows)) throw new Error('no session rows found (expected data: [...])');
  return rows;
}

module.exports = { REGISTRY_PATH, bareGlyph, validateRegistry, loadDesks, deskByLane, deskName, parseTags, ledgerFromTags, checkFleet, sessionRows };

// `npm run fleet:tags -- <file>`: check a saved list_sessions page. Exit 0 with no findings, 1 with some, 2 on bad input.
if (require.main === module) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: npm run fleet:tags -- <saved list_sessions output>');
    process.exit(2);
  }
  let rows;
  try {
    rows = sessionRows(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`fleet:tags: cannot read ${file}: ${err.message}`);
    process.exit(2);
  }
  const findings = checkFleet(rows);
  for (const f of findings) console.log(f);
  console.log(`fleet:tags: ${rows.length} session(s) read, ${findings.length} finding(s)`);
  process.exit(findings.length ? 1 : 0);
}

