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
 * The safe-to-undo flow (the owner's decisions, 2026-12-01: phase 1 "A", event 88a9ec6d; D1 A, D2 B,
 * D3 A, event 7f7ac51f): it replaces the old modes, which a word inside a normal sentence could switch
 * off. In the command center (a session where the owner typed `/fleet`), the session's own merge call
 * (never a subagent's) goes through on a PR that tools/merge-eligible.mjs, run as it is on
 * `origin/main`, finds eligible: its paths are on the safe-to-undo list, its card is VERY HIGH (or a
 * narrow HIGH) on its current head, it is green and not ejected. No word turns this on or off. Two
 * things hold it back: any owner word that names #N (or a merge question about #N answered without
 * it) in the last APPROVAL_HOURS holds that PR, and the merge brake holds every merge.
 *
 * The merge brake (D1 A): an open issue labeled BRAKE_LABEL on GitHub (tools/merge-brake.mjs). While
 * one exists, or cannot be read, every merge is refused, the owner's own word included. The owner's
 * whole-message `stop`, `halt` or `pause` holds every merge here at once, before the label is set; only
 * the owner's whole-message `go`, at most GO_MINUTES old, lifts it: on exactly `node tools/merge-brake.mjs
 * go` the gate itself runs the tool from origin/main with BRAKE_GATE_ENV set (`brakeGo`), and refuses any
 * other spelling and any shell write that names the label (`brakeBash`). Nothing inside a longer message
 * counts ("can we stop and think?" is no stop).
 * A new push to an armed PR turns GitHub's auto-merge off (.github/workflows/disarm-on-push.yml).
 * engineering/workflow/merging.md §Merging, "The safe-to-undo flow".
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

/**
 * The ref the gate reads main's files from, spelled in full: a tag named `origin/main` would win over
 * the bare name, and a pushed tag arrives with an ordinary fetch (red team, 2026-12-01).
 */
export const MAIN_REF = 'refs/remotes/origin/main';

const PR_LIST = String.raw`#?\d+(?:\s*(?:,|and|&)?\s*#?\d+)*`;
const MERGE_FORM = new RegExp(String.raw`^(?:squash[- ]?)?merge\s+(${PR_LIST})$`, 'i');
const ALL_FORM = new RegExp(String.raw`^all(?:\s+but\s+(${PR_LIST}))?$`, 'i');
/** The brake words, each only as the whole message (owner, 2026-12-01: a word inside a sentence never counts). */
export const STOP_FORM = /^(?:stop|halt|pause)$/i;
export const GO_FORM = /^go$/i;
/** The GitHub label whose open issue is the merge brake (tools/merge-brake.mjs reads and sets it). */
export const BRAKE_LABEL = 'merge:stop';
/** The brake's own issue (tools/merge-brake.mjs BRAKE_ISSUE, the same number), read first because its labels are current at once. */
export const BRAKE_ISSUE = 3748;
/** Set only by the gate when it runs `merge-brake.mjs go` (tools/merge-brake.mjs reads the same name). */
export const BRAKE_GATE_ENV = 'LATTICE_BRAKE_FROM_GATE';
/** An owner's `go` lifts the brake only this soon after it was typed (checker: a stale go must not lift a later stop). */
export const GO_MINUTES = 15;
/** The brake read as off: the default for a caller that is not about the brake (main() always reads it). */
export const BRAKE_OFF = Object.freeze({ on: false });
/**
 * Words that hold every approval when the owner says them since approving (holdWord). Approvals fail
 * closed anyway: any statement holds; this list also catches stops phrased as questions.
 */
