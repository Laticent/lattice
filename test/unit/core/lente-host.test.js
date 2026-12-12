/**
 * Unit: Lente's Lattice adapter (lib/core/lente-host.mjs), the Lattice deck as a Lente Doc, in Node as the CLI loads it
 * (engineering/decisions/2026-12-11-lente-deck-state-machine.md §8.2; spine slice 1,
 * engineering/decisions/2026-11-28-slide-spine-on-segno.md §9).
 *
 * What the Studio's side holds is in docs/src/lib/deck-outline/deck-outline.test.ts (incremental equals full on the
 * corpus, its failing arm, ids through structural edits); the generic core on a host with no Lattice code is in
 * docs/src/lib/lente/doc.test.ts. This file holds the adapter on the spine's fixture decks (below).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deckBodyStart, latticeDocAdapter, openDeck } from '../../../lib/core/lente-host.mjs';
import { frontMatterBlockOf, splitSlideChunks } from '../../../lib/core/slide-boundaries.mjs';

// The spine's fixture decks (engineering/decisions/2026-11-28-slide-spine-on-segno.md §10), F1 to F8. They live here, not
// as committed Markdown: each encodes a disagreement later slices settle, so the corpus gates that sweep every committed
// deck (the lint's bake, the directive scan, the meta-record migration) would flag them on purpose.
const FIXTURES = {
  "F1-split-and-hidden.md": "# One\n\nOpening.\n\n---\n\n## Two, part A\n\nFirst half.\n\n## Two, part B\n\nSecond half.\n\n---\n\n# Three\n\nMiddle.\n\n---\n\n<!-- hide -->\n\n# Four\n\nHidden.\n\n---\n\n# Five\n\nClose.\n",
  "F2-leading-link-definition.md": "[a]: https://example.com\n\n---\n\n# One\n\nSee [the site][a].\n\n---\n\n# Two\n\nAgain, [the site][a].\n",
  "F3-empty-slide.md": "# One\n\n---\n\n---\n\n# Three\n",
  "F4-tall-panes.md": "---\nsize: tall\n---\n\n## Q3 pipeline by region\n\n<!-- pane: list -->\n\n- EMEA leads the quarter\n- APAC holds steady\n\n<!-- pane: table -->\n\n| Region | Q2 | Q3 |\n|---|---|---|\n| EMEA | 4.1 | 4.8 |\n| APAC | 3.0 | 3.1 |\n",
  "F5-bom-front-matter.md": "\ufeff---\ntitle: BOM\n---   \n\n# One\n\n---\n\n# Two\n",
  "F6-identical-slides.md": "# Same\n\nBody.\n\n---\n\n# Same\n\nBody.\n\n---\n\n# Other\n",
  "F7-hidden-split.md": "# One\n\n---\n\n<!-- hide -->\n\n## Two, part A\n\nx\n\n## Two, part B\n\ny\n\n---\n\n# Three\n",
  "F8-delete-and-edit.md": "# A\n\nalpha\n\n---\n\n# B\n\nbravo\n\n---\n\n# C\n\ncharlie\n\n---\n\n# D\n\ndelta\n",
};
const fixture = (name) => FIXTURES[name];
const texts = (doc) => doc.units.map((_, i) => doc.unitText(i).trim());

describe('lente-host: the Lattice deck as a Doc', () => {
  it('names its levels section, slide, part, pane', () => {
    assert.deepEqual({ ...latticeDocAdapter.kinds }, { group: 'section', unit: 'slide', part: 'part', piece: 'pane' });
  });

  it('cuts every fixture into the written slides the kernel cuts', () => {
    for (const name of ['F1-split-and-hidden.md', 'F2-leading-link-definition.md', 'F3-empty-slide.md', 'F4-tall-panes.md', 'F5-bom-front-matter.md', 'F6-identical-slides.md', 'F7-hidden-split.md', 'F8-delete-and-edit.md']) {
      const text = fixture(name);
      const doc = openDeck(text);
      // The engine drops a BOM before anything reads the deck (S0); the kernel's splitter expects that already done.
      const s0 = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
      const kernel = splitSlideChunks(s0.slice(frontMatterBlockOf(s0).length)).chunks.map((c) => c.trim());
      // The kernel drops a leading chunk holding only a link definition (disagreement 3); the Doc keeps it as source an
      // edit must keep, as the deck outliner always did. Spine slice 3 settles the one rule.
      const mine = texts(doc).filter((t, i) => !(i === 0 && /^\[[^\]]+\]:\s/.test(t)));
      assert.deepEqual(mine, kernel, name);
    }
  });

  it('F1: five written slides, slide 2 splits in two parts', () => {
    const doc = openDeck(fixture('F1-split-and-hidden.md'));
    assert.equal(doc.units.length, 5);
    assert.deepEqual(
      doc.units.map((u) => u.parts.length),
      [1, 2, 1, 1, 1],
    );
  });

  it('F5: front matter after a BOM, closed by `---   `, is not a slide', () => {
    const text = fixture('F5-bom-front-matter.md');
    assert.equal(text.charCodeAt(0), 0xfeff);
    const doc = openDeck(text);
    assert.ok(deckBodyStart(text) > 1);
    assert.deepEqual(texts(doc), ['# One', '# Two']);
  });

  it('F7: a hidden slide that splits keeps both parts', () => {
    const doc = openDeck(fixture('F7-hidden-split.md'));
    assert.deepEqual(
      doc.units.map((u) => u.parts.length),
      [1, 2, 1],
    );
  });

  it('F8: delete slide B and edit slide C in one change: B is retired, C keeps its own id', () => {
    const text = fixture('F8-delete-and-edit.md');
    const doc = openDeck(text);
    const [A, B, C, D] = doc.units;
    const from = B.from;
    const toA = text.indexOf('charlie');
    const typed = '\n# C, edited\n\n';
    const next = text.slice(0, from) + typed + text.slice(toA);
    const { doc: after, change } = doc.type(next, { from, toA, toB: from + typed.length });
    assert.deepEqual(
      after.units.map((u) => u.id),
      [A.id, C.id, D.id],
    );
    assert.equal(after.indexOf(B.id), -1);
    assert.deepEqual(change.slides, { added: [], removed: [B.id], moved: [], edited: [C.id] });
    assert.equal(change.land, C.id);
    for (const u of after.units) assert.match(u.id, /^s\d+~[0-9a-z]{7}$/);
    // F8 again with no span (a shell, compose or history write): the same answer.
    const bare = doc.type(next);
    assert.deepEqual(bare.doc.units.map((u) => u.id), [A.id, C.id, D.id]);
  });

  it('reads a lens tag through the adapter: the `lens` field of the slide record', () => {
    const doc = openDeck('# A\n\n---\n\n<!-- @meta{lens=brief} -->\n\n# B\n\n---\n\n<!-- _lens: brief -->\n\n# C\n');
    assert.deepEqual([...doc.tags(1).include], ['brief']);
    // The retired comment carrier is not a tag (slice E of the meta record).
    assert.deepEqual([...doc.tags(2).include], []);
  });

  it('reads the lens registry from the front matter', () => {
    const doc = openDeck('---\nlenses:\n  brief: { label: Brief, base: none }\n---\n\n# A\n');
    assert.deepEqual(
      doc.registry.lenses.map((l) => l.id),
      ['full', 'brief'],
    );
  });

  it('a keystroke in a 300-slide deck re-reads one slide and keeps every id', () => {
    const slides = Array.from({ length: 300 }, (_, i) => `# Slide ${i}\n\nBody ${i}.`);
    const text = slides.join('\n\n---\n\n');
    const doc = openDeck(text);
    const at = text.indexOf('Body 150.') + 4;
    const { doc: after, change } = doc.type(`${text.slice(0, at)}!${text.slice(at)}`, { from: at, toA: at, toB: at + 1 });
    assert.deepEqual(
      after.units.map((u) => u.id),
      doc.units.map((u) => u.id),
    );
    assert.deepEqual(change.slides.edited, [doc.units[150].id]);
    // Records before the edit are shared, not copied.
    assert.equal(after.units[10], doc.units[10]);
  });
});
