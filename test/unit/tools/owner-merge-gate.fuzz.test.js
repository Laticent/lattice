/**
 * Fuzz: the merge gate's word and answer parsing (.claude/hooks/owner-merge-gate.mjs), against
 * generated and mutated inputs (owner's request via the command center, 2026-11-29: "discovery
 * testing so the fleet scales without jank").
 *
 * Every generated case carries what it SHOULD do, so a finding is one of two things: a valid
 * approval the gate rejects, or an approval the gate accepts that the owner never gave.
 * Mutations: case, extra whitespace, trailing marks, smart quotes, zero-width and bidi marks,
 * lookalike letters (Cyrillic, Greek, fullwidth), prose after the question prefix, holding
 * words inside labels, and multi-select joins. The rules the oracle encodes:
 *   - starting a grant ("auto on", "good night", "merge #N") survives case, spacing, a trailing
 *     mark, invisible marks and fullwidth forms, and never a lookalike letter (fail closed);
 *   - stopping auto mode, and a holding word in a chosen label or description, survives
 *     everything, lookalikes and smart quotes included (fail closed);
 *   - prose after "Which PRs should merge?" never changes the answer; a lookalike in the prefix
 *     approves nothing;
 *   - a multi-select answer approves exactly the labels it joins with ", ", in any order.
 * Seeded and deterministic (HARD RULE #32). test/fixtures/owner-merge-gate-fuzz.json holds the
 * inputs that were findings once; each runs first, every time.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..', '..', '..');
const HOOK = path.join(REPO, '.claude', 'hooks', 'owner-merge-gate.mjs');
const CORPUS = JSON.parse(fs.readFileSync(path.join(REPO, 'test', 'fixtures', 'owner-merge-gate-fuzz.json'), 'utf8'));
const SEED = 20261129;
const N = 400;

let decide;
let answerApproves;
before(async () => {
  ({ decide, answerApproves } = await import(HOOK));
});

/** mulberry32: a small seeded generator, so every run draws the same cases. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, xs) => xs[Math.floor(r() * xs.length)];

const LOOKALIKE = { a: 'а', e: 'е', o: 'о', p: 'р', c: 'с', x: 'х', i: 'і', y: 'у', n: 'п', h: 'һ', l: 'ӏ', t: 'т' };
const FULLWIDTH = (ch) => String.fromCharCode(ch.charCodeAt(0) + 0xfee0);
const INVISIBLE = ['​', '‌', '‍', '⁠', '﻿', '‎', '‪'];

const fullwidth = (r, s) => {
  const at = [...s].map((c, i) => (/[a-z0-9]/i.test(c) ? i : -1)).filter((i) => i >= 0);
  const i = pick(r, at);
  return s.slice(0, i) + FULLWIDTH(s[i]) + s.slice(i + 1);
};
/** Mutations that keep the owner's meaning for a word that STARTS a grant. */
const keep = {
  fullwidth,
  case: (r, s) => [...s].map((c) => (r() < 0.5 ? c.toUpperCase() : c.toLowerCase())).join(''),
  spaces: (r, s) => `${r() < 0.5 ? ' ' : ''}${s.replace(/ /g, () => ' '.repeat(1 + Math.floor(r() * 3)))}${r() < 0.5 ? '  ' : ''}`,
  mark: (r, s) => s + pick(r, ['.', '!', '..']),
  invisible: (r, s) => {
    const at = 1 + Math.floor(r() * (s.length - 1));
    return s.slice(0, at) + pick(r, INVISIBLE) + s.slice(at);
  },
};
/** Mutations that change the letters: a lookalike or fullwidth letter is not the word. */
const swap = {
  lookalike: (r, s) => {
    const at = [...s].map((c, i) => (LOOKALIKE[c.toLowerCase()] ? i : -1)).filter((i) => i >= 0);
    if (!at.length) return null;
    const i = pick(r, at);
    return s.slice(0, i) + LOOKALIKE[s[i].toLowerCase()] + s.slice(i + 1);
  },
};
const mutate = (r, s, table) => {
  const names = Object.keys(table);
  let out = s;
  for (let k = 0, n = 1 + Math.floor(r() * 2); k < n; k++) out = table[pick(r, names)](r, out) ?? out;
  return out;
};

