/**
 * HIDDEN SLIDES (`<!-- @meta{hide} -->`, engineering/decisions/2026-11-06-hidden-slides.md).
 *
 * A hidden slide stays in the rendered document, marked `data-lattice-hidden`, so the editor can show it; it
 * takes no page number, is not in the total, and a hidden divider opens no section. The Studio's slice path
 * renders one slide alone and SUPPLIES its position (`supplyablePosition`), so the second half of this file is an
 * oracle: every slide rendered alone with the supplied position must carry the same number, total, rail and
 * glyph as the same slide inside the whole-deck render.
 */
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const { createEngine } = require('../../../lib/engine/index.js');

let core;
let hideOn;
before(async () => {
  core = await import('../../../lib/diagnostics/slice-equivalence-core.mjs');
  ({ hideOn } = await import('../../../lib/core/meta-keys.mjs'));
});

const sectionsOf = (html) => html.match(/<section[\s\S]*?<\/section>/g) || [];
const attr = (s, name) => (s.match(new RegExp(`<section[^>]*\\s${name}="([^"]*)"`)) || [])[1];
const rail = (html) => (html.match(/<div class="tile-progress"[\s\S]*?<\/div>/) || [''])[0];
const glyph = (html) => (html.match(/class="tile-watermark[^"]*"[^>]*>([^<]*)</) || ['', ''])[1];
const deckOf = (slides, fm = '') => `---\npalette: indaco\npagination: true\n${fm}---\n\n${slides.join('\n\n---\n\n')}\n`;
// `progress-track: on` draws the rail from two sections, so a six-slide fixture has one to compare.
const RAIL_ON = 'progress-track: on\n';
const marker = (html) => (html.match(/<span class="divider-marker-count">([^<]*)</) || ['', ''])[1];
const stamp = (html) => (html.match(/data-lat-section="([^"]*)"/) || ['', ''])[1];
const topicEyebrow = (html) => (html.match(/<p data-derived="section"><code>([^<]*)</) || ['', ''])[1];

const BODY = (n) => `<!-- @meta{class=form watermark} -->\n\n## Body ${n}.`;
const DIVIDER = (n) => `<!-- @meta{layout=divider} -->\n\n# Part ${n}`;
const hide = (slide, form = '<!-- @meta{hide} -->') => `${form}\n${slide}`;

describe('hideOn: the value rule', () => {
  test('bare or an explicit on hides; anything else shows', () => {
    for (const v of ['', 'true', 'yes', 'on', '1', ' "true" ', 'TRUE', 'true # backup']) assert.equal(hideOn(v), true, JSON.stringify(v));
    for (const v of ['false', 'no', 'off', '0', 'FALSE', "'false'", 'false # shown again', 'if short on time']) assert.equal(hideOn(v), false, JSON.stringify(v));
  });
});

describe('engine: a hidden slide is marked and takes no number', () => {
  const forms = ['<!-- @meta{hide} -->', '<!-- @meta{hide} -->', '<!-- @meta{hide=true} -->', '<!-- @meta{hide=yes} -->'];
  for (const form of forms) {
    test(`${form} hides the slide and the shown slides number 1..N`, () => {
      const html = createEngine().render(deckOf([BODY(1), hide(BODY(2), form), BODY(3)]), 'lattice').html;
      const s = sectionsOf(html);
      assert.equal(s.length, 3, 'the hidden slide stays in the document');
      assert.equal(attr(s[1], 'data-lattice-hidden'), 'true');
      assert.equal(attr(s[1], 'data-lattice-pagination'), undefined, 'a hidden slide shows no number');
      assert.deepEqual([attr(s[0], 'data-lattice-pagination'), attr(s[2], 'data-lattice-pagination')], ['1', '2']);
      assert.deepEqual([attr(s[0], 'data-lattice-pagination-total'), attr(s[2], 'data-lattice-pagination-total')], ['2', '2']);
      assert.doesNotMatch(s[1], /hide/, 'the directive comment is consumed, never painted or kept as a note');
    });
  }

  test('`_hide: false` shows the slide', () => {
    const s = sectionsOf(createEngine().render(deckOf([BODY(1), hide(BODY(2), '<!-- @meta{hide=false} -->')]), 'lattice').html);
    assert.equal(attr(s[1], 'data-lattice-hidden'), undefined);
    assert.equal(attr(s[1], 'data-lattice-pagination'), '2');
  });

  test('hide is slide-scoped: an un-underscored `hide` does not carry onto later slides', () => {
    const s = sectionsOf(createEngine().render(deckOf([hide(BODY(1)), BODY(2), BODY(3)]), 'lattice').html);
    assert.deepEqual(s.map((x) => attr(x, 'data-lattice-hidden') ?? '-'), ['true', '-', '-']);
    assert.deepEqual(s.map((x) => attr(x, 'data-lattice-pagination') ?? '-'), ['-', '1', '2']);
  });

  test('a hidden divider opens no section: the rail and the glyph count shown dividers only', () => {
    const s = sectionsOf(createEngine().render(deckOf([DIVIDER(1), BODY(1), hide(DIVIDER(2)), BODY(2), DIVIDER(3), BODY(3)], RAIL_ON), 'lattice').html);
    assert.equal(glyph(s[3]), '01', 'the slide after a hidden divider stays in the section before it');
    assert.equal(glyph(s[5]), '02');
    assert.ok(rail(s[1]), 'the rail draws (progress-track: on), so the comparison below is not two empty strings');
    assert.equal((rail(s[5]).match(/<span/g) || []).length, 2, 'two shown sections, two marks');
    assert.equal((rail(s[5]).match(/<span/g) || []).length, (rail(s[1]).match(/<span/g) || []).length);
  });

  test('a hidden divider draws no marker and advances neither the numeral nor a topic eyebrow', () => {
    const NUMBERED = (n) => `<!-- @meta{layout=divider, class=numbered} -->\n\n## Part ${n}`;
    const TOPIC = '<!-- @meta{layout=topic} -->\n\n## A topic\n\nBody.';
    const s = sectionsOf(createEngine().render(deckOf([NUMBERED(1), TOPIC, hide(NUMBERED(2)), TOPIC, NUMBERED(3), TOPIC], RAIL_ON), 'lattice').html);
    assert.deepEqual([marker(s[0]), marker(s[2]), marker(s[4])], ['1/2', '', '2/2']);
    assert.deepEqual([stamp(s[0]), stamp(s[4])], ['01', '02'], 'the third divider is the second shown one');
    assert.deepEqual([topicEyebrow(s[1]), topicEyebrow(s[3]), topicEyebrow(s[5])], ['01 · Part 1', '01 · Part 1', '02 · Part 3']);
    assert.equal(stamp(s[2]), '', 'a hidden numbered divider carries no number (it would read 01 again)');
  });

  test('a hidden divider does not split the topic track: its topics stay in the shown section', () => {
    const TOPIC = (n) => `<!-- @meta{layout=topic} -->\n\n## ${n}\n\nBody.`;
    const s = sectionsOf(createEngine().render(deckOf([DIVIDER(1), TOPIC('Alpha'), DIVIDER(2), TOPIC('Bravo'), TOPIC('Charlie'),
      hide(DIVIDER(3)), TOPIC('Delta'), TOPIC('Echo')], RAIL_ON), 'lattice').html);
    const track = (html) => [...html.matchAll(/<li[^>]*>([^<]*)</g)].map((m) => m[1]);
    for (const k of [3, 4, 6, 7]) assert.deepEqual(track(s[k]), ['Bravo', 'Charlie', 'Delta', 'Echo'], `slide ${k + 1}`);
  });
});

describe('the checker\'s findings, pinned', () => {
  const marks = (md) => sectionsOf(createEngine().render(md, 'lattice').html).map((x) => (attr(x, 'data-lattice-hidden') ? 'H' : attr(x, 'data-lattice-pagination') ?? '-'));

  test('split: headings — a hide anywhere in a `---` block hides every part of it', () => {
    const md = '---\npalette: indaco\nsplit: headings\npagination: true\n---\n\n## A\n\n---\n\n<!-- @meta{hide} -->\n## C1\n\nc\n\n## C2\n\n---\n\n## D1\n\n<!-- @meta{hide} -->\n## D2\n\n---\n\n## E\n';
    assert.deepEqual(marks(md), ['1', 'H', 'H', 'H', 'H', '2']);
  });

  test('a hidden pane-split slide hides every pane page', () => {
    const md = '---\npalette: indaco\npagination: true\nsize: square\n---\n\n# A\n\n---\n\n<!-- @meta{hide} -->\n## Panes.\n\n<!-- @meta{layout=columns, class=ratio-55-45} -->\n<!-- @meta{pane=bar} -->\n\np95.\n\n- Before `840`\n- After `190`\n\n<!-- @meta{pane=list} -->\n\n- one\n- two\n\n---\n\n# C\n';
    const m = marks(md);
    assert.deepEqual([m[0], m[m.length - 1]], ['1', '2']);
    assert.ok(m.slice(1, -1).length >= 1 && m.slice(1, -1).every((x) => x === 'H'), m.join(' '));
    const page = core.supplyablePosition(md, 2, 3, [1, 2, 1]);
    assert.deepEqual([page.offset, page.total], [1, 2]);
  });

  test('a hide inside a line of text is not a directive, in the engine or the source reader', () => {
    const md = deckOf([BODY(1), '## B with inline <!-- @meta{hide} --> comment', BODY(3)]);
    assert.deepEqual(marks(md), ['1', '2', '3']);
    assert.equal(core.slideSourceHidden('## B with inline <!-- @meta{hide} --> comment'), false);
  });

  // Present, Share and Print skip what `slideSourceHidden` hides, and the export refusal asks `everySlideHidden`: an old
  // comment, which the door blanks, must hide nothing there, or those surfaces skip a slide the PDF shows (#4071, P3).
  test('an old `<!-- hide -->` or `<!-- _hide: true -->` comment hides nothing, in the engine or the source readers', () => {
    for (const old of ['<!-- hide -->', '<!-- _hide -->', '<!-- _hide: true -->']) {
      const slide = `${old}\n\n## B`;
      assert.deepEqual(marks(deckOf([BODY(1), slide, BODY(3)])), ['1', '2', '3'], old);
      assert.equal(core.slideSourceHidden(slide), false, old);
      assert.equal(core.everySlideHidden(`${old}\n\n# A\n\n---\n\n${slide}\n`), false, old);
    }
  });

  test('front-matter `hide:` hides nothing: hide is a slide key', () => {
    const md = '---\npalette: indaco\npagination: true\nhide: true\n---\n\n## A\n\n---\n\n## B\n';
    assert.deepEqual(marks(md), ['1', '2']);
  });

  test('a note that starts with the word does not hide the slide', () => {
    assert.deepEqual(marks(deckOf([BODY(1), hide(BODY(2), '<!-- @meta{hide=if short on time} -->')])), ['1', '2']);
    assert.equal(core.slideSourceHidden('<!-- @meta{hide=if short on time} -->\n## B'), false);
  });
});

describe('the second checker\'s findings, pinned', () => {
  const marks = (md) => sectionsOf(createEngine().render(md, 'lattice').html).map((x) => (attr(x, 'data-lattice-hidden') ? 'H' : attr(x, 'data-lattice-pagination') ?? '-'));

  test('`> <!-- @meta{hide} -->` is not a directive, in the engine or the source reader', () => {
    const quoted = '> <!-- @meta{hide} -->\n> quoted\n\n## B';
    assert.deepEqual(marks(deckOf([BODY(1), quoted, BODY(3)])), ['1', '2', '3']);
    assert.equal(core.slideSourceHidden(quoted), false);
  });

  test('split: headings — a block is shown or hidden WHOLE, whichever part its comments sit in', () => {
    const md = '---\npalette: indaco\nsplit: headings\npagination: true\n---\n\n<!-- @meta{hide} -->\n## B1\n\nb\n\n<!-- @meta{hide=false} -->\n## B2\n\n---\n\n## C\n';
    assert.deepEqual(marks(md), ['1', '2', '3']);
  });

  test('`<!-- @meta{hide=if short on time} -->` stays a speaker note and hides nothing', () => {
    const { html } = createEngine().render(deckOf([BODY(1), '<!-- @meta{hide=if short on time} -->\n## B']), 'lattice');
    assert.match(html, /hide: if short on time/);
    assert.deepEqual(marks(deckOf([BODY(1), '<!-- @meta{hide=if short on time} -->\n## B'])), ['1', '2']);
  });
});

describe('slice path: the supplied position == the whole-deck render', () => {
  const cases = [
    ['hidden in the middle', [BODY(1), hide(BODY(2)), BODY(3), BODY(4)]],
    ['hidden first', [hide(BODY(1)), BODY(2), BODY(3)]],
    ['hidden last', [BODY(1), BODY(2), hide(BODY(3))]],
    ['two hidden in a row, spot form', [BODY(1), hide(BODY(2), '<!-- @meta{hide} -->'), hide(BODY(3), '<!-- @meta{hide=true} -->'), BODY(4)]],
    ['explicitly shown', [BODY(1), hide(BODY(2), '<!-- @meta{hide=false} -->'), BODY(3)]],
    ['hidden divider', [DIVIDER(1), BODY(1), hide(DIVIDER(2)), BODY(2), DIVIDER(3), BODY(3)]],
    ['hidden divider, rail on', [DIVIDER(1), BODY(1), hide(DIVIDER(2)), BODY(2), DIVIDER(3), BODY(3)], RAIL_ON],
    // A slide picked by its place (lib/engine/positional.js): the place counts the hidden slide, alone as in the deck.
    ['positional rules, a slide hidden', [BODY(1), hide(BODY(2)), BODY(3), BODY(4), BODY(5)], 'style: "section:nth-of-type(3) h2 { outline: 1px solid } section:last-child { outline: 0 } section:nth-of-type(odd) { x: 1 }"\n'],
  ];

  test('a `hide` shown inside code is not a directive, and the slice path still positions every slide', () => {
    // The source reader PARSES (lib/core/hide-directive.mjs via the boundary parser), so a fenced sample is code to it
    // exactly as it is to the engine: no refusal, and the supplied position is the whole-deck one.
    const slides = [BODY(1), '## Teaching\n\n```md\n<!-- @meta{hide} -->\n```', BODY(3)];
    const deck = deckOf(slides);
    const full = sectionsOf(createEngine().render(deck, 'lattice').html);
    assert.deepEqual(full.map((x) => attr(x, 'data-lattice-pagination')), ['1', '2', '3']);
    assert.equal(attr(full[1], 'data-lattice-hidden'), undefined);
    assert.deepEqual(core.supplyablePosition(deck, 1, slides.length), { offset: 1, total: 3, at: 2, of: 3, deckSection: undefined });
  });

  for (const [label, slides, fm = ''] of cases) {
    test(label, () => {
      const engine = createEngine();
      const deck = deckOf(slides, fm);
      const full = sectionsOf(engine.render(deck, 'lattice').html);
      assert.equal(full.length, slides.length);
      slides.forEach((slide, k) => {
        const page = core.supplyablePosition(deck, k, slides.length);
        assert.ok(page, `${label}: slide ${k + 1} got no supplyable position`);
        const alone = sectionsOf(engine.render(deckOf([slide], fm), 'lattice', { page }).html)[0];
        for (const a of ['data-lattice-hidden', 'data-lattice-pagination', 'data-lattice-pagination-total']) {
          assert.equal(attr(alone, a), attr(full[k], a), `${label}: ${a} differs on slide ${k + 1}`);
        }
        assert.equal(rail(alone), rail(full[k]), `${label}: rail differs on slide ${k + 1}`);
        // A slide's place in the deck (lib/engine/positional.js): alone, it earns the classes it earns in its deck.
        const pos = (x) => (attr(x, 'class') || '').split(/\s+/).filter((c) => c.startsWith('lattice-pos-')).join(' ');
        assert.equal(pos(alone), pos(full[k]), `${label}: position classes differ on slide ${k + 1}`);
        assert.equal(glyph(alone), glyph(full[k]), `${label}: glyph differs on slide ${k + 1}`);
      });
    });
  }
});