const HOLD_ALL = new RegExp(
  [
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
/** A message that only holds named PRs: "hold #3612", "skip #3612 and #3650", "not #3612 yet". */
const PURE_HOLD = /^(?:(?:please|pls|ok|okay)\W+)?(?:hold|skip|not|wait\W+on)\W+#\d+(?:,\d{3})*(?:\W*(?:,|and|&)\W*#\d+(?:,\d{3})*)*(?:\W+(?:yet|for\W+now))?\W*$/i;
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
 * hold use it (a stop, "hold all", a holding word): a lookalike there still stops. Starting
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
/**
 * A row that holds its PR back ("— held: CI red", "— waits on #6"): listed, but not offered (checker,
 * 2026-12-01). Held is a status field: a field of the row, between dashes, that STARTS with the marker.
 * A title that only contains the word never holds it: "#3746 — head 0e13f4a — … CSS readers held to the
 * tokenizer" refused the owner's `merge #3746` twice (2026-12-02). Only the command center's own markers
 * count, so "hold-to-zoom gesture" or "fix blocked-thread hang" never reads as held; "held-out" is not "held".
 */
const ROW_HELD = /^(?:held(?!-)|waits? on)\b/i;
// Fields split on dashes, pipes, parentheses, commas and semicolons, so "(held: CI red)" or ", held" still
// holds the row (grader, 2026-12-02). A stray "held" after a comma in a title then refuses, which is safe:
// the owner is asked again. Only a word inside a field, as in "readers held to the tokenizer", is a title.
// Fields also split on ASCII dashes (the row parser accepts them), any dash or pipe with or without spaces,
// slashes, dots and arrows, colons and brackets; each field drops leading non-letters first, so "🔴 held",
// "**held**" or "status: held" still hold (checker, 2026-12-02). The #3746 title keeps its colon field
// "the remaining … readers held to the tokenizer", which starts with "the", so it is still offered.
const rowHeld = (rest) =>
  rest.split(/\s*[—–―‒−|·→/]\s*|\s+-{1,2}\s+|^\s*-{1,2}\s*|[(),;:[\]{}]/).some((f) => ROW_HELD.test(f.replace(/_/g, " ").trim().replace(/^[^\p{L}]+/u, "")));
const rowOf = (line) => {
  const m = ROW_START.exec(line);
  // A title may hold the word "head" too (checker). The plain form puts the head right after the PR
  // (`#N — head <sha> — title`), so that one binds; otherwise the title comes first and the LAST binds.
  const lead = m && ROW_LEAD_HEAD.exec(line.slice(m[0].length));
  const heads = [...line.matchAll(ROW_HEAD)];
  if (!m || !heads.length) return null;
  return { pr: Number(m[1] || m[2]), head: (lead || heads.at(-1))[1].toLowerCase(), held: rowHeld(line.slice(m[0].length)) };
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

/** The newest assistant row before `before` whose text holds a merge digest; -1 when none does. */
function lastDigest(rows, before) {
  for (let i = before - 1; i >= 0; i--) if (rows[i]?.type === 'assistant' && hasDigest(textOf(rows[i]))) return i;
  return -1;
}

/**
 * Did the session ask the owner anything after the digest at row `at` and before row `before`: a line
 * ending in "?" after the digest's rows, in the digest's own message or a later one, or a question
 * dialog (AskUserQuestion)? A bare "all" might answer that question, so the gate refuses. PURE.
 */
function askedSince(rows, at, before, digestText) {
  // A line ending in "?", or an ask with no "?" ("Tell me which.", "Say A or B.", "Pick one").
  const ASKS = /\b(?:tell me|let me know|reply with|say (?:a|b|yes|no|which)|pick (?:one|a|b)|choose|which one|your call)\b/i;
  // Any "?" or "？" anywhere, not only at a line's end: "**Re-run all, or just #3360?**", "…? 🙏" (red-team, #3727).
  const asks = (t) => t.split('\n').some((l) => /[?？]/.test(l) || ASKS.test(l));
  // The digest's own message: the lines before the marker and the lines after its rows (red-team, #3727).
  const lines = digestText.split('\n');
  const mark = lines.findIndex((l) => l.trim() === DIGEST_MARKER);
  if (asks(lines.slice(0, Math.max(0, mark)).join('\n')) || asks(digestRows(digestText).rest.join('\n'))) return true;
  return rows.slice(at + 1, before).some(
    (r) => r?.type === 'assistant' && (asks(textOf(r)) || (Array.isArray(r.message?.content) && r.message.content.some((c) => c?.type === 'tool_use' && c.name === 'AskUserQuestion'))),
  );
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
  if (n?.eligible === true) return { eligible: true, why: '', head: n.head || null };
  return { eligible: false, why: Array.isArray(n?.reasons) && n.reasons.length ? n.reasons.join('; ') : 'the eligibility check gave no answer' };
}

/** A message the owner typed mid-turn whose origin the harness marked as a person (never a peer). */
const isQueuedHuman = (r) => isQueuedOwner(r) && r.attachment?.origin?.kind === 'human' && !r.attachment?.fromAnotherSession && !r.fromAnotherSession;

/**
 * The owner's latest whole-message brake word in this session: 'stop', 'go' or ''. A stop counts typed
 * or queued mid-turn, and with a lookalike letter (fail closed); a go counts only typed or queued with a
 * person's origin, and only spelled exactly, since it loosens. PURE.
 */
/** The row of the owner's latest brake word when it is a go, or null. PURE. */
function goRow(rows) {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    const said = isTyped(r) ? normalize(textOf(r)) : isQueuedOwner(r) ? normalize(queuedText(r)) : '';
    if (!said) continue;
    if (STOP_FORM.test(skeleton(said).trim())) return null;
    if (GO_FORM.test(said) && (isTyped(r) || isQueuedHuman(r))) return r;
  }
  return null;
}

export function brakeWord(rows) {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    const typed = isTyped(r);
    const said = typed ? normalize(textOf(r)) : isQueuedOwner(r) ? normalize(queuedText(r)) : '';
    if (!said) continue;
    if (STOP_FORM.test(skeleton(said).trim())) return 'stop';
    if (GO_FORM.test(said) && (typed || isQueuedHuman(r))) return 'go';
  }
  return '';
}

/**
 * Is the merge brake on? The owner's latest whole-message brake word in this session decides first
 * (`stop` holds at once, before the label is set; `go` ends a stop typed here), then the label on
 * GitHub (`brake`: { on: boolean } read by main(), or null when it could not be read: fail closed).
 * Returns '' when merges may run, or why not. PURE.
 */
export function brakeBlock(rows, brake) {
  const word = brakeWord(rows);
  if (word === 'stop') return 'the owner typed a stop (stop, halt or pause) in this session, so every merge waits until they type "go"';
  if (!brake || typeof brake.on !== 'boolean') return `the merge brake (an open issue labeled ${BRAKE_LABEL}) could not be read, so no merge runs (fail closed)`;
  if (brake.on) return `the merge brake is on (an open issue labeled ${BRAKE_LABEL}); every merge waits until the owner types "go" in the command center`;
  return '';
}

/**
 * The safe-to-undo flow for one PR (see the header): in the command center, and not held by any
 * owner word that names #N or a merge question about #N answered without it, both within
 * APPROVAL_HOURS. Returns { on, reason }. No word in a sentence turns it on or off. PURE.
 */
export function flowMode(rows, pr, now = Date.now()) {
  if (!Number.isInteger(pr) || pr < 1) return { on: false, reason: 'the merge call names no PR number' };
  if (!typedCommand(rows, FLEET)) return { on: false, reason: '' };
  const named = new RegExp(`#?\\b${pr}\\b`);
  // A hold is the safe direction: one with no time counts (fail closed); a dated one lapses after a day.
  const recent = (r) => {
    const at = Date.parse(r?.timestamp);
    return !Number.isFinite(at) || now - at <= APPROVAL_HOURS * 3600_000;
  };
  const asks = askIds(rows);
  for (const r of rows) {
    if (!recent(r)) continue;
    // Any word of the owner's that names #N holds #N ("hold #N", "don't merge 3612, it is broken",
    // "why is #N red?"): the safe direction, as before (checker, 2026-12-01). A sentence never stops the
    // rest; only the brake does.
    const said = isTyped(r) ? normalize(textOf(r)) : isQueuedOwner(r) ? normalize(queuedText(r)) : '';
    if (said && named.test(numbersOf(said))) {
      return { on: false, reason: `the safe-to-undo flow: the owner wrote about #${pr} ("${said.slice(0, 40)}"), so it waits for their word` };
    }
    if (!isOwnerAnswer(r, asks) || answerApproves(r.toolUseResult).has(pr)) continue;
    const res = r.toolUseResult;
    const asked = (res.questions || []).some(
      (q) => named.test(numbersOf(q?.question)) || (q?.options || []).some((o) => named.test(numbersOf(o?.label)) || named.test(numbersOf(o?.description))),
    );
    // Free text in the answer that names the PR and does not approve it ("not 3359, it is broken") holds it too.
    if (asked || Object.values(res.answers || {}).some((v) => named.test(numbersOf(v)))) return { on: false, reason: `the safe-to-undo flow: the owner was asked about #${pr} and did not choose to merge it` };
  }
  return { on: true, reason: '' };
}


/**
 * Decide one call. Returns { allow, reason }. Pure, so the test drives it directly.
 * `check(pr, opts)` runs tools/merge-eligible.mjs: { eligible, reasons }. `brake` is the label read
 * from GitHub ({ on }) or null when unread (refuses); main() always passes the reading, and a test that
 * is not about the brake leaves it off. The brake refuses every merge first; then the owner's word decides;
 * the safe-to-undo flow can only add an allow, never undo a deny's reason.
 */
export function decide(rows, pr, check = unchecked, now = Date.now(), brake = BRAKE_OFF) {
  const stopped = brakeBlock(rows, brake);
  if (stopped) return { allow: false, reason: stopped };
  const word = decideWord(rows, pr, now);
  if (word.allow || !Number.isInteger(pr) || pr < 1) return word;
  const flow = flowMode(rows, pr, now);
  if (!flow.on) return flow.reason ? { allow: false, reason: `${word.reason}; ${flow.reason}` } : word;
  // A narrow HIGH (owner, 2026-11-30, "narrow") passes too, as it did by day before.
  const e = eligibility(check, pr, { allowHigh: true });
  // Bound to the head the check passed (red team, 2026-12-01): main() refuses the call if it moved,
  // and an arm carries it as --expect. A check that names no head is no pass (fail closed).
  if (e.eligible && e.head) return { allow: true, flow: true, head: e.head, reason: `the safe-to-undo flow: the command center's own call, and #${pr} passed tools/merge-eligible.mjs at ${e.head.slice(0, 7)}` };
  if (e.eligible) return { allow: false, reason: `${word.reason}; the safe-to-undo flow: the eligibility check named no head, so the merge cannot be bound to what it checked` };
  return { allow: false, reason: `${word.reason}; the safe-to-undo flow: #${pr} is not eligible: ${e.why}` };
}


/** The owner's word alone: `merge #N`, `all` after a digest, or an answer to the merge question. */
function decideWord(rows, pr, now = Date.now()) {
  if (!Number.isInteger(pr) || pr < 1) return { allow: false, reason: 'the merge call names no PR number' };
  const asks = askIds(rows);
  if (!rows.some((r) => isTyped(r) || isOwnerAnswer(r, asks))) return { allow: false, reason: 'no message typed by the owner in this session' };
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
  if (isBrief(said) || GO_FORM.test(said)) return null;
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
    // "all" answers the NEWEST merge digest in the session, even when other messages follow it (owner,
    // 2026-12-03, #3727 P4, event 3da19ec1: "all" was refused twice on 2026-12-02 because a status line
    // came after the digest). What keeps it safe: each PR is still bound to the head its digest row
    // showed; an owner message about the PR since the digest voids it (below); and if the session ASKED
    // anything after the digest's rows, "all" may be answering that instead, so it refuses (checker A2).
    const at = lastDigest(rows, i);
    const text = at < 0 ? '' : textOf(rows[at]);
    if (!hasDigest(text)) return { allow: false, reason: '"all" counts only as the answer to a merge digest this session posted; post the digest again' };
    if (askedSince(rows, at, i, text)) return { allow: false, reason: '"all" may answer the question the session asked after the merge digest, not the digest; post the digest again, with no question after it' };
    // The session said something about this PR after the digest ("#3755 CI red on rerun"): the digest
    // row no longer tells the whole story, so "all" does not cover it (inversion, #3727).
    // A warning names a PR by branch or title as often as by number ("oracle-ledger went red; do not
    // merge it"): any warning word after the digest is doubt, and refuses for every PR (red-team, #3727).
    const WARNS = /\b(?:red|fail(?:ed|ing|s|ure)?|broke|broken|break(?:s|ing)?|hold|holding|do not merge|don'?t merge|do not land|don'?t land|revert(?:ed)?|block(?:ed|s|ing)?|eject(?:ed)?|conflict(?:s|ed)?|regress(?:ed|ion)?|flak(?:y|e)|not ready|not safe|unsafe|leave (?:it|them|that|this) out|skip|wait on|did not pass|didn'?t pass|not pass|errored|error|timed out|timeout|not green)\b|(?:❌|🔴|⚠\uFE0F?|⛔)/iu;
    // The digest's own message too: its lines before the marker and after the rows, except held rows
    // (`#3442 — head … — CI red` under "Held:"), which speak only for their own PR (red-team, #3727).
    const dl = text.split('\n');
    const mk = dl.findIndex((l) => l.trim() === DIGEST_MARKER);
    const notes = [...dl.slice(0, Math.max(0, mk)), ...digestRows(text).rest].filter((l) => !rowOf(l));
    // Any warning note holds every PR: a note can name one PR by number and another by branch or title
    // ("#3360 is red, and so is oracle-ledger"), so scoping it to its numbers lets one through (red-team, #3727).
    const noted = notes.find((l) => WARNS.test(l));
    if (noted) return { allow: false, reason: `the merge digest itself warns ("${noted.trim().slice(0, 60)}"), so "all" may not hold; post the digest again` };
    const warned = rows.slice(at + 1, i).find((r) => r?.type === 'assistant' && WARNS.test(textOf(r)));
    if (warned) return { allow: false, reason: `the session warned after the merge digest ("${textOf(warned).trim().slice(0, 60)}"), so "all" may not hold; post the digest again` };
    const told = rows.slice(at + 1, i).some((r) => r?.type === 'assistant' && new RegExp(`#?\\b${pr}\\b`).test(numbersOf(textOf(r))));
    if (told) return { allow: false, reason: `the session wrote about #${pr} after the merge digest, so "all" does not cover it; post the digest again` };
    // The owner named this PR after the digest ("hold #N"): "all" no longer speaks for it.
    const named = rows.slice(at + 1, i).some((r) => isTyped(r) && new RegExp(`#?\\b${pr}\\b`).test(numbersOf(textOf(r))));
    if (named) return { allow: false, reason: `the owner wrote about #${pr} after the digest, so "all" does not cover it; ask again` };
    // An owner statement since the digest that holds ("hold the oracle-ledger one" names it without a
    // number): "all" after it is doubt, so the gate refuses (red-team, #3727). Words about other PRs,
    // questions and acknowledgements pass, as they do for any approval (holdWord).
    const held = rows.slice(at + 1, i).find((r) => isTyped(r) && holdWord(normalize(textOf(r)), pr)?.hold);
    if (held) return { allow: false, reason: `the owner said "${normalize(textOf(held)).slice(0, 60)}" after the merge digest, so "all" may not cover #${pr}; ask again` };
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
  if (HOLDING.test(t) || REVOKE.test(t) || HOLD_ALL.test(t)) return { allow: false, hold: true, reason: `the owner said "${said.slice(0, 60)}" since, which holds every merge; ask again` };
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

/** Words that take an approval back, beyond HOLDING and HOLD_ALL. */
const REVOKE = /\b(?:pause|cancel|abort|halt|freeze|quit|cease|kill|disable|enough|undo|revert|disarm|nope|nah|scratch|changed|reconsider|instead|hang on|look first|let me (?:look|check|think))\b/i;

/** An approval older than this lapses; the merge question asks again (checker, 2026-12-01). */
export const APPROVAL_HOURS = 24;

/** The text of a message the owner queued mid-turn. */
function queuedText(r) {
  const p = r.attachment?.prompt;
  if (typeof p === 'string') return p;
  return Array.isArray(p) ? p.filter((x) => x?.type === 'text').map((x) => x.text).join('\n') : '';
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
 * The files tools/merge-eligible.mjs imports by a relative path, which the gate copies beside its temp
 * copy of it (`eligibleCheck`, `neverListed`). A copy without one cannot load and reads every PR as
 * ineligible: #3733 was ejected from the merge queue on exactly that. Its unit test pins this list to
 * the tool's actual imports, the way ARM_BATCH_FILES is pinned.
 */
export const ELIGIBLE_HELPERS = ['queue-eject.js'];

/**
 * Run tools/merge-eligible.mjs, as it is on origin/main, for one PR; anything but a clean
 * "yes" is a no (fail closed). Its helpers (ELIGIBLE_HELPERS) are copied beside it.
 */
function eligibleCheck(pr, { allowHigh = false } = {}) {
  const root = repoRoot();
  const show = (f) => spawnSync('git', ['show', `${MAIN_REF}:tools/${f}`], { cwd: root, encoding: 'utf8', timeout: 10_000 });
  const src = show('merge-eligible.mjs');
  if (src.status !== 0 || !src.stdout) return { eligible: false, reasons: ['tools/merge-eligible.mjs is not on origin/main'] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eligible-'));
  const tool = path.join(dir, 'merge-eligible.mjs');
  for (const f of ELIGIBLE_HELPERS) {
    const h = show(f);
    if (h.status === 0 && h.stdout) fs.writeFileSync(path.join(dir, f), h.stdout);
  }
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
    if (r.status === 0 && out.eligible === true && out.pr === pr) return { eligible: true, reasons: [], head: /^[0-9a-f]{40}$/.test(out.head || '') ? out.head : null };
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
 * Run tools/arm-batch.mjs, as it is on origin/main (like eligibleCheck), with `args`. The working tree's
 * copy never runs, so an edited arm-batch cannot arm. Returns { status, stdout, stderr } or { error }.
 */
function runArmBatch(args, { timeout, env = {} }) {
  const root = repoRoot();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-'));
  try {
    for (const f of ARM_BATCH_FILES) {
      const src = spawnSync('git', ['show', `${MAIN_REF}:${f}`], { cwd: root, encoding: 'utf8', timeout: 5_000 });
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
  // GitHub decodes %xx, so decode it too (red team, 2026-12-01: `%63cr/auto%5Fmerge`).
  const plain = decodePct(c.replace(/["'\\]/g, ''));
  const names = /auto_?merge/i.test(plain) || /\/ccr\/\S*\$/.test(plain);
  if (names && WRITE.test(plain)) return { kind: 'bare', prs: [] };
  // ANSI-C quoting (`$'\x63'cr`) spells any byte; near a merge word it can only hide one (red team, 2026-12-01).
  if (ANSI_C.test(c) && /merge|ccr|auto/i.test(c) && WRITE.test(plain)) return { kind: 'bare', prs: [] };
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

/** Logins whose cards count, as tools/merge-eligible.mjs reads them (OWNER_LOGINS there). */
const CARD_LOGINS = ['saden1'];

// Every card read in one hook run shares this budget, so the reads stay inside the hook's own timeout
// (settings.json: 60 s on a merge call, 300 s on an arm of 8 PRs) however many pages or PRs there are.
// A merge call's worst case: the brake (2 × 15 s), the head (15 s), then the cards (10 s), 55 s in all.
const CARD_BUDGET_MS = 10_000;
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
 * cannot be read. As tools/merge-eligible.mjs reads it: the newest card the owner's account posted, and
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
    // The merge brake's tool and label (D1 A): anyone may stop; only the owner's `go` lifts it.
    const brakeCall = brakeBash(ti.command);
    if (brakeCall === 'refuse') return deny(`change the merge brake only with \`node tools/merge-brake.mjs stop|go|status\`, never by editing the ${BRAKE_LABEL} label directly`);
    if (brakeCall === 'go') {
      const rows = readRows(input.transcript_path);
      if (!rows) return deny('the session transcript could not be read');
      if (input.agent_id || input.agent_type) return deny("a subagent never lifts the merge brake");
      const why = brakeGo(rows);
      // The typed command is refused either way: the gate itself runs go, from origin/main, and reports.
      return deny(why || runBrakeGo());
    }
    if (brakeCall) return;
    // Most Bash calls end here, before the transcript is read.
    const kind = bashArm(ti.command).kind;
    if (kind === 'none') return;
    // Only an arm-batch run needs the owner's word; a bare arm is refused without it.
    const rows = kind === 'batch' ? readRows(input.transcript_path) : [];
    if (!rows) return deny('the session transcript could not be read');
    const verdict = decideBash(ti.command, {
      subagent: Boolean(input.agent_id || input.agent_type),
      decideOne: (pr) => {
        const r = cardBound(pr, decideWithBrake(rows, pr, eligibleCheck, Date.now(), githubBrake), githubHead, githubCard);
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
  // A subagent's merge call never counts: the owner's word is to this session.
  if (input.agent_id || input.agent_type) return deny("a subagent's merge call never counts; merge from the session itself");
  const decision = cardBound(pr, decideWithBrake(rows, pr, eligibleCheck, Date.now(), githubBrake), githubHead, githubCard);
  const { allow, reason, head } = decision;
  if (!allow) return deny(reason);
  const unbound = flowUnbound(decision, pr, input.tool_name || '', ti.sha) || cardUnbound(decision, pr, input.tool_name || '', ti.sha);
  if (unbound) return deny(unbound);
  const held = armBlock(input.tool_name || '', pr, armCheck);
  if (held) return deny(held);
  // A card-bound head was read from GitHub a moment ago: read it once (the hook's 60 s budget).
  if (head && !decision.card) {
    const moved = headMoved(pr, head, githubHead, githubReads, { tool: input.tool_name || '', sha: ti.sha });
    if (moved) deny(moved);
  }
}

/**
 * A flow merge has no owner in the loop, so GitHub itself must refuse any head but the one the eligibility
 * check passed: the call passes that head as `sha`, and GitHub merges only if the PR is still there (409
 * otherwise). Without it, a push in the seconds between the gate's read and the merge would land unchecked
 * (the live flow run on #3753, 2026-12-01). Auto-merge binds no head, so the flow never enables it. The
 * refusal, or '' when the call is bound. PURE.
 */
export function flowUnbound(decision, pr, tool, sha) {
  if (!decision?.flow) return '';
  if (/enable_pr_auto_merge$/.test(tool)) return `the safe-to-undo flow never enables auto-merge, which binds no head; merge #${pr} with sha "${decision.head}"`;
  if (sha !== decision.head) return `the safe-to-undo flow passed #${pr} at ${String(decision.head).slice(0, 7)}; the merge call must pass sha "${decision.head}" so GitHub refuses any later head`;
  return '';
}

/**
 * `decide`, reading the brake on GitHub only when the call would otherwise be allowed: a refusal never
 * needs it, so a refused call costs no GitHub read and its reason stays the one that matters. The brake
 * the transcript holds (the owner's stop) still refuses first, inside `decide`. `readBrake()` is the
 * reading ({ on } or null). PURE apart from `readBrake`.
 */
export function decideWithBrake(rows, pr, check, now, readBrake) {
  const first = decide(rows, pr, check, now, BRAKE_OFF);
  if (!first.allow) return first;
  const brake = readBrake();
  return brakeBlock(rows, brake) ? decide(rows, pr, check, now, brake) : first;
}

/**
 * The merge brake on GitHub: { on } (an issue, open or closed, labeled BRAKE_LABEL exists or not), or null when
 * it cannot be read (gh, through the proxy), which refuses every merge (fail closed).
 */
function githubBrake() {
  // The brake issue itself first: its labels are current at once, and an issue that cannot be read (deleted,
  // transferred) reads as null, which refuses every merge. Then the label on any other issue, open or closed,
  // never a pull request, and never the list's stale entry for #BRAKE_ISSUE (tools/merge-brake.mjs `braked`).
  const own = spawnSync('gh', ['api', `repos/Laticent/lattice/issues/${BRAKE_ISSUE}`, '--jq', `[.number, ([.labels[].name] | index("${BRAKE_LABEL}") != null)] | @tsv`], { encoding: 'utf8', timeout: 15_000 });
  const m = /^(\d+)\t(true|false)$/.exec((own.stdout || '').trim());
  if (own.status !== 0 || !m || Number(m[1]) !== BRAKE_ISSUE) return null;
  if (m[2] === 'true') return { on: true };
  const r = spawnSync('gh', ['api', `repos/Laticent/lattice/issues?labels=${encodeURIComponent(BRAKE_LABEL)}&state=all&per_page=100`, '--jq', `[.[] | select(.pull_request == null and .number != ${BRAKE_ISSUE})] | length`], { encoding: 'utf8', timeout: 15_000 });
  const n = (r.stdout || '').trim();
  return r.status === 0 && /^\d+$/.test(n) ? { on: Number(n) > 0 } : null;
}

/** Run `merge-brake.mjs go` as it is on origin/main, with BRAKE_GATE_ENV set; the report, as one line. */
function runBrakeGo() {
  const src = spawnSync('git', ['show', `${MAIN_REF}:tools/merge-brake.mjs`], { cwd: repoRoot(), encoding: 'utf8', timeout: 5_000 });
  if (src.status !== 0 || !src.stdout) return 'tools/merge-brake.mjs is not on origin/main, so the brake stays on';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brake-'));
  try {
    const tool = path.join(dir, 'merge-brake.mjs');
    fs.writeFileSync(tool, src.stdout);
    const r = spawnSync(process.execPath, [tool, 'go'], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, [BRAKE_GATE_ENV]: '1' } });
    // The tool's own last line: stdout on success, stderr on failure (a runtime warning there is noise).
    const last = (text) => String(text || '').trim().split('\n').filter((l) => !/^\(Use `node --trace-warnings/.test(l)).pop() || '';
    return r.status === 0 ? `done by the gate on the owner's "go": ${last(r.stdout)}` : `the gate ran the owner's "go" and it failed (exit ${r.status}): ${last(r.stderr) || last(r.stdout)}`;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** ANSI-C quoting, `$'…'`, which spells any byte (`\x3a`) past a text match. */
const ANSI_C = /\$'/;

/** Text with %xx decoded as GitHub would; text that will not decode is kept (matching it stays safe). PURE. */
function decodePct(text) {
  try {
    return decodeURIComponent(String(text).replace(/%(?![0-9a-f]{2})/gi, '%25'));
  } catch {
    return String(text);
  }
}

/** `node tools/merge-brake.mjs <verb>`, exactly, as the whole command. */
const BRAKE_TOOL = /^\s*node\s+(?:\.\/)?tools\/merge-brake\.mjs\s+(stop|go|status)\s*$/;

/**
 * A Bash call's bearing on the merge brake: 'go' (exactly the tool's go: the gate checks the owner's
 * word and runs it itself), 'stop' or 'status' (anyone may), 'refuse' (another spelling of the tool's
 * go, the gate's variable, or a write that names the label: each could lift the brake without the
 * owner), or '' (not about the brake). PURE.
 *
 * What it cannot see, stated plainly: a write that lifts the brake without naming the label (replacing
 * an issue's whole label list by number) or one hidden in a variable; until agents act on GitHub under
 * their own identity, such a breach is rule 7's, as an arm hidden in a variable is.
 */
export function brakeBash(command) {
  const raw = String(command || '');
  const m = BRAKE_TOOL.exec(raw);
  if (m) return m[1];
  // The shell drops quotes and backslashes, and GitHub decodes %xx, so match the text they leave
  // (red team, 2026-12-01: `merge":"stop`, `LATTICE_BRAKE_FROM_""GATE`, `merg%65%3Astop`).
  if (ANSI_C.test(raw) && /merge|stop|brake/i.test(raw)) return 'refuse';
  const c = decodePct(raw.replace(/["'\\]/g, ''));
  if (c.includes(BRAKE_GATE_ENV)) return 'refuse';
  if (/merge-brake/i.test(c) && /\bgo\b/i.test(c)) return 'refuse';
  // A write, a delete or a gh porcelain edit whose text names the label (any case: GitHub's labels are).
  const names = /merge\s*(?::|%3a)\s*stop/i.test(c);
  const porcelain = /\bgh\s+(?:issue|pr)\s+(?:edit|close|delete)\b|\bgh\s+label\b/i.test(c);
  if (names && (WRITE.test(c) || porcelain || /(?:-X\s*|--method[\s=]*|--request[\s=]*)['"]?delete\b/i.test(c))) return 'refuse';
  return '';
}

/**
 * May `node tools/merge-brake.mjs go` run? Only when the owner's latest whole-message brake word in this
 * session is `go`, typed (never queued by another session, never relayed). Returns '' or why not. PURE.
 */
export function brakeGo(rows, now = Date.now()) {
  // Only in the command center (red team, 2026-12-01): a "go" that meant "proceed" in a desk lifts nothing.
  if (!typedCommand(rows, FLEET)) return 'only the owner lifts the merge brake, in the command center: they type "go" as the whole message there';
  if (brakeWord(rows) === 'go') {
    const at = Date.parse(goRow(rows)?.timestamp);
    if (Number.isFinite(at) && now - at <= GO_MINUTES * 60_000 && at - now <= 5 * 60_000) return '';
    return `the owner's "go" is more than ${GO_MINUTES} minutes old, or has no time: a go lifts only the brake they are looking at; ask them to type "go" again`;
  }
  return 'only the owner lifts the merge brake: they type "go" as the whole message, in this session';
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
 * The files on tools/merge-eligible.mjs's never-list (NEVER_PATHS, any case), with the list as it is
 * on origin/main, or null when it cannot be read (fail closed).
 */
function neverListed(files) {
  const show = (f) => spawnSync('git', ['show', `${MAIN_REF}:tools/${f}`], { cwd: repoRoot(), encoding: 'utf8', timeout: 5_000 });
  const src = show('merge-eligible.mjs');
  if (src.status !== 0 || !src.stdout) return null;
  const beside = {};
  for (const f of ELIGIBLE_HELPERS) {
    const h = show(f);
    if (h.status === 0 && h.stdout) beside[f] = h.stdout;
  }
  return neverListedIn(src.stdout, files, beside);
}

/**
 * The files `source` (a merge-eligible.mjs) puts on its never-list, or null when it cannot run.
 * `beside` holds the files it imports, by name (tools/queue-eject.js since #3733). Exported for its test.
 */
export function neverListedIn(source, files, beside = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'never-'));
  try {
    const tool = path.join(dir, 'merge-eligible.mjs');
    fs.writeFileSync(tool, source);
    for (const [name, text] of Object.entries(beside)) fs.writeFileSync(path.join(dir, name), text);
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
