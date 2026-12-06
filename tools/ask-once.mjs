/**
 * Ask the owner each question once (owner, 2026-12-01, event 59c998c3-1c5b-4d3a-b0b1-a70d5b4dd3c8:
 * "You only ask me the same question once!").
 *
 * PURE: given a session's transcript rows, finds a question this turn asks that an earlier turn
 * already asked, with no `changed:` line saying what is new. Two places ask the owner:
 *   - an AskUserQuestion dialog: the same question is the same text with the same options and
 *     descriptions, so a merge question at a new head (its description names the head) is new;
 *   - a line of the reply that ends in `?`: the same question is the same words, ignoring case,
 *     markdown and punctuation.
 * A re-ask is allowed when its facts changed, and it opens with one line saying so:
 * `changed: <what>` in the reply, or `changed:` in the dialog's question or an option's description.
 * Not a repeat: a `>` quote, a fenced block, a dialog the owner never saw (denied, dismissed or lost to
 * a restart), or a list the owner just asked for ("open items", "ask me again").
 * The hook (.claude/hooks/ask-once.mjs) reads the transcript and fails open.
 * Contract: engineering/workflow/communication.md §Questions to the owner, "Asked once".
 */

/** How many earlier assistant rows a check reads back: the questions a session asked in its life, not one turn. */
export const HISTORY = 400;

const isToolResult = (r) => Array.isArray(r?.message?.content) && r.message.content.some((c) => c?.type === 'tool_result');
/**
 * A reply starts at any message into the session that is not a tool result or a harness note
 * (`isMeta`, such as a Stop hook's feedback): a typed turn, a peer's message or a notification. A
 * desk's turns mostly start at notifications, and the owner reads every reply all the same.
 */
const startsReply = (r) => r?.type === 'user' && !isToolResult(r) && !r.isMeta;
const isTyped = (r) => startsReply(r) && (r.origin?.kind ?? 'human') === 'human';
const textOf = (r) => {
  const c = r?.message?.content;
  return typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : '';
};
/** The owner asked for the open items (CLAUDE.md: "I ask for 'open items' → post the ❓ decision card"), or to be asked again. */
const ASKED_FOR_LIST = /\b(?:open items|what'?s (?:open|pending|left)|pending items|ask me again|remind me|list (?:them|the questions|what))\b/i;

/** The same words: lower case, no markdown, no punctuation, one space between words. */
export function normalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[`*_>#~[\]()]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CHANGED = /^\s*(?:[-*>]\s*)?(?:\*\*)?changed:/im;

/** Each line of a reply that asks something: it ends in `?`, after any closing markdown. Short ones ("ok?") are not questions to the owner. */
export function questionLines(text) {
  return String(text)
    // A fenced block is code or a card, and a `>` line quotes what someone else asked.
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '')
    .split('\n')
    .filter((l) => !/^\s*>/.test(l))
    .map((l) => l.replace(/[*_`\s]+$/, ''))
    .filter((l) => l.endsWith('?'))
    // The question is the last sentence: "Budget: how many agents?" asks "how many agents".
    .map((l) => normalize(l.split(/(?<=[.!:;])\s+/).at(-1)))
    .filter((l) => l.split(' ').length >= 3);
}

/** One key per dialog question: its text, then each option's label and description, in order. */
export function dialogKeys(input) {
  return (Array.isArray(input?.questions) ? input.questions : []).map((q) => {
    const options = (Array.isArray(q?.options) ? q.options : []).map((o) => `${normalize(o?.label ?? '')} = ${normalize(o?.description ?? '')}`);
    return { key: [normalize(q?.question ?? ''), ...options].join(' | '), question: String(q?.question ?? ''), changed: [q?.question, ...(Array.isArray(q?.options) ? q.options : []).map((o) => o?.description)].some((t) => CHANGED.test(String(t ?? ''))) };
  });
}

