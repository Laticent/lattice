#!/usr/bin/env node
/**
 * Build the command center's snapshot (the `Snapshot` in tools/cc-query-core.mjs) from what its
 * session tools returned, and refuse when a part is missing (#4058, PR 2). A snapshot assembled by
 * hand was the root of every defect cc:boot's live run found: a page not read, a summary missing, no
 * scheduled tasks, no ❓ items, and each came out as "none". This makes the snapshot one fixed step
 * whose gaps are named, never guessed.
 *
 * The command center empties .scratch/cc-in/, then saves each tool result there as returned:
 *   sessions-1.json, sessions-2.json, …  every list_sessions(mine: true, limit: 100) page, following
 *                                         after_id until has_more is false, or until a page whose rows
 *                                         are all archived (STOP below); numbered 1..N, no gaps
 *   triggers.json                         list_triggers (limit 100)
 *   asks.json                             the ❓ items sent to it that have no card on a PR: [] when none
 *   summaries-1.json, summaries-2.json, … (when asked for) one get_session result per file, or several in
 *                                         a JSON array; `summaries.json` works too
 * A result may be the raw tool output ({ccr: {data, has_more, …}}) or {data, has_more}; `has_more` must
 * be there, true or false, on every page and on the triggers, or the list may have been cut short.
 *
 * STOP. The whole history costs 30-40k tokens a page (command center, 2026-12-12), so the read may stop
 * at the first page whose rows are all archived. Pages run newest-CREATED first, not newest-active, so
 * a live session created long ago can still sit below that page. The backstop: every session you know
 * of (this session, each scheduled task's session, and in cc:boot each open PR's baton holder) must be
 * on a page read or have a get_session read in summaries; a missing one is named and the build refuses.
 * A session a get_session read finds live below the stop joins the snapshot.
 *
 * Or, the cheap way, one `digest.txt` the command center writes from what it read: a line per live
 * session, about 51 tokens each (owner, 2026-12-12: the command center showed that retyping the raw
 * results costs tens of thousands of output tokens per cold start). Four sections, each header stating
 * its count so a dropped line is caught (DIGEST below):
 *   ## sessions pages=2 has_more=false rows=25      (or stop=all-archived in place of has_more=false)
 *   session_…|title|tag tag …|IDLE|BLOCKED|2026-12-12|what it needs, or empty, or ?
 *   ## triggers has_more=false rows=2
 *   name|persistent session_…|next run ISO
 *   ## asks rows=1
 *   the ❓ item, one per line
 *   ## summaries rows=0
 *   session_…|IDLE|REVIEW_READY|what it needs, or empty
 *   session_…|IDLE|BLOCKED|needs|title|tag tag   (a live session below the stop: its title and tags too)
 * The last session field is the row's post_turn_summary.needs_action, or its status_detail when its
 * status_category is need_input; empty means the row had a summary that needs nothing; `?` means the
 * row carried no summary (the builder then asks for a summaries line). A summaries line may name a
 * session no page listed: that is a get_session read from below the stop, `id|ARCHIVED|COMPLETED|` for an
 * archived row a page showed, or `id|GONE||` when get_session answered "not found". A `|` inside a field is written
 * as `/`. The counts are the writer's own: they catch a line dropped between header and body, not a row
 * left out of both, so the digest is only as complete as the command center's reading of its pages.
 *
 *   node tools/cc-snapshot.mjs [--in dir] [--out file] [--now ISO] [--me session_…] [--max-age-min N]
 *   npm run cc:boot                        builds .scratch/cc-snapshot.json from .scratch/cc-in/, then boots
 *
 * Exit: 0 written · 2 a part is missing, stale or malformed (each named, with the call that fills it;
 * nothing written, and an earlier snapshot at --out is removed so no other word reads it) · 64 bad
 * arguments.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLive, isWorking } from './cc-query-core.mjs';

const require = createRequire(import.meta.url);
const { sessionId } = require('./relay-core.js');

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Input files older than this many minutes are refused: a rotated command center must not boot on old reads. */
export const MAX_AGE_MIN = 30;

