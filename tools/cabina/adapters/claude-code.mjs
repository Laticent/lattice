/**
 * Cabina's agent-runtime adapter for Claude Code. The approval core makes
 * no platform call: every read of "who typed what, and when" comes through this object, and every hook
 * input and output through the functions below it. Another runtime (Codex, say) implements the same
 * interface; the core's own tests run on an in-memory double, and a conformance suite for adapters comes
 * with the second one. PROVISIONAL until then: it holds only what the core calls today.
 *
 * The runtime interface, over `rows` (the session's own record, opaque to the core; null = unreadable):
 *   ownerEvents(rows)          the person's words, oldest first, each one of
 *                                { kind: 'said', text, at, uuid }       typed, or queued while a turn ran
 *                                { kind: 'answers', at, uuid, askedAt, questions, answers }
 *                                                                       answers to a question THIS session asked,
 *                                                                       `answers` as [question text, answer] pairs
 *   answeredAsks(rows)         questions this session asked that came back answered: [{ at, questions }]
 *   askedBetween(rows, a, b)   whether the session asked anything between two times (ms)
 *   activityTimes(rows)        when the session did merge work (a merge question, arm-batch, revert.mjs,
 *                              stop-merges.mjs, gh pr merge, a merge tool) and when it named a PR:
 *                              { merge: [ms…], pr: [ms…], arm: [ms…] } (arm: it queued a merge)
 *   eventIds(rows)             every event id in the record, as a Set
 *
 * What counts as the person (the rule the core relies on): only a turn the harness stamps `human`, a
 * message queued while a turn ran with no origin or a `human` one, and the answer to an AskUserQuestion
 * this session asked with no pre-filled answers. A subagent's rows (`isSidechain`), a peer's relay, hook
 * output and tool results are never the person.
 */
import fs from 'node:fs';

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

/** The questions of the session's AskUserQuestion call `id`, from its input. PURE. */
function askInput(rows, id) {
  for (const r of rows) {
    if (r?.type !== 'assistant' || !Array.isArray(r.message?.content)) continue;
    const c = r.message.content.find((x) => x?.type === 'tool_use' && x.id === id);
    if (c) return c.input?.questions || [];
  }
  return [];
}

/** Shell wrappers that run the command after them: `timeout 60 node …`, `FOO=1 nohup nice node …`. */
const WRAP = /^(?:timeout|env|nice|command|exec|nohup|time|sudo|stdbuf)$/;
/**
 * The commands a Bash call runs, one per segment (split on `&&`, `||`, `;`, `|` and line breaks), each as
 * its words with env assignments and wrappers skipped: [[word…]…]. A heredoc's body is text, not a
 * command, so it is dropped first (a script or PR body that mentions arm-batch runs nothing), unless
 * `heredocs` keeps it (the merge gate's own reading, which predates this). PURE.
 */