const blocksOf = (r) => (r?.type === 'assistant' && Array.isArray(r.message?.content) ? r.message.content : []);

/** Every question the rows asked: reply lines and dialog keys. `skip` is the id of the dialog being checked, already in the transcript. */
function asked(rows, skip, all = rows) {
  const lines = new Set();
  const dialogs = new Set();
  // Only a dialog the owner answered counts as asked. One denied by a hook or dismissed comes back as an
  // error; one cut off by a restart never comes back at all (owner, 2026-12-06, Workflow 1.0: a restart
  // lost the dialog and this rule then refused to show it again).
  const answered = new Set(
    all.flatMap((r) => (isToolResult(r) ? r.message.content.filter((c) => c?.type === 'tool_result' && !c.is_error).map((c) => c.tool_use_id) : [])),
  );
  for (const r of rows) {
    // A dialog sent in the same message as the one being checked counts before it is answered: one
    // message never asks the same question twice (checker on ec889c97, finding 1).
    const sameMessage = Boolean(skip) && blocksOf(r).some((b) => b?.type === 'tool_use' && b.id === skip);
    for (const b of blocksOf(r)) {
      if (b?.type === 'text') for (const l of questionLines(b.text)) lines.add(l);
      if (b?.type === 'tool_use' && b.name === 'AskUserQuestion' && !(skip && b.id === skip) && (answered.has(b.id) || sameMessage)) for (const d of dialogKeys(b.input)) dialogs.add(d.key);
    }
  }
  return { lines, dialogs };
}

/** The rows before this reply (the last message into the session), at most HISTORY assistant rows back. */
function split(rows) {
  let start = rows.length;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (startsReply(rows[i])) {
      start = i;
      break;
    }
  }
  if (start === rows.length) start = 0;
  const before = rows.slice(0, start).filter((r) => r?.type === 'assistant').slice(-HISTORY);
  return { before, turn: rows.slice(start) };
}

/**
 * The questions in this turn's reply that an earlier turn already asked, unless the reply says
 * what changed. For the Stop hook: this turn's text is the reply the owner is about to read.
 * @returns {string[]} one line per repeat
 */
export function repeatedInReply(rows) {
  const { before, turn } = split(rows);
  const text = turn.flatMap(blocksOf).filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
  if (CHANGED.test(text)) return [];
  // The owner's latest typed message asked for the list, or to be asked again: answer it.
  const typed = rows.filter(isTyped).at(-1);
  if (typed && ASKED_FOR_LIST.test(textOf(typed))) return [];
  const { lines } = asked(before);
  return [...new Set(questionLines(text))].filter((l) => lines.has(l)).map((l) => `"${l}" was already asked`);
}

/**
 * The questions in a dialog about to open that an earlier dialog asked with the same options and
 * descriptions, unless the question or an option says what changed. For the PreToolUse hook.
 * An earlier dialog counts once the owner answered it, and a dialog sent in the same message counts
 * at once: a dialog never repeats one the owner just answered, nor one beside it.
 * `toolUseId` is this dialog's own id: the harness writes the call to the transcript before the hook runs.
 * @returns {string[]}
 */
export function repeatedInDialog(rows, input, toolUseId) {
  let history = rows.filter((r) => r?.type === 'assistant').slice(-HISTORY);
  // With no id to skip, the newest dialog in the transcript may be this one: leave it out.
  if (!toolUseId) {
    const i = history.findLastIndex((r) => blocksOf(r).some((b) => b?.type === 'tool_use' && b.name === 'AskUserQuestion'));
    if (i >= 0 && !rows.slice(rows.indexOf(history[i]) + 1).some(isToolResult)) history = history.filter((_, j) => j !== i);
  }
  const { dialogs } = asked(history, toolUseId, rows);
  return dialogKeys(input)
    .filter((d) => !d.changed && dialogs.has(d.key))
    .map((d) => `"${d.question}" was already asked with the same options`);
}
