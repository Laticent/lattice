const test = require('node:test');
const assert = require('node:assert/strict');
const { charReads } = require('../../helpers/work-count');
const { assertLinearRegexes } = require('../../helpers/regex-trace');
const { mulberry32 } = require('../../helpers/regex-differential');

// ESM module under test — dynamic import from this CJS test (mirrors glossary-auto.test.js).
let core;
// The deck's slides are the kernel's cut (lib/core/slide-boundaries.mjs, spine slice 3); these cases hold it on the shapes
// this module's old private scan got wrong.
let splitSlides;
test.before(async () => {
  core = await import('../../../lib/diagnostics/slice-equivalence-core.mjs');
  const kernel = await import('../../../lib/core/slide-boundaries.mjs');
  splitSlides = (body) => kernel.splitSlideChunks(body).chunks;
});

// The pure core behind BOTH halves of the preview-fidelity diagnostic: the headless sweep
// (`npm run equiv`) and the Studio's "Preview fidelity" overlay. Two surfaces, one definition of
// "the same" — these pin that definition, and every case below fails if the behavior moves.
//
// The neutralizer cases carry the most weight. The set hides ONLY what no shipped repair closes,
// and it used to be a pair — the sweep hid `pagination` and `rail` because it could not repair
// them, which is what made breaking the repair a 0.0-point event. Both surfaces now supply the
// position and hide the same two residuals, so re-ADDING an entry silently re-blinds a surface to
// something that ships. That is the regression these pin.

/** The section POSITION only; the deck length (`slides`) is pinned on its own test below. */
const posOf = (p) => (p ? { index: p.index, total: p.total } : p);

test('deckSectionFor hands over the deck length, which the section rail\'s slide floor reads', () => {
  const deck = '<!-- @meta{layout=divider} -->\n# A\n\n---\n\n# b\n\n---\n\n<!-- @meta{layout=divider} -->\n# C\n\n---\n\n# d';
  assert.equal(core.deckSectionFor(deck, 2).slides, 4);
});

