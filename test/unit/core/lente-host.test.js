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
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { pages } from '@laticent/lente';
import { setBoundaryPluginsOff } from '../../../lib/core/boundary-parser.mjs';
import { deckBodyStart, latticeDocAdapter, openDeck, pageOf, pageRuns, partTexts, writtenSlideSpans } from '../../../lib/core/lente-host.mjs';
import { frontMatterBlockOf, splitSlideChunks } from '../../../lib/core/slide-boundaries.mjs';

// The spine's fixture decks (engineering/decisions/2026-11-28-slide-spine-on-segno.md §10), F1 to F8. They live here, not
// as committed Markdown: each encodes a disagreement later slices settle, so the corpus gates that sweep every committed
// deck (the lint's bake, the directive scan, the meta-record migration) would flag them on purpose. Since the record cut
// (record note §15) the engine reads a hide and a pane marker only as `<!-- @meta{…} -->` records, so F1, F4 and F7 are
// written that way (until 2026-12-12 they used `<!-- hide -->` and `<!-- pane: … -->`, which the engine no longer
// reads), and F4 is a portrait deck: `tall` is no size, so its panes never split.
const FIXTURES = {
  "F1-split-and-hidden.md": "# One\n\nOpening.\n\n---\n\n## Two, part A\n\nFirst half.\n\n## Two, part B\n\nSecond half.\n\n---\n\n# Three\n\nMiddle.\n\n---\n\n<!-- @meta{hide} -->\n\n# Four\n\nHidden.\n\n---\n\n# Five\n\nClose.\n",
  "F2-leading-link-definition.md": "[a]: https://example.com\n\n---\n\n# One\n\nSee [the site][a].\n\n---\n\n# Two\n\nAgain, [the site][a].\n",
  "F3-empty-slide.md": "# One\n\n---\n\n---\n\n# Three\n",
  "F4-tall-panes.md": "---\nsize: portrait\n---\n\n## Q3 pipeline by region\n\n<!-- @meta{pane=list} -->\n\n- EMEA leads the quarter\n- APAC holds steady\n\n<!-- @meta{pane=table} -->\n\n| Region | Q2 | Q3 |\n|---|---|---|\n| EMEA | 4.1 | 4.8 |\n| APAC | 3.0 | 3.1 |\n",
  "F5-bom-front-matter.md": "\ufeff---\ntitle: BOM\n---   \n\n# One\n\n---\n\n# Two\n",
  "F6-identical-slides.md": "# Same\n\nBody.\n\n---\n\n# Same\n\nBody.\n\n---\n\n# Other\n",
  "F7-hidden-split.md": "# One\n\n---\n\n<!-- @meta{hide} -->\n\n## Two, part A\n\nx\n\n## Two, part B\n\ny\n\n---\n\n# Three\n",
  "F8-delete-and-edit.md": "# A\n\nalpha\n\n---\n\n# B\n\nbravo\n\n---\n\n# C\n\ncharlie\n\n---\n\n# D\n\ndelta\n",
  // Lente's F13 (engineering/decisions/2026-12-11-lente-deck-state-machine.md §11): two dividers, one hidden, a divider
  // class set by `carry`, and slides before the first. A carried class that ends the run closes it; a `light` divider opens a
  // section like any divider (the one rule, lib/core/section-boundary.mjs; the owner, 2026-12-18, events 38b5ea5a and 2a27495f).
  "F13-sections.md": "---\npalette: lattice\n---\n\n# Cover\n\n---\n\n# Agenda\n\n---\n\n<!-- @meta{layout=divider, hide} -->\n\n# Backstage\n\n---\n\n# Rehearsal notes\n\n---\n\n<!-- @meta{class=divider, carry} -->\n\n# Results\n\n---\n\n<!-- @meta{class=content, carry} -->\n\n# Revenue\n\n---\n\n<!-- @meta{layout=divider, variant=light} -->\n\n# A closer look\n\n---\n\n```md\n<!-- @meta{layout=divider} -->\n```\n\n# Code, not a divider\n",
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

  it('F13: the outline gives three sections; the hidden divider opens none, the light one opens one', () => {
    // A hidden divider opens no section: the audience's view decides, as in the engine, the agenda, the lint and
    // Present (lib/core/section-boundary.mjs; the owner, 2026-12-18, event 9c99e86f). Its slide stays in the author's
    // outline, marked hidden, inside the section before.
    const doc = openDeck(fixture('F13-sections.md'));
    const author = doc.outline();
    assert.deepEqual(
      author.groups.map((g) => [g.title, g.units.map((u) => u.title)]),
      [
        [null, ['Cover', 'Agenda', 'Backstage', 'Rehearsal notes']],
        ['Results', ['Results', 'Revenue']],
        ['A closer look', ['A closer look', 'Code, not a divider']],
      ],
    );
    assert.equal(author.groups[0].units[2].hidden, true);
    const reader = doc.outline({ reader: true });
    assert.deepEqual(
      reader.groups.map((g) => [g.opener, g.title, g.units.map((u) => u.title)]),
      [
        [null, null, ['Cover', 'Agenda', 'Rehearsal notes']],
        [doc.units[4].id, 'Results', ['Results', 'Revenue']],
        [doc.units[6].id, 'A closer look', ['A closer look', 'Code, not a divider']],
      ],
    );
  });

  it('a carried divider class opens a section on every slide it reaches, as the engine draws each one a divider', () => {
    const text = '# Cover\n\n---\n\n<!-- @meta{class=divider, carry} -->\n\n# One\n\n---\n\n# Two\n\n---\n\n<!-- @meta{layout=content} -->\n\n# Own class\n';
    assert.deepEqual(
      openDeck(text).units.map((u) => u.opens),
      [false, true, true, false],
    );
  });

  it('an edit to what a slide carries re-reads the slides after it, and only until they inherit what they did', () => {
    const slides = ['# Cover', '<!-- @meta{class=divider, carry} -->\n\n# One', '# Two', '# Three', '<!-- @meta{class=content, carry} -->\n\n# Four', '# Five'];
    const text = slides.join('\n\n---\n\n');
    const doc = openDeck(text);
    assert.deepEqual(
      doc.units.map((u) => u.opens),
      [false, true, true, true, false, false],
    );
    const at = text.indexOf(', carry');
    const next = text.slice(0, at) + text.slice(at + ', carry'.length);
    const { doc: after, change } = doc.type(next, { from: at, toA: at + ', carry'.length, toB: at });
    assert.deepEqual(
      after.units.map((u) => u.opens),
      openDeck(next).units.map((u) => u.opens),
    );
    assert.deepEqual(
      after.units.map((u) => u.opens),
      [false, true, false, false, false, false],
    );
    assert.equal(change.sections.changed, true);
    assert.deepEqual(change.slides.edited, [doc.units[1].id]);
    assert.deepEqual(
      after.units.map((u) => u.id),
      doc.units.map((u) => u.id),
    );
    // Slide four carries its own class, so what slide five inherits did not change. A same-length edit shifts nothing,
    // so its record is shared, not re-read; slides two and three, which inherited the edit, are new records.
    const k = text.indexOf('divider, carry') + 'divide'.length;
    const same = `${text.slice(0, k)}x${text.slice(k + 1)}`;
    const { doc: x } = doc.type(same, { from: k, toA: k + 1, toB: k + 1 });
    assert.deepEqual(
      x.units.map((u) => u.opens),
      [false, false, false, false, false, false],
    );
    assert.notEqual(x.units[3], doc.units[3]);
    assert.equal(x.units[5], doc.units[5]);
  });

  it("outlines each pane's title: its `###`, else its record's title", () => {
    const text = '## Q3 at a glance\n\n<!-- @meta{pane=list, title=Pipeline by region} -->\n\n- EMEA leads\n\n<!-- @meta{pane=table} -->\n\n### Bookings\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
    const [unit] = openDeck(text).outline().groups[0].units;
    assert.equal(unit.title, 'Q3 at a glance');
    assert.deepEqual(unit.pieces, ['Pipeline by region', 'Bookings']);
  });

  it('cuts heading parts as the engine does when the deck opens with a byte-order mark (#4071, P3)', () => {
    const require = createRequire(import.meta.url);
    const { createEngine } = require('../../../lib/engine/index.js');
    for (const pre of ['', '\uFEFF', '\uFEFF\uFEFF']) {
      const text = `${pre}---\nsplit: rule\n---\n\n# A\n\n## B\n`;
      const engine = (createEngine().render(text, 'lattice').html.match(/<section\b/g) || []).length;
      assert.equal(openDeck(text).units.reduce((n, u) => n + u.parts.length, 0), engine, JSON.stringify(pre));
    }
  });

  it('reads settings as the engine does: a bare <!-- hide --> hides nothing, and two records on one line apply nothing', () => {
    const bare = openDeck('# A\n\n---\n\n<!-- hide -->\n\n# B\n').outline();
    assert.deepEqual(
      bare.groups[0].units.map((u) => u.hidden),
      [false, false],
    );
    // A block shorter than a comment, or one whose first `-->` is not its end, is no record (CodeQL's suffix check).
    const short = openDeck('# A\n\n---\n\n<!-- @meta{class=divider} --> x\n\n# B\n');
    assert.deepEqual(
      short.units.map((u) => u.opens),
      [false, false],
    );
    const pair = openDeck('# A\n\n---\n\n<!-- @meta{class=divider} --><!-- @meta{class=content} -->\n\n# B\n');
    assert.deepEqual(
      pair.units.map((u) => u.opens),
      [false, false],
    );
  });

  it('a change of plugin rules re-reads every slide: a record inside a $$ block is text only while math is off', () => {
    const text = '# A\n\n---\n\n$$\n<!-- @meta{class=divider, hide} -->\n$$\n\n# B\n\n---\n\n# C\n';
    try {
      setBoundaryPluginsOff(['math']);
      assert.deepEqual(
        openDeck(text).outline().groups.flatMap((g) => g.units.map((u) => u.hidden)),
        [false, true, false],
      );
      setBoundaryPluginsOff([]);
      const doc = openDeck(text);
      assert.deepEqual(
        doc.units.map((u) => u.opens),
        [false, false, false],
      );
      assert.deepEqual(
        doc.outline().groups.flatMap((g) => g.units.map((u) => u.hidden)),
        [false, false, false],
      );
    } finally {
      setBoundaryPluginsOff([]);
    }
  });

  it('a key that turns a line into a link definition re-reads the slide: the definition lets a tag swallow a record', () => {
    // The S7 checker's repro on #4071: with `[a] /u` a paragraph, `<x-y>` continues it and the record is its own block;
    // typing `:` makes `[a]: /u` a definition, `<x-y>` opens an HTML block, and the record inside it applies nothing.
    for (const record of ['@meta{class=divider}', '@meta{hide}']) {
      const text = `# A\n\n---\n\n[a] /u\n<x-y>\n<!-- ${record} -->\n\n# B\n`;
      const doc = openDeck(text);
      const at = text.indexOf('] /u') + 1;
      const next = `${text.slice(0, at)}:${text.slice(at)}`;
      const { doc: after } = doc.type(next, { from: at, toA: at, toB: at + 1 });
      const fresh = openDeck(next);
      assert.deepEqual(
        after.units.map((u) => u.opens),
        fresh.units.map((u) => u.opens),
      );
      assert.deepEqual(
        after.outline().groups.flatMap((g) => g.units.map((u) => u.hidden)),
        fresh.outline().groups.flatMap((g) => g.units.map((u) => u.hidden)),
      );
      assert.deepEqual(
        fresh.units.map((u) => u.opens),
        [false, false],
      );
    }
  });
});

