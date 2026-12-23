// Lint reads a deck's split mode as the engine does: the last column-0 `split:` line wins
// (lib/authoring/lint-core.js `splitsOnHeadings`, through lib/core/resolve-split.mjs; the deck facts note
// engineering/decisions/2026-12-12-lente-deck-facts.md §8 question 4, the owner's answer A).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { splitsOnHeadings } = require('../../../lib/authoring/lint-core');
const { resolveSplitMode } = require('../../../lib/core/resolve-split.mjs');

const deck = (fm) => `---\n${fm}\n---\n\n## One\n\n## Two\n`;

test('the last split: line wins, as the engine reads it', () => {
  assert.equal(splitsOnHeadings(deck('split: rule\nsplit: headings')), true, 'a later `headings` wins over an earlier `rule`');
  assert.equal(splitsOnHeadings(deck('split: headings\nsplit: rule')), false);
  assert.equal(splitsOnHeadings(deck('split: rule # one slide per rule')), false);
  assert.equal(splitsOnHeadings(deck('palette: indaco')), true, 'the default is headings');
  assert.equal(splitsOnHeadings('## One\n\n## Two\n'), true, 'no front matter: the default');
});

test('lint and the engine agree on every case', () => {
  for (const fm of ['split: rule', 'split: rule\nsplit: headings', 'split: headings\nsplit: rule', 'split: Rule', 'split: nonsense', '']) {
    assert.equal(splitsOnHeadings(deck(fm)), resolveSplitMode(deck(fm)) === 'headings', JSON.stringify(fm));
  }
});
