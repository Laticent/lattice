
// The #2053 check pairs each kept slide with its slide in the full render (lib/export/lens-guard.js). The classes the
// engine stamps for positional rules follow a slide's place, so they must not stop a kept slide from pairing: an
// unpaired slide is never compared, and a hidden sentence would ship in the lens's file.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pairSections, sectionKey } = require('../../../lib/export/lens-guard.js');

const slide = (id, cls) => `<section id="${id}" data-lattice-slide="${id}" class="${cls}"><h1>Revenue</h1><p>Hidden.</p></section>`;

test('a kept slide pairs although the engine stamped different positional classes on it', () => {
  const full = [slide(1, 'content'), slide(4, 'hushed content lattice-pos-n0p4')];
  const cut = [slide(1, 'content'), slide(2, 'hushed content')];
  assert.deepEqual(pairSections(full, cut), [0, 1]);
});

test('a slide whose only classes are positional pairs with the same slide that earned none', () => {
  const a = '<section id="4" class="lattice-pos-n0p4 lattice-pos-l0p1"><p>x</p></section>';
  const b = '<section id="2"><p>x</p></section>';
  assert.equal(sectionKey(a), sectionKey(b));
});

test('an author class that is not positional still keeps two slides apart', () => {
  assert.notEqual(sectionKey(slide(1, 'hushed content')), sectionKey(slide(1, 'content')));
});

test('a kept slide pairs although the cut rewrote the stylesheet it holds', () => {
  // The cut writes the rules that pick a slide by its place to the places its slides take (lib/core/lente-cut.mjs).
  const full = ['<section id="1"><style>section:nth-of-type(4) p{display:none}</style><h1>One</h1></section>'];
  const cut = ['<section id="1"><style>section:is(:nth-of-type(2)) p{display:none}</style><h1>One</h1></section>'];
  assert.deepEqual(pairSections(full, cut), [0]);
  assert.notEqual(sectionKey('<section><style>x</style><h1>One</h1></section>'), sectionKey('<section><style>x</style><h1>Two</h1></section>'));
});

test('the sheet is emptied on the text itself: a letter that grows when lower-cased does not shift the cut', () => {
  // 'İ' lower-cases to two code units; offsets from a lower-cased copy would cut into the sheet or the slide after it.
  const before = 'İ'.repeat(40);
  const full = [`<section id="4"><p>${before}</p><style>section:nth-of-type(4) p{display:none}</style><p>after</p></section>`];
  const cut = [`<section id="2"><p>${before}</p><style>section:is(:nth-of-type(2)) p{display:none}</style><p>after</p></section>`];
  assert.deepEqual(pairSections(full, cut), [0]);
  assert.match(sectionKey(cut[0]), /<style><\/style><p>after<\/p>/);
});

test('an unclosed sheet runs to the end of the section, as the browser reads it, so its slide still pairs', () => {
  const full = ['<section id="4"><h1>One</h1><style>section:nth-of-type(4) p{display:none}</section>'];
  const cut = ['<section id="2"><h1>One</h1><style>section:is(:nth-of-type(2)) p{display:none}</section>'];
  assert.deepEqual(pairSections(full, cut), [0]);
});