// The `pages` view against the engine (spine §7, §9 slice 2): where nothing auto-splits, the pages Lente counts from the
// source are the pages the engine renders and numbers, hidden ones left out. F4's panes split on a tall deck, through
// the lint core's reading of the engine's own `arrangePanes` call, the rule the Studio and the CLI pass as `pieces`.
describe('lente-host: pages equal the engine`s shown pages', () => {
  const require = createRequire(import.meta.url);
  const { createEngine } = require('../../../lib/engine/index.js');
  const lintCore = require('../../../lib/authoring/lint-core.js');
  const shown = (text) => (createEngine().render(text, 'lattice').html.match(/<section\b[^>]*>/g) || []).filter((s) => !/\sdata-lattice-hidden\b/.test(s)).length;
  const piecesFor = (text) => (unit) => (lintCore.paneSplitLine(unit, text) >= 0 ? 2 : 1);
  for (const [name, want] of [['F1-split-and-hidden.md', 5], ['F2-leading-link-definition.md', 2], ['F3-empty-slide.md', 3], ['F4-tall-panes.md', 2], ['F7-hidden-split.md', 2]]) {
    it(`${name}: ${want} pages, as the engine shows`, () => {
      const text = fixture(name);
      const doc = openDeck(text);
      const ps = pages(doc, { pieces: piecesFor(text) });
      assert.equal(ps.length, want);
      assert.equal(shown(text), want);
      assert.deepEqual(ps.map((p) => p.number), ps.map((_, i) => i + 1));
    });
  }
  it('F1: the written view keeps all five slides, the hidden one marked', () => {
    const doc = openDeck(fixture('F1-split-and-hidden.md'));
    assert.equal(doc.units.length, 5);
    assert.deepEqual(doc.units.map((_, i) => doc.hidden(i)), [false, false, false, true, false]);
  });
  it('the failing arm: with no pane rule, F4 counts its panes slide whole, one page short of the engine', () => {
    const text = fixture('F4-tall-panes.md');
    assert.equal(pages(openDeck(text)).length, shown(text) - 1);
  });
});