function commandsOf(command, { heredocs = false } = {}) {
  const raw = String(command ?? '');
  const text = heredocs ? raw : raw.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?:\n|$)/g, '\n');
  return text.split(/&&|\|\||[;\n|]/).map((part) => {
    const words = part.replace(/[()]/g, ' ').trim().split(/\s+/).map((w) => w.replace(/^["']|["']$/g, '')).filter(Boolean);
    let i = 0;
    for (;;) {
      if (/^\w+=/.test(words[i] || '')) i++;
      else if (WRAP.test(words[i] || '')) {
        i++;
        while (/^-/.test(words[i] || '') || /^\d+[smhd]?$/.test(words[i] || '')) i++;
      } else break;
    }
    return words.slice(i);
  });
}
/** The repo tool a command runs with node (`arm-batch`, `revert`, `stop-merges`…) and its args, or null. PURE. */
function nodeTool(words) {
  if (!/(?:^|\/)node(?:js)?$/.test(words[0] || '')) return null;
  let i = 1;
  while (/^-/.test(words[i] || '')) i++;
  const tool = /(?:^|\/)([\w-]+)\.mjs$/.exec(words[i] || '')?.[1];
  return tool ? { tool, args: words.slice(i + 1).map((w) => w.replace(/[<>].*$/, '')) } : null;
}
const isGhMerge = (words) => words[0] === 'gh' && words[1] === 'pr' && words[2] === 'merge';
const armsWith = (run) => Boolean(run && /^(?:arm-batch|revert)$/.test(run.tool) && run.args.includes('--arm'));

/**
 * Whether a Bash command BEGINS a segment by running arm-batch or revert.mjs with --arm, and whether it
 * names the owner's word (`--word`): { tool, word } or null. Only such a run arms; a comment, a commit
 * message or a file that mentions one is not (the merge gate's rule; it reads heredoc lines too). PURE.
 */
export function armRun(command) {
  for (const words of commandsOf(command, { heredocs: true })) {
    const run = nodeTool(words);
    if (armsWith(run)) return { tool: run.tool, word: run.args.includes('--word') };
  }
  return null;
}
/** A command that runs merge work: arm-batch, revert.mjs or stop-merges.mjs, with or without --arm, or `gh pr merge`. PURE. */
const mergeRun = (command) => commandsOf(command).some((w) => isGhMerge(w) || /^(?:arm-batch|revert|stop-merges)$/.test(nodeTool(w)?.tool || ''));
/** A command that queues a merge: arm-batch or revert.mjs with --arm, or `gh pr merge`, outside a heredoc. PURE. */
const armingRun = (command) => commandsOf(command).some((w) => isGhMerge(w) || armsWith(nodeTool(w)));
/** A question that offers or asks a merge of a PR: a "merge #N" option, "Merge #N?", "Which PRs should merge?". */
const MERGE_ASKED = /\bmerge\s+#\d{3,}|Which PRs should merge\?/i;

/** What one block of the session's row shows: merge work, and whether it names a PR (see activityTimes). PURE. */
function blockActivity(c) {
  if (c?.type === 'text') return { merge: false, pr: /#\d{3,}/.test(String(c.text)), arm: false };
  if (c?.type !== 'tool_use') return { merge: false, pr: false, arm: false };
  if (/(?:merge_pull_request|enable_pr_auto_merge)$/.test(String(c.name))) return { merge: true, pr: false, arm: true };
  if (c.name === 'Bash') {
    const cmd = String(c.input?.command || '');
    return { merge: mergeRun(cmd), pr: false, arm: armingRun(cmd) };
  }
  if (c.name !== 'AskUserQuestion') return { merge: false, pr: false, arm: false };
  const q = JSON.stringify(c.input?.questions || []);
  return { merge: MERGE_ASKED.test(q), pr: /#\d{3,}/.test(q), arm: false };
}

/** Each tool call's result in the session's own record, by call id: { error, text }. PURE. */
function toolResults(rows) {
  const out = new Map();
  for (const r of rows) {
    if (r?.type !== 'user' || r.isSidechain || !Array.isArray(r.message?.content)) continue;
    for (const x of r.message.content) {
      if (x?.type !== 'tool_result' || !x.tool_use_id) continue;
      const text = typeof x.content === 'string' ? x.content : Array.isArray(x.content) ? x.content.map((y) => y?.text ?? '').join('\n') : '';
      out.set(x.tool_use_id, { error: Boolean(x.is_error), text });
    }
  }
  return out;
}
/**
 * Whether a call that would queue a merge shows, by its result, that it queued nothing: its output names
 * no armed PR ("armed at <sha>", "is armed;") and it failed, or it is an arm-batch or revert.mjs run
 * (a gate refusal, a NOT ARMED line). Any armed line counts as queued, error or not. With no result yet (it may be running while the owner types) it
 * counts as queued (fail closed; command center, 2026-12-18: 6 of 15 real --arm runs had armed nothing). PURE.
 */
function armedNothing(c, result) {
  if (!result) return false;
  // Read the output first: a batch that armed one PR and refused another prints "armed at <sha>" and
  // still exits non-zero, which the record marks as an error (card grader, 2026-12-18).
  if (/\barmed at [0-9a-f]{7}\b|\bis armed;/.test(result.text)) return false;
  if (result.error) return true;
  return c.name === 'Bash' && !commandsOf(c.input?.command).some(isGhMerge);
}

export const claudeCode = {
  /** The person's words, oldest first (see the interface above). PURE. */
  ownerEvents(rows) {
    const asked = askedByUs(rows);
    const out = [];
    for (const r of rows) {
      if (r?.isSidechain) continue;
      const at = Date.parse(r?.timestamp);
      const uuid = r?.uuid;
      if (isTyped(r)) out.push({ kind: 'said', text: textOf(r), at, uuid });
      else if (isQueued(r)) out.push({ kind: 'said', text: queuedText(r), at, uuid });
      else if (r?.type === 'user' && isToolResult(r) && r.toolUseResult?.answers && r.permissionDecision?.decision !== 'deny') {
        const id = r.message.content.find((x) => x?.type === 'tool_result' && asked.has(x.tool_use_id))?.tool_use_id;
        if (!id) continue;
        const questions = r.toolUseResult.questions?.length ? r.toolUseResult.questions : askInput(rows, id);
        out.push({ kind: 'answers', at, uuid, askedAt: asked.get(id), questions, answers: Object.entries(r.toolUseResult.answers) });
      }
    }
    return out;
  },

  /**
   * Every question the session really asked the person: its own call with no pre-filled answers, whose
   * result came back without an error or a refusal (checker, 2026-12-05: a hidden or refused question
   * listing another PR must not set what "merge all" covers). Oldest first, as [{ at, questions }]. PURE.
   */
  answeredAsks(rows) {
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
        out.push({ at: Date.parse(r.timestamp), questions: c.input?.questions || [] });
      }
    }
    return out;
  },

  /** True when the session asked anything between two times: another question, or text ending in "?". PURE. */
  askedBetween(rows, from, to) {
    return rows.some((r) => {
      if (r?.type !== 'assistant' || r.isSidechain || !Array.isArray(r.message?.content)) return false;
      const at = Date.parse(r.timestamp);
      if (!(at > from && at < to)) return false;
      if (r.message.content.some((c) => c?.type === 'tool_use' && c.name === 'AskUserQuestion')) return true;
      return /\?\s*$/.test(textOf(r));
    });
  },

  /**
   * When the session did merge work and when it named a PR, from its own rows (not a subagent's), as
   * { merge: [ms…], pr: [ms…] }; a row with no time is NaN, which the core counts in any window.
   *   merge  it asked a question that offers or asks "merge #N", ran arm-batch, revert.mjs,
   *          stop-merges.mjs or `gh pr merge`, or called a GitHub merge tool. Its prose does not count:
   *          a command center names PRs all day.
   *   pr     its words or a question named a PR (#N).
   *   arm    it queued a merge: arm-batch or revert.mjs with --arm, `gh pr merge`, a GitHub merge tool,
   *          unless its result shows it queued nothing (`armedNothing`: an error, a refusal, NOT ARMED).
   * One pass over the record. PURE.
   */
  activityTimes(rows) {
    const merge = [];
    const pr = [];
    const arm = [];
    const results = toolResults(rows);
    for (const r of rows) {
      if (r?.type !== 'assistant' || r.isSidechain || !Array.isArray(r.message?.content)) continue;
      const at = Date.parse(r.timestamp);
      const seen = r.message.content.map(blockActivity);
      if (seen.some((x) => x.merge)) merge.push(at);
      if (seen.some((x) => x.pr)) pr.push(at);
      if (r.message.content.some((c, k) => seen[k].arm && !armedNothing(c, results.get(c.id)))) arm.push(at);
    }
    return { merge, pr, arm };
  },

  /** Every event id in the record. PURE. */
  eventIds(rows) {
    return new Set(rows.map((r) => r?.uuid).filter(Boolean));
  },
};

/** A hook call made by a subagent (its input names one): a subagent's merge never counts. PURE. */
export const bySubagent = (input) => Boolean(input.agent_id || input.agent_type);

/** The command of a Bash call as { command }, or null for any other tool. PURE. */
export const bashCall = (input) => (input.tool_name === 'Bash' ? { command: input.tool_input?.command } : null);

/** The hook's input from stdin. Throws when it cannot be read or parsed. */
export function readHookInput() {
  return JSON.parse(fs.readFileSync(0, 'utf8'));
}

/** The session's record named by the hook input, one row per line, or null when it cannot be read. */
export function readRecord(input) {
  try {
    return fs.readFileSync(input.transcript_path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return null;
  }
}

/** Refuse the tool call: Claude Code's PreToolUse deny, with the reason the session reads. */
export function denyCall(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
}
