#!/usr/bin/env node
/**
 * PreToolUse gate on the GitHub merge tools: a merge runs only on the owner's own
 * typed word, read exactly.
 *
 * CLAUDE.md DEFAULT OPERATING MODE rule 7 and HARD RULE #31 say a human approves
 * every merge, and that another session's message never authorizes one. The harness
 * already tells the owner's turns apart: every user turn in the session transcript
 * carries an `origin.kind` the harness writes, and only a turn the owner typed is
 * `human`. Relayed session messages and desk briefs arrive as `task-notification`
 * (or inside a tool result), subagent reports as `peer`, hook feedback with none.
 *
 * The owner's latest word decides. It is either a `human` turn that is, as the whole message:
 *   - `merge #N` (or `merge N`, or several PRs: `merge #N, #M`, `merge N M`), bound to the head the
 *     newest digest row or merge-question option before it showed (`cardHead`); with none shown, bound
 *     when the call runs to the PR's head on GitHub, which its newest 🚦 card must name (`cardBound`;
 *     owner, 2026-12-02, "fix the merge gate", event 1bf9e9f5), or
 *   - `all` / `all but #N`, answering a `🚦 Merge digest` that is the last text the session wrote
 *     before it (the marker is a line of its own, fenced or not), when that digest lists the PR as
 *     a row (`#N — head …`) (design v4 phase 1, owner's "A", event 88a9ec6d);
 * or the owner's answer to a question about merging (a real `AskUserQuestion` call whose own input
 * carried no answers, `isOwnerAnswer`) whose chosen option, matched whole, reads "merge #N …" or
 * "merge all …" (owner's decision, 2026-11-27), bound like a typed word. Anything else is denied with the reason. A refusal or a
 * hedge ("do not merge #N", "hold all", "yes", an option that says hold) never parses, so it
 * can never read as an approval. A subagent's call, and an unreadable transcript, deny too.
 *
 * Scope, stated plainly: this guards `merge_pull_request` and `enable_pr_auto_merge`, and Bash
 * calls that name `auto_merge` or `arm-batch` (see .claude/settings.json, whose entries refuse with
 * exit 2 when this file is missing or differs from origin/main). On Bash it parses no merge: it refuses every `gh api`/`curl` write to
 * an `/auto_merge` endpoint whatever its PR, and on exactly `node tools/arm-batch.mjs <N…> --arm`, with
 * the owner's word for every PR named, arms them itself from origin/main (`bashArm`, `decideBash`,
 * `armBatch`). A shell can spell a merge too many
 * ways to read the PR out of it (a variable, a line continuation, a script), and a version that tried
 * missed real merges and blocked ordinary commands; any other Bash merge is a breach of rule 7 that no
 * machine catches. Arming follows the order tools/arm-batch.mjs gives (`armBlock`, `armCheck`).
 * engineering/workflow/merging.md §Merging.
 *
 * Night mode (the owner's decision, 2026-11-21): when the owner's latest typed turn is
 * exactly "good night" or "afk", in a session the owner opened with a typed `/desk-night`,
 * less than NIGHT_HOURS ago, and the call is not a subagent's, the gate allows a merge only
 * of a PR that tools/night-eligible.mjs finds eligible on GitHub. The gate runs that tool
 * as it is on `origin/main`, not the working tree, so editing the file does not loosen it
 * (a session that repoints its local `origin/main` ref, or edits this hook, still can: the
 * same class as a forged transcript, which no hook can stop). The authority ends with the owner's next typed turn in that session,
 * or after NIGHT_HOURS. engineering/workflow/fleet.md §Desks, "Night mode".
 *
 * Auto mode (the owner's decision, 2026-11-29): in a session the owner opened as the command
 * center with a typed `/fleet`, the owner's typed turn that is exactly "auto on" lets that
 * session's merge calls (never a subagent's) through on a PR that tools/night-eligible.mjs,
 * run the same way, finds eligible. It lasts until the owner types exactly "auto off" (as a
 * turn, queued mid-turn, or in an answer); ending it fails closed, so any other mention of
 * "auto", "hold all", "halt", "don't merge anything" or "ask me first" end it too (`endsAuto`);
 * only a pure hold of named PRs ("hold #N") spares it. There is no clock, and ordinary owner turns do not end it. Two
 * things hold one PR back while it lasts: the owner writing about that PR after "auto on"
 * ("hold #N", "why is #N red?"), typed or queued, and an answer to a question that names that
 * PR anywhere and does not approve it. The owner's own word ("merge #N") still decides first.
 * A new push to an armed PR turns GitHub's auto-merge off (.github/workflows/disarm-on-push.yml),
 * so an armed head that grows a visual commit is checked again, not merged.
 * engineering/workflow/merging.md §Merging, "Auto mode".
 *
 * It blocks, unlike the repo's two warn-only hooks, because it fires only on a merge
 * and a warning does not stop one. The owner can always merge from GitHub itself.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The repository the gate guards. The settings entries run the gate as it is on origin/main from a
 * temporary copy (design v4 phase 1: a swapped working-tree gate never runs), and name the project in
 * OWNER_GATE_ROOT; run in place, it is the checkout this file sits in.
 */
const repoRoot = () => process.env.OWNER_GATE_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const PR_LIST = String.raw`#?\d+(?:\s*(?:,|and|&)?\s*#?\d+)*`;
const MERGE_FORM = new RegExp(String.raw`^(?:squash[- ]?)?merge\s+(${PR_LIST})$`, 'i');
const ALL_FORM = new RegExp(String.raw`^all(?:\s+but\s+(${PR_LIST}))?$`, 'i');
/** The owner's word that hands the night desk merge authority until their next turn. */
const NIGHT_FORM = /^(?:good ?night|afk)$/i;
/** How long a "good night" lasts if the owner never comes back to the session. */
export const NIGHT_HOURS = 12;
const DESK_NIGHT = '<command-name>/desk-night</command-name>';
/** The owner's words that start and end auto mode, each as the whole message. */
const AUTO_ON = /^auto on$/i;
/**
 * Turbo mode (the owner's decision, 2026-11-30): exactly "turbo on" starts auto mode with three
 * more conditions, all fail closed (`turboBlock`): the word is at most TURBO_HOURS old, a usage
 * reading at most USAGE_FRESH_MINUTES old exists, and it is under TURBO_CUTOFF. "turbo off" ends it
 * and auto mode, like every other stop word. engineering/workflow/merging.md §Merging, "Turbo mode".
 */
const TURBO_ON = /^turbo on$/i;
const MODE_ON = /^(?:auto|turbo) on$/i;
/** The usage reading is written by the agent (the /meter path), so turbo also expires on a clock. */
export const TURBO_HOURS = 12;
/** Weekly usage at or above this ends turbo's merges. */
export const TURBO_CUTOFF = 0.5;
/** A usage reading older than this is no reading. */
export const USAGE_FRESH_MINUTES = 60;
/**
 * Ending it fails closed (card checker, rounds 1 and 2). The exact word "auto off" always ends
 * it; past that, a stop list catches the common ways to say stop, and no list is complete:
 *  - any mention of "auto" that is not exactly "auto on": "auto mode is off now", "no more auto";
 *  - turning it off, asking first, merging by hand: "turn it off", "ask me first", "manual mode",
 *    "I'll merge myself", "leave the rest for me", "nothing else goes in", "off", "no";
 *  - a stop word before "merge": "don't merge anything", "no more merges", "stop merging";
 *  - any message that opens with a stop word ("hold all", "halt", "wait", "pls stop",
 *    "hold everything except #N").
 *  - "only #N", "none", "not yet", "enough for today", "review before merging".
 * Only a pure hold of PRs named with "#" ("hold #N", "skip #N and #M") spares it: that holds
 * those PRs. "hold 10" or a mistyped "#36,47" is no pure hold, so it ends auto mode.
 * Ending it by mistake costs one "auto on"; missing a stop merges what the owner held.
 */
const AUTO_OFF = new RegExp(
  [
    String.raw`\bauto`,
    String.raw`\bturbo`,
    String.raw`\b(?:turn|switch|shut)\w*\W+(?:it|that|this|everything|all)\W+off\b`,
    String.raw`\bask(?:ing)?\W+me\b`,
    String.raw`\bmanual\w*`,
    String.raw`\bmyself\b`,
    String.raw`\bhands\W+off\b`,
    String.raw`\bleave\W+(?:the\W+)?rest\b`,
    String.raw`\bnothing\W+(?:else|more)\b`,
    String.raw`^(?:off|no|nope|nah|nay|negative)$`,
    String.raw`\bonly\b|\bnone\b|\benough\b|\bdone\W+for\b|\bnot\W+(?:yet|now)\b`,
    String.raw`\breview\w*\b.*\b(?:before|everything|all|first)\b`,
    String.raw`\b(?:don'?t|do\s+not|dont|no\s+more|no|stop|quit|cease|halt|pause|freeze|hold(?:\s+off)?|never|nothing|wait)\b(?:\W+\w+){0,3}?\W+merg`,
  ].join('|'),
  'i',
);
const STOP_LEAD = /^(?:(?:please|pls|plz|ok|okay|hey|now|so)\W+)*(?:hold|stop|pause|halt|freeze|wait|enough|cancel|abort|quit|cease|kill|end|disable|skip|not|only|just|none|later)\b/i;
/** A message that only holds named PRs: "hold #3612", "skip #3612 and #3650", "not #3612 yet". */
const PURE_HOLD = /^(?:(?:please|pls|ok|okay)\W+)?(?:hold|skip|not|wait\W+on)\W+#\d+(?:,\d{3})*(?:\W*(?:,|and|&)\W*#\d+(?:,\d{3})*)*(?:\W+(?:yet|for\W+now))?\W*$/i;
/** Does this owner text end auto mode? `text` is already normalized. */
export const endsAuto = (text) => {
  const t = skeleton(text).trim();
  if (MODE_ON.test(t)) return false;
  if (PURE_HOLD.test(t)) return false;
  return AUTO_OFF.test(t) || STOP_LEAD.test(t);
};
/** Text for finding a PR number, with a thousands comma taken out ("#3,647" is #3647). */
const numbersOf = (text) => clean(text).replace(/(\d),(?=\d{3}\b)/g, '$1');
const FLEET = '<command-name>/fleet</command-name>';/** The exact first line of a merge digest (`/desk-merge` step 4, `/fleet` step 6). */
export const DIGEST_MARKER = '🚦 Merge digest';

const numbers = (list) => new Set((list || '').match(/\d+/g)?.map(Number) || []);
/**
 * Text as the owner meant it: compatibility forms folded (fullwidth `ｍ` is `m`), invisible
 * format marks (zero-width, bidi) removed, and smart quotes made plain. Every parse below reads
 * text through this, so an invisible mark can neither split a PR number (`#33⁠59` is #3359, never
 * #33) nor hide a holding word (seen in the seeded fuzz, 2026-11-29).
 */
