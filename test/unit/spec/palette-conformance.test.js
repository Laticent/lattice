
// The theme contract's shared test cases (spec/conformance/palette/) on the reference
// implementation, the arm that bites, and the spec's token table held to the code.
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { listCases, runCase } = require('../../../tools/palette-conformance.js');
const { REQUIRED_TOKENS } = require('../../../lib/palette/derive.js');
const { ENGINE_DEFAULTED_TOKENS, FALLBACK_ONLY_TOKENS, CORE_CONTRAST_RULES } = require('../../../lib/palette/gate.js');

const cases = listCases();

describe('theme conformance: every shared case passes on the reference implementation', () => {
  test('cases cover the token contract, light and dark, the contrast rules, the manifest and the refusals', () => {
    const sections = new Set(cases.map((c) => String(c.section)));
    for (const s of ['4.1', '4.2', '4.3', '5', '6']) assert.ok(sections.has(s), `§${s} has a case`);
  });
  test('every contrast rule in §4.3 has a case that fails it', () => {
    const failing = new Set(cases.flatMap((c) => c.expect.errors ?? []));
    for (const rule of [...new Set(CORE_CONTRAST_RULES.map((r) => r.rule)), 'contrast-conditional', 'contrast-scoped']) assert.ok(failing.has(rule), `no case fails ${rule}`);
  });
  for (const c of cases) test(`${c.kind} · ${c.name}`, () => assert.deepEqual(runCase(c), []));
});

describe('theme conformance: a wrong expectation fails (the arm that bites)', () => {
  for (const c of cases) {
    test(`${c.kind} · ${c.name}`, () => {
      const expect = structuredClone(c.expect);
      if ('valid' in expect) expect.valid = !expect.valid;
      else expect.ok = !expect.ok;
      assert.ok(runCase({ ...c, expect }).length, 'a flipped verdict still passed');
    });
  }
});

describe('spec/PALETTE-1.0.md §4.1 names exactly the tokens the code requires', () => {
  const spec = fs.readFileSync(path.join(__dirname, '../../../spec/PALETTE-1.0.md'), 'utf8');
  const table = spec.slice(spec.indexOf('| Group | Tokens |'), spec.indexOf('† OPTIONAL:'));
  const listed = [...table.matchAll(/`--([a-z0-9_-]+)`( [†‡*])?/g)].map((m) => ({ name: m[1], mark: (m[2] || '').trim() }));
  const required = Object.values(REQUIRED_TOKENS).flatMap((g) => [...g]);

  test('the same names, none missing and none extra', () => {
    assert.deepEqual(listed.map((t) => t.name).sort(), [...required].sort());
  });
  test('† marks exactly the defaulted tokens, and the table carries no other mark', () => {
    assert.deepEqual(listed.filter((t) => t.mark === '†').map((t) => t.name).sort(), Object.keys(ENGINE_DEFAULTED_TOKENS).sort());
    // A 1.0 spec has no "added in 1.0" tier: every unmarked token is simply required, so no ‡ or * appears.
    assert.deepEqual(listed.filter((t) => t.mark && t.mark !== '†').map((t) => `${t.mark} ${t.name}`), []);
    assert.deepEqual(Object.keys(FALLBACK_ONLY_TOKENS), [], 'a fallback-only token needs a mark and a rule in the spec first');
  });
  test('the † defaults the spec states are the ones a reader paints', () => {
    // The spec gives each optional token's default as another token ("`--on-accent-soft` the value of `--accent`"), so
    // another reader can supply it. The reference implementation's base sheet must default each to exactly that token.
    const noteStart = spec.indexOf('† OPTIONAL:');
    const note = spec.slice(noteStart, spec.indexOf('\n\n', noteStart));
    const stated = Object.fromEntries([...note.matchAll(/`--([a-z0-9-]+)` the value of `--([a-z0-9-]+)`/g)].map((m) => [m[1], m[2]]));
    assert.deepEqual(Object.keys(stated).sort(), Object.keys(ENGINE_DEFAULTED_TOKENS).sort(), 'the note names every † token');
    const base = fs.readFileSync(path.join(__dirname, '../../../lib/base/base.tokens.css'), 'utf8');
    for (const [token, from] of Object.entries(stated)) {
      assert.match(base, new RegExp(`--${token}:\\s*var\\(--${from}\\);`), `--${token} defaults to --${from} in lib/base/base.tokens.css`);
    }
  });
});
