#!/usr/bin/env node
/**
 * PreToolUse gate on merges: a PR merges when the owner said so, and only then.
 *
 * The owner's rule (2026-12-05, relayed by the command center, recorded on #3810): "I type merge #N
 * or merge N and you just merge it. ... user events are me, agent events are you." Then: "keep head
 * and negation."
 *   1. The owner approves #N by typing `merge #N` or `merge N` in the session that arms it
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
 *      A "don't" before a talk verb ("don't forget to update the docs") takes nothing back (`talkDont`;
 *      owner, 2026-12-20).
 *      A stop in an answer to a question reaches only the PRs that question or answer names, and an
 *      answer that does not open with a stop stops only a PR it names (`answerStop`; owner, 2026-12-12).
 *      A typed stop that names no PR counts only in a merge context; outside one it holds for the AI
 *      reader, as a borderline stop does (owner, 2026-12-18, event a062120f: "A: merge context + reader").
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
 * Where the words are checked (owner, 2026-12-06: "i type words not commands", then "Go ahead with option
 * A: merges go through arm-batch, which checks my \"merge #N\" words, and the text-scanning merge guard is
 * retired", event 50bf219e-598d-458e-af02-3405dc11921a):
 *   - `armDecision` is the one decision. tools/arm-batch.mjs (`--arm --word <event id>`) and
 *     tools/revert.mjs (`--arm --word <event id>`) call it, loading this file from origin/main, before
 *     they arm anything: the named event must be the owner's word for that PR (rules 1 to 6, 8) with an
 *     older head, or the owner's `afk` (rule 7) with a card that passes;
 *   - this hook runs only on GitHub's own merge tools, `merge_pull_request` and `enable_pr_auto_merge`,
 *     by name. It reads no command text: the Bash scanner that searched commands for merge-like words
 *     refused comments and commit messages that only mentioned a merge, and was retired. One rollout guard
 *     (`staleArm`) remains for checkouts that predate the word check.
 * GitHub enforces the rest on `main` for everyone, the owner included: no direct push, every change
 * through the merge queue as a squash, and only on a green `ci`. .claude/settings.json runs the gate as
 * it is on origin/main, as ONE file from an empty folder, so the gate is generated (cabina-core K2,
 * issue #4058; the owner's choice D2): tools/build-merge-gate.mjs inlines this entry, the approval core
 * (tools/cabina/core/) and its two adapters (tools/cabina/adapters/: Claude Code, the agent runtime;
 * GitHub, the git host) into .claude/hooks/owner-merge-gate.mjs, which imports nothing but Node built-ins.
 * Edit these sources, then `npm run build`; `build:check` fails on a stale gate.
 *
 * What it is for: catching an honest mistake (an agent reading a relayed or pasted word as the owner's,
 * merging a head the owner never saw, misreading "don't merge"). It does NOT hold against a hostile
 * agent: every session acts through the owner's GitHub account, so one that writes its own call to the
 * merge queue, repoints its local `origin/main` ref or writes a row into its own transcript is not
 * stopped here (red team, 2026-12-05). The owner can always merge, or revert, from GitHub itself.
 */
