#!/usr/bin/env node
// card: render and validate a pre-merge card from a JSON file of facts.
//
//   node card.mjs card.json [--base origin/main]
//
// Exit 0 and print the card; exit 1 and list every problem. The protected paths the diff touches are
// read from git and .agentic/project.json → protected, so the fence cannot be left out by hand.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { baseRef, changedFiles, matchesAny, parseArgs, readProject, repoRoot } from './lib.mjs';

export const LEVELS = ['low', 'medium', 'high', 'very high'];
export const AXES = ['evidence', 'blast radius', 'reversibility', 'unknowns', 'independent eyes'];
const SELF = /\b(self|maker|me|myself|author)\b/i;
// A checker run: a link, or an id of 8+ characters mixing letters and digits (agent ids, hashes).
const RUN_ID = /https?:\/\/\S+|\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{8,}\b/i;

/** Pure: every problem with a card's facts, given the protected paths its diff touches. */
export function problems(card, fenced = []) {
  const p = [];
  const level = String(card.confidence ?? '').toLowerCase();
  if (!LEVELS.includes(level)) p.push(`confidence "${card.confidence}" is not one of: ${LEVELS.join(', ')}`);
  const top = level === 'very high';
  if (!top && !AXES.includes(String(card.limited_by ?? '').toLowerCase())) p.push(`limited_by must name one axis: ${AXES.join(', ')}`);
  const grader = String(card.graded_by ?? '').trim();
  if (!grader) p.push('graded_by is missing: a checker grades the card');
  else if (SELF.test(grader.replace(/https?:\/\/\S+/g, ''))) p.push(`graded_by "${grader}": the maker never grades its own change`);
  else if (!RUN_ID.test(grader)) p.push('graded_by must identify the checker run (an agent id or a transcript link), not just a name');
  if (!card.raise_it) p.push('raise_it is missing: name the one step that would raise the level, or "nothing reachable"');
  const raised = String(card.raised ?? '').trim();
  if (!top && (!raised || /^none$/i.test(raised))) p.push('raised is missing or "none" below very high: run the raise loop first');
  const rounds = Number(raised.match(/^(\d+)\s+rounds?/i)?.[1] ?? 0);
  if (rounds > 2) p.push(`raised says ${rounds} rounds: the raise loop stops at 2`);
  if (top && card.ceiling) p.push('a very high card has no ceiling: drop it, or lower the level');
  if (!top) {
    const c = card.ceiling ?? {};
    for (const k of ['why', 'takes', 'who']) if (!c[k]) p.push(`ceiling.${k} is missing below very high`);
  }
  if (!card.verified?.length && !card.unverified?.length) p.push('neither verified nor unverified is filled: say what was and was not reached');
  if (fenced.length && !card.fence_ask) p.push(`the diff touches protected paths (${fenced.join(', ')}): add fence_ask, the line the human approves`);
  return p;
}

const list = (xs) => (xs?.length ? xs.map((x) => `\n             - ${x}`).join('') : ' none');

/** Pure: the card's text. */
export function render(card, fenced = []) {
  const level = String(card.confidence).toUpperCase();
  const lines = [
    `Pre-merge: #${card.pr} ${card.title ?? ''}`.trimEnd(),
    'reply: merge | hold',
    '',
    `ask          ${card.ask ?? `squash-merge #${card.pr}?`}`,
    `pick         ${card.pick ?? 'MERGE'}`,
    `confidence   ${level}${level === 'VERY HIGH' ? '' : `, limited by: ${card.limited_by}`}`,
    `graded by    ${card.graded_by}`,
    `raise it     ${card.raise_it}`,
    `raised       ${card.raised ?? 'none'}`,
  ];
  if (card.ceiling) lines.push(`ceiling      why: ${card.ceiling.why} / takes: ${card.ceiling.takes} / who: ${card.ceiling.who}`);
  lines.push('', `verified    ${list(card.verified)}`, `tested by   ${list(card.tested_by)}`, `unverified  ${list(card.unverified)}`, `left behind ${list(card.left_behind)}`);
  lines.push(`fence        ${fenced.length ? `${fenced.join(', ')}\n             human approves: ${card.fence_ask}` : 'none'}`);
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const file = args._[0];
  if (!file) throw new Error('usage: card.mjs <card.json> [--base origin/main]');
  const card = JSON.parse(fs.readFileSync(file, 'utf8'));
  const root = repoRoot();
  const project = readProject(root);
  const fenced = project?.protected?.length ? changedFiles(root, baseRef(args, project)).filter((f) => matchesAny(f, project.protected)) : [];
  const found = problems(card, fenced);
  if (found.length) {
    console.error('card refused:');
    for (const x of found) console.error(`  - ${x}`);
    process.exit(1);
  }
  console.log(render(card, fenced));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`card: ${err.message}`);
    process.exit(2);
  }
}
