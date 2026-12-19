/**
 * The owner's word, relayed from the command center, checked at its source (HARD RULE #31).
 *
 * The owner types `take over <branch>` (or `release #N`; for a PR parked at the merge gate, `finish|raise|go #N`, or
 * their own words naming it once as `#N` and opening with an order for it: sendsWorkOn) once, in the command center,
 * or picks a command-center menu option whose label is that command ("Take over #4016 and #4013"), and the command
 * center relays it to the session it concerns as
 *   `[owner, via command center <session id> event <event uuid>] <the owner's words, verbatim>`.
 * The relay line alone is another session's message, and another session's word never authorizes a
 * takeover. So the receiving session reads the source itself, with its own tools, and hands the raw
 * results to `npm run baton -- take --relay`:
 *   - `get_event(<session id>, <event uuid>)`                   → --event <file>
 *   - `list_sessions(mine: true, limit: 100)`                   → --sessions <file>
 *   - for `release all` only: `list_events(<session id>, before_id: <event uuid>, kinds: ["assistant"])`
 *                                                               → --digest <file>
 *   - for a menu pick only: the same `list_events` call, which holds the question  → --ask <file>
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
// A menu option the owner picked may name several targets ("Take over #4016 and #4013"); each is a
// `#N` or a branch name, and the list is the whole label.
const TAKE_LIST = /^take over\s+([#\w./-]+(?:(?:\s*,\s*|\s*&\s*|\s+and\s+)[#\w./-]+)*)$/i;
// A go-ahead that NAMES the PR frees it too (owner, 2026-12-03, #3727 P5, event 3da19ec1: "finish 3727"
// was refused). The number is required, so a bare "go", "yes" or "finish" never frees anything, and the
// three new verbs free a PR only while it is PARKED at the merge gate (`parked`): anywhere else "raise #N"
// is a routine order to a working holder, never a takeover (inversion, #3727).
const RELEASE_FORM = new RegExp(String.raw`^(release|finish|raise|go)\s+(${PR_LIST})$`, 'i');
const RELEASE_ALL = /^release all$/i;
// The owner's own words, for a PR parked at the merge gate (owner, 2026-12-13: "i need the human workload
// to 10X faster"; "Relay once"): a typed turn that names the PR exactly once as `#N` and carries a word
// that opens with an order for it (sendsWorkOn) frees it, so "can we fix #4084 and get it to very high?" counts and the
// owner is not asked again in the worker's chat. An allowlist, not a denylist (checker, 2026-12-13): a
// status question ("is #4084 done?"), a quote or an aside frees nothing, because the command center's
// own choice to relay a remark must not turn it into a takeover. A word that holds, stops, merges or
// approves never frees, whatever else the turn says: "don’t fix #4084", "ship #4084" (a pushed fix would
// move the head the merge word covers). Curly apostrophes are read as straight ones (iOS types ’).
const NAMED_PR = /#(\d+)\b/g;
const HOLD_WORDS =
  /\b(?:\w+n't|dont|didnt|shouldnt|wont|cant|doesnt|isnt|wouldnt|couldnt|not|no|nope|nah|never|nobody|none|nothing|neither|nor|zero|forget|nvm|nevermind|disregard|belay|wrong|meant|oops|typo|hang\s+on|one\s+sec|maybe|scratch|jk|idk|hold|stop|wait|leave|pause|park|parked|merge|merged|automerge|arm|armed|ship|land|approve|approved|lgtm|queue|revert|roll(?:\s+\w+)?\s+back|rollback|broke|close|afk|cancel|skip|later|kill|drop|abandon|undo|delete|freeze|ignore|hands\s+off)\b/i;
const FREE_VERB = '(?:fix|raise|finish|address|continue|resume|reopen|rework|improve|redo|retry)';
const ASK_FORM = /^(?:(?:can|could|would)\s+(?:you|we)\s+|please\s+|let'?s\s+)/i;

/**
 * Does the turn START by sending work on PR `pr`? Structure, not a word anywhere (checker, 2026-12-13:
 * "who will fix #N?", "#N's address", a URL holding "fix" all freed under a word search). The order opens
 * the turn, after at most "can/could/would you/we", "please" or "let's", and points at the PR: "fix #N…",
 * "get #N [back] to…", or "#N: address…". A question frees only as "can/could/would
 * you/we …?", with one "?" and nothing after it.
 */