/** The rows and paging of one saved tool result, raw or unwrapped. `hasMore` is null when the field is missing. */
function page(json) {
  const p = json?.ccr ?? json;
  return {
    data: Array.isArray(p?.data) ? p.data : null,
    hasMore: typeof p?.has_more === 'boolean' ? p.has_more : null,
    // A digest's page holds only the live rows, so its stop is the writer's claim, like its counts.
    digestStop: p?.digest === true && p?.stop === 'all-archived',
  };
}

/** The stop a read's last page proves, or why it does not. A JSON page proves it by its own rows. */
function stopOf(p) {
  if (!p?.data || p.hasMore !== true) return { stop: null };
  if (p.digestStop) return { stop: 'all-archived' };
  const live = p.data.find((s) => s && isLive(s));
  if (!p.data.length || live) return { stop: null, live };
  return { stop: 'all-archived' };
}

const hasSummary = (s) => Boolean(s.post_turn_summary || s.external_metadata?.post_turn_summary);
const numbered = (files, stem) =>
  Object.keys(files)
    .map((n) => ({ n, i: Number((new RegExp(`^${stem}-(\\d+)\\.json$`).exec(n) || [])[1]) }))
    .filter((x) => Number.isInteger(x.i))
    .sort((a, b) => a.i - b.i);

/** The digest's sections, in order, with the fields of one line. */
export const DIGEST = {
  sessions: ['id', 'title', 'tags', 'status', 'bucket', 'created', 'needs'],
  triggers: ['name', 'session', 'next'],
  asks: ['ask'],
  summaries: ['id', 'status', 'bucket', 'needs', 'title', 'tags'], // title and tags: below the stop only
};
const statusOf = (v) => (/^SESSION_STATUS_/.test(v) ? v : `SESSION_STATUS_${v}`);
/** A get_session read that answered "not found": the digest's GONE, or `{id, gone: true}` saved by hand. */
const isGone = (g) => g?.gone === true || /GONE$/.test(g?.session_status || '');
const bucketOf = (v) => (/^SESSION_STATUS_BUCKET_/.test(v) ? v : `SESSION_STATUS_BUCKET_${v}`);
const summaryOf = (needs) => (needs === '?' ? undefined : needs ? { needs_action: needs } : {});

/**
 * A digest.txt (above) as the same `files` the JSON path reads, or what is wrong with it. PURE. Each
 * header's count must match its lines, the sessions header must say has_more=false, and every section
 * must be there (a section with nothing in it says rows=0).
 * @returns {{files: Record<string, unknown>, missing: string[]}}
 */
