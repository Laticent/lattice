/**
 * Unit: a `_class:` directive belongs to ONE slide (#1329).
 *
 * The PDF path used to answer "what band is this diagram in?" by scanning the whole
 * document up to the fence and taking the last `<!-- @meta{class="…"} -->` it found. `before`
 * never reset at a slide boundary, and Marp's `_class` is a SINGLE-SLIDE directive, so
 * a bare slide following a `<!-- @meta{class=dark} -->` slide got a DARK-baked diagram on a
 * light canvas: white node ink on a light chip. The fallback was asymmetric too —
 * once any `_class:` had appeared earlier in the deck, the deck default stopped being
 * consulted for every later slide, whether or not that slide declared anything.
 *
 * These are behavior tests, deliberately: the previous form of this logic lived inline
 * in a CLI that renders on require, so the only available assertion was `assert.match`
 * on its source text — which cannot fail for a semantic error.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const latticeEngine = require('../../../lib/engine');
const { slideClassSpans, slideClassAt, slideIndexAt } = require('../../../lib/core/slide-class-spans');

const FM = '---\nmarp: true\npalette: onyx\n---\n';
const deck = (body) => FM + body;

const engine = latticeEngine.createEngine();

/**
 * What the REAL render puts on each `<section>`.
 *
 * The cases below are cross-checked against this rather than against a
 * hand-written expectation, because a hand-written one is the same act that
 * produced the defect: someone deciding, without rendering, what the engine
 * would have done.
 */
function sectionClasses(src) {
  return [...engine.render(src).html.matchAll(/<section\b[^>]*\bclass="([^"]*)"/g)]
    .map((m) => m[1].split(/\s+/).filter(Boolean));
}

/** Assert every reconstructed class token really lands on the section that renders. */
function assertMatchesRender(src, expected) {
  const { spans } = slideClassSpans(src);
  assert.deepEqual(spans.map((s) => s.slideClass), expected);
  const classes = sectionClasses(src);
  assert.equal(classes.length, spans.length, 'slide count must match the render');
  spans.forEach((span, i) => {
    for (const token of span.slideClass.split(/\s+/).filter(Boolean)) {
      assert.ok(classes[i].includes(token),
        `slide ${i}: source says \`${token}\`, section is \`${classes[i].join(' ')}\``);
    }
  });
}

/** The `_class:` in force at each `@` marker, in order. */
function classesAtMarkers(src) {
  const { spans } = slideClassSpans(src);
  const out = [];
  for (let i = src.indexOf('@MARK'); i !== -1; i = src.indexOf('@MARK', i + 1)) {
    out.push(slideClassAt(spans, i));
  }
  return out;
}

