// The plugin contract's shared test cases (spec/conformance/plugin/) on the reference implementation, and the arm
// that bites: every case fails when its expected verdict is flipped.
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { listCases, runCase } = require('../../../tools/plugin-conformance.js');

const cases = listCases();

describe('plugin conformance: every shared case passes on the reference implementation', () => {
  test('cases cover the manifest, the sandboxed profile and the channels', () => {
    const sections = new Set(cases.map((c) => String(c.section)));
    for (const s of ['3.1', '5.1', '6.1', '6.2', '6.3', '6.4', '6.5', '10']) assert.ok(sections.has(s), `§${s} has a case`);
    assert.ok(cases.some((c) => c.expect.door === 'admit'), 'a case the door admits');
    assert.ok(cases.some((c) => c.expect.door === 'refuse'), 'a case the door refuses');
    assert.deepEqual(cases.filter((c) => c.expect.door === 'refuse' && !c.expect.reason).map((c) => c.name), [], 'every refuse case names its rule');
  });
  for (const c of cases) test(c.name, () => assert.deepEqual(runCase(c), []));
});

describe('plugin conformance: a wrong expectation fails (the arm that bites)', () => {
  for (const c of cases) {
    test(c.name, () => {
      const expect = structuredClone(c.expect);
      for (const k of Object.keys(expect)) {
        if (k === 'valid') expect.valid = !expect.valid;
        if (k === 'door') expect.door = expect.door === 'admit' ? 'refuse' : 'admit';
        if (k === 'reason') expect.reason = '^a refusal no door writes$';
        if (k === 'consent') expect.consent = `${expect.consent.slice(0, -1)}${expect.consent.endsWith('0') ? '1' : '0'}`;
      }
      assert.ok(runCase({ ...c, expect }).length, 'a flipped verdict still passed');
    });
  }
});