export function parseDigest(text) {
  const missing = [];
  const sections = {};
  let cur = null;
  for (const raw of String(text).replace(/^\uFEFF/, '').split('\n')) {
    const line = raw.trimEnd();
    const h = /^## (\w+)(.*)$/.exec(line);
    if (h) {
      const attrs = Object.fromEntries([...h[2].matchAll(/(\w+)=(\S+)/g)].map((m) => [m[1], m[2]]));
      if (!DIGEST[h[1]]) missing.push(`digest.txt: unknown section "${h[1]}"`);
      // One header per section: a second would silently replace the first (checker, 2026-12-12: a
      // header per page dropped a blocked desk). Every page's lines go under the one header.
      if (sections[h[1]]) missing.push(`digest.txt: "## ${h[1]}" appears twice; write one header with every line under it`);
      cur = sections[h[1]] = sections[h[1]] || { attrs, lines: [] };
    } else if (line && cur) cur.lines.push(line);
    else if (line) missing.push(`digest.txt: a line before any section header: "${line.slice(0, 40)}"`);
  }
  const rows = {};
  for (const [name, fields] of Object.entries(DIGEST)) {
    const sec = sections[name];
    if (!sec) {
      missing.push(`digest.txt: no "## ${name}" section (write it with rows=0 when there is nothing)`);
      continue;
    }
    if (String(sec.lines.length) !== sec.attrs.rows) missing.push(`digest.txt: "## ${name}" says rows=${sec.attrs.rows ?? '?'} but has ${sec.lines.length} line(s)`);
    rows[name] = sec.lines.map((l) => {
      const parts = name === 'asks' ? [l] : l.split('|');
      const ok = parts.length === fields.length || (name === 'summaries' && parts.length === 4);
      if (!ok) missing.push(`digest.txt: a ${name} line has ${parts.length} field(s), not ${name === 'summaries' ? '4 (or 6 below the stop)' : fields.length}: "${l.slice(0, 50)}"`);
      return Object.fromEntries(fields.map((f, i) => [f, (parts[i] ?? '').trim()]));
    });
  }
  const ses = sections.sessions?.attrs || {};
  const stopped = ses.stop === 'all-archived';
  if (sections.sessions && ses.stop !== undefined && !stopped) missing.push(`digest.txt: "## sessions" says stop=${ses.stop}; the only stop is stop=all-archived`);
  if (sections.sessions && stopped && ses.has_more !== undefined) missing.push('digest.txt: "## sessions" says both stop= and has_more=; write one');
  if (sections.sessions && !stopped && ses.has_more !== 'false') missing.push('digest.txt: "## sessions" must say has_more=false, or stop=all-archived at the first page whose rows are all archived');
  if (sections.sessions && !(Number(ses.pages) >= 1)) missing.push('digest.txt: "## sessions" must say pages=N, the list_sessions pages read');
  if (sections.triggers && sections.triggers.attrs.has_more !== 'false') missing.push('digest.txt: "## triggers" must say has_more=false');
  const files = {
    'sessions-1.json': {
      data: (rows.sessions || []).map((r) => ({
        id: r.id,
        title: r.title,
        tags: r.tags ? r.tags.split(/\s+/) : [],
        session_status: statusOf(r.status),
        status_bucket: bucketOf(r.bucket),
        created_at: r.created,
        ...(summaryOf(r.needs) ? { post_turn_summary: summaryOf(r.needs) } : {}),
      })),
      has_more: stopped ? true : ses.has_more === 'false' ? false : null,
      ...(stopped ? { digest: true, stop: 'all-archived' } : {}),
    },
    'triggers.json': { data: (rows.triggers || []).map((r) => ({ name: r.name, enabled: true, persistent_session_id: r.session, next_run_at: r.next })), has_more: sections.triggers?.attrs.has_more === 'false' ? false : null },
    'asks.json': (rows.asks || []).map((r) => r.ask),
    ...(rows.summaries?.length ? { 'summaries-1.json': rows.summaries.map((r) => ({ id: r.id, session_status: statusOf(r.status), status_bucket: bucketOf(r.bucket), ...(summaryOf(r.needs) ? { post_turn_summary: summaryOf(r.needs) } : {}), ...(r.title || r.tags ? { title: r.title, tags: r.tags ? r.tags.split(/\s+/) : [] } : {}) })) } : {}),
  };
  return { files, missing };
}

/**
 * The snapshot from the saved tool results, or the parts missing. PURE: `files` maps a file name to
 * its parsed JSON, and nothing in it is changed. A live session that is not working and carries no
 * summary must be filled from a get_session read, since only a summary says whether it waits on the
 * owner; a BLOCKED one stays an owner question even when the read holds no summary.
 * @returns {{snapshot: object|null, missing: string[]}}
 */
