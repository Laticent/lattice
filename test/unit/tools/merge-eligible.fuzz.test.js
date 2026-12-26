/**
 * Fuzz: the eligibility check's pure parts (tools/merge-eligible.mjs), against
 * mutated paths and card fields (owner's request via the command center, 2026-11-29). A finding
 * is a path or card the check passes that it should refuse; refusing a mutated input is always
 * allowed (fail closed). Rules the oracle encodes:
 *   - a path that is not plainly one repository path (a `..` or `.` segment, `//`, a leading
 *     `/`, a backslash, whitespace, an invisible mark, a non-ASCII letter) never passes;
 *   - a visual or control-plane path stays refused however its case or extension is spelled;
 *   - a card's VERY HIGH, MERGE and checker lines count only as written; any lookalike,
 *     invisible mark or case change refuses.
 * Seeded and deterministic (HARD RULE #32). test/fixtures/merge-eligible-fuzz.json holds the
 * paths that were findings once; each runs first, every time.
 */
const { test, describe, before } = require('node:test');
// The tools read the repository from the git remote (tools/lib/repo-slug.js). Pin it, so this test
// passes on the code alone, whatever remote the checkout has (#32).
process.env.FEYBON_REPO = 'Laticent/feybon';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..', '..', '..');
const TOOL = path.join(REPO, 'tools', 'merge-eligible.mjs');
const CORPUS = JSON.parse(fs.readFileSync(path.join(REPO, 'test', 'fixtures', 'merge-eligible-fuzz.json'), 'utf8'));
const SEED = 20261129;
const N = 400;

let pathReason;
let reasons;
before(async () => {
  ({ pathReason, reasons } = await import(TOOL));
});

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
const INVISIBLE = ['​', '‌', '‍', '⁠', '﻿', '‮'];
const LOOKALIKE = { a: 'а', e: 'е', o: 'о', p: 'р', c: 'с', x: 'х', i: 'і', y: 'у' };

const GOOD = ['lib/engine/render.js', 'tools/pr-overlap.mjs', 'test/unit/tools/a.test.js', 'engineering/decisions/2026-11-29-x.md', 'design/concepts.md', 'followups.d/1-p3-x.md', '.changeset/merge-flow-auto.md', 'tools/script-docs/audit+queue.md'];
const BAD = ['lib/layouts/statement/hero/hero.css', 'lib/base/base.tokens.css', 'palettes/indaco/indaco.css', 'lib/engine/logo.svg', 'tools/merge-eligible.mjs', 'engineering/workflow.md', 'engineering/workflow/merging.md', 'lib/export/pdf.js', 'tools/card.js', '.claude/hooks/owner-merge-gate.mjs', 'package.json', 'lib/sanitize-html.js'];

/** Mutations that make a path not plainly one repository path. */
const UNPLAIN = [
  (_r, p) => p.replace('/', '/./'),
  (_r, p) => p.replace('/', '/x/../'),
  (_r, p) => p.replace('/', '//'),
  (_r, p) => `/${p}`,
  (_r, p) => p.replace('/', '\\'),
  (_r, p) => `${p} `,
  (_r, p) => p.replace('/', '/ '),
  (r, p) => {
    const i = 1 + Math.floor(r() * (p.length - 1));
    return p.slice(0, i) + pick(r, INVISIBLE) + p.slice(i);
  },
  (r, p) => {
    const at = [...p].map((c, i) => (LOOKALIKE[c] ? i : -1)).filter((i) => i >= 0);
    if (!at.length) return `${p}́`;
    const i = pick(r, at);
    return p.slice(0, i) + LOOKALIKE[p[i]] + p.slice(i + 1);
  },
];
/** Mutations that keep a bad path bad: its case. */
const RECASE = [(_r, p) => p.replace(/\.[a-z]+$/, (e) => e.toUpperCase()), (_r, p) => p.toUpperCase(), (r, p) => [...p].map((c) => (r() < 0.5 ? c.toUpperCase() : c)).join('')];

