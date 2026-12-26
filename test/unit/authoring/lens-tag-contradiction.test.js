/**
 * `tag-contradiction` (FFM-1.0 §6.1): a slide whose `lens` field names one lens both ways (`brief -brief`) is left out
 * of that lens by every reader, and the linter warns. One deck that fires per shape, and the near misses that must not.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../../lib/authoring/lint-core.js');

const { findLensTagContradictions } = core;
const deck = (...slides) => `---\npalette: indaco\n---\n\n${slides.join('\n\n---\n\n')}\n`;
const found = (src) => findLensTagContradictions(src).map((f) => `${f.slide}:${f.rule}:${f.severity}`);
// Through the whole linter too, so the rule is proven wired into `lintTextWith`.
const VOCAB = { names: new Set(['content']), modifiers: new Set() };
const linted = (src) => core.lintTextWith(src, VOCAB).filter((f) => f.rule === 'tag-contradiction').map((f) => `${f.slide}:${f.rule}`);

test('tag-contradiction: a bare id and its exclude on one slide', () => {
  const src = deck('# One', '<!-- @meta{content, lens="brief -brief"} -->\n\n## Two');
  const [f, ...rest] = findLensTagContradictions(src);
  assert.equal(rest.length, 0);
  assert.deepEqual({ slide: f.slide, rule: f.rule, severity: f.severity }, { slide: 2, rule: 'tag-contradiction', severity: 'warning' });
  assert.equal(f.line, '<!-- @meta{content, lens="brief -brief"} -->');
  assert.match(f.message, /both into and out of the `brief` lens/);
  assert.match(f.fix, /`brief`.*`-brief`/);
  assert.equal(f.autofixable, undefined, 'which tag the author meant is their call');
  assert.deepEqual(linted(src), ['2:tag-contradiction']);
});

test('tag-contradiction: `+id` counts as in, and each lens named both ways is its own finding', () => {
  assert.deepEqual(found(deck('<!-- @meta{lens="+brief -brief ask -ask -evidence"} -->\n\n# One')), ['1:tag-contradiction:warning', '1:tag-contradiction:warning']);
  assert.deepEqual(findLensTagContradictions(deck('<!-- @meta{lens="+brief -brief ask -ask"} -->\n\n# One')).map((f) => f.message.match(/`(\w+)`/)[1]), ['brief', 'ask']);
  // Tokens split on any run of whitespace, as Lente's reader splits them (docs/src/lib/lente/tags.ts `parseTagsWith`).
  assert.deepEqual(found(deck('<!-- @meta{lens="brief\t-brief"} -->\n\n# One')), ['1:tag-contradiction:warning']);
});

test('tag-contradiction near misses', () => {
  // Different lenses, one each way.
  assert.deepEqual(found(deck('<!-- @meta{lens="brief -evidence"} -->\n\n# One')), []);
  // Ids compare exactly as written (FFM-1.0 §6.1), so `Brief` and `brief` are two lenses.
  assert.deepEqual(found(deck('<!-- @meta{lens="Brief -brief"} -->\n\n# One')), []);
  // An exclude written twice is not a contradiction.
  assert.deepEqual(found(deck('<!-- @meta{lens="-brief -brief"} -->\n\n# One')), []);
  // Two records: the last `lens` wins, so the slide is only out (`meta-repeated-key` names the repeat).
  assert.deepEqual(found(deck('<!-- @meta{lens="brief"} -->\n<!-- @meta{lens="-brief"} -->\n\n# One')), []);
  // A documented example inside a code fence is text, not a tag.
  assert.deepEqual(found(deck('# One\n\n```markdown\n<!-- @meta{lens="brief -brief"} -->\n```')), []);
  // A record in a list item applies nothing (`meta-not-own-line` names it), so it hides nothing either.
  assert.deepEqual(found(deck('# One\n\n- <!-- @meta{lens="brief -brief"} -->')), []);
  // The old comment form sets nothing since the cut.
  assert.deepEqual(found(deck('<!-- _lens: brief -brief -->\n\n# One')), []);
});
