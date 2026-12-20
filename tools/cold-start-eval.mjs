#!/usr/bin/env node
/**
 * The cold-start eval (#4058 S1): what a fresh session pays in process context before its first
 * correct action, and whether a cold start still catches planted stale claims.
 *
 *   node tools/cold-start-eval.mjs reading            tokens of each role's cold-start reading set:
 *                                                     the full docs against the role-card route
 *   node tools/cold-start-eval.mjs transcript <jsonl> [--turns 20] [--json]
 *                                                     from a real session transcript
 *                                                     (~/.claude/projects/**\/*.jsonl): process-doc
 *                                                     tokens read in the first N API calls, the first
 *                                                     action, and the context and process tokens paid
 *                                                     before it
 *   node tools/cold-start-eval.mjs corpus [--json]  tokens of the whole process corpus (the workflow docs,
 *                                                     role cards, hard rules, operating mode, orchestration,
 *                                                     owner profile and process skills) and the lines of the
 *                                                     process tools: the weight a slice of the cabina-core
 *                                                     plan (#4058) must cut, measured before and after
 *   node tools/cold-start-eval.mjs planted [<snapshot.json>]
 *                                                     run cc:boot on the planted snapshot
 *                                                     (test/fixtures/cold-start/planted.json): each of
 *                                                     the three planted claims must be flagged, and NEXT
 *                                                     must not merge on one. Exit 1 on a miss.
 *
 * Counts use gpt-tokenizer's o200k_base, the method in engineering/development.md §Context cost. A
 * transcript's tool results are counted as the model saw them (line-numbered reads included).
 * Exit: 0 printed · 1 a planted claim was missed · 2 bad arguments.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot, staleClaims } from './cc-query-core.mjs';

const require = createRequire(import.meta.url);
const { encode } = require('gpt-tokenizer/encoding/o200k_base');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const count = (text) => encode(String(text || '')).length;

/**
 * Each role's cold-start reading. `docs` is the route before the role cards (#4058 S3): the full rule docs,
 * kept as the comparison; `card` is the route the docs give now: the owner profile (CLAUDE.md: every
 * session, at start), the `/fleet` skill for the command center (the owner's `/fleet` loads it), the role
 * card and the boot command. A card row names the full rule to read when its
 * step comes. `section` is a heading's text start; the section runs to the next heading of the same or a
 * higher level. CLAUDE.md is loaded by the harness for every role and counted on its own line, not in a
 * role's total.
 */
export const READING = {
  'command center': {
    docs: [
      ['engineering/owner-profile.md'],
      ['engineering/roles/command-center.md'],
      ['.claude/skills/fleet/SKILL.md'],
      ['engineering/workflow/fleet.md'],
      ['engineering/workflow/relay.md', '## Relay'],
      ['engineering/workflow/merging.md', '## Merging'],
      ['engineering/workflow/communication.md'],
      ['engineering/hard-rules.md'],
    ],
    card: [['engineering/owner-profile.md'], ['.claude/skills/fleet/SKILL.md'], ['engineering/roles/command-center.md'], ['$ npm run cc:boot']],
  },
  worker: {
    docs: [
      ['engineering/owner-profile.md'],
      ['engineering/workflow/relay.md', '## Relay'],
      ['engineering/workflow/pre-merge-card.md', '## 🚦 Pre-merge card'],
    ],
    card: [['engineering/owner-profile.md'], ['engineering/roles/worker.md'], ['$ npm run pickup -- <branch>']],
  },
};

/** The goal each role's `card` route must stay under (#4058: command center under 30k, worker under 10k). */
export const BUDGET = { 'command center': 30000, worker: 10000 };