// `pageOf` against real renders (spine §7, option D; §9 slice 6): every stamp the engine writes maps back to a slide of
// the source, at wide and at portrait (where panes split), and the map agrees with the render on what is hidden and,
// for each shown page, on its number: the engine's shown numbers are Lente's `pages`, where nothing auto-splits.
describe('lente-host: pageOf round-trips every stamp of a render', () => {
  const require = createRequire(import.meta.url);
  const { createEngine } = require('../../../lib/engine/index.js');
  const lintCore = require('../../../lib/authoring/lint-core.js');
  // The engine's document carries no stamp; the split path stamps it with this call, as every render reader then sees it.
  const { stampSlideNumbers } = require('../../../lib/engine/split-gate.js');
  const sections = (text) => (stampSlideNumbers(createEngine().render(text, 'lattice').html).match(/<section\b[^>]*>/g) || []).map((tag) => ({
    stamp: /\sdata-lattice-slide="([^"]*)"/.exec(tag)?.[1] ?? '',
    hidden: /\sdata-lattice-hidden\b/.test(tag),
    number: Number(/\sdata-lattice-pagination="(\d+)"/.exec(tag)?.[1] ?? 0),
  }));
  const sized = (text, size) => (text.startsWith('---\n') ? text.replace(/^---\n(?:size: \w+\n)?/, `---\nsize: ${size}\n`) : `---\nsize: ${size}\npagination: true\n---\n\n${text}`);
  for (const name of Object.keys(FIXTURES)) {
    for (const size of ['16:9', 'portrait']) {
      it(`${name} at ${size}`, () => {
        const text = sized(fixture(name).replace(/^﻿/, ''), size).replace('---\nsize', '---\npagination: true\nsize');
        const doc = openDeck(text);
        const pieces = (unit) => (lintCore.paneSplitLine(unit, text) >= 0 ? 2 : 1);
        const shownPages = pages(doc, { pieces });
        let shown = 0;
        const perUnit = new Array(doc.units.length).fill(0);
        const shownPerUnit = new Array(doc.units.length).fill(0);
        for (const s of sections(text)) {
          const ref = pageOf(doc, s.stamp, { pieces });
          if (ref && ref.run === 0) {
            perUnit[doc.indexOf(ref.slide)] += 1;
            if (!ref.hidden) shownPerUnit[doc.indexOf(ref.slide)] += 1;
          }
          assert.ok(ref, `${name}: stamp ${JSON.stringify(s.stamp)} maps to a slide`);
          assert.equal(ref.hidden, s.hidden, `${name}: stamp ${s.stamp} hidden`);
          if (s.hidden) continue;
          const page = shownPages[shown++];
          assert.equal(page.slide, ref.slide, `${name}: shown page ${shown} is the stamp's slide`);
          if (s.number) assert.equal(s.number, page.number, `${name}: stamp ${s.stamp} shows the page number pages gives`);
        }
        assert.equal(shown, shownPages.length, `${name}: every page is rendered`);
        // `pageRuns` is the same render grouped by written slide: the preview's order, then the export's.
        assert.deepEqual(pageRuns(doc, { pieces }), perUnit, `${name}: pageRuns is the render's sections per written slide`);
        assert.deepEqual(pageRuns(doc, { pieces, shown: true }), shownPerUnit, `${name}: pageRuns shown leaves hidden slides out`);
      });
    }
  }
  it('a stamp the deck does not have, or no stamp at all, maps to nothing; `.k` is the render`s own page', () => {
    const doc = openDeck(fixture('F8-delete-and-edit.md'));
    assert.equal(pageOf(doc, '9'), null);
    assert.equal(pageOf(doc, ''), null);
    assert.equal(pageOf(doc, 'x'), null);
    assert.deepEqual(pageOf(doc, '2.3'), { slide: doc.units[1].id, part: 0, piece: 0, hidden: false, run: 2 });
  });
  // An export drops hidden slides before it renders, so its stamp N is Lente's page N (lente-agreement drives the real CLI).
  it('shown: a stamp counts shown pages, a heading part and a pane piece each one, and a leading link definition none', () => {
    const text = '[a]: https://example.com\n\n---\n\n# One\n\n---\n\n<!-- @meta{hide} -->\n\n# Hidden\n\n---\n\n## Two A\n\nx\n\n## Two B\n\ny\n\n---\n\n# Three\n';
    const doc = openDeck(text);
    const at = (st, o) => {
      const r = pageOf(doc, st, o);
      return r && `${doc.indexOf(r.slide)}/${r.part}/${r.piece}/${r.run}`;
    };
    assert.deepEqual(['1', '2', '3', '4', '3.2'].map((st) => at(st, { shown: true })), ['1/0/0/0', '3/0/0/0', '3/1/0/0', '4/0/0/0', '3/1/0/1']);
    assert.equal(at('5', { shown: true }), null);
    assert.deepEqual(['1', '2', '3'].map((st) => at(st)), ['1/0/0/0', '2/0/0/0', '3/0/0/0'], 'the preview counts the hidden slide');
    assert.deepEqual(pageRuns(doc), [0, 1, 1, 2, 1]);
    assert.deepEqual(pageRuns(doc, { shown: true }), [0, 1, 0, 2, 1]);
    assert.deepEqual(pageRuns(doc, { shown: true, pieces: (u) => (/Three/.test(u) ? 2 : 1) }), [0, 1, 0, 2, 2]);
  });
});

