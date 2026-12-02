'use strict';
/**
 * A renamed value word never survives in the help a setting shows its author. The editor, the Studio and the
 * docs site all print a setting's `info` and `valuesText` (lib/core/deck-settings.prose.js), so an old word
 * left there teaches a word lint now rejects. The renames decision §5 found two by review after the sweep
 * (`typography:`'s valuesText and a card-tag `none`); this holds every value-only KEY_RENAMES row to it, so
 * the next rename is checked too.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { KEY_RENAMES } = require('../../../lib/authoring/lint-core.js');
const { DECK_SETTING_PROSE } = require('../../../lib/core/deck-settings.prose.js');

const valueRows = KEY_RENAMES.filter(([from, to, values]) => from === to && values);

test('the value-only rename rows exist (the check below is not vacuous)', () => {
  assert.ok(valueRows.length >= 8, `found ${valueRows.length} value-only rows`);
});

test('no setting\'s help text names a value word that was renamed', () => {
  const stale = [];
  for (const [key, , values] of valueRows) {
    const prose = DECK_SETTING_PROSE[key];
    if (!prose) continue; // a plugin register (image:, video:) has no prose row
    const text = [prose.info, prose.valuesText].filter(Boolean).join(' ');
    for (const [old, now] of Object.entries(values)) {
      if (old === '*' || !now) continue;
      if (new RegExp(`(?<![\\w-])${old}(?![\\w-])`).test(text)) stale.push(`${key}: '${old}' (now '${now}')`);
    }
  }
  assert.deepEqual(stale, []);
});

test('each renamed setting\'s value list names its new word', () => {
  for (const [key, , values] of valueRows) {
    const prose = DECK_SETTING_PROSE[key];
    // Only a setting whose help lists every value (`valuesText`); `e.g. tab, notch` names a few on purpose.
    if (!prose?.valuesText) continue;
    const text = [prose.info, prose.valuesText].filter(Boolean).join(' ');
    for (const [old, now] of Object.entries(values)) {
      if (old === '*' || !now) continue;
      assert.match(text, new RegExp(`(?<![\\w-])${now}(?![\\w-])`), `${key}: the help never names '${now}'`);
    }
  }
});