export function buildSnapshot(files, { now, me = null } = {}) {
  const missing = [];
  const pages = numbered(files, 'sessions').map(({ n, i }) => ({ n, i, ...page(files[n]) }));
  if (!pages.length) missing.push('sessions-1.json: list_sessions(mine: true, limit: 100)');
  pages.forEach((p, k) => {
    if (p.i !== k + 1) missing.push(`sessions-${k + 1}.json: a page is missing before ${p.n}; pages run 1..N with no gaps`);
  });
  for (const p of pages) {
    if (!p.data) missing.push(`${p.n}: not a list_sessions result (no data array)`);
    else if (p.hasMore === null) missing.push(`${p.n}: no has_more field, so the list may be cut short; save the tool result as returned`);
  }
  const last = pages[pages.length - 1];
  const { stop, live: liveOnLast } = stopOf(last);
  if (last?.data && last.hasMore && !stop)
    missing.push(
      `sessions-${last.i + 1}.json: list_sessions(mine: true, limit: 100, after_id: the last_id of ${last.n}); has_more is still true${liveOnLast ? ` and ${liveOnLast.id} on it is live, so it is no stop` : ''}`,
    );
  for (const p of pages.slice(0, -1)) if (p.data && p.hasMore === false) missing.push(`${p.n} says has_more: false, but a later page follows: remove the extra page or re-read the list`);

  const seen = new Map();
  for (const p of pages) for (const s of p.data || []) if (s?.id && !seen.has(s.id)) seen.set(s.id, structuredClone(s));
  const sessions = [...seen.values()];

  const t = page(files['triggers.json']);
  if (!files['triggers.json'] || !t.data) missing.push('triggers.json: list_triggers(limit: 100)');
  else if (t.hasMore === null) missing.push('triggers.json: no has_more field; save the list_triggers result as returned');
  else if (t.hasMore) missing.push('triggers.json has has_more: true: page list_triggers with its cursor and merge the rows');

  const asks = files['asks.json'];
  if (!Array.isArray(asks)) missing.push('asks.json: the ❓ items sent to you with no card on a PR, as a JSON array ([] when none)');

  // get_session reads, from summaries.json and summaries-N.json, one result or an array each.
  const filled = new Map();
  const summaryFiles = numbered(files, 'summaries');
  for (const n of ['summaries.json', ...summaryFiles.map((x) => x.n)]) {
    if (files[n] === undefined) continue;
    const reads = [].concat(files[n]).map((g) => g?.ccr ?? g);
    for (const r of reads) if (r?.id && isGone(r)) r.gone = true;
    if (!reads.some((r) => r?.id)) missing.push(`${n}: not a get_session result (no id); save each result as returned`);
    for (const r of reads) if (r?.id) filled.set(r.id, r);
  }
  // A read cannot contradict what is known: a page row proves the session exists, and `me` is running.
  for (const [id, g] of filled) {
    if (g.gone && (seen.has(id) || id === me)) missing.push(`${id}: a summaries read says GONE, but ${id === me ? 'it is this session' : 'a page read listed it'}; read it again`);
    else if (id === me && !isLive({ session_status: g.session_status })) missing.push(`${id}: a summaries read says archived, but it is this session; read it again`);
  }
  // Each read still needed gets its own new file, numbered after the last one saved.
  let nextSummary = (summaryFiles[summaryFiles.length - 1]?.i || 0) + 1;
  for (const s of sessions) {
    const g = filled.get(s.id);
    // get_session is newer than the list row: its status wins (live, 2026-12-12: a row read as review-ready
    // had been archived since).
    if (g?.session_status) s.session_status = g.gone ? 'SESSION_STATUS_ARCHIVED' : g.session_status;
    if (g?.status_bucket) s.status_bucket = g.status_bucket;
    if (!isLive(s) || isWorking(s) || hasSummary(s)) continue;
    const summary = g?.post_turn_summary ?? g?.external_metadata?.post_turn_summary;
    if (summary) s.post_turn_summary = summary;
    else if (g && /BLOCKED/.test(s.status_bucket || '')) s.post_turn_summary = { needs_action: 'blocked, and its get_session holds no summary: ask it what it needs' };
    else if (g) s.post_turn_summary = {}; // read, not blocked, and it holds no summary: nothing waits there
    else missing.push(`summaries-${nextSummary++}.json: get_session(${s.id}) (${s.title || 'untitled'}: ${s.status_bucket || s.session_status || '?'}, no summary on its row)`);
  }

  // Below the stop: each known session needs a page row or a get_session read. A read finds it live or
  // archived; a live one joins the snapshot, so a desk created long ago is never silently dropped.
  if (stop) {
    const known = new Map();
    if (me) known.set(me, 'this session');
    for (const r of t.data || []) if (r?.persistent_session_id && !known.has(r.persistent_session_id)) known.set(r.persistent_session_id, `scheduled task ${r.name || '?'}`);
    for (const [id, why] of known) if (!seen.has(id) && !filled.has(id)) missing.push(`summaries-${nextSummary++}.json: get_session(${id}) (${why}: below the stop, on no page read)`);
    for (const [id, g] of filled) {
      if (seen.has(id)) continue;
      if (!g.gone && isLive({ session_status: g.session_status })) {
        // Checker, 2026-12-13: without its tags a command center below the stop read as "free" and
        // boot said to take its scheduled tasks; without its title a holder matched no PR.
        if (!Array.isArray(g.tags) || !g.title) missing.push(`${id} is live below the stop: its summaries read needs its title and tags (digest: id|status|bucket|needs|title|tags)`);
        const summary = g.post_turn_summary ?? g.external_metadata?.post_turn_summary;
        const blocked = { needs_action: 'blocked, and its get_session holds no summary: ask it what it needs' };
        sessions.push(structuredClone({ ...g, post_turn_summary: summary ?? (/BLOCKED/.test(g.status_bucket || '') ? blocked : {}) }));
      }
    }
  }

  if (missing.length) return { snapshot: null, missing };
  return { snapshot: { now, ...(me ? { me } : {}), ...(stop ? { sessions_stop: stop, read_below_stop: [...filled.keys()].filter((id) => !seen.has(id)), gone: [...filled.values()].filter((g) => g.gone).map((g) => g.id) } : {}), sessions, triggers: t.data, asks }, missing: [] };
}