// One hide rule for every reader of a slide's text (review of #4119 at f8e272a): the Studio's writer and the diagnostics
// (`slideHidden`), the Doc (`rules.hidden`, which `pages` reads) and the engine's `data-lattice-hidden` agree on each
// shape, two records on one line included: the engine expands only a whole record per block, so that line hides nothing.
describe('lente-host: every hide reader agrees with the engine', async () => {
  const require = createRequire(import.meta.url);
  const { createEngine } = require('../../../lib/engine/index.js');
  const { slideHidden } = await import('../../../lib/core/slide-hidden.mjs');
  const engineHidden = (slide) => {
    const tags = createEngine().render(`# A\n\n---\n\n${slide}`, 'lattice').html.match(/<section\b[^>]*>/g) || [];
    return /\sdata-lattice-hidden\b/.test(tags[1] ?? '');
  };
  const cases = {
    record: '<!-- @meta{hide} -->\n\n# B\n',
    'record with other keys': '<!-- @meta{class=divider, hide} -->\n\n# B\n',
    'old bare comment': '<!-- hide -->\n\n# B\n',
    'old directive comment': '<!-- _hide: true -->\n\n# B\n',
    'two records on one line, hide first': '<!-- @meta{hide} --><!-- @meta{class=content} -->\n\n# B\n',
    'two records on one line, hide last': '<!-- @meta{class=content} --><!-- @meta{hide} -->\n\n# B\n',
    'a note then a record on one line': '<!-- note --> <!-- @meta{hide} -->\n\n# B\n',
    'text after the record': '<!-- @meta{hide} --> x\n\n# B\n',
    fenced: '```md\n<!-- @meta{hide} -->\n```\n\n# B\n',
    quoted: '> <!-- @meta{hide} -->\n\n# B\n',
    'last wins, off': '<!-- @meta{hide} -->\n\n<!-- @meta{hide=false} -->\n\n# B\n',
    'last wins, on': '<!-- @meta{hide=false} -->\n\n<!-- @meta{hide} -->\n\n# B\n',
    crlf: '<!-- @meta{hide} -->\r\n\r\n# B\r\n',
    'record over lines': '<!-- @meta{\n  hide\n} -->\n\n# B\n',
  };
  for (const [name, text] of Object.entries(cases)) {
    it(name, () => {
      const want = engineHidden(text);
      assert.equal(slideHidden(text), want, 'slideHidden');
      assert.equal(latticeDocAdapter.rules.hidden(text), want, 'rules.hidden');
    });
  }
  it('the engine hides on a whole record and on nothing else here', () => {
    assert.equal(engineHidden(cases.record), true);
    assert.equal(engineHidden(cases['two records on one line, hide first']), false);
  });
});