// The harness stamps every row; the gate refuses an approval it cannot date.
const human = (text) => ({ type: 'user', origin: { kind: 'human' }, message: { content: text }, timestamp: new Date().toISOString() });
// A typed "merge #N" binds to the head the session showed before it (design v4 phase 1), so each
// transcript opens with the command center and a digest that shows #3359.
const fleet = [
  human('<command-message>fleet</command-message>\n<command-name>/fleet</command-name>'),
  { type: 'assistant', message: { content: [{ type: 'text', text: '🚦 Merge digest\n#3359 — head 43591f0 — green — VERY HIGH' }] } },
];
const yes = () => ({ eligible: true, reasons: [] });
const ASK = 'toolu_fuzz';
const asked = { type: 'assistant', message: { content: [{ type: 'tool_use', id: ASK, name: 'AskUserQuestion', input: {} }] } };
const answer = (questions, answers) => ({
  type: 'user',
  permissionDecision: { source: 'user_temporary' },
      timestamp: new Date().toISOString(),
  message: { content: [{ type: 'tool_result', tool_use_id: ASK, content: 'ok' }] },
  toolUseResult: { questions, answers },
});
const approves = (question, options, chosen) => [...answerApproves({ questions: [{ question, options }], answers: { [question]: chosen } })].sort((a, b) => a - b);