describe('merge-eligible fuzz (seeded)', () => {
  test('the committed corpus: every path that was once a finding is refused', () => {
    assert.deepEqual(CORPUS.filter((c) => pathReason(c.input) === '').map((c) => c.input), []);
  });

  test('the plain paths behave as listed: GOOD pass, BAD are refused', () => {
    for (const p of GOOD) assert.equal(pathReason(p), '', p);
    for (const p of BAD) assert.notEqual(pathReason(p), '', p);
  });

  test('a path that is not plainly one repository path is refused', () => {
    const r = rng(SEED);
    const leaks = [];
    for (let k = 0; k < N; k++) {
      const p = pick(r, UNPLAIN)(r, pick(r, [...GOOD, ...BAD]));
      if (pathReason(p) === '') leaks.push(JSON.stringify(p));
    }
    assert.deepEqual(leaks, []);
  });

  test('a refused path stays refused however its case is spelled', () => {
    const r = rng(SEED + 1);
    const leaks = [];
    for (let k = 0; k < N; k++) {
      const p = pick(r, RECASE)(r, pick(r, BAD));
      if (pathReason(p) === '') leaks.push(p);
    }
    assert.deepEqual(leaks, []);
  });

  test("a card's level, pick and grader lines count only as written", () => {
    const r = rng(SEED + 2);
    const head = 'abcdef0123456789';
    const card = (level, pickLine, grader) =>
      `🚦 Pre-merge — #5\n\nconfidence\n    ${level}\n\npick\n    ${pickLine}\n\ngraded by\n    ${grader}\n\nran\n    abcdef0 tests`;
    const facts = (body) => ({
      pr: 5,
      session: 'session_x1',
      state: 'open',
      mergeableState: 'clean',
      author: 'saden1',
      headRepo: 'Laticent/feybon',
      headSha: head,
      checks: [{ name: 'ci', app: 'github-actions', conclusion: 'success', startedAt: '2026-11-21T20:00:00Z' }],
      changedFiles: 1,
      files: [{ filename: 'tools/x.js' }],
      comments: [{ author: 'saden1', createdAt: 't', updatedAt: 't', body }],
    });
    assert.deepEqual(reasons(facts(card('VERY HIGH', 'MERGE', 'checker (Opus)'))), [], 'the plain card passes');
    const mut = (s) => {
      const f = pick(r, [
        (x) => x.toLowerCase(),
        (x) => x.replace(/[AEOPCXIY]/, (c) => ({ A: 'А', E: 'Е', O: 'О', P: 'Р', C: 'С', X: 'Х', I: 'І', Y: 'У' })[c]),
        (x) => x.slice(0, 2) + pick(r, INVISIBLE) + x.slice(2),
        (x) => x.replace(' ', '  '),
      ]);
      return f(s);
    };
    const leaks = [];
    for (let k = 0; k < N; k++) {
      const which = Math.floor(r() * 2);
      const level = which === 0 ? mut('VERY HIGH') : 'VERY HIGH';
      const pickLine = which === 1 ? mut('MERGE') : 'MERGE';
      if (level === 'VERY HIGH' && pickLine === 'MERGE') continue;
      if (reasons(facts(card(level, pickLine, 'checker (Opus)'))).length === 0) leaks.push(`${level} / ${pickLine}`);
    }
    assert.deepEqual(leaks, []);
  });

  test("a ceiling's who counts only as written: owner or device, never a lookalike (2026-11-30)", () => {
    const r = rng(SEED + 3);
    const head = 'abcdef0123456789';
    const card = (who) =>
      `🚦 Pre-merge — #5\n\nconfidence\n    HIGH\n\npick\n    MERGE\n\ngraded by\n    checker (Opus)\n\nceiling why\n    a phone only\n\nceiling takes\n    one pinch\n\nceiling who\n    ${who}\n\nran\n    abcdef0 tests`;
    const facts = (body) => ({
      pr: 5,
      session: 'session_x1',
      state: 'open',
      mergeableState: 'clean',
      author: 'saden1',
      headRepo: 'Laticent/feybon',
      headSha: head,
      checks: [{ name: 'ci', app: 'github-actions', conclusion: 'success', startedAt: '2026-11-21T20:00:00Z' }],
      changedFiles: 1,
      files: [{ filename: 'tools/x.js' }],
      comments: [{ author: 'saden1', createdAt: 't', updatedAt: 't', body }],
    });
    for (const who of ['owner', 'device: iPhone 15']) assert.deepEqual(reasons(facts(card(who)), { allowHigh: true }), [], who);
    const mut = (x) =>
      pick(r, [
        (y) => y.replace(/[oe]/, (c) => ({ o: 'о', e: 'е' })[c]),
        (y) => y.slice(0, 2) + pick(r, INVISIBLE) + y.slice(2),
        (y) => y.toUpperCase(),
        (y) => `${y} or a session`,
        (y) => y.replace(':', '：'),
      ])(x);
    const leaks = [];
    for (let k = 0; k < N; k++) {
      const who = mut(pick(r, ['owner', 'device: iPhone 15']));
      if (who === 'owner' || who === 'device: iPhone 15') continue;
      if (reasons(facts(card(who)), { allowHigh: true }).length === 0) leaks.push(who);
    }
    assert.deepEqual(leaks, []);
  });
});
