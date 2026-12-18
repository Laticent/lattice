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
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bashCall, bySubagent, claudeCode, denyCall, readHookInput, readRecord } from '../adapters/claude-code.mjs';
import { githubNewestCard, githubPushedAt, mergeToolCall } from '../adapters/github.mjs';
import { createApprovalCore } from '../core/approval.mjs';
import { cardField } from '../core/card-read.mjs';
import { answerStop, groupApprovals, namedPrs, REVERT_WORD, revocations } from '../core/words.mjs';

/** Lattice's settings for the core: the one repository, the owner's account, and afk's window and never-list. */
export const DEFAULT_REPO = 'Laticent/lattice';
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
  /^lib\/(components|base|plugins|finishes|tokens|theme|typography|layout|forms|motion|shared|exemplars|samples)\//,
  /\.css$/i,
  /\.(png|jpe?g|webp|gif|svg|pdf|pptx|woff2?|ttf|otf)$/i,
  /(^|\/)package(-lock)?\.json$/i,
];

const core = createApprovalCore({ runtime: claudeCode, repo: DEFAULT_REPO, ownerLogins: OWNER_LOGINS, afkNever: AFK_NEVER, afkHours: AFK_HOURS });
export const { mergeQuestions, ownerTexts, approvedAt, approvals, armDecision, wordsFor, borderlineHold, afkPathReason, afkEvent, afkSince, afkCardReason, afkRefusal } = core;
const { wordRefusal } = core;

export { answerStop, cardField, githubNewestCard, githubPushedAt, groupApprovals, namedPrs, REVERT_WORD, revocations };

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
 * Returns { tool, word } for an arm run, or null. PURE.
 */
export function armRun(command) {
  const WRAP = /^(?:timeout|env|nice|command|exec|nohup|time|sudo|stdbuf)$/;
  for (const part of String(command ?? '').split(/&&|\|\||[;\n|]/)) {
    const words = part.replace(/[()]/g, ' ').trim().split(/\s+/).map((w) => w.replace(/^["']|["']$/g, '')).filter(Boolean);
    let i = 0;
    for (;;) {
      if (/^\w+=/.test(words[i] || '')) i++;
      else if (WRAP.test(words[i] || '')) {
        i++;
        while (/^-/.test(words[i] || '') || /^\d+[smhd]?$/.test(words[i] || '')) i++;
      } else break;
    }
    if (!/(?:^|\/)node(?:js)?$/.test(words[i] || '')) continue;
    i++;
    while (/^-/.test(words[i] || '')) i++;
    const tool = /(?:^|\/)(arm-batch|revert)\.mjs$/.exec(words[i] || '')?.[1];
    if (!tool) continue;
    const args = words.slice(i + 1).map((w) => w.replace(/[<>].*$/, ''));
    if (args.includes('--arm')) return { tool, word: args.includes('--word') };
  }
  return null;
}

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
