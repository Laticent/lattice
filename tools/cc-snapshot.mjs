#!/usr/bin/env node
/**
 * Build the command center's snapshot (the `Snapshot` in tools/cc-query-core.mjs) from what its
 * session tools returned, and refuse when a part is missing (#4058, PR 2). A snapshot assembled by
 * hand was the root of every defect cc:boot's live run found: a page not read, a summary missing, no
 * scheduled tasks, no ❓ items, and each came out as "none". This makes the snapshot one fixed step
 * whose gaps are named, never guessed.
 *
 * The command center saves each tool result as returned, into one folder (default .scratch/cc-in/):
 *   sessions-1.json, sessions-2.json, …  every list_sessions(mine: true, limit: 100) page, following
 *                                         after_id until has_more is false
 *   triggers.json                         list_triggers (limit 100)
 *   asks.json                             the ❓ items sent to it that have no card on a PR: [] when none
 *   summaries.json  (when asked for)      get_session for each session this tool names as unread
 * A page may be the raw tool result ({ccr: {data, has_more, …}}) or {data, has_more}.
 *
 *   node tools/cc-snapshot.mjs [--in dir] [--out file] [--now ISO] [--me session_…]
 *   npm run cc:boot                        builds .scratch/cc-snapshot.json from .scratch/cc-in/, then boots
 *
 * Exit: 0 written · 2 a part is missing (each named, with the call that fills it; nothing written) ·
 * 64 bad arguments.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { sessionId } = require('./relay-core.js');

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The rows and paging of one saved tool result, raw or unwrapped. */
function page(json) {
  const p = json?.ccr ?? json;
  return { data: Array.isArray(p?.data) ? p.data : null, hasMore: p?.has_more === true };
}

const isLive = (s) => !/ARCHIVED/.test(s.session_status || '');
const isWorking = (s) => /RUNNING|WORKING/.test(s.session_status || '') || /WORKING/.test(s.status_bucket || '');
const hasSummary = (s) => Boolean(s.post_turn_summary || s.external_metadata?.post_turn_summary);

/**
 * The snapshot from the saved tool results, or the parts missing. PURE: `files` maps a file name to
 * its parsed JSON (or undefined when absent). A live session that is not working and carries no
 * summary must be filled from `summaries.json` (get_session), since only a summary says whether it
 * waits on the owner.
 * @returns {{snapshot: object|null, missing: string[]}}
 */
export function buildSnapshot(files, { now, me = null } = {}) {
  const missing = [];
  const names = Object.keys(files).filter((n) => /^sessions-\d+\.json$/.test(n)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  const pages = names.map((n) => ({ n, ...page(files[n]) }));
  if (!pages.length) missing.push('sessions-1.json: list_sessions(mine: true, limit: 100)');
  for (const p of pages) if (!p.data) missing.push(`${p.n}: not a list_sessions result (no data array)`);
  const last = pages[pages.length - 1];
  if (last?.data && last.hasMore) missing.push(`sessions-${pages.length + 1}.json: list_sessions(mine: true, limit: 100, after_id: the last_id of ${last.n}); has_more is still true`);
  for (const p of pages.slice(0, -1)) if (p.data && !p.hasMore) missing.push(`${p.n} says has_more: false, but a later page follows: remove the extra page or re-read the list`);

  const seen = new Map();
  for (const p of pages) for (const s of p.data || []) if (s?.id && !seen.has(s.id)) seen.set(s.id, s);
  const sessions = [...seen.values()];

  const t = page(files['triggers.json']);
  if (!files['triggers.json'] || !t.data) missing.push('triggers.json: list_triggers(limit: 100)');
  else if (t.hasMore) missing.push('triggers.json has has_more: true: page list_triggers with its cursor and merge the rows');

  const asks = files['asks.json'];
  if (!Array.isArray(asks)) missing.push('asks.json: the ❓ items sent to you with no card on a PR, as a JSON array ([] when none)');

  // A summary fills a row the list did not carry it on.
  const filled = new Map();
  for (const g of [].concat(files['summaries.json'] || [])) {
    const s = g?.ccr ?? g;
    if (s?.id) filled.set(s.id, s);
  }
  for (const s of sessions) {
    if (!isLive(s) || isWorking(s) || hasSummary(s)) continue;
    const g = filled.get(s.id);
    // get_session is newer than the list row: its status wins (live, 2026-12-12: a row read as review-ready
    // had been archived since).
    if (g?.session_status) s.session_status = g.session_status;
    if (g?.status_bucket) s.status_bucket = g.status_bucket;
    const summary = g?.post_turn_summary ?? g?.external_metadata?.post_turn_summary;
    if (summary) s.post_turn_summary = summary;
    else if (g) s.post_turn_summary = {}; // read, and it holds no summary: nothing waits there
    else missing.push(`summaries.json: get_session(${s.id}) (${s.title || 'untitled'}: ${s.status_bucket || s.session_status || '?'}, no summary on its row)`);
  }

  if (missing.length) return { snapshot: null, missing };
  return { snapshot: { now, ...(me ? { me } : {}), sessions, triggers: t.data, asks }, missing: [] };
}

function parseArgs(argv) {
  const o = { in: path.join(ROOT, '.scratch', 'cc-in'), out: path.join(ROOT, '.scratch', 'cc-snapshot.json'), now: new Date().toISOString(), me: sessionId(process.env) };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!['--in', '--out', '--now', '--me'].includes(k) || !argv[i + 1]) throw new Error(`unknown or incomplete argument ${k}`);
    o[k.slice(2)] = argv[++i];
  }
  if (!Number.isFinite(Date.parse(o.now))) throw new Error('--now needs an ISO time');
  return o;
}

function main(argv) {
  let o;
  try {
    o = parseArgs(argv);
  } catch (err) {
    console.error(`cc-snapshot: ${err.message}\nusage: node tools/cc-snapshot.mjs [--in dir] [--out file] [--now ISO] [--me session_…]`);
    return 64;
  }
  const files = {};
  for (const n of fs.existsSync(o.in) ? fs.readdirSync(o.in) : []) {
    if (!n.endsWith('.json')) continue;
    try {
      files[n] = JSON.parse(fs.readFileSync(path.join(o.in, n), 'utf8'));
    } catch (err) {
      files[n] = { unreadable: err.message };
    }
  }
  const { snapshot, missing } = buildSnapshot(files, { now: o.now, me: o.me });
  if (!snapshot) {
    console.error(`cc-snapshot: not written. Missing from ${path.relative(ROOT, o.in) || o.in}/:`);
    for (const m of missing) console.error(`  - ${m}`);
    return 2;
  }
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  fs.writeFileSync(o.out, `${JSON.stringify(snapshot)}\n`);
  console.error(`cc-snapshot: ${snapshot.sessions.length} sessions, ${snapshot.triggers.length} scheduled tasks, ${snapshot.asks.length} asks → ${path.relative(ROOT, o.out)}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
