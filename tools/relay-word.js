/**
 * The owner's word, relayed from the command center, checked at its source (HARD RULE #31).
 *
 * The owner types `take over <branch>` (or `release #N`; for a PR parked at the merge gate, `finish|raise|go #N`) once, in the command center, and the command
 * center relays it to the session it concerns as
 *   `[owner, via command center <session id> event <event uuid>] <the owner's words, verbatim>`.
 * The relay line alone is another session's message, and another session's word never authorizes a
 * takeover. So the receiving session reads the source itself, with its own tools, and hands the raw
 * results to `npm run baton -- take --relay`:
 *   - `get_event(<session id>, <event uuid>)`                   → --event <file>
 *   - `list_sessions(mine: true, limit: 100)`                   → --sessions <file>
 *   - for `release all` only: `list_events(<session id>, before_id: <event uuid>, kinds: ["assistant"])`
 *                                                               → --digest <file>
 * This module runs every check on those results. It is PURE: no network, no clock, no fs (the caller
 * reads the files). Anything it does not recognize fails closed, so a changed API shape costs the owner
 * one question in the session, never a forged takeover.
 *
 * What it cannot see: whether the session called the tools it says it called. A session that writes the
 * files by hand forges them, the same class as editing the merge gate's transcript; no tool in a session
 * can stop that, so the rule (§Relay, "The owner's word, relayed from the command center") still binds.
 * Contract: engineering/workflow/relay.md §Relay.
 */

const RELAY_LINE = /^\[owner, via command center (session_[A-Za-z0-9]+) event ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\] ([\s\S]+)$/;
const PR_LIST = String.raw`#?\d+(?:\s*(?:,|and|&)?\s*#?\d+)*`;
const TAKE_FORM = /^take over\s+(\S+)$/i;
// A go-ahead that NAMES the PR frees it too (owner, 2026-12-03, #3727 P5, event 3da19ec1: "finish 3727"
// was refused). The number is required, so a bare "go", "yes" or "finish" never frees anything, and the
// three new verbs free a PR only while it is PARKED at the merge gate (`parked`): anywhere else "raise #N"
// is a routine order to a working holder, never a takeover (inversion, #3727).
const RELEASE_FORM = new RegExp(String.raw`^(release|finish|raise|go)\s+(${PR_LIST})$`, 'i');
const RELEASE_ALL = /^release all$/i;
const DIGEST_MARK = '🔓 Release digest';
const ARCHIVED = 'SESSION_STATUS_ARCHIVED';

/** `{ccSession, eventId, words}` from a relay line, or null when it is not one. */
function parseRelayLine(line) {
  const m = RELAY_LINE.exec(String(line || '').trim());
  return m ? { ccSession: m[1], eventId: m[2], words: m[3].trim() } : null;
}

/**
 * The JSON object inside a tool's raw output: the claude-code-remote tools wrap it in an
 * `<other-session …>` block with a header line. Takes the text from the first `{` to the last `}`.
 * @returns {object|null}
 */
function extractJson(text) {
  const s = String(text || '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const o = JSON.parse(s.slice(a, b + 1));
    return o && typeof o === 'object' ? (o.ccr && typeof o.ccr === 'object' ? o.ccr : o) : null;
  } catch {
    return null;
  }
}

/** PR numbers named in a `release #N, #M` list. */
const prNumbers = (list) => (String(list).match(/\d+/g) || []).map(Number);

/**
 * Is this `get_event` record a turn a person typed? Only the shape read on the command center counts
 * (2026-11-24 and 2026-11-29): a `user` event whose catch-all carries `client_platform` and a plain-text
 * `message.content`, with none of the marks a relayed message, a tool result or a subagent carries.
 * @returns {{text: string, at: number}|{problem: string}}
 */
function typedTurn(evidence, eventId) {
  const rows = Array.isArray(evidence?.data) ? evidence.data : null;
  if (!rows || rows.length !== 1) return { problem: 'the event file is not one get_event record' };
  const ev = rows[0];
  const u = ev?.user;
  if (!u || typeof u !== 'object') return { problem: 'the event is not a user turn' };
  if (u.uuid !== eventId) return { problem: `the event file holds ${u.uuid || 'no uuid'}, not ${eventId}` };
  const c = u.internal_anthropic_catchall;
  if (!c || typeof c !== 'object') return { problem: 'the event has no catch-all body (an unknown shape)' };
  if (typeof c.client_platform !== 'string' || !c.client_platform) return { problem: 'the turn carries no client_platform, so no person typed it on a known client' };
  for (const mark of ['origin', 'isSynthetic', 'tool_result_meta', 'tool_use_result', 'tool_use_id']) {
    if (c[mark] !== undefined && c[mark] !== null && c[mark] !== false) return { problem: `the turn carries ${mark}: a relayed message, a tool result or a subagent, not a typed turn` };
  }
  if (c.parent_tool_use_id) return { problem: 'the turn belongs to a subagent (parent_tool_use_id)' };
  if (c.message?.role !== 'user' || typeof c.message?.content !== 'string') return { problem: 'the turn is not plain text (a tool_result or a block list)' };
  const at = Date.parse(ev.created_at);
  if (!Number.isFinite(at)) return { problem: 'the event has no created_at' };
  return { text: c.message.content.trim(), at };
}

