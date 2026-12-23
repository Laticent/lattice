/**
 * Export-to-Marp's hide bake (lib/core/bake-splits.js `bakeHidden`, and `bakeSplits` on a hidden block):
 * engineering/decisions/2026-11-06-hidden-slides.md. Marp reads only the spot form `<!-- _hide: true -->` (the
 * bundle's engine, lib/export/marp-bundle-html.js, leaves such a slide out), so every hide is rewritten to it, and a
 * hidden block's every baked part carries it.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bakeSplits, bakeHidden } = require('../../../lib/core/bake-splits');
const { render } = require('../../../lib/engine');

const slidesOf = (deck) => deck.replace(/^---\n[\s\S]*?\n---\n/, '').split(/\n---\n/);
// A slide is hidden in Marp when its LAST `_hide` line is true.
const hiddenIn = (deck) => slidesOf(deck).map((s) => ([...s.matchAll(/^<!-- _hide: (true|false) -->$/gm)].pop() || [])[1] === 'true');

test('every spelling of an on hide becomes `<!-- _hide: true -->`; an off hide becomes `<!-- _hide: false -->`', () => {
  const deck = '---\npalette: indaco\n---\n\n<!-- hide -->\n# A\n\n---\n\n<!-- _hide -->\n# B\n\n---\n\n<!-- hide: yes -->\n# C\n\n---\n\n<!-- _hide: false -->\n# D\n';
  const out = bakeHidden(deck);
  assert.deepEqual(hiddenIn(out), [true, true, true, false]);
  assert.doesNotMatch(out, /<!-- (hide|_hide: yes|_hide) -->/);
  assert.match(out, /<!-- _hide: false -->\n# D/);
});

test('`_hide: false` after a hide keeps the slide shown in Marp, as in Lattice', () => {
  const deck = '---\npalette: indaco\n---\n\n# A\n\n---\n\n<!-- hide -->\n# B\n\n<!-- _hide: false -->\n';
  assert.deepEqual(hiddenIn(bakeHidden(deck)), [false, false]);
});

test('a hide with no on/off value is a note, left as written', () => {
  const deck = '---\npalette: indaco\n---\n\n# A\n\n<!-- hide: if short on time -->\n';
  assert.equal(bakeHidden(deck), deck);
});

test('a hide in code, or inside a line, is left as written', () => {
  const deck = '---\npalette: indaco\n---\n\n# A\n\n```md\n<!-- hide -->\n```\n\nSay `<!-- hide -->` to hide. Text <!-- hide --> here.\n';
  assert.equal(bakeHidden(deck), deck);
});

test('a deck with no hide comes back byte for byte', () => {
  const deck = '---\npalette: indaco\n---\n\n# A\n\n<!-- a note -->\n\n---\n\n# B\n';
  assert.equal(bakeHidden(deck), deck);
});

test('split: headings — every baked part takes its block\'s state, and the result matches the engine', () => {
  const deck = '---\npalette: indaco\nsplit: headings\n---\n\n## A\n\n---\n\n<!-- hide -->\n## C1\n\nc\n\n## C2\n\n---\n\n## D1\n\nd\n\n<!-- hide -->\n## D2\n\n---\n\n<!-- hide -->\n## B1\n\n<!-- _hide: false -->\n## B2\n\n---\n\n## E\n';
  const out = bakeHidden(bakeSplits(deck));
  assert.deepEqual(hiddenIn(out), [false, true, true, true, true, false, false, false]);
  // The baked deck, rendered by Lattice, hides the same slides the original does.
  const marks = (md) => [...render(md).html.matchAll(/<section[^>]*>/g)].map((m) => /data-lattice-hidden/.test(m[0]));
  assert.deepEqual(marks(out), marks(deck));
});

test('the title a hidden first slide would have supplied comes from the first shown h1-h3, `$` and all', () => {
  const { bakeHidden: bake } = require('../../../lib/core/bake-splits');
  const withFm = bake('---\npagination: true\n---\n\n<!-- hide -->\n# Secret\n\n---\n\n#### Small\n\n# Revenue $1B $& $$ ARR\n');
  assert.match(withFm, /^---\npagination: true\ntitle: "Revenue \$1B \$& \$\$ ARR"\n---\n/);
  assert.equal((withFm.match(/^---$/gm) || []).length, 3, 'the front matter closes once, and the slide rule stays');
  assert.match(bake('<!-- hide -->\n# Secret\n\n---\n\n## Shown\n'), /^---\ntitle: "Shown"\n---\n\n/);
  assert.doesNotMatch(bake('---\ntitle: Mine\n---\n\n<!-- hide -->\n# Secret\n\n---\n\n# Shown\n'), /Shown"/);
});

test('every hidden: everySlideHidden says so; a deck with one shown slide does not', async () => {
  const { everySlideHidden } = await import('../../../lib/diagnostics/slice-equivalence-core.mjs');
  assert.equal(everySlideHidden('---\npalette: indaco\n---\n\n<!-- @meta{hide} -->\n# A\n\n---\n\n<!-- @meta{hide=true} -->\n# B\n'), true);
  assert.equal(everySlideHidden('<!-- @meta{hide} -->\n# A\n\n---\n\n# B\n'), false);
  assert.equal(everySlideHidden(''), false);
  // An empty slide is a shown slide, as the engine renders one.
  assert.equal(everySlideHidden('<!-- @meta{hide} -->\n# A\n\n---\n\n---\n\n<!-- @meta{hide} -->\n# B\n'), false);
  // An old hide comment, which the door blanks since the record cut (record note §15): the engine renders that slide, so
  // the deck has something to export (until 2026-12-12 this read it as hidden, and the CLI refused the deck).
  assert.equal(everySlideHidden('<!-- hide -->\n# A\n\n---\n\n<!-- _hide: true -->\n# B\n'), false);
});
