'use strict';
// Q2 of the plain-English key renames (engineering/decisions/2026-11-21-plain-english-key-renames.md §2 Q2): `bar`
// splits by meaning. `progress-track: bar` is `line`; `eyebrow: bar` and `stamp-shape: bar` are `stroke`. Each is a
// value-only KEY_RENAMES row (old key === new key), and each class follows its value.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { applyAllFixes } = require('../../../lib/authoring/lint-core');
const { lintText, buildVocab } = require('../../../lib/authoring/lint');
const { render } = require('../../../lib/engine');

const vocab = buildVocab();
const deck = (fm, body = '## B.\n\nText.\n') => `---\ntheme: indaco\n${fm}\n---\n\n# A\n\n---\n\n${body}`;
const rules = (src) => lintText(src, { vocab }).filter((f) => /key-renamed|unknown-(progress-track|eyebrow|stamp-shape|class)/.test(f.rule));

test('each old value is reported once, as a key-renamed error, and the fix writes the new word', () => {
  for (const [from, to, message] of [
    ['progress-track: bar', 'progress-track: line', /`progress-track: bar` is now `progress-track: line`/],
    ['progress-track: edge bar  # house', 'progress-track: edge line  # house', /`progress-track: edge bar` is now `progress-track: edge line`/],
    ['progress-track: [edge, bar]', 'progress-track: [edge, line]', /`progress-track: \[edge, bar\]` is now `progress-track: \[edge, line\]`/],
    ['eyebrow: bar', 'eyebrow: stroke', /`eyebrow: bar` is now `eyebrow: stroke`/],
    ['stamp-shape: "bar"', 'stamp-shape: "stroke"', /`stamp-shape: bar` is now `stamp-shape: stroke`/],
  ]) {
    const found = rules(deck(from));
    assert.deepEqual(found.map((f) => [f.rule, f.severity]), [['key-renamed', 'error']], from);
    assert.match(found[0].message, message, from);
    assert.equal(applyAllFixes(deck(from), vocab), deck(to), from);
  }
});

test('the new words and the other words on these keys are not reported', () => {
  for (const fm of ['progress-track: edge line off', 'progress-track: dots', 'eyebrow: stroke', 'eyebrow: dot', 'stamp-shape: stroke', 'stamp-shape: veil']) {
    assert.deepEqual(rules(deck(fm)), [], fm);
  }
});

test('the D1 and Q1 spellings go straight to the Q2 word', () => {
  assert.equal(applyAllFixes(deck('stamp: bar'), vocab), deck('stamp-shape: stroke'));
  assert.equal(applyAllFixes(deck('progress-rail: edge bar'), vocab), deck('progress-track: edge line'));
  assert.equal(applyAllFixes(deck('progress-rail: [edge, bar]'), vocab), deck('progress-track: [edge, line]'));
});

test('an indented old word, which key-renamed does not read, gets the register rule with the new word as its fix', () => {
  for (const [key, to] of [['eyebrow', 'stroke'], ['stamp-shape', 'stroke']]) {
    const found = rules(deck(`pptx:\n  ${key}: bar`));
    assert.deepEqual(found.map((f) => f.rule), [`unknown-${key}`], key);
    assert.equal(applyAllFixes(deck(`pptx:\n  ${key}: bar`), vocab), deck(`pptx:\n  ${key}: ${to}`), key);
  }
});

test('the engine stamps the new classes and ignores the old word', () => {
  const html = render(deck('progress-track: edge line\neyebrow: stroke\nstamp-shape: stroke')).html;
  for (const cls of ['progress-track-line', 'eyebrow-stroke', 'stamp-shape-stroke']) assert.match(html, new RegExp(`\\b${cls}\\b`), cls);
  const old = render(deck('progress-track: edge bar\neyebrow: bar\nstamp-shape: bar')).html;
  assert.doesNotMatch(old, /\b(progress-track|eyebrow|stamp-shape)-(bar|line|stroke)\b/);
});

test('each old class is an unknown-class error with a fix', () => {
  const src = deck('', '<!-- @meta{class=draft progress-track-bar eyebrow-bar stamp-shape-bar stamp-bar progress-rail-bar} -->\n\n## B.\n\nText.\n');
  const found = rules(src);
  assert.deepEqual(found.map((f) => f.classToken), ['progress-track-bar', 'eyebrow-bar', 'stamp-shape-bar', 'stamp-bar', 'progress-rail-bar']);
  assert.ok(found.every((f) => f.rule === 'unknown-class' && f.severity === 'error'), JSON.stringify(found));
  assert.match(applyAllFixes(src, vocab), /class=draft progress-track-line eyebrow-stroke stamp-shape-stroke stamp-shape-stroke progress-track-line\}/);
});