export const clean = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\u2018\u2019\u201b\u2032\u02bc]/g, "'")
    .replace(/[\u201c\u201d\u201f\u2033]/g, '"');
/** Latin lookalikes from Cyrillic and Greek, for the checks that must fail closed. */
const LOOKALIKES = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', һ: 'h', ӏ: 'l', т: 't', п: 'n', к: 'k', м: 'm', в: 'b', н: 'h', ο: 'o', α: 'a', ε: 'e', ρ: 'p', ν: 'v', τ: 't', ι: 'i', κ: 'k', χ: 'x', υ: 'u' };
/**
 * `clean`, with lookalike letters read as the Latin they imitate. Only the checks that stop or
 * hold use it ("auto off", "hold all", a holding word): a lookalike there still stops. Starting
 * a grant reads `clean` text only, so a lookalike never starts one.
 */
export const skeleton = (text) => clean(text).replace(/[\u0370-\u03ff\u0400-\u04ff]/g, (c) => LOOKALIKES[c.toLowerCase()] ?? c);
// A trailing comma reads as the end of a list ("merge #3725, #3729,", the owner, 2026-12-01).
export const normalize = (text) => clean(text).replace(/\s+/g, ' ').replace(/[.,!\s]+$/, '').trim();

function textOf(row) {
  const c = row?.message?.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c
    .filter((x) => x && typeof x === 'object' && x.type === 'text')
    .map((x) => x.text)
    .join('\n');
}

const isToolResult = (row) =>
  Array.isArray(row?.message?.content) && row.message.content.some((x) => x?.type === 'tool_result');

/** A turn the owner typed: a `user` row the harness stamped `human`, not a tool result. */
const isTyped = (row) => row?.type === 'user' && !isToolResult(row) && row.origin?.kind === 'human';
const isBrief = (text) => /^\[from desk:/i.test(text.trimStart());

/** True when the owner typed the slash command `tag` (`<command-name>/x</command-name>`) in `rows`. */
function typedCommand(rows, tag) {
  return rows.some((r) => {
    if (!isTyped(r)) return false;
    const t = textOf(r).trimStart();
    return t.startsWith(tag) || (t.startsWith('<command-message>') && t.includes(tag) && !isBrief(t));
  });
}

/** A queued message's text: a string, or content blocks like a turn's. */
const promptOf = (p) => (typeof p === 'string' ? p : textOf({ message: { content: p } }));

/** A message the owner typed while a turn was running: the harness queues it as an attachment. */
const isQueuedOwner = (r) =>
  r?.type === 'attachment' && r.attachment?.type === 'queued_command' && !['peer', 'task-notification', 'channel'].includes(r.attachment?.origin?.kind);

/**
 * True when `text` holds a merge digest that lists `pr` as one of its rows. The marker is a
 * line of its own (it may sit inside a fenced block, after other text); the rows are the
 * lines after it. A marker inside a sentence is not a digest.
 */
/**
 * A digest row: it starts with the PR, as `#N` or a Markdown link `[#N](url)`, after an optional list
 * bullet, and names its head somewhere as `head <sha>` (backticks allowed). The plain form
 * `#N — head <sha> — …` and the command center's `- [#N](url) title, **LEVEL**, head \`sha\`` both read
 * (command center, 2026-12-01: the gate read neither the link nor the backticks, and bound #3725 to an
 * older digest's head).
 */
const ROW_START = /^\s*(?:[-*]\s+)?(?:\[#(\d+)\]\([^)\s]*\)|#(\d+))(?=[\s,:—–-]|$)/;
const ROW_HEAD = /\bhead\s+`?([0-9a-f]{7,40})`?(?![0-9a-z])/gi;
const ROW_LEAD_HEAD = /^\s*[—–:,-]+\s*head\s+`?([0-9a-f]{7,40})`?(?![0-9a-z])/i;
/** A row that holds its PR back ("held", "waits on #6"): listed, but not offered (checker, 2026-12-01). */
// Only the command center's own markers, so a title such as "hold-to-zoom gesture" or "fix blocked-thread
// hang" never reads as held (checker: a wider list refused real rows); "held-out" is not "held".
const ROW_HELD = /\b(?:held(?!-)|waits? on)\b/i;
const rowOf = (line) => {
  const m = ROW_START.exec(line);
  // A title may hold the word "head" too (checker). The plain form puts the head right after the PR
  // (`#N — head <sha> — title`), so that one binds; otherwise the title comes first and the LAST binds.
  const lead = m && ROW_LEAD_HEAD.exec(line.slice(m[0].length));
  const heads = [...line.matchAll(ROW_HEAD)];
  if (!m || !heads.length) return null;
  return { pr: Number(m[1] || m[2]), head: (lead || heads.at(-1))[1].toLowerCase(), held: ROW_HELD.test(line) };
};

/** The digest's rows: the lines right after the marker, up to the first line that is not a row. */
function digestRows(text) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.trim() === DIGEST_MARKER);
  if (at < 0) return null;
  const rows = [];
  let i = at + 1;
  for (; i < lines.length; i++) {
    const r = rowOf(lines[i]);
    if (!r) break;
    rows.push(r);
  }
  return { rows, rest: lines.slice(i) };
}

export function digestLists(text, pr) {
  // The rows end at the first line that is not a row: a "held" list or a note after it is not part.
  return Boolean(digestRows(text)?.rows.some((r) => r.pr === pr && !r.held));
}

/** The head a digest row offers for `pr`, or null when the digest does not list it or holds it. */
export function digestHead(text, pr) {
  const row = digestRows(text)?.rows.find((r) => r.pr === pr);
  return row && !row.held ? row.head : null;
}

const hasDigest = (text) => text.split('\n').some((l) => l.trim() === DIGEST_MARKER);

/**
 * The head the owner last saw for `pr` before row `before`: the newest merge digest row
 * (`#N — head <sha>`) or merge-question option (`merge #N …`, described `head <sha>`) the session
 * showed them. Null when none did. PURE.
 */
export function cardHead(rows, before, pr) {
  // A question counts only when the harness showed it: its result came back and is not an error (a
  // question the merge-question gate refused stays in the transcript, unseen; checker A1).
  const shown = new Set();
  for (const r of rows) {
    if (r?.type !== 'user' || !Array.isArray(r.message?.content)) continue;
    for (const c of r.message.content) if (c?.type === 'tool_result' && c.tool_use_id && !c.is_error) shown.add(c.tool_use_id);
  }
  for (let i = Math.min(before, rows.length) - 1; i >= 0; i--) {
    const r = rows[i];
    if (r?.type !== 'assistant') continue;
    const text = textOf(r);
    const fromDigest = digestHead(text, pr);
    if (fromDigest) return fromDigest;
    // The newest digest names #N but shows no head the gate can read: stop here, never fall back to an
    // older digest's head (command center, 2026-12-01). '' tells the caller why.
    if (hasDigest(text) && new RegExp(`#${pr}(?!\\d)`).test(text)) return '';
    for (const c of Array.isArray(r.message?.content) ? r.message.content : []) {
      if (c?.type !== 'tool_use' || c.name !== 'AskUserQuestion' || !shown.has(c.id)) continue;
      for (const q of c.input?.questions || []) {
        if (!isMergeQuestion(q?.question)) continue;
        for (const o of q.options || []) {
          const m = MERGE_ONE.exec(clean(String(o?.label || '')));
          const h = /\bhead\s+([0-9a-f]{7,40})\b/i.exec(String(o?.description || ''));
          if (m && Number(m[1]) === pr && h) return h[1].toLowerCase();
        }
      }
    }
  }
  return null;
}

/**
 * True when anything but blank lines or a closing fence follows the digest's rows in `text`: a note or
 * a question after the digest, which a bare "all" might be answering instead (checker A2). PURE.
 */
export function digestTail(text) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.trim() === DIGEST_MARKER);
  if (at < 0) return false;
  return digestRows(text).rest.some((l) => l.trim() && l.trim() !== '```');
}

/** The newest assistant row before `before` that says something in text (a tool call alone does not). */
function lastSaid(rows, before) {
  for (let i = before - 1; i >= 0; i--) if (rows[i]?.type === 'assistant' && textOf(rows[i]).trim()) return i;
  return -1;
}

/** The session's `AskUserQuestion` calls, id → the call's input, so an answer can be tied to a real one. */
function askIds(rows) {
  const ids = new Map();
  for (const r of rows) {
    if (r?.type !== 'assistant' || !Array.isArray(r.message?.content)) continue;
    for (const c of r.message.content) if (c?.type === 'tool_use' && c.name === 'AskUserQuestion' && c.id) ids.set(c.id, c.input || {});
  }
  return ids;
}

/** True when the session filled in the answers itself, in its own call: then no person answered. */
function prefilled(input) {
  const a = input?.answers;
  return a !== undefined && a !== null && !(typeof a === 'object' && Object.keys(a).length === 0);
}

/**
 * True when `row` is the owner's own answer to a question (owner's decision, 2026-11-27): the
 * result of a real `AskUserQuestion` call of this session, carrying its answers, where the call
 * itself carried none. The tool takes an `answers` input; a session that fills it answers its own
 * question, so such a call never counts. The answers on any other call were collected from the
 * person.
 *
 * It used to require the harness's permission record to read `user_temporary`. In a session whose
 * permission mode accepts the dialog on its own, the record reads `config` though the owner picked
 * the answer by hand, so the owner's pick never counted (2026-12-02, #3755: picked in the dialog,
 * refused; owner's "fix the merge gate", event 1bf9e9f5).
 */
export function isOwnerAnswer(row, asks) {
  const res = row?.toolUseResult;
  if (row?.type !== 'user' || !isToolResult(row) || !res || typeof res.answers !== 'object' || res.answers === null || !Array.isArray(res.questions)) return false;
  // Never a subagent's row, and never a refused call (followup 3668, owner's "Accept it", event 3d6c444d).
  if (row.isSidechain || row.permissionDecision?.decision === 'deny') return false;
  return row.message.content.some((x) => x?.type === 'tool_result' && asks.has(x.tool_use_id) && !prefilled(asks.get(x.tool_use_id)));
}