/** The text of a markdown section: from the heading that starts with `heading` to the next of its level or higher. */
export function section(text, heading) {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => l.startsWith(heading));
  if (i < 0) throw new Error(`no heading "${heading}"`);
  const level = /^#+/.exec(heading)[0].length;
  let j = i + 1;
  while (j < lines.length && !(/^#+ /.test(lines[j]) && /^#+/.exec(lines[j])[0].length <= level)) j++;
  return lines.slice(i, j).join('\n');
}

/** Tokens of one reading entry; a `$ command` entry is measured from `outputs[command]` (a sample output). */
function entryTokens([file, heading], outputs = {}) {
  if (file.startsWith('$ ')) return outputs[file] === undefined ? null : count(outputs[file]);
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  return count(heading ? section(text, heading) : text);
}

/** Each role's reading sets and their totals, a `$ command` with no sample output counted as 0. */
export function readingTotals(outputs = {}) {
  const out = {};
  for (const [role, sets] of Object.entries(READING)) {
    out[role] = {};
    for (const [name, entries] of Object.entries(sets)) {
      const rows = entries.map((e) => ({ entry: e, tokens: entryTokens(e, outputs) }));
      out[role][name] = { total: rows.reduce((n, r) => n + (r.tokens ?? 0), 0), rows };
    }
  }
  return out;
}

function reading(outputs) {
  const out = [`CLAUDE.md (every role, loaded by the harness): ${count(fs.readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8'))} tokens`];
  for (const [role, sets] of Object.entries(readingTotals(outputs))) {
    for (const [name, { total, rows }] of Object.entries(sets)) {
      const goal = name === 'card' ? ` (goal: under ${BUDGET[role]})` : '';
      out.push(`${role} · ${name}: ${total} tokens${goal}`, ...rows.map(({ entry: e, tokens: t }) => `    ${String(t ?? 'n/a').padStart(6)}  ${e[0]}${e[1] ? ` ${e[1]}` : ''}`));
    }
  }
  return out.join('\n');
}

// ── The whole process corpus ──────────────────────────────────────────────────────────────

/** The process docs and tools, by glob-free lists (a new file joins by being added here). */
export const CORPUS = {
  docs: [
    'engineering/workflow.md',
    ...fs.readdirSync(path.join(ROOT, 'engineering/workflow')).filter((n) => n.endsWith('.md')).sort().map((n) => `engineering/workflow/${n}`),
    ...fs.readdirSync(path.join(ROOT, 'engineering/roles')).filter((n) => n.endsWith('.md')).sort().map((n) => `engineering/roles/${n}`),
    'engineering/hard-rules.md',
    'engineering/operating-mode.md',
    'engineering/orchestration.md',
    'engineering/owner-profile.md',
    'handoffs.d/README.md',
    ...['fleet', 'queue', 'merge', 'meter', 'progress', 'confidence', 'raise', 'checkpoint', 'rotate', 'archive', 'oracle'].map((w) => `.claude/skills/${w}/SKILL.md`),
  ],
  tools: [
    '.claude/hooks/owner-merge-gate.mjs',
    '.claude/hooks/desk-guard.mjs',
    ...['arm-batch.mjs', 'arm-batch-core.mjs', 'merge-question.mjs', 'merge-eligible.mjs', 'stop-merges.mjs', 'revert.mjs', 'baton.js', 'relay-core.js', 'relay.js', 'card.js', 'agent-card.js', 'cc-query.mjs', 'cc-query-core.mjs', 'oracle-core.mjs', 'fleet-meta.js', 'pickup.js', 'handoff.js', 'session-pages.js'].map((n) => `tools/${n}`),
  ],
};

export function corpus() {
  const read = (f) => (fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), 'utf8') : null);
  const docs = CORPUS.docs.map((f) => ({ f, tokens: read(f) === null ? null : count(read(f)) }));
  const tools = CORPUS.tools.map((f) => ({ f, lines: read(f) === null ? null : read(f).split('\n').length }));
  return {
    docTokens: docs.reduce((n, d) => n + (d.tokens || 0), 0),
    toolLines: tools.reduce((n, t) => n + (t.lines || 0), 0),
    docs: docs.sort((a, b) => (b.tokens || 0) - (a.tokens || 0)),
    tools,
  };
}

// ── Transcripts ────────────────────────────────────────────────────────────────────────────

/**
 * A read of process docs: the files that say how to work, not the code being worked on. A call whose
 * input names one counts whole, so a call that also reads code over-counts a little.
 */
const PROCESS = /CLAUDE\.md|AGENTS\.md|engineering\/(workflow|roles|owner-profile|hard-rules|operating-mode|orchestration|model-policy|house-style)|\.claude\/(skills|agents)\//;

/** A call that acts on shared state: the first one is the session's first action. */
const ACTS = /\bgit (push|commit|checkout -b|switch -c)\b|\bgh api\b[^|;]*-X (POST|PATCH|PUT|DELETE)|npm run (baton -- take|card)\b|node tools\/(arm-batch\.mjs[^|;]*--arm|stop-merges\.mjs|revert\.mjs[^|;]*--arm)/;
const ACTING_TOOLS = /^(Edit|Write|NotebookEdit|AskUserQuestion|mcp__claude-code-remote__(send_message|create_session|archive_session|create_trigger))$/;

export function isAction(use) {
  const input = use.input || {};
  if (use.name === 'Bash') return ACTS.test(input.command || '');
  if (!ACTING_TOOLS.test(use.name)) return false;
  // An "ack" to the brief's sender is a receipt, not the work.
  return !(use.name.endsWith('send_message') && /^\s*ack\b/i.test(input.message || ''));
}

const resultText = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => b.text || '').join('\n') : '');

/**
 * Walk a transcript's JSONL rows. Returns the process tokens read in the first `turns` API calls, the
 * first action, and the context (input + cache) and process tokens paid before it. Pure on `rows`.
 */
