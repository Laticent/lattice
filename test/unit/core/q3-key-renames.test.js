'use strict';
// Q3 of the plain-English key renames (engineering/decisions/2026-11-21-plain-english-key-renames.md §2 Q3):
// `tone:` is `status-shape:`. The values (`stripe`, `edge`, `glow`) and the class tokens (`tone-stripe`, `tone-edge`,
// `tone-glow`) stay, so a migrated deck renders the same classes. Q1's old `rail` is `stripe`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { applyAllFixes } = require('../../../lib/authoring/lint-core');
const { lintText, buildVocab } = require('../../../lib/authoring/lint');
const { render } = require('../../../lib/engine');

const vocab = buildVocab();
const deck = (fm, body = '## B.\n\nText.\n') => `---\npalette: indaco\n${fm}\n---\n\n# A\n\n---\n\n${body}`;
const rules = (src) => lintText(src, { vocab }).filter((f) => /key-renamed|unknown-status-shape|unknown-tone/.test(f.rule));
const sectionClasses = (html) => [...html.matchAll(/<section\b[^>]*\bclass="([^"]*)"/g)].map((m) => m[1].split(/\s+/));

test('tone: is a key-renamed error, and the fix writes status-shape: with the same word', () => {
  for (const [from, to] of [['stripe', 'stripe'], ['edge', 'edge'], ['glow', 'glow'], ['rail', 'stripe']]) {
    const [f, ...rest] = rules(deck(`tone: ${from}`));
    assert.equal(rest.length, 0, from);
    assert.equal(f.rule, 'key-renamed', from);
    assert.equal(f.severity, 'error', from);
    assert.match(f.message, /`tone:` is now `status-shape:`/, from);
    assert.equal(applyAllFixes(deck(`tone: ${from}`), vocab), deck(`status-shape: ${to}`), from);
  }
  assert.deepEqual(rules(deck('status-shape: glow')), []);
});

test('when the deck also sets status-shape:, that line decides and the fix deletes the tone: line', () => {
  const [f] = rules(deck('tone: edge\nstatus-shape: glow'));
  assert.equal(f.rule, 'key-renamed');
  assert.equal(applyAllFixes(deck('tone: edge\nstatus-shape: glow'), vocab), deck('status-shape: glow'));
});

test('status-shape: stamps the same tone-* class tone: did, and the engine no longer reads tone:', () => {
  const classes = (fm) => sectionClasses(render(deck(fm)).html);
  for (const v of ['edge', 'glow']) {
    assert.ok(classes(`status-shape: ${v}`).every((c) => c.includes(`tone-${v}`)), v);
    assert.ok(classes(`tone: ${v}`).every((c) => !c.includes(`tone-${v}`)), v);
  }
});

test('a typo under status-shape: is unknown-status-shape, with the nearest name', () => {
  const [f, ...rest] = rules(deck('status-shape: glw'));
  assert.equal(rest.length, 0);
  assert.equal(f.rule, 'unknown-status-shape');
  assert.equal(applyAllFixes(deck('status-shape: glw'), vocab), deck('status-shape: glow'));
});
