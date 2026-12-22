'use strict';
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
