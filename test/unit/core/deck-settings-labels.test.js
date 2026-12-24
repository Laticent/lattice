
// A key's display name lives on its own row in lib/core/deck-settings.js (`label`, and
// `axisLabels` for a key with axes), so adding, renaming or retiring a key carries its label in
// the same edit. The Studio's settings rows and the `studio:` paths in the prose read it through
// `settingLabel`. These tests fail both ways: a live key with no label, and a label left on a
// row that is no longer live (engineering/decisions/2026-11-21-plain-english-key-renames.md §D3).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DECK_SETTINGS, settingLabel } = require('../../../lib/core/deck-settings');
const { DECK_SETTING_PROSE, withProse } = require('../../../lib/core/deck-settings.prose');

const live = DECK_SETTINGS;

test('every key has a label', () => {
  assert.deepEqual(live.filter((r) => typeof r.label !== 'string' || !r.label.trim()).map((r) => r.key), []);
});

// The owner, 2026-12-24 ("sentence case", event c9b9223f-989d-804e-b5be-cc0a8f7e4163): design/type-concepts.md §Case.
test('every label is sentence case: only the first word and an acronym take a capital (owner, 2026-12-24)', () => {
  const titled = (label) => label.split(' ').slice(1).some((w) => /^[A-Z]/.test(w) && w !== w.toUpperCase());
  assert.equal(titled('Card Lift'), true, 'the check can fail');
  const labels = live.flatMap((r) => [r.label, ...Object.values(r.axisLabels ?? {})]);
  assert.deepEqual(labels.filter(titled), []);
});

test('only a key that takes one word per axis names axes, and each one it names has a word', () => {
  assert.deepEqual(live.filter((r) => r.axisLabels && r.kind !== 'axis').map((r) => r.key), []);
  for (const r of live.filter((x) => x.axisLabels)) {
    for (const [axis, word] of Object.entries(r.axisLabels)) assert.ok(word.trim(), `${r.key}: the ${axis} axis has a word`);
  }
});

test('settingLabel reads the row and refuses to guess', () => {
  assert.equal(settingLabel('card-lift'), 'Card lift');
  assert.equal(settingLabel('ai-lang'), 'AI language');
  assert.equal(settingLabel('finish', 'strength'), 'Strength');
  assert.throws(() => settingLabel('backdrop'), /no label for the key "backdrop"/, 'the old key folded into finish: has no label'); // rename-vocabulary: keep
  assert.throws(() => settingLabel('no-such-key'), /no label for the key "no-such-key"/);
  assert.throws(() => settingLabel('logo-finish'), /no label for the key "logo-finish"/, 'a retired key has no label');
  assert.throws(() => settingLabel('card-lift', 'color'), /no label for the "color" axis of "card-lift"/);
});

test('every studio path names its row from the row, with no token left unfilled', () => {
  const rows = withProse(DECK_SETTINGS);
  assert.deepEqual(rows.filter((r) => r.studio && /[{}]/.test(r.studio)).map((r) => r.key), []);
  assert.equal(rows.find((r) => r.key === 'card-lift').studio, 'Look → Card lift');
  assert.equal(rows.find((r) => r.key === 'finish').studio, 'Look → Finish (Name · Strength · Mask)');
  assert.match(DECK_SETTING_PROSE['card-lift'].studio, /\{label\}/, 'the source path is written with the token');
  // A token on a row with no label fails loudly instead of printing a brace.
  assert.throws(() => withProse([{ key: 'card-lift', kind: 'register' }]), /names \{label\}, and the row has none/);
});
