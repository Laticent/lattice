/**
 * Fleet metadata: the desk registry (engineering/fleet/desks.json).
 *
 * One file names every desk: its lane, emoji, title, kind and skill. A desk's
 * session tag is `desk:<lane>` and a session it starts also carries
 * `origin:desk-<lane>`, so neither is stored: both come from the lane. The card
 * renderer (`npm run card`), /fleet and the desk skills read this registry, and
 * test/unit/tools/fleet-meta.test.js keeps it in sync with .claude/skills/desk-*,
 * the §Desks table in engineering/workflow/fleet.md and the /fleet argument list.
 * Contract: engineering/workflow/fleet.md §Desks.
 */

const fs = require('node:fs');
const path = require('node:path');
const { projectRepoUrl } = require('./lib/repo-slug');

const REGISTRY_PATH = path.join(__dirname, '..', 'engineering', 'fleet', 'desks.json');
const PROJECT_PATH = path.join(__dirname, '..', 'engineering', 'fleet', 'project.json');
const PLAIN_WORDS_PATH = path.join(__dirname, '..', 'engineering', 'fleet', 'plain-words.json');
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
  const areas = json?.areas;
  if (areas !== undefined && (!Array.isArray(areas) || !areas.every((a) => LANE.test(a)) || new Set(areas).size !== areas.length)) {
    problems.push('desks.json: "areas" must be a list of distinct kebab-case slugs');
  }
  for (const d of desks) if (typeof d?.title === 'string' && !TITLE_CASE.test(d.title)) problems.push(`${d.lane}: title "${d.title}" must be title case`);
  if (problems.length) throw new Error(`engineering/fleet/desks.json is invalid:\n  ${problems.join('\n  ')}`);
  return desks.map((d) => ({ ...d, tag: `desk:${d.lane}`, origin: `origin:desk-${d.lane}` }));
}

// Every word starts upper-case; `+` and `&` may stand between words.
const TITLE_CASE = /^(?:[A-Z][\w'-]*|[+&])(?: (?:[A-Z][\w'-]*|[+&]))*$/;

/** The registry's fixed list of `area:<slug>` values. */
const loadAreas = () => JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8')).areas || [];

/**
 * The project's own values (engineering/fleet/project.json): `repo` for PR links, and each
 * budget metric a plan may name, with its unit and its allowed keys read from the file the
 * config points at. `deadline`, when set, is the owner's date /meter shows ({ at, label }). The code
 * holds no project constant.
 */
function loadProject(file = PROJECT_PATH) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!/^https:\/\/\S+[^/]$/.test(json.repo || '')) throw new Error(`${file}: "repo" must be an https URL with no trailing slash`);
  const allowances = {};
  for (const [metric, spec] of Object.entries(json.allowances || {})) {
    const source = JSON.parse(fs.readFileSync(path.join(path.dirname(file), '..', '..', spec.keys.file), 'utf8'));
    const keys = Object.keys(spec.keys.path.split('.').reduce((o, k) => o?.[k], source) || {});
    if (!keys.length) throw new Error(`${file}: allowances.${metric} finds no keys at ${spec.keys.file} ${spec.keys.path}`);
    allowances[metric] = { unit: spec.unit, keys };
  }
  let deadline = null;
  if (json.deadline !== undefined) {
    if (!Number.isFinite(Date.parse(json.deadline?.at))) throw new Error(`${file}: "deadline.at" must be an ISO date and time`);
    deadline = { at: json.deadline.at, label: typeof json.deadline.label === 'string' ? json.deadline.label : '' };
  }
  return { repo: projectRepoUrl(json.repo), allowances, deadline };
}

/**
 * The plain-words list the 🚦 and ❓ cards are held to (tools/plain-words.js), checked as it loads.
 * A missing or unparseable file throws one plain line naming the file, not a stack trace.
 */
function loadPlainWords(file = PLAIN_WORDS_PATH) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`${file}: the plain-words list cannot be read (${err.code || err.message}); restore it from main`);
  }
  let list;
  try {
    list = JSON.parse(text);
  } catch (err) {
    throw new Error(`${file}: the plain-words list is not valid JSON (${err.message})`);
  }
  return require('./plain-words').validatePlainWords(list);
}