function sendsWorkOn(said, pr) {
  const t = said.trim();
  const ask = ASK_FORM.exec(t);
  const marks = (t.match(/\?/g) || []).length;
  if (marks && (!ask || /^(?:please|let)/i.test(ask[0]) || marks > 1 || !/\?\s*$/.test(t))) return false;
  const rest = t.slice(ask ? ask[0].length : 0);
  // The order names the PR itself: "fix it — #N is unrelated" must not free #N (checker, 2026-12-13).
  const target = `#${pr}`;
  // "fix #4134 is done" opens like an order but describes the PR (checker, 2026-12-13): a verb of being
  // or saying right after #N makes it a remark.
  if (new RegExp(`#${pr}(?:'s|\\s+(?:is|was|were|are|said|says))\\b|\\b${FREE_VERB}\\s+(?:is|was)\\b`, 'i').test(t)) return false;
  return (
    new RegExp(`^${FREE_VERB}\\s+${target}\\b`, 'i').test(rest) ||
    new RegExp(`^get\\s+${target}(?:\\s+back)?\\s+to\\b`, 'i').test(rest) ||
    new RegExp(`^#${pr}\\s*[:,]\\s*${FREE_VERB}\\b`, 'i').test(rest)
  );
}
const DIGEST_MARK = '🔓 Release digest';
// A digest answers `release all` for 7 days; past that the command center posts a fresh one (owner,
// 2026-12-11, command center event 092db921: "7 days is safe").
const DIGEST_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const ARCHIVED = 'SESSION_STATUS_ARCHIVED';

/**
 * The PRs a release digest puts to the owner: the PR that opens each top-level list line (`- [#N](url): …` or
 * `- #N …`, the bullet at the start of the line), read
 * from the mark up to the first blank line. The command center opens later messages with the digest and adds
 * other content after it (a decision list, a merge ask), and a list line's prose may name another PR ("Same
 * session as #4016"), as may an indented sub-bullet or a wrapped line; none was put to the owner for release. The real digest of 2026-12-11 03:17Z went on to
 * name #3927 and #3949 for merging and 24 more PRs, and its 03:16Z posts cross-referenced #4016 from #3903's line.
 * @returns {number[]}
 */
function digestPrs(text) {
  const list = String(text).split(/\r?\n[ \t]*\r?\n/)[0];
  return [...list.matchAll(/^[-*][ \t]+\[?#(\d+)\b/gm)].map((m) => Number(m[1]));
}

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
 * The one `user` record a `get_event` file must hold, for `eventId`, with its catch-all body.
 * @returns {{ev: object, c: object}|{problem: string}}
 */
function userRecord(evidence, eventId) {
  const rows = Array.isArray(evidence?.data) ? evidence.data : null;
  if (rows?.length !== 1) return { problem: 'the event file is not one get_event record' };
  const ev = rows[0];
  const u = ev?.user;
  if (!u || typeof u !== 'object') return { problem: 'the event is not a user turn' };
  if (u.uuid !== eventId) return { problem: `the event file holds ${u.uuid || 'no uuid'}, not ${eventId}` };
  const c = u.internal_anthropic_catchall;
  if (!c || typeof c !== 'object') return { problem: 'the event has no catch-all body (an unknown shape)' };
  return { ev, c };
}

/**
 * Is this `get_event` record a turn a person typed? Only the shape read on the command center counts
 * (2026-11-24 and 2026-11-29): a `user` event whose catch-all carries `client_platform` and a plain-text
 * `message.content` (a string, or the iOS client's list of text blocks), with none of the marks a
 * relayed message, a tool result or a subagent carries.
 * @returns {{text: string, at: number}|{problem: string}}
 */
function typedTurn(evidence, eventId) {
  const one = userRecord(evidence, eventId);
  if (one.problem) return one;
  const { ev, c } = one;
  if (typeof c.client_platform !== 'string' || !c.client_platform) return { problem: 'the turn carries no client_platform, so no person typed it on a known client' };
  // isMeta, isCompactSummary and isVisibleInTranscriptOnly mark turns the harness writes (hook context, a
  // summary), never seen with client_platform; refused anyway, since a text-block list is now read (checker, 2026-12-14).
  for (const mark of ['origin', 'isSynthetic', 'tool_result_meta', 'tool_use_result', 'tool_use_id', 'isMeta', 'isCompactSummary', 'isVisibleInTranscriptOnly']) {
    if (c[mark] !== undefined && c[mark] !== null && c[mark] !== false) return { problem: `the turn carries ${mark}: a relayed message, a tool result, a subagent or the harness, not a typed turn` };
  }
  if (c.parent_tool_use_id) return { problem: 'the turn belongs to a subagent (parent_tool_use_id)' };
  const text = c.message?.role === 'user' ? plainText(c.message.content) : null;
  if (text === null) return { problem: 'the turn is not plain text (a tool_result, an image or another block)' };
  const at = Date.parse(ev.created_at);
  if (!Number.isFinite(at)) return { problem: 'the event has no created_at' };
  return { text: text.trim(), at };
}

/**
 * A typed turn's words, or null. The iOS client has sent both a string (2026-11-24, 2026-11-29) and a
 * list of text blocks (`[{ type: 'text', text }]`, 2026-12-14; the decision record's §Event shapes),
 * joined here by a line break. A list with any other block (a tool_result, an image) or an empty list
 * is not typed text.
 */
function plainText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content) || !content.length) return null;
  if (!content.every((b) => b && typeof b === 'object' && b.type === 'text' && typeof b.text === 'string')) return null;
  return content.map((b) => b.text).join('\n');
}