describe('slideClassSpans — a directive belongs to its own slide', () => {
  test('#1329: a bare slide after a `_class: dark` slide inherits NOTHING', () => {
    const src = deck([
      '<!-- @meta{class=dark} -->',
      '',
      '## Dark slide',
      '',
      '@MARK',
      '',
      '---',
      '',
      '## Light slide, no directive',
      '',
      '@MARK',
      '',
    ].join('\n'));
    assert.deepEqual(classesAtMarkers(src), ['dark', ''],
      'the second slide declares no `_class:`, so it must fall back to the DECK default — '
      + 'carrying `dark` forward is #1329, and it bakes white node ink onto a light chip');
  });

  test('a directive placed AFTER the content still governs its own slide', () => {
    // Marp does not care where in the slide the comment sits, and neither may this:
    // the old scan happened to work for a leading directive and only for that.
    const src = deck(['## Heading', '', '@MARK', '', '<!-- @meta{class=dark} -->', ''].join('\n'));
    assert.deepEqual(classesAtMarkers(src), ['dark']);
  });

  test('the LAST directive on a slide wins, and does not leak to the next', () => {
    const src = deck([
      '<!-- @meta{class=light} -->',
      '<!-- @meta{class=dark} -->',
      '@MARK',
      '',
      '---',
      '',
      '@MARK',
      '',
    ].join('\n'));
    assert.deepEqual(classesAtMarkers(src), ['dark', '']);
  });

  test('every thematic-break FORM is a boundary, not just a literal `---`', () => {
    // The engine splits on markdown-it's top-level `hr` tokens. A line-regex splitter
    // sees only `---`, so `***` and `___` would silently carry a directive forward.
    for (const rule of ['---', '***', '___', '- - -', '* * *']) {
      const src = deck(['<!-- @meta{class=dark} -->', '@MARK', '', rule, '', '@MARK', ''].join('\n'));
      assert.deepEqual(classesAtMarkers(src), ['dark', ''], `\`${rule}\` must end the slide`);
    }
  });

  test('a setext underline is a HEADING, not a boundary', () => {
    // `text` over `---` is an H2 in CommonMark. Treating it as a break would split one
    // slide in two and hand the second half no directive — the opposite-sign error
    // that restores an equal slide COUNT while offsetting the mapping.
    const src = deck(['<!-- @meta{class=dark} -->', 'A heading', '---', '', '@MARK', ''].join('\n'));
    assert.deepEqual(classesAtMarkers(src), ['dark']);
  });

  test('a `---` inside a fenced block is not a boundary', () => {
    const src = deck([
      '<!-- @meta{class=dark} -->',
      '',
      '```md',
      '---',
      'not a slide break',
      '---',
      '```',
      '',
      '@MARK',
      '',
    ].join('\n'));
    assert.deepEqual(classesAtMarkers(src), ['dark'],
      'a deck that DEMONSTRATES markdown (the templates docs do) must not split inside the sample');
  });

  test('front matter is not a slide — `class:` there is not a `_class:` directive', () => {
    const src = '---\nmarp: true\nclass: dark\n---\n\n@MARK\n';
    assert.deepEqual(classesAtMarkers(src), [''],
      'the DECK register is read separately by resolveDiagramBand; picking it up here would '
      + 'make a deck-wide value look like a per-slide pin and outrank the deck default');
  });

  test('`split: headings` boundaries divide too, and a heading STARTS its slide', () => {
    // The heading is the first block of the NEW slide, unlike an `hr`, which belongs to
    // neither neighbor. Treating the two alike shifts every directive one slide over.
    const src = [
      '---', 'marp: true', 'palette: onyx', 'split: headings', '---', '',
      '## First', '', '<!-- @meta{class=dark} -->', '', '@MARK', '',
      '## Second', '', '@MARK', '',
    ].join('\n');
    assert.deepEqual(classesAtMarkers(src), ['dark', ''],
      'a heading-divided deck resolves per SUB-slide, as the engine does');
  });

  test('a deck with no directives at all reports none, on every slide', () => {
    const src = deck(['## One', '', '@MARK', '', '---', '', '## Two', '', '@MARK', ''].join('\n'));
    assert.deepEqual(classesAtMarkers(src), ['', '']);
  });

  test('spans are contiguous and gapless, so no offset falls between slides', () => {
    const src = deck(['## One', '', '---', '', '## Two', '', '---', '', '## Three', ''].join('\n'));
    const { spans } = slideClassSpans(src);
    assert.ok(spans.length >= 3);
    for (let i = 1; i < spans.length; i++) {
      assert.ok(spans[i].start >= spans[i - 1].end, 'spans must not overlap');
    }
    assert.equal(spans.at(-1).end, src.length, 'the last span must reach the end of the source');
    // Every body offset resolves to exactly one slide.
    for (let i = FM.length; i < src.length; i++) {
      assert.notEqual(slideIndexAt(spans, i), -1, `offset ${i} belongs to no slide`);
    }
  });

  test('slideIndexAt separates two slides that declare the same class', () => {
    // Grouping diagrams by slide is what makes the band per SLIDE; two slides with an
    // identical `_class:` must still be two slides, or a per-slide walk collapses.
    const src = deck([
      '<!-- @meta{class=dark} -->', '@MARK', '', '---', '', '<!-- @meta{class=dark} -->', '@MARK', '',
    ].join('\n'));
    const { spans } = slideClassSpans(src);
    const idxs = [];
    for (let i = src.indexOf('@MARK'); i !== -1; i = src.indexOf('@MARK', i + 1)) {
      idxs.push(slideIndexAt(spans, i));
    }
    assert.equal(new Set(idxs).size, 2);
  });

  test('CRLF source resolves the same as LF', () => {
    const lf = deck(['<!-- @meta{class=dark} -->', '@MARK', '', '---', '', '@MARK', ''].join('\n'));
    assert.deepEqual(classesAtMarkers(lf.replace(/\n/g, '\r\n')), ['dark', ''],
      'an offset computed off LF-only line lengths lands in the wrong span on a CRLF deck');
  });

  test('an empty or non-string source is not a crash', () => {
    for (const src of ['', null, undefined, 42]) {
      assert.doesNotThrow(() => slideClassSpans(src));
    }
    assert.equal(slideClassAt(slideClassSpans('').spans, 0), '');
  });
});