let cached;
/** The registry's desks, read once. */
function loadDesks() {
  if (!cached) cached = validateRegistry(JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8')));
  return cached;
}

/** The desk for a lane, or undefined. */
const deskByLane = (lane) => loadDesks().find((d) => d.lane === lane);

/** How a desk is named on every card, board and session title: `🚢 Release Desk`, in title case. */
const deskName = (d) => `${d.emoji} ${d.title} Desk`;


// ── The tag scheme (engineering/workflow/fleet.md §🛰️ Fleet board, "Tags") ──────────────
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
// A session's own task meter (owner, 2026-12-19): `task:<done>/<total>`, updated after each task, and
// optionally `task-next:<short>`, the next task in a few words. /progress reads both.
const TASK_TAG = /^task:(\d{1,3})\/([1-9]\d{0,2})$/;
const TASK_NEXT_MAX = 60;
// A session with no tags (another tool, an agent) carries the same meter as a title postfix: `<title> · 3/5`.
const TITLE_TASK = /\s·\s(\d{1,3})\/([1-9]\d{0,2})$/;

/** One `task:` or `task-next:` tag into `acc`; any other tag is left alone. */
function readTaskTag(tag, acc) {
  if (tag.startsWith('task-next:')) {
    const v = tag.slice('task-next:'.length).trim();
    if (!v || v.length > TASK_NEXT_MAX) acc.errors.push(`"${tag}" is not task-next:<up to ${TASK_NEXT_MAX} characters>`);
    else if (acc.next) acc.errors.push('two task-next tags');
    else acc.next = v;
    return;
  }
  if (!tag.startsWith('task:')) return;
  const m = tag.match(TASK_TAG);
  const ok = m && Number(m[1]) <= Number(m[2]);
  // Only a bad or second task: tag marks the meter as conflicting, never another malformed tag.
  if (!ok || acc.task) acc.bad = true;
  if (!ok) acc.errors.push(`"${tag}" is not task:<done>/<total> with done ≤ total`);
  else if (acc.task) acc.errors.push(`two task tags: task:${acc.task.done}/${acc.task.total} and ${tag}`);
  else acc.task = { done: Number(m[1]), total: Number(m[2]) };
}

/** The `task:` and `task-next:` tags of one session (owner, 2026-12-19). */
function parseTaskTags(tags = []) {
  const acc = { task: null, next: null, bad: false, errors: [] };
  for (const tag of tags) readTaskTag(tag, acc);
  return acc;
}

/**
 * A session's task meter, from ONE list_sessions row: the `task:` tag first, then a ` · <done>/<total>`
 * title postfix (owner, 2026-12-19). `title` is the title without the postfix, for display.
 */
function taskMeter(session = {}) {
  const t = parseTaskTags(Array.isArray(session.tags) ? session.tags : []);
  const raw = typeof session.title === 'string' ? session.title : '';
  const m = raw.match(TITLE_TASK);
  const fromTitle = m && Number(m[1]) <= Number(m[2]) ? { done: Number(m[1]), total: Number(m[2]) } : null;
  const title = fromTitle ? raw.slice(0, m.index) : raw;
  // Two task: tags (the old one not removed) or a malformed one: say so, never guess which is current.
  const bad = t.bad;
  return { task: bad ? null : t.task || fromTitle, bad, next: t.next, title };
}
const PR_TAG = /^pr:([1-9]\d*)$/;
const DESK_TAG = new RegExp(`^desk:(${SLUG})$`);
const LINE_TAG = new RegExp(`^line:(${SLUG})$`);
const AREA_TAG = new RegExp(`^area:(${SLUG})$`);
// Pointers the board reads instead of PR comments and transcripts; the session sets and clears them.
const CARD_TAG = /^card:(low|medium|high|very-high)@([0-9a-f]{7})$/;
const BLOCKED_TAG = new RegExp(`^blocked:(${SLUG})$`);

/**
 * Read one session's tags. PURE. Returns what the board needs, and `errors` for a
 * tag in one of these families that does not parse (other tags are left alone).
 */
function parseTags(tags = []) {
  const out = { commandCenter: false, desk: null, deskWorker: false, line: null, area: null, prs: [], plan: null, card: null, needsOwner: false, blocked: null, items: [], errors: [] };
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
    } else if (tag.startsWith('card:')) {
      const m = tag.match(CARD_TAG);
      if (!m) out.errors.push(`"${tag}" is not card:<low|medium|high|very-high>@<sha7>`);
      else if (out.card) out.errors.push(`two card tags: ${out.card.tag} and ${tag}`);
      else out.card = { tag, level: m[1], sha: m[2] };
    } else if (tag.startsWith('needs:')) {
      if (tag === 'needs:owner') out.needsOwner = true;
      else out.errors.push(`"${tag}" is not needs:owner`);
    } else if (tag.startsWith('blocked:')) {
      const m = tag.match(BLOCKED_TAG);
      if (!m) out.errors.push(`"${tag}" is not blocked:<slug>`);
      else out.blocked = m[1];
    } else if (tag.startsWith('area:')) {
      const m = tag.match(AREA_TAG);
      if (!m) out.errors.push(`"${tag}" is not area:<slug>`);
      else if (out.area) out.errors.push(`two area tags: area:${out.area} and ${tag}`);
      else out.area = m[1];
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
  const task = parseTaskTags(tags);
  Object.assign(out, { task: task.task, taskBad: task.bad, next: task.next });
  out.errors.push(...task.errors);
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

/**
 * Whether a session is a desk itself rather than one of its workers. PURE. A worker carries
 * `origin:desk-<lane>`, but one the command center started carries `origin:command-center`
 * instead, so a `desk:<lane>` session that also has a `line:<slug>` is a worker unless its title
 * names a desk (`… Desk`). Found on real records, 2026-11-29: "🔁 Workflow · Rules & Docs" read
 * as a desk, and the 🖼️ Goldens Desk carries a line tag.
 */
const isDeskSession = (t, title = '') => Boolean(t.desk && !t.deskWorker && (!t.line || / Desk$/.test(title)));

// ── Session names (workflow/fleet.md §🛰️ Fleet board, "Names") ──────────────────────────

const TITLE_MAX = 32; // columns: longer titles truncate in the phone sidebar

/** Display columns, emoji counted as two and a variation selector or joiner as none. */
const columns = (text) => [...text].reduce((n, ch) => n + (/[\uFE0E\uFE0F\u200D]/.test(ch) ? 0 : /\p{Extended_Pictographic}/u.test(ch) ? 2 : 1), 0);

/**
 * What is wrong with a live session's title, given its tags. PURE. A desk is
 * `<emoji> <Title> Desk`; its worker `<emoji> <Title> · <Task>`, so the lane word ties it to
 * its desk as well as the icon; a session on a line of work with no desk `<emoji> <Task>`; the
 * command center `🛰️ Command Center · YYYY-MM-DD`. At most 32 columns, no PR number.
 */
function titleProblems(title, tags, desks = loadDesks()) {
  const t = parseTags(tags);
  const problems = [];
  if (typeof title !== 'string' || !title.trim()) return ['has no title'];
  const bare = taskMeter({ title }).title; // a ` · 3/5` task postfix does not count against the limit
  if (columns(bare) > TITLE_MAX) problems.push(`title is ${columns(bare)} columns; keep it to ${TITLE_MAX}`);
  if (/#\d+/.test(title)) problems.push('title carries a PR number; that is the pr:<N> tag');
  const d = t.desk && desks.find((k) => k.lane === t.desk);
  if (t.commandCenter) {
    if (!/^🛰️ Command Center · \d{4}-\d{2}-\d{2}$/.test(title)) problems.push('a command center is titled "🛰️ Command Center · YYYY-MM-DD"');
  } else if (d && isDeskSession(t, title)) {
    if (title !== deskName(d)) problems.push(`a desk is titled "${deskName(d)}"`);
  } else if (d) {
    if (!title.startsWith(`${d.emoji} ${d.title} · `)) problems.push(`a ${d.title} desk worker is titled "${d.emoji} ${d.title} · <Task>"`);
  } else if (!/^\p{Extended_Pictographic}/u.test(title)) problems.push('a title opens with its emoji');
  return problems;
}

// ── `npm run fleet:tags`: the tag check the board runs on list_sessions ────────────

const MAX_PARALLEL = 2; // owner, 2026-11-29: at most 2 parallel sessions per line of work
const PLAN_AT_SESSIONS = 2; // a line with 2+ sessions …
const PLAN_AT_PRS = 3; // … or 3+ PRs needs an approved 🗺️ plan first (workflow/fleet.md §🗺️ Plan gate)

/** Is this `get_session` / `list_sessions` row archived? Also read by the relay baton (tools/baton.js). */
const archived = (s) => /ARCHIVED/.test(s?.session_status || '') || s?.status === 'archived';
const working = (s) => /WORKING/.test(s.status_bucket || '') || /RUNNING/.test(s.session_status || '');

/**
 * Check a page of `list_sessions` rows against the tag scheme and the plan gate.
 * PURE. Returns one finding per line, `<session id> <what is wrong>` or
 * `line:<slug> <what is wrong>`. Archived sessions count toward a line's size and
 * PRs, never toward its parallel sessions, the one-holder rules or the tag findings.
 */
function checkFleet(rows, desks = loadDesks(), areas = loadAreas()) {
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
      if (!t.area) findings.push(`${s.id} has no area tag (area:<slug>, from the registry's areas)`);
      else if (!areas.includes(t.area)) findings.push(`${s.id} area:${t.area} is not in the registry's areas`);
      for (const p of titleProblems(s.title, s.tags || [], desks)) findings.push(`${s.id} ${p}`);
      if (t.commandCenter) holders.cc.push(s.id);
      if (isDeskSession(t, s.title)) holders.desk.set(t.desk, [...(holders.desk.get(t.desk) || []), s.id]);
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

// ── Auto-archive from free metadata (workflow/fleet.md §Desks, "Auto-archive") ───────────

/**
 * Whether the command center may archive a finished session without asking it anything. PURE.
 * `session` is get_session's record; `facts` is what the caller read elsewhere: `prsDone` (every
 * PR the session owns is merged or closed, or handed on to a new holder, read on GitHub),
 * `liveChildren` (its live child sessions) and `batonsHeld` (open PRs whose baton `npm run baton --
 * status <branch>` still names this session as holder; 0 once it released, or its PRs closed). It FAILS CLOSED: a missing or unexpected field is a reason to keep the session, so
 * only a session clean on every signal is archived. Returns { archive, keep: [reasons] }.
 */
function archiveVerdict(session, facts = {}) {
  const keep = [];
  const meta = session?.external_metadata;
  const tags = Array.isArray(session?.tags) ? session.tags : null;
  const t = parseTags(tags || []);
  const summary = session?.post_turn_summary ?? meta?.post_turn_summary;
  if (!tags) keep.push('no tags to read');
  if (t.commandCenter) keep.push('it is the command center');
  if (isDeskSession(t, session?.title)) keep.push('it is a desk');
  if (tags?.includes('ui:pinned')) keep.push('it is pinned');
  if (t.needsOwner) keep.push('it waits on the owner (needs:owner)');
  if (!/IDLE/.test(session?.session_status || '')) keep.push('it is not idle');
  if (meta?.unpushed_work !== false) keep.push(`unpushed_work is ${meta && 'unpushed_work' in meta ? meta.unpushed_work : 'missing'}`);
  if (!meta?.current_branches || typeof meta.current_branches !== 'object') keep.push('current_branches is missing');
  if (summary?.status_category !== 'completed') keep.push(`its status is ${summary?.status_category ?? 'missing'}, not completed`);
  if (summary?.needs_action) keep.push('its summary has a needs_action');
  if (facts.prsDone !== true) keep.push('a PR of its own is not merged or closed (or was not read)');
  if (facts.liveChildren !== 0) keep.push('it has a live child session (or the count was not read)');
  // A rotated worker's PR is still open under a new holder; its own baton must be released (§Relay rule 7).
  if (facts.batonsHeld !== 0) keep.push('it still holds a baton on an open PR (or that was not read): it runs npm run baton -- release');
  return { archive: keep.length === 0, keep };
}

/** list_sessions output as saved to a file: bare JSON, `{ data }`, `{ ccr: { data } }`, or wrapped in a note. */
function sessionRows(text) {
  const start = text.indexOf('{');
  const startArr = text.indexOf('[');
  const from = startArr !== -1 && (start === -1 || startArr < start) ? startArr : start;
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (from === -1 || end < from) throw new Error('no JSON found');
  const json = JSON.parse(text.slice(from, end + 1));
  // A single get_session record is one row.
  // get_session's own output wraps its one record as { ccr: { id, … }, lineage }.
  const one = typeof json.id === 'string' ? json : typeof json.ccr?.id === 'string' ? json.ccr : null;
  const rows = Array.isArray(json) ? json : (json.ccr?.data ?? json.data ?? json.sessions ?? (one ? [one] : undefined));
  if (!Array.isArray(rows)) throw new Error('no session rows found (expected data: [...])');
  return rows;
}

module.exports = { archived, archiveVerdict, isDeskSession, REGISTRY_PATH, PROJECT_PATH, PLAIN_WORDS_PATH, loadPlainWords, TITLE_CASE, loadAreas, loadProject, titleProblems, bareGlyph, validateRegistry, loadDesks, deskByLane, deskName, parseTags, taskMeter, ledgerFromTags, checkFleet, sessionRows };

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