/** A word that holds a PR back, or carves one out: a chosen label or its description with one approves nothing. */
export const HOLDING = /\b(hold|held|don'?t|do not|not|no|never|skip|wait|leave|keep|park|defer|later|stop|close|block|but|except|exclude|excluding|other than|besides|without)\b|n't\b/i;
/** The only labels that approve: "merge #N …" (or "squash #N …"), and "merge all …". */
export const MERGE_ONE = /^\s*(?:squash[- ]?)?merge\s+#(\d+)\b/i;
export const MERGE_ALL = /^\s*(?:squash[- ]?)?merge\s+all\b/i;
/**
 * The fixed start of a merge question (owner's decision, 2026-11-29). The gate reads only this
 * prefix and the chosen options, never the prose after it: "Which PRs should merge? CI is green
 * with no conflicts" voided an answer when the gate read the prose for holding words. A
 * question that does not start with it ("Which PRs should NOT merge?") approves nothing.
 * tools/merge-question.mjs builds every merge question from it.
 */
export const MERGE_QUESTION = 'Which PRs should merge?';
/**
 * The neutral option every merge question ends with (tools/merge-question.mjs, 2026-11-29):
 * AskUserQuestion needs at least two options, so a one-PR question needs a second, and the owner
 * needs a way to say "not now" that is not free text. Chosen, alone or with anything else, it
 * approves nothing in that question: a pick that says both "merge" and "none" fails closed.
 */
export const MERGE_NONE = 'None yet';
/** Exported so .claude/hooks/merge-question-gate.mjs reads questions exactly as the gate does. */
export const isMergeQuestion = (q) => {
  const t = normalize(String(q || '')).toLowerCase();
  const p = MERGE_QUESTION.toLowerCase();
  // The prefix is a whole sentence: the end, a space, or the builder's "(i of n)" follows it.
  return t.startsWith(p) && (t.length === p.length || /^\s/.test(t.slice(p.length)));
};

/**
 * The options an answer chose, matched whole. The answer must be exactly one label, or
 * several labels joined by ", " (in any order). Free text typed as "Other" matches none.
 */
function chosenLabels(answer, labels) {
  if (labels.includes(answer)) return [answer];
  const best = [];
  const walk = (left, used) => {
    if (left === '') return used.length > 1 && best.push([...used]);
    for (const l of labels) {
      if (used.includes(l)) continue;
      if (left === l) walk('', [...used, l]);
      else if (left.startsWith(`${l}, `)) walk(left.slice(l.length + 2), [...used, l]);
    }
  };
  walk(answer, []);
  return best.length === 1 ? best[0] : [];
}

/**
 * What one question-tool answer approves, and why each part approves nothing (owner's
 * decisions, 2026-11-27 and 2026-11-29). Only a question that starts with MERGE_QUESTION
 * counts. A chosen option approves only when it reads "merge #N …" (that PR) or "merge all …"
 * (every plain "merge #N" option of the question), and neither it nor its description carries a
 * holding word. Returns { prs, why }: `why` names the word or shape behind every refusal, so the
 * asker can fix the question instead of asking the owner again.
 */
export function explainAnswer(result) {
  const prs = new Set();
  const why = [];
  const texts = (result?.questions || []).map((q) => normalize(String(q?.question || '')).toLowerCase());
  for (const q of result?.questions || []) {
    const question = String(q?.question || '');
    if (texts.filter((t) => t === normalize(question).toLowerCase()).length > 1) {
      why.push(`two questions read "${question}", so one answer cannot be told from the other`);
      continue;
    }
    if (!isMergeQuestion(question)) {
      why.push(`the question does not start with "${MERGE_QUESTION}"`);
      continue;
    }
    const options = q.options || [];
    const labels = options.map((o) => String(o?.label || '')).filter(Boolean);
    if (new Set(labels).size !== labels.length) {
      why.push(`two options of "${question}" share a label`);
      continue;
    }
    const holdIn = (l) => {
      const d = String(options.find((o) => o?.label === l)?.description || '');
      const m = HOLDING.exec(skeleton(l)) || HOLDING.exec(skeleton(d));
      return m ? `"${m[0]}" in ${HOLDING.test(skeleton(l)) ? 'the label' : 'the description'} of "${l}"` : '';
    };
    const answer = String(result.answers?.[q.question] ?? result.answers?.[question] ?? '');
    const chosen = chosenLabels(answer, labels);
    if (!chosen.length) why.push(`the answer "${answer}" is not one option or several joined by ", "`);
    if (chosen.includes(MERGE_NONE)) {
      why.push(`"${MERGE_NONE}" was chosen in "${question}": it merges nothing`);
      continue;
    }
    for (const label of chosen) {
      const held = holdIn(label);
      if (held) {
        why.push(`the holding word ${held}`);
        continue;
      }
      if (MERGE_ALL.test(clean(label))) {
        for (const o of labels) if (MERGE_ONE.test(clean(o)) && !holdIn(o)) prs.add(Number(MERGE_ONE.exec(clean(o))[1]));
      } else if (MERGE_ONE.test(clean(label))) prs.add(Number(MERGE_ONE.exec(clean(label))[1]));
      else why.push(`the option "${label}" does not start "merge #N" or "merge all"`);
    }
  }
  return { prs, why };
}

/**
 * The head the owner was shown for `pr` in an answer that approves it: the `head <sha>` in the
 * description of that PR's "merge #N" option (tools/merge-question.mjs writes it, and
 * .claude/hooks/merge-question-gate.mjs refuses a merge question without it). Null when none.
 */
export function shownHead(result, pr) {
  // Only a merge question whose chosen options approve `pr`: the PR's own option there, when it was
  // picked or a "merge all" was (checker round 2, F4: never another question's or option's head).
  for (const q of result?.questions || []) {
    if (!isMergeQuestion(q?.question)) continue;
    const options = q.options || [];
    const labels = options.map((o) => String(o?.label || '')).filter(Boolean);
    const chosen = chosenLabels(String(result.answers?.[q.question] ?? ''), labels);
    if (!chosen.length || chosen.includes(MERGE_NONE)) continue;
    const all = chosen.some((l) => MERGE_ALL.test(clean(l)));
    const own = options.filter((o) => {
      const m = MERGE_ONE.exec(clean(String(o?.label || '')));
      return m && Number(m[1]) === pr && (all || chosen.includes(o.label));
    });
    if (own.length !== 1) continue;
    const h = /\bhead\s+([0-9a-f]{7,40})\b/i.exec(String(own[0].description || ''));
    if (h) return h[1].toLowerCase();
  }
  return null;
}

/** The PRs one question-tool answer approves: explainAnswer's `prs`. */
export function answerApproves(result) {
  return explainAnswer(result).prs;
}

const unchecked = () => ({ eligible: false, reasons: ['the eligibility check was not run'] });

/** The eligibility check's answer as one reason; anything but a clean yes is a no (fail closed). */
function eligibility(check, pr, opts = {}) {
  const n = check(pr, opts);
  if (n?.eligible === true) return { eligible: true, why: '' };
  return { eligible: false, why: Array.isArray(n?.reasons) && n.reasons.length ? n.reasons.join('; ') : 'the eligibility check gave no answer' };
}

/**
 * `auto on` carried over from the previous command center (owner, 2026-11-30, event
 * 46923542-0fe3-4e1f-a8ea-bedce5c4c416: a rotation must not silently drop it). The gate trusts no
 * record a session wrote; it trusts only what the harness recorded in this transcript as the result
 * of this session's own calls to the remote-session tools (checker, 2026-11-30: each rule below
 * closes a way a carry let through a merge the owner never authorized):
 *  - `get_session` with no id names this session's parent: the session that started this one. Only
 *    the parent can be the source, one hop, so a stop typed in a middle session is never skipped,
 *    and the source is the command center that rotated into this one;
 *  - `get_event` on the parent shows the owner's typed turn (a `user` event with plain text that a
 *    client sent, `client_platform`; another session's message never has one), exactly `auto on`,
 *    at most CARRY_HOURS old. `turbo on` is never carried: its 50% history stays in the old
 *    session's sandbox, so the owner types it again;
 *  - `list_events` on the parent, from just after that event to the end (`has_more` false, pages
 *    chained by `last_id`), with no filter but `kinds: ["user"]`, each page read at most
 *    CARRY_READ_MINUTES ago, so a stop typed there since is missed for at most that long;
 *  - none of those later turns or answers stops it or names a newer mode word. A later turn or
 *    question that names a PR holds that PR (`laterEvents`, read by autoMode).
 * Returns { index, word, at, later } (index: the newest result row it rests on) or null.
 */
export const CARRY_HOURS = 12;
export const CARRY_READ_MINUTES = 60;
const GET_EVENT = 'mcp__claude-code-remote__get_event';
const LIST_EVENTS = 'mcp__claude-code-remote__list_events';
const GET_SESSION = 'mcp__claude-code-remote__get_session';
const LIST_KEYS = new Set(['session_id', 'after_id', 'kinds', 'limit']);

/** The JSON a remote-session tool returned, from the harness's record of it; null if unreadable. */
function resultJson(row) {
  const r = row?.toolUseResult;
  const text = typeof r === 'string' ? r : Array.isArray(r) ? r.filter((x) => x?.type === 'text').map((x) => x.text).join('') : '';
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  try {
    return JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
}

/**
 * A typed owner turn's text from one remote event, or null for anything else. Only a plain-text
 * turn can start a carry; a later turn sent as content blocks (a screenshot with words) is read
 * through its text blocks, so a stop or hold written that way still counts.
 */
export function typedText(event, { blocks = false } = {}) {
  const u = event?.user;
  const c = u?.internal_anthropic_catchall;
  if (!c || typeof c.client_platform !== 'string' || !c.client_platform) return null;
  if (c.isSynthetic || u.isSynthetic) return null;
  const content = c.message?.content;
  if (typeof content === 'string') return content;
  if (!blocks || !Array.isArray(content)) return null;
  return textOf({ message: { content } });
}

/** An owner turn after the carried word whose text cannot be read at all (fail closed: a stop). */
const unreadableOwnerTurn = (event) => {
  const c = event?.user?.internal_anthropic_catchall;
  return Boolean(c?.client_platform) && !(typedText(event, { blocks: true }) ?? '').trim();
};

/** The answers and question text of an answer event, or null. */
function answerOf(event) {
  const r = event?.user?.internal_anthropic_catchall?.tool_use_result;
  return r && typeof r === 'object' && r.answers && typeof r.answers === 'object' ? r : null;
}

/** Does this later event in the source session end what it carries? A stop or a mode word, typed or answered. */
function stopsCarry(event) {
  if (unreadableOwnerTurn(event)) return true;
  const t = typedText(event, { blocks: true });
  if (t !== null) return endsAuto(normalize(t)) || MODE_ON.test(normalize(t));
  const r = answerOf(event);
  if (!r) return false;
  return Object.values(r.answers).some((v) => {
    const rest = String(v).split(', ').filter((part) => part.trim() !== MERGE_NONE).join(', ');
    return rest !== '' && endsAuto(normalize(rest));
  });
}

/** Does this later event name PR `pr` (typed, asked or answered)? Then it holds that PR. */
export function namesPr(event, pr) {
  const named = new RegExp(`#?\\b${pr}\\b`);
  const t = typedText(event, { blocks: true });
  if (t !== null) return named.test(numbersOf(t));
  const r = answerOf(event);
  if (!r) return false;
  // An answer that does not show what it was asked could be about any PR: it holds them all.
  if (!Array.isArray(r.questions) || !r.questions.length) return true;
  const asked = (r.questions || []).some(
    (q) => named.test(numbersOf(q?.question)) || (q?.options || []).some((o) => named.test(numbersOf(o?.label)) || named.test(numbersOf(o?.description))),
  );
  return asked || Object.values(r.answers).some((v) => named.test(numbersOf(v)));
}

export function carriedMode(rows, now) {
  // The tool calls this session made, by id: only the harness writes the result row that answers one.
  const calls = new Map();
  for (const r of rows) {
    if (r?.type !== 'assistant' || !Array.isArray(r.message?.content)) continue;
    for (const x of r.message.content) if (x?.type === 'tool_use') calls.set(x.id, x);
  }
  const results = [];
  rows.forEach((r, index) => {
    if (r?.type !== 'user' || !Array.isArray(r.message?.content)) return;
    const res = r.message.content.find((x) => x?.type === 'tool_result');
    const call = res && calls.get(res.tool_use_id);
    if (!call || res.is_error || ![GET_EVENT, LIST_EVENTS, GET_SESSION].includes(call.name)) return;
    const json = resultJson(r);
    if (json) results.push({ index, name: call.name, input: call.input || {}, data: json.ccr || json, at: Date.parse(r.timestamp) });
  });
  // This session's parent, from a read of this session itself (no id given).
  const self = results.filter((x) => x.name === GET_SESSION && Object.keys(x.input).length === 0 && typeof x.data?.parent_session_id === 'string').pop();
  const parent = self?.data.parent_session_id;
  if (!parent) return null;
  let best = null;
  for (const g of results.filter((x) => x.name === GET_EVENT)) {
    const keys = Object.keys(g.input);
    if (g.input.session_id !== parent || keys.length !== 2 || !keys.includes('event_uuid')) continue;
    const ev = g.data?.data?.[0];
    if (!AUTO_ON.test(normalize(typedText(ev) ?? '')) || ev.user.uuid !== g.input.event_uuid) continue;
    const at = Date.parse(ev.created_at);
    if (!Number.isFinite(at) || now - at > CARRY_HOURS * 3600_000 || at - now > 5 * 60_000) continue;
    // Walk the pages from just after the word to the end.
    const later = [];
    let cursor = g.input.event_uuid;
    let index = g.index;
    let complete = false;
    const seen = new Set();
    while (!seen.has(cursor)) {
      seen.add(cursor);
      const page = results.filter(
        (l) =>
          l.name === LIST_EVENTS &&
          Object.keys(l.input).every((k) => LIST_KEYS.has(k)) &&
          l.input.session_id === parent &&
          l.input.after_id === cursor &&
          (l.input.kinds === undefined || (Array.isArray(l.input.kinds) && l.input.kinds.length === 1 && l.input.kinds[0] === 'user')) &&
          (l.input.limit === undefined || (Number.isInteger(l.input.limit) && l.input.limit >= 1)) &&
          Array.isArray(l.data?.data) &&
          typeof l.data?.has_more === 'boolean' &&
          Number.isFinite(l.at) &&
          now - l.at <= CARRY_READ_MINUTES * 60_000,
      ).pop();
      if (!page) break;
      later.push(...page.data.data);
      index = Math.max(index, page.index);
      if (!page.data.has_more) {
        complete = true;
        break;
      }
      if (typeof page.data.last_id !== 'string') break;
      cursor = page.data.last_id;
    }
    if (!complete || later.some(stopsCarry)) continue;
    if (!best || index > best.index) best = { index, word: 'auto on', at: ev.created_at, later };
  }
  return best;
}

/**
 * Auto mode's state for one PR (owner's decision, 2026-11-29). Returns { armed, reason }:
 * armed only when the owner's latest exact "auto on" or "auto off", typed as a turn, is "auto
 * on", nothing since ended it, the session is one the owner opened with a typed `/fleet`, and
 * nothing since holds this PR back. `reason` says why not, or is '' when auto was never on.
 */
export function autoMode(rows, pr, now = Date.now()) {
  if (!Number.isInteger(pr) || pr < 1) return { armed: false, reason: 'the merge call names no PR number' };
  let a = -1;
  let turbo = false;
  let at;
  let ended = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (!isTyped(rows[i])) continue;
    const said = normalize(textOf(rows[i]));
    if (AUTO_ON.test(said) || TURBO_ON.test(said)) {
      a = i;
      turbo = TURBO_ON.test(said);
      at = rows[i].timestamp;
      break;
    }
    if (endsAuto(said)) {
      ended = i;
      break;
    }
  }
  // A mode carried from an earlier command center counts only while the owner has typed no mode word
  // or stop here: a stop typed here is never undone by reading the old session again.
  const carried = a < 0 && ended < 0 ? carriedMode(rows, now) : null;
  if (carried) {
    a = carried.index;
    turbo = carried.word === 'turbo on';
    at = carried.at;
  } else if (ended >= 0) return { armed: false, reason: '' };
  if (a < 0) return { armed: false, reason: '' };
  if (!typedCommand(rows.slice(0, a), FLEET)) {
    return { armed: false, reason: 'auto mode works only in the command center: a session the owner opened with a typed /fleet' };
  }
  // For a carried mode, a stop the owner queued or answered anywhere in this session counts too.
  const since = rows.slice(carried ? 0 : a + 1);
  // A message typed mid-turn is queued, not a turn: it still ends auto mode, or holds a PR (fail
  // closed). A message from another session is queued too, marked `fromAnotherSession`; skip it.
  const queued = since.filter((r) => isQueuedOwner(r) && !r.attachment?.fromAnotherSession && !r.fromAnotherSession).map((r) => normalize(promptOf(r.attachment?.prompt)));
  if (queued.some((t) => endsAuto(t))) return { armed: false, reason: '' };
  const named = new RegExp(`#?\\b${pr}\\b`);
  if (since.some((r) => isTyped(r) && named.test(numbersOf(textOf(r)))) || queued.some((t) => named.test(numbersOf(t)))) {
    return { armed: false, reason: `auto mode: the owner wrote about #${pr} after "auto on", so it waits for the owner's word` };
  }
  if (carried?.later.some((e) => namesPr(e, pr))) {
    return { armed: false, reason: `auto mode: the owner wrote about #${pr} in the previous command center after "auto on", so it waits for the owner's word` };
  }
  // An answer that names the PR anywhere (the question, an option, free text) and does not
  // approve it is the owner saying no to it.
  const asks = askIds(rows);
  const passedOver = since.some((r) => {
    if (!isOwnerAnswer(r, asks) || answerApproves(r.toolUseResult).has(pr)) return false;
    const res = r.toolUseResult;
    const asked = (res.questions || []).some(
      (q) => named.test(numbersOf(q?.question)) || (q?.options || []).some((o) => named.test(numbersOf(o?.label)) || named.test(numbersOf(o?.description))),
    );
    return asked || Object.values(res.answers || {}).some((v) => named.test(numbersOf(v)));
  });
  if (passedOver) return { armed: false, reason: `auto mode: the owner was asked about #${pr} after "auto on" and did not choose to merge it` };
  // The owner's other answers can end it too: free text that says "auto off" or holds everything.
  // The merge question's own "None yet" pick is not free text: it holds the PRs it was asked about
  // (passedOver, above), and leaves auto mode on for the rest.
  if (since.some((r) => isOwnerAnswer(r, asks) && Object.values(r.toolUseResult.answers || {}).some((v) => {
      // Drop the "None yet" label from a multi-select pick; what is left is read as before.
      const rest = String(v).split(', ').filter((part) => part.trim() !== MERGE_NONE).join(', ');
      return rest !== '' && endsAuto(normalize(rest));
    }))) {
    return { armed: false, reason: '' };
  }
  if (carried && a === carried.index) return { armed: true, reason: '', turbo, at, carried: true };
  return turbo ? { armed: true, reason: '', turbo: true, at } : { armed: true, reason: '' };
}

/**
 * Why turbo's merges must stop now, or '' when they may run. Fails closed: a missing or unreadable
 * time, a missing, stale or future reading, and usage at the cutoff all stop them. Crossing the
 * cutoff ends turbo for good: a lower reading later (the weekly reset) does not bring it back; only
 * a new "turbo on" does. `readings` is the list of `{ at, utilization }` (0–1), or one of them. PURE.
 */
export function turboBlock(onAt, readings, now) {
  const on = Date.parse(onAt);
  if (!Number.isFinite(on) || now - on > TURBO_HOURS * 3600_000) {
    return `"turbo on" is more than ${TURBO_HOURS} hours old, or has no time; the owner types "turbo on" again to renew it`;
  }
  const list = Array.isArray(readings) ? readings : readings ? [readings] : [];
  const crossed = list.find((r) => Date.parse(r?.at) >= on && Number.isFinite(r?.utilization) && r.utilization >= TURBO_CUTOFF);
  if (crossed) return `weekly usage reached ${Math.round(crossed.utilization * 100)}% at ${crossed.at}, at or over the ${TURBO_CUTOFF * 100}% cutoff, so turbo is off until the owner types "turbo on" again`;
  const usage = newestReading(list);
  const at = Date.parse(usage?.at);
  const u = usage?.utilization;
  if (!Number.isFinite(at) || !Number.isFinite(u)) {
    return 'there is no usage reading, so turbo cannot tell whether usage is under 50%; run /meter in the command center to record one';
  }
  if (now - at > USAGE_FRESH_MINUTES * 60_000 || at - now > 5 * 60_000) {
    return `the newest usage reading (${usage.at}) is more than ${USAGE_FRESH_MINUTES} minutes old; run /meter in the command center to record one`;
  }
  if (u >= TURBO_CUTOFF) return `weekly usage is ${Math.round(u * 100)}%, at or over the ${TURBO_CUTOFF * 100}% cutoff, so turbo is off`;
  return '';
}

/**
 * Decide one call. Returns { allow, reason }. Pure, so the test drives it directly.
 * `check(pr)` runs tools/night-eligible.mjs for night and auto mode: { eligible, reasons }.
 * The owner's word decides first; auto mode can only add an allow, never undo a deny's reason.
 */
export function decide(rows, pr, check = unchecked, now = Date.now(), usage = null) {
  const word = decideWord(rows, pr, check, now);
  if (word.allow || !Number.isInteger(pr) || pr < 1) return word;
  const auto = autoMode(rows, pr, now);
  if (!auto.armed) return auto.reason ? { allow: false, reason: `${word.reason}; ${auto.reason}` } : word;
  if (auto.turbo) {
    const blocked = turboBlock(auto.at, usage, now);
    if (blocked) return { allow: false, reason: `${word.reason}; turbo mode: ${blocked}` };
  }
  // Auto and turbo also take a narrow HIGH (owner, 2026-11-30, "narrow"); night mode never does.
  const e = eligibility(check, pr, { allowHigh: true });
  if (e.eligible && auto.turbo) {
    const u = newestReading(Array.isArray(usage) ? usage : [usage]).utilization;
    return { allow: true, reason: `turbo mode: the owner typed "turbo on" in the command center, usage is ${Math.round(u * 100)}%, and #${pr} passed tools/night-eligible.mjs` };
  }
  if (e.eligible) return { allow: true, reason: `auto mode: the owner typed "auto on" in ${auto.carried ? 'an earlier command center (carried, read back from its transcript)' : 'the command center'}, and #${pr} passed tools/night-eligible.mjs` };
  return { allow: false, reason: `${word.reason}; auto mode: #${pr} is not eligible: ${e.why}` };
}

/** The owner's word alone, and night mode: everything but auto mode. */
function decideWord(rows, pr, night, now) {
  if (!Number.isInteger(pr) || pr < 1) return { allow: false, reason: 'the merge call names no PR number' };
  const asks = askIds(rows);
  // Night mode rests on the owner's LATEST typed turn alone, as before.
  let h = -1;
  for (let i = rows.length - 1; i >= 0 && h < 0; i--) if (isTyped(rows[i])) h = i;
  if (h < 0 && !rows.some((r) => isOwnerAnswer(r, asks))) return { allow: false, reason: 'no message typed by the owner in this session' };
  if (h >= 0) {
    const said = normalize(textOf(rows[h]));
    if (NIGHT_FORM.test(said)) return nightWord(rows, h, said, pr, night, now);
  }
  // An approval stands per PR and head (design v4 phase 1, owner's "A", event 88a9ec6d): walk back
  // through the owner's words to the newest one about #N. A question, an acknowledgement or a word
  // about other PRs is passed over; any other word since the approval holds it (holdWord). A hold
  // matters only when an approval lies behind it, so it is kept and returned only if one does. A moved
  // head is refused later, in main() (headMoved, armHead).
  let held = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    let v;
    if (isOwnerAnswer(r, asks)) v = answerWord(r.toolUseResult, pr);
    else if (isTyped(r) || isQueuedOwner(r)) {
      const queued = isQueuedOwner(r);
      const said = normalize(queued ? queuedText(r) : textOf(r));
      // A message queued mid-turn can hold a PR but never approves one: only a typed turn does.
      v = queued ? holdWord(said, pr) : typedWord(rows, i, said, pr);
    }
    if (!v) continue;
    if (v.hold) {
      held ||= v;
      continue;
    }
    if (v.allow && held) return { allow: false, reason: held.reason };
    return lapse(v, r, now);
  }
  return {
    allow: false,
    reason: `the owner's latest message is not "merge #${pr}" or "all" after a merge digest; ask the owner to type that, in this session`,
  };
}