/**
 * The three ways this reconstruction has disagreed with the render since #1329.
 *
 * Each is a case the corpus gate (slide-class-span-parity.test.js) either does or
 * does not reach: it catches the math block and the quoted directive because real
 * decks contain them, and it cannot catch the global directive because no
 * committed deck happens to use that form. This is where the shapes are pinned
 * regardless of what the corpus happens to contain.
 */
describe('slideClassSpans — the class in force, not the class written nearest', () => {
  test('a GLOBAL `<!-- @meta{class=X, carry} -->` carries forward to the end of the deck', () => {
    // Marp's two forms, and the one that was missing. `_class` is this slide only;
    // a bare `class` is a running global (lib/engine/slides.js:
    // `{ ...runningGlobal, ...slideLocal }`). Reading only the spot form left every
    // slide after a mid-deck canvas switch resolving to the DECK default — dark
    // sections carrying light-baked Mermaid ink, the #1326 disagreement class.
    const src = deck([
      '## One', '', 'a', '',
      '---', '',
      '<!-- @meta{class=dark, carry} -->', '', '## Two', '', 'b', '',
      '---', '',
      '## Three', '', 'c', '',
    ].join('\n'));
    assertMatchesRender(src, ['', 'dark', 'dark']);
  });

  test('a spot `_class:` REPLACES the running global on its own slide only', () => {
    // Whole-key overlay, not a token merge: the engine's `{ ...runningGlobal,
    // ...slideLocal }` means `_class: math` on a `class: dark` run renders `math`
    // with no `dark` — and the slide after it goes back to `dark`.
    const src = deck([
      '<!-- @meta{class=dark, carry} -->', '', '## One', '', 'a', '',
      '---', '',
      '<!-- @meta{layout=math} -->', '', '## Two', '', 'b', '',
      '---', '',
      '## Three', '', 'c', '',
    ].join('\n'));
    assertMatchesRender(src, ['dark', 'math', 'dark']);
  });

  test('a later global replaces an earlier one from its own slide onward', () => {
    const src = deck([
      '<!-- @meta{class=dark, carry} -->', '', '## One', '', 'a', '',
      '---', '',
      '<!-- @meta{class=light, carry} -->', '', '## Two', '', 'b', '',
      '---', '',
      '## Three', '', 'c', '',
    ].join('\n'));
    assertMatchesRender(src, ['dark', 'light', 'light']);
  });

  test('a directive QUOTED as prose is prose — inline code and fenced blocks', () => {
    // `kit/Sample-Deck.md` is the live case: slide 2 is a `split-panel` that
    // explains the API by naming `<!-- @meta{layout=kpi} -->` in a bullet. A raw text
    // scan reads that as a real directive, and since the last one on a slide wins,
    // the deck's own tutorial slide reported the wrong layout.
    const src = deck([
      '<!-- @meta{layout=split-panel} -->', '', '## One', '',
      '- `<!-- @meta{layout=kpi} -->` and the next slide is a KPI row.', '',
      '```md', '<!-- @meta{layout=quote} -->', '```', '',
      '---', '',
      '<!-- @meta{layout=diagram} -->', '', '## Two', '', 'b', '',
    ].join('\n'));
    assertMatchesRender(src, ['split-panel', 'diagram']);
  });

  test('a `$$…$$` equation is opaque — its LaTeX is not Markdown structure', () => {
    // The `=` line is a setext H1 underline to a parser without the `math_block`
    // rule, and in a `split: headings` deck a heading is a slide boundary. The
    // source side saw a slide the engine does not have, so every byte after the
    // equation — including the next `_class:` lookup — shifted one slide over.
    // Live in the corpus at `lib/components/math/math/math.gallery.md`.
    const src = [
      '---', 'marp: true', 'palette: onyx', 'split: headings', '---', '',
      '<!-- @meta{layout=math, class=dark} -->', '', '## Factorize.', '',
      '$$', 'A', '=', 'LU', '$$', '',
      '@MARK', '',
    ].join('\n');
    assertMatchesRender(src, ['math dark']);
    assert.deepEqual(classesAtMarkers(src), ['math dark'],
      'the marker sits AFTER the equation — a spurious boundary there is what strands it');
  });

  test('an unrelated global directive does not touch the class', () => {
    // `<!-- @meta{header="…"} -->` is a global directive too. Only `class` participates.
    const src = deck([
      '<!-- @meta{header=Q3} -->', '<!-- @meta{class=dark} -->', '', '## One', '', 'a', '',
      '---', '', '## Two', '', 'b', '',
    ].join('\n'));
    assertMatchesRender(src, ['dark', '']);
  });
});