// GENERATED by tools/build-merge-gate.mjs from tools/cabina/gates/owner-merge-gate.mjs
// and the modules it imports: edit those, then `npm run build`. `build:check` fails when this file is stale.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// ── tools/cabina/adapters/claude-code.mjs ──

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
function armRun(command) {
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

const claudeCode = {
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
const bySubagent = (input) => Boolean(input.agent_id || input.agent_type);

/** The command of a Bash call as { command }, or null for any other tool. PURE. */
const bashCall = (input) => (input.tool_name === 'Bash' ? { command: input.tool_input?.command } : null);

/** The hook's input from stdin. Throws when it cannot be read or parsed. */
function readHookInput() {
  return JSON.parse(fs.readFileSync(0, 'utf8'));
}

/** The session's record named by the hook input, one row per line, or null when it cannot be read. */
function readRecord(input) {
  try {
    return fs.readFileSync(input.transcript_path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return null;
  }
}

/** Refuse the tool call: Claude Code's PreToolUse deny, with the reason the session reads. */
function denyCall(reason) {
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

// ── tools/cabina/adapters/github.mjs ──

/**
 * Cabina's git-host adapter for GitHub. The approval core makes no platform call; three questions come
 * through here: when a change's head was pushed, what its newest 🚦 card says, and whether a tool call
 * merges a change. Another host (GitLab, say) implements the same three. PROVISIONAL until a second
 * adapter exists: it holds only what the core calls today.
 *
 * The host interface (each throws when the host cannot say; the core then refuses):
 *   githubPushedAt(repo, pr)    when the change's current head was pushed (ms)
 *   githubNewestCard(repo, pr)  { bot, head, author, comments: [{ body, author, createdAt, updatedAt }],
 *                             files: [{ filename, previous_filename }], filesIncomplete }
 *   mergeToolCall(name, input)  { pr, repo, autoMerge } when a tool call merges a change, else null
 */

/**
 * GitHub's own merge tools, as Claude Code names the GitHub MCP server's tools (the runtime's naming, kept
 * here for now; the gate's hook runs only on these two).
 */
const MERGE_TOOLS = /^mcp__[\w-]*github__(?:merge_pull_request|enable_pr_auto_merge)$/;

/** The PR a merge tool call names, as { pr, repo, autoMerge } (`repo` null when the call names none), or null. PURE. */
function mergeToolCall(name, input) {
  if (!MERGE_TOOLS.test(name || '')) return null;
  const ti = input || {};
  return {
    pr: Number(ti.pullNumber ?? ti.pull_number ?? ti.number),
    repo: ti.owner && ti.repo ? `${ti.owner}/${ti.repo}` : null,
    autoMerge: /enable_pr_auto_merge/.test(name),
  };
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
  const r = spawnSync('gh', ['api', endpoint, '--jq', jq], { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024 * 1024 });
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

// ── tools/cabina/core/card-read.mjs ──

/**
 * The 🚦 pre-merge card's one format: the reader the merge gate needs, and the base of card-format.mjs
 * (the full reader and the layout). The merge gate inlines only this file.
 *
 * The format: inside a code fence, the heading line `🚦 Pre-merge — #<pr> <title>`, then `reply: merge
 * | hold`, then sections. A section is an upper-case name. Under it, each field is its label on its
 * own line, indented 2 spaces, with the value on the lines below, indented 4 or more spaces. The
 * confidence value reads `<LEVEL>` or `<LEVEL> · limited by: <why>`; a ceiling below VERY HIGH is three
 * fields, `ceiling why`, `ceiling takes` and `ceiling who`.
 *
 * PURE: no file, process or network access. Only the caller decides which comments to read.
 */

/** The start of a card's heading line, up to the PR number. */
const CARD_TITLE = '🚦 Pre-merge — #';

/** Whether a comment body is the 🚦 card for #pr. */
const isCardFor = (body, pr) => new RegExp(`${CARD_TITLE}${pr}\\b`).test(body || '');

/** The living relay comment's marker: a comment that STARTS with it is the session's handoff record. */
const LIVING = '<!-- relay-handoff -->';

/**
 * The newest 🚦 card for #pr among comments in posting order, or undefined. The living relay comment
 * quotes a 🚦 heading and is edited at every checkpoint, so it is never a card.
 */
function newestCardOf(comments, pr) {
  const cards = (comments || []).filter((c) => !String(c.body || '').startsWith(LIVING) && isCardFor(c.body, pr));
  return cards[cards.length - 1];
}

/** The value lines under a card label such as `confidence` or `graded by`, joined; '' when absent. */
function cardField(body, name) {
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

// ── tools/cabina/core/words.mjs ──

/**
 * Cabina approval core, part 1: what a person's words say about a merge. PURE: text in, sets out; no
 * platform, no clock, no file. Lifted unchanged from the merge gate that first ran these rules; the rules
 * and their history are in that gate's entry header.
 *
 * Exports: namedPrs (the PRs a message approves), groupApprovals (`merge all`, `ship them`, by level),
 * revocations (what a message takes back), stopClass and hasClearStop (how a stop sentence reads), bareStop and
 * mergeTalk and opensWithStop (a stop that names nothing, talk about merging, a message that opens with a stop), answerStop (what an answer to a question takes back),
 * splitAnswer (an answer's picks and its typed rest), isAfkWord and
 * isBackWord with sentencesOf (the afk window's words), MERGE_WORD, REVERT_WORD and PR_NUMBERS.
 */

/**
 * `merge #N`, `merge N`, `merge PR #N`, `merge: #N`, `merge #N, #M and N`, and the typo `merger`. A
 * PR number has three or more digits and is not part of a date (`merge 2026-12-05` names nothing). A stray
 * "#" between numbers on the same line is a typo, not the end of the list (`merge #N #M # #K`;
 * owner, 2026-12-12); a line break ends it, so a heading on the next line names nothing (checker).
 */
const PR = String.raw`#?\d{3,}(?![\d-])`;
/** A PR in a list: a stray "#" may sit before one that has its own "#" (`# #K`), never before a bare count (`# 120`). */
const LIST_PR = String.raw`(?:(?:#+[^\S\n]+)+#\d{3,}(?![\d-])|${PR})`;
/** The verbs that approve: merge (and the typo `merger`), ship, land. */
const VERB = String.raw`\b(?:merg(?:er?)?|ship|land)\b`;
/** `revert #N`: the owner's word to undo a merged PR (owner, 2026-12-06, Workflow 1.0). */
const REVERT_WORD = new RegExp(String.raw`\brevert(?:\s*:)?\s*(?:PRs?\s*)?(${LIST_PR}(?:(?:[^\S\n]*,[^\S\n]*|[^\S\n]+and[^\S\n]+|[^\S\n]*&[^\S\n]*|[^\S\n]+)${LIST_PR})*)`, 'gi');
const MERGE_WORD = new RegExp(String.raw`${VERB}(?:\s*:)?\s*(?:PRs?\s*)?(${LIST_PR}(?:(?:[^\S\n]*,[^\S\n]*|[^\S\n]+and[^\S\n]+|[^\S\n]*&[^\S\n]*|[^\S\n]+)${LIST_PR})*)`, 'gi');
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
function namedPrs(text, word = MERGE_WORD) {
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
 * `except` lists PRs carved out ("ship all except #M"). The same holds as `namedPrs` apply. PURE.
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

function groupApprovals(text) {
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
/**
 * A "don't" is talk, not a stop, only when its next word is a talk verb and its sentence never talks
 * about merging (owner, 2026-12-20: the pick "Merge-gate \"don't\" bug"): "don't forget to update the
 * docs", "don't worry about it", "tests that don't need the toast". A sentence that says "yet",
 * "today", "until" or "close it" holds too ("don't bother, I'll close it"). Every other "don't" reads as
 * before, a stop: "don't", "don't merge", "don't push it through", "don't know yet", "don't like it",
 * "don't forget: no merging until the docs are in". The list is short on purpose; a verb missing from
 * it holds.
 */
const NEGATION = /^(?:do\s*n[o']?t|don'?t|dont)$/i;
const TALK_AFTER_DONT = /^\s+(?:forget|worry|bother|mind|care|understand|need|come|stress|panic|sweat|hesitate|mean|blame|apologi[sz]e|overthink|fret|settle|give\s+me)\b/i;
/**
 * A word that makes a sentence a hold whatever verb follows its "don't": "don't bother, I'll close it",
 * "don't need it yet". Not "now", "later" or a bare "close": "don't forget to close the issue" is talk.
 */
const HOLD_IN_SENTENCE = /\b(?:yet|today|tonight|until|till|anymore|close\s+(?:it|this|that|them|the\s+pr))\b/i;
/**
 * Talk about merging: a merge verb in any form, the queue, arming, a revert, `afk`, or a PR number. A stop
 * in a message that says any of these is about a merge by its own words ("stop the merge", "hold, #N
 * broke main"), so it is never a bare stop (owner, 2026-12-18, event a062120f).
 */
const MERGE_TALK = /\b(?:merg\w*|ship(?:s|ped|ping)?|land(?:s|ed|ing)?|queue[ds]?|arm(?:s|ed|ing)?|revert\w*|afk)\b|#?\d{3,}(?![\d-])/i;
/** Whether the stop word `word`, followed by `after`, is a "don't" about something else (talk). PURE. */
const talkDont = (word, after) => {
  if (!NEGATION.test(word) || !TALK_AFTER_DONT.test(after)) return false;
  const sentence = after.split(/[.!?\n]/)[0];
  return !MERGE_TALK.test(sentence) && !HOLD_IN_SENTENCE.test(sentence);
};
/** Where the first stop word (`re`) in `s` sits, a talk "don't" left out; -1 when there is none. PURE. */
function stopAt(re, s) {
  for (const m of s.matchAll(new RegExp(re.source, 'gi'))) if (!talkDont(m[0], s.slice(m.index + m[0].length))) return m.index;
  return -1;
}
/** An opening "don't" after a lead that is not itself a stop ("please don't…", "ok, don't…"). */
const OPENS_WITH_DONT = /^\s*(?:(?:actually|ok|okay|please)[\s,!.]+)?(do\s*n[o']?t|don'?t|dont)\b/i;
/** Whether a message opens with a stop: `OPENS_WITH_STOP`, less an opening talk "don't". PURE. */
function opensWith(t) {
  if (!OPENS_WITH_STOP.test(t)) return false;
  const d = OPENS_WITH_DONT.exec(t);
  return !d || !talkDont(d[1], t.slice(d[0].length));
}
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
/** A group word: "them", "these", "those", "'em". */
const GROUP = /\b(?:them|these|those|'?em)\b/i;

function revocations(text) {
  const t = unquoted(clean(text));
  const out = { all: false, group: false, prs: new Set(), keep: new Set() };
  // An opening stop whose first clause names no PR ("stop merging, #M broke main") stops everything;
  // "stop #N" names what it stops.
  const firstClause = t.split(/[,;:.!?\n]/)[0];
  if (opensWith(t) && !GROUP.test(firstClause) && !PR_NUMBERS(firstClause).length && !namedPrs(t).size && !groupApprovals(t).length) {
    out.all = true;
    const keep = KEEP.exec(t);
    if (keep) for (const n of PR_NUMBERS(keep[1])) out.keep.add(n);
  }
  const ends = [-1, ...[...t.matchAll(SENTENCE_END)].map((m) => m.index), t.length];
  for (let i = 0; i + 1 < ends.length; i++) {
    const sentence = t.slice(ends[i] + 1, ends[i + 1]);
    const at = stopAt(STOP_WORD, sentence);
    if (at < 0) continue;
    // Only what follows the stop word: "merge #N, it does not touch the engine" stops nothing.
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
  // stop stops the PRs it names wherever they sit ("#M is not ready", "3811 - stop"), or everything
  // when it names none ("looks good. wait.", "thanks! not yet though", "I said stop", "let's hold off");
  // "skip / drop / leave / exclude #N" stops #N.
  if (!namedPrs(t).size && !groupApprovals(t).length) {
    for (let i = 0; i + 1 < ends.length; i++) {
      const sentence = t.slice(ends[i] + 1, ends[i + 1]);
      const strong = stopAt(CLEAR_STOP, sentence) >= 0;
      const nums = PR_NUMBERS(sentence);
      if (nums.length && (strong || /\b(?:skip|drop|leave|exclude|pull)\b/i.test(sentence))) {
        const keep = KEEP.exec(sentence);
        const kept = new Set(keep ? PR_NUMBERS(keep[1]) : []);
        if (STOP_ALL.test(keep ? sentence.slice(0, keep.index) : sentence)) {
          out.all = true;
          for (const n of kept) out.keep.add(n);
        } else for (const n of nums) if (!kept.has(n)) out.prs.add(n);
      } else if (strong) {
        wideStop(out, sentence);
      }
    }
  }
  readAsks(out, t, ends);
  return out;
}

/**
 * The asks in a message, after its stops are read: "I said no merges" (a plain stop of every merge), a
 * borderline stop (`stopClass`) and an unclear stop (`UNCLEAR_STOP`). Each holds only when nothing else
 * in the message stops, and neither cancels the other. Sets them on `out`, in place. PURE.
 */
function readAsks(out, t, ends) {
  // "I said no merges", "no more merging": a stop of every merge, whatever else the message says.
  for (let i = 0; i + 1 < ends.length; i++) if (NO_MERGES.test(t.slice(ends[i] + 1, ends[i + 1]))) out.all = true;
  // An unclear stop holds and is put to the owner at once, whatever else the message approves. When
  // something else in the message stops, that stop keeps its own reach and nothing is asked.
  const unclear = [];
  let unclearGroup = false;
  for (let i = 0; i + 1 < ends.length; i++) {
    const sentence = t.slice(ends[i] + 1, ends[i + 1]);
    if (!UNCLEAR_STOP.test(sentence)) continue;
    unclear.push(sentence.trim());
    if (GROUP.test(sentence)) unclearGroup = true;
  }
  // Neither kind of ask cancels the other: each one's residue check leaves both out.
  const borderline = out.borderline || [];
  if (out.borderline) keepBorderlineIfAlone(out, t, unclear);
  if (unclear.length && !stopsBeside(t, [...unclear, ...borderline])) {
    out.unclear = unclear;
    if (unclearGroup) out.group = true;
    else out.all = true;
  }
}

/**
 * An unclear stop: words that may stop a merge or may be talk, which the owner wants asked about at once
 * (owner, 2026-12-21, event 4808e17c: "we should use to the question tool to ask for immediate
 * clarification"). "I said no", "I said no to that" and "don't need it" ("#4405? don't need it", "don't need it, merge
 * 4410"). Someone else's no ("the linter said no") is talk. A message is unclear only when nothing else in it
 * stops; then the other stop keeps its own reach ("hold #N. I said no" holds #N only).
 * It holds like a stop and names its sentence in `unclear`, so the gate refuses with "ask the owner now"
 * and the command center asks the owner in a question, never the reader. PURE.
 */
const UNCLEAR_STOP = /\b(?:do\s*n[o']?t|don'?t|dont)\s+need\s+(?:it|this|that|them|these|those|'?em)(?:\s+(?:one|ones|anymore|now))?\s*(?:$|[,;:!?\n—–-])|\bi\s+said\s*:?\s+no(?:\s+to\s+(?:it|them|(?:this|that)(?:\s+one)?))?\s*(?:$|[,;:!?\n—–-])/i;
/** Whether `text` stops anything once its unclear `sentences` are taken out. PURE. */
function stopsBeside(text, sentences) {
  let rest = text;
  for (const u of sentences) rest = rest.replace(u, ' ');
  const r = revocations(rest);
  return r.all || r.group || r.prs.size > 0;
}
/** "I said no merges", "no more merging today": a plain stop of every merge. */
const NO_MERGES = /^\s*(?:(?:i\s+)?said\s*:?\s+)?no\s+(?:more\s+)?merg(?:es|ing)\b/i;

/**
 * How a clear stop in a sentence that names no PR reads: 'stop', 'talk' or 'borderline' (owner's pick A,
 * 2026-12-14, then "anything borderline gets put to me for clarification"). PURE and deterministic.
 *   - talk: every stop word in it is used as a NAME: after "called", "labeled" or "word"; before
 *     "button", "option", "label" or "key" ("the stop button"); or "say X or Y" ("say cancel or apply").
 *   - borderline: a stop word after "and/or/say" with "might/could/would/makes/or" after it ("save and
 *     cancel might make sense", "ok and stop would be good", "pr looks good and stop could be smart").
 *     Talk or a real stop, the words cannot tell: it holds like a stop, and the owner is asked.
 *   - stop: anything else. A sentence takes its strongest reading: one real stop makes it a stop.
 */
const STOP_NAMED_BEFORE = /\b(?:called|labeled|labelled|word)\s+$/i;
const STOP_NAMED_NOUN = /^\s+(?:buttons?|options?|labels?|keys?)\b/i;
const STOP_LISTED_BEFORE = /\b(?:and|or|say|says)\s+$/i;
const STOP_LISTED_AFTER = /^\s+(?:might|could|would|makes?|or)\b/i;
function stopClass(sentence) {
  const re = new RegExp(CLEAR_STOP.source, 'gi');
  let worst = 'talk';
  for (const m of sentence.matchAll(re)) {
    const before = sentence.slice(0, m.index);
    const after = sentence.slice(m.index + m[0].length);
    if (talkDont(m[0], after)) continue;
    if (STOP_NAMED_BEFORE.test(before) || STOP_NAMED_NOUN.test(after)) continue;
    if (STOP_LISTED_BEFORE.test(before) && STOP_LISTED_AFTER.test(after)) {
      // "say cancel or apply" names two choices; every other listed shape may be a real stop, so ask.
      if (/\bsays?\s+$/i.test(before) && /^\s+or\b/i.test(after)) continue;
      worst = 'borderline';
      continue;
    }
    return 'stop';
  }
  return worst;
}

/**
 * The wide read's verdict on one clear-stop sentence that names no PR: talk holds nothing; a borderline
 * stop holds like a stop (fail safe) and is named in `out.borderline` so the owner is asked.
 */
function wideStop(out, sentence) {
  const how = stopClass(sentence);
  if (how === 'talk') return;
  if (how === 'borderline') out.borderline = [...(out.borderline || []), sentence.trim()];
  if (GROUP.test(sentence)) out.group = true;
  else out.all = true;
}

/** A message is borderline only when nothing else in it stops: with those sentences out, it holds nothing. */
function keepBorderlineIfAlone(out, text, unclear = []) {
  if (stopsBeside(text, [...out.borderline, ...unclear])) delete out.borderline;
}

/** Whether a message opens with a stop (`OPENS_WITH_STOP`: "stop!", "hold on", "wait, …"), quoted text left out. PURE. */
const opensWithStop = (text) => opensWith(unquoted(clean(text)));
/** Whether a text talks about merging (MERGE_TALK), quoted text left out. PURE. */
const mergeTalk = (text) => MERGE_TALK.test(unquoted(clean(text)));

/**
 * The sentences of a bare stop, or [] (owner, 2026-12-18, event a062120f-1c6d-4772-9296-4818dddedd8b:
 * "A: merge context + reader"). A bare stop is a typed message that stops every merge (`revocations`
 * reads `all`) while it names no PR, no group, no PR to keep and nothing about merging ("stop", "hold on,
 * fix the hold gate", "looks good. wait."). It counts as a stop only in a merge context, which the
 * approval core decides from the session record; outside one, these sentences go to the AI reader.
 * A borderline message is already the reader's, so it is never bare. PURE.
 */
function bareStop(text) {
  const t = unquoted(clean(text));
  const r = revocations(text);
  if (!r.all || r.group || r.prs.size || r.keep.size || r.borderline || r.unclear || MERGE_TALK.test(t)) return [];
  const ends = [-1, ...[...t.matchAll(SENTENCE_END)].map((m) => m.index), t.length];
  const sentences = [];
  for (let i = 0; i + 1 < ends.length; i++) {
    const s = t.slice(ends[i] + 1, ends[i + 1]).trim();
    if (s && (stopAt(CLEAR_STOP, s) >= 0 || opensWith(s) || stopAt(STOP_WORD, s) >= 0)) sentences.push(s);
  }
  return sentences.length ? sentences : [t.trim()];
}

/** A clear stop anywhere in a sentence (not a bare "not" or "no", which ordinary speech is full of). */
const CLEAR_STOP = /\b(?:stop|hold|wait|pause|halt|cancel|abort|freeze|not\s+(?:yet|ready|now)|hang\s+on|scratch\s+that|nvm|never\s*mind|don'?t|do\s+not)\b/i;
/** Whether a sentence holds a clear stop word at all (`stopClass` then says how it reads). PURE. */
const hasClearStop = (sentence) => stopAt(CLEAR_STOP, String(sentence)) >= 0;

/**
 * What an answer to a question stops, as `revocations` shapes it: { all, group, prs, keep } (owner,
 * 2026-12-12, event 50f93592: "the goal is to stop only the prs i say hold. everything else have their own
 * answer ... the question too provides you all the answers i have"). Only a merge pick merges: any other
 * answer to a merge question (a merge verb and a `#N` in its text, header or options) holds that
 * question's PRs (event b1334f9d: "Yes, any non-merge answer holds"). On any question, an answer that says hold
 * (`ANSWER_HOLD` or a deferral, `ANSWER_LATER`, anywhere: "Hold for iPhone check", "Not now", "Yes, hold", "I want to check first, so not
 * yet"; or `ANSWER_NO`, "no" / "don't", when the question is about a merge) stops the PRs its question
 * names (`#N` in the question, its header or its option labels) and any it names itself, less any it
 * keeps ("hold, but merge #M"). It stops every PR when it says so ("hold everything") or when no PR is
 * in sight. Any other answer ("i don't understand", "No, drop it" to a question that is not about a
 * merge) stops only a PR it names next to a stop ("skip #N"). A group word ("don't merge them") also
 * reaches the latest merge question's PRs, as typed. `q` is the question object
 * ({ question, header, options }) or its text alone. PURE.
 */
const ANSWER_HOLD = /\b(?:stop|hold|wait|pause|halt|cancel|abort|freeze|not\s+(?:yet|ready|now|today)|hang\s+on|scratch\s+that|nvm|never\s*mind)\b/i;
/** A deferral is a hold too: "Need to see them first", "let me check first", "after I look". */
const ANSWER_LATER = /\b(?:need|want|have|got|going)\s+to\s+(?:see|check|look|review|test|try|read|verify)\b[^.!?\n]*\bfirst\b|\b(?:let\s+me|i'?ll|i\s+will|i'?d\s+like\s+to)\s+(?:see|check|look|review|test|try|read|verify)\b|\b(?:after|once|when)\s+i\s+(?:see|check|look|review|test|try|read|verify|am\s+back)\b/i;
const ANSWER_NO = /\b(?:no|nope|nah|do\s*n[o']?t|don'?t|dont)\b/i;
/** Words with a stop in them that hold nothing: "don't understand", "don't know", "no idea". */
const NOT_A_HOLD = /\b(?:do\s*n[o']?t|don'?t|dont)\s+(?:understand|know|see|get|follow|care|mind)\b|\bno\s+(?:idea|clue|problem|worries)\b/gi;
/** A hold of every PR: the stop's object is all of them ("hold everything", "stop all merges", "stop the queue"). */
const ANSWER_ALL = /\b(?:stop|hold|wait|pause|halt|cancel|freeze|abort)\s+(?:off\s+)?(?:(?:on|with|for)\s+)?(?:all|everything|anything|every\s+(?:merge|pr)|the\s+(?:whole\s+)?(?:queue|rest|others|lot|train)|merging|merges)\b|\b(?:stop|hold|wait|pause|halt|cancel|freeze|abort)\b[^.!?\n]*\b(?:them\s+all|all\s+of\s+them)\b|\b(?:don'?t|do\s+not)\s+merge\s+(?:anything|any)\b|\bno\s+more\s+(?:merges|merging)\b/i;
/** A question that asks for a merge, in any words: "Merge it?", "Good to go?", "Ready to land?", "OK to proceed?". */
const MERGE_ASK = new RegExp(String.raw`${VERB}|\b(?:go|ready|proceed|ok(?:ay)?\s+to|approve|green[- ]?light|release)\b`, 'i');
/**
 * An answer split into the options it picked and the text typed around them: { picks, rest }. A piece is
 * a pick when it is exactly one of the question's labels, or a label followed by ", " and typed text
 * ("merge #N phone layout, HIGH, hold #M"). PURE.
 */
function splitAnswer(qo, answer) {
  const labels = (qo?.options || []).map((o) => String(o?.label ?? '').trim()).filter((l) => /^(?:merge|revert)\s+#\d/i.test(l));
  const picks = [];
  const rest = [];
  for (const piece of String(answer).split(/,\s+(?=(?:merge|revert)\b)/i)) {
    const p = piece.trim();
    const label = labels.find((l) => p === l || p.startsWith(`${l}, `));
    if (!label) rest.push(piece);
    else {
      picks.push(label);
      if (p !== label) rest.push(p.slice(label.length + 2));
    }
  }
  return { picks, rest };
}
/** A sentence that asks for a merge: it opens with the verb (after "ok to", "should I"…) and ends in "?". */
const MERGE_QUESTION = /(?:^|[.!?]\s+|\n)\s*(?:(?:so|ok(?:ay)?\s+to|should\s+(?:i|we)|can\s+(?:i|we)|shall\s+(?:i|we))\s+)?(?:merg(?:e|ing)|ship|land)\b[^.!?\n]*\?/i;
function answerStop(q, answer) {
  // Only a merge pick merges, and a pick's label is a PR title, not the owner's words: hold words in it
  // ("fix the hold gate") hold nothing. Read only what is left once the pick pieces are taken out.
  const qo = typeof q === 'string' ? { question: q } : q || {};
  const split = splitAnswer(qo, answer);
  const a = unquoted(clean(split.rest.join(', ')));
  // Typed "merge #N" that approves (rule 1) is a merge answer too; with a condition or a hedge it is not.
  // A PR the answer approves is never held by it ("merge #N, hold #M" holds only #M).
  // Typed text beside a pick is the owner's own words: when it holds, defers, hedges or sets a condition
  // ("merge #N, after CI", "…, wait for the iPhone check", "…, jk"), the pick does
  // not count and the question's PRs are held (card grader, 2026-12-12).
  // A condition, a hedge or a deferral voids it whatever it names ("…, after #M"); a plain hold voids it
  // only when it names no other PR, since "merge #N, hold #M" holds #M and merges #N.
  const qualified = Boolean(a.trim()) && (HOLD_AFTER.test(a) || HEDGE_AFTER.test(a) || ANSWER_LATER.test(a) || (ANSWER_HOLD.test(a) && !PR_NUMBERS(a).length));
  const pickPrs = qualified ? [] : split.picks.map((l) => Number(/#(\d+)/.exec(l)[1]));
  const approved = new Set([...pickPrs, ...namedPrs(a), ...namedPrs(a, REVERT_WORD)]);
  const picked = approved.size > 0;
  const r = revocations(a);
  const none = { all: false, group: false, prs: new Set(), keep: new Set() };
  const said = unquoted(clean([qo.question, qo.header, ...(qo.options || []).map((o) => o?.label)].filter(Boolean).join('\n')));
  const plain = a.replace(NOT_A_HOLD, ' ');
  // Any other answer to a merge question holds its PRs (owner, 2026-12-12, event b1334f9d: "Yes, any
  // non-merge answer holds"); "None yet" holds too. A merge question offers a "merge #N" option or asks
  // for one ("Merge #K, the release setup?", "#N needs a check. Merge it?"); a side question that
  // only mentions a merge ("Dropping it after the merge breaks saving.") is not one.
  const offers = (qo.options || []).some((o) => /^\s*merge\s+#\d/i.test(String(o?.label || '')));
  const asks = MERGE_QUESTION.test(unquoted(clean(qo.question || '')));
  const mergeQuestion = (offers || asks) && /#\d{3,}(?![\d-])/.test(said);
  const holds = qualified || (mergeQuestion && !picked) || ANSWER_HOLD.test(plain) || ANSWER_LATER.test(plain) || (ANSWER_NO.test(plain) && MERGE_ASK.test(said));
  if (!holds) return { ...none, prs: new Set([...r.prs].filter((n) => !approved.has(n))) };
  const keep = KEEP.exec(a);
  const kept = new Set(keep ? PR_NUMBERS(keep[1]) : []);
  if (ANSWER_ALL.test(keep ? a.slice(0, keep.index) : a)) return { ...none, all: true, prs: r.prs, keep: new Set([...kept, ...approved]) };
  const prs = new Set([...r.prs, ...[...said.matchAll(/#(\d{3,})(?![\d-])/g)].map((m) => Number(m[1]))].filter((n) => !kept.has(n) && !approved.has(n)));
  // "don't merge them" keeps its 2026-12-05 reading: the latest merge question's PRs too (`approvals`).
  return prs.size || kept.size || approved.size || r.group ? { ...none, group: r.group, prs } : { ...none, all: true };
}

/** An afk sentence: "afk", "going afk", "i'm afk now". Typed as its own sentence, never picked. */
const AFK = /^\s*(?:(?:ok(?:ay)?|so|alright|i'?m|i\s+am|going|gonna)[\s,]+)*afk(?:\s+now)?\s*[.!…]*\s*$/i;
/** A sentence that ends afk: "back", "i'm back", "ok back". */
const BACK = /^\s*(?:(?:ok(?:ay)?|hi|hey|so)[\s,]+)*(?:i'?m\s+|im\s+|i\s+am\s+)?back\b/i;
const isAfkWord = (sentence) => AFK.test(sentence);
const isBackWord = (sentence) => BACK.test(sentence);
// A "?" stays in the sentence, so "afk?" reads as a question.
const sentencesOf = (text) => unquoted(clean(text)).split(/[.!](?=\s|$)|\n|\.{2,}|…/);

// ── tools/cabina/core/approval.mjs ──

/**
 * Cabina approval core, part 2: whether a person's words approve a merge of one change, at its current
 * head. Lifted unchanged in behavior from the merge gate that first ran these rules; the rules and their
 * history are in that gate's entry header.
 *
 * The core makes no platform call. `createApprovalCore` takes:
 *   runtime      the agent-runtime adapter (the Claude Code adapter documents its interface):
 *                who typed what and when, and which questions the session asked
 *   repo         the one repository the person's words cover
 *   ownerLogins  the accounts a 🚦 card must be posted from
 *   afkNever     path patterns afk never merges, whatever the card says
 *   afkHours     how long an `afk` holds
 * The git host is passed per call (`pushedAt`, `newestCard`; the GitHub adapter), so a test
 * runs every rule against an in-memory double. Approval kinds: a numbered word, a group word, a picked
 * option, `afk`, and `revert`; each passes the same checks (an approval with a later stop is gone; a word
 * binds to the head the person saw, and afk to the head its 🚦 card names).
 */

/**
 * How long a queued merge may still be waiting in the queue: the queue fails an entry whose checks have
 * not reported in 120 minutes, plus the wait to fill a group and to queue behind one. A bare stop within
 * it, after the arm and with no outright stop since, counts as a stop.
 */
const ARMED_HOURS = 3;

function createApprovalCore({ runtime, repo: REPO, ownerLogins, afkNever, afkHours }) {
  /**
   * Every merge question the session asked (the merge-question tool builds them: "Which PRs should merge?",
   * one option per PR reading "merge #N …", its card level in the description), oldest first, as
   * { at, prs: [{ pr, level }] }. Only questions the person really saw and answered (`answeredAsks`). PURE.
   */
  function mergeQuestions(rows) {
    const out = [];
    for (const ask of runtime.answeredAsks(rows)) {
      const prs = [];
      for (const q of ask.questions) {
        if (!/^\s*Which PRs should merge\?/i.test(String(q?.question || ''))) continue;
        for (const o of q.options || []) {
          const n = /^\s*merge\s+#(\d+)\b(?!\s+and\b)/i.exec(String(o?.label || ''));
          if (!n) continue;
          const level = /\bcard\s+(VERY HIGH|HIGH|MEDIUM|LOW)\b/i.exec(String(o.description || ''))?.[1] || /,\s*(VERY HIGH|HIGH|MEDIUM|LOW)\s*$/i.exec(String(o.label))?.[1] || '';
          prs.push({ pr: Number(n[1]), level: level.toUpperCase() });
        }
      }
      if (prs.length) out.push({ at: ask.at, prs });
    }
    return out;
  }

  /** Every text the owner gave in the session, with when: typed turns, queued messages, picked answers. PURE. */
  function ownerTexts(rows) {
    const out = [];
    for (const e of runtime.ownerEvents(rows)) {
      const { at, uuid } = e;
      if (e.kind === 'said') {
        out.push({ text: e.text, at, msgAt: at, typed: true, uuid });
        continue;
      }
      for (const [question, a] of e.answers) {
        // A pick that includes "None yet" merges nothing; only options that START with "merge #N" count
        // (the merge-question tool builds them so), never "Raise #N first, then merge #N".
        const noneYet = /\bNone yet\b/i.test(String(a));
        // A free-text answer is the owner's own words: it can stop a merge, never approve one, and it
        // answers its own question (`answerStop`; owner, 2026-12-12: "Hold for iPhone check" on a question
        // about #N had stopped the "merge #M" picked in the same round).
        const qobj = e.questions?.find((x) => x?.question === question);
        const stop = answerStop(qobj || question, a);
        out.push({ text: String(a), at: Number.NaN, msgAt: at, stopOnly: true, uuid, stop });
        if (noneYet) continue;
        // Merge picks split exactly as before; revert picks are their own entry, so a revert piece never
        // carries a merge word (card grader F2, 2026-12-06).
        const split = splitAnswer(qobj, a);
        const merges = split.rest.join(', ').split(/,\s+(?=merge\b)/i).filter((p) => /^\s*merge\s+#\d/i.test(p));
        const reverts = String(a).split(/,\s+(?=revert\b)/i).filter((p) => /^\s*revert\s+#\d/i.test(p));
        // A piece that is one of the question's labels (`splitAnswer`) is a pick: it approves the PR its label leads
        // with, and the title after it is no hedge ("later builds"). Typed text that reads "merge #N" is read
        // as typed, so "merge #N once CI is green" approves nothing (checker, 2026-12-12).
        const picks = split.picks.filter((l) => /^merge\b/i.test(l));
        const typedMerges = merges;
        if (picks.length) out.push({ text: picks.join('\n'), at: e.askedAt, msgAt: at, kind: 'merge', uuid, picks: new Set(picks.map((p) => Number(/#(\d+)/.exec(p)[1]))) });
        if (typedMerges.length) out.push({ text: typedMerges.join('\n'), at: e.askedAt, msgAt: at, kind: 'merge', uuid });
        if (reverts.length) out.push({ text: reverts.join('\n'), at: e.askedAt, msgAt: at, kind: 'revert', uuid });
      }
    }
    readBareStops(rows, out);
    return out;
  }

  /**
   * A typed stop that names no PR (`bareStop`) counts only in a merge context (owner, 2026-12-18, event
   * a062120f-1c6d-4772-9296-4818dddedd8b: "A: merge context + reader"). Outside one it goes to the AI
   * reader for borderline stop words: it holds like a borderline stop and names its sentences (`stop.borderline`), so the gate and
   * arm-batch refuse with "ask the owner" and the command center runs `borderline.mjs read`. The gate never
   * calls the model. Sets `stop` on each such typed text in `texts`, in place. PURE.
   */
  function readBareStops(rows, texts) {
    let seen = null;
    let afk = null;
    // When the owner last stopped every merge outright: an arm before it is no longer live.
    let cleared = Number.NEGATIVE_INFINITY;
    texts.forEach((o, i) => {
      if (o.typed) {
        const bare = bareStop(o.text);
        if (bare.length) {
          // The session's merge work and PR talk, read once per record and only when a bare stop needs it.
          seen ??= typeof runtime.activityTimes === 'function' ? runtime.activityTimes(rows) : null;
          const afkOn = afk !== null && !(o.msgAt - afk >= afkHours * 3_600_000);
          const armed = Boolean(seen?.arm) && armedLive(seen.arm, cleared, o.msgAt);
          if (!armed && !inMergeContext(texts, i, seen, afkOn)) o.stop = { ...revocations(o.text), borderline: bare };
        }
        for (const x of sentencesOf(o.text)) {
          if (isAfkWord(x)) afk = o.msgAt;
          else if (isBackWord(x)) afk = null;
        }
      }
      // A stop of every merge that holds outright (not one held for the reader) clears every arm before it.
      const r = o.stop || (o.typed ? revocations(o.text) : null);
      if (r?.all && !r.borderline && !r.unclear && !(o.msgAt <= cleared)) cleared = o.msgAt;
    });
  }

  /**
   * Whether the session queued a merge (`activityTimes(rows).arm`) that may still be in the queue when
   * the owner speaks at `at`: within ARMED_HOURS before it and after the owner's last outright stop of
   * every merge. The gate holds only new arms, so a bare stop then is a stop, and the command center
   * dequeues (owner, 2026-12-18, raising the card for this rule: "A: make it code"). An arm with no time counts. PURE.
   */
  function armedLive(arms, cleared, at) {
    return arms.some((t) => Number.isNaN(t) || (t > cleared && t <= at && at - t < ARMED_HOURS * 3_600_000));
  }

  /**
   * Whether the typed bare stop `texts[i]` was said in a merge context: what came just before it, since
   * the owner's previous words (typed, queued or an answer; none: the start of the record). The shape
   * measured on 59 real typed owner messages (0 false stops). A merge the session queued that may still
   * be waiting (`armedLive`, checked by the caller) makes it so too. Any one of these makes it so:
   *   - `afk` holds (said, no `back` since, within afkHours): the session merges on its own;
   *   - since the owner's previous words, the session asked a merge question or did merge work
   *     (`runtime.activityTimes(rows).merge`: a question offering or asking "merge #N", arm-batch,
   *     revert.mjs, stop-merges.mjs, `gh pr merge`, a merge tool);
   *   - the owner's previous words approve a merge (`merge #N`, `ship them`, a "merge #N" pick);
   *   - the message OPENS with a stop ("stop!", "hold on", "wait, …") and the owner's previous words or
   *     the session's turn since talk about merging or name a PR (`mergeTalk`, `activityTimes(rows).pr`).
   * A stop word further in ("fix the hold gate", a complaint with "don't" in it) needs one of the first
   * three. A time that does not parse, or a runtime that cannot say, reads as a merge context (fail closed). PURE.
   */
  function inMergeContext(texts, i, seen, afkOn) {
    const at = texts[i].msgAt;
    const from = i > 0 ? texts[i - 1].msgAt : Number.NEGATIVE_INFINITY;
    if (Number.isNaN(at) || Number.isNaN(from) || !seen) return true;
    // A row with no time counts in any window (fail closed).
    const within = (times) => times.some((t) => !(t <= from || t > at));
    if (afkOn || within(seen.merge)) return true;
    // The owner's previous words: every text of that one event (an answer gives a stop text and its picks).
    const last = [];
    for (let k = i - 1; k >= 0 && texts[k].msgAt === from; k--) last.push(texts[k]);
    if (last.some((o) => o.picks || namedPrs(o.text).size || (o.typed && groupApprovals(o.text).length))) return true;
    if (!opensWithStop(texts[i].text)) return false;
    return last.some((o) => mergeTalk(o.text)) || within(seen.pr);
  }

  /**
   * When the owner last approved `pr` (ms; NaN when the row has no time), or null when they never did. A
   * numbered word binds to when it was said; a group word (`ship them`, `merge all very high`) covers the
   * PRs of the latest merge question asked before it, bound to when that question was asked, so to the
   * heads it showed. PURE.
   */
  function approvedAt(rows, pr, kind = 'merge') {
    const times = approvals(rows, pr, kind).map((a) => a.at);
    if (!times.length) return null;
    return times.reduce((latest, at) => (Number.isNaN(latest) || at > latest ? at : latest), Number.NaN);
  }

  /**
   * Every approval of `pr` (a `merge`, or with kind 'revert' a `revert`) the owner gave and has not taken
   * back since, as [{ uuid, at }]: `uuid` is the event the words came in (a typed turn, a queued message, or
   * the answer to a question), `at` what the head is checked against (see approvedAt). PURE.
   */
  /** Whether a stop `r` reaches #pr, given the merge question asked before it (or none). PURE. */
  function stopHits(r, pr, question) {
    const inGroup = r.group && (question ? question.prs.some((x) => x.pr === pr) : true);
    return (r.all && !r.keep.has(pr)) || inGroup || r.prs.has(pr);
  }

  function approvals(rows, pr, kind = 'merge') {
    const questions = mergeQuestions(rows);
    const texts = ownerTexts(rows);
    const latestQuestion = (at) => questions.filter((x) => !(x.at > at)).at(-1);
    // The owner's latest stop that reaches this PR (ms), or -Infinity. A stop with no time stops everything.
    let stopped = Number.NEGATIVE_INFINITY;
    for (const o of texts) {
      if (!o.typed && !o.stopOnly) continue;
      if (!stopHits(o.stop || revocations(o.text), pr, latestQuestion(o.msgAt))) continue;
      if (Number.isNaN(o.msgAt)) stopped = Number.POSITIVE_INFINITY;
      else if (o.msgAt > stopped) stopped = o.msgAt;
    }
    const out = [];
    for (const o of texts) {
      if (o.stopOnly) continue;
      if (o.kind && o.kind !== kind) continue;
      if (stopped > Number.NEGATIVE_INFINITY && !(o.msgAt > stopped)) continue;
      if ((o.picks || namedPrs(o.text, kind === 'revert' ? REVERT_WORD : MERGE_WORD)).has(pr)) out.push({ uuid: o.uuid, at: o.at });
      if (!o.typed || kind === 'revert') continue;
      for (const g of groupApprovals(o.text)) {
        const q = latestQuestion(o.at);
        if (!q) continue;
        // A bare "all" / "high" answers the merge question only when nothing was asked since it.
        if (g.bare && runtime.askedBetween(rows, q.at, o.at)) continue;
        const covered = q.prs.filter((x) => (!g.levels || g.levels.includes(x.level)) && !g.except.includes(x.pr) && !g.exceptLevels.includes(x.level));
        if (g.one && covered.length !== 1) continue;
        if (covered.some((x) => x.pr === pr)) out.push({ uuid: o.uuid, at: q.at });
      }
    }
    return out;
  }

  /**
   * THE decision before a tool arms #pr (owner, 2026-12-06, event 50bf219e): '' when it may, else why not.
   * `words` are the event ids the command center names (`--word`, from `list_events` on its own session).
   *   - kind 'merge': one of `words` is a live `merge` approval of #pr (`approvals`) and #pr's head was pushed
   *     no later than it; or one of `words` is the owner's `afk` while afk holds (`afkSince`) and #pr passes
   *     afk's card and path rules (`afkRefusal`).
   *   - kind 'revert': one of `words` is a live `revert #pr`; the revert PR the tool opens is new, so no
   *     head check applies to #pr.
   * `pushedAt(repo, pr)` and `newestCard(repo, pr)` read the git host and throw when it cannot say. PURE given them.
   */
  function armDecision({ rows, repo = REPO, pr, words, kind = 'merge', pushedAt, newestCard = () => null, now = Date.now() }) {
    if (repo !== REPO) return `the owner's words cover ${REPO} only, not ${repo}`;
    if (!rows) return "this session's record could not be read, so the owner's word cannot be checked";
    const live = approvals(rows, pr, kind);
    const afkNow = kind === 'merge' ? afkEvent(rows, now) : null;
    // Every refusal names the events that would work now, so the command center never guesses an id.
    const found = [...new Set(live.map((a) => a.uuid).filter(Boolean))];
    const hint = [found.length && `the owner's events that ${kind} #${pr} now: ${found.join(', ')}`, afkNow && `the afk that holds now: ${afkNow}`]
      .filter(Boolean)
      .join('; ');
    const withHint = (why) => (hint ? `${why}; ${hint}` : why);
    if (!words?.length) return withHint(`name the owner's word: --word <event id>`);
    const known = runtime.eventIds(rows);
    const missing = words.filter((w) => !known.has(w));
    if (missing.length) return withHint(`${missing.join(', ')} is not in this session's record; pass the event id of the owner's "${kind} #${pr}" from this session`);
    const hits = live.filter((a) => words.includes(a.uuid));
    let why;
    if (hits.length) {
      if (kind === 'revert') return '';
      if (hits.every((a) => Number.isNaN(a.at))) why = `the owner's word for #${pr} has no time in this session's record, so its head cannot be checked; ask again`;
      else {
        let pushed;
        try {
          pushed = pushedAt(repo, pr);
        } catch (err) {
          return `GitHub could not say when #${pr}'s head was pushed (${err.message}), so it is not armed; try again`;
        }
        if (hits.some((a) => pushed <= a.at)) return '';
        why = `#${pr}'s head was pushed after the owner's word; ask once more about the new head`;
      }
    } else {
      why = notApproved(rows, pr, words, kind, withHint);
    }
    // A word on an old head does not block afk on a regraded new one (the regraded-head rule).
    if (afkNow && words.includes(afkNow)) {
      const afk = afkRefusal(repo, pr, rows, newestCard);
      return afk ? `afk does not cover ${afk}` : '';
    }
    return why;
  }

  /**
   * The owner's events that would arm #pr now, for arm-batch's plan: { merge: [uuid…], afk: uuid|null }.
   * The command center copies one into `--word`. PURE given `now`.
   */
  function wordsFor(rows, pr, now = Date.now()) {
    if (!rows) return { merge: [], afk: null };
    return { merge: [...new Set(approvals(rows, pr).map((a) => a.uuid).filter(Boolean))], afk: afkEvent(rows, now) };
  }

  /**
   * The sentence of the owner's latest stop on #pr when that stop was borderline (words.mjs `stopClass`),
   * or ''. A borderline stop holds like any stop; this names it so the owner is asked, not guessed at.
   */
  function borderlineHold(rows, pr) {
    return lastStop(rows, pr)?.borderline?.[0] || '';
  }

  /** The owner's latest stop that reaches #pr (`revocations`' shape), or null. PURE. */
  function lastStop(rows, pr) {
    const questions = mergeQuestions(rows);
    let last = null;
    for (const o of ownerTexts(rows)) {
      if (!o.typed && !o.stopOnly) continue;
      const r = o.stop || revocations(o.text);
      if (stopHits(r, pr, questions.filter((x) => !(x.at > o.msgAt)).at(-1))) last = r;
    }
    return last;
  }

  /**
   * Why #pr is held for the owner to clarify, or '': an unclear stop ("I said no", "don't need it") is
   * asked at once in a question (owner, 2026-12-21, event 4808e17c); a borderline one goes to the reader.
   */
  function heldFor(rows, pr) {
    const last = lastStop(rows, pr);
    if (last?.unclear?.[0]) return `held: unclear stop, ask the owner now: "${last.unclear[0]}"`;
    if (last?.borderline?.[0]) return `held: borderline stop word, ask the owner: "${last.borderline[0]}"`;
    return '';
  }

  /** Why the owner's named words do not approve #pr: a borderline hold names its sentence. */
  function notApproved(rows, pr, words, kind, withHint) {
    // A stop the owner has since overridden with a new word is no hold to ask about: name the live word.
    // A revert is held for an unclear stop too (asked at once); the borderline reader reads merges only.
    const found = !approvals(rows, pr, kind).length ? heldFor(rows, pr) : '';
    const held = kind === 'merge' || found.startsWith('held: unclear') ? found : '';
    if (held) return withHint(held);
    return withHint(`the owner's word ${words.join(', ')} does not ${kind === 'revert' ? 'revert' : 'approve'} #${pr}, or a later stop took it back`);
  }

  /** Why the owner's own word does not cover #pr at its current head, or ''. */
  function wordRefusal(rows, repo, pr, pushedAt) {
    const at = approvedAt(rows, pr);
    if (at === null) {
      const held = heldFor(rows, pr);
      if (held) return held;
      return `the owner has not said "merge #${pr}" in this session, or stopped it since`;
    }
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

  /** The first changed path afk never merges, or ''. `files` is [{ filename, previous_filename }]. PURE. */
  function afkPathReason(files) {
    for (const f of files || []) {
      for (const path of [f.filename, f.previous_filename].filter(Boolean)) {
        if (afkNever.some((re) => re.test(path))) return path;
      }
    }
    return '';
  }

  /**
   * When the owner's `afk` started (ms), or null when it is not on now. Typed words only (no relays, no
   * picks): sentences are read in order, so "afk ... back" ends it, and any stop that covers everything in
   * the same message wins. It lapses `afkHours` after it was said. PURE given `now`.
   */
  function afkEvent(rows, now) {
    return afkState(rows, now)?.uuid ?? null;
  }

  /** When the owner's `afk` started (ms), or null when it is not on now (see afkEvent). PURE given `now`. */
  function afkSince(rows, now) {
    return afkState(rows, now)?.since ?? null;
  }

  /**
   * The afk that holds now, as { since, uuid }, or null. `uuid` is the event of the row whose own sentence
   * said afk, so two rows with the same timestamp never swap (red team and checker, 2026-12-07). PURE.
   */
  function afkState(rows, now) {
    let state = null;
    for (const o of ownerTexts(rows)) {
      if (!o.typed && !o.stopOnly) continue;
      if (o.typed) {
        for (const x of sentencesOf(o.text)) {
          if (isAfkWord(x)) state = { since: o.msgAt, uuid: o.uuid };
          else if (isBackWord(x)) state = null;
        }
      }
      if ((o.stop || revocations(o.text)).all) state = null;
    }
    if (state === null || Number.isNaN(state.since) || !(now - state.since < afkHours * 3_600_000)) return null;
    return state;
  }

  /**
   * Why afk's card rule does not cover #pr, or ''. The same card rules as the merge-eligibility tool's
   * `reasons` (the gate runs alone, so it cannot import them; a workflow test holds the two to the same answers): the newest comment headed `🚦 Pre-merge — #N`, posted by the
   * owner's account and never edited, reading VERY HIGH, picking MERGE, graded by a checker, and naming the
   * PR's current head. `facts` is { bot, head, comments: [{ body, author, createdAt, updatedAt }] }. PURE.
   */
  function afkCardReason(facts, pr) {
    if (facts.bot) return `#${pr} is a bot's PR, which waits for the owner's word`;
    if (facts.author !== undefined && !ownerLogins.includes(facts.author)) return `#${pr} was opened by ${facts.author}, not the owner's account`;
    const card = newestCardOf(facts.comments, pr);
    if (!card) return `#${pr} has no 🚦 card`;
    if (!ownerLogins.includes(card.author)) return `#${pr}'s newest card was not posted by the owner's account`;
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
   * throws when the git host cannot say.
   */
  function afkRefusal(repo, pr, rows, newestCard) {
    const questions = mergeQuestions(rows);
    let stopped = false;
    for (const o of ownerTexts(rows)) {
      if (!o.typed && !o.stopOnly) continue;
      const r = o.stop || revocations(o.text);
      const q = questions.filter((x) => !(x.at > o.msgAt)).at(-1);
      // "hold them" with no merge question asked yet stops everything, as `approvals` reads it (red team, 2026-12-07).
      if (r.prs.has(pr) || (r.group && (q ? q.prs.some((x) => x.pr === pr) : true))) stopped = true;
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

  return { mergeQuestions, ownerTexts, approvedAt, approvals, armDecision, wordsFor, wordRefusal, borderlineHold, afkPathReason, afkEvent, afkSince, afkCardReason, afkRefusal };
}

// ── tools/cabina/gates/owner-merge-gate.mjs ──

/** Feybon's settings for the core: the one repository, the owner's account, and afk's window and never-list. */
export const DEFAULT_REPO = 'Laticent/feybon';
export const OWNER_LOGINS = ['saden1'];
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
  // The approval core, its adapters and the generator that writes this gate from them (cabina-core K2).
  /^tools\/(cabina\/|build-merge-gate\.mjs$)/,
  /^engineering\/(workflow|hard-rules|operating-mode|owner-profile)(\.md$|\/)/,
  /^engineering\/roles\//,
  /^CLAUDE\.md$/,
  /sanitize/i,
  // Visual surfaces and dependencies, as merge-eligible's NEVER_PATHS lists them (owner, 2026-12-06).
  /^lib\/(layouts|base|plugins|finishes|tokens|palette|typography|layout|forms|motion|shared|exemplars|samples)\//,
  /\.css$/i,
  /\.(png|jpe?g|webp|gif|svg|pdf|pptx|woff2?|ttf|otf)$/i,
  /(^|\/)package(-lock)?\.json$/i,
];

const core = createApprovalCore({ runtime: claudeCode, repo: DEFAULT_REPO, ownerLogins: OWNER_LOGINS, afkNever: AFK_NEVER, afkHours: AFK_HOURS });
export const { mergeQuestions, ownerTexts, approvedAt, approvals, armDecision, wordsFor, borderlineHold, afkPathReason, afkEvent, afkSince, afkCardReason, afkRefusal } = core;
const { wordRefusal } = core;

export { answerStop, armRun, cardField, githubNewestCard, githubPushedAt, groupApprovals, namedPrs, REVERT_WORD, revocations };

/**
 * The Bash arm check, run only for a command whose text names arm-batch.mjs or revert.mjs
 * (.claude/settings.json filters first). It reads only a command that RUNS one of the two tools with
 * `--arm`: node (any path, after `cd … &&`, `(`, env assignments, `timeout N`, `env`, `nice`, `command`,
 * `exec`, `nohup`, `time` or `sudo`, and node's own flags) then the tool, then its arguments. Text in a
 * comment, a commit message or a file is never read. Two refusals use it:
 *   - a subagent never arms (it shares the session's record, so the tools cannot tell it apart; the
 *     hook's input names it: `agent_id`), as the gate refused before (checker, 2026-12-07);
 *   - ROLLOUT GUARD: `--arm` with no `--word` is an old checkout's tool, which arms with no check of its
 *     own. Delete this half once no open branch predates the word check.
 * Returns { tool, word } for an arm run, or null. PURE. `armRun` lives in the Claude Code adapter
 * (exported below), whose record reader uses the same parse to find the merges the session queued.
 */

/** The rollout guard alone: an arm run with no `--word`. PURE. */
export function staleArm(command) {
  const run = armRun(command);
  return Boolean(run && !run.word);
}

/**
 * The gate's answer for one call: '' to let it run, or why not. `pushedAt(repo, pr)` returns when the
 * PR's current head was pushed (ms), or throws when GitHub cannot say. PURE given `pushedAt`.
 */
export function decide(input, rows, pushedAt, newestCard = () => null, now = Date.now()) {
  const bash = bashCall(input);
  if (bash) {
    const run = armRun(bash.command);
    if (!run) return '';
    if (bySubagent(input)) return "a subagent's merge never counts: a subagent never runs arm-batch or revert.mjs with --arm; arm from the session itself";
    return run.word ? '' : 'this checkout predates the word check: sync main (git pull), then run the tool again with --word <event id>';
  }
  // Only GitHub's own merge tools, by name. Otherwise a command's text is never read: it is not the
  // owner's word, and the tools check the owner's word themselves (`armDecision`) before they arm.
  const call = mergeToolCall(input.tool_name, input.tool_input);
  if (!call) return '';
  const { pr } = call;
  const repo = call.repo ?? DEFAULT_REPO;
  if (bySubagent(input)) return "a subagent's merge never counts; merge from the session itself";
  if (repo !== DEFAULT_REPO) return `the owner's words cover ${DEFAULT_REPO} only, not ${repo}`;
  if (!rows) return 'the session transcript could not be read';
  const why = wordRefusal(rows, repo, pr, pushedAt);
  if (!why) return '';
  // afk arms through the queue only: GitHub's auto-merge, never a direct merge.
  if (why.startsWith('GitHub') || afkSince(rows, now) === null) return why;
  if (!call.autoMerge) return `${why}; afk arms only through arm-batch or GitHub's auto-merge`;
  const afk = afkRefusal(repo, pr, rows, newestCard);
  return afk ? `afk does not cover: ${afk}` : '';
}

function main() {
  let input;
  try {
    input = readHookInput();
  } catch {
    return refuse('the hook could not read its input');
  }
  const rows = readRecord(input);
  const why = decide(input, rows, githubPushedAt, githubNewestCard);
  if (why) refuse(why);
}

function refuse(reason) {
  denyCall(`owner-merge-gate: ${reason} (engineering/workflow/merging.md §Merging).`);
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
