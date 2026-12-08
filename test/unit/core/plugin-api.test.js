// The plugin contract version check (spec/LPM-1.0.md §4.1, §13), shared by the build's resolver and both doors.
// Failing arm: make apiRefusal return null for every value and the newer-minor and other-major rows fail.
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('a plugin of this contract runs; a newer minor or another major says a newer Lattice is needed', async () => {
  const { apiRefusal, API_MAJOR, API_MINOR } = await import('../../../lib/core/plugin-api.mjs');
  assert.equal(apiRefusal(1), null);
  assert.equal(apiRefusal(`${API_MAJOR}.${API_MINOR}`), null);
  assert.match(apiRefusal(`${API_MAJOR}.${API_MINOR + 1}`), /needs a newer Lattice/);
  assert.match(apiRefusal('2.0'), /needs a newer Lattice/);
  assert.match(apiRefusal(2), /needs a newer Lattice/, 'the next major, written as this one is');
  for (const bad of [0, -1, 1.5, '1', '1.01', '01.0', '1.0.0', '1.x', null, undefined]) assert.match(apiRefusal(bad), /names the contract as 1 or "1\.N"/, String(bad));
});

test('the build refuses a built-in plugin of a newer minor, by name', () => {
  const { resolvePlugins } = require('../../../lib/plugins/resolve.js');
  const manifest = { type: 'plugin', format: 1, name: 'later', api: '1.9', title: 'Later', description: 'Later.', contributes: { diagnostics: { 'later/x': 'X.' } } };
  const { errors } = resolvePlugins([{ manifest, folder: 'later', exports: {} }]);
  assert.ok(errors.some((e) => /plugin "later": .*needs a newer Lattice/.test(e)), errors.join('\n'));
});
