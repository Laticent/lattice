#!/usr/bin/env node
// eval-route: does a model, shown only the skill menu, load the right skill for a request?
//
//   node eval-route.mjs prompt [--cases evals/route.json]          print the prompt to give a model
//   node eval-route.mjs score answers.json [--cases ...]          score its answers; exit 1 below threshold
//
// The model answers with one JSON object, { "q1": "<skill name or none>", ... }, keyed by the
// neutral ids the prompt shows (a case's own id names its answer, so it is never shown). Code scores it, not
// a model. Run the same prompt on each model your team uses: a skill that only the strongest model
// routes to has a description to fix, not a model to blame.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from './lib.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Every skill's name and description, read from skills/<name>/SKILL.md front matter. */
export function readMenu(kit = KIT) {
  const dir = path.join(kit, 'skills');
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => {
      const text = fs.readFileSync(path.join(dir, e.name, 'SKILL.md'), 'utf8');
      const description = /^description:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? '';
      return { name: e.name, description };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function readCases(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ids = new Set();
  for (const c of data.cases) {
    if (ids.has(c.id)) throw new Error(`case ${c.id} appears twice`);
    ids.add(c.id);
  }
  return data;
}

export const blindId = (i) => `q${i + 1}`;

/** Cases in a fixed shuffled order (seeded), so position never hints at the menu's order. */
export function shuffled(cases, seed = 7) {
  let x = seed >>> 0;
  const rand = () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...cases];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function buildPrompt(menu, cases) {
  return [
    'You are a coding agent. Before acting on a request you may load at most one skill from this menu, or none.',
    'Pick the skill whose "use when" fits the request best. Pick "none" when no skill fits.',
    '',
    'MENU',
    ...menu.map((s) => `- ${s.name}: ${s.description}`),
    '',
    'REQUESTS',
    // Neutral ids: a case id names its expected skill, so the model must never see it.
    ...cases.map((c, i) => `- ${blindId(i)}: ${c.prompt}`),
    '',
    'Answer with ONLY one JSON object mapping each request id to a skill name or "none", for example',
    '{"q1": "some-skill", "q2": "none"}. No prose, no code fence.',
  ].join('\n');
}

/** Score answers against cases. Pure. Unknown skill names and missing ids count as wrong. */
export function score(data, answers, menu) {
  const names = new Set([...menu.map((s) => s.name), 'none']);
  const misses = [];
  const bySkill = new Map();
  for (const [i, c] of shuffled(data.cases).entries()) {
    const raw = answers[blindId(i)];
    const got = typeof raw === 'string' ? raw.trim().toLowerCase() : null;
    const ok = got !== null && c.expect.includes(got);
    const key = c.expect[0];
    const row = bySkill.get(key) ?? { right: 0, total: 0 };
    row.total += 1;
    if (ok) row.right += 1;
    bySkill.set(key, row);
    if (!ok) misses.push({ id: c.id, expect: c.expect, got: got ?? '(no answer)' });
  }
  const total = data.cases.length;
  const accuracy = total ? (total - misses.length) / total : 0;
  // A case that expects a skill not on the menu (renamed or deleted) would score nothing right.
  const stale = data.cases.filter((c) => c.expect.some((n) => !names.has(n))).map((c) => c.id);
  const unrouted = menu.map((s) => s.name).filter((n) => !data.cases.some((c) => c.expect[0] === n));
  return { accuracy, total, misses, bySkill, unrouted, stale, pass: accuracy >= (data.threshold ?? 0.9) && unrouted.length === 0 && stale.length === 0 };
}

/** Pull the first JSON object out of a model's reply, tolerating a stray fence or sentence. */
export function parseAnswers(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in the answers');
  return JSON.parse(text.slice(start, end + 1));
}

function main(argv) {
  const args = parseArgs(argv);
  const [verb, file] = args._;
  const casesFile = typeof args.cases === 'string' ? args.cases : path.join(KIT, 'evals', 'route.json');
  const data = readCases(casesFile);
  const menu = readMenu();
  if (verb === 'prompt') {
    console.log(buildPrompt(menu, shuffled(data.cases)));
    return 0;
  }
  if (verb === 'score' && file) {
    const r = score(data, parseAnswers(fs.readFileSync(file, 'utf8')), menu);
    console.log(`routing: ${r.total - r.misses.length}/${r.total} right (${Math.round(r.accuracy * 100)}%), threshold ${Math.round((data.threshold ?? 0.9) * 100)}%`);
    for (const m of r.misses) console.log(`  ✗ ${m.id}: expected ${m.expect.join(' or ')}, got ${m.got}`);
    for (const n of r.unrouted) console.log(`  ✗ ${n}: no case routes to it`);
    for (const id of r.stale) console.log(`  ✗ ${id}: expects a skill that is not on the menu`);
    console.log(r.pass ? 'PASS' : 'FAIL');
    return r.pass ? 0 : 1;
  }
  console.error('usage: eval-route.mjs prompt | score <answers.json> [--cases <file>]');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
