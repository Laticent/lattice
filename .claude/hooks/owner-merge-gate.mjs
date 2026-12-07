#!/usr/bin/env node
/**
 * PreToolUse gate on merges: a PR merges when the owner said so, and only then.
 *
 * The owner's rule (2026-12-05, relayed by the command center, recorded on #3810): "I type merge #N
 * or merge N and you just merge it. ... user events are me, agent events are you." Then: "keep head
 * and negation."
 *   1. The owner approves #N by typing `merge #N` or `merge N` anywhere in a message, in any session
 *      (several at once: `merge #N, #M`; the typo `merger #N` counts). Picking an option that reads
 *      "merge #N" in a question the session asked counts the same. The approval does not lapse.
 *   2. Negation: a negation, a stop or a condition earlier in the same sentence ("don't", "not",
 *      "stop", "hold", "can't", "if", "once", "before"…), a condition after it ("… once CI is green"),
 *      or a question (a "?", or a sentence that opens "why/did/should/can…") approves nothing, and
 *      neither does quoted text (a code span, "double quotes", a `>` line). Only a picked option whose
 *      label STARTS with "merge #N" counts.
 *   3. Head: the approval binds to #N's head when the owner typed it, or, for a pick, when the
 *      question was asked. If the PR's head was pushed after that, the merge is refused and the
 *      session asks once more.
 *   4. Agent events never approve: a relayed message, a desk brief, a subagent report, hook output or
 *      a tool result is not the owner, and a subagent's own merge call is refused.
 *   5. Stops: a later "don't merge #N", "hold #N", "stop", "not yet", "stop all merges (except #N)",
 *      "don't merge them" takes back the approvals before it (`revocations`). A new word approves again.
 * Workflow 1.0 (owner, 2026-12-06):
 *   6. A hedge, a delay or a report approves nothing ("maybe merge #N", "merge #N later", "merge #N jk",
 *      "the merge #N failed").
 *   7. `afk` is a standing "merge all very high" until `back`, a full stop or 12 hours: a PR arms through
 *      arm-batch when its newest 🚦 card passes tools/merge-eligible.mjs's card rules: the owner's account,
 *      unedited, VERY HIGH, MERGE, graded by a checker, naming the current head (`afkSince`, `afkCardReason`).
 *   8. `revert #N` lets `node tools/revert.mjs N --arm` run, and nothing else.
 * Below VERY HIGH, the session asks once whether to merge anyway or raise it; that is a workflow
 * step (engineering/workflow/merging.md §Merging), not this file's.
 *
 * Scope: `merge_pull_request` and `enable_pr_auto_merge`, and Bash commands that write to a PR's
 * `/merge` or `/auto_merge` endpoint or run `tools/arm-batch.mjs … --arm`. On Bash every PR the
 * command names must be approved, and a command whose PR it cannot read (a variable, a script) is
 * refused. .claude/settings.json runs this file as it is on origin/main, so it imports nothing but
 * Node built-ins.
 *
 * What it is for: catching an honest mistake (an agent reading a relayed or pasted word as the owner's,
 * merging a head the owner never saw, misreading "don't merge"). It does NOT hold against a hostile
 * agent: one that repoints its local `origin/main` ref, writes a row into its own transcript, or hides
 * a merge in a script file or an inline program defeats any text gate (red team, 2026-12-05). The owner
 * can always merge, or revert, from GitHub itself.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * `merge #N`, `merge N`, `merge PR #N`, `merge: #N`, `merge #N, #M and N`, and the typo `merger`. A
 * PR number has three or more digits and is not part of a date (`merge 2026-12-05` names nothing).
 */
const PR = String.raw`#?\d{3,}(?![\d-])`;
/** The verbs that approve: merge (and the typo `merger`), ship, land. */
const VERB = String.raw`\b(?:merg(?:er?)?|ship|land)\b`;
/** `revert #N`: the owner's word to undo a merged PR (owner, 2026-12-06, Workflow 1.0). */
export const REVERT_WORD = new RegExp(String.raw`\brevert(?:\s*:)?\s*(?:PRs?\s*)?(${PR}(?:(?:\s*,\s*|\s+and\s+|\s*&\s*|\s+)${PR})*)`, 'gi');
const MERGE_WORD = new RegExp(String.raw`${VERB}(?:\s*:)?\s*(?:PRs?\s*)?(${PR}(?:(?:\s*,\s*|\s+and\s+|\s*&\s*|\s+)${PR})*)`, 'gi');
/**
 * Words that hold a `merge #N` when they come before it in the same sentence: a negation or a stop
 * ("don't", "not", "never", "stop", "hold", "cancel", "can't", "won't", "shouldn't", "wait") or a
 * condition ("if", "once", "after", "before", "until", "when", "unless").
 */
