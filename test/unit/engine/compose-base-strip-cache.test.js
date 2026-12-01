/**
 * composeCss strips the base sheet's comments once per base, not once per compose (Segno P5c, the inversion lens on
 * #3729). The Studio re-registers a deck's own theme before every render, which clears the theme cache, so each render
 * composed cold and stripped the whole base again; on the CSS tokenizer that strip costs about 40 ms on dist/lattice.css.
 * Counted, not timed (HARD RULE #32): the tokenizer's own token count for the second compose of the same base.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { composeCss } = require('../../../lib/engine/css.js');
const { tokenWork } = require('../../../lib/core/css-tokens.js');

// A base big enough that stripping it dwarfs the small theme around it.
const BASE = `/* base */\n${'section .k { color: var(--fg); } /* note */\n'.repeat(4000)}`;
const tokensFor = (base) => {
  const before = tokenWork.tokens;
  composeCss({ themeCss: '@import "lattice";\n:root { --fg: red; }', baseLatticeCss: base });
  return tokenWork.tokens - before;
};

test('a second compose with the same base does not strip it again', () => {
  const first = tokensFor(BASE);
  const second = tokensFor(BASE);
  assert.ok(first > 40000, `the first compose strips the base (${first} tokens)`);
  // The rest of a compose still reads the theme and packs the inlined sheet; the strip of the base was most of it.
  assert.ok(second < first / 2, `the second compose re-read the base: ${second} tokens against ${first}`);
});

test('a different base is stripped afresh', () => {
  tokensFor(BASE);
  const other = tokensFor(`${BASE}/* changed */`);
  assert.ok(other > 40000, `a new base must be read (${other} tokens)`);
});