/** Text of an assistant record, or '' (thinking and tool calls carry none). */
function assistantText(ev) {
  const c = ev?.assistant?.internal_anthropic_catchall;
  if (!c || c.parent_tool_use_id) return '';
  const content = c.message?.content;
  if (!Array.isArray(content)) return '';
  return content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n').trim();
}

/**
 * Run every check. Each argument is already parsed (extractJson) or plain data.
 * @param {object} o
 * @param {string} o.line the relay line as received
 * @param {object|null} o.event get_event's record
 * @param {object|null} o.sessions list_sessions' page
 * @param {object|null} [o.digest] list_events before the event, assistant turns only (release all)
 * @param {string} o.branch the branch being taken
 * @param {number|null} o.pr its open PR
 * @param {number|null} o.tipAt the branch tip's commit time (ms), or null for a branch with no commits beyond main
 * @param {number|null} [o.sinceAt] the living comment's `since:` (ms), NaN when it is not a time, null when
 *   there is none
 * @returns {{ok: true, words: string, ccSession: string, eventId: string, at: number}|{ok: false, problems: string[]}}
 */
function checkRelay({ line, event, sessions, digest = null, branch, pr, tipAt, sinceAt = null, parked = false }) {
  const relay = parseRelayLine(line);
  if (!relay) return { ok: false, problems: ['not a relay line: expected "[owner, via command center session_<id> event <uuid>] <words>"'] };
  const problems = [];

  // 1. The sender is the one live command center.
  const rows = Array.isArray(sessions?.data) ? sessions.data : null;
  if (!rows) problems.push('the sessions file is not a list_sessions page');
  else {
    const live = rows.filter((s) => Array.isArray(s?.tags) && s.tags.includes('command-center') && s.session_status && s.session_status !== ARCHIVED);
    if (live.length !== 1) problems.push(`list_sessions shows ${live.length} live sessions tagged command-center, not exactly one`);
    else if (live[0].id !== relay.ccSession) problems.push(`the live command center is ${live[0].id}, not ${relay.ccSession}`);
    else if (live[0].tags.some((t) => t.startsWith('origin:desk-'))) problems.push('the command center carries an origin:desk-* tag: a desk started it, so it is not the owner\'s');
  }

  // 2. A person typed the turn.
  const turn = typedTurn(event, relay.eventId);
  if (turn.problem) problems.push(turn.problem);
  else {
    // 3. The relayed words are the typed words, in full.
    if (turn.text !== relay.words) problems.push(`the relayed words "${relay.words}" are not the typed words "${turn.text}"`);
    // 4. The whole turn is the command, and it names this branch or its PR.
    const take = TAKE_FORM.exec(turn.text);
    const release = RELEASE_FORM.exec(turn.text);
    if (take) {
      const target = take[1].replace(/^origin\//, '').replace(/[.,;:!]+$/, '');
      const named = target === branch || (pr && target === `#${pr}`);
      if (!named) problems.push(`"${turn.text}" names ${take[1]}, not ${branch}${pr ? ` or #${pr}` : ''}`);
    } else if (release) {
      if (!pr || !prNumbers(release[2]).includes(pr)) problems.push(`"${turn.text}" does not name ${pr ? `#${pr}` : 'this branch\'s PR (it has none)'}`);
      else if (release[1].toLowerCase() !== 'release' && !parked) problems.push(`"${turn.text}" frees only a PR parked at the merge gate, and #${pr} is not parked; elsewhere the owner types "release #${pr}"`);
    } else if (RELEASE_ALL.test(turn.text)) {
      // 6. `release all` answers the digest right before it, and that digest lists this PR.
      const before = Array.isArray(digest?.data) ? digest.data.map(assistantText).filter(Boolean) : null;
      const last = before?.length ? before[before.length - 1].replace(/^```\w*\n/, '') : '';
      if (!digest) problems.push('"release all" needs --digest: the command center\'s assistant turns before the event');
      else if (!last.startsWith(DIGEST_MARK)) problems.push(`the command center's last message before "release all" is not a ${DIGEST_MARK}`);
      else if (!pr || !new RegExp(String.raw`#${pr}\b`).test(last)) problems.push(`the release digest does not list ${pr ? `#${pr}` : 'this branch\'s PR'}`);
    } else {
      problems.push(`"${turn.text}" is not, as the whole turn, "take over <branch>", "release #N" (or "finish", "raise", "go #N") or "release all"`);
    }
    // 5. It is newer than what it frees.
    if (tipAt !== null && tipAt !== undefined && !(turn.at > tipAt)) problems.push('the owner typed it before the branch tip was committed: an old word cannot free a newer claim');
    if (sinceAt !== null && sinceAt !== undefined && !(turn.at > sinceAt)) problems.push('the owner typed it before the living comment\'s since: line (or that line is not a time)');
  }
  return problems.length ? { ok: false, problems } : { ok: true, words: relay.words, ccSession: relay.ccSession, eventId: relay.eventId, at: turn.at };
}

module.exports = { parseRelayLine, extractJson, typedTurn, assistantText, checkRelay, DIGEST_MARK };
