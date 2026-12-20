// lib/core/slide-title.mjs `clean`: the shared title kernel drops emphasis marks without mangling the text around them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { clean } = require('../../../lib/core/slide-title.mjs');

test('a single `_` pair that flanks a word is emphasis and goes', () => {
  assert.equal(clean('_Why_ now'), 'Why now');
  assert.equal(clean('The (_one_) thing'), 'The (one) thing');
  assert.equal(clean('🚀 _Launch_ 🚀_day_'), '🚀 Launch 🚀day');
});

test('an intraword `_` is not emphasis, so snake_case survives', () => {
  assert.equal(clean('snake_case_name'), 'snake_case_name');
  assert.equal(clean('file_name_ here'), 'file_name_ here');
});

test('a single `~` is not strikethrough in this engine; `~~` is', () => {
  assert.equal(clean('a ~b~ c'), 'a ~b~ c');
  assert.equal(clean('~~gone~~ here'), 'gone here');
});

test('an escaped mark stays as its character', () => {
  assert.equal(clean('\\_not\\_ emphasis'), '_not_ emphasis');
  assert.equal(clean('2 \\* 3'), '2 * 3');
});

test('a code span keeps its marks', () => {
  assert.equal(clean('use `_x_` here'), 'use _x_ here');
  assert.equal(clean('``code `with` ticks``'), 'code `with` ticks');
});

test('nested emphasis comes out whole', () => {
  assert.equal(clean('**_Why_** now'), 'Why now');
  assert.equal(clean('_a **b** c_'), 'a b c');
});

test('the marks it always dropped still go', () => {
  assert.equal(clean('**Bold** and *it*'), 'Bold and it');
  assert.equal(clean('__init__ file'), 'init file');
});

test('a code span, an escape or a bold run beside a `_` counts as punctuation, as in CommonMark', () => {
  assert.equal(clean('`x`_a_'), 'xa');
  assert.equal(clean('_a_`x`'), 'ax');
  assert.equal(clean('\\*_a_'), '*a');
  assert.equal(clean('_a_\\*'), 'a*');
  assert.equal(clean('\\\\_x_'), '\\x');
  assert.equal(clean('_Why_**now**'), 'Whynow');
  assert.equal(clean('**Why**_now_'), 'Whynow');
});

test('hold marks already in the text cannot pull in another span', () => {
  assert.equal(clean('x \uE0007\uE001 y'), 'x 7 y');
  assert.equal(clean('see `a` \uE0000\uE001'), 'see a 0');
});