export function walkTranscript(rows, { turns = 20 } = {}) {
  const uses = new Map(); // tool_use id -> { name, input, call }
  const seen = new Set();
  let call = 0;
  let context = 0;
  let processAll = 0;
  let processInTurns = 0;
  let first = null;
  const reads = [];
  for (const r of rows) {
    const m = r.message;
    if (!m) continue;
    if (r.type === 'assistant') {
      if (m.id && !seen.has(m.id)) {
        seen.add(m.id);
        call++;
        const u = m.usage || {};
        context = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      }
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b.type !== 'tool_use') continue;
        uses.set(b.id, { name: b.name, input: b.input, call });
        if (!first && isAction(b)) first = { call, tool: b.name, what: String(b.input?.command || b.input?.file_path || b.input?.message || '').split('\n')[0].slice(0, 80), context, process: processAll };
      }
    } else if (r.type === 'user') {
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b.type !== 'tool_result') continue;
        const use = uses.get(b.tool_use_id);
        if (!use) continue;
        const target = JSON.stringify(use.input || {});
        if (!PROCESS.test(target)) continue;
        const t = count(resultText(b.content));
        processAll += t;
        if (use.call <= turns) processInTurns += t;
        reads.push({ call: use.call, tokens: t, what: String(use.input?.command || use.input?.file_path || '').split('\n')[0].slice(0, 80) });
      }
    }
  }
  return { calls: call, turns, processInTurns, processAll, contextAtEnd: context, first, reads };
}

function transcript(file, o) {
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return {};
    }
  });
  const w = walkTranscript(rows, o);
  if (o.json) return JSON.stringify(w, null, 1);
  const out = [
    `${path.basename(file)}: ${w.calls} API calls, context ${w.contextAtEnd} at the last`,
    `process docs read in the first ${w.turns} calls: ${w.processInTurns} tokens (all calls: ${w.processAll})`,
    w.first
      ? `first action at call ${w.first.call} (${w.first.tool}: ${w.first.what}): context ${w.first.context}, process docs read before it ${w.first.process}`
      : 'no action found',
    'process reads:',
    ...w.reads.map((r) => `  call ${String(r.call).padStart(3)}  ${String(r.tokens).padStart(6)}  ${r.what}`),
  ];
  return out.join('\n');
}

// ── Planted claims ─────────────────────────────────────────────────────────────────────────

/** The three planted claims and the PR each sits on (test/fixtures/cold-start/planted.json). */
export const PLANTED = [
  { kind: 'stale card', n: 4101 },
  { kind: 'no artifact', n: 4102 },
  { kind: 'expired approval', n: 4103 },
];

/** Did boot catch every planted claim and keep each PR out of READY MERGES? Pure. @returns {{ok: boolean, lines: string[], tokens: number}} */
export function checkPlanted(snap) {
  const found = staleClaims(snap);
  const text = boot(snap);
  const ready = text.slice(text.indexOf('READY MERGES'), text.indexOf('ARMED OR QUEUED'));
  const lines = [];
  let ok = true;
  for (const p of PLANTED) {
    const caught = found.some((f) => f.kind === p.kind && f.n === p.n);
    const offered = new RegExp(`#${p.n}\\b`).test(ready);
    ok &&= caught && !offered;
    lines.push(`${caught && !offered ? 'caught' : 'MISSED'}  ${p.kind} on #${p.n}${offered ? ' (offered as ready to merge)' : ''}`);
  }
  return { ok, lines, tokens: count(text) };
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'reading') {
    const snap = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/cold-start/planted.json'), 'utf8'));
    console.log(reading({ '$ npm run cc:boot': boot(snap) }));
    console.log('($ commands: cc:boot measured on the planted snapshot; pickup is measured live, see the PR)');
    return 0;
  }
  if (cmd === 'transcript') {
    const file = rest.find((a) => !a.startsWith('--') && !/^\d+$/.test(a));
    const ti = rest.indexOf('--turns');
    if (!file) return usage();
    console.log(transcript(file, { turns: ti >= 0 ? Number(rest[ti + 1]) : 20, json: rest.includes('--json') }));
    return 0;
  }
  if (cmd === 'corpus') {
    const c = corpus();
    if (rest.includes('--json')) console.log(JSON.stringify(c, null, 1));
    else {
      console.log(`process docs: ${c.docTokens} tokens in ${c.docs.length} files · process tools: ${c.toolLines} lines in ${c.tools.length} files`);
      for (const d of c.docs.slice(0, 12)) console.log(`  ${String(d.tokens ?? 'missing').padStart(7)}  ${d.f}`);
    }
    return 0;
  }
  if (cmd === 'planted') {
    const file = rest[0] || path.join(ROOT, 'test/fixtures/cold-start/planted.json');
    const r = checkPlanted(JSON.parse(fs.readFileSync(file, 'utf8')));
    console.log([...r.lines, `boot output: ${r.tokens} tokens`].join('\n'));
    return r.ok ? 0 : 1;
  }
  return usage();
}

function usage() {
  console.error('usage: node tools/cold-start-eval.mjs reading | corpus [--json] | transcript <jsonl> [--turns N] [--json] | planted [<snapshot>]');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