/** The owner's answer to a question, as it bears on `pr`: a decision, or null when it says nothing about it. */
function answerWord(result, pr) {
  const { prs, why } = explainAnswer(result);
  if (prs.has(pr)) {
    // Bound to the commit (owner's decision, 2026-11-30, "Bind to the commit"): main() refuses the
    // call if the PR's head on GitHub is no longer the one the owner was shown.
    const head = shownHead(result, pr);
    // No head in the option: bound when the call runs, to GitHub's head, which the newest card must name (cardBound).
    if (!head) return { allow: true, head: null, card: true, reason: `the owner chose #${pr} in a question about merging` };
    return { allow: true, head, reason: `the owner chose #${pr} at ${head} in a question about merging` };
  }
  // A deliberate "None yet" is the owner's "not now": never invite a re-ask of it (checker F7).
  const declined = why.some((w) => w.includes(`"${MERGE_NONE}" was chosen`));
  if (!declined && !offers(result, pr)) return null;
  const shape = why.length ? ` (${why.join('; ')}${declined ? '; the owner said not now: wait for a typed merge #N, never ask again at this head' : '; build the question with tools/merge-question.mjs, and fix it rather than ask the owner again'})` : '';
  return { allow: false, reason: `the owner's latest answer about #${pr} does not approve merging it${shape}` };
}