/** The input files older than `maxAgeMin` minutes at `nowMs`, by modification time. PURE given `mtimes`. */
export function staleInputs(mtimes, nowMs, maxAgeMin = MAX_AGE_MIN) {
  return Object.entries(mtimes)
    .filter(([, ms]) => nowMs - ms > maxAgeMin * 60_000)
    .map(([n, ms]) => `${n}: saved ${Math.round((nowMs - ms) / 60_000)} min ago (over ${maxAgeMin}); empty cc-in/ and read it again`);
}

function parseArgs(argv) {
  const o = { in: path.join(ROOT, '.scratch', 'cc-in'), out: path.join(ROOT, '.scratch', 'cc-snapshot.json'), now: null, me: sessionId(process.env), 'max-age-min': String(MAX_AGE_MIN) };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!['--in', '--out', '--now', '--me', '--max-age-min'].includes(k) || !argv[i + 1]) throw new Error(`unknown or incomplete argument ${k}`);
    o[k.slice(2)] = argv[++i];
  }
  if (o.now !== null && !Number.isFinite(Date.parse(o.now))) throw new Error('--now needs an ISO time');
  if (!(Number(o['max-age-min']) > 0)) throw new Error('--max-age-min needs a positive number');
  return o;
}

export function main(argv, { now = Date.now(), err = console.error } = {}) {
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    err(`cc-snapshot: ${e.message}\nusage: node tools/cc-snapshot.mjs [--in dir] [--out file] [--now ISO] [--me session_…] [--max-age-min N]`);
    return 64;
  }
  const files = {};
  const mtimes = {};
  for (const n of fs.existsSync(o.in) ? fs.readdirSync(o.in) : []) {
    if (!n.endsWith('.json')) continue; // digest.txt is read below
    const file = path.join(o.in, n);
    mtimes[n] = fs.statSync(file).mtimeMs;
    try {
      files[n] = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      files[n] = { unreadable: e.message };
    }
  }
  const nowIso = o.now || new Date(now).toISOString();
  // A digest replaces the saved results: the command center writes one or the other.
  const digestPath = path.join(o.in, 'digest.txt');
  let input = files;
  let digestMissing = [];
  if (fs.existsSync(digestPath)) {
    mtimes['digest.txt'] = fs.statSync(digestPath).mtimeMs;
    for (const n of Object.keys(mtimes)) if (n !== 'digest.txt') delete mtimes[n];
    ({ files: input, missing: digestMissing } = parseDigest(fs.readFileSync(digestPath, 'utf8')));
  }
  const built = buildSnapshot(input, { now: nowIso, me: o.me });
  // With a digest, a missing get_session read goes in its summaries section, not a file.
  const asked = digestMissing.length
    ? []
    : built.missing.map((m) => (fs.existsSync(digestPath) ? m.replace(/^summaries-\d+\.json: (get_session\(\S+\))/, 'digest.txt: add a "## summaries" line from $1').replace(/^summaries-\d+\.json: /, 'digest.txt "## summaries": ') : m));
  const missing = [...staleInputs(mtimes, now, Number(o['max-age-min'])), ...digestMissing, ...asked];
  if (missing.length) {
    fs.rmSync(o.out, { force: true });
    err(`cc-snapshot: not written. Missing, stale or malformed in ${path.relative(ROOT, o.in) || o.in}/:`);
    for (const m of missing) err(`  - ${m}`);
    return 2;
  }
  const { snapshot } = built;
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  fs.writeFileSync(o.out, `${JSON.stringify(snapshot)}\n`);
  err(`cc-snapshot: ${snapshot.sessions.length} sessions, ${snapshot.triggers.length} scheduled tasks, ${snapshot.asks.length} asks → ${path.relative(ROOT, o.out)}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