/**
 * Is this `get_event` record the owner's answer to the command center's own AskUserQuestion? The answer
 * record alone cannot say which tool produced it, or whether the command center filled the answer in
 * itself, so it is read against `ask`: the command center's assistant turns before the event
 * (`list_events` with `before_id` set to the event, `kinds: ["assistant"]`). The call must be an
 * `AskUserQuestion` in the command center's own thread, with no pre-filled `answers`: only a person
 * answers those (the rule `.claude/hooks/owner-merge-gate.mjs` `askedByUs` applies to a merge pick).
 * The answer record is the shape read on 2026-12-11 (event 15e391ea, the owner's pick of "Take over
 * #4016 and #4013"): a `user` event whose ONE content block is that call's `tool_result`, not an
 * error, with `tool_result_meta` for exactly that call and not a denial, and `tool_use_result.answers`.
 * A send_message from another session carries `origin` and no `answers`; a subagent carries
 * `isSynthetic` or `parent_tool_use_id`. The picked labels are read from the QUESTION's options: a
 * single-select answer must equal one label; a multi-select answer must split into distinct labels
 * joined by ", " in exactly one way. Anything else, text typed under "Other" included, picks nothing.
 * @returns {{labels: string[], at: number}|{problem: string}}
 */
function menuAnswer(evidence, eventId, ask) {
  const one = userRecord(evidence, eventId);
  if (one.problem) return one;
  const { ev, c } = one;
  for (const mark of ['origin', 'isSynthetic']) {
    if (c[mark] !== undefined && c[mark] !== null && c[mark] !== false) return { problem: `the answer carries ${mark}: a relayed message or a subagent, not the owner's pick` };
  }
  if (c.parent_tool_use_id) return { problem: 'the answer belongs to a subagent (parent_tool_use_id)' };
  const blocks = c.message?.role === 'user' && Array.isArray(c.message?.content) ? c.message.content : null;
  const block = blocks?.length === 1 && blocks[0]?.type === 'tool_result' ? blocks[0] : null;
  if (!block?.tool_use_id) return { problem: 'the turn is neither typed text nor one tool_result' };
  if (block.is_error) return { problem: 'the tool_result is an error, not an answer' };
  const meta = Array.isArray(c.tool_result_meta) ? c.tool_result_meta : [];
  if (meta.length !== 1 || meta[0]?.id !== block.tool_use_id) return { problem: 'the tool_result_meta does not record exactly this tool call' };
  if (meta[0]?.permission_decision?.decision !== 'accept') return { problem: 'the question was not answered (its permission decision is not accept)' };
  const answers = c.tool_use_result?.answers;
  if (!answers || typeof answers !== 'object') return { problem: 'the tool_result holds no answers' };

  // The call itself, in the command center's own thread.
  if (!Array.isArray(ask?.data)) return { problem: 'a menu pick needs --ask: the command center\'s assistant turns before the event' };
  const calls = ask.data
    .map((r) => r?.assistant?.internal_anthropic_catchall)
    .filter((x) => x && !x.parent_tool_use_id && Array.isArray(x.message?.content))
    .flatMap((x) => x.message.content)
    .filter((x) => x?.type === 'tool_use' && x.id === block.tool_use_id);
  if (calls.length !== 1) return { problem: `the --ask turns hold ${calls.length} command-center calls with id ${block.tool_use_id}, not one` };
  const call = calls[0];
  if (call.name !== 'AskUserQuestion') return { problem: `the answered call is ${call.name || 'unnamed'}, not AskUserQuestion` };
  const pre = call.input?.answers;
  if (pre !== undefined && pre !== null && !(typeof pre === 'object' && !Object.keys(pre).length)) return { problem: 'the question carried pre-filled answers: the command center answered it, not the owner' };
  const questions = Array.isArray(call.input?.questions) ? call.input.questions : [];

  const labels = [];
  for (const q of questions) {
    const answer = answers[q?.question];
    if (typeof answer !== 'string') continue;
    const options = [...new Set((Array.isArray(q.options) ? q.options : []).map((o) => o?.label).filter((l) => typeof l === 'string' && l))];
    if (q.multiSelect !== true) {
      if (options.includes(answer)) labels.push(answer);
      continue;
    }
    const ways = splits(answer, options);
    if (ways.length === 1) labels.push(...ways[0]);
  }
  if (!labels.length) return { problem: 'the answer is not exactly the question\'s options (an "Other" text, or a pick that reads more than one way)' };
  const at = Date.parse(ev.created_at);
  if (!Number.isFinite(at)) return { problem: 'the event has no created_at' };
  return { labels, at };
}

