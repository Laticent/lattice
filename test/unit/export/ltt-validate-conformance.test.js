// LTT 1.0's version, closed-core, unit and field-name rules (spec/LTT-1.0.md §Versions, §The core, §The file), as shared cases a second
// implementation can run: docs/src/lib/battuta/conformance/validate/*.json. Each case names an LTT, whether a 1.x reader
// accepts it, and a phrase each expected problem contains. Failing arm: a validator that accepted every version, or
// one that ignored unknown core fields, turns `newer-major` or `closed-core-field` red; one that read the pre-1.0 `startMs`,
// accepted a fraction or guessed at an unknown unit turns `pre-1-0-field-names`, `fractional-time` or `unknown-unit` red.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '../../../docs/src/lib/battuta/conformance/validate');
const cases = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ file: f, ...JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) }));

test('the version, closed-core, unit and field-name cases exist', () => {
  assert.deepEqual(cases.map((c) => c.file).sort(), [
    'closed-core-field.json',
    'fractional-time.json',
    'newer-major.json',
    'newer-minor-unknown-fields.json',
    'pre-1-0-field-names.json',
    'unit-ns.json',
    'unknown-unit.json',
  ]);
});

for (const c of cases) {
  test(`${c.file}: ${c.name}`, async () => {
    const { validateLtt } = await import('@laticent/battuta');
    const problems = validateLtt(c.ltt);
    assert.equal(problems.length === 0, c.valid, problems.join('\n'));
    for (const phrase of c.problems) assert.ok(problems.some((p) => p.includes(phrase)), `no problem mentions "${phrase}": ${problems.join(' | ')}`);
  });
}