const HOLD_BEFORE = /\b(?:do\s*n[o']?t|don'?t|dont|not|no|never|stop|hold|cancel|wait|can'?t|cannot|won'?t|wouldn'?t|shouldn'?t|mustn'?t|if|once|after|before|until|when|unless)\b/i;
/** A condition after it in the same sentence: "merge #N once CI is green" waits for something. */
const HOLD_AFTER = /\b(?:if|once|after|before|until|when|unless)\b/i;
/**
 * A delay or a maybe in the same clause after it (owner, 2026-12-06, Workflow 1.0): "merge #N later",
 * "merge #N tomorrow", "merge #N maybe", "merge #N jk". Only up to the next comma or dash, so "merge #N,
 * it fixes the broken export" still approves. A stop later in the message is not a hedge: the 2026-12-05
 * rule keeps it a stop that takes back only what it names.
 */
const HEDGE_AFTER = /\b(?:later|tomorrow|tonight|next\s+(?:week|month|time)|eventually|someday|maybe|probably|perhaps|hmm+|jk|kidding)\b/i;
/** A maybe in the same clause before it: "maybe merge #N", "I'd merge #N", "the bot said merge #N". */
const HEDGE_BEFORE = /\b(?:maybe|probably|perhaps|could|would|might|i'?d|we'?d|said|says)\b/i;
/** The clause around the word: text after the last comma or dash before it, or up to the first one after it. */
const CLAUSE_BREAK = /[,;:\u2013\u2014]|\s-\s/;
const clauseBefore = (t) => t.split(CLAUSE_BREAK).at(-1);
const clauseAfter = (t) => t.split(CLAUSE_BREAK)[0];
/** `revert #N` stands alone: only lead words before it, and after it nothing, an explanation after a comma or dash, or please/now. */
const REVERT_LEAD = /^\s*(?:(?:ok(?:ay)?|yes|yep|please|pls|go\s+ahead(?:\s+and)?|now|then|so)[\s,]+)*$/i;
const REVERT_TAIL = /^\s*(?:(?:please|pls|now|asap|thanks)\b[\s!.]*)*(?:$|[,;:\u2013\u2014]|\s-\s|-\s)/i;
const CARVE_OUT = /\b(?:but\s+not|but|except|not|skip(?:ping)?)\s+(?:#?\d{3,}(?![\d-])[\s,]*(?:and\s+|&\s*)?)+/gi;
/** A sentence that opens like a question approves nothing, "?" or not ("why did you merge #N"). */
const QUESTION_START = /^\s*(?:why|did|do|does|should|shall|can|could|would|will|is|are|was|were|have|has|how|what|who)\b/i;
/** The end of a sentence: . ! ? followed by a space or the end, or a line break ("v2.1" and "x.md" are not ends). */
const SENTENCE_END = /[.!?](?=\s|$)|\n/g;
export const DEFAULT_REPO = 'Laticent/lattice';

/** Text as typed: compatibility forms folded, invisible format marks removed, smart quotes made plain. */
const clean = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[‘’‛′ʼ]/g, "'")
    .replace(/[“”‟″]/g, '"');

/**
 * Text the owner quoted rather than said: a code block, a `backtick` span, a "double-quoted" span or a
 * `>` quote line. A pasted card that reads "reply `merge #N`" approves nothing.
 */
const unquoted = (t) =>
  t
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/"[^"\n]*"/g, ' ')
    .replace(/^\s*>.*$/gm, ' ');

/** The PRs one message approves (`word` picks the verb: merge, or revert). PURE. */
export function namedPrs(text, word = MERGE_WORD) {
  const t = unquoted(clean(text));
  const ends = [...t.matchAll(SENTENCE_END)].map((m) => m.index);
  const prs = new Set();
  for (const m of t.matchAll(new RegExp(word.source, word.flags))) {
    const start = Math.max(-1, ...ends.filter((e) => e < m.index)) + 1;
    const stop = ends.find((e) => e >= m.index + m[0].length) ?? t.length;
    const before = t.slice(start, m.index);
    const after = t.slice(m.index + m[0].length, stop).replace(CARVE_OUT, ' ');
    if (HOLD_BEFORE.test(before) || HOLD_AFTER.test(after) || QUESTION_START.test(before)) continue;
    if (HEDGE_BEFORE.test(clauseBefore(before)) || HEDGE_AFTER.test(clauseAfter(after)) || /\bthe\s*$/i.test(before)) continue;
    if (word === REVERT_WORD && !(REVERT_LEAD.test(before) && REVERT_TAIL.test(t.slice(m.index + m[0].length, stop)))) continue;
    if (t[stop] === '?') continue;
    for (const n of m[1].match(/\d+/g)) prs.add(Number(n));
  }
  return prs;
}

/**
 * The group approvals in one message: `merge all`, `ship them`, `merge everything`, `ship it` (the one PR
 * of the latest merge question), and a card-level filter (`merge all very high`, `ship the high ones`,
 * `merge only high`). Each is { one, levels, except }: `levels` is null (every level) or the card levels
 * it covers ("very high" is VERY HIGH only; "high" is HIGH and VERY HIGH; "only high" is HIGH only);
 * `except` lists PRs carved out ("ship all except #3811"). The same holds as `namedPrs` apply. PURE.
 */
/**
 * A bare reply with no verb, as the whole message: `all`, `all of them`, `everything`, `yes all`,
 * `all very high`, `very high`, `all high`, `high`, `only high`. A verbless word counts only as the
 * whole message, since "all" and "high" are everyday words.
 */
const BARE = /^\s*(?:(?:yes|ok|okay|sure|go)[\s,!]+)?(?:(all|everything)(?:\s+of\s+them)?(?:\s+(very\s+high|high)(?:\s+(?:ones|prs|cards))?)?|(?:the\s+)?(very\s+high|high)(?:\s+(?:ones|prs|cards))?|(only\s+high|high\s+only))\s*[.!]*\s*$/i;
const LEVEL_WORD = String.raw`(very\s+high|high)`;
const GROUP_LEAD = String.raw`(?:(?:ok(?:ay)?|yes|yep|sure|great|good|please|go\s+ahead(?:\s+and)?|then|so|now|alright)[\s,!]*)*`;
/**
 * One sentence of a group approval: [lead] VERB OBJECT [only] [, except …] [please|now|thanks]. OBJECT is
 * `it`, or all/them/everything/these/those/'em/the lot [of them] [very high|high [ones]], or [the|all
 * [the]] very high|high [ones|prs|cards], or only [the] high [ones]. Groups: 1 it · 2 a level after
 * "all" · 3 a level alone · 4 only-high · 5 a trailing "only" · 6 the carve-out.
 */
const GROUP_SENTENCE = new RegExp(
  String.raw`^\s*${GROUP_LEAD}\b(?:merg(?:er?)?|ship|land)\s+(?:(it)|(?:them|all|everything|these|those|'?em|the\s+lot)(?:\s+of\s+them)?(?:\s+all)?(?:\s+(?:the\s+)?${LEVEL_WORD}(?:\s+(?:ones|prs|cards))?)?|(?:the\s+|all\s+(?:the\s+)?)?${LEVEL_WORD}(?:\s+(?:ones|prs|cards))?|only\s+(?:the\s+)?(high)(?:\s+(?:ones|prs|cards))?)(\s+only)?(?:\s*,?\s*(?:except|but(?:\s+not)?|excluding|apart\s+from|skip(?:ping)?|without|other\s+than|besides|not)\s+([^.!?]+?))?(?:\s*,?\s*(?:please|now|then|thanks|too))*\s*[.!]*\s*$`,
  'i',
);

export function groupApprovals(text) {
  const t = unquoted(clean(text));
  const out = [];
  const bare = BARE.exec(t);
  if (bare) {
    const lvl = (bare[2] || bare[3] || '').toLowerCase().replace(/\s+/, ' ');
    const levels = bare[4] ? ['HIGH'] : lvl === 'very high' ? ['VERY HIGH'] : lvl === 'high' ? ['HIGH', 'VERY HIGH'] : null;
    out.push({ one: false, levels, except: [], exceptLevels: [], bare: true });
    return out;
  }
  // Strict grammar, one sentence at a time (checker, 2026-12-05: "the merge risk is very high" and "we
  // ship them weekly" approved PRs). The verb opens the sentence (after "ok", "yes", "go ahead"…) and
  // only a fixed object may follow; anything else is ordinary speech and approves nothing.
  const ends = [-1, ...[...t.matchAll(SENTENCE_END)].map((m) => m.index), t.length];
  for (let i = 0; i + 1 < ends.length; i++) {
    const g = GROUP_SENTENCE.exec(t.slice(ends[i] + 1, ends[i + 1]));
    if (!g || t[ends[i + 1]] === '?') continue;
    const [, it, lvlAfter, lvlAlone, onlyHigh, onlyTail, carve] = g;
    const lvl = String(lvlAfter || lvlAlone || '').toLowerCase().replace(/\s+/, ' ');
    const levels = onlyHigh || (lvl === 'high' && onlyTail) ? ['HIGH'] : lvl === 'very high' ? ['VERY HIGH'] : lvl === 'high' ? ['HIGH', 'VERY HIGH'] : null;
    const except = carve ? PR_NUMBERS(carve) : [];
    const exceptLevels = carve ? [...carve.matchAll(/\b(very\s+high|high|medium|low)\b/gi)].map((m) => m[1].toUpperCase().replace(/\s+/, ' ')) : [];
    // A carve-out that names neither a PR nor a level is not understood: approve nothing.
    if (carve && !except.length && !exceptLevels.length) continue;
    out.push({ one: Boolean(it), levels, except, exceptLevels, bare: false });
  }
  return out;
}

/** A word that stops a merge: "stop", "hold", "don't", "cancel", "wait", "pause", "halt", "abort", "freeze", "not", "never". */
const STOP_WORD = /\b(?:do\s*n[o']?t|don'?t|dont|stop|hold|cancel|wait|pause|halt|abort|freeze|never|not)\b/i;
/**
 * A message that opens with a stop: "stop", "not yet", "no wait", "hang on", "hold up", "cancel that",
 * "scratch that", "nvm", "stop, I need to look first". When the message approves nothing, it stops
 * every approval before it.
 */
const OPENS_WITH_STOP = /^\s*(?:(?:actually|ok|okay|please|wait|no)[\s,!.]+)?(?:stop|hold|wait|pause|halt|abort|freeze|cancel|no|nope|nah|not\s+yet|don'?t|do\s+not|hang\s+on|hold\s+(?:up|on|off|it|everything|all)|scratch\s+that|never\s*mind|nvm)\b/i;
/** "stop all merges", "hold everything", "don't merge anything": every approval, whatever PR it also names. */
const STOP_ALL = /\b(?:all|everything|anything|every\s+merge)\b/i;
/** "… except #N" / "… but #N": PRs a stop leaves approved. */
const KEEP = /\b(?:except|but|other\s+than|besides|apart\s+from)\b([^.!?\n]*)/i;
const PR_NUMBERS = (s) => [...s.matchAll(/#?(\d{3,})(?![\d-])/g)].map((m) => Number(m[1]));

/**
 * What one message takes back (owner, 2026-12-05: "i want to be able to say don't merge or stop the
 * merge. there should be permutations too"): { all, group, prs, keep }. `all`: every approval given
 * before it ("stop", "not yet", "hold everything", "stop all merges except #N", "stop the merge");
 * `group`: the latest merge question's PRs ("don't merge them"; with no question it falls back to
 * all); `prs`: the PRs it names after the stop word ("don't merge #N", "hold #N", "cancel #N", "not #N");
 * `keep`: PRs an `all` leaves approved ("except #N"). Questions count: a stop errs toward holding. PURE.
 */
export function revocations(text) {
  const t = unquoted(clean(text));
  const out = { all: false, group: false, prs: new Set(), keep: new Set() };
  // An opening stop whose first clause names no PR ("stop merging, #3811 broke main") stops everything;
  // "stop #3810" names what it stops.
  const firstClause = t.split(/[,;:.!?\n]/)[0];
  const GROUP = /\b(?:them|these|those|'?em)\b/i;
  if (OPENS_WITH_STOP.test(t) && !GROUP.test(firstClause) && !PR_NUMBERS(firstClause).length && !namedPrs(t).size && !groupApprovals(t).length) {
    out.all = true;
    const keep = KEEP.exec(t);
    if (keep) for (const n of PR_NUMBERS(keep[1])) out.keep.add(n);
  }
  const ends = [-1, ...[...t.matchAll(SENTENCE_END)].map((m) => m.index), t.length];
  for (let i = 0; i + 1 < ends.length; i++) {
    const sentence = t.slice(ends[i] + 1, ends[i + 1]);
    const at = sentence.search(STOP_WORD);
    if (at < 0) continue;
    // Only what follows the stop word: "merge #3810, it does not touch the engine" stops nothing.
    const rest = sentence.slice(at);
    const keep = KEEP.exec(rest);
    const scope = keep ? rest.slice(0, keep.index) : rest;
    const nums = PR_NUMBERS(scope);
    const verb = new RegExp(VERB, 'i').test(scope) || /\b(?:merging|shipping|landing)\b/i.test(scope);
    if (GROUP.test(scope) && !nums.length) out.group = true;
    else if (STOP_ALL.test(scope) && (verb || nums.length || /\b(?:all|everything)\b/i.test(scope))) {
      out.all = true;
      if (keep) for (const n of PR_NUMBERS(keep[1])) out.keep.add(n);
    } else if (nums.length) for (const n of nums) out.prs.add(n);
    else if (verb) out.all = true;
  }
  // A message that approves nothing is read more widely (checker, 2026-12-05): any sentence with a clear
  // stop stops the PRs it names wherever they sit ("#3811 is not ready", "3811 - stop"), or everything
  // when it names none ("looks good. wait.", "thanks! not yet though", "I said stop", "let's hold off");
  // "skip / drop / leave / exclude #N" stops #N.
  if (!namedPrs(t).size && !groupApprovals(t).length) {
    for (let i = 0; i + 1 < ends.length; i++) {
      const sentence = t.slice(ends[i] + 1, ends[i + 1]);
      const strong = CLEAR_STOP.test(sentence);
      const nums = PR_NUMBERS(sentence);
      if (nums.length && (strong || /\b(?:skip|drop|leave|exclude|pull)\b/i.test(sentence))) {
        const keep = KEEP.exec(sentence);
        const kept = new Set(keep ? PR_NUMBERS(keep[1]) : []);
        if (STOP_ALL.test(keep ? sentence.slice(0, keep.index) : sentence)) {
          out.all = true;
          for (const n of kept) out.keep.add(n);
        } else for (const n of nums) if (!kept.has(n)) out.prs.add(n);
      } else if (strong) {
        if (GROUP.test(sentence)) out.group = true;
        else out.all = true;
      }
    }
  }
  return out;
}

/** A clear stop anywhere in a sentence (not a bare "not" or "no", which ordinary speech is full of). */
const CLEAR_STOP = /\b(?:stop|hold|wait|pause|halt|cancel|abort|freeze|not\s+(?:yet|ready|now)|hang\s+on|scratch\s+that|nvm|never\s*mind|don'?t|do\s+not)\b/i;

/** True when the session asked anything between two times: another question, or text ending in "?". PURE. */
function askedBetween(rows, from, to) {
  return rows.some((r) => {
    if (r?.type !== 'assistant' || r.isSidechain || !Array.isArray(r.message?.content)) return false;
    const at = Date.parse(r.timestamp);
    if (!(at > from && at < to)) return false;
    if (r.message.content.some((c) => c?.type === 'tool_use' && c.name === 'AskUserQuestion')) return true;
    return /\?\s*$/.test(textOf(r));
  });
}

/**
 * Every merge question the session asked (tools/merge-question.mjs builds them: "Which PRs should merge?",
 * one option per PR reading "merge #N …", its card level in the description), oldest first, as
 * { at, prs: [{ pr, level }] }. PURE.
 */
export function mergeQuestions(rows) {
  // Only a question the owner was really asked: the session's own call with no pre-filled answers
  // (askedByUs), whose result came back without an error or a refusal (checker, 2026-12-05: a hidden or
  // refused question listing another PR must not set what "merge all" covers).
  const asked = askedByUs(rows);
  const answered = new Set();
  for (const r of rows) {
    if (r?.type !== 'user' || r.isSidechain || !isToolResult(r) || r.permissionDecision?.decision === 'deny') continue;
    for (const x of r.message.content) if (x?.type === 'tool_result' && !x.is_error) answered.add(x.tool_use_id);
  }
  const out = [];
  for (const r of rows) {
    if (r?.type !== 'assistant' || r.isSidechain || !Array.isArray(r.message?.content)) continue;
    for (const c of r.message.content) {
      if (c?.type !== 'tool_use' || c.name !== 'AskUserQuestion' || !asked.has(c.id) || !answered.has(c.id)) continue;
      const prs = [];
      for (const q of c.input?.questions || []) {
        if (!/^\s*Which PRs should merge\?/i.test(String(q?.question || ''))) continue;
        for (const o of q.options || []) {
          const n = /^\s*merge\s+#(\d+)\b(?!\s+and\b)/i.exec(String(o?.label || ''));
          if (!n) continue;
          const level = /\bcard\s+(VERY HIGH|HIGH|MEDIUM|LOW)\b/i.exec(String(o.description || ''))?.[1] || /,\s*(VERY HIGH|HIGH|MEDIUM|LOW)\s*$/i.exec(String(o.label))?.[1] || '';
          prs.push({ pr: Number(n[1]), level: level.toUpperCase() });
        }
      }
      if (prs.length) out.push({ at: Date.parse(r.timestamp), prs });
    }
  }
  return out;
}

function textOf(row) {
  const c = row?.message?.content;
  if (typeof c === 'string') return c;
  return Array.isArray(c) ? c.filter((x) => x?.type === 'text').map((x) => x.text).join('\n') : '';
}

const isToolResult = (row) => Array.isArray(row?.message?.content) && row.message.content.some((x) => x?.type === 'tool_result');
/** A turn the owner typed: the harness stamps it `human`. */
const isTyped = (row) => row?.type === 'user' && !isToolResult(row) && row.origin?.kind === 'human';
/**
 * A message the owner typed while a turn ran: the harness queues it as an attachment with no origin,
 * or a `human` one. Any other origin (a peer, a relay, a channel, anything new) is not the owner.
 */
const isQueued = (row) =>
  row?.type === 'attachment' &&
  row.attachment?.type === 'queued_command' &&
  (row.attachment.origin == null || row.attachment.origin.kind === 'human') &&
  !row.attachment.commandMode?.includes?.('notification');
const queuedText = (row) => {
  const p = row.attachment?.prompt;
  if (typeof p === 'string') return p;
  return Array.isArray(p) ? p.filter((x) => x?.type === 'text').map((x) => x.text).join('\n') : '';
};

/**
 * The session's own AskUserQuestion calls whose input carried no answers (only a person answers those),
 * each with the time it was asked: a pick binds to the head the question showed, so to that time.
 */
function askedByUs(rows) {
  const ids = new Map();
  for (const r of rows) {
    if (r?.type !== 'assistant' || !Array.isArray(r.message?.content)) continue;
    for (const c of r.message.content) {
      if (c?.type !== 'tool_use' || c.name !== 'AskUserQuestion' || !c.id) continue;
      const a = c.input?.answers;
      if (a === undefined || a === null || (typeof a === 'object' && !Object.keys(a).length)) ids.set(c.id, Date.parse(r.timestamp));
    }
  }
  return ids;
}

/** Every text the owner gave in the session, with when: typed turns, queued messages, picked answers. PURE. */
export function ownerTexts(rows) {
  const asked = askedByUs(rows);
  const out = [];
  for (const r of rows) {
    if (r?.isSidechain) continue;
    const at = Date.parse(r?.timestamp);
    if (isTyped(r)) out.push({ text: textOf(r), at, msgAt: at, typed: true });
    else if (isQueued(r)) out.push({ text: queuedText(r), at, msgAt: at, typed: true });
    else if (r?.type === 'user' && isToolResult(r) && r.toolUseResult?.answers && r.permissionDecision?.decision !== 'deny') {
      const id = r.message.content.find((x) => x?.type === 'tool_result' && asked.has(x.tool_use_id))?.tool_use_id;
      if (!id) continue;
      for (const a of Object.values(r.toolUseResult.answers)) {
        // A pick that includes "None yet" merges nothing; only options that START with "merge #N" count
        // (tools/merge-question.mjs builds them so), never "Raise #N first, then merge #N".
        if (/\bNone yet\b/i.test(String(a))) continue;
        // A free-text answer is the owner's own words: it can stop a merge, never approve one.
        out.push({ text: String(a), at: Number.NaN, msgAt: at, stopOnly: true });
        // Merge picks split exactly as before; revert picks are their own entry, so a revert piece never
        // carries a merge word (card grader F2, 2026-12-06).
        const merges = String(a).split(/,\s+(?=merge\b)/i).filter((p) => /^\s*merge\s+#\d/i.test(p));
        const reverts = String(a).split(/,\s+(?=revert\b)/i).filter((p) => /^\s*revert\s+#\d/i.test(p));
        if (merges.length) out.push({ text: merges.join('\n'), at: asked.get(id), msgAt: at, kind: 'merge' });
        if (reverts.length) out.push({ text: reverts.join('\n'), at: asked.get(id), msgAt: at, kind: 'revert' });
      }
    }
  }
  return out;
}

/**
 * When the owner last approved `pr` (ms; NaN when the row has no time), or null when they never did. A
 * numbered word binds to when it was said; a group word (`ship them`, `merge all very high`) covers the
 * PRs of the latest merge question asked before it, bound to when that question was asked, so to the
 * heads it showed. PURE.
 */
export function approvedAt(rows, pr, kind = 'merge') {
  const questions = mergeQuestions(rows);
  const texts = ownerTexts(rows);
  const latestQuestion = (at) => questions.filter((x) => !(x.at > at)).at(-1);
  // The owner's latest stop that reaches this PR (ms), or -Infinity. A stop with no time stops everything.
  let stopped = Number.NEGATIVE_INFINITY;
  for (const o of texts) {
    if (!o.typed && !o.stopOnly) continue;
    const r = revocations(o.text);
    const question = latestQuestion(o.msgAt);
    const inGroup = r.group && (question ? question.prs.some((x) => x.pr === pr) : true);
    const hit = (r.all && !r.keep.has(pr)) || inGroup || r.prs.has(pr);
    if (!hit) continue;
    if (Number.isNaN(o.msgAt)) stopped = Number.POSITIVE_INFINITY;
    else if (o.msgAt > stopped) stopped = o.msgAt;
  }
  const times = [];
  for (const o of texts) {
    if (o.stopOnly) continue;
    if (o.kind && o.kind !== kind) continue;
    if (stopped > Number.NEGATIVE_INFINITY && !(o.msgAt > stopped)) continue;
    if (namedPrs(o.text, kind === 'revert' ? REVERT_WORD : MERGE_WORD).has(pr)) times.push(o.at);
    if (!o.typed || kind === 'revert') continue;
    for (const g of groupApprovals(o.text)) {
      const q = latestQuestion(o.at);
      if (!q) continue;
      // A bare "all" / "high" answers the merge question only when nothing was asked since it.
      if (g.bare && askedBetween(rows, q.at, o.at)) continue;
      const covered = q.prs.filter((x) => (!g.levels || g.levels.includes(x.level)) && !g.except.includes(x.pr) && !g.exceptLevels.includes(x.level));
      if (g.one && covered.length !== 1) continue;
      if (covered.some((x) => x.pr === pr)) times.push(q.at);
    }
  }
  if (!times.length) return null;
  return times.reduce((latest, at) => (Number.isNaN(latest) || at > latest ? at : latest), Number.NaN);
}

/** A write method or a body: `-X PUT`, `-X=PUT`, `-sXPUT`, `--method`, `--request`, `--upload-file`, `-T`, `-d`, a field flag. */
const WRITE = /(?:^|\s)-[A-Za-z]*X\s*=?\s*['"]?(?:put|post|patch)\b|--method[\s=]*['"]?(?:put|post|patch)\b|--request[\s=]*['"]?(?:put|post|patch)\b|--upload-file\b|(?:^|\s)(?:-[fFTd]|--field|--raw-field|--input|--data\S*)(?:[\s=]|$)/i;
/** Write-SHAPED: any method flag or body flag at all, whatever its value (`-X $M` included), or an arm. */
const WRITE_SHAPED = /(?:^|\s)-[A-Za-z]*X|--method|--request|--upload-file|--input|--field|--raw-field|--data|(?:^|\s)-[fFTd](?:[\s=]|$)|--ar\W*m/i;
const ENDPOINT = /pulls\/(\d+)\/(?:ccr\/)?(?:auto_merge|merge)\b/g;

/** The command as the shell will run it, near enough: quotes and backslashes dropped, `%xx` decoded. */
function asRun(command) {
  // A backslash-newline is a line continuation: the shell joins the two lines.
  const c = clean(command).replace(/\\\r?\n/g, '').replace(/["'\\]/g, '');
  try {
    return decodeURIComponent(c.replace(/%(?![0-9A-Fa-f]{2})/g, '%25'));
  } catch {
    return c;
  }
}

/** Anything the shell expands at run time: a variable, a substitution, `$'…'`, a brace list, a glob, xargs. */
const EXPANSION = /[$`*?[]|\{(?!owner\}|repo\})[^}]*\}|\bxargs\b/;
/** A call that writes to GitHub's API. */
const API_CALL = /\bgh\s+api\b|\bcurl\b|\bwget\b|api\.github\.com/;

/**
 * The PRs a Bash command merges or arms, as { prs, repo }, or null when it merges nothing. Every
 * `arm-batch … --arm` run and every write to a PR's `merge` or `auto_merge` endpoint in the command
 * counts. `prs` is empty, so the gate refuses, when the gate cannot read the command for certain:
 *   - any arm-batch call that holds an expansion, or arm-batch args other than PR numbers, --arm,
 *     --json and --repo <owner/name>;
 *   - a GitHub API write that holds an expansion and names a PR path, a merge or a ccr endpoint in any
 *     spelling the gate can see (`pull`, `merg`, `ccr`), since its real path is only known at run time.
 * PURE.
 */
export function bashMerges(command) {
  const raw = clean(command).replace(/\\\r?\n/g, '');
  const c = asRun(command);
  // gh reads `-R o/r`, `-Ro/r`, `--repo o/r` and `--repo=o/r` (card grader on da707c5, D1). Two different
  // repositories named in one command cannot be read: which one gh merges in depends on flag order.
  const repoFlags = [...new Set([...c.matchAll(/(?:^|\s)(?:-R|--repo)[\s=]*([\w.-]+\/[\w.-]+)/g)].map((m) => m[1]))];
  const repo = repoFlags[0] || /repos\/([\w.-]+\/[\w.-]+)\/pulls\//.exec(c)?.[1] || DEFAULT_REPO;
  const prs = [];
  let unreadable = repoFlags.length > 1;
  let merges = false;
  const expands = EXPANSION.test(raw.replace(/\$\{?CLAUDE_PROJECT_DIR\}?/g, ''));
  // arm-batch, however spelled: `batch` survives a glob, a quote or an expansion inside the name.
  if (/batch|arm-/i.test(c)) {
    if (expands && /--ar\W*m/i.test(c)) {
      merges = true;
      unreadable = true;
    }
    // Redirections (`2>&1`, `> out.txt`) are not arguments.
    const plain = c.replace(/\s\d*>>?&?\s*\S+/g, ' ');
    for (const m of plain.matchAll(/\S*(?:batch|arm-)\S*\b([^|;&\n]*)/gi)) {
      if (!/--ar\W*m\b/.test(m[1])) continue;
      merges = true;
      const args = m[1].replace(/--repo\s+\S+/g, '').trim().split(/\s+/).filter(Boolean);
      const nums = args.filter((a) => /^#?\d+$/.test(a)).map((a) => Number(a.replace('#', '')));
      if (!nums.length || args.some((a) => !/^#?\d+$/.test(a) && !/^--(?:arm|json)$/.test(a))) unreadable = true;
      prs.push(...nums);
    }
  }
  // `gh pr merge N` (and `--auto`); `--disable-auto` turns auto-merge off and merges nothing.
  for (const m of c.matchAll(/\bgh\s+(?:(?:-R|--repo)[\s=]*\S+\s+)*pr\s+(?:(?:-R|--repo)[\s=]*\S+\s+)*merge\b([^|;&\n]*)/g)) {
    if (/--disable-auto\b/.test(m[1])) continue;
    merges = true;
    const nums = PR_NUMBERS(m[1]);
    if (!nums.length) unreadable = true;
    prs.push(...nums);
  }
  if (API_CALL.test(c) && WRITE.test(c)) {
    for (const m of c.matchAll(ENDPOINT)) {
      merges = true;
      prs.push(Number(m[1]));
    }
  }
  // An expansion anywhere in a command that names a PR path or a ccr endpoint: its method, binary or
  // path is only known at run time, so the gate cannot read it (a plain git command is exempt).
  // An expansion in a WRITE-shaped command that names a PR path, a merge, a ccr endpoint or an arm: its
  // method, binary or path is only known at run time, so the gate cannot read it. A read (`--jq '[...]'`,
  // the command center's `node tools/merge-question.mjs '[{...}]'`) has no write flag and passes.
  if (expands && WRITE_SHAPED.test(c) && /pul|ccr|merg|arm-|batch|rev/i.test(c) && !/^\s*git\s/.test(c)) {
    merges = true;
    unreadable = true;
  }
  // A dot segment in a written path: curl normalizes `pulls/1/merge/../../2/merge` to PR 2.
  if (WRITE_SHAPED.test(c) && /pulls\/\S*\/\.\.?(?:\/|\s|$)/.test(c)) {
    merges = true;
    unreadable = true;
  }
  // An --arm the shell expands around, whatever tool it is passed to, is unreadable (red team, 2026-12-06:
  // `node tools/re?ert.mjs N --arm`, `A=--arm; ... $A`).
  if (expands && /--ar\W*m/i.test(c)) {
    merges = true;
    unreadable = true;
  }
  // `node tools/revert.mjs N --arm` opens #N's revert PR and arms it: the owner's `revert #N` approves it.
  const reverts = [];
  // Redirections (`2>&1`) are not arguments, as for arm-batch (card grader on da707c5, D3).
  for (const m of c.replace(/\s\d*>>?&?\s*\S+/g, ' ').matchAll(/\S*revert\S*\.mjs\b([^|;&\n]*)/gi)) {
    if (!/--ar\W*m\b/.test(m[1])) continue;
    merges = true;
    // The owner's `revert #N` names a PR of this repository, so --repo is never read as covered.
    const args = m[1].replace(/\s\d*>>?&?\s*\S+/g, ' ').trim().split(/\s+/).filter(Boolean);
    const nums = args.filter((a) => /^#?\d+$/.test(a)).map((a) => Number(a.replace('#', '')));
    if (expands || nums.length !== 1 || args.some((a) => !/^#?\d+$/.test(a) && a !== '--arm')) unreadable = true;
    reverts.push(...nums);
  }
  if (!merges) return null;
  if (unreadable) return { prs: [], repo };
  return reverts.length ? { prs: [...new Set(prs)], repo, reverts } : { prs: [...new Set(prs)], repo };
}

/**
 * The gate's answer for one call: '' to let it run, or why not. `pushedAt(repo, pr)` returns when the
 * PR's current head was pushed (ms), or throws when GitHub cannot say. PURE given `pushedAt`.
 */
export function decide(input, rows, pushedAt, newestCard = () => null, now = Date.now()) {
  const ti = input.tool_input || {};
  let prs;
  let reverts = [];
  let repo = DEFAULT_REPO;
  if (input.tool_name === 'Bash') {
    const m = bashMerges(ti.command);
    if (!m) return '';
    if (!m.prs.length && !m.reverts?.length) return 'this command merges or arms a PR the gate cannot read; name each PR as repos/<owner>/<repo>/pulls/<N>/… or run `node tools/arm-batch.mjs <N…> --arm`';
    ({ prs, repo } = m);
    reverts = m.reverts || [];
  } else {
    prs = [Number(ti.pullNumber ?? ti.pull_number ?? ti.number)];
    if (ti.owner && ti.repo) repo = `${ti.owner}/${ti.repo}`;
  }
  if (input.agent_id || input.agent_type) return "a subagent's merge never counts; merge from the session itself";
  if (!rows) return 'the session transcript could not be read';
  for (const n of reverts) {
    if (approvedAt(rows, n, 'revert') === null) return `the owner has not said "revert #${n}" in this session, or stopped it since`;
  }
  const away = afkSince(rows, now);
  // afk arms through the queue only: arm-batch or GitHub's auto-merge, never a direct or --admin merge.
  const cmd = ti.command || '';
  const armsOnly =
    input.tool_name === 'Bash'
      ? /arm-batch|auto_merge/.test(cmd) && !/--admin\b|pulls\/\d+\/(?:ccr\/)?merge\b|\bpr\s+(?:(?:-R|--repo)[\s=]+\S+\s+)?merge\b/.test(asRun(cmd))
      : /enable_pr_auto_merge/.test(input.tool_name || '');
  const uncovered = [];
  for (const pr of prs) {
    const why = wordRefusal(rows, repo, pr, pushedAt);
    if (!why) continue;
    if (why.startsWith('GitHub') || away === null) return why;
    if (!armsOnly) return `${why}; afk arms only through arm-batch or GitHub's auto-merge`;
    const afk = afkRefusal(repo, pr, rows, newestCard);
    if (afk) uncovered.push(afk);
  }
  // Every PR afk does not cover is named at once, so the command center drops them and arms the rest.
  if (uncovered.length) return `afk does not cover: ${uncovered.join('; ')}. Arm the others without these`;
  return '';
}

/** Why the owner's own word does not cover #pr at its current head, or ''. */
function wordRefusal(rows, repo, pr, pushedAt) {
  const at = approvedAt(rows, pr);
  if (at === null) return `the owner has not said "merge #${pr}" in this session, or stopped it since`;
  if (Number.isNaN(at)) return `the owner's "merge #${pr}" has no time in the transcript, so its head cannot be checked; ask again`;
  let pushed;
  try {
    pushed = pushedAt(repo, pr);
  } catch (err) {
    return `GitHub could not say when #${pr}'s head was pushed (${err.message}), so the gate refuses; try again`;
  }
  // NaN (a time GitHub gave that does not parse) refuses too.
  if (!(pushed <= at)) return `#${pr}'s head was pushed after the owner said "merge #${pr}"; ask once more about the new head`;
  return '';
}

/**
 * `afk` (owner, 2026-12-06, Workflow 1.0: "afk just means very high merge ... if anything requires my
 * attention it wouldn't be very high"): a standing "merge all very high". Typed as its own sentence
 * ("afk", "going afk", "i'm afk now"), never picked; it ends on `back`, on any stop that covers
 * everything, or 12 hours after it was said. While it holds, a PR arms when its newest 🚦 card passes
 * afkCardReason (it names the current head, so a grade given on an older head never counts) and it
 * changes nothing CLAUDE.md keeps for the owner (AFK_NEVER). A bot's PR never merges this way.
 */
export const AFK_HOURS = 12;
/**
 * Paths afk never merges, whatever the card says: what CLAUDE.md already keeps for the owner (owner,
 * 2026-12-06, card grader F1). Export and fonts (the QUALITY BAR's export sign-off); CI, hooks, the gate
 * and the merge tools, and the canonical rule docs (the SECOND FILTER); security code (#22); and every
 * visual surface: layout and plugin code, CSS (themes included), images, fonts and the package files, which
 * change exported bytes (owner, 2026-12-06, ❓ on #3867: "Hold them for me"). Each is also
 * refused by tools/merge-eligible.mjs's NEVER_PATHS (a test holds that), so afk is never looser there than
 * the retired safe-to-undo flow.
 */
export const AFK_NEVER = [
  /^lib\/(export|cli|fonts)\//,
  /^\.github\//,
  /^\.claude\//,
  /^lefthook\.yml$/,
  /^tools\/(arm-batch[^/]*|merge-[^/]+|revert|stop-merges|ask-once|cc-query[^/]*|retired-words)\.mjs$/,
  /^tools\/(card|baton|check-commit-msg)\.(js|sh)$/,
  /^engineering\/(workflow|hard-rules|operating-mode|owner-profile)(\.md$|\/)/,
  /^engineering\/roles\//,
  /^CLAUDE\.md$/,
  /sanitize/i,
  // Visual surfaces and dependencies, as merge-eligible's NEVER_PATHS lists them (owner, 2026-12-06).
  /^lib\/(components|base|plugins|finishes|tokens|theme|typography|layout|forms|motion|shared|exemplars|samples)\//,
  /\.css$/i,
  /\.(png|jpe?g|webp|gif|svg|pdf|pptx|woff2?|ttf|otf)$/i,
  /(^|\/)package(-lock)?\.json$/i,
];
/** The first changed path afk never merges, or ''. `files` is [{ filename, previous_filename }]. PURE. */
export function afkPathReason(files) {
  for (const f of files || []) {
    for (const path of [f.filename, f.previous_filename].filter(Boolean)) {
      if (AFK_NEVER.some((re) => re.test(path))) return path;
    }
  }
  return '';
}
export const OWNER_LOGINS = ['saden1'];
const AFK = /^\s*(?:(?:ok(?:ay)?|so|alright|i'?m|im|i\s+am|going|gonna)[\s,]+)*afk(?:\s+now)?\s*[.!…]*\s*$/i;
const BACK = /^\s*(?:(?:ok(?:ay)?|hi|hey|so)[\s,]+)*(?:i'?m\s+|im\s+|i\s+am\s+)?back\b/i;
// A "?" stays in the sentence, so "afk?" reads as a question.
const sentencesOf = (text) => unquoted(clean(text)).split(/[.!](?=\s|$)|\n|\.{2,}|…/);
/**
 * When the owner's `afk` started (ms), or null when it is not on now. Typed words only (no relays, no
 * picks): sentences are read in order, so "afk ... back" ends it, and any stop that covers everything in
 * the same message wins. It lapses AFK_HOURS after it was said. PURE given `now`.
 */
export function afkSince(rows, now) {
  let since = null;
  for (const o of ownerTexts(rows)) {
    if (!o.typed && !o.stopOnly) continue;
    if (o.typed) {
      for (const x of sentencesOf(o.text)) {
        if (AFK.test(x)) since = o.msgAt;
        else if (BACK.test(x)) since = null;
      }
    }
    if (revocations(o.text).all) since = null;
  }
  if (since === null || Number.isNaN(since) || !(now - since < AFK_HOURS * 3_600_000)) return null;
  return since;
}

/** The value lines under a card heading (`confidence`, `pick`, `graded by`); the same reading as tools/merge-eligible.mjs `cardField`. PURE. */
export function cardField(body, name) {
  const lines = String(body).split('\n');
  const i = lines.findIndex((l) => l.trim().toLowerCase() === name);
  if (i < 0) return '';
  const out = [];
  for (const l of lines.slice(i + 1)) {
    if (!/^\s{4,}\S/.test(l)) break;
    out.push(l.trim());
  }
  return out.join(' ');
}

/**
 * Why afk's card rule does not cover #pr, or ''. The same card rules as tools/merge-eligible.mjs `reasons`
 * (the gate runs alone from origin/main, so it cannot import them; test/unit/tools/owner-merge-gate.workflow
 * .test.js holds the two to the same answers): the newest comment headed `🚦 Pre-merge — #N`, posted by the
 * owner's account and never edited, reading VERY HIGH, picking MERGE, graded by a checker, and naming the
 * PR's current head. `facts` is { bot, head, comments: [{ body, author, createdAt, updatedAt }] }. PURE.
 */
export function afkCardReason(facts, pr) {
  if (facts.bot) return `#${pr} is a bot's PR, which waits for the owner's word`;
  if (facts.author !== undefined && !OWNER_LOGINS.includes(facts.author)) return `#${pr} was opened by ${facts.author}, not the owner's account`;
  const cards = (facts.comments || []).filter((c) => new RegExp(`🚦 Pre-merge — #${pr}\\b`).test(c.body || ''));
  const card = cards[cards.length - 1];
  if (!card) return `#${pr} has no 🚦 card`;
  if (!OWNER_LOGINS.includes(card.author)) return `#${pr}'s newest card was not posted by the owner's account`;
  if (card.updatedAt !== card.createdAt) return `#${pr}'s newest card was edited after it was posted`;
  if (!/^VERY HIGH\b/.test(cardField(card.body, 'confidence'))) return `#${pr}'s newest card is not VERY HIGH`;
  if (!/^MERGE\b/.test(cardField(card.body, 'pick'))) return `#${pr}'s newest card does not pick MERGE`;
  if (!/^checker\b/i.test(cardField(card.body, 'graded by'))) return `#${pr}'s newest card was not graded by a checker`;
  const short = String(facts.head || '').slice(0, 7);
  if (!/^[0-9a-f]{7}$/.test(short) || !card.body.includes(short)) return `#${pr}'s newest card does not name its head ${short}`;
  if (facts.files !== undefined) {
    if (facts.filesIncomplete) return `#${pr} changes more files than GitHub lists, so afk cannot check them`;
    const kept = afkPathReason(facts.files);
    if (kept) return `#${pr} changes ${kept}, which waits for the owner (export, CI and hooks, the merge tools, the rule docs or security)`;
  }
  return '';
}

/**
 * Why afk does not cover #pr, or ''. A stop that names the PR, or a group stop while it was in the latest
 * merge question, holds until a new `merge #N`. `newestCard(repo, pr)` returns afkCardReason's facts and
 * throws when GitHub cannot say.
 */
function afkRefusal(repo, pr, rows, newestCard) {
  const questions = mergeQuestions(rows);
  let stopped = false;
  for (const o of ownerTexts(rows)) {
    if (!o.typed && !o.stopOnly) continue;
    const r = revocations(o.text);
    const q = questions.filter((x) => !(x.at > o.msgAt)).at(-1);
    if (r.prs.has(pr) || (r.group && q?.prs.some((x) => x.pr === pr))) stopped = true;
    else if (!o.stopOnly && namedPrs(o.text).has(pr)) stopped = false;
  }
  if (stopped) return `#${pr} was stopped by the owner (afk waits for "merge #${pr}")`;
  let facts;
  try {
    facts = newestCard(repo, pr);
  } catch (err) {
    return `#${pr}: GitHub could not say what its card or head is (${err.message})`;
  }
  return afkCardReason(facts || { comments: [] }, pr);
}

/** afkCardReason's facts from GitHub. Throws when GitHub cannot say, or a PR has too many comments to read. */
function githubNewestCard(repo, pr) {
  const [type, head, author] = gh(`repos/${repo}/pulls/${pr}`, '[.user.type, .head.sha, .user.login] | @tsv').split('\t');
  const comments = [];
  for (let page = 1; ; page++) {
    if (page > 20) throw new Error(`#${pr} has more than 2000 comments`);
    const got = JSON.parse(gh(`repos/${repo}/issues/${pr}/comments?per_page=100&page=${page}`, '[.[] | {body, author: .user.login, createdAt: .created_at, updatedAt: .updated_at}]') || '[]');
    comments.push(...got);
    if (got.length < 100) break;
  }
  const files = [];
  let changed = 0;
  for (let page = 1; page <= 30; page++) {
    const got = JSON.parse(gh(`repos/${repo}/pulls/${pr}/files?per_page=100&page=${page}`, '[.[] | {filename, previous_filename}]') || '[]');
    files.push(...got);
    if (got.length < 100) break;
  }
  changed = Number(gh(`repos/${repo}/pulls/${pr}`, '.changed_files'));
  return { bot: type === 'Bot', head, author, comments, files, filesIncomplete: !(files.length >= changed) };
}

/** One `gh api` read, parsed. Throws on failure. */
function gh(endpoint, jq) {
  const r = spawnSync('gh', ['api', endpoint, '--jq', jq], { encoding: 'utf8', timeout: 15_000 });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n')[0]);
  return r.stdout.trim();
}

/**
 * When a PR's current head was pushed: the later of the first check suite GitHub made for that commit
 * (it makes one on the push) and the PR's last force-push (which also catches a force-push back to an
 * older commit whose suites predate the word). A head with no check suite yet was pushed a moment ago.
 */
function githubPushedAt(repo, pr) {
  const sha = gh(`repos/${repo}/pulls/${pr}`, '.head.sha');
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`no head for #${pr}`);
  const first = gh(`repos/${repo}/commits/${sha}/check-suites?per_page=100`, '[.check_suites[].created_at] | min // ""');
  // Events come oldest first, so read every page: the last force-push may be past the first 100.
  let forced = 0;
  for (let page = 1; page <= 20; page++) {
    const got = gh(`repos/${repo}/issues/${pr}/events?per_page=100&page=${page}`, '[length, ([.[] | select(.event == "head_ref_force_pushed") | .created_at] | max // "")] | @tsv');
    const [count, last] = got.split('\t');
    if (last) forced = Math.max(forced, Date.parse(last));
    if (Number(count) < 100) break;
    if (page === 20) throw new Error(`#${pr} has more than 2000 events`);
  }
  return Math.max(first ? Date.parse(first) : Date.now(), forced);
}

function main() {
  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    return refuse('the hook could not read its input');
  }
  let rows = null;
  try {
    rows = fs.readFileSync(input.transcript_path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {}
  const why = decide(input, rows, githubPushedAt, githubNewestCard);
  if (why) refuse(why);
}

function refuse(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `owner-merge-gate: ${reason} (engineering/workflow/merging.md §Merging).`,
      },
    }),
  );
}

function isMain() {
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1] || '');
  } catch {
    return Boolean(process.argv[1]);
  }
}

if (isMain()) {
  try {
    main();
  } catch (err) {
    refuse(`the gate failed (${err.message}), so it refuses`);
  }
}
