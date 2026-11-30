#!/usr/bin/env node
/**
 * PreToolUse gate on AskUserQuestion: a merge question the merge gate would misread never reaches
 * the owner (owner's decision, 2026-11-30, in the command center: "Block with a hook").
 *
 * Why: tools/merge-question.mjs builds every merge question and refuses one the gate would misread,
 * but nothing made a session use it. On 2026-11-29 a hand-built label carried "hold" and voided the
 * owner's answer for #3655; on 2026-11-30 "other than" in a hand-edited description voided #3664's.
 * The owner was asked again both times.
 *
 * For every question in the call that starts "Which PRs should merge?" (MERGE_QUESTION), this checks:
 *   - each option is "merge #N …", "merge all …" or "None yet", and nothing else;
 *   - each "merge #N" option's description names the head the owner is shown (`head <sha>`), so the
 *     merge gate can refuse a merge after the PR moved (owner's decision, 2026-11-30: "Bind to the commit");
 *   - the gate's own parser reads every single pick, every merge option at once, and every option at
 *     once exactly as meant (`verify` in tools/merge-question.mjs).
 * Any miss blocks the call with the reason, so the asker fixes the question before the owner sees it.
 * Questions that are not merge questions pass untouched: a merge question may share a call with
 * other questions, and the gate reads only the merge question's answer.
 * Contract: engineering/workflow/merging.md §Merging.
 */
import fs from 'node:fs';

const HEAD = /\bhead\s+([0-9a-f]{7,40})\b/i;

/**
 * The problems with one call's questions, or [] when it may go to the owner. PURE, given the gate's
 * own parsers (`gate`) and the builder's `verify`, passed in so the hook reads a question exactly as
 * the gate does (checker round 2, F2: two copies of the prefix rule drifted apart).
 * @param {{question: string, options: {label: string, description?: string}[]}[]} questions
 */
export function questionProblems(questions, { gate, verify }) {
  const { isMergeQuestion, normalize, MERGE_ONE, MERGE_ALL, MERGE_NONE } = gate;
  const problems = [];
  const merge = (Array.isArray(questions) ? questions : []).filter((q) => isMergeQuestion(q?.question));
  // The gate voids every merge question whose text another one shares (checker round 2, F3).
  const texts = merge.map((q) => normalize(String(q.question)).toLowerCase());
  if (new Set(texts).size !== texts.length) problems.push('two merge questions read the same, so the gate cannot tell their answers apart');
  // One option per PR across the call, so the head an answer binds to is the one the owner picked (F4).
  const seen = new Map();
  for (const q of merge) {
    const options = Array.isArray(q.options) ? q.options : [];
    const ones = new Map();
    for (const o of options) {
      const label = String(o?.label || '');
      const m = MERGE_ONE.exec(label);
      if (m) {
        const n = Number(m[1]);
        ones.set(label, n);
        if (seen.has(n)) problems.push(`#${n} appears in more than one merge option ("${seen.get(n)}" and "${label}")`);
        else seen.set(n, label);
        if (!HEAD.test(String(o?.description || ''))) problems.push(`"${label}" shows no head: its description must name it ("head <sha>"), so a merge after a push is refused`);
      } else if (!MERGE_ALL.test(label) && label !== MERGE_NONE) {
        problems.push(`"${label}" is not "merge #N …", "merge all …" or "${MERGE_NONE}"`);
      }
    }
    if (!options.some((o) => o?.label === MERGE_NONE)) problems.push(`"${q.question}" has no "${MERGE_NONE}" option`);
    const prsByLabel = new Map();
    for (const o of options) {
      const label = String(o?.label || '');
      if (ones.has(label)) prsByLabel.set(label, [ones.get(label)]);
      else if (MERGE_ALL.test(label)) prsByLabel.set(label, [...ones.values()]);
      else prsByLabel.set(label, []);
    }
    const problem = verify(q, prsByLabel);
    if (problem) problems.push(`"${q.question}": ${problem}`);
  }
  return problems;
}

const deny = (reason) =>
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));

async function main() {
  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    return; // not ours to judge: the merge gate still refuses a misread answer
  }
  const questions = input?.tool_input?.questions;
  let gate;
  let verify;
  try {
    gate = await import('./owner-merge-gate.mjs');
    ({ verify } = await import('../../tools/merge-question.mjs'));
  } catch (err) {
    // A broken import must not wave a merge question through (checker round 2, F6); any other
    // question still goes, so a bug here never blocks every question.
    if ((Array.isArray(questions) ? questions : []).some((q) => /which prs should merge/i.test(String(q?.question || '')))) {
      deny(`merge-question-gate could not load its checks (${err.message}), so it refuses a merge question`);
    }
    return;
  }
  const problems = questionProblems(questions, { gate, verify });
  if (!problems.length) return;
  deny(
    `merge-question-gate: the owner would get a merge question the merge gate misreads, so it is not asked: ${problems.join('; ')}. Build it with node tools/merge-question.mjs, and add context to descriptions only in words free of holding words (engineering/workflow/merging.md §Merging).`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => deny(`merge-question-gate failed (${err.message}), so it refuses`));
}
