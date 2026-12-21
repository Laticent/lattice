#!/usr/bin/env node
/**
 * Build the command center's merge question. Each option reads "merge #N …" (or "merge #A and #B"
 * for both PRs of a question), so the owner's word rules (.claude/hooks/owner-merge-gate.mjs, used by
 * tools/arm-batch.mjs) read a pick
 * as the owner's `merge #N`. Before it builds, it runs the gate's own parser (`namedPrs`) on every
 * option, every single choice and the all-chosen multi-select join, and refuses to build if any
 * would approve anything other than exactly its PRs. A label borrows a title word only if that check
 * still passes with it (labelWords), so a word the gate reads as a hold or a condition ("before", "wait")
 * is left out rather than refusing the question; the gate's parser decides, and is never restated here.
 *
 * Every question ends with the neutral option "None yet" (MERGE_NONE), which approves nothing:
 * AskUserQuestion needs at least two options (#3657's P2 follow-up).
 *
 * One question per PR per head (owner, 2026-11-29: "why are you asking me again? this is a workflow
 * jank!"). The CLI keeps a ledger of every PR, head and card level it built a question for, and
 * leaves out a PR it already asked about at the same head and level; it asks again only when the
 * head or the level changed, or when a question was built but never answered (owner, 2026-12-06,
 * Workflow 1.0: a dialog lost to a restart then blocked the PR for good). A built question is pending
 * until `--answered <N…>` marks it; a pending entry stops blocking after PENDING_MS. With nothing new
 * to ask it exits 1. A PR may carry `"reask": "owner-tested"` or `"raise-failed"` to be asked ONCE more at
 * the same head and level (REASK); after that it waits for the owner's typed `merge #N`.
 *
 * It also refuses a PR whose CURRENT head the merge queue already ejected (owner, 2026-11-29, #3656): a
 * head that failed in the queue fails again, and each failure re-tests every entry behind it. The match is
 * `ejectedReason` in tools/queue-eject.js (re-exported by tools/merge-eligible.mjs), which says what it
 * matches on and why; the CLI reads GitHub
 * with GITHUB_TOKEN before it builds anything, and a read that fails refuses (exit 3).
 *
 * Usage: node tools/merge-question.mjs [--ledger <file>] [--dry-run] '<json>'   (or the JSON on stdin)
 *        node tools/merge-question.mjs [--ledger <file>] [--dry-run] --answered <N…>   (after the owner answers)
 *   input:  [{ "number": 3628, "head": "04e58ca", "title": "vault fix", "level": "VERY HIGH", "reask"?: "owner-tested"|"raise-failed" }, …]
 *   output: the `questions` array for one AskUserQuestion call, as JSON; a line on stderr for each
 *           PR left out because it was already asked.
 *   --ledger defaults to .scratch/merge-asked.json (the command center's own sandbox); --dry-run
 *   builds without recording.
 *   exit 0 built · 1 refused, or nothing new to ask (the reason prints) · 2 bad input · 3 GitHub could not be read.
 * A side question that asks about merging #N never goes in the same AskUserQuestion call as #N's
 * merge question: its non-merge answer holds #N at the same moment the pick approves it, and the pick is
 * lost (owner, 2026-12-18). Ask it in an earlier round when its answer could change the merge;
 * otherwise word it without "merge" (then only a hold or a deferral in its answer holds #N).
 * Contract: engineering/workflow/merging.md §Merging.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { namedPrs } from '../.claude/hooks/owner-merge-gate.mjs';
import { ejectedReason, gh, proxyRerun, queueFacts } from './merge-eligible.mjs';

// The words that hold or stop a PR in the owner's own language (tools/relay-word.js, CommonJS).
const { HOLD_WORDS } = createRequire(import.meta.url)('./relay-word.js');

/** The question text, and the option that merges nothing. */
export const MERGE_QUESTION = 'Which PRs should merge?';
export const MERGE_NONE = 'None yet';

