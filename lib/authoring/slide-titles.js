/**
 * lib/authoring/slide-titles.js
 *
 * EVERY SLIDE AND EVERY PANE HAS A TITLE (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4). A slide's
 * title is its heading; a pane's is its `###`; with neither, the author gives one in the record (`<!-- @meta{layout=quote,
 * title=Customer voice} -->`, `<!-- @meta{pane=chart, title=Revenue by line} -->`). A record title is never drawn: it is
 * the name the outline, the table of contents, the chat's read and a lens's address use. This module is the
 * `title-missing` rule, the guess it offers, and the one writer that puts a confirmed title into the record.
 *
 * Pure and fs-free (HARD RULE #7), run through lib/authoring/lint-core.js:
 *   · `findTitleMissing(source, { specs, layoutOf })` — a warning per untitled slide IN A LENS (`lens=` in its record) and per
 *     untitled pane of one (the owner, 2026-12-14: a person confirms a title only when a lens needs it), each with
 *     a `guess` (or null) and, for a pane, its `pane` index. Never autofixable: a person confirms the title, so "Fix
 *     all" skips it (the owner, 2026-12-11, question 4).
 *   · `titleGuess(text, { layout, taken })` (lib/authoring/title-guess.mjs, re-exported here) — the deterministic guess: the eyebrow, else the layout's own label (a
 *     contact's `name`, a big number's figure and caption, a quote's attribution), else the opening words cut to six.
 *     The first GOOD one is offered: one to eight words, markup removed, and not already another title in the deck.
 *   · the writer, `applyTitle` and `setTitleField`, lives in docs/src/components/studio/slide-title-edit.mjs: only a person pressing Done
 *     needs it, so the Studio loads it on that press and the lint core stays about 1 KB gzipped lighter (#4071).
 */

const { splitTopLevel } = require('./slide-split');
const { splitPaneMarkdown, mayHavePanes } = require('../core/pane-spec');
// The title reader (lib/core/slide-title.mjs), lint-safe: never lib/core/meta-edit.mjs here, which reaches the engine's
// boundary parser the browser lint core must not share (tools/build-playground.js `assertLintParserIsolated`). The writer
// a confirmed title goes through is docs/src/components/studio/slide-title-edit.mjs, outside the lint core.
const { headingText, inLens, mastheadOf, paneMarker, paneTitle, recordTitle } = require('../core/slide-title.mjs');
const { fmChunks } = require('../core/slide-boundaries.mjs');

const RULE = 'title-missing';
// The guess and its last step: lib/authoring/title-guess.mjs, a module of their own so the Studio's title field reads the
// same guess without loading the lint core (docs/src/components/studio/ComposeView.tsx).
const { titleGuess, titleFallback } = require('./title-guess.mjs');

/**
 * Each slide and pane of `source`, with its title (or null) and what the rule needs to report and guess it.
 * @param {string} source
 * @param {{ specs?: object, layoutOf?: (idx: number) => string }} o
 */
function titleCensus(source, { specs = null, layoutOf = () => '' } = {}) {
  const text = String(source || '');
  const fm = fmChunks(text);
  const out = [];
  splitTopLevel(text).forEach((chunk, idx) => {
    if (idx < fm || !chunk.trim()) return;
    const split = mayHavePanes(chunk) ? splitPaneMarkdown(chunk, specs) : null;
    const masthead = mastheadOf(chunk, split);
    const slide = { idx, slide: idx - fm + 1, chunk, masthead, layout: layoutOf(idx) || '', title: headingText(masthead) || recordTitle(masthead), panes: [] };
    if (split) {
      const chunkLines = chunk.split('\n');
      split.panes.forEach((p, n) => {
        slide.panes.push({ n, cls: p.cls, line: p.line, marker: paneMarker(chunkLines, p), markdown: p.markdown, title: paneTitle(chunkLines, p) });
      });
    }
    out.push(slide);
  });
  return out;
}

/** The line a slide finding anchors to: its record when it has one, else its first content line. */
function slideAnchor(chunk) {
  const lines = chunk.split('\n');
  const record = lines.find((l) => /^\s*<!--\s*@meta\{/.test(l));
  return (record || lines.find((l) => l.trim()) || '').trim();
}

/**
 * `title-missing`: a warning on every slide with no heading and no record title, and on every pane with no `###` and
 * no record title. Each carries its `guess` (null when none is good) and `input: 'title'`, which the Studio reads to
 * draw a text field with Done in place of a fix button.
 * @param {string} source
 * @param {{ specs?: object, layoutOf?: (idx: number) => string }} [o]
 */
const guessed = (guess, fix) => (guess ? `${fix} A suggestion: \`title=${guess}\`.` : fix);

function findTitleMissing(source, o = {}) {
  const census = titleCensus(source, o);
  const taken = new Set();
  for (const s of census) {
    if (s.title) taken.add(s.title.toLowerCase());
    for (const p of s.panes) if (p.title) taken.add(p.title.toLowerCase());
  }
  const out = [];
  for (const s of census) {
    // A comment left open swallows the rest of the slide, its heading included: `unterminated-comment` names that
    // cause, and a second finding for its symptom would only send the author looking for a title they wrote.
    if (s.chunk.lastIndexOf('<!--') > s.chunk.lastIndexOf('-->')) continue;
    // ONLY A SLIDE A LENS NEEDS (the owner, 2026-12-14: "confirm a title only when a lens needs it"). A lens addresses a
    // slide and its panes by title, so a slide in a lens (`lens=` in its record) must carry titles a person confirmed.
    // Elsewhere the fill rule's suggestion stands in, and the Studio shows it where the title would sit; nothing warns.
    if (!inLens(s.masthead)) continue;
    if (!s.title) {
      // A pane slide's suggestion comes from its own text above the panes, never a pane's: a pane's words are its heading's.
      const guess = titleGuess(s.masthead, { layout: s.layout, taken, fallback: titleFallback(s.layout, s.slide) });
      out.push({
        slide: s.slide, rule: 'title-missing', severity: 'warning', classToken: s.layout || 'title', line: slideAnchor(s.chunk),
        input: 'title', guess,
        message: 'This slide has no title: no heading, and no `title` in its record. The outline, a lens and the chat name a slide by its title.',
        fix: guessed(guess, 'Write a title into its record (`<!-- @meta{…, title=…} -->`). It is the slide\'s title, not shown on the slide.'),
      });
    }
    for (const p of s.panes) {
      if (p.title || !p.marker) continue;
      const guess = titleGuess(p.markdown, { layout: p.cls, taken, fallback: titleFallback(p.cls, s.slide, p.n) });
      out.push({
        slide: s.slide, rule: 'title-missing', severity: 'warning', classToken: p.cls, line: p.marker.comment.split('\n')[0].trim(), chunkLine: p.line,
        input: 'title', pane: p.n, guess,
        message: `This \`${p.cls}\` pane has no heading: no \`###\`, and no \`title\` in its record. A heading says what the pane holds to someone who was not in the room.`,
        fix: guessed(guess, 'Write a `###` at the top of the pane, or its heading into its record (`<!-- @meta{pane=…, title=…} -->`), not shown on the slide.'),
      });
    }
  }
  return out;
}

module.exports = { RULE, findTitleMissing, titleGuess, titleFallback, titleCensus, headingText };
