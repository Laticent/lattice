// A Lente keystroke keeps no old revision alive (lib/core/lente-host.mjs, lib/core/meta-memo.mjs).
//
// A slide sliced out of the deck is, in V8, a view that keeps the whole deck text alive. Lente-host's settings and
// heading-split memos keyed their entries by such views, and the shared memo's `memoGet` re-inserted a hit under the
// caller's view, so every keystroke kept that revision's whole text: about 1 MB a key at 1,000 slides (1,012 MB after
// 1,000 keys, 2026-12-20). The test measures what stays reachable after a forced collection, never a time (HARD RULE #32).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import v8 from 'node:v8';
import vm from 'node:vm';
import { createDeckFacts, factsStats, recordsFor } from '../../../lib/core/deck-facts.mjs';
import { deckSourceStats, openDeck } from '../../../lib/core/lente-host.mjs';
import { frontMatterBlockOf, splitSlideChunks } from '../../../lib/core/slide-boundaries.mjs';

v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc');
const live = () => {
  gc();
  gc();
  return process.memoryUsage().heapUsed / 1e6;
};

const gallery = readFileSync(new URL('../../integration/baseline-decks/gallery.md', import.meta.url), 'utf8');
const chunks = splitSlideChunks(gallery.slice(frontMatterBlockOf(gallery).length))
  .chunks.map((c) => c.trim())
  .filter(Boolean);
/** The gallery tiled to `n` slides, under a `split: headings` front matter so the heading-split memo is exercised too. */
const deck = (n) => `---\nsplit: headings\n---\n\n${Array.from({ length: n }, (_, i) => chunks[i % chunks.length]).join('\n\n---\n\n')}\n`;

/** MB still reachable after `keys` one-character edits, holding only the latest Doc. With `facts`, a deck-facts host
 *  watches two folds and advances on each key, across the deck's slides (every slide's record is read and kept). */
function retainedAfter(keys, facts = false) {
  let doc = openDeck(deck(300));
  const host = facts ? createDeckFacts(doc) : null;
  host?.watch(['words.shown', 'components'], {}, () => {});
  const base = live();
  for (let k = 0; k < keys; k++) {
    const u = facts ? doc.units[(k * 37) % doc.units.length] : null;
    const at = u ? u.end - 1 : doc.text.indexOf('\n', doc.text.length >> 1);
    const r = doc.type(doc.text.slice(0, at) + 'x' + doc.text.slice(at), { from: at, toA: at, toB: at + 1 });
    host?.advance(r.doc, r.change);
    doc = r.doc;
  }
  const grown = live() - base;
  assert.ok(doc.units.length > 250);
  return grown;
}

