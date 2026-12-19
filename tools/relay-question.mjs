#!/usr/bin/env node
/**
 * Build the command center's relay question: the menu the owner picks from to take over a branch or free
 * a parked PR (engineering/workflow/relay.md §Relay, rule 4). tools/relay-word.js accepts a menu pick only
 * when the WHOLE label is the command (`take over <branches or #PRs>`, or `release` / `finish` / `raise` /
 * `go` `#N`), so a hand-written label with one word more ("release #4348 (Rec.)", the AskUserQuestion habit
 * of marking a recommendation) is refused and the owner is asked again. This builds every label from
 * parts and checks it against the gate's own patterns (TAKE_LIST, RELEASE_FORM, exported, never copied).
 * A recommendation goes in the option's description, never its label.
 *
 * Usage: node tools/relay-question.mjs '<json>'   (or the JSON on stdin)
 *   input:  { "question": "Who takes #4016?", "options": [
 *             { "take": ["claude/stage-fill", "#4016"], "why": "its session is gone", "recommended": true },
 *             { "verb": "release", "prs": [4016], "why": "free it for any session" } ] }
 *   output: the `questions` array for one AskUserQuestion call, as JSON. A last option, "Not now",
 *           is a label the gate reads as no command, so the owner can always pick nothing.
 *   exit 0 built · 1 refused (the reason prints) · 2 bad input.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { RELEASE_FORM, TAKE_LIST } = createRequire(import.meta.url)('./relay-word.js');

/** The option that picks nothing: not a command, so the relay gate frees nothing on it. */
export const RELAY_NONE = 'Not now';
const VERBS = ['release', 'finish', 'raise', 'go'];
/** AskUserQuestion takes at most 4 options, and the last is RELAY_NONE. */
const MAX_COMMANDS = 3;

/** One option's label from its parts, or an error. */
function labelOf(o) {
  if (Array.isArray(o.take)) {
    if (!o.take.length) return { error: 'take: name a branch or #N' };
    // One target per entry: a comma, "&" or space inside one would read as two targets to the gate.
    const joined = o.take.find((t) => /[,&\s]/.test(String(t)));
    if (joined !== undefined) return { error: `take: one branch or #N per entry; "${joined}" holds a separator` };
    return { label: `take over ${o.take.join(' and ')}` };
  }
  if (VERBS.includes(o.verb)) {
    const bad = (o.prs || []).find((n) => !Number.isInteger(n) || n < 1);
    if (!o.prs?.length || bad !== undefined) return { error: `${o.verb}: prs is a list of PR numbers; got ${JSON.stringify(o.prs)}` };
    return { label: `${o.verb} ${o.prs.map((n) => `#${n}`).join(' ')}` };
  }
  return { error: `an option is { take: [targets] } or { verb: ${VERBS.join('|')}, prs: [N] }; got ${JSON.stringify(o)}` };
}

/** Does the relay gate read this whole label as a command? */
export const gateReads = (label) => TAKE_LIST.test(label) || RELEASE_FORM.test(label);

/** What is wrong with the input as a whole, or ''. */
function inputError(input) {
  const options = input?.options;
  if (typeof input?.question !== 'string' || !input.question.trim()) return 'question: say what the owner decides';
  if (!Array.isArray(options) || !options.length) return 'options: give at least one take or release option';
  if (options.length > MAX_COMMANDS) return `options: at most ${MAX_COMMANDS}; "${RELAY_NONE}" takes the fourth place`;
  if (options.filter((o) => o.recommended).length > 1) return 'recommended: mark at most one option';
  return '';
}

/** One option, its label checked against the gate: { option } or { error }. */
function optionOf(o) {
  const { label, error } = labelOf(o);
  if (error) return { error };
  if (!gateReads(label)) return { error: `refused to build: tools/relay-word.js would not read "${label}" as a command` };
  const why = String(o.why || '').trim();
  return { option: { label, description: o.recommended ? `Recommended${why ? `: ${why}` : '.'}` : why || label } };
}

/** Build the questions for one AskUserQuestion call. Returns { questions } or { error }. PURE. */
export function relayQuestion(input) {
  const bad = inputError(input);
  if (bad) return { error: bad };
  const built = [];
  for (const o of input.options) {
    const { option, error } = optionOf(o);
    if (error) return { error };
    if (built.some((b) => b.label === option.label)) return { error: `"${option.label}" is listed twice` };
    built.push(option);
  }
  built.push({ label: RELAY_NONE, description: 'Leave it as it is for now.' });
  return { questions: [{ question: input.question.trim(), header: 'Relay', multiSelect: false, options: built }] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2] ?? fs.readFileSync(0, 'utf8');
  let input;
  try {
    input = JSON.parse(arg);
  } catch (err) {
    console.error(`relay-question: the input is not JSON (${err.message})`);
    process.exit(2);
  }
  const r = relayQuestion(input);
  if (r.error) {
    console.error(`relay-question: ${r.error}`);
    process.exit(1);
  }
  console.log(JSON.stringify(r.questions, null, 2));
}
