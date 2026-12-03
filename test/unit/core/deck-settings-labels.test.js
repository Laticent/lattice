
// A key's display name lives on its own row in lib/core/deck-settings.js (`label`, and
// `axisLabels` for a key with axes), so adding, renaming or retiring a key carries its label in
// the same edit. The Studio's settings rows and the `studio:` paths in the prose read it through
// `settingLabel`. These tests fail both ways: a live key with no label, and a label left on a
// row that is no longer live (engineering/decisions/2026-11-21-plain-english-key-renames.md §D3).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DECK_SETTINGS, settingLabel } = require('../../../lib/core/deck-settings');
const { DECK_SETTING_PROSE, withProse } = require('../../../lib/core/deck-settings.prose');

const live = DECK_SETTINGS.filter((r) => r.kind !== 'retired');
const retired = DECK_SETTINGS.filter((r) => r.kind === 'retired');

test('every live key has a label, and no retired key keeps one', () => {
  assert.deepEqual(live.filter((r) => typeof r.label !== 'string' || !r.label.trim()).map((r) => r.key), []);
  assert.deepEqual(retired.filter((r) => r.label || r.axisLabels).map((r) => r.key), []);
});

test('only a key that takes one word per axis names axes, and each one it names has a word', () => {
  assert.deepEqual(live.filter((r) => r.axisLabels && r.kind !== 'axis').map((r) => r.key), []);
  for (const r of live.filter((x) => x.axisLabels)) {
    for (const [axis, word] of Object.entries(r.axisLabels)) assert.ok(word.trim(), `${r.key}: the ${axis} axis has a word`);
  }
});

test('settingLabel reads the row and refuses to guess', () => {
  assert.equal(settingLabel('card-lift'), 'Card Lift');
  assert.equal(settingLabel('ai-lang'), 'AI Language');
  assert.equal(settingLabel('backdrop', 'strength'), 'Strength');
  assert.throws(() => settingLabel('no-such-key'), /no label for the key "no-such-key"/);
  assert.throws(() => settingLabel('logo-finish'), /no label for the key "logo-finish"/, 'a retired key has no label');
  assert.throws(() => settingLabel('card-lift', 'color'), /no label for the "color" axis of "card-lift"/);
});

test('every studio path names its row from the row, with no token left unfilled', () => {
  const rows = withProse(DECK_SETTINGS);
  assert.deepEqual(rows.filter((r) => r.studio && /[{}]/.test(r.studio)).map((r) => r.key), []);
  assert.equal(rows.find((r) => r.key === 'card-lift').studio, 'Look → Card Lift');
  assert.equal(rows.find((r) => r.key === 'backdrop').studio, 'Look → Backdrop (Strength · Mask)');
  assert.match(DECK_SETTING_PROSE['card-lift'].studio, /\{label\}/, 'the source path is written with the token');
  // A token on a row with no label fails loudly instead of printing a brace.
  assert.throws(() => withProse([{ key: 'card-lift', kind: 'register' }]), /names \{label\}, and the row has none/);
});
