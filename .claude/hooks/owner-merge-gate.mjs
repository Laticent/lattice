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
 *   2. Negation: a `merge #N` right after "don't", "do not", "not", "no" or "never", or in a sentence
 *      that ends with "?", approves nothing.
 *   3. Head: the approval binds to #N's head when the owner typed it. If the PR's head was pushed
 *      after that, the merge is refused and the session asks once more.
 *   4. Agent events never approve: a relayed message, a desk brief, a subagent report, hook output or
 *      a tool result is not the owner, and a subagent's own merge call is refused.
 * Below VERY HIGH, the session asks once whether to merge anyway or raise it; that is a workflow
 * step (engineering/workflow/merging.md §Merging), not this file's.
 *
 * Scope: `merge_pull_request` and `enable_pr_auto_merge`, and Bash commands that write to a PR's
 * `/merge` or `/auto_merge` endpoint or run `tools/arm-batch.mjs … --arm`. On Bash every PR the
 * command names must be approved, and a command whose PR it cannot read (a variable, a script) is
 * refused. .claude/settings.json runs this file as it is on origin/main, so it imports nothing but
 * Node built-ins.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * `merge #N`, `merge N`, `merge PR #N`, `merge: #N`, `merge #N, #M and N`, and the typo `merger`. A
 * PR number has three or more digits and is not part of a date (`merge 2026-12-05` names nothing).
 */
const PR = String.raw`#?\d{3,}(?![\d-])`;
const MERGE_WORD = new RegExp(String.raw`\bmerg(?:er?)?(?:\s*:)?\s*(?:PRs?\s*)?(${PR}(?:(?:\s*,\s*|\s+and\s+|\s*&\s*|\s+)${PR})*)`, 'gi');
/** A negation before the word, at most two words back in the same sentence: "don't merge", "don't ever merge". */
const NEGATED = /(?:\bdo\s*n[o']?t|\bdon'?t|\bnever|\bnot|\bno)(?:[\s,]+\w+){0,2}[\s,]*$/i;
export const DEFAULT_REPO = 'Laticent/lattice';

/** Text as typed: compatibility forms folded, invisible format marks removed, smart quotes made plain. */
const clean = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[‘’‛′ʼ]/g, "'");