/** Every way `answer` is distinct `labels` joined by ", " (at most 2 are looked for: one is the only pass). */
function splits(answer, labels, from = 0, used = []) {
  if (from === answer.length) return used.length ? [used] : [];
  const out = [];
  for (const l of labels) {
    if (used.includes(l) || !answer.startsWith(l, from)) continue;
    const end = from + l.length;
    if (end === answer.length) out.push([...used, l]);
    else if (answer.startsWith(', ', end)) out.push(...splits(answer, labels, end + 2, [...used, l]));
    if (out.length > 1) break;
  }
  return out;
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
 * @param {object|null} [o.ask] list_events before the event, assistant turns only (a menu pick: the question)
 * @param {string} o.branch the branch being taken
 * @param {number|null} o.pr its open PR
 * @param {number|null} o.tipAt the branch tip's commit time (ms), or null for a branch with no commits beyond main
 * @param {number|null} [o.sinceAt] the living comment's `since:` (ms), NaN when it is not a time, null when
 *   there is none
 * @returns {{ok: true, words: string, ccSession: string, eventId: string, at: number}|{ok: false, problems: string[]}}
 */
function checkRelay({ line, event, sessions, digest = null, ask = null, branch, pr, tipAt, sinceAt = null, parked = false }) {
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

  // 2. A person typed the turn, or picked a menu option in the command center (owner, 2026-12-11,
  // event c313aa05): a pick counts only when the option's label is itself the command.
  const viaMenu = event?.data?.[0]?.user?.internal_anthropic_catchall?.tool_use_result?.answers !== undefined;
  const pick = viaMenu ? menuAnswer(event, relay.eventId, ask) : null;
  const turn = viaMenu ? (pick.problem ? pick : { text: relay.words, at: pick.at }) : typedTurn(event, relay.eventId);
  if (turn.problem) problems.push(turn.problem);
  else {
    // 3. The relayed words are the typed words, in full; or one whole option label the owner picked.
    if (viaMenu) {
      if (!pick.labels.includes(relay.words)) problems.push(`the relayed words "${relay.words}" are not an option the owner picked (${pick.labels.map((l) => `"${l}"`).join(', ')})`);
    } else if (turn.text !== relay.words) problems.push(`the relayed words "${relay.words}" are not the typed words "${turn.text}"`);
    // 4. The whole turn (or the whole label) is the command, and it names this branch or its PR.
    const take = viaMenu ? TAKE_LIST.exec(turn.text) : TAKE_FORM.exec(turn.text);
    const release = RELEASE_FORM.exec(turn.text);
    if (take) {
      // A label's list splits only at ", ", " & " or " and ", and its items are kept whole: "claude/x.and.y"
      // is one branch, never claude/x (checker, 2026-12-11). A typed turn names one target, as before.
      const targets = viaMenu
        ? take[1].split(/\s*,\s*|\s*&\s*|\s+and\s+/i).map((t) => t.replace(/^origin\//, ''))
        : [take[1].replace(/^origin\//, '').replace(/[.,;:!]+$/, '')];
      const named = targets.some((t) => t === branch || (pr && t === `#${pr}`));
      if (!named) problems.push(`"${turn.text}" names ${targets.join(', ')}, not ${branch}${pr ? ` or #${pr}` : ''}`);
    } else if (release) {
      if (!pr || !prNumbers(release[2]).includes(pr)) problems.push(`"${turn.text}" does not name ${pr ? `#${pr}` : 'this branch\'s PR (it has none)'}`);
      else if (release[1].toLowerCase() !== 'release' && !parked) problems.push(`"${turn.text}" frees only a PR parked at the merge gate, and #${pr} is not parked; elsewhere the owner types "release #${pr}"`);
    } else if (!viaMenu && !RELEASE_ALL.test(turn.text) && [...turn.text.matchAll(NAMED_PR)].length) {
      const said = turn.text.replace(/[\u2018\u2019\u02bc]/g, "'");
      const named = [...said.matchAll(NAMED_PR)].map((m) => Number(m[1]));
      if (named.length !== 1) problems.push(`"${turn.text}" names ${named.length} PRs; the owner's own words free one PR, named once`);
      else if (!pr || named[0] !== pr) problems.push(`"${turn.text}" names #${named[0]}, not ${pr ? `#${pr}` : 'this branch\'s PR (it has none)'}`);
      else if (!parked) problems.push(`"${turn.text}" frees only a PR parked at the merge gate, and #${pr} is not parked; elsewhere the owner types "release #${pr}"`);
      else if (HOLD_WORDS.test(said)) problems.push(`"${turn.text}" holds, stops, merges or approves #${pr}; it frees nothing`);
      else if (!sendsWorkOn(said, pr)) problems.push(`"${turn.text}" does not open by sending #${pr} work ("fix #${pr}", "can we raise #${pr}…?", "#${pr}: address…"); a remark or a question frees nothing`);
    } else if (!viaMenu && RELEASE_ALL.test(turn.text)) {
      // 6. `release all` answers a digest before it (the newest one), and that digest lists this PR.
      // Other turns may come between: desk reports land while the owner reads (owner, 2026-12-11,
      // event c313aa05); before that the digest had to be the command center's last message.
      // Newest by created_at, not by the page's order, which list_events does not promise.
      const rows = Array.isArray(digest?.data) ? digest.data : null;
      const dated = (rows || []).map((r) => ({ at: Date.parse(r?.created_at), text: assistantText(r).replace(/^```\w*\n/, '') }));
      const newest = dated.filter((d) => d.text.startsWith(DIGEST_MARK)).sort((x, y) => x.at - y.at).pop();
      const latest = newest?.text;
      if (!rows) problems.push('"release all" needs --digest: the command center\'s assistant turns before the event');
      else if (dated.some((d) => !Number.isFinite(d.at))) problems.push('a --digest turn has no created_at, so the newest digest cannot be told');
      else if (!latest) problems.push(`the command center's messages before "release all" hold no ${DIGEST_MARK}`);
      else if (!(newest.at <= turn.at)) problems.push('the newest release digest is dated after "release all": it cannot be what the owner answered');
      else if (!(turn.at - newest.at <= DIGEST_MAX_AGE_MS)) problems.push('the newest release digest is more than 7 days older than "release all": the command center posts a fresh digest first');
      else if (!pr || !digestPrs(latest).includes(pr)) problems.push(`the newest release digest does not list ${pr ? `#${pr}` : 'this branch\'s PR'}`);
    } else if (viaMenu) {
      problems.push(`the picked option "${turn.text}" is not, as the whole label, "take over <branches or #PRs>" or "release #N" (or "finish", "raise", "go #N")`);
    } else {
      problems.push(`"${turn.text}" is not, as the whole turn, "take over <branch>", "release #N" (or "finish", "raise", "go #N") or "release all", and names no parked PR as #N`);
    }
    // 5. It is newer than what it frees.
    if (tipAt !== null && tipAt !== undefined && !(turn.at > tipAt)) problems.push('the owner typed it before the branch tip was committed: an old word cannot free a newer claim');
    if (sinceAt !== null && sinceAt !== undefined && !(turn.at > sinceAt)) problems.push('the owner typed it before the living comment\'s since: line (or that line is not a time)');
  }
  return problems.length ? { ok: false, problems } : { ok: true, words: relay.words, ccSession: relay.ccSession, eventId: relay.eventId, at: turn.at };
}

// TAKE_LIST and RELEASE_FORM are the whole-label FORMS a menu pick must take: tools/relay-question.mjs checks
// each label it builds against them, so no label fails on its form. Whether a pick frees this branch (parked,
// the right target) is still checkRelay's call. HOLD_WORDS: tools/merge-question.mjs ends a label's title
// words at the first one, so a label never says "stop" or "wait" while a tap merges.
module.exports = { parseRelayLine, extractJson, typedTurn, menuAnswer, assistantText, checkRelay, digestPrs, DIGEST_MARK, DIGEST_MAX_AGE_MS, HOLD_WORDS, RELEASE_FORM, TAKE_LIST };
