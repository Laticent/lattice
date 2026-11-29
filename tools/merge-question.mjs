#!/usr/bin/env node
/**
 * Build the command center's merge question, the one way any session asks the owner to merge
 * (owner's decision, 2026-11-29: "make sure crap like this doesn't happen"). A question written
 * by hand once read "Which PRs should merge? … CI is green with no conflicts", and the merge gate
 * voided the owner's answer on the word "no". So no session writes one by hand: this builds the
 * question text and the `merge #N …` labels, then runs the gate's own parser
 * (`answerApproves` in .claude/hooks/owner-merge-gate.mjs) on every option, every single
 * choice and the all-chosen multi-select join. If any of them would approve anything other than
 * exactly its PRs, it refuses to build, so a voided answer cannot reach the owner.
 *
 *
 * It also refuses a PR whose CURRENT head the merge queue already ejected (owner, 2026-11-29, #3656): a
 * head that failed in the queue fails again, and each failure re-tests every entry behind it. The match is
 * `ejectedReason` in tools/night-eligible.mjs, which says what it matches on and why; this reads GitHub with
 * GITHUB_TOKEN, and a read that fails refuses (exit 3).
 *
 * Usage: node tools/merge-question.mjs '<json>'   (or the JSON on stdin)
 *   input:  [{ "number": 3628, "title": "vault fix", "level": "VERY HIGH" }, …]
 *   output: the `questions` array for one AskUserQuestion call, as JSON.
 *   exit 0 built · 1 refused (the reason prints) · 2 bad input · 3 GitHub could not be read.
 * Contract: engineering/workflow.md §Merging.
 */
import fs from 'node:fs';
import { answerApproves, HOLDING, MERGE_QUESTION } from '../.claude/hooks/owner-merge-gate.mjs';
import { ejectedReason, gh, queueFacts, reexecBehindProxy } from './night-eligible.mjs';

/** AskUserQuestion takes at most 4 options per question and 4 questions per call. */
const MAX_OPTIONS = 4;
const MAX_QUESTIONS = 4;
const MAX_WORDS = 3;
const MAX_WORD = 20;

/** Words that say nothing once a holding word next to them is gone ("do" from "do not wait"). */
const FILLER = /^(?:merge|do|does|did|to|the|a|an|and|or|of|is|be)$/i;

/** A few words from a PR title, with every holding word and stray mark taken out. */
export function summary(title) {
  return String(title || '')
    .replace(/[^\p{L}\p{N}\s.-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !HOLDING.test(w) && !FILLER.test(w) && !/^\d+$/.test(w))
    .slice(0, MAX_WORDS)
    .map((w) => w.slice(0, MAX_WORD))
    .join(' ');
}

const LEVELS = /^(VERY HIGH|HIGH|MEDIUM|LOW)$/i;
const levelOf = (l) => (LEVELS.test(String(l || '').trim()) ? String(l).trim().toUpperCase() : '');

function labelFor(pr) {
  const words = summary(pr.title);
  const level = levelOf(pr.level);
  return `merge #${pr.number}${words ? ` ${words}` : ''}${level ? `, ${level}` : ''}`;
}

/** The answers the owner can give one question: each option alone, and every option at once. */
function answersOf(q) {
  const labels = q.options.map((o) => o.label);
  return [...labels.map((l) => [l, [l]]), ...(labels.length > 1 ? [[labels.join(', '), labels]] : [])];
}

/** Check one question with the gate's parser; returns the first problem, or ''. Exported for its test. */
export function verify(q, prsByLabel) {
  for (const [answer, chosen] of answersOf(q)) {
    const got = [...answerApproves({ questions: [q], answers: { [q.question]: answer } })].sort();
    const want = [...new Set(chosen.flatMap((l) => prsByLabel.get(l)))].sort();
    if (got.join() !== want.join()) return `the gate would read "${answer}" as approving [${got.join(', ')}], not [${want.join(', ')}]`;
  }
  return '';
}

/**
 * Build the questions for one AskUserQuestion call. Returns { questions } or { error }.
 * More than three PRs split into several questions; each one with two or three PRs ends with
 * `merge all`, which the gate reads as every `merge #N` option of that question.
 */
export function mergeQuestion(prs) {
  if (!Array.isArray(prs) || !prs.length) return { error: 'no PRs to ask about' };
  const bad = prs.find((p) => !Number.isInteger(p?.number) || p.number < 1);
  if (bad) return { error: `a PR has no number: ${JSON.stringify(bad)}` };
  if (new Set(prs.map((p) => p.number)).size !== prs.length) return { error: 'a PR is listed twice' };
  const odd = prs.find((p) => p.level != null && p.level !== '' && !LEVELS.test(String(p.level).trim()));
  if (odd) return { error: `#${odd.number} has the card level "${odd.level}"; use VERY HIGH, HIGH, MEDIUM or LOW` };
  // As few questions as fit: three PRs and "merge all" each, or four PRs each when that is the only way.
  let n = Math.ceil(prs.length / (MAX_OPTIONS - 1));
  if (n > MAX_QUESTIONS) n = Math.ceil(prs.length / MAX_OPTIONS);
  if (n > MAX_QUESTIONS) return { error: `${prs.length} PRs are more than one call can ask; ask about the oldest first, the rest after` };
  const chunks = Array.from({ length: n }, (_, i) => prs.slice(Math.round((i * prs.length) / n), Math.round(((i + 1) * prs.length) / n)));
  const questions = [];
  for (const [i, chunk] of chunks.entries()) {
    const prsByLabel = new Map();
    const options = chunk.map((pr) => {
      const label = labelFor(pr);
      prsByLabel.set(label, [pr.number]);
      return { label, description: `#${pr.number}${levelOf(pr.level) ? ` · card ${levelOf(pr.level)}` : ''}` };
    });
    if (chunk.length > 1 && chunk.length < MAX_OPTIONS) {
      const label = `merge all ${chunk.length}`;
      prsByLabel.set(label, chunk.map((p) => p.number));
      options.push({ label, description: chunk.map((p) => `#${p.number}`).join(' ') });
    }
    const q = {
      question: chunks.length > 1 ? `${MERGE_QUESTION} (${i + 1} of ${chunks.length})` : MERGE_QUESTION,
      header: 'Merge',
      multiSelect: true,
      options,
    };
    const problem = verify(q, prsByLabel);
    if (problem) return { error: `refused to build: ${problem}` };
    questions.push(q);
  }
  return { questions };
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
  reexecBehindProxy();
  let prs;
  try {
    prs = JSON.parse(process.argv[2] ?? fs.readFileSync(0, 'utf8'));
  } catch (err) {
    console.error(`merge-question: the input is not JSON (${err.message})`);
    process.exit(2);
  }
  const out = mergeQuestion(prs);
  if (out.error) {
    console.error(`merge-question: ${out.error}`);
    process.exit(out.error.startsWith('refused') ? 1 : 2);
  }
  let why;
  try {
    if (!process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is not set');
    why = await ejected(prs, process.env.GITHUB_TOKEN);
  } catch (err) {
    console.error(`merge-question: refused, GitHub could not be read to check for ejected heads (${err.message})`);
    process.exit(3);
  }
  if (why.length) {
    for (const w of why) console.error(`merge-question: refused to build: ${w}`);
    process.exit(1);
  }
  console.log(JSON.stringify(out.questions, null, 2));
}