/** True when a question in `result` offered `pr` as an option (by number, in its label). */
function offers(result, pr) {
  return (result?.questions || []).some((q) => (q?.options || []).some((o) => new RegExp(`#?\\b${pr}\\b`).test(numbersOf(String(o?.label || '')))));
}

/** A typed turn at row `i`, as it bears on `pr`: a decision, or null when it says nothing about it. */
function typedWord(rows, i, said, pr) {
  if (isBrief(said) || NIGHT_FORM.test(said) || MODE_ON.test(said)) return null;
  const merge = MERGE_FORM.exec(said);
  if (merge) {
    if (!numbers(merge[1]).has(pr)) return null;
    // Bound to the commit the owner saw (design v4 phase 1, owner's "A", event 88a9ec6d): the newest
    // digest row or merge-question option before the word that shows #N's head.
    const head = cardHead(rows, i, pr);
    if (head === '') return { allow: false, reason: `the newest merge digest names #${pr} but does not offer it (held, in a note after the rows, or with no head the gate can read); ask again, with a row such as "#${pr} — head <sha> — title"` };
    // Nothing in this session showed the head (the owner saw it elsewhere, or not at all): bound when the
    // call runs, to GitHub's head, which the newest 🚦 card must name (cardBound; owner, 2026-12-02,
    // "fix the merge gate", event 1bf9e9f5). A head this session did show keeps that binding.
    if (!head) return { allow: true, head: null, card: true, reason: `the owner typed "merge #${pr}"` };
    return { allow: true, head, reason: `the owner typed "merge #${pr}" after seeing it at ${head}` };
  }
  const all = ALL_FORM.exec(said);
  if (all) {
    if (numbers(all[1]).has(pr)) return { allow: false, reason: `the owner excluded #${pr} ("all but")` };
    // "all" answers only the digest the session said last, right before it (design v4 phase 1,
    // owner's "A", event 88a9ec6d; it replaces 2026-11-27's "however much text came between"): a
    // bare "all" sent after anything else the session said, an unrelated question, never counts.
    const at = lastSaid(rows, i);
    const text = at < 0 ? '' : textOf(rows[at]);
    if (!hasDigest(text)) return { allow: false, reason: '"all" counts only as the answer to a merge digest the session posted right before it; post the digest again' };
    if (digestTail(text)) return { allow: false, reason: '"all" counts only when the merge digest is the last thing the session said, and text follows it; post the digest on its own' };
    // The owner named this PR after the digest ("hold #N"): "all" no longer speaks for it.
    const named = rows.slice(at + 1, i).some((r) => isTyped(r) && new RegExp(`#?\\b${pr}\\b`).test(numbersOf(textOf(r))));
    if (named) return { allow: false, reason: `the owner wrote about #${pr} after the digest, so "all" does not cover it; ask again` };
    const head = digestHead(text, pr);
    return head
      ? { allow: true, head, reason: `the owner answered "all" to the newest merge digest, which listed #${pr} at ${head}` }
      : { allow: false, reason: `the newest merge digest before "all" does not list #${pr}` };
  }
  return holdWord(said, pr);
}

/**
 * Any other word: naming #N ("hold #N", "why is #N red?") holds it; a stop or hold word with no PR in
 * it holds everything; anything else says nothing about #N (null).
 */
