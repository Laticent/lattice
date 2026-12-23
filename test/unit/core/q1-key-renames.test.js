'use strict';
// Q1 of the plain-English key renames (engineering/decisions/2026-11-21-plain-english-key-renames.md §2 Q1):
// `progress-rail:` is `progress-track:`, and the status shape `rail` is `stripe`. Since Q3 the key is `status-shape:`
// (`tone:` is a `key-renamed` error, test/unit/core/q3-key-renames.test.js), so `tone: rail` is `status-shape: stripe`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { applyAllFixes } = require('../../../lib/authoring/lint-core');
const { lintText, buildVocab } = require('../../../lib/authoring/lint');
const { render } = require('../../../lib/engine');

const vocab = buildVocab();
const deck = (fm, body = '## B.\n\nText.\n') => `---\npalette: indaco\n${fm}\n---\n\n# A\n\n---\n\n${body}`;
const rules = (src) => lintText(src, { vocab }).filter((f) => /key-renamed|unknown-status-shape|unknown-class/.test(f.rule));

test('progress-rail: is a key-renamed error, and the fix keeps the words', () => {
  const [f] = rules(deck('progress-rail: edge dots'));
  assert.equal(f.rule, 'key-renamed');
  assert.equal(f.severity, 'error');
  assert.equal(applyAllFixes(deck('progress-rail: edge dots'), vocab), deck('progress-track: edge dots'));
});

test('tone: rail is reported once, as a rename, and fixed to status-shape: stripe; the other shapes are quiet', () => {
  const found = rules(deck('tone: rail  # house'));
  assert.deepEqual(found.map((f) => f.rule), ['key-renamed']);
  assert.equal(applyAllFixes(deck('tone: rail  # house'), vocab), deck('status-shape: stripe  # house'));
  assert.deepEqual(rules(deck('status-shape: edge')), []);
  assert.deepEqual(rules(deck('status-shape: stripe')), []);
});

test('a rail under status-shape:, at any indent, gets unknown-status-shape once, with the fix to stripe', () => {
  for (const fm of ['status-shape: rail', 'pptx:\n  status-shape: rail']) {
    const found = rules(deck(fm));
    assert.deepEqual(found.map((f) => f.rule), ['unknown-status-shape'], fm);
    assert.match(found[0].message, /default `stripe` shape/);
    assert.equal(applyAllFixes(deck(fm), vocab), deck(fm.replace('rail', 'stripe')), fm);
  }
});

test('the engine reads progress-track: and status-shape: stripe, and the old classes are errors with a fix', () => {
  const html = render(deck('progress-track: edge\nstatus-shape: stripe', '<!-- @meta{class=tone-pass} -->\n\n## B.\n\nText.\n')).html;
  assert.match(html, /\bprogress-track-edge\b/);
  assert.match(html, /\btone-stripe\b/);
  const src = deck('', '<!-- @meta{class=tone-pass tone-rail progress-rail-off} -->\n\n## B.\n\nText.\n');
  assert.deepEqual(rules(src).map((f) => f.classToken), ['tone-rail', 'progress-rail-off']);
  assert.match(applyAllFixes(src, vocab), /class=tone-pass tone-stripe progress-track-off\}/);
});