/** AskUserQuestion takes at most 4 options per question and 4 questions per call. */
const MAX_OPTIONS = 4;
const MAX_QUESTIONS = 4;
const MAX_WORDS = 3;
const MAX_WORD = 20;

/**
 * Words that say nothing in a label. A negation ("not", "no", "never", "don't") is not filler: it is in
 * HOLD_WORDS, so it ends the label rather than vanishing ("do not lazy-load" must not read "lazy-load").
 */
const FILLER = /^(?:merge|merger|do|does|did|to|the|a|an|and|or|of|is|be)$/i;

/** The words of a PR title a label may use, in order: filler, bare numbers and stray marks taken out. */
function titleWords(title) {
  return String(title || '')
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[^\p{L}\p{N}\s.'-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !FILLER.test(w) && !/^\d+$/.test(w))
    .map((w) => w.slice(0, MAX_WORD));
}

const LEVELS = /^(VERY HIGH|HIGH|MEDIUM|LOW)$/i;
const levelOf = (l) => (LEVELS.test(String(l || '').trim()) ? String(l).trim().toUpperCase() : '');

function labelFor(pr, words) {
  const level = levelOf(pr.level);
  return `merge #${pr.number}${words.length ? ` ${words.join(' ')}` : ''}${level ? `, ${level}` : ''}`;
}

/**
 * The answers the owner can give one question: each option alone, every merge option at once, and
 * every option at once ("None yet" with the rest).
 */
function answersOf(q) {
  const labels = q.options.map((o) => o.label);
  const merges = labels.filter((l) => l !== MERGE_NONE);
  return [...labels.map((l) => [l, [l]]), ...(merges.length > 1 ? [[merges.join(', '), merges]] : []), ...(labels.length > merges.length && labels.length > 1 ? [[labels.join(', '), labels]] : [])];
}

/** Check one question with the gate's parser; returns the first problem, or ''. Exported for its test. */
export function verify(q, prsByLabel) {
  for (const [answer, chosen] of answersOf(q)) {
    // A pick with "None yet" in it is still read by the gate; the asker treats it as merging nothing.
    const got = chosen.includes(MERGE_NONE) ? [] : [...namedPrs(answer)].sort();
    // "None yet" anywhere in a pick merges nothing; otherwise the union of the chosen PRs.
    const want = chosen.includes(MERGE_NONE) ? [] : [...new Set(chosen.flatMap((l) => prsByLabel.get(l)))].sort();
    if (got.join() !== want.join()) return `the gate would read "${answer}" as approving [${got.join(', ')}], not [${want.join(', ')}]`;
  }
  return '';
}

/** One question for up to two PRs: an option each, "merge #A and #B" for both, then "None yet". */
function buildQuestion(chunk, question, words) {
  const prsByLabel = new Map();
  const options = chunk.map((pr) => {
    const label = labelFor(pr, words.get(pr.number) || []);
    prsByLabel.set(label, [pr.number]);
    // The head the owner is shown: the merge gate refuses a merge if the PR is pushed after the pick.
    const head = /^[0-9a-f]{7,40}$/i.test(String(pr.head || '')) ? ` · head ${String(pr.head).slice(0, 7).toLowerCase()}` : '';
    return { label, description: `#${pr.number}${head}${levelOf(pr.level) ? ` · card ${levelOf(pr.level)}` : ''}` };
  });
  if (chunk.length > 1 && chunk.length < MAX_OPTIONS - 1) {
    const label = `merge ${chunk.map((p) => `#${p.number}`).join(' and ')}`;
    prsByLabel.set(label, chunk.map((p) => p.number));
    options.push({ label, description: chunk.map((p) => `#${p.number}`).join(' ') });
  }
  // Neutral, and free of every holding word in its label, so no label carries one by accident.
  options.push({ label: MERGE_NONE, description: chunk.length > 1 ? 'Leave them open for now.' : `Leave #${chunk[0].number} open for now.` });
  prsByLabel.set(MERGE_NONE, []);
  return { q: { question, header: 'Merge', multiSelect: true, options }, prsByLabel };
}

/**
 * The title words each label keeps: the title's leading words, up to MAX_WORDS, ending at the first word
 * that holds or stops in the owner's language (HOLD_WORDS) or that the gate would not read as approving
 * every answer the question allows (verify). Ending there, not skipping the word, keeps a label from
 * saying the opposite of its title ("stop all merges" must not become "merge #N all merges"); a title
 * that opens with a hold word gets the bare `merge #N, LEVEL`. The gate's parser decides, unchanged.
 */
function labelWords(chunk, question) {
  const words = new Map(chunk.map((pr) => [pr.number, []]));
  const open = new Map(chunk.map((pr) => [pr.number, titleWords(pr.title)]));
  for (let k = 0; k < MAX_WORDS; k++) {
    for (const pr of chunk) {
      const rest = open.get(pr.number);
      const word = rest[k];
      if (!word) continue;
      const kept = words.get(pr.number);
      kept.push(word);
      const { q, prsByLabel } = buildQuestion(chunk, question, words);
      if (HOLD_WORDS.test(word) || verify(q, prsByLabel)) {
        kept.pop();
        open.set(pr.number, []);
      }
    }
  }
  return words;
}

/**
 * Build the questions for one AskUserQuestion call. Returns { questions } or { error }.
 * Each question holds at most two PRs and ends with "None yet"; one with two PRs also has
 * `merge #A and #B`, so both are one tap. More than two PRs split into several questions, at most
 * four: 8 PRs per call. (Three PRs per question would leave no room for the both-PRs option.)
 */
export function mergeQuestion(prs) {
  if (!Array.isArray(prs) || !prs.length) return { error: 'no PRs to ask about' };
  const bad = prs.find((p) => !Number.isInteger(p?.number) || p.number < 1);
  if (bad) return { error: `a PR has no number: ${JSON.stringify(bad)}` };
  if (new Set(prs.map((p) => p.number)).size !== prs.length) return { error: 'a PR is listed twice' };
  const odd = prs.find((p) => p.level != null && p.level !== '' && !LEVELS.test(String(p.level).trim()));
  if (odd) return { error: `#${odd.number} has the card level "${odd.level}"; use VERY HIGH, HIGH, MEDIUM or LOW` };
  // As few questions as fit: two PRs, "merge #A and #B" and "None yet" each.
  const n = Math.ceil(prs.length / (MAX_OPTIONS - 2));
  if (n > MAX_QUESTIONS) return { error: `${prs.length} PRs are more than one call can ask; ask about the oldest first, the rest after` };
  const chunks = Array.from({ length: n }, (_, i) => prs.slice(Math.round((i * prs.length) / n), Math.round(((i + 1) * prs.length) / n)));
  const questions = [];
  for (const [i, chunk] of chunks.entries()) {
    const title = chunks.length > 1 ? `${MERGE_QUESTION} (${i + 1} of ${chunks.length})` : MERGE_QUESTION;
    const built = buildQuestion(chunk, title, labelWords(chunk, title));
    const problem = verify(built.q, built.prsByLabel);
    if (problem) return { error: `refused to build: ${problem}` };
    questions.push(built.q);
  }
  return { questions };
}

const HEAD = /^[0-9a-f]{7,40}$/i;
const keyOf = (pr) => `#${pr.number}@${String(pr.head).slice(0, 7).toLowerCase()}`;

/** How long a built but unanswered question blocks asking again: long enough to cover the dialog itself. */
export const PENDING_MS = 30 * 60_000;

/**
 * Split PRs into the ones to ask about and the ones already asked at this head and card level. An entry
 * blocks when the owner answered it, or it is still pending and newer than PENDING_MS. An entry from before
 * this rule (no `answered` field) counts as answered. PURE: `ledger` is the parsed ledger object
 * ({ "#N@sha7": { level, at, answered } }); `now` is ms.
 * @returns {{ask: object[], skipped: {pr: object, at: string}[]}}
 */
export function filterAsked(prs, ledger = {}, now = Date.now()) {
  const ask = [];
  const skipped = [];
  for (const pr of prs) {
    const seen = ledger[keyOf(pr)];
    const blocks = seen && seen.level === levelOf(pr.level) && (seen.answered !== false || now - Date.parse(seen.at) < PENDING_MS);
    // One more ask at the same head and level, once: after the owner tested the PR themselves (no
    // regrade round), or after "raise it" brought no raise (owner's picks 1A and 6A, 2026-12-14).
    const reask = blocks && seen.answered !== false && !seen.reasked && REASK.has(pr.reask);
    if (reask) ask.push(pr);
    else if (blocks) skipped.push({ pr, at: seen.at });
    else ask.push(pr);
  }
  return { ask, skipped };
}

/**
 * Why a PR may be asked once more at a head and level already asked: `owner-tested` (the owner's own
 * pass on this head; asked at the card's current level, no regrade) or `raise-failed` (its session
 * reported it could not raise). After that one re-ask the PR waits for the owner's typed `merge #N`.
 */
export const REASK = new Set(['owner-tested', 'raise-failed']);

/** The ledger with these PRs recorded as asked at `at`, pending until answered. PURE. */
export function recordAsked(prs, ledger = {}, at = new Date().toISOString()) {
  const next = { ...ledger };
  for (const pr of prs) {
    const had = ledger[keyOf(pr)];
    const same = Boolean(had && had.level === levelOf(pr.level));
    // The one re-ask belongs to a head AND level: a new level on the same head starts afresh.
    next[keyOf(pr)] = { level: levelOf(pr.level), at, answered: false, ...(same && (REASK.has(pr.reask) || had.reasked) ? { reasked: true } : {}) };
  }
  return next;
}

/** The ledger with every pending entry for these PR numbers marked answered. PURE. */
export function markAnswered(numbers, ledger = {}) {
  const next = { ...ledger };
  for (const [key, v] of Object.entries(next)) {
    if (v?.answered === false && numbers.includes(Number(key.slice(1, key.indexOf('@'))))) next[key] = { ...v, answered: true };
  }
  return next;
}

/** The CLI, with its outside world injected for the test. Returns the exit code. */
export function cli(argv, { stdin = () => fs.readFileSync(0, 'utf8'), readFile = (f) => fs.readFileSync(f, 'utf8'), writeFile = (f, t) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, t);
}, out = console.log, err = console.error, now = () => new Date().toISOString() } = {}) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  let ledgerFile = path.join(root, '.scratch', 'merge-asked.json');
  let dry = false;
  let answered = null;
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ledger') ledgerFile = argv[++i];
    else if (argv[i] === '--dry-run') dry = true;
    else if (argv[i] === '--answered') answered = [];
    else if (answered && /^#?\d+$/.test(argv[i])) answered.push(Number(argv[i].replace('#', '')));
    else rest.push(argv[i]);
  }
  if (answered) {
    if (!answered.length) {
      err('merge-question: --answered needs the PR numbers the owner answered');
      return 2;
    }
    let had = {};
    try {
      had = JSON.parse(readFile(ledgerFile));
    } catch (e) {
      if (e.code !== 'ENOENT') {
        err(`merge-question: cannot read the ledger ${ledgerFile} (${e.message}); fix or delete it`);
        return 2;
      }
    }
    if (had === null || typeof had !== 'object' || Array.isArray(had)) {
      err(`merge-question: the ledger ${ledgerFile} is not an object; fix or delete it`);
      return 2;
    }
    if (!dry) writeFile(ledgerFile, `${JSON.stringify(markAnswered(answered, had), null, 2)}\n`);
    return 0;
  }
  let prs;
  try {
    prs = JSON.parse(rest[0] ?? stdin());
  } catch (e) {
    err(`merge-question: the input is not JSON (${e.message})`);
    return 2;
  }
  if (!ledgerFile) {
    err('merge-question: --ledger needs a file');
    return 2;
  }
  const headless = Array.isArray(prs) ? prs.find((p) => !HEAD.test(String(p?.head || ''))) : null;
  if (headless) {
    err(`merge-question: #${headless.number} has no head sha ("head": "<sha>"): one question per PR per head needs it`);
    return 2;
  }
  const badReask = Array.isArray(prs) ? prs.find((p) => p?.reask !== undefined && !REASK.has(p.reask)) : null;
  if (badReask) {
    err(`merge-question: #${badReask.number} has "reask": ${JSON.stringify(badReask.reask)}; use ${[...REASK].map((r) => `"${r}"`).join(' or ')}`);
    return 2;
  }
  let ledger = {};
  try {
    ledger = JSON.parse(readFile(ledgerFile));
  } catch (e) {
    if (e.code !== 'ENOENT') {
      err(`merge-question: cannot read the ledger ${ledgerFile} (${e.message}); fix or delete it`);
      return 2;
    }
  }
  const { ask, skipped } = Array.isArray(prs) ? filterAsked(prs, ledger, Date.parse(now())) : { ask: prs, skipped: [] };
  for (const { pr, at } of skipped) err(`merge-question: #${pr.number} was already asked at ${String(pr.head).slice(0, 7)} (${at}); it waits for the owner's typed merge #${pr.number}`);
  if (Array.isArray(prs) && prs.length && !ask.length) {
    err('merge-question: nothing new to ask: every PR was asked at this head and card level');
    return 1;
  }
  const built = mergeQuestion(ask);
  if (built.error) {
    err(`merge-question: ${built.error}`);
    return built.error.startsWith('refused') ? 1 : 2;
  }
  if (!dry) writeFile(ledgerFile, `${JSON.stringify(recordAsked(ask, ledger, now()), null, 2)}\n`);
  out(JSON.stringify(built.questions, null, 2));
  return 0;
}