// The Studio's written view (engineering/decisions/2026-12-21-lente-code-complete-plan.md, PR 3): deck-lint's
// `splitSlides` and `slideRanges`, the coach and the chat's splice read `writtenSlideSpans`, never a cut of their own.
describe('lente-host: writtenSlideSpans, the written view without a Doc', () => {
  const spansOfDoc = (doc) => doc.units.map((u) => ({ from: u.from, start: u.start, end: u.end }));
  it("is the Doc's units on every fixture, hidden slides included", () => {
    for (const [name, text] of Object.entries(FIXTURES)) {
      const got = writtenSlideSpans(text).map(({ from, start, end }) => ({ from, start, end }));
      assert.deepEqual(got, spansOfDoc(openDeck(text)), name);
    }
  });
  it("`to` ends each slide's trimmed text", () => {
    for (const [name, text] of Object.entries(FIXTURES)) {
      const doc = openDeck(text);
      assert.deepEqual(
        writtenSlideSpans(text).map((r) => text.slice(r.start, r.to)),
        texts(doc),
        name,
      );
    }
  });
  it('reads a body as a body: a stripped body gives the same slides as its deck', () => {
    for (const [name, text] of Object.entries(FIXTURES)) {
      const at = deckBodyStart(text);
      const body = text.slice(at);
      const whole = writtenSlideSpans(text).map((r) => text.slice(r.start, r.to));
      assert.deepEqual(writtenSlideSpans(body, { body: true }).map((r) => body.slice(r.start, r.to)), whole, name);
    }
    // Without `body`, a body that opens with a separator would read its first slide as front matter (the Fuoco checker).
    const body = '---\n\n# A\n\n---\n\n# B\n';
    assert.deepEqual(writtenSlideSpans(body, { body: true }).map((r) => body.slice(r.start, r.to)), ['# A', '# B']);
  });
  it('F2: the leading link definition is a slide, so a rejoin keeps every link that uses it', () => {
    const text = fixture('F2-leading-link-definition.md');
    const slides = writtenSlideSpans(text).map((r) => text.slice(r.start, r.to));
    assert.equal(slides[0], '[a]: https://example.com');
    assert.equal(`${slides.join('\n\n---\n\n')}\n`, text);
  });
  it('an empty deck, and a blank one, have no written slides', () => {
    assert.deepEqual(writtenSlideSpans(''), []);
    assert.deepEqual(writtenSlideSpans('---\nx: 1\n---\n\n  \n'), []);
  });
});

