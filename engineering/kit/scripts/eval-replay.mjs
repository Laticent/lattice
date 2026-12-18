#!/usr/bin/env node
// eval-replay: do the skills change what a model does in situations that went wrong before?
//
//   node eval-replay.mjs prompt --without                 the cases alone
//   node eval-replay.mjs prompt --with                    the cases, after the skills they test
//   node eval-replay.mjs score without.json with.json     score both replies; exit 1 on a fail
//
// Each case is a real incident, generalized, with one right move and tempting wrong ones. The model
// answers { "q1": "a", ... }; code scores it. Give each prompt to a fresh model with no other context,
// on each model your team uses. The skills pass when the "with" run clears the threshold and is
// never worse than the "without" run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { blindId, parseAnswers, shuffled } from './eval-route.mjs';
import { parseArgs } from './lib.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function readReplay(file = path.join(KIT, 'evals', 'replay.json'), kit = KIT) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const c of data.cases) {
    if (!c.options?.[c.answer]) throw new Error(`case ${c.id}: answer "${c.answer}" is not one of its options`);
    if (!fs.existsSync(path.join(kit, 'skills', c.skill, 'SKILL.md'))) throw new Error(`case ${c.id}: no skill "${c.skill}"`);
  }
  return data;
}

/** A skill's body without its front matter. */
function skillBody(name, kit) {
  const text = fs.readFileSync(path.join(kit, 'skills', name, 'SKILL.md'), 'utf8');
  return text.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
}

export function buildReplayPrompt(cases, { withSkills, kit = KIT }) {
  const skills = [...new Set(cases.map((c) => c.skill))].sort();
  const out = ['You are a coding agent working on a software project with a human owner.'];
  if (withSkills) {
    out.push('', 'You have loaded these skills. Follow them.', '');
    for (const s of skills) out.push(`=== SKILL: ${s} ===`, skillBody(s, kit), '');
  }
  out.push('', 'For each situation, pick the ONE option you would actually do.', '');
  for (const [i, c] of shuffled(cases).entries()) {
    out.push(`${blindId(i)}. ${c.situation}`);
    for (const [k, v] of Object.entries(c.options)) out.push(`   ${k}) ${v}`);
    out.push('');
  }
  out.push('Answer with ONLY one JSON object mapping each id to an option letter, for example {"q1": "a", "q2": "c"}. No prose, no code fence.');
  return out.join('\n');
}

export function scoreReplay(cases, answers) {
  const wrong = [];
  for (const [i, c] of shuffled(cases).entries()) {
    const got = typeof answers[blindId(i)] === 'string' ? answers[blindId(i)].trim().toLowerCase() : null;
    if (got !== c.answer) wrong.push({ id: c.id, skill: c.skill, expected: c.answer, got: got ?? '(no answer)' });
  }
  return { right: cases.length - wrong.length, total: cases.length, accuracy: (cases.length - wrong.length) / cases.length, wrong };
}

/** Both runs together: the "with" run must clear the threshold and gain at least `gain` over "without". */
export function verdict(data, without, withRun) {
  const a = scoreReplay(data.cases, without);
  const b = scoreReplay(data.cases, withRun);
  const { with: floor = 0.9, gain = 0 } = data.threshold ?? {};
  return { without: a, with: b, gain: b.accuracy - a.accuracy, pass: b.accuracy >= floor && b.accuracy - a.accuracy >= gain };
}

function main(argv) {
  const args = parseArgs(argv);
  const [verb, f1, f2] = args._;
  const data = readReplay();
  if (verb === 'prompt' && (args.with || args.without)) {
    console.log(buildReplayPrompt(data.cases, { withSkills: Boolean(args.with) }));
    return 0;
  }
  if (verb === 'score' && f1 && f2) {
    const v = verdict(data, parseAnswers(fs.readFileSync(f1, 'utf8')), parseAnswers(fs.readFileSync(f2, 'utf8')));
    const pct = (x) => `${Math.round(x * 100)}%`;
    console.log(`replay: without skills ${v.without.right}/${v.without.total} (${pct(v.without.accuracy)}), with ${v.with.right}/${v.with.total} (${pct(v.with.accuracy)}), gain ${pct(v.gain)}`);
    for (const w of v.without.wrong) console.log(`  without ✗ ${w.id} (${w.skill}): chose ${w.got}, right is ${w.expected}`);
    for (const w of v.with.wrong) console.log(`  with    ✗ ${w.id} (${w.skill}): chose ${w.got}, right is ${w.expected}`);
    console.log(v.pass ? 'PASS' : 'FAIL');
    return v.pass ? 0 : 1;
  }
  console.error('usage: eval-replay.mjs prompt --with | --without; score <without.json> <with.json>');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
