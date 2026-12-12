#!/usr/bin/env node
/**
 * PreToolUse guard on `create_session`: never a second desk in one lane.
 *
 * Owner, 2026-12-12 (command center event fa31a112-15e4-4840-9f1b-b59670476d2f, on #4058): "Yes, add the
 * hook (Recommended)", after "we of course don't create duplicate desks and so we guard against that
 * right?". Desks are derived, never stored: a desk's handoff lives on `desk/<lane>`, so its open PR's
 * living record says whether a live session holds the desk (`state: working`) or handed it off. The check
 * is tools/handoff.js `deskConflict`, the same one `npm run handoff -- restore` calls.
 *
 * A create_session (or set_session_tags adding the tag) carrying `desk:<lane>` is refused (exit 2) while that
 * desk's record says `state: working`, or says handed off but the branch moved past the record's head (a
 * session took the baton and has not checkpointed yet). Tags are matched case- and space-blind. A session
 * that carries no desk tag passes untouched. When GitHub or the input cannot be read, the guard refuses and
 * says so: a duplicate desk costs more than a retry.
 *
 * A dead desk (its session archived without handing off) is freed the way `npm run baton -- take --sessions`
 * frees a branch: save your own `get_session` of the record's holder as `.scratch/desk-guard/<session id>.json`;
 * a holder that read shows archived no longer holds the desk.
 *
 * Test seams: DESK_GUARD_RECORDS=<json file> holds the records instead of reading GitHub;
 * DESK_GUARD_SESSIONS=<dir> replaces `.scratch/desk-guard/`.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = process.env.CLAUDE_PROJECT_DIR || path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

function refuse(message) {
  process.stderr.write(`desk-guard: ${message}\n`);
  process.exit(2);
}

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
} catch {
  refuse('could not read the tool input, so it refuses');
}
const ti = input?.tool_input || {};
const tags = [...(Array.isArray(ti.tags) ? ti.tags : []), ...(Array.isArray(ti.add) ? ti.add : [])];
const lanes = [...new Set(tags.map((t) => /^\s*desk\s*:\s*([A-Za-z0-9-]+)\s*$/i.exec(String(t))?.[1]?.toLowerCase()).filter(Boolean))];
if (!lanes.length) process.exit(0);

let handoff;
let relay;
try {
  handoff = require(path.join(root, 'tools', 'handoff.js'));
  relay = require(path.join(root, 'tools', 'relay-core.js'));
} catch (e) {
  refuse(`could not load the desk check (${e.message.split('\n')[0]}), so it refuses`);
}
const sessionsDir = process.env.DESK_GUARD_SESSIONS || path.join(root, '.scratch', 'desk-guard');

/** True when this session's own saved get_session of `id` shows it archived. */
function archived(id) {
  try {
    const read = JSON.parse(fs.readFileSync(path.join(sessionsDir, `${id}.json`), 'utf8'));
    return require(path.join(root, 'tools', 'session-pages.js')).isArchived(read);
  } catch {
    return false;
  }
}

function recordsFor(lane) {
  if (process.env.DESK_GUARD_RECORDS) return JSON.parse(fs.readFileSync(process.env.DESK_GUARD_RECORDS, 'utf8'));
  const pr = relay.prForBranch(relay.ghApi, `desk/${lane}`);
  if (!pr) return [];
  const comment = relay.livingComment(relay.ghApi, pr.number, relay.authLogin(relay.ghApi));
  const rec = comment && handoff.parseRecord(comment.body);
  if (!rec) return [];
  const living = relay.parseLiving(comment.body);
  return [{ ...rec, pr: pr.number, branch: pr.head.ref, holder: living?.session || null, recordHead: living?.head || null, tip: pr.head.sha }];
}

/** A record as the desk check sees it: taken after a handoff counts as working; an archived holder frees it. */
function judged(r) {
  if (r.holder && archived(r.holder)) return { ...r, state: `freed: its holder ${r.holder} is archived` };
  if (r.handedOff && r.recordHead && r.tip && !r.tip.startsWith(r.recordHead)) return { ...r, state: 'working' };
  return r;
}

for (const lane of lanes) {
  let records;
  try {
    records = recordsFor(lane).map(judged);
  } catch (e) {
    refuse(`could not read desk/${lane}'s handoff from GitHub (${e.message.split('\n')[0]}), so it refuses; try again`);
  }
  const verdict = handoff.deskConflict({ lane, records });
  if (!verdict.ok) refuse(verdict.reason);
}
process.exit(0);