/**
 * Boundary shapes the ENGINE resolves one way and a naive reconstruction another.
 *
 * These are not directive questions — they are "how many slides are there", which
 * is the other half of the same answer. A count that is off by one offsets the
 * whole mapping, so every diagram after the extra boundary reads its band from a
 * slide it does not render on.
 */
describe('slideClassSpans — the slide COUNT the engine actually renders', () => {
  test('a body that opens with `---` makes no leading slide', () => {
    // `splitOnHr` drops its first group when that group is empty, and a body
    // opening with a thematic break is an ordinary Marp idiom — so a deck written
    // this way would otherwise fail its own parity gate while rendering correctly.
    const src = deck([
      '---', '',
      '<!-- @meta{class=dark} -->', '', '## First real slide', '', '@MARK', '',
      '---', '',
      '## Second', '', '@MARK', '',
    ].join('\n'));
    assertMatchesRender(src, ['dark', '']);
    assert.deepEqual(classesAtMarkers(src), ['dark', '']);
  });

  test('the merged leading span still covers every byte from the front matter', () => {
    // Merged forward rather than deleted: deleting it would leave a hole that
    // `slideClassAt` answers `''` for — the silent-wrong-band shape again.
    const src = deck(['---', '', '<!-- @meta{class=dark} -->', '', '## Only', '', 'body', ''].join('\n'));
    const { spans } = slideClassSpans(src);
    assert.equal(spans.length, 1);
    assert.equal(spans[0].start, FM.length);
    for (let i = FM.length; i < src.length; i++) {
      assert.notEqual(slideIndexAt(spans, i), -1, `offset ${i} belongs to no slide`);
    }
  });

  test('a deck that is nothing but a rule is one slide, not two', () => {
    assertMatchesRender(deck(['---', ''].join('\n')), ['']);
  });

  test('front matter with no body at all is not a slide of raw YAML', () => {
    // The front-matter regex has to make its trailing newline optional, as
    // `parseFrontMatter` does — requiring it leaves the closing `---` in the body.
    for (const src of ['---\nmarp: true\npalette: onyx\n---', '---\nmarp: true\npalette: onyx\n---\n']) {
      assert.equal(sectionClasses(src).length, slideClassSpans(src).spans.length,
        `slide count must match the render for ${JSON.stringify(src.slice(-8))}`);
    }
  });
});

/**
 * Line endings and a BOM — the input the boundary path forgot to reconcile.
 *
 * The engine normalizes at its door (lib/engine/index.js): it strips a leading BOM
 * and folds `\r\n` / lone `\r` to `\n`, because a lone CR changed 118 of 119
 * committed decks and a BOM defeats the `^---` anchor so front matter reads as
 * body (#1357). The boundary modules reconciled their markdown-it OPTIONS with the
 * engine's and left the INPUT unreconciled — the same divergence one level up.
 *
 * This module cannot normalize by rewriting: it returns offsets into the string
 * the CALLER holds. So it reads a normalized copy and counts lines over the real
 * terminators, and these pin that it lands in the same place either way.
 */
describe('slideClassSpans — CRLF, lone CR, and a BOM resolve like the engine', () => {
  const body = ['<!-- @meta{class=dark} -->', '', '## A', '', '@MARK', '', '---', '', '## B', '', '@MARK', ''].join('\n');
  const LF = deck(body);

  for (const [name, src] of [
    ['LF', LF],
    ['CRLF', LF.replace(/\n/g, '\r\n')],
    ['lone CR', LF.replace(/\n/g, '\r')],
    ['BOM + LF', `\uFEFF${LF}`],
    ['BOM + CRLF', `\uFEFF${LF.replace(/\n/g, '\r\n')}`],
  ]) {
    test(`${name} reconstructs the same slides the engine renders`, () => {
      assert.equal(slideClassSpans(src).spans.length, sectionClasses(src).length,
        'markdown-it folds `\\r` internally, so its token.map counts NORMALIZED lines — '
        + 'a raw `split(\'\\n\')` over CR-delimited text sees one enormous line and every '
        + 'boundary lands in the wrong place');
      assert.deepEqual(classesAtMarkers(src), ['dark', ''],
        'and the offsets must still index the CALLER\'s bytes, not a normalized copy');
    });
  }

  test('a BOM does not turn front matter into a slide of raw YAML', () => {
    // `^---` does not match `\uFEFF---`, so the front matter reads as body — and
    // `split: rule` silently becomes the default `headings` at the same time.
    const src = `\uFEFF${deck(['## Only', '', 'text', ''].join('\n'))}`;
    assert.equal(slideClassSpans(src).spans.length, sectionClasses(src).length);
  });
});