test('splitSlides treats a `---` inside a fence as a rule, not a boundary', () => {
  const body = ['# One', '', '```', '---', '```', '', '---', '', '# Two'].join('\n');
  const slides = splitSlides(body);
  assert.equal(slides.length, 2);
  assert.match(slides[0], /# One/);
  assert.match(slides[1], /# Two/);
});

test('splitSlides pairs a `~~~` fence too', () => {
  const body = ['# One', '', '~~~', '---', '~~~'].join('\n');
  assert.equal(splitSlides(body).length, 1);
});

test('frontMatterOf returns the block verbatim, or empty', () => {
  assert.equal(core.frontMatterOf('---\npalette: lattice\n---\n# Hi'), '---\npalette: lattice\n---\n');
  assert.equal(core.frontMatterOf('# Hi'), '');
});

// ── synthesizePrelude ────────────────────────────────────────────────────────
const VOCAB = { known: new Set(['header', 'footer', 'class', 'paginate']), flags: new Set(['build']), slide: new Set(['header', 'footer']) };

test('synthesizePrelude carries a running global forward', () => {
  const slides = ['<!-- @meta{class=dense, carry} -->\n# One', '# Two'];
  assert.equal(core.synthesizePrelude(slides, 1, VOCAB), '<!-- @meta{class=dense, carry} -->');
});

test('synthesizePrelude carries a `carry` record forward, field by field, and drops a spot one', () => {
  // The meta sweep (record note §15, slice D) put `<!-- @meta{layout=diagram, carry} -->` decks into `@meta{layout=diagram, carry}`;
  // a slice after it lost its running class until this read records (examples/deck-class-register.md slide 6).
  const slides = ['<!-- @meta{layout=diagram, footer="F", carry} -->\n# One', '<!-- @meta{class=dense} -->\n# Two', '# Three'];
  assert.equal(core.synthesizePrelude(slides, 2, VOCAB), '<!-- @meta{class=diagram, carry} -->');
  // A later comment of the same engine key replaces the record's value, as the engine resolves it.
  assert.equal(core.synthesizePrelude([...slides.slice(0, 1), '<!-- @meta{class=dense, carry} -->\n# Two', '# Three'], 2, VOCAB), '<!-- @meta{class=dense, carry} -->');
  assert.equal(core.synthesizePrelude(['<!-- @meta{build, carry} -->\n# One', '# Two'], 1, VOCAB), '<!-- @meta{build, carry} -->');
});

test('synthesizePrelude resolves a record and a comment of one key in document order, and writes record fields', () => {
  // The checker on slice D: two separate walks let an earlier record beat a later comment on the same slide.
  assert.equal(core.synthesizePrelude(['<!-- @meta{class=a, carry} -->\n<!-- @meta{class=b, carry} -->\n# One', '# Two'], 1, VOCAB), '<!-- @meta{class=b, carry} -->');
  assert.equal(core.synthesizePrelude(['<!-- @meta{class=b, carry} -->\n<!-- @meta{class=a, carry} -->\n# One', '# Two'], 1, VOCAB), '<!-- @meta{class=a, carry} -->');
  // The engine key `backgroundColor` goes back as the record FIELD `background-color`, which the door reads.
  const v = { known: new Set(['backgroundColor']), flags: new Set(), slide: new Set() };
  assert.equal(core.synthesizePrelude(['<!-- @meta{background-color="rgb(1, 2, 3)", carry} -->\n# One', '# Two'], 1, v), '<!-- @meta{background-color="rgb(1, 2, 3)", carry} -->');
});

test('synthesizePrelude does not carry a slide-only key, in either spelling', () => {
  // `header` and `footer` set their own slide only (audit §11r), so a later slice inherits neither.
  const slides = ['<!-- @meta{header=Q3} -->\n<!-- @meta{footer=F} -->\n# One', '# Two'];
  assert.equal(core.synthesizePrelude(slides, 1, VOCAB), '');
});

test('synthesizePrelude ignores a spot directive — it applies to its own slide only', () => {
  const slides = ['<!-- @meta{header=Q3} -->\n# One', '# Two'];
  assert.equal(core.synthesizePrelude(slides, 1, VOCAB), '');
});

test('synthesizePrelude ignores a key the engine does not know', () => {
  // The bug this pins: treating any `name: value` comment as a running global injected
  // slide-local `describe:` notes into every later slide — 32 mismatches the probe caused. (`describe:` is a plain
  // comment since 2026-11-20; `alt:` stands in for any key the engine does not know.)
  const slides = ['<!-- alt: a note -->\n# One', '# Two'];
  assert.equal(core.synthesizePrelude(slides, 1, VOCAB), '');
});

test('synthesizePrelude carries a BARE flag directive', () => {
  // `<!-- @meta{build, carry} -->` is legal and means `build:` with an empty value. Missing it
  // under-synthesizes the prelude and reports a mismatch the synthesizer caused.
  const slides = ['<!-- @meta{build, carry} -->\n# One', '# Two'];
  assert.equal(core.synthesizePrelude(slides, 1, VOCAB), '<!-- @meta{build, carry} -->');
});

test('synthesizePrelude keeps the LAST value of a re-set global', () => {
  const slides = ['<!-- @meta{class=a, carry} -->', '<!-- @meta{class=b, carry} -->', '# Three'];
  assert.equal(core.synthesizePrelude(slides, 2, VOCAB), '<!-- @meta{class=b, carry} -->');
});

test('synthesizePrelude THROWS without a vocabulary — the one failure that must be loud', () => {
  // Defaulting to empty sets would synthesize an empty prelude for every slide, which reads as a
  // plausible equivalence rate and moves the sweep's baseline band by 0.0 points. Nothing anywhere
  // would catch a caller that dropped the argument, so the only detectable failure is a throw.
  assert.throws(() => core.synthesizePrelude(['<!-- @meta{header=Q3} -->', '# Two'], 1), TypeError);
  assert.throws(() => core.synthesizePrelude(['<!-- @meta{header=Q3} -->', '# Two'], 1, { known: new Set() }), TypeError);
  // Without the slide-only set, the prelude would carry `header:` again, silently: that must throw too.
  assert.throws(() => core.synthesizePrelude(['<!-- @meta{header=Q3} -->', '# Two'], 1, { known: new Set(['header']), flags: new Set() }), TypeError);
});

test('synthesizePrelude at slide 0 is empty — nothing precedes it', () => {
  assert.equal(core.synthesizePrelude(['<!-- @meta{header=Q3} -->'], 0, VOCAB), '');
});

// ── The supplied deck position ───────────────────────────────────────────────
// These three moved here from docs/src/playground/single-slide-render.ts, where they had NO direct unit
// coverage at all — they were exercised only through a browser render path and three Playwright
// specs. They are the shipped repair for the "1 of 1" bug, and the headless sweep now calls the
// same copy, so a change here moves `npm run equiv` as well as the Studio.

test('the caller-side separator definition is GONE, not merely deduplicated', () => {
  // This file used to pin `slideSeparatorRe` — one factory replacing four copies of a
  // `\r?\n-{3,}\r?\n` literal, handed out fresh each call so two `/g` scans could not share a
  // `lastIndex`. That was the right fix for the problem as it was then understood: the caller's
  // definition of a separator was assumed to be permanently different in KIND from the engine's,
  // so the most that could be done was to make the tree hold exactly one of it.
  //
  // It is not different in kind. `lib/core/slide-boundaries.mjs` reproduces the engine's own
  // boundary set by scanning lines, so the caller-side definition has nothing left to define and
  // the shared-`lastIndex` footgun cannot recur — there is no regex to share. What replaces the
  // old assertions is the one that actually matters now: this module's splitter and the engine
  // agree on the forms the retired literal got wrong.
  assert.equal(typeof core.slideSeparatorRe, 'undefined', 'the caller-side separator regex should be retired, not re-exported');
  for (const sep of ['---', '***', '___', '- - -', '--- ', '----', '  ---']) {
    assert.equal(splitSlides(`# One\n\n${sep}\n\n# Two\n`).length, 2, `${JSON.stringify(sep)} is a slide boundary`);
    assert.equal(core.positionIsTrustworthy(`# One\n\n${sep}\n\n# Two\n`, 2), true, `${JSON.stringify(sep)} no longer forces a refusal`);
  }
  // And the disagreement of opposite sign: a setext underline is a heading, never a separator.
  assert.equal(splitSlides('# One\n\nInterlude\n---\n\n# Two\n').length, 1);
});

test('CRLF is folded at the door — the module must not disagree with itself', () => {
  // A CRLF deck once cut to ONE chunk in `positionIsTrustworthy` and correctly in `splitSlides`,
  // so every CRLF deck was refused: fail-closed, never a wrong number, but the optimization
  // silently off for a whole class of decks. Both now normalize at the same door.
  const crlf = '# One\r\n\r\n---\r\n\r\n# Two\r\n';
  assert.equal(splitSlides(crlf).length, 2);
  assert.equal(core.positionIsTrustworthy(crlf, 2), true);
  assert.equal(splitSlides('a\n\n---\n\nb').length, 2, 'LF is untouched');
  // The line this replaces asserted `'a\n---\nb'` cuts into TWO, which the retired regex did and
  // the ENGINE does not: with no blank line, `---` underlines the paragraph above it and the deck
  // renders one slide titled "a". Keeping the old expectation would have pinned the defect.
  assert.equal(splitSlides('a\n---\nb').length, 1, 'a setext underline is a heading, not a separator');
});

test('a boundary set the scanner cannot vouch for is refused, not supplied', () => {
  // The replacement for the three retired refusals. An unclosed fence is what a deck looks like
  // mid-keystroke, and the scanner says so rather than betting a slide index on it.
  const midEdit = '# One\n\n```\n---\n\n# Two\n';
  assert.equal(core.positionIsTrustworthy(midEdit, 1), false, 'an undecided boundary set must not supply a position');
  assert.equal(core.supplyablePosition(midEdit, 0, 1), undefined);
});

test('positionIsTrustworthy needs a slide count it can compare against', () => {
  assert.equal(core.positionIsTrustworthy('# One', undefined), false);
  assert.equal(core.positionIsTrustworthy('# One', 0), false);
});

test('positionIsTrustworthy accepts a plain deck whose chunk count the caller agrees with', () => {
  assert.equal(core.positionIsTrustworthy('# One\n\n---\n\n# Two\n\n---\n\n# Three', 3), true);
});

test('positionIsTrustworthy refuses when the caller counts a different number of slides', () => {
  // The two splitters already disagree, so "slide k" does not identify section k.
  assert.equal(core.positionIsTrustworthy('# One\n\n---\n\n# Two', 3), false);
});

test('positionIsTrustworthy trusts a `_focusSteps` deck — one slide stays one slide (2026-11-09)', () => {
  assert.equal(core.positionIsTrustworthy('<!-- @meta{focus-steps="item 1 | item 2"} -->\n# One', 1), true);
});

test('positionIsTrustworthy refuses every hr form the `\\n---\\n` splitter cannot see', () => {
  // markdown-it breaks on all of these; the caller's splitter breaks on none. Either side
  // miscounts, so the position must not be supplied.
  for (const rule of ['***', '___', '- - -', '--- ']) {
    assert.equal(core.positionIsTrustworthy(`# One\n\n${rule}\n\n# Two`, 1), false, rule);
  }
});

test('positionIsTrustworthy refuses a chunk carrying two top-level headings — heading split is the DEFAULT', () => {
  // The bug this pins: gating on a `split: headings` PROBE let this through, because heading
  // splitting needs no directive. The engine renders three sections; the caller counts two slides;
  // the preview printed "2 of 2" where the truth was "3 of 3".
  assert.equal(core.positionIsTrustworthy('# One\n\n## Also One\n\n---\n\n# Two', 2), false);
});

test('positionIsTrustworthy refuses a SETEXT heading — the hole that shipped a wrong page number', () => {
  // Found by the red team. `Interlude` over a row of `=` is an h1 to markdown-it and invisible to an
  // ATX-only `^#{1,2}` scan, so a 3-chunk deck rendered FOUR sections while this returned true — and
  // the preview painted "3" on the slide the deck numbers 4. Refusing is the answer rather than
  // counting them: whether an underline is a heading depends on the paragraph above it, which is a
  // parse, not a scan.
  assert.equal(core.positionIsTrustworthy('# One\n\n---\n\n# Two\n\ntext\n\nInterlude\n=========\n\nmore\n', 2), false);
  assert.equal(core.positionIsTrustworthy('# One\n\n---\n\n# Two\n\ntext\n\nInterlude\n=\n\nmore\n', 2), false);
  // The `-` underline is the worse half: `Text` over `---` is a setext h2 to markdown-it and a SLIDE
  // SEPARATOR to the caller — the two disagree about the same three characters.
  assert.equal(core.positionIsTrustworthy('# One\n\nParagraph\n---\n\nmore\n', 2), false);
});

test('positionIsTrustworthy refuses ATX indented 1-3 spaces — markdown allows it, column 0 missed it', () => {
  assert.equal(core.positionIsTrustworthy('# One\n\n---\n\n# Two\n\n  ## Also\n\ntext\n', 2), false);
  assert.equal(core.positionIsTrustworthy('# One\n\n---\n\n# Two\n\n   # Also\n\ntext\n', 2), false);
});

test('positionIsTrustworthy refuses a `---` inside an HTML comment — the caller splits, the engine does not', () => {
  assert.equal(core.positionIsTrustworthy('# One\n\n<!-- a\n---\nb -->\n\ntext\n', 2), false);
});

test('the comment check does not span an intervening `-->` — it silently refused 126 of 128 decks', () => {
  // A lazy `[\s\S]*?` matched from the FIRST `<!--`, across a real separator, to a LATER `-->` — so
  // any deck with directive comments either side of a separator was refused and the whole
  // optimization switched off with every test still green. This is the shape that caught it.
  const deck = '<!-- @meta{layout=title} -->\n# One\n\n---\n\n<!-- @meta{layout=content} -->\n# Two\n';
  assert.equal(core.positionIsTrustworthy(deck, 2), true);
});

test('positionIsTrustworthy still accepts the ordinary shapes — an over-refusing guard is a dead optimization', () => {
  assert.equal(core.positionIsTrustworthy('# One\n\n- a\n- b\n\n---\n\n# Two\n', 2), true, 'a dash list is not a setext underline');
  assert.equal(core.positionIsTrustworthy('# One\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n---\n\n# Two\n', 2), true, 'a table delimiter row is not a setext underline');
  assert.equal(core.positionIsTrustworthy('# One\n\n```\n---\n```\n\n---\n\n# Two\n', 2), true, 'a fenced `---` is neither');
});

test('positionIsTrustworthy accepts that same deck once it opts OUT of heading splitting', () => {
  const deck = '---\nsplit: rule\n---\n\n# One\n\n## Also One\n\n---\n\n# Two';
  assert.equal(core.positionIsTrustworthy(deck, 2), true);
});

test('positionIsTrustworthy ignores a heading inside a fence', () => {
  assert.equal(core.positionIsTrustworthy('# One\n\n```md\n# Not a heading\n```\n', 1), true);
});

test('deckSectionFor is undefined for a deck with no dividers — no rail to supply', () => {
  assert.equal(core.deckSectionFor('# One\n\n---\n\n# Two', 1), undefined);
});

test('deckSectionFor counts dividers at or before the shown slide', () => {
  const deck = '<!-- @meta{layout=divider} -->\n# A\n\n---\n\n# a1\n\n---\n\n<!-- @meta{layout=divider} -->\n# B\n\n---\n\n# b1';
  assert.deepEqual(posOf(core.deckSectionFor(deck, 0)), { index: 1, total: 2 });
  assert.deepEqual(posOf(core.deckSectionFor(deck, 1)), { index: 1, total: 2 });
  assert.deepEqual(posOf(core.deckSectionFor(deck, 2)), { index: 2, total: 2 });
  assert.deepEqual(posOf(core.deckSectionFor(deck, 3)), { index: 2, total: 2 });
});

// THE DUPLICATE THIS PINS. `renderInto` asks for the deck's divider sections TWICE per render,
// from two callers that do not know about each other: the preview's route gate (the
// `ambiguous divider count` fact probes index 0 to learn whether the count can be trusted) and
// `supplyablePosition` (which needs the section for the shown slide). Each derivation is TWO
// whole-deck `md.block.parse` passes, so the second one was pure waste — 1.35ms of every keystroke
// on the perf spec's 40-slide gallery deck in Node, ~5ms at the 4x throttle the preview budget is
// written against, and ~7.7ms of measured TOTAL p50 on the real Studio.
//
// COUNTED, NOT TIMED, for the reason `test/benchmark/preview-budget.json` gives: the regression is
// an amount of WORK, and a wall-clock assertion on it would be the flaky gate. If someone splits
// the derivation apart again this reads 2 and fails; nothing about the returned values changes, so
// no other test in this file could catch it.
test('the divider derivation runs ONCE per deck, however many callers ask', () => {
  const deck = '<!-- @meta{layout=divider} -->\n# A\n\n---\n\n# a1\n\n---\n\n<!-- @meta{layout=divider} -->\n# B';
  core.clearSectionDerivationMemo();
  core.deckSectionFor(deck, 0); // the route gate's probe
  core.deckSectionFor(deck, 2); // supplyablePosition, same render
  assert.equal(core.sectionDerivationCount(), 1, 'the second caller must hit the memo, not re-parse the deck');

  // A KEYSTROKE MISSES BY CONSTRUCTION — the deck string changed — and that is correct: the memo
  // collapses duplicate calls WITHIN one render, which is where the waste is. Pinned so nobody
  // "improves" it into a stale-answer cache keyed on anything less than the whole source.
  core.deckSectionFor(`${deck}x`, 0);
  assert.equal(core.sectionDerivationCount(), 2, 'an edited deck must re-derive');
});

// THE SLIDE MEMO (typing-latency census §2): a keystroke re-derives the deck, but re-reads only the slide it changed.
// A count, not a time. The failing arm: drop the memo (read every chunk on each derivation) and the edit reads 40.
test('a one-slide edit re-reads ONE slide, not the deck', () => {
  const slides = Array.from({ length: 40 }, (_, i) => (i % 7 === 0 ? `<!-- @meta{layout=divider} -->\n\n# Part ${i}` : `## Slide ${i}\n\nBody ${i}.`));
  const deck = slides.join('\n\n---\n\n');
  core.clearSectionDerivationMemo();
  core.deckSectionFor(deck, 0);
  const cold = core.chunkDerivationCount();
  slides[20] = '## Slide 20\n\nBody 20, edited.';
  core.deckSectionFor(slides.join('\n\n---\n\n'), 0);
  assert.equal(core.chunkDerivationCount() - cold, 1, 'only the edited slide is read again');
});

// A slide whose text changes in place gives up its old answer (the line's lead asked for this arm). The failing arm:
// a memo keyed by slide position keeps the divider here.
test('the slide memo drops a stale answer when a slide changes in place', () => {
  const deck = (first) => `${first}\n\n---\n\n## B\n\n---\n\n<!-- @meta{layout=divider} -->\n\n# C`;
  core.clearSectionDerivationMemo();
  assert.equal(core.deckSectionFor(deck('<!-- @meta{layout=divider} -->\n\n# A'), 2).total, 2);
  assert.equal(core.deckSectionFor(deck('## A, no longer a divider'), 2).total, 1);
});

// Bounded: after a long run of edits the memo holds the current deck's slides and nothing older.
test('the slide memo holds only the current deck', () => {
  core.clearSectionDerivationMemo();
  const slides = Array.from({ length: 30 }, (_, i) => `## Slide ${i}`);
  for (let edit = 0; edit < 200; edit++) {
    slides[edit % 30] += 'x';
    core.deckSectionFor(slides.join('\n\n---\n\n'), 0);
  }
  assert.equal(core.chunkMemoSize(), 30);
});

// THE CACHED ANSWER EQUALS THE COLD ONE, over seeded random edit sequences built from the shapes this derivation gets
// wrong or refuses on: dividers in code and in list items, hidden slides, unclosed fences and comments, duplicate
// slides. After every edit the warm derivation (memo carried from the edit before) must match one computed from an
// empty memo. The failing arm: key the slide memo by slide POSITION instead of text, and the first edit that changes
// a slide's text in place serves its old answer here.
test('the slide memo never changes an answer: warm equals cold over seeded edits', () => {
  const pool = [
    '<!-- @meta{layout=divider} -->\n\n# Part', '<!-- @meta{class=divider} -->', '## Plain', 'Body text.', '- item', '',
    '    <!-- @meta{layout=divider} -->', '```md\n<!-- @meta{layout=divider} -->\n```', '```', '`<!-- @meta{layout=divider} -->`',
    '<!-- @meta{hide} -->', '<!-- @meta{layout=divider, hide} -->', '<!-- open', '-->', '---', '***', '> quote',
    'Title\n===', '<!-- _class: divider -->', '~~~\nx\n~~~',
  ];
  const rand = mulberry32(0x5e9);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  for (let run = 0; run < 25; run++) {
    const slides = Array.from({ length: 3 + Math.floor(rand() * 10) }, () => `${pick(pool)}\n\n${pick(pool)}`);
    core.clearSectionDerivationMemo();
    for (let edit = 0; edit < 30; edit++) {
      const i = Math.floor(rand() * slides.length);
      const r = rand();
      if (r < 0.6) slides[i] = `${slides[i]}\n\n${pick(pool)}`;
      else if (r < 0.8) slides.splice(i, 0, pick(pool));
      else if (slides.length > 1) slides.splice(i, 1);
      const deck = slides.join('\n\n---\n\n');
      const n = splitSlides(deck).length;
      const k = Math.floor(rand() * n);
      const warm = [core.deckSectionFor(deck, k), core.supplyablePosition(deck, k, n)];
      core.clearSectionDerivationMemo();
      const cold = [core.deckSectionFor(deck, k), core.supplyablePosition(deck, k, n)];
      assert.deepEqual(warm, cold, `run ${run} edit ${edit}: ${JSON.stringify(deck)}`);
      // Re-warm from the previous deck, so the next edit's derivation carries a memo again.
      core.deckSectionFor(deck, 0);
    }
  }
});

// A change of the boundary parser's rules changes what a hide reads as, so the slide memo starts empty. The failing
// arm: drop the generation check and the memo serves the answer parsed under the old rules.
test('the slide memo forgets what it read under other parser rules', async () => {
  const { setBoundaryPluginsOff } = await import('../../../lib/core/boundary-parser.mjs');
  const deck = '<!-- @meta{layout=divider} -->\n\n# A\n\n---\n\n## B';
  core.clearSectionDerivationMemo();
  core.deckSectionFor(deck, 0);
  const before = core.chunkDerivationCount();
  try {
    setBoundaryPluginsOff([]);
    core.deckSectionFor(`${deck} `, 0);
    assert.equal(core.chunkDerivationCount() - before, 2, 'both slides are read again under the new rules');
  } finally {
    setBoundaryPluginsOff([]);
  }
});

test('deckSectionFor bails when a divider appears inside code — FAIL SAFE, not fail wrong', () => {
  // As a probe, matching a divider in prose cost a wasted parse and produced correct output. As a
  // COUNTER the same match paints an extra dot and bumps the watermark glyph — wrong output.
  const deck = '<!-- @meta{layout=divider} -->\n# A\n\n---\n\nWrite `<!-- @meta{layout=divider} -->` to divide.';
  assert.equal(core.deckSectionFor(deck, 1), undefined);
});

// THE BAIL IS A DIFFERENTIAL, NOT A PATCH FOR THE CODE-SPAN CASE — and an interim version of this
// branch deleted it on exactly that misreading, arguing that blanking per chunk removes the
// disagreement "at its source". It removes the one disagreement it was written for, and leaves
// every other one uncovered, because it assumes `blankCode` and the ENGINE agree about what code
// is. They do not: four spaces of indent is an indented code block at top level and CONTINUATION
// CONTENT inside a list item, where the engine honors the directive.
//
// Verified against the engine as oracle: it renders this deck's second section as a divider.
// Without the bail the derivation reported none, `positionIsTrustworthy` stayed true, and the
// preview painted no rail where the deck has one — a regression against `main`, which bails here.
test('a directive the engine honors but blankCode hides makes the derivation REFUSE', () => {
  const deck = ['# A', '', '---', '', '- item', '', '    <!-- @meta{layout=divider} -->', '', '# B'].join('\n');
  assert.equal(core.deckSectionFor(deck, 1), undefined, 'must refuse rather than report zero dividers');
  assert.equal(core.deckSectionFor(deck, 0), undefined);
});

// THE INDEX-SPACE DESYNC. `slideIndex` indexes the CALLER's slides, which are chunked from the RAW
// source. The derivation used to chunk a code-BLANKED copy and index it with that same
// `slideIndex`, holding the two together by an unwritten assumption — that blanking code never
// moves a thematic break. It does: `---`a`` is a paragraph to markdown-it, and blanking the inline
// span leaves `--- `, which is an hr. Two of those shift every later slot by two, and the divider
// COUNT is unchanged so the old ambiguity guard could not see it.
//
// Reproduced by a red-team pass: slides 2 and 3 both reported section 1 of 2 where the deck says
// 2 of 2, with `positionIsTrustworthy` true — so nothing fell back and the preview painted the
// wrong progress-track dot and the wrong watermark glyph. Pre-existing (the old `chunks[i]` walk had
// it too) and untripped by any committed deck, which is exactly why it needs a test.
test('a code span that becomes a thematic break when blanked cannot shift the section index', () => {
  const deck = [
    '<!-- @meta{layout=divider} -->',
    '# Section A',
    '',
    '---',
    '',
    '# Slide 2',
    '',
    '---`a`', // paragraph raw; `--- ` (an hr) once the inline span is blanked
    '',
    'prose one',
    '',
    '---`b`',
    '',
    'prose two',
    '',
    '---',
    '',
    '<!-- @meta{layout=divider} -->',
    '# Section B',
    '',
    '---',
    '',
    '# Slide 4 in section B',
  ].join('\n');
  // Four caller slides: the two `---`x`` lines are NOT boundaries, so they sit inside slide 1.
  assert.equal(splitSlides(deck).length, 4, 'the fixture must have 4 raw chunks, or it proves nothing');
  assert.deepEqual(posOf(core.deckSectionFor(deck, 0)), { index: 1, total: 2 });
  assert.deepEqual(posOf(core.deckSectionFor(deck, 1)), { index: 1, total: 2 });
  // These two are the regression: they read slots 4 and 5 of a 6-slot blanked array and reported 1.
  assert.deepEqual(posOf(core.deckSectionFor(deck, 2)), { index: 2, total: 2 }, 'slide 2 is in the SECOND divider section');
  assert.deepEqual(posOf(core.deckSectionFor(deck, 3)), { index: 2, total: 2 }, 'slide 3 is in the SECOND divider section');
});

test('deckSectionFor token-tests the class, exactly as the tiles do', () => {
  // `divider-lite` and `section-divider` are not `divider`; a substring match would count them.
  assert.equal(core.deckSectionFor('<!-- @meta{class=divider-lite} -->\n# A\n\n---\n\n# B', 1), undefined);
  assert.deepEqual(posOf(core.deckSectionFor('<!-- @meta{class=cover divider} -->\n# A\n\n---\n\n# B', 1)), { index: 1, total: 1 });
});

test('supplyablePosition composes the three fields, or hands over nothing', () => {
  const deck = '<!-- @meta{layout=divider} -->\n# A\n\n---\n\n# a1';
  assert.deepEqual(core.supplyablePosition(deck, 1, 2), { offset: 1, total: 2, at: 2, of: 2, deckSection: { index: 1, total: 1, slides: 2 } });
  assert.equal(core.supplyablePosition(deck, undefined, 2), undefined);
  assert.equal(core.supplyablePosition(deck, -1, 2), undefined);
  assert.equal(core.supplyablePosition(deck, 1, 5), undefined, 'an untrusted count supplies nothing at all');
});

// ── normalizeSection ─────────────────────────────────────────────────────────
const PAGED_A = '<section id="3" data-lattice-pagination="3"><span class="lat-pagination">3</span></section>';
const PAGED_B = '<section id="7" data-lattice-pagination="9"><span class="lat-pagination">9</span></section>';

test('normalizeSection hides nothing by default', () => {
  assert.notEqual(core.normalizeSection(PAGED_A), core.normalizeSection(PAGED_B));
  assert.match(core.normalizeSection(PAGED_A), /id="3"/);
});

test('the neutralizer set KEEPS a page-number difference — that is the finding, on both surfaces', () => {
  // THE PIN THAT MATTERS. `pagination` used to be neutralized for the headless sweep, back when the
  // sweep could not repair it: the supply functions lived in docs/src and the sweep rendered every
  // slice with no position. Hiding it there meant breaking `positionIsTrustworthy` outright moved
  // `equiv:check` by 0.0 points. Now both surfaces supply the position, so a page number that still
  // differs is a REAL failure of the repair — and this assertion is what keeps it visible. If this
  // ever equals, the sweep is back to measuring the pre-#1272 engine and the overlay has gone blind
  // to the single most likely thing it exists to catch.
  assert.notEqual(core.normalizeSection(PAGED_A, core.RESIDUAL_NEUTRALIZERS), core.normalizeSection(PAGED_B, core.RESIDUAL_NEUTRALIZERS));
});

test('the neutralizer set KEEPS the progress rail — same reason', () => {
  const withRail = '<section><div class="tile-progress"><i></i></div><p>x</p></section>';
  const without = '<section><p>x</p></section>';
  assert.notEqual(core.normalizeSection(withRail, core.RESIDUAL_NEUTRALIZERS), core.normalizeSection(without, core.RESIDUAL_NEUTRALIZERS));
});

test('the neutralizer set hides exactly the one residual with no shipped repair', () => {
  // Named, and compared as a whole set rather than key-by-key: an ADDED key re-blinds a surface to
  // a repair that ships, which is the regression this pair of files is built to prevent. Removing
  // one is the good direction, so it is meant to fail
  // here and be re-pinned deliberately.
  assert.deepEqual(core.RESIDUAL_NEUTRALIZERS, { ids: true });
  assert.equal(core.PROTOTYPE_NEUTRALIZERS, undefined, 'the prototype/shipped split is retired — one set, both surfaces');
  assert.equal(core.SHIPPED_NEUTRALIZERS, undefined, 'the prototype/shipped split is retired — one set, both surfaces');
});

test('the neutralizer set still drops the positional id — the one residual left unrepaired', () => {
  const a = '<section id="3"><p>x</p></section>';
  const b = '<section id="9"><p>x</p></section>';
  assert.equal(core.normalizeSection(a, core.RESIDUAL_NEUTRALIZERS), core.normalizeSection(b, core.RESIDUAL_NEUTRALIZERS));
});

// WHITESPACE IS NO LONGER NEUTRALIZED BY THE SWEEP, and this pair pins both halves of that: the
// option still works for a caller that wants the loose reading, and the sweep's set no longer asks
// for it. It was in the set on an attribution nobody had checked — that the sweep's own prelude
// injection shifts block adjacency, so the body re-parses tight-vs-loose (#1442 asks for exactly
// that attribution to be confirmed). Measured across the corpus, it hid **0** divergences: every
// slide it could have flattered differed in something else too. So it bought nothing and cost a
// blind spot for a whitespace-only regression, and it left on the measurement.
test('the whitespace option still collapses inter-block whitespace when a caller asks for it', () => {
  const a = '<section>\n\t<p>x</p>\n</section>';
  const b = '<section><p>x</p></section>';
  assert.equal(core.normalizeSection(a, { whitespace: true }), core.normalizeSection(b, { whitespace: true }));
});

test('the sweep no longer hides a whitespace-only difference', () => {
  const a = '<section><p>x</p>\n\t<p>y</p></section>';
  const b = '<section><p>x</p><p>y</p></section>';
  assert.notEqual(core.normalizeSection(a, core.RESIDUAL_NEUTRALIZERS), core.normalizeSection(b, core.RESIDUAL_NEUTRALIZERS));
});

// ── sectionsOf / classifyDivergence / firstDivergence ────────────────────────
test('sectionsOf returns each section in order, and [] for none', () => {
  assert.deepEqual(core.sectionsOf('<section>a</section><section>b</section>'), ['<section>a</section>', '<section>b</section>']);
  assert.deepEqual(core.sectionsOf('<p>no sections</p>'), []);
});



test('classifyDivergence names a positional class in both shapes the engine stamps', () => {
  // After a space (the slide carries its layout's class), and the whole `class` of a slide that earns only these.
  assert.equal(core.classifyDivergence('<section class="content"><p>x</p></section>', '<section class="content lattice-pos-n0p4"><p>x</p></section>'), 'positional class (rule on another slide)');
  assert.equal(core.classifyDivergence('<section><p>x</p></section>', '<section class="lattice-pos-n0p4 lattice-pos-l0p1"><p>x</p></section>'), 'positional class (rule on another slide)');
});

test('classifyDivergence names a watermark-glyph difference', () => {
  assert.equal(core.classifyDivergence('<section><div class="tile-watermark">1</div></section>', '<section></section>'), 'watermark glyph');
});

test('classifyDivergence names a reference link whose definition is on another slide', () => {
  const want = '<section><p>See <a href="https://example.com/q3">the report</a>.</p></section>';
  assert.equal(core.classifyDivergence('<section><p>See [the report][q3].</p></section>', want), 'link reference definition (no deck context)');
  // Failing arm: brackets as text with the same links on both sides is not this cause.
  assert.equal(core.classifyDivergence('<section><p>[a][b] x</p></section>', '<section><p>[a][b] y</p></section>'), 'unclassified');
});

test('classifyDivergence admits when it does not know', () => {
  assert.equal(core.classifyDivergence('<section><p>a</p></section>', '<section><p>b</p></section>'), 'unclassified');
});

test('firstDivergence is undefined for identical input', () => {
  assert.equal(core.firstDivergence('same', 'same'), undefined);
});

test('firstDivergence points at the first differing character with context on both sides', () => {
  const d = core.firstDivergence('<section data-x="a">', '<section data-x="b">');
  assert.equal(d.at, 17);
  assert.match(d.got, /"a"/);
  assert.match(d.want, /"b"/);
});

test('firstDivergence reports a pure truncation', () => {
  const d = core.firstDivergence('<section>', '<section><p>more</p>');
  assert.equal(d.at, 9);
  assert.equal(d.got, '<section>'.slice(-12));
  assert.match(d.want, /<p>more<\/p>/);
});

// ── diffSections — naming what differs, instead of quoting raw markup ─────────
// The readout these feed is the whole point: an author cannot act on a window of HTML that lands
// mid-attribute. Each case pins that a real, recognizable difference comes back NAMED.

test('diffSections names a missing section attribute', () => {
  const got = '<section class="lattice"><p>x</p></section>';
  const want = '<section class="lattice" data-header="Q3 Board Review"><p>x</p></section>';
  const d = core.diffSections(got, want);
  assert.deepEqual(d, [{ kind: 'attribute', name: 'data-header', got: undefined, want: 'Q3 Board Review' }]);
});

test('diffSections names a changed attribute with both values', () => {
  const d = core.diffSections('<section data-lattice-pagination="1"></section>', '<section data-lattice-pagination="4"></section>');
  assert.deepEqual(d, [{ kind: 'attribute', name: 'data-lattice-pagination', got: '1', want: '4' }]);
});

test('diffSections compares class TOKENS, not the whole string', () => {
  // The cat-N case: one token differs, and reporting the whole class string would make it read as
  // a wholesale rewrite. Only the tokens each side uniquely carries come back.
  const d = core.diffSections('<section class="split-panel proof cat-1"></section>', '<section class="split-panel proof cat-3"></section>');
  assert.deepEqual(d, [{ kind: 'class', name: 'class', got: 'cat-1', want: 'cat-3' }]);
});

test('diffSections reports several attributes at once, name-sorted', () => {
  const got = '<section data-b="1"></section>';
  const want = '<section data-a="2" data-b="9"></section>';
  assert.deepEqual(
    core.diffSections(got, want).map((d) => d.name),
    ['data-a', 'data-b'],
  );
});

test('diffSections names a wording difference, tags stripped', () => {
  const d = core.diffSections('<section><p>Second slide</p></section>', '<section><p>Second   slide</p></section>');
  // Whitespace inside the words is collapsed — a re-wrap is not a copy change.
  assert.equal(d.length, 0);
  const d2 = core.diffSections('<section><h1>Opening</h1></section>', '<section><h1>Closing</h1></section>');
  assert.deepEqual(d2, [{ kind: 'text', name: 'text', got: 'Opening', want: 'Closing' }]);
});

test('diffSections falls back to a raw window only when nothing named explains it', () => {
  // Same words, same section tag — the difference is on a nested element.
  const got = '<section><p class="a">x</p></section>';
  const want = '<section><p class="b">x</p></section>';
  const d = core.diffSections(got, want);
  assert.equal(d.length, 1);
  assert.equal(d[0].kind, 'markup');
  assert.match(d[0].want, /class="b"/);
});

test('diffSections returns nothing for identical sections', () => {
  const s = '<section class="lattice" data-x="1"><p>same</p></section>';
  assert.deepEqual(core.diffSections(s, s), []);
});

test('sectionText strips tags and collapses whitespace', () => {
  assert.equal(core.sectionText('<section>\n  <h1>Hi</h1>\n  <p>there</p>\n</section>'), 'Hi there');
});

test('contrastValues shortens around the parting point, not the start', () => {
  // The `style` case: 40 shared characters before the difference. Head-truncation would show the
  // same string on both sides and tell the reader nothing.
  const a = '--paginate:true;--theme:indaco;--x:1';
  const b = '--paginate:true;--theme:indaco;--x:2';
  const c = core.contrastValues(a, b);
  assert.notEqual(c.got, c.want);
  assert.match(c.got, /1$/);
  assert.match(c.want, /2$/);
  assert.match(c.got, /^…/); // elision marked, so a shortened value is never read as the whole one
});

test('contrastValues does not elide when the difference is at the start', () => {
  const c = core.contrastValues('Opening', 'Closing');
  assert.equal(c.got, 'Opening');
  assert.equal(c.want, 'Closing');
});

// ── Parsing that must not produce a CONFIDENTLY WRONG row ─────────────────────
// The failure direction these pin is the expensive one: a naive tag regex does not merely miss a
// difference, it mislabels one — leaking attribute markup into a row titled "text", under a tap
// explanation that reads "the words on the slide differ".

test('diffSections survives a `>` inside an attribute value', () => {
  const d = core.diffSections('<section data-x="a>b" data-y="1"></section>', '<section data-x="a>c" data-y="2"></section>');
  assert.deepEqual(
    d.map((x) => [x.kind, x.name]),
    [
      ['attribute', 'data-x'],
      ['attribute', 'data-y'],
    ],
  );
});

test('diffSections reads single-quoted and unquoted attribute values', () => {
  // Single-quoted `class='a b'` once parsed as three EMPTY attributes (class, a, b), inventing
  // rows named after the class tokens themselves.
  assert.deepEqual(core.diffSections("<section class='a b'></section>", "<section class='a c'></section>"), [
    { kind: 'class', name: 'class', got: 'b', want: 'c' },
  ]);
  assert.deepEqual(core.diffSections('<section data-x=1></section>', '<section data-x=2></section>'), [
    { kind: 'attribute', name: 'data-x', got: '1', want: '2' },
  ]);
});

test('diffSections reports a boolean attribute as present/absent', () => {
  assert.deepEqual(core.diffSections('<section hidden></section>', '<section></section>'), [{ kind: 'attribute', name: 'hidden', got: '', want: undefined }]);
});

test('sectionText survives a `>` inside an attribute value', () => {
  assert.equal(core.sectionText('<section data-x="a>b">Hi</section>'), 'Hi');
});

test('a wording difference suppresses the raw-markup fallback', () => {
  // Deliberate precedence, not an accident: the words are the bigger signal, and 755 of the
  // corpus's 1076 real divergences carry a text row — appending a markup window under each
  // would be noise. Pinned so the choice cannot be silently reversed.
  const d = core.diffSections('<section><p class="a">x</p></section>', '<section><p class="b">y</p></section>');
  assert.deepEqual(d, [{ kind: 'text', name: 'text', got: 'x', want: 'y' }]);
});

test('the section parsers do not backtrack exponentially (js/redos)', () => {
  // CodeQL flagged both quote-aware patterns high: with a `[^>]` catch-all a quote is matchable by
  // BOTH the quoted branch and the catch-all, so a run of `""` decomposes exponentially many ways.
  // The catch-all is now `[^>"']`, leaving exactly one parse. The tag strip went further: recheck still called its
  // pattern polynomial (a run of `<` with no `>`), so sectionText reads tags without a regex (stripTags).
  // Work, not milliseconds (HARD RULE #32): every regex these run is linear by tools/regex-census.json, and each
  // character is touched a bounded number of times.
  for (const evil of [`<section ${'""'.repeat(50_000)}`, '<'.repeat(100_000), `<section ${"'".repeat(100_000)}`]) {
    const { reads, scanned } = charReads(() => assertLinearRegexes(() => {
      core.sectionText(evil);
      core.diffSections(evil, `${evil}x`);
    }));
    assert.ok(reads + scanned <= 64 * evil.length, `${JSON.stringify(evil.slice(0, 12))}…: ${reads + scanned} characters for ${evil.length}`);
  }
});

test('sectionText strips exactly the tags the old quote-aware regex stripped (seeded differential fuzz)', () => {
  // The regex sectionText used before stripTags, kept here as the oracle.
  const OLD = /<(?:"[^"]*"|'[^']*'|[^>"'])*>/g;
  const oldText = (h) => h.replace(OLD, ' ').replace(/\s+/g, ' ').trim();
  const SEED = 3045;
  const rand = mulberry32(SEED);
  const ALPHABET = ['<', '<', '>', '>', '"', '"', "'", "'", 'a', ' ', '=', '/', '\n'];
  for (let i = 0; i < 40_000; i++) {
    let h = '';
    for (let j = Math.floor(rand() * 25); j > 0; j--) h += ALPHABET[Math.floor(rand() * ALPHABET.length)];
    assert.equal(core.sectionText(h), oldText(h), `differs on ${JSON.stringify(h)} (seed ${SEED})`);
  }
});

// ── The cause buckets, split ─────────────────────────────────────────────────
// These were ONE bucket named "generated ids / cat-N". On the corpus that fused 44 invisible id
// counters with 5 `cat-N` — and `cat-N` is the VISIBLE bug this whole feature line exists to catch
// (a proof panel showing the wrong hue), presented to the author under the id bucket's reassuring
// "a known repair is still owed". Most-visible-first ordering is the property; these pin it.

test('classifyDivergence names a cat-N hue difference on its own', () => {
  assert.equal(core.classifyDivergence('<section class="proof cat-1"></section>', '<section class="proof cat-3"></section>'), 'cat-N (categorical hue)');
});

test('classifyDivergence names a generated-id difference on its own', () => {
  assert.equal(
    core.classifyDivergence('<section><svg aria-labelledby="lat-svgt-1"></svg></section>', '<section><svg aria-labelledby="lat-svgt-2"></svg></section>'),
    'generated ids (unscoped counter)',
  );
});

test('a visible hue difference is NOT hidden behind an invisible id difference', () => {
  // The regression that matters: when both move, the bucket must not read as the benign one.
  const got = '<section class="cat-1"><svg aria-labelledby="lat-svgt-1"></svg></section>';
  const want = '<section class="cat-3"><svg aria-labelledby="lat-svgt-2"></svg></section>';
  assert.equal(core.classifyDivergence(got, want), 'cat-N + generated ids');
  assert.match(core.classifyDivergence(got, want), /cat-N/);
});

test('classifyDivergence names the chart `<defs>` id family too, not just the a11y one', () => {
  // 51 corpus slides read `unclassified` while their ENTIRE difference was a counter offset,
  // because the bucket knew only `lat-svgt`/`lat-svgd` and not the five chart `<defs>` families.
  // `gantt-fill-pass-N` is the shape that proves the point: the family name is a PREFIX of the id,
  // so a pattern anchoring `-\d+` straight to it matches nothing.
  for (const [a, b] of [
    ['pie-wedge-1', 'pie-wedge-6'],
    ['radar-area-1', 'radar-area-4'],
    ['chart-spine-1', 'chart-spine-2'],
    ['gantt-fill-pass-1', 'gantt-fill-pass-5'],
    ['q-tint-1', 'q-tint-3'],
  ]) {
    assert.equal(
      core.classifyDivergence(`<section><defs><linearGradient id="${a}"/></defs></section>`, `<section><defs><linearGradient id="${b}"/></defs></section>`),
      'generated ids (unscoped counter)',
      a,
    );
  }
});

test('the generated-id family list matches render-ids.js — the duplicate cannot rot', () => {
  // The core takes NO imports (its header says why) and render-ids.js is CommonJS, so its FAMILIES
  // list is duplicated rather than shared. Read BOTH sources and require the same family names, so
  // a sixth family added there fails here instead of quietly landing corpus slides in
  // `unclassified` — which is exactly how the five above went unnamed.
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '../../..');
  const families = (src, name) => {
    const m = new RegExp(`${name}\\s*=\\s*/(?:\\\\b)?(?:\\(\\?:)?([^/]*?)(?:\\)(?:\\[\\\\w-\\]\\*)?(?:-\\\\d\\+)?(?:\\\\b)?)?/g?`).exec(src);
    assert.ok(m, `could not read ${name}`);
    return new Set(m[1].split('|').filter((f) => /^[a-z]/.test(f)));
  };
  const mint = families(fs.readFileSync(path.join(root, 'lib/core/render-ids.js'), 'utf8'), 'const FAMILIES');
  const known = families(fs.readFileSync(path.join(root, 'lib/diagnostics/slice-equivalence-core.mjs'), 'utf8'), 'const GENERATED_ID');
  assert.deepEqual([...mint].sort(), [...known].filter((f) => f !== 'lat-svg[td]').sort());
});

test('classifyDivergence names a missing progress rail rather than shrugging', () => {
  // `unclassified` is useless to an author. A rail on one side and not the other has a specific
  // meaning: no section position was supplied, because the deck's divider count was ambiguous.
  const withRail = '<section><div class="tile-progress"><span class="dot on"></span></div></section>';
  const without = '<section></section>';
  assert.equal(core.classifyDivergence(without, withRail), 'progress rail absent');
});

// ── A <section quoted as TEXT is not a section ─────────────────────────────────
// The Studio preview refused an ordinary slide ("nested or unbalanced `<section>`") when its
// body carried a comment or a `<style>` that quoted the tag: the flat tally counted the text.
test('sectionsOf and sectionOpenCount read past a quoting comment and <style>/<script> text', () => {
  for (const q of ['<!-- <section class="title"> -->', '<style>/* <section> */ h2{}</style>', '<script>"<section>"</script>']) {
    const html = `<section id="1">A${q}</section><section id="2">B</section>`;
    assert.deepEqual(core.sectionsOf(html), [`<section id="1">A${q}</section>`, '<section id="2">B</section>'], q);
    assert.equal(core.sectionOpenCount(html), 2, q);
    assert.equal(core.alignmentFailure(html, core.sectionsOf(html), 2, 0), undefined, q);
  }
});

test('a `<!--` inside <style>/<script> TEXT does not blank the slides after it', () => {
  // The first cut masked comments before rawtext, so this `<!--` blanked through the next `-->`
  // in the document: 1 section where there are 2, and a slide the preview used to narrow refused.
  for (const raw of ['<script>var s = "<!--";</script>', '<style>p::before { content: "<!--"; }</style>']) {
    const html = `<section id="1">A${raw}</section><section id="2">B<!-- note --></section>`;
    assert.equal(core.sectionsOf(html).length, 2, raw);
    assert.equal(core.sectionOpenCount(html), 2, raw);
    assert.equal(core.alignmentFailure(html, core.sectionsOf(html), 2, 0), undefined, raw);
  }
});

test('`<!-->` and `<!--->` are empty comments, not the start of one', () => {
  for (const c of ['<!-->', '<!--->']) {
    const html = `<section>1 ${c} x</section><section>2</section><section>3<!-- note --></section>`;
    assert.equal(core.sectionOpenCount(html), 3, c);
    assert.equal(core.sectionsOf(html).length, 3, c);
  }
});

test('a declaration or processing instruction is inert through its `>`', () => {
  const html = '<!doctype html><section>1<![CDATA[ <section> ]]><?x <section> ?></section><section>2</section>';
  assert.equal(core.sectionOpenCount(html), 2);
  assert.equal(core.sectionsOf(html).length, 2);
});

test('`<style-x>` is an ordinary element, not a stylesheet', () => {
  const html = '<section><style-x><section>q</section></style-x></section>';
  // the literal nested open tag is a real tag here, so the flat count sees two opens
  assert.equal(core.sectionOpenCount(html), 2);
});

test('sectionSpansOf gives offsets, so a copy inside a comment is never found first', () => {
  const html = '<section>1</section><!--<section>2</section>--><section>2</section>';
  const spans = core.sectionSpansOf(html);
  assert.equal(spans.length, 2);
  assert.equal(html.slice(...spans[1]), '<section>2</section>');
  assert.equal(spans[1][0], html.lastIndexOf('<section>2</section>'), 'the live section, not the commented copy');
});

test('an UNCLOSED <style> is not blanked to the end of the document', () => {
  const html = '<section>a <style> named in prose</section><section>b</section>';
  assert.equal(core.sectionOpenCount(html), 2);
  assert.equal(core.sectionsOf(html).length, 2);
});

// The shape the old local mask could not see: it blanked comments and rawtext only, so a section
// tag inside a quoted ATTRIBUTE value still counted as an open tag and the Studio refused the slide.
// The module walks the engine's own `splitSections` / `scanTags` now, which read it as text.
test('a section tag inside a quoted attribute value is text, not a tag', () => {
  for (const attr of ['<p title="<section>">x</p>', "<p title='</section>'>x</p>", '<p data-a="<section class=\'t\'>">x</p>']) {
    const html = `<section id="1">A${attr}</section><section id="2">B</section>`;
    assert.deepEqual(core.sectionsOf(html), [`<section id="1">A${attr}</section>`, '<section id="2">B</section>'], attr);
    assert.equal(core.sectionOpenCount(html), 2, attr);
    assert.equal(core.alignmentFailure(html, core.sectionsOf(html), 2, 1), undefined, attr);
  }
});

// ── alignmentFailure — the guard the compare closure depends on ───────────────
// Extracted from the compare because nothing at any tier executed it: not the unit suite, not the
// PR gate, not even the nightly e2e. It is the check that stops an index-based lookup from quoting
// a slide the author did not select (examples/focus.md: 11 authored slides, 14 engine sections).

const SECT = (n) => Array.from({ length: n }, (_, i) => `<section>${i}</section>`);

test('alignmentFailure passes when the counts agree and the index is in range', () => {
  const html = SECT(3).join('');
  assert.equal(core.alignmentFailure(html, core.sectionsOf(html), 3, 1), undefined);
});

test('alignmentFailure catches a 1→N expansion', () => {
  const html = SECT(14).join('');
  assert.match(core.alignmentFailure(html, core.sectionsOf(html), 11, 10), /renders 14 slides where the editor counts 11/);
});

// The walk is the engine's depth-aware `splitSections`, so balanced nesting is ONE top-level
// section and identifies fine, whatever case its tags use (the old flat tally refused the
// lowercase form and, by accident of a lowercase regex, accepted `<SECTION>`). What cannot be
// placed is a section that never closes: a browser runs it to the end of the document.
test('alignmentFailure walks balanced nesting and refuses a section that never closes', () => {
  for (const inner of ['<section>inner</section>', '<SECTION>inner</SECTION>', '<Section class="x">inner</Section>']) {
    const html = `<section>${inner}</section><section>two</section>`;
    const sections = core.sectionsOf(html);
    assert.deepEqual(sections, [`<section>${inner}</section>`, '<section>two</section>'], inner);
    assert.equal(core.alignmentFailure(html, sections, 2, 1), undefined, inner);
  }
  const open = '<section>one <section class="x"> typing</section><section>two</section>';
  assert.match(core.alignmentFailure(open, core.sectionsOf(open), 1, 0), /never closes/);
});

test('alignmentFailure refuses when the caller does not know the slide count', () => {
  const html = SECT(3).join('');
  assert.match(core.alignmentFailure(html, core.sectionsOf(html), undefined, 0), /does not know how many slides/);
});

test('alignmentFailure refuses an out-of-range or fractional index', () => {
  const html = SECT(3).join('');
  for (const i of [3, -1, 1.5, Number.NaN]) assert.match(core.alignmentFailure(html, core.sectionsOf(html), 3, i), /no slide at this index/);
});

// ── The core fixes a hostile read turned up ──────────────────────────────────

test('splitSlides handles CRLF decks', () => {
  // Without `\r?` on the boundary a CRLF deck collapses to one chunk, misaligns, and is dropped
  // from the sweep with no output — a corpus can shrink invisibly.
  assert.equal(splitSlides('# One\r\n\r\n---\r\n\r\n# Two\r\n').length, 2);
});

test('the rail neutralizer survives a nested <div> inside the rail', () => {
  // lib/core/split-envelope.js documents and refuses the non-greedy form for exactly this. No
  // caller passes `rail: true` today — both surfaces keep the rail visible — but the option is the
  // depth-aware one, and the day something needs it again the trap must not have been re-laid.
  const withRail = '<section><div class="tile-progress"><div><i></i></div></div><p>x</p></section>';
  const without = '<section><p>x</p></section>';
  assert.equal(core.normalizeSection(withRail, { rail: true }), core.normalizeSection(without, { rail: true }));
});

test('synthesizePrelude ignores a directive shown inside a fenced code block', () => {
  const slides = ['# Teaching\n\n```md\n<!-- @meta{header=Example} -->\n```\n', '# Two'];
  assert.equal(core.synthesizePrelude(slides, 1, VOCAB), '');
});

test('a page-number difference is an attribute row, not a "the words differ" row', () => {
  const got = '<section data-lattice-pagination="1"><p>Same words</p><span class="lat-pagination">1</span></section>';
  const want = '<section data-lattice-pagination="3"><p>Same words</p><span class="lat-pagination">3</span></section>';
  const kinds = core.diffSections(got, want).map((d) => d.kind);
  assert.ok(kinds.includes('attribute'), 'the pagination attribute must be named');
  assert.ok(!kinds.includes('text'), 'the words are identical — reporting "text" tells the author these are different slides');
});

// A panes slide the engine SPLITS renders as one slide per pane (lib/core/panes.js
// `installPaneSplit`), and whether it splits needs `arrangePanes` and the deck's size, which this
// core does not load. Without a map from the caller it refuses, so no slide after a split is handed
// a number one short of the PDF's; with the Studio's map it offsets through the split.
test('supplyablePosition refuses a panes deck without a map, and offsets through one with it', () => {
  const deck = '---\npagination: true\n---\n\nOpening\n\n---\n\n<!-- @meta{pane=list} -->\n\n- a\n\n<!-- @meta{pane=table} -->\n\n| x |\n|---|\n| 1 |\n\n---\n\nAfter';
  assert.equal(core.positionIsTrustworthy(deck, 3), false);
  assert.equal(core.supplyablePosition(deck, 2, 3), undefined);
  assert.deepEqual(core.supplyablePosition(deck, 2, 3, [1, 2, 1]), { offset: 3, total: 4, at: 4, of: 4, deckSection: undefined });
  assert.deepEqual(core.supplyablePosition(deck, 0, 3, [1, 2, 1]), { offset: 0, total: 4, at: 1, of: 4, deckSection: undefined });
  assert.equal(core.supplyablePosition(deck, 2, 3, [1, 2]), undefined, 'a map of the wrong length is no map');
  // One marker is not a panes slide: nothing to refuse.
  assert.equal(core.positionIsTrustworthy('A\n\n---\n\n<!-- @meta{pane=list} -->\n\n- a', 2), true);
});

// The pane markers are read in every spelling by the one shared reader (lib/core/meta-door.mjs `parsePaneMarker`,
// record note §5.4.1): a record-form panes deck refuses without a map exactly as a `_pane:` deck does.
test('positionIsTrustworthy refuses a panes deck in every marker spelling, and a record that names a pane layout', () => {
  const two = (a, b) => `A\n\n---\n\n## T\n\n${a}\n\n- a\n\n${b}\n\n- b`;
  const spellings = {
    _pane: ['<!-- @meta{pane=list} -->', '<!-- @meta{pane=table no-title} -->'],
    alias: ['<!-- @meta{pane=list} -->', '<!-- @meta{pane=table} -->'],
    record: ['<!-- @meta{pane="list"} -->', '<!-- @meta{pane="table no-title"} -->'],
    meta: ['<!-- @meta{pane="list"} -->', '<!-- @meta{pane="table"} -->'],
    mixed: ['<!-- @meta{footer=x, pane="list"} -->', '<!-- @meta{pane="table", footer=y} -->'],
    internal: ['<!-- lat-meta: {"carry":false,"d":{"pane":"list"}} -->', '<!-- lat-meta: {"carry":false,"d":{"pane":"table"}} -->'],
    'old and new together': ['<!-- @meta{pane=list} -->', '<!-- @meta{pane="table"} -->'],
  };
  for (const [name, [a, b]] of Object.entries(spellings)) {
    assert.equal(core.positionIsTrustworthy(two(a, b), 2), false, `${name}: two markers refuse`);
    assert.equal(core.positionIsTrustworthy(two(a, b), 2, [1, 2]), true, `${name}: the map lets it through`);
    assert.equal(core.positionIsTrustworthy(`A\n\n---\n\n${a}\n\n- a`, 2), true, `${name}: one marker is not a panes slide`);
  }
  assert.equal(core.positionIsTrustworthy('A\n\n---\n\n<!-- @meta{layout="columns ratio-60-40"} -->\n\n### L\n\n### R', 2), false);
  assert.equal(core.positionIsTrustworthy('A\n\n---\n\n<!-- @meta{layout=rows} -->\n\n### L\n\n### R', 2), false);
  // A record that names no pane and no pane layout is an ordinary slide.
  assert.equal(core.positionIsTrustworthy('A\n\n---\n\n<!-- @meta{layout=cards, footer="Q3"} -->\n\n- a', 2), true);
});

test('needsPaneMap: a deck whose panes are written as records needs the map, as one written in comments does', () => {
  // The sweep (tools/slice-equivalence.mjs) asked its own `_pane:` regex, so a records deck went unmapped and every
  // slide was refused a position it could have had.
  const two = (m) => `---\npalette: indaco\n---\n\n<!-- @meta{layout=columns} -->\n\n${m('list')}\n### A\n\n- a\n\n${m('list')}\n### B\n\n- b\n`;
  assert.equal(core.needsPaneMap(two((p) => `<!-- _pane: ${p} -->`)), true);
  assert.equal(core.needsPaneMap(two((p) => `<!-- {pane=${p}} -->`)), true);
  assert.equal(core.needsPaneMap('<!-- @meta{layout=columns} -->\n\n## A\n'), true);
  assert.equal(core.needsPaneMap('---\npalette: indaco\n---\n\n<!-- @meta{layout=cards} -->\n\n## A\n'), false);
});