// followups.d/4433-p3 (closed): the engine drops ONE byte-order mark, at the start of the file. One after the front
// matter is text to markdown-it, so `\uFEFF---` there is a paragraph, not a break.
describe('lente-host: a byte-order mark after the front matter is text', () => {
  const deck = '---\npalette: indaco\n---\n\uFEFF---\n\n# Two\n';
  it('keeps the line in the slide, as the engine renders it', () => {
    assert.deepEqual(partTexts(deck), ['---\n\n# Two']);
    assert.equal(openDeck(deck).units.length, 1);
  });
  it('a mark at the start of the file still drops (F5)', () => {
    assert.deepEqual(partTexts('\uFEFF---\nx: 1\n---\n\n# One\n\n---\n\n# Two\n'), ['# One', '# Two']);
  });
  it('typing after it gives what opening the new text gives', () => {
    let doc = openDeck(deck);
    let text = deck;
    for (const [at, ins] of [[text.indexOf('# Two') + 5, ' more'], [text.length, '\n---\n\n# Three\n']]) {
      const next = text.slice(0, at) + ins + text.slice(at);
      doc = doc.type(next, { from: at, toA: at, toB: at + ins.length }).doc;
      text = next;
      assert.deepEqual(spansOfUnits(doc), spansOfUnits(openDeck(text)));
    }
  });
});
const spansOfUnits = (doc) => doc.units.map((u) => [u.from, u.start, u.end, [...u.parts]]);
