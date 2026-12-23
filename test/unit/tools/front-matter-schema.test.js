// tools/build-front-matter-schema.js derives a JSON Schema from lib/core/deck-settings.js. Both
// arms: the decks we ship validate, and the §3.2 probes do not.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Ajv = require('ajv/dist/2020');
const { buildSchema, checkLayoutFieldNames } = require('../../../tools/build-front-matter-schema.js');

const validate = new Ajv({ allErrors: true, strict: false }).compile(buildSchema());

test('a deck using registers, flags, a map and a plugin register validates', () => {
  const ok = validate({ marp: true, palette: 'cuoio', size: '4K', finish: 'halo 40 clear', 'card-tag': 'neutral band center', 'card-lift': 'on', pagination: true, terms: { SQL: 'sequel' }, icon: 'bare', plugins: ['icons'] });
  assert.ok(ok, JSON.stringify(validate.errors));
});

test('each probe is refused', () => {
  for (const bad of [{ finsh: 'halo' }, { palettee: 'x' }, { size: 'huge' }, { 'card-lift': 'maybe' }, { 'card-tag': 'neutral sideways' }, { backdrop: 40 }, { finish: 'halo 40 clear extra' }]) { // rename-vocabulary: keep
    assert.equal(validate(bad), false, JSON.stringify(bad));
  }
});

test('palette: and finish: stay open for installed and saved ones, as the readers are', () => {
  assert.ok(validate({ palette: 'my-brand', finish: 'finish-my-saved' }));
  assert.ok(validate({ finish: 'finish-my-saved 40 clear' }), 'a saved finish takes a strength and a mask too');
  assert.ok(validate({ finish: 40 }), 'YAML reads a lone strength as a number');
});

// LFM 1.0 §2.1 and spec/EXTENDING-1.0.md §3–§4: the schema is the settings registry. A prefixed key belongs to a
// plugin and validates; an unprefixed unknown key still does not. Each key names its LFM part, and no pre-1.0 key
// appears. Failing arms: drop `patternProperties` and the first test fails; put a pre-1.0 key back and the second fails.
test('a prefixed plugin key validates; a dotless or uppercase one does not', () => {
  assert.ok(validate({ palette: 'indaco', 'acme.tally': 3, 'acme.notes': { a: 1 } }), JSON.stringify(validate.errors));
  for (const bad of [{ acmetally: 3 }, { 'Acme.tally': 3 }, { 'a.b.c': 1 }]) assert.equal(validate(bad), false, JSON.stringify(bad));
});

test('every key names its LFM part, and no pre-1.0 key is published', () => {
  const schema = buildSchema();
  const parts = new Set(['core', 'presentation', 'notation', 'lens', 'timing', 'application']);
  for (const [key, prop] of Object.entries(schema.properties)) assert.ok(parts.has(prop['x-lattice-profile']), `${key}: ${prop['x-lattice-profile']}`);
  assert.equal(schema.properties.lfm['x-lattice-profile'], 'core');
  assert.equal(schema.properties.pace['x-lattice-profile'], 'timing');
  const { RETIRED_DECK_KEYS } = require('../../../lib/authoring/retired-deck-keys.js');
  for (const { key } of RETIRED_DECK_KEYS) assert.equal(schema.properties[key], undefined, `${key} is pre-1.0`);
  for (const prop of Object.values(schema.properties)) assert.equal(prop.deprecated, undefined);
});

// Lint reads the same pattern the registry publishes (lib/core/deck-settings.js PREFIXED_KEY), so the two cannot
// disagree. Failing arm: drop the dot from lint-core's key pattern and `a.b.c` goes unreported again.
test('lint: a well-formed prefixed key is quiet, a malformed one is unknown-key, and a repeat is duplicate-key', () => {
  const { lintText } = require('../../../lib/authoring/lint');
  const rules = (fm) => lintText(`---\n${fm}\n---\n\n# Hi\n`).filter((f) => f.rule === 'unknown-key' || f.rule === 'duplicate-key').map((f) => `${f.rule}:${f.classToken ?? ''}`);
  assert.deepEqual(rules('acme.tally: 3'), []);
  for (const bad of ['Acme.Tally', 'a.b.c', 'acme_x.y']) assert.deepEqual(rules(`${bad}: 3`), [`unknown-key:${bad}`]);
  assert.equal(rules('acme.tally: 1\nacme.tally: 2').filter((r) => r.startsWith('duplicate-key')).length, 1);
});

// LFM §2.3's name gate: a bare record word names a layout, so no NEW layout may share a field's name. Both arms: the
// shipped registry passes with exactly the eight grandfathered clashes, a new clash fails, and a fixed one must leave
// the grandfather list.
test('layout names and record field names stay disjoint, but for the eight grandfathered keys', () => {
  const keys = Object.keys(buildSchema().properties);
  assert.deepEqual(checkLayoutFieldNames(keys), ['agenda', 'closing', 'code', 'glossary', 'image', 'math', 'title', 'video']);
  // A front-matter key named after a layout (`bar`, a chart kind) is a new clash.
  assert.throws(() => checkLayoutFieldNames([...keys, 'bar']), /a layout and a record field share a name: `bar`/);
  // A grandfathered key that stops clashing must leave the list.
  assert.throws(() => checkLayoutFieldNames(keys.filter((k) => k !== 'glossary')), /`glossary` no longer clashes/);
});