/**
 * The reasons any of `prs` may not be offered: one per PR whose current head the merge queue already ejected.
 * `api(path, token)` reads the GitHub REST API (injected by the test). Throws when GitHub cannot be read.
 */
export async function ejected(prs, token, api = gh) {
  const out = [];
  for (const pr of prs) {
    const p = await api(`pulls/${pr.number}`, token);
    const { ciChecks, queueRuns } = await queueFacts(p.head.sha, token, api);
    const why = ejectedReason(pr.number, p.head.sha, ciChecks, queueRuns);
    if (why) out.push(why);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // Node's fetch ignores HTTPS_PROXY: behind one, run again with NODE_USE_ENV_PROXY=1 (merge-eligible's proxyRerun).
  const rerun = proxyRerun(process.env, process.execArgv, process.argv);
  if (rerun) {
    const { spawnSync } = await import('node:child_process');
    process.exit(spawnSync(process.execPath, rerun.args, { env: rerun.env, stdio: 'inherit' }).status ?? 3);
  }
  const argv = process.argv.slice(2);
  const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--ledger');
  // Read the input once: the ejection check and cli() see the same text.
  let text = '';
  try {
    text = positional[0] ?? fs.readFileSync(0, 'utf8');
  } catch {
    // cli() reports unreadable input as bad input.
  }
  let prs = null;
  try {
    prs = JSON.parse(text);
  } catch {
    // cli() reports it (exit 2).
  }
  if (Array.isArray(prs) && prs.length && prs.every((p) => Number.isInteger(p?.number) && p.number > 0)) {
    let why;
    try {
      if (!process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is not set');
      why = await ejected(prs, process.env.GITHUB_TOKEN);
    } catch (e) {
      console.error(`merge-question: refused, GitHub could not be read to check for ejected heads (${e.message})`);
      process.exit(3);
    }
    if (why.length) {
      for (const w of why) console.error(`merge-question: refused to build: ${w}`);
      process.exit(1);
    }
  }
  process.exit(cli(argv, { stdin: () => text }));
}
