'use strict';
// lib/core/deck-author.js: the one reader of a deck's `author:` for every host (HARD RULE #1).
const test = require('node:test');
const assert = require('node:assert/strict');
const { deckAuthor, normalizeAuthor, AUTHOR_MAX } = require('../../../lib/core/deck-author');
const { parseFrontMatter } = require('../../../lib/engine/directives');

const deck = (line) => `---\ntitle: T\n${line}\n---\n\n# T\n`;

test('reads author: as the engine reads it: quotes, comments, spaces', () => {
  for (const [line, want] of [
    ['author: Ada Lovelace', 'Ada Lovelace'],
    ['author: "Ada  Lovelace"', 'Ada Lovelace'],
    ["author: 'Ada'", 'Ada'],
    ['author: Ada # draft', 'Ada'],
    ['author:', ''],
  ]) {
    assert.equal(deckAuthor(deck(line)), want, line);
    assert.equal(normalizeAuthor(parseFrontMatter(deck(line)).directives.author), want, `engine agrees on ${line}`);
  }
});

test('the Studio writer\'s escapes decode: a typed quote or backslash is what exports name', () => {
  assert.equal(deckAuthor(deck('author: "Ada \\"The Countess\\" Lovelace"')), 'Ada "The Countess" Lovelace');
  assert.equal(deckAuthor(deck('author: "C:\\\\Users"')), 'C:\\Users');
});

test('a deck with no author: or no front matter names nobody', () => {
  assert.equal(deckAuthor('# T\n'), '');
  assert.equal(deckAuthor(deck('lang: en')), '');
});

test('the cut counts characters, never splitting a surrogate pair', () => {
  const long = '😀'.repeat(AUTHOR_MAX + 5);
  const out = normalizeAuthor(long);
  assert.equal(Array.from(out).length, AUTHOR_MAX);
  assert.ok(!/[\uD800-\uDBFF]$/.test(out), 'no lone high surrogate at the end');
});
