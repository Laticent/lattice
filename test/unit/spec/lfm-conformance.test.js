
// LFM's shared test cases (spec/conformance/lfm/) run against the reference
// implementation. The second describe is the failing arm: every level of every
// case is broken on purpose, and the runner must say so. A case that cannot fail
// is not a test case.
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { LINT_DIR, listCases, readCase, runCase } = require('../../../tools/lfm-conformance.js');

// The spec's cases, then the linter's (test/fixtures/lint-cases/): rule IDs and exact findings are the linter's,
// so they live beside its tests, not in the spec (owner, 2026-12-05). Both run through the same adapter.
const specCases = listCases().map((n) => readCase(n));
const lintCases = listCases(LINT_DIR).map((n) => ({ ...readCase(n, LINT_DIR), name: `lint/${n}` }));
const cases = [...specCases, ...lintCases];

describe('LFM conformance: every shared case passes on the reference implementation', () => {
  test('the folder holds cases for every section of LFM §2 to §6 that a deck can show', () => {
    const sections = new Set(cases.map((c) => c.expect.section));
    for (const s of ['2.1', '2.2', '2.3', '2.4', '3.1', '3.2', '3.3', '4.2', '5.1', '6.1']) assert.ok(sections.has(s), `§${s} has a case`);
  });
  const l2 = (e) => Boolean(e.L2) || (e.rows || []).some((r) => r.L2);
  test('the spec\'s L2 check catches a case or a row that pins a finding (failing arm)', () => {
    assert.ok(l2({ L2: { findings: [] } }));
    assert.ok(l2({ rows: [{ name: 'a', source: '', L1: {} }, { name: 'b', source: '', L2: { findings: [] } }] }));
    assert.ok(!l2({ L1: {}, rows: [{ name: 'a', source: '', L1: {} }] }));
  });
  test('the spec\'s cases pin no linter findings; the linter\'s cases do', () => {
    assert.deepEqual(specCases.filter((c) => l2(c.expect)).map((c) => c.name), []);
    assert.ok(lintCases.length >= 10 && lintCases.every((c) => l2(c.expect)), 'test/fixtures/lint-cases/ lost its cases');
  });
  test('every case is an LFM 1.0 case and cites a section LFM 1.0 has', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const spec = fs.readFileSync(path.join(__dirname, '../../../spec/LFM-1.0.md'), 'utf8');
    for (const c of cases) {
      assert.equal(c.expect.spec, 'LFM-1.0', `${c.name} says ${c.expect.spec}`);
      const s = c.expect.section;
      const heading = s === 'A' ? /^## Appendix A\b/m : new RegExp(`^#{2,3} ${s.replace('.', '\\.')}\\s`, 'm');
      assert.match(spec, heading, `${c.name} cites §${s}, which LFM 1.0 does not have`);
    }
  });
  for (const c of cases) {
    test(c.name, () => assert.deepEqual(runCase(c), []));
  }
});

// One wrong answer per level the expectation checks. Returns the broken copies.
function broken(expect) {
  const out = [];
  if (expect.L0) {
    const e = structuredClone(expect);
    e.L0.visible = [...(e.L0.visible || []), 'NEVER RENDERED'];
    out.push(['L0', e]);
  }
  if (expect.L1) {
    const e = structuredClone(expect);
    if (e.L1.slides?.length) { const k = Object.keys(e.L1.slides[0])[0]; e.L1.slides[0][k] = 'WRONG'; }
    else if (e.L1.deck) { const k = Object.keys(e.L1.deck)[0]; e.L1.deck[k] = 'WRONG'; }
    else e.L1.slideCount += 1;
    out.push(['L1', e]);
  }
  if (expect.L2) {
    const e = structuredClone(expect);
    e.L2.findings = [...e.L2.findings, { rule: 'phantom', severity: 'error', slide: 1 }];
    out.push(['L2', e]);
  }
  return out;
}

describe('LFM conformance: a wrong expectation fails (the arm that bites)', () => {
  const wrong = (c, level, mutate) => {
    const expect = structuredClone(c.expect);
    mutate(expect[level]);
    return runCase({ ...c, expect });
  };
  for (const c of cases.filter((x) => x.expect.rows)) {
    test(`${c.name} · every row, every level`, () => {
      const missed = [];
      for (const row of c.expect.rows) {
        for (const [level, e] of broken(row)) {
          if (!runCase({ name: row.name, source: row.source, expect: e }).length) missed.push(`${row.name} · ${level}`);
        }
      }
      assert.deepEqual(missed, []);
    });
  }
  for (const c of cases.filter((x) => !x.expect.rows)) {
    if (c.expect.L0) {
      test(`${c.name} · L0`, () => {
        assert.ok(wrong(c, 'L0', (e) => { e.visible = [...(e.visible || []), 'NEVER RENDERED']; }).length);
      });
    }
    if (c.expect.L1) {
      test(`${c.name} · L1`, () => {
        assert.ok(wrong(c, 'L1', (e) => {
          if (e.slides?.length) { const k = Object.keys(e.slides[0])[0]; e.slides[0][k] = 'WRONG'; }
          else if (e.deck) { const k = Object.keys(e.deck)[0]; e.deck[k] = 'WRONG'; }
          else e.slideCount += 1;
        }).length);
      });
    }
    if (c.expect.L2) {
      test(`${c.name} · L2`, () => {
        assert.ok(wrong(c, 'L2', (e) => { e.findings = [...e.findings, { rule: 'phantom', severity: 'error', slide: 1 }]; }).length);
      });
    }
  }
});

describe('LFM 1.0 §4.2: the settings registry accepts every value each register reads', () => {
  // LFM 1.0 publishes the registers as a registry (dist/schemas/front-matter.schema.json, built by
  // tools/build-front-matter-schema.js from lib/core/deck-settings.js), not a table in its prose. The KEYS come from
  // the engine's table (every row marked `spec: '4.2'` that takes words from a list, plugin registers included), so a
  // register the engine reads cannot be missing from the registry, and each value the engine accepts must validate.
  // The hand-kept map this replaced named 26 keys and missed four (spectrum-card, spectrum-card-edge, spectrum-trim,
  // avatar). Failing arm: drop a value from a register's resolver in the schema builder and its row goes red.
  const Ajv = require('ajv/dist/2020');
  const { buildVocab } = require('../../../lib/authoring/lint.js');
  const { withPluginRegisters, settingValues } = require('../../../lib/core/deck-settings.js');
  const { buildSchema } = require('../../../tools/build-front-matter-schema.js');
  const vocab = buildVocab();
  const schema = buildSchema();
  const validate = new Ajv({ strict: false }).compile(schema);
  const governed = withPluginRegisters(vocab.pluginRegisters).filter((r) => r.spec === '4.2' && (r.kind === 'register' || r.kind === 'axis'));
  test('the engine table governs at least the 30 registers LFM 1.0 §4.2 names (reach)', () => {
    assert.ok(governed.length >= 30, `only ${governed.length} rows`);
  });
  for (const row of governed) {
    test(`${row.key}:`, () => {
      assert.ok(Object.hasOwn(schema.properties, row.key), `the registry has an entry for ${row.key}`);
      const names = settingValues(row, vocab);
      assert.ok(names?.length, `${row.key}: has a value list`);
      const refused = [...names].map(String).filter((v) => !validate({ [row.key]: v }));
      assert.deepEqual(refused, [], `the registry refuses values the engine reads for ${row.key}`);
    });
  }
});