/** The PRs one message approves. PURE. */
export function namedPrs(text) {
  const t = clean(text);
  const prs = new Set();
  for (const m of t.matchAll(MERGE_WORD)) {
    // The words before it in its own sentence: a negation there holds it.
    const before = t.slice(Math.max(0, m.index - 40), m.index).split(/[.!?\n]/).pop();
    if (NEGATED.test(before)) continue;
    // The sentence it sits in: up to the next . ! ? or line break. A question approves nothing.
    const end = /[.!?\n]/.exec(t.slice(m.index + m[0].length));
    if (end?.[0] === '?') continue;
    for (const n of m[1].match(/\d+/g)) prs.add(Number(n));
  }
  return prs;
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

/** The session's own AskUserQuestion calls whose input carried no answers: only a person answers those. */
function askedByUs(rows) {
  const ids = new Set();
  for (const r of rows) {
    if (r?.type !== 'assistant' || !Array.isArray(r.message?.content)) continue;
    for (const c of r.message.content) {
      if (c?.type !== 'tool_use' || c.name !== 'AskUserQuestion' || !c.id) continue;
      const a = c.input?.answers;
      if (a === undefined || a === null || (typeof a === 'object' && !Object.keys(a).length)) ids.add(c.id);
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
    if (isTyped(r)) out.push({ text: textOf(r), at });
    else if (isQueued(r)) out.push({ text: queuedText(r), at });
    else if (r?.type === 'user' && isToolResult(r) && r.toolUseResult?.answers && r.permissionDecision?.decision !== 'deny') {
      const ours = r.message.content.some((x) => x?.type === 'tool_result' && asked.has(x.tool_use_id));
      // A pick that includes "None yet" merges nothing (tools/merge-question.mjs builds that option).
      if (ours) for (const a of Object.values(r.toolUseResult.answers)) if (!/\bNone yet\b/i.test(String(a))) out.push({ text: String(a), at });
    }
  }
  return out;
}

/** When the owner last approved `pr` (ms; NaN when the row has no time), or null when they never did. PURE. */
export function approvedAt(rows, pr) {
  const hits = ownerTexts(rows).filter((o) => namedPrs(o.text).has(pr));
  if (!hits.length) return null;
  return hits.reduce((latest, o) => (Number.isNaN(latest) || o.at > latest ? o.at : latest), Number.NaN);
}

const WRITE = /(?:-X\s*|--method[\s=]*|--request[\s=]*)['"]?(?:put|post|patch)\b|(?:^|\s)(?:-[fFT]|--field|--raw-field|--input)(?:[\s=]|$)/i;
const ENDPOINT = /pulls\/(\d+)\/(?:ccr\/)?(?:auto_merge|merge)\b/g;

/** The command as the shell will run it, near enough: quotes and backslashes dropped, `%xx` decoded. */
function asRun(command) {
  const c = clean(command).replace(/["'\\]/g, '');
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
  const raw = clean(command);
  const c = asRun(command);
  const repo = /--repo\s+([\w.-]+\/[\w.-]+)/.exec(c)?.[1] || /repos\/([\w.-]+\/[\w.-]+)\/pulls\//.exec(c)?.[1] || DEFAULT_REPO;
  const prs = [];
  let unreadable = false;
  let merges = false;
  const expands = EXPANSION.test(raw.replace(/\$\{?CLAUDE_PROJECT_DIR\}?/g, ''));
  // arm-batch, however spelled: `batch` survives a glob, a quote or an expansion inside the name.
  if (/batch|arm-b/i.test(c)) {
    if (expands && /--ar|arm/i.test(c)) {
      merges = true;
      unreadable = true;
    }
    // Redirections (`2>&1`, `> out.txt`) are not arguments.
    const plain = c.replace(/\s\d*>>?&?\s*\S+/g, ' ');
    for (const m of plain.matchAll(/\S*(?:batch|arm-b)\S*\b([^|;&\n]*)/gi)) {
      if (!/--ar\W*m\b/.test(m[1])) continue;
      merges = true;
      const args = m[1].replace(/--repo\s+\S+/g, '').trim().split(/\s+/).filter(Boolean);
      const nums = args.filter((a) => /^#?\d+$/.test(a)).map((a) => Number(a.replace('#', '')));
      if (!nums.length || args.some((a) => !/^#?\d+$/.test(a) && !/^--(?:arm|json)$/.test(a))) unreadable = true;
      prs.push(...nums);
    }
  }
  if (API_CALL.test(c) && WRITE.test(c)) {
    for (const m of c.matchAll(ENDPOINT)) {
      merges = true;
      prs.push(Number(m[1]));
    }
  }
  // An expansion anywhere in a command that names a PR path or a ccr endpoint: its method, binary or
  // path is only known at run time, so the gate cannot read it (a plain git command is exempt).
  if (expands && /pul|ccr|merg/i.test(c) && !/^\s*git\s/.test(c)) {
    merges = true;
    unreadable = true;
  }
  if (!merges) return null;
  return { prs: unreadable ? [] : [...new Set(prs)], repo };
}

/**
 * The gate's answer for one call: '' to let it run, or why not. `pushedAt(repo, pr)` returns when the
 * PR's current head was pushed (ms), or throws when GitHub cannot say. PURE given `pushedAt`.
 */
export function decide(input, rows, pushedAt) {
  const ti = input.tool_input || {};
  let prs;
  let repo = DEFAULT_REPO;
  if (input.tool_name === 'Bash') {
    const m = bashMerges(ti.command);
    if (!m) return '';
    if (!m.prs.length) return 'this command merges or arms a PR the gate cannot read; name each PR as repos/<owner>/<repo>/pulls/<N>/… or run `node tools/arm-batch.mjs <N…> --arm`';
    ({ prs, repo } = m);
  } else {
    prs = [Number(ti.pullNumber ?? ti.pull_number ?? ti.number)];
    if (ti.owner && ti.repo) repo = `${ti.owner}/${ti.repo}`;
  }
  if (input.agent_id || input.agent_type) return "a subagent's merge never counts; merge from the session itself";
  if (!rows) return 'the session transcript could not be read';
  for (const pr of prs) {
    const at = approvedAt(rows, pr);
    if (at === null) return `the owner has not said "merge #${pr}" in this session`;
    if (Number.isNaN(at)) return `the owner's "merge #${pr}" has no time in the transcript, so its head cannot be checked; ask again`;
    let pushed;
    try {
      pushed = pushedAt(repo, pr);
    } catch (err) {
      return `GitHub could not say when #${pr}'s head was pushed (${err.message}), so the gate refuses; try again`;
    }
    // NaN (a time GitHub gave that does not parse) refuses too.
    if (!(pushed <= at)) return `#${pr}'s head was pushed after the owner said "merge #${pr}"; ask once more about the new head`;
  }
  return '';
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
  const why = decide(input, rows, githubPushedAt);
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