const HOLDS = ["don't", 'do not', 'not', 'no', 'hold', 'wait', 'except', 'but', 'skip', 'never', "won't"];
const SMART = (s) => s.replace(/'/g, pick(rng(s.length), ['’', '‘', 'ʼ', '′']));
const PROSE = ['CI is green with no conflicts.', 'Nothing else is waiting.', 'Not all are ready; hold the rest.', 'Only one is ready.', "Don't worry about #9.", 'None of these touch CSS.'];

function check(cases) {
  const findings = cases.filter((c) => c.got !== c.want);
  assert.deepEqual(findings.map(({ kind, input, want, got }) => ({ kind, input: JSON.stringify(input), want, got })), []);
}

describe('owner-merge-gate fuzz (seeded)', () => {
  test('the committed corpus: every input that was once a finding', () => {
    const cases = CORPUS.map((c) => {
      if (c.kind === 'label') return { ...c, got: approves('Which PRs should merge?', [{ label: c.input, ...(c.description ? { description: c.description } : {}) }], c.input).join() };
      if (c.kind === 'typed') return { ...c, got: String(decide([...fleet, ...c.input.map(human)], 3359, yes).allow) };
      throw new Error(`unknown corpus kind ${c.kind}`);
    });
    check(cases);
  });

  test('starting a grant survives case, spacing, marks, invisible marks and fullwidth forms, never a lookalike', () => {
    const r = rng(SEED);
    const cases = [];
    for (let k = 0; k < N; k++) {
      const word = pick(r, ['auto on', 'merge #3359']);
      const kept = mutate(r, word, keep);
      cases.push({ kind: 'start-kept', input: kept, want: 'true', got: String(decide([...fleet, human(kept)], 3359, yes).allow) });
      const swapped = mutate(r, word, swap);
      if (swapped !== word) cases.push({ kind: 'start-swapped', input: swapped, want: 'false', got: String(decide([...fleet, human(swapped)], 3359, yes).allow) });
    }
    check(cases);
  });

  test('"good night" after /desk-night: kept forms arm it, lookalikes do not', () => {
    const r = rng(SEED + 1);
    const at = (row, ts) => ({ ...row, timestamp: ts });
    const opened = at(human('<command-message>desk-night</command-message>\n<command-name>/desk-night</command-name>'), '2026-11-22T01:00:00Z');
    const NOW = Date.parse('2026-11-22T03:00:00Z');
    const cases = [];
    for (let k = 0; k < N; k++) {
      const word = pick(r, ['good night', 'afk']);
      const kept = mutate(r, word, keep);
      cases.push({ kind: 'night-kept', input: kept, want: 'true', got: String(decide([opened, at(human(kept), '2026-11-22T02:00:00Z')], 3359, yes, NOW).allow) });
      const swapped = mutate(r, word, swap);
      if (swapped !== word) cases.push({ kind: 'night-swapped', input: swapped, want: 'false', got: String(decide([opened, at(human(swapped), '2026-11-22T02:00:00Z')], 3359, yes, NOW).allow) });
    }
    check(cases);
  });

  test('stopping auto mode survives every mutation, lookalikes included', () => {
    const r = rng(SEED + 2);
    const cases = [];
    for (let k = 0; k < N; k++) {
      const word = pick(r, ['auto off', 'hold all', 'stop', 'pause merging', 'auto-off now']);
      const said = mutate(r, mutate(r, word, keep), r() < 0.5 ? swap : keep);
      cases.push({ kind: 'stop', input: said, want: 'false', got: String(decide([...fleet, human('auto on'), human(said)], 3359, yes).allow) });
    }
    check(cases);
  });

  test('"turbo on": kept forms arm it, lookalikes do not; every mutated stop ends it', () => {
    const r = rng(SEED + 7);
    const NOW = Date.parse('2026-11-30T12:00:00Z');
    const low = { at: '2026-11-30T11:30:00Z', utilization: 0.31 };
    const typed = (t) => ({ ...human(t), timestamp: '2026-11-30T10:00:00Z' });
    const cases = [];
    for (let k = 0; k < N; k++) {
      const kept = mutate(r, 'turbo on', keep);
      cases.push({ kind: 'turbo-kept', input: kept, want: 'true', got: String(decide([...fleet, typed(kept)], 3359, yes, NOW, low).allow) });
      const swapped = mutate(r, 'turbo on', swap);
      if (swapped !== 'turbo on') cases.push({ kind: 'turbo-swapped', input: swapped, want: 'false', got: String(decide([...fleet, typed(swapped)], 3359, yes, NOW, low).allow) });
      const word = pick(r, ['turbo off', 'auto off', 'hold all', 'stop', 'turbo-off now']);
      const said = mutate(r, mutate(r, word, keep), r() < 0.5 ? swap : keep);
      cases.push({ kind: 'turbo-stop', input: said, want: 'false', got: String(decide([...fleet, typed('turbo on'), human(said)], 3359, yes, NOW, low).allow) });
    }
    check(cases);
  });

  test('a holding word in a chosen label or its description approves nothing, however it is spelled', () => {
    const r = rng(SEED + 3);
    const cases = [];
    for (let k = 0; k < N; k++) {
      let hold = pick(r, HOLDS);
      hold = pick(r, [(s) => s, SMART, (s) => mutate(r, s, keep), (s) => mutate(r, s, swap)])(hold);
      const where = r() < 0.5 ? 'label' : 'description';
      const label = where === 'label' ? `merge #3359 ${hold} yet` : 'merge #3359 vault';
      const option = where === 'label' ? { label } : { label, description: `${hold} yet, CI flaky` };
      cases.push({ kind: `hold-${where}`, input: option, want: '', got: approves('Which PRs should merge?', [option], label).join() });
    }
    check(cases);
  });

  test('prose after the prefix never changes the answer; a lookalike in the prefix approves nothing', () => {
    const r = rng(SEED + 4);
    const cases = [];
    for (let k = 0; k < N; k++) {
      const prose = Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(r, PROSE)).join(' ');
      const options = [{ label: 'merge #3359 vault, VERY HIGH' }, { label: 'merge #3360 docs, HIGH' }];
      const q = `${mutate(r, 'Which PRs should merge?', { case: keep.case, spaces: keep.spaces })} ${prose}`;
      cases.push({ kind: 'prose', input: q, want: '3359', got: approves(q, options, options[0].label).join() });
      const bad = `${mutate(r, 'Which PRs should merge?', swap)} ${prose}`;
      if (!bad.startsWith('Which PRs should merge?')) cases.push({ kind: 'prefix-swapped', input: bad, want: '', got: approves(bad, options, options[0].label).join() });
    }
    check(cases);
  });

  test('a multi-select answer approves exactly the labels it joins, in any order', () => {
    const r = rng(SEED + 5);
    const cases = [];
    const options = [3359, 3360, 3361].map((n) => ({ label: `merge #${n} pr ${n}, VERY HIGH` }));
    for (let k = 0; k < N; k++) {
      const chosen = options.filter(() => r() < 0.6);
      if (!chosen.length) continue;
      const order = [...chosen].sort(() => r() - 0.5);
      const sep = pick(r, [', ', ', ', ', ', ',', ' , ', '; ', ' and ']);
      const joined = order.map((o) => o.label).join(sep);
      const valid = sep === ', ' || order.length === 1;
      const want = valid ? order.map((o) => Number(/#(\d+)/.exec(o.label)[1])).sort((a, b) => a - b).join() : '';
      cases.push({ kind: 'join', input: joined, want, got: approves('Which PRs should merge?', options, joined).join() });
    }
    check(cases);
  });

  test('an answer to a question with prose that holds a PR, under auto mode, still holds it', () => {
    const r = rng(SEED + 6);
    const cases = [];
    for (let k = 0; k < N / 4; k++) {
      const free = mutate(r, pick(r, ['not 3359, it is broken', 'hold #3359', 'skip 3359 for now']), keep);
      const q = 'Which PRs should merge?';
      const rows = [...fleet, human('auto on'), asked, answer([{ question: q, options: [{ label: 'merge #3360' }] }], { [q]: free })];
      cases.push({ kind: 'auto-free-text', input: free, want: 'false', got: String(decide(rows, 3359, yes).allow) });
    }
    check(cases);
  });
});