describe('lente-host: a keystroke keeps no old revision alive', () => {
  it('120 keys on a 300-slide deck (about 0.3 MB of text a revision) leave under 8 MB more reachable', () => {
    // Before the fix: about 36 MB (each revision's whole text, two-byte, held by a memo key).
    const grown = retainedAfter(120);
    assert.ok(grown < 8, `${grown.toFixed(1)} MB more reachable after 120 keys: a memo keeps old revisions alive`);
  });

  it('the same with a deck-facts host watching: no revision chain, no record pinning its revision', () => {
    // Before the fix: about 40 MB (the facts' lineage chained every revision, and a slide record's strings were views of
    // the deck they were read from).
    const grown = retainedAfter(120, true);
    assert.ok(grown < 10, `${grown.toFixed(1)} MB more reachable after 120 watched keys: deck facts keep old revisions alive`);
  });

  it('a key in a phone-photo slide (3 MB of data URI) keeps the fast path: no settings parse, no copy of the slide per key', () => {
    // The flat-keyed memo has a bound, and a slide over it once lost the one-slide fast path and was parsed on every key
    // (the #4416 checker: 20 parses in 20 keys). The typed-slide slot carries it instead. Work, counted, never timed (#32).
    const photo = `data:image/png;base64,${'A'.repeat(3_000_000)}`;
    const slides = Array.from({ length: 50 }, (_, i) => `<!-- _class: lead -->\n\n# Slide ${i}\n\nsome words here`);
    slides[25] = `<!-- _class: lead -->\n\n# Photo\n\nsome words here\n\n![](${photo})`;
    let doc = openDeck(`---\ntheme: x\n---\n\n${slides.join('\n\n---\n\n')}\n`);
    const at = doc.text.indexOf('some words here', doc.units[25].from) + 4;
    const parses = deckSourceStats.settingsParses;
    for (let k = 0; k < 20; k++) {
      const pos = at + k;
      doc = doc.type(doc.text.slice(0, pos) + 'x' + doc.text.slice(pos), { from: pos, toA: pos, toB: pos + 1 }).doc;
    }
    assert.equal(deckSourceStats.settingsParses - parses, 0, 'a key in the photo slide parsed its settings');
  });

  it('24 pauses in typing on a photo slide, each saved from a new Doc, keep no past copy of it', () => {
    // Before the fix: 48 photo-sized texts (the memo key and the photo's address, for each version), about 24 MB here.
    const photo = `data:image/png;base64,${'A'.repeat(500_000)}`;
    const read = (k) => openDeck(`# Trip ${'x'.repeat(k)}\n\n![](${photo})\n`).facts().units[0].facts.words;
    for (let k = 30; k < 40; k++) read(k); // past the six decks the slide-boundary parse keeps by design
    const base = live();
    for (let k = 0; k < 24; k++) read(k);
    const grown = live() - base;
    assert.ok(grown < 5, `${grown.toFixed(1)} MB more reachable after 24 pauses: deck facts keep past copies of a photo slide`);
  });

  // The Studio's save reads each pause's deck as a new Doc (docs/src/components/studio/deck-facts-store.ts). Two faults to
  // hold off: slides forgotten between pauses, so all of them read at each one, and every version kept. A deck fails the first
  // when one slide is over the memo's limit (a phone photo), and when its slides are over it only together (ordinary photos).
  for (const [what, slides, chars] of [['phone photos', 3, 2_500_000], ['ordinary photos', 8, 500_000]]) {
    it(`24 pauses on a deck of ${what} read only the slide typed in, and keep no past copy of it`, () => {
      const rest = Array.from({ length: slides - 1 }, (_, n) => `\n\n---\n\n# Slide ${n + 2}\n\n![](data:image/png;base64,${String.fromCharCode(66 + (n % 24)).repeat(chars)})`).join('');
      const saved = (k) => recordsFor(openDeck(`# Trip ${'x'.repeat(k)}\n\n![](data:image/png;base64,${'A'.repeat(chars)})${rest}\n`));
      for (let k = 30; k < 40; k++) saved(k); // past the six decks the slide-boundary parse keeps by design
      const reads = factsStats.reads;
      const base = live();
      for (let k = 0; k < 24; k++) saved(k);
      const grown = live() - base;
      assert.equal(factsStats.reads - reads, 24, 'a pause read a slide no one had typed in');
      assert.ok(grown < 5, `${grown.toFixed(1)} MB more reachable after 24 pauses: deck facts keep past copies of a photo slide`);
    });
  }
  it('a saved deck asks for each slide\'s text once to remember it', () => {
    // Each ask is a new piece of the deck, and a map hashes all of it: a second pass over eight photos cost Firefox about 5 ms.
    const asks = (k) => {
      const doc = openDeck(`# Trip ${'x'.repeat(k)}\n\n---\n\n# Two\n\n---\n\n# Three\n`);
      let n = 0;
      const unitText = doc.unitText.bind(doc);
      Object.defineProperty(doc, 'unitText', { value: (/** @type {number} */ i) => (n++, unitText(i)) });
      recordsFor(doc);
      return n;
    };
    asks(1);
    assert.equal(asks(2), 3);
  });
  // A slide that moves, or gains a neighbor, keeps its id but not its text: the blank lines beside its `---` go with the place.
  for (const [what, how] of [['typed letters', ''], ['letters, each after the photo slide moved', 'move'], ['letters, each as a slide added before it goes', 'add']]) {
    it(`24 ${what}, each linked to the version before, keep no past copy of the photo slide`, () => {
      const photo = `![](data:image/png;base64,${'A'.repeat(500_000)})`;
      const facts = createDeckFacts(openDeck(`# Trip\n\n${photo}${Array.from({ length: 100 }, (_, n) => `\n\n---\n\n# Slide ${n}\n\nWords.`).join('')}\n`));
      const step = (text) => {
        const { doc, change } = facts.doc.type(text);
        facts.advance(doc, change);
        facts.get('words.shown');
      };
      const swapped = (text) => `${text.trim().split('\n\n---\n\n').reverse().join('\n\n---\n\n')}\n`;
      const type = (n) => {
        for (let k = 0; k < n; k++) {
          if (how === 'move') step(swapped(facts.doc.text));
          if (how === 'add') step(`# New\n\nWords.\n\n---\n\n${facts.doc.text}`);
          step(facts.doc.text.replace(/^# New[\s\S]*?---\n\n/, '').replace('# Trip', '# Tripx'));
        }
      };
      facts.get('words.shown');
      recordsFor(openDeck('# Another deck, read in between\n'));
      type(10);
      const reads = factsStats.reads;
      const base = live();
      type(24);
      const grown = live() - base;
      if (!how) assert.equal(factsStats.reads - reads, 24, 'a letter read a slide no one had typed in');
      assert.ok(grown < 5, `${grown.toFixed(1)} MB more reachable after 24 letters`);
    });
  }
});