function holdWord(said, pr) {
  if (new RegExp(`#?\\b${pr}\\b`).test(numbersOf(said))) return { allow: false, hold: true, reason: `the owner wrote about #${pr} since approving it ("${said.slice(0, 60)}"), so ask again` };
  const t = skeleton(said).trim();
  // A hold of other named PRs ("hold #3612") leaves this one alone; any other stop, hold or change of
  // mind holds every merge, digits or not (checker, 2026-12-01: "pause", "nope", "wait 2 min").
  if (PURE_HOLD.test(t)) return null;
  if (HOLDING.test(t) || REVOKE.test(t) || AUTO_OFF.test(t)) return { allow: false, hold: true, reason: `the owner said "${said.slice(0, 60)}" since, which holds every merge; ask again` };
  // What an approval survives, and only this: a word about other PRs, a question, or a bare
  // acknowledgement. Any other statement may be a change of mind no word list catches ("on second
  // thought", "wrong one"), so it holds, and the merge question asks again (checker, 2026-12-01).
  // A question that doubts ("are you sure?", "wrong one?") holds like a statement (checker, 2026-12-01).
  const doubts = /\?\s*$/.test(t) && /\b(?:sure|wrong|sec|second|actually|really|mistake|right one|correct)\b/i.test(t);
  if (!doubts && (/#\d/.test(numbersOf(t)) || /\?\s*$/.test(t) || ACK.test(t))) return null;
  return { allow: false, hold: true, reason: `the owner said "${said.slice(0, 60)}" since approving; an approval survives only questions, acknowledgements and words about other PRs, so ask again` };
}

/** A bare acknowledgement, as the whole message. */
const ACK = /^(?:ok(?:ay)?|k|thanks?(?: you)?|ty|thx|hmm+|cool|great|nice|got it|sounds good|good|noted|yes|yep|sure)\W*$/i;

/** An allow from a row older than APPROVAL_HOURS (by the harness's timestamp) becomes a refusal. */
function lapse(v, row, now) {
  if (!v.allow) return v;
  // The harness stamps every row; one without a time cannot be dated, so it does not count (checker).
  const at = Date.parse(row?.timestamp);
  if (!Number.isFinite(at)) return { allow: false, reason: "the owner's approval has no time in the transcript, so its age cannot be checked; ask again" };
  // A card-bound word keeps its time: the card it binds to must already have been there (cardBound).
  if (now - at <= APPROVAL_HOURS * 3600_000) return v.card ? { ...v, at } : v;
  return { allow: false, reason: `the owner's approval of this PR is more than ${APPROVAL_HOURS} hours old; ask again` };
}

/** Words that take an approval back, beyond HOLDING and the stop words that end auto mode. */
// STOP_LEAD is not reused: it reads a leading "just" or "only" as a stop ("just checking in").
const REVOKE = /\b(?:pause|cancel|abort|halt|freeze|quit|cease|kill|disable|enough|undo|revert|disarm|nope|nah|scratch|changed|reconsider|instead|hang on|look first|let me (?:look|check|think))\b/i;

/** An approval older than this lapses; the merge question asks again (checker, 2026-12-01). */
export const APPROVAL_HOURS = 24;

/** The text of a message the owner queued mid-turn. */
function queuedText(r) {
  const p = r.attachment?.prompt;
  if (typeof p === 'string') return p;
  return Array.isArray(p) ? p.filter((x) => x?.type === 'text').map((x) => x.text).join('\n') : '';
}

/** Night mode: the owner's latest typed turn is exactly "good night" or "afk" (2026-11-21). */
function nightWord(rows, h, said, pr, night, now) {
  if (!typedCommand(rows.slice(0, h), DESK_NIGHT)) return { allow: false, reason: 'night mode works only in a session the owner opened with a typed /desk-night' };
  // The owner may be back without a new 'user' row: a message typed mid-turn is queued as an
  // attachment, and an answer to a question is a tool result. Either ends the night (fail closed).
  const back = rows.slice(h + 1).some((r) => isQueuedOwner(r) || (r?.type === 'user' && isToolResult(r) && r.toolUseResult?.answers));
  if (back) return { allow: false, reason: 'night mode: the owner has written since "good night" (a queued message or an answer), so the night is over' };
  const at = Date.parse(rows[h].timestamp);
  if (!Number.isFinite(at) || now - at > NIGHT_HOURS * 3600_000) {
    return { allow: false, reason: `night mode: the owner's "${said}" is more than ${NIGHT_HOURS} hours old, or has no time` };
  }
  const e = eligibility(night, pr);
  if (e.eligible) return { allow: true, reason: `night mode: the owner said "${said}", and #${pr} passed tools/night-eligible.mjs` };
  return { allow: false, reason: `night mode: #${pr} is not eligible: ${e.why}` };
}

function deny(reason) {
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

/** The transcript's rows, or null when it cannot be read. */
function readRows(file) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return null;
  }
}

/** The web session id (`session_…`) the PR trailers carry, from the harness's `cse_…`. */
function webSession() {
  const id = process.env.CLAUDE_CODE_REMOTE_SESSION_ID || '';
  return /^cse_[A-Za-z0-9]+$/.test(id) ? `session_${id.slice(4)}` : '';
}

/**
 * Run tools/night-eligible.mjs, as it is on origin/main, for one PR; anything but a clean
 * "yes" is a no (fail closed).
 */
function nightCheck(pr, { allowHigh = false } = {}) {
  const root = repoRoot();
  const src = spawnSync('git', ['show', 'origin/main:tools/night-eligible.mjs'], { cwd: root, encoding: 'utf8', timeout: 10_000 });
  if (src.status !== 0 || !src.stdout) return { eligible: false, reasons: ['tools/night-eligible.mjs is not on origin/main'] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'night-'));
  const tool = path.join(dir, 'night-eligible.mjs');
  fs.writeFileSync(tool, src.stdout);
  let r;
  try {
    r = spawnSync(
    process.execPath,
      ['--no-warnings', tool, String(pr), '--session', webSession(), ...(allowHigh ? ['--allow-high'] : []), '--json'],
      { encoding: 'utf8', timeout: 20_000, env: { ...process.env, NODE_USE_ENV_PROXY: '1' } },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  try {
    const out = JSON.parse(r.stdout.trim().split('\n').pop());
    if (r.status === 0 && out.eligible === true && out.pr === pr) return { eligible: true, reasons: [] };
    return { eligible: false, reasons: out.reasons?.length ? out.reasons : [`the check exited ${r.status}`] };
  } catch {
    return { eligible: false, reasons: [`the eligibility check could not run (${(r.stderr || '').trim().split('\n')[0] || `exit ${r.status}`})`] };
  }
}

/**
 * Ordered arming (owner, 2026-12-01, event 112a5d59-2c12-4678-81a8-947babd98c14: arming a batch in
 * answer order "is a failure in our workflow"). An arm goes through only when tools/arm-batch.mjs
 * would arm that PR now: it shares no file with a PR already armed or in the merge queue, and waits
 * on no PR that has not merged. The gate does not trust a record of a run, which a hand-typed command
 * could forge; it runs the plan again, from GitHub, so an arm the plan holds back is refused however
 * it was typed. Returns '' to let the call through, or why not. A merge call is not an arm. PURE:
 * `check(pr)` is injected; anything but a clean yes refuses (fail closed).
 */
export function armBlock(tool, pr, check) {
  if (!/enable_pr_auto_merge$/.test(tool)) return '';
  const r = check(pr);
  if (r?.armable === true && r.pr === pr) return '';
  const why = typeof r?.why === 'string' && r.why ? r.why : 'the arm-batch check gave no answer';
  return `#${pr} is not next to arm: ${why}. Run \`node tools/arm-batch.mjs <the approved PRs>\` and arm only what it lists under "arm now"; a held PR arms on a later run, once the PR named lands`;
}

/** The files tools/arm-batch.mjs needs, which the gate copies from origin/main. A test pins this list to its imports. */
export const ARM_BATCH_FILES = ['tools/arm-batch.mjs', 'tools/arm-batch-core.mjs', 'tools/pr-overlap-core.mjs', 'tools/merge-order-core.mjs', 'tools/gh-pr-reader.mjs'];

/** The variable the gate sets when it runs arm-batch `--arm` itself; arm-batch refuses `--arm` without it. */
export const ARM_GATE_ENV = 'LATTICE_ARM_FROM_GATE';

/**
 * Run tools/arm-batch.mjs, as it is on origin/main (like nightCheck), with `args`. The working tree's
 * copy never runs, so an edited arm-batch cannot arm. Returns { status, stdout, stderr } or { error }.
 */
function runArmBatch(args, { timeout, env = {} }) {
  const root = repoRoot();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-'));
  try {
    for (const f of ARM_BATCH_FILES) {
      const src = spawnSync('git', ['show', `origin/main:${f}`], { cwd: root, encoding: 'utf8', timeout: 5_000 });
      if (src.status !== 0 || !src.stdout) return { error: `${f} is not on origin/main` };
      fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), src.stdout);
    }
    const r = spawnSync(process.execPath, ['--no-warnings', path.join(dir, 'tools', 'arm-batch.mjs'), ...args], {
      encoding: 'utf8',
      timeout,
      env: { ...process.env, NODE_USE_ENV_PROXY: '1', ...env },
    });
    return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** `arm-batch --check <pr>` for the enable_pr_auto_merge path: { pr, armable, why }. Fails closed. */
function armCheck(pr) {
  const r = runArmBatch(['--check', String(pr)], { timeout: 15_000 });
  if (r.error) return { pr, armable: false, why: r.error };
  try {
    return JSON.parse(r.stdout.trim().split('\n').pop());
  } catch {
    return { pr, armable: false, why: `the arm-batch check could not run (${r.stderr.trim().split('\n')[0] || `exit ${r.status}`})` };
  }
}

/**
 * What a Bash command does to auto-merge (the command center has no `enable_pr_auto_merge`: every arm
 * on 2026-12-01 was a Bash `gh api -X PUT …/pulls/N/ccr/auto_merge`, which this gate never saw).
 *   - `batch`: the whole command is exactly `node tools/arm-batch.mjs <N…> --arm`; `prs` are the PRs.
 *     The gate then arms them itself (`armBatch`): the typed command never runs.
 *   - `bare`: the text names an `/auto_merge` endpoint and a write (PUT, POST, PATCH, or a gh field
 *     or input flag, which makes gh POST): refused, whatever its shape or PR. A disarm (DELETE) runs.
 *   - `none`: anything else; the gate lets it run without reading the transcript.
 * No guess at command position: text that names a write to the endpoint is refused even inside a
 * heredoc or a commit message, so write such text with the Write or Edit tool. arm-batch run any other
 * way (`timeout node …`, a node flag, `bash -c`) refuses `--arm` itself: only the gate sets
 * ARM_GATE_ENV. A command that hides the endpoint from its text (a variable, an encoding) gets past;
 * that is a deliberate breach of rule 7, as before (merging.md §Merging). PURE.
 */
export const MAX_ARM = 8;
const EXACT_ARM =/^\s*node\s+(?:\.\/)?tools\/arm-batch\.mjs((?:\s+(?:\d+|--arm))+)\s*$/;
const WRITE = /(?:-X\s*|--method[\s=]*|--request[\s=]*|\b)['"]?(?:put|post|patch)\b|(?:^|\s)(?:-[fFT]|--field|--raw-field|--input|--upload-file)(?:[\s=]|$)/i;

export function bashArm(command) {
  const c = String(command || '');
  // Bare digits only: in a shell `#3719` starts a comment, so the text would name a PR that never runs.
  const m = EXACT_ARM.exec(c);
  if (m && /\s--arm\b/.test(` ${m[1]}`)) {
    const prs = [...new Set(m[1].trim().split(/\s+/).filter((t) => t !== '--arm').map(Number))].filter((n) => n > 0);
    if (prs.length) return { kind: 'batch', prs };
  }
  // Quotes and backslashes split a word for the eye, not for the shell (`auto_""merge`, `auto\_merge`),
  // so read the text without them; a variable in a /ccr/ path (`…/ccr/$E`) may spell the endpoint.
  const plain = c.replace(/["'\\]/g, '');
  const names = /auto_?merge/i.test(plain) || /\/ccr\/\S*\$/.test(plain);
  if (names && WRITE.test(plain)) return { kind: 'bare', prs: [] };
  // Only the gate sets the variable that lets arm-batch arm; a command that names it is a forge.
  if (c.includes(ARM_GATE_ENV)) return { kind: 'bare', prs: [] };
  return { kind: 'none', prs: [] };
}

/**
 * Decide a Bash call. Returns { deny } with the reason, or { arm: [{pr, head}] } for the gate to arm,
 * or {} to let the command run. `decideOne(pr)` is the gate's decision for one PR ({ allow, reason,
 * head }) with the head check applied. PURE: it is injected.
 */
export function decideBash(command, { decideOne, subagent = false }) {
  const arm = bashArm(command);
  if (arm.kind === 'none') return {};
  if (arm.kind === 'bare') {
    return {
      deny: 'a bare auto-merge write (or text naming one; write such text with the Write or Edit tool). Arm only with `node tools/arm-batch.mjs <N…> --arm`, typed alone, which orders the batch so PRs that share a file never sit in the queue together',
    };
  }
  if (subagent) return { deny: "a subagent's merge call never counts; arm from the session itself" };
  // One merge question asks about at most 8 PRs, and 8 keeps the checks inside the hook's time budget.
  if (arm.prs.length > MAX_ARM) return { deny: `arm at most ${MAX_ARM} PRs per run (${arm.prs.length} named); run it again for the rest` };
  const refused = [];
  const ok = [];
  for (const pr of arm.prs) {
    const r = decideOne(pr);
    if (r.allow) ok.push({ pr, head: r.head || null });
    else refused.push(`#${pr}: ${r.reason}`);
  }
  if (refused.length) return { deny: `the owner has not approved every PR named, so nothing is armed. ${refused.join(' · ')}` };
  return { arm: ok };
}

/**
 * Bind an approval that showed no head (`card: true`) to the PR's head on GitHub at this moment, when
 * its newest 🚦 card names that head; the card says what was graded, so a head it does not name would
 * merge code nobody graded (owner, 2026-12-02, "fix the merge gate", event 1bf9e9f5, as the command
 * center proposed it: "Keep one real safeguard"). Any other decision passes through unchanged.
 * `readHead(pr)` is the head's full sha or null; `readCard(pr)` the newest card's text, null when there
 * is none, undefined when the comments cannot be read. Returns the decision with `head` set. PURE.
 */
export function cardBound(pr, decision, readHead, readCard) {
  if (!decision?.allow || !decision.card) return decision;
  const now = readHead(pr);
  if (!now) return { allow: false, reason: `could not read #${pr}'s head on GitHub, so the merge cannot be bound to a commit; try again` };
  const short = now.slice(0, 7);
  const card = readCard(pr);
  if (card === undefined) return { allow: false, reason: `could not read #${pr}'s comments on GitHub, so its 🚦 card cannot be checked against head ${short}; try again` };
  if (!card) return { allow: false, reason: `#${pr} has no 🚦 card, so nothing says what would merge at ${short}; post the card (npm run card), then the owner's word counts` };
  // The card the owner's word answers is one that was there when they spoke. A card posted after it graded
  // code they never saw: a session cannot push, re-card and merge on an old word (checker, 2026-12-02).
  if (card.edited) return { allow: false, reason: `#${pr}'s newest 🚦 card was edited after it was posted, so it may not say what was graded; post the card again` };
  if (!Number.isFinite(decision.at) || !Number.isFinite(card.at) || card.at > decision.at) {
    return { allow: false, reason: `#${pr}'s newest 🚦 card was posted after the owner's word, so the word did not see it; ask again` };
  }
  if (!namesHead(card.body, now)) return { allow: false, reason: `#${pr}'s newest 🚦 card does not name its head ${short}: the PR changed after the card was graded; regrade the card on ${short}` };
  return { ...decision, head: now, reason: `${decision.reason}; #${pr} at ${short}, the head its 🚦 card names` };
}

/**
 * True when a card's text names `sha` (full, 40 hex): as a whole hex token of 7 or more characters that
 * `sha` starts with, and every `head <sha>` the card states agrees. PURE.
 */
export function namesHead(body, sha) {
  const text = String(body || '').toLowerCase();
  const stated = [...text.matchAll(/\bhead\s+`?([0-9a-f]{7,40})(?![0-9a-z])/g)].map((m) => m[1]);
  if (stated.some((h) => !sha.startsWith(h))) return false;
  return [...text.matchAll(/(?<![0-9a-z])[0-9a-f]{7,40}(?![0-9a-z])/g)].some((m) => sha.startsWith(m[0]));
}

/**
 * A merge bound to GitHub's head (`cardBound`) must name that head, so GitHub itself refuses a push that
 * lands between this read and the merge (409); auto-merge binds no head, so it arms through arm-batch,
 * which pins the head with `--expect`. The refusal, or '' when the call is bound. PURE.
 */
export function cardUnbound(decision, pr, tool, sha) {
  if (!decision?.card || !decision.head) return '';
  if (/enable_pr_auto_merge$/.test(tool)) return `arm #${pr} with \`node tools/arm-batch.mjs ${pr} --arm\`, which pins head ${decision.head.slice(0, 7)}; auto-merge binds no head`;
  if (sha !== decision.head) return `merge #${pr} with sha "${decision.head}", the head its 🚦 card names, so GitHub refuses any later push`;
  return '';
}

/** Logins whose cards count, as tools/night-eligible.mjs reads them (OWNER_LOGINS there). */
const CARD_LOGINS = ['saden1'];

// Every card read in one hook run shares this budget, so the reads stay inside the hook's own timeout
// (settings.json: 60 s on a merge call, 300 s on an arm of 8 PRs) however many pages or PRs there are.
const CARD_BUDGET_MS = 30_000;
let cardDeadline = 0;

/** One page of `pr`'s comments through `gh api`, each { body, login, created, updated }, or null. */
function commentsPage(pr, page) {
  cardDeadline ||= Date.now() + CARD_BUDGET_MS;
  const left = Math.min(10_000, cardDeadline - Date.now());
  if (left < 500) return null;
  const r = spawnSync('gh', ['api', `repos/Laticent/lattice/issues/${pr}/comments?per_page=100&page=${page}`, '--jq', '[.[] | {body, login: .user.login, created: .created_at, updated: .updated_at}]'], { encoding: 'utf8', timeout: left, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return null;
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

/**
 * The newest 🚦 card on `pr`: { body, at, edited }, null when there is none, undefined when the comments
 * cannot be read. As tools/night-eligible.mjs reads it: the newest card the owner's account posted, and
 * an edited one is reported, never passed over for an older one (checker, 2026-12-02). The living
 * handoff comment (`<!-- relay-handoff -->`, rewritten in place by `npm run card -- --living`) is a
 * handoff, not the card, so it is skipped. `readPage` is injected for the test.
 */
export function githubCard(pr, readPage = commentsPage) {
  const marker = new RegExp(`🚦 Pre-merge — #${pr}\\b`);
  let last = null;
  for (let page = 1; page <= 10; page++) {
    const rows = readPage(pr, page);
    if (!Array.isArray(rows)) return undefined;
    for (const c of rows) {
      if (typeof c?.body !== 'string' || !marker.test(c.body) || c.body.includes('<!-- relay-handoff -->') || !CARD_LOGINS.includes(c.login)) continue;
      last = { body: c.body, at: Date.parse(c.created), edited: c.created !== c.updated };
    }
    if (rows.length < 100) return last;
  }
  return undefined;
}

/**
 * The head an approved arm binds to. The PR at the head the owner saw arms there. A PR that moved only
 * by a verified clean merge of main (`cleanMerge`: a merge commit of that head and a commit on main, the
 * PR's diff against main byte-identical, CI green) arms at its new head, which arm-batch then pins with
 * `--expect` (design v4 phase 1, owner's "A", event 88a9ec6d: approvals carry over a verified clean merge
 * of main, and nothing else). Anything else refuses. Returns the decision with `head` set. PURE: reads injected.
 */
export function armHead(pr, approved, read, reads, log = (s) => process.stderr.write(`${s}\n`)) {
  const now = read(pr);
  if (!now) return { allow: false, reason: `could not read #${pr}'s head on GitHub, so the arm cannot be bound to the head the owner saw (${approved.head}); try again` };
  if (now.startsWith(approved.head)) return { ...approved, head: now };
  const why = cleanMerge(approved.head, now, reads);
  if (why) return { allow: false, reason: `#${pr} moved after the owner chose it: they saw ${approved.head}, the PR is now at ${now.slice(0, 7)} (${why}); ask about the new head` };
  log(`owner-merge-gate: #${pr}: the approval of ${approved.head} carried to ${now.slice(0, 7)}, a clean merge of main (same diff, CI green)`);
  return { ...approved, head: now, reason: `${approved.reason}; carried to ${now.slice(0, 7)}, a clean merge of main` };
}

/**
 * Arm the approved PRs: run arm-batch `--arm`, as it is on origin/main, inside the gate, each PR bound
 * to the head the owner saw (`--expect N@sha`), so a push between this check and the arm is skipped.
 * Returns the report the session sees.
 */
function armBatch(approved) {
  const expect = approved.filter((a) => a.head).flatMap((a) => ['--expect', `${a.pr}@${a.head}`]);
  const r = runArmBatch([...approved.map((a) => String(a.pr)), '--arm', ...expect], { timeout: 90_000, env: { [ARM_GATE_ENV]: '1' } });
  if (r.error) return armReport('unread', r.error);
  return armReport(r.status, `${r.stdout.trim()}${r.stderr.trim() ? `\n${r.stderr.trim()}` : ''}`);
}

/**
 * The gate's report after it arms, worded by outcome first. The harness shows any refusal as a
 * "hook error", and the gate must refuse the typed command (it arms in its place), so the first
 * words say what happened and whether anything is wrong (command center, 2026-12-01, after the
 * first real arm: success "reads like a failure at a glance"). PURE.
 */
export function armReport(status, out) {
  const tail = 'The gate ran arm-batch from origin/main in place of the typed command.';
  // `unread`: arm-batch could not be read from origin/main, so nothing ran (checker: a null status is a
  // timeout or kill, after which some PRs may already be armed).
  if (status === 'unread') return `ARM FAILED, nothing armed: ${out}`;
  if (status === null) return `ARM FAILED (timed out or killed): some PRs may already be armed; check GitHub before running it again. ${tail}\n${out}`;
  if (status === 0 && /^armed: nothing\b/m.test(out)) return `NOTHING ARMED, not an error: no PR was free to arm (the report says which are held, already armed or queued, or closed). ${tail}\n${out}`;
  if (status === 0) return `ARMED, not an error. ${tail}\n${out}`;
  if (status === 4) {
    const rows = out.slice(out.search(/^armed:/m)).split('\n').filter((l) => /^\s+#\d+/.test(l));
    const armed = rows.filter((l) => !/NOT ARMED:/.test(l));
    if (!armed.length) return `NOTHING ARMED: every arm was skipped or failed; see the NOT ARMED lines. ${tail}\n${out}`;
    return `PARTLY ARMED: see the NOT ARMED lines. ${tail}\n${out}`;
  }
  return `ARM FAILED (exit ${status}), check the report. ${tail}\n${out}`;
}

function main() {
  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    return deny('the hook could not read its input');
  }
  const ti = input.tool_input || {};
  if (input.tool_name === 'Bash') {
    // Most Bash calls end here, before the transcript is read.
    const kind = bashArm(ti.command).kind;
    if (kind === 'none') return;
    // Only an arm-batch run needs the owner's word; a bare arm is refused without it.
    const rows = kind === 'batch' ? readRows(input.transcript_path) : [];
    if (!rows) return deny('the session transcript could not be read');
    const verdict = decideBash(ti.command, {
      subagent: Boolean(input.agent_id || input.agent_type),
      decideOne: (pr) => {
        const r = cardBound(pr, decide(rows, pr, nightCheck, Date.now(), readUsage()), githubHead, githubCard);
        if (!r.allow || !r.head || r.card) return r;
        return armHead(pr, r, githubHead, githubReads);
      },
    });
    if (verdict.deny) return deny(verdict.deny);
    // The typed command is refused either way: the gate itself arms, from origin/main, and reports.
    if (verdict.arm) return deny(armBatch(verdict.arm));
    return;
  }
  const pr = Number(ti.pullNumber ?? ti.pull_number ?? ti.number);
  const rows = readRows(input.transcript_path);
  if (!rows) return deny('the session transcript could not be read');
  // A subagent's merge call never counts, day or night: the owner's word is to this session.
  if (input.agent_id || input.agent_type) return deny("a subagent's merge call never counts; merge from the session itself");
  const decision = cardBound(pr, decide(rows, pr, nightCheck, Date.now(), readUsage()), githubHead, githubCard);
  const { allow, reason, head } = decision;
  if (!allow) return deny(reason);
  const loose = cardUnbound(decision, pr, input.tool_name || '', ti.sha);
  if (loose) return deny(loose);
  const held = armBlock(input.tool_name || '', pr, armCheck);
  if (held) return deny(held);
  // A card-bound head was read from GitHub a moment ago: read it once (the hook's 60 s budget).
  if (head && !decision.card) {
    const moved = headMoved(pr, head, githubHead, githubReads, { tool: input.tool_name || '', sha: ti.sha });
    if (moved) deny(moved);
  }
}

/**
 * The weekly-usage readings the command center recorded, `[{ at, utilization }]`, or []. The same
 * source as /meter: tools/cc-query.mjs keeps a day of readings in .scratch/cc-usage.json, each
 * stamped with when it was measured.
 */
function readUsage() {
  try {
    const root = repoRoot();
    const samples = JSON.parse(fs.readFileSync(path.join(root, '.scratch', 'cc-usage.json'), 'utf8'));
    return Array.isArray(samples) ? samples : [];
  } catch {
    return [];
  }
}

/** The newest well-formed reading in a list, or null. PURE. */
export function newestReading(samples) {
  if (!Array.isArray(samples)) return null;
  const ok = samples.filter((s) => s && Number.isFinite(Date.parse(s.at)) && typeof s.utilization === 'number' && Number.isFinite(s.utilization));
  return ok.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] || null;
}

/** The PR's head sha on GitHub, or null when it cannot be read (gh, through the proxy). */
function githubHead(pr) {
  const r = spawnSync('gh', ['api', `repos/Laticent/lattice/pulls/${pr}`, '--jq', '.head.sha'], { encoding: 'utf8', timeout: 15_000 });
  const sha = (r.stdout || '').trim();
  return r.status === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}

// One budget for every read cleanMerge makes: 20 s after the 15 s head read is 35 s, well inside the
// hook's 45 s (settings.json), however many reads run. A read the budget cannot fit fails closed
// (inversion, 2026-12-01).
const READS_BUDGET_MS = 20_000;
let readsDeadline = 0;

/** One `gh api` read, or null when it fails or the reads' budget is spent. */
function ghRead(args) {
  readsDeadline ||= Date.now() + READS_BUDGET_MS;
  const left = Math.min(5_000, readsDeadline - Date.now());
  if (left < 500) return null;
  const r = spawnSync('gh', ['api', ...args], { encoding: 'utf8', timeout: left, maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** The GitHub reads cleanMerge needs, each returning null when it cannot read. */
export const githubReads = {
  // The branch, by its full ref: a tag named `main` would win over the bare name (red team, 2026-12-01).
  mainSha: () => {
    const out = ghRead(['repos/Laticent/lattice/git/ref/heads/main', '--jq', '.object.sha']);
    const sha = out === null ? '' : out.trim();
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  },
  commit: (sha) => {
    const out = ghRead([`repos/Laticent/lattice/commits/${sha}`, '--jq', '{sha: .sha, parents: [.parents[].sha]}']);
    try {
      return out ? JSON.parse(out) : null;
    } catch {
      return null;
    }
  },
  // A commit is on main when comparing it to main shows main ahead or identical, never behind.
  onMain: (sha, main) => {
    const out = ghRead([`repos/Laticent/lattice/compare/${main}...${sha}`, '--jq', '.status']);
    return out === null ? null : ['behind', 'identical'].includes(out.trim());
  },
  diff: (sha, main) => ghRead(['-H', 'Accept: application/vnd.github.diff', `repos/Laticent/lattice/compare/${main}...${sha}`]),
  // How many files the compare lists: GitHub lists at most 300, so a diff that size may be cut short.
  files: (sha, main) => {
    const out = ghRead([`repos/Laticent/lattice/compare/${main}...${sha}`, '--jq', '.files | length']);
    const n = out === null ? NaN : Number(out.trim());
    return Number.isInteger(n) ? n : null;
  },
  ci: (sha) => {
    const out = ghRead([`repos/Laticent/lattice/commits/${sha}/check-runs?check_name=ci&per_page=100`, '--jq', '[.check_runs[] | select(.app.slug == "github-actions")] | if any(.status != "completed") then "" else (sort_by(.started_at) | last | .conclusion // "") end']);
    return out === null ? null : out.trim();
  },
  // The files the merge brought in from main: head...now lists the commits in now that head lacks.
  // GitHub lists at most 300 files; a list that long may be cut short, so it fails closed.
  mainFiles: (head, now) => {
    const out = ghRead([`repos/Laticent/lattice/compare/${head}...${now}`, '--jq', '[.files[].filename]']);
    try {
      const files = out === null ? null : JSON.parse(out);
      return Array.isArray(files) && files.length < 300 ? files : null;
    } catch {
      return null;
    }
  },
  oneWay: (files) => neverListed(files),
};

/**
 * The files on tools/night-eligible.mjs's never-list (NEVER_PATHS, any case), with the list as it is
 * on origin/main, or null when it cannot be read (fail closed).
 */
function neverListed(files) {
  const src = spawnSync('git', ['show', 'origin/main:tools/night-eligible.mjs'], { cwd: repoRoot(), encoding: 'utf8', timeout: 5_000 });
  if (src.status !== 0 || !src.stdout) return null;
  return neverListedIn(src.stdout, files);
}

/** The files `source` (a night-eligible.mjs) puts on its never-list, or null when it cannot run. Exported for its test. */
export function neverListedIn(source, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'never-'));
  try {
    const tool = path.join(dir, 'night-eligible.mjs');
    fs.writeFileSync(tool, source);
    // The tool's path goes in the environment, not argv[1]: its own `import.meta.url === argv[1]` guard
    // would run its command line.
    const script = 'const m = await import(process.env.NEVER_TOOL); const re = m.NEVER_PATHS.map((r) => new RegExp(r.source, "i")); console.log(JSON.stringify(process.argv.slice(1).filter((f) => re.some((r) => r.test(f)))));';
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script, ...files], { encoding: 'utf8', timeout: 5_000, env: { ...process.env, NEVER_TOOL: tool } });
    const out = JSON.parse((r.stdout || '').trim() || 'null');
    return r.status === 0 && Array.isArray(out) ? out : null;
  } catch {
    return null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Does the owner's approval of `head` carry to `now`? Only when `now` is a clean merge of main into
 * the head they saw (owner, 2026-12-01, event c09dafb9-b84e-4427-bcb0-e80209be3812): `now` is a merge
 * commit whose parents are exactly `head` and a commit on main, the PR's diff against main is
 * byte-identical before and after, and CI is green on `now`. Anything else (an extra commit, a
 * resolved conflict, a merge of another branch, a two-step merge, red or pending CI, a read that
 * fails) asks again. Returns '' when it carries, or why not. PURE: `reads` is injected.
 */
export function cleanMerge(head, now, reads) {
  const main = reads.mainSha();
  if (!main) return "main's head could not be read";
  const c = reads.commit(now);
  if (!c || !Array.isArray(c.parents)) return 'its new head could not be read';
  if (c.parents.length !== 2) return 'its new head is not a merge commit';
  const mine = c.parents.filter((p) => p.startsWith(head));
  if (mine.length !== 1) return 'its new head is not a merge whose first side is the head the owner saw';
  const other = c.parents.find((p) => !p.startsWith(head));
  if (reads.onMain(other, main) !== true) return 'its new head merges a commit that is not on main';
  // GitHub's compare lists at most 300 files and may cut a larger diff short, so the two could match on
  // a prefix; a count that differs, reaches the cap or cannot be read asks again (red team, 2026-12-01).
  const nBefore = reads.files(mine[0], main);
  const nAfter = reads.files(now, main);
  if (!Number.isInteger(nBefore) || nBefore !== nAfter || nBefore >= 300) return "the PR's diff against main could not be read in full";
  const before = reads.diff(mine[0], main);
  const after = reads.diff(now, main);
  if (typeof before !== 'string' || typeof after !== 'string') return "the PR's diff against main could not be read";
  // Byte for byte, except `index <blob>..<blob>` lines: they name file versions, not the change, and
  // move whenever main touched the same file. Hunk headers stay, so a shift in line numbers asks again.
  // A binary file's index line is the only record of its bytes, so it stays (checker, 2026-12-01).
  const content = (d) => {
    const lines = d.split('\n');
    return lines.filter((l, i) => !/^index [0-9a-f]+\.\.[0-9a-f]+( \d+)?$/.test(l) || /^(Binary files |GIT binary patch)/.test(lines[i + 1] || '')).join('\n');
  };
  if (content(before) !== content(after)) return "the merge changed the PR's diff against main (a resolved conflict, or more than main)";
  if (reads.ci(now) !== 'success') return 'CI is not green on its new head';
  // Main's side of the merge: the files it brought in. One on the never-list (control plane, security,
  // export, visual) is a one-way door the owner did not see, so the approval does not carry (design v4
  // phase 1, owner's "A", event 88a9ec6d).
  const brought = typeof reads.mainFiles === 'function' ? reads.mainFiles(mine[0], now) : null;
  if (!Array.isArray(brought)) return "the files main brought in could not be read";
  const doors = typeof reads.oneWay === 'function' ? reads.oneWay(brought) : null;
  if (!Array.isArray(doors)) return 'the never-list could not be checked';
  if (doors.length) return `main brought in a one-way door (${doors.slice(0, 3).join(', ')}${doors.length > 3 ? ', …' : ''})`;
  return '';
}

/**
 * Why a merge bound to `head` must not run, or '' when the PR is still at that head or moved only by
 * a clean merge of main (`cleanMerge`). Fails closed: an unreadable head refuses. `read(pr)` returns
 * the full sha or null. `call` is the merge call's own `{ tool, sha }`. A carried approval binds the
 * merge to the head it checked: the call must pass that full sha, so GitHub refuses it if a push
 * moved the head during the reads, and auto-merge, which binds no head, never carries (red team,
 * 2026-12-01). A carry is logged on stderr (inversion, 2026-12-01). Exported for its test.
 */
export function headMoved(pr, head, read, reads = null, call = {}, log = (s) => process.stderr.write(`${s}\n`)) {
  const now = read(pr);
  if (!now) return `could not read #${pr}'s head on GitHub, so the merge cannot be bound to the head the owner saw (${head}); try again`;
  if (now.startsWith(head)) return '';
  const moved = (why) => `#${pr} moved after the owner chose it: they saw ${head}, the PR is now at ${now.slice(0, 7)} (${why}); ask about the new head (one question, built by tools/merge-question.mjs)`;
  if (!reads) return moved('no merge check was run');
  if (/enable_pr_auto_merge$/.test(call.tool || '')) return moved('auto-merge binds no head, so an approval carries only to a merge call that passes the sha');
  const why = cleanMerge(head, now, reads);
  if (why) return moved(why);
  if (call.sha !== now) return `the owner's approval of ${head} carries to #${pr}'s clean merge of main at ${now.slice(0, 7)}, but only for a merge call bound to it: pass sha "${now}"`;
  log(`owner-merge-gate: #${pr}: the approval of ${head} carried to ${now.slice(0, 7)}, a clean merge of main (same diff, CI green)`);
  return '';
}

/**
 * Run as a program, not imported by a test. Node resolves symlinks and percent-encodes the module URL,
 * so compare real paths: a temp copy under a symlinked folder (macOS /var) must still run (checker,
 * 2026-12-01: otherwise node exits 0 with nothing printed, and the call is allowed).
 */
function isMain() {
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1] || '');
  } catch {
    // Unsure means run: main() refuses what it cannot decide, where not running would allow (checker).
    return Boolean(process.argv[1]) && path.basename(process.argv[1]) === path.basename(fileURLToPath(import.meta.url));
  }
}

if (isMain()) {
  try {
    main();
  } catch (err) {
    deny(`the gate failed (${err.message}), so it refuses`);
  }
}
