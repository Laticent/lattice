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
 *   · `titleGuess(text, { layout, taken })` — the deterministic guess: the eyebrow, else the layout's own label (a
 *     contact's `name`, a big number's figure and caption, a quote's attribution), else the opening words cut to six.
 *     The first GOOD one is offered: one to eight words, markup removed, and not already another title in the deck.
 *   · the writer, `applyTitle` and `setTitleField`, lives in docs/src/components/studio/slide-title-edit.mjs: only a person pressing Done
 *     needs it, so the Studio loads it on that press and the lint core stays about 1 KB gzipped lighter (#4071).
 */

const { splitTopLevel } = require('./slide-split');
const { splitPaneMarkdown, mayHavePanes, isPillLine, pillText } = require('../core/pane-spec');
// The title reader (lib/core/slide-title.mjs), lint-safe: never lib/core/meta-edit.mjs here, which reaches the engine's
// boundary parser the browser lint core must not share (tools/build-playground.js `assertLintParserIsolated`). The writer
// a confirmed title goes through is docs/src/components/studio/slide-title-edit.mjs, outside the lint core.
const { atxHeading, blankCommentsAndFences, headingAt, headingSource, headingText, clean, inLens, mastheadOf, paneMarker, paneTitle, recordTitle } = require('../core/slide-title.mjs');
const { titleForms } = require('../core/title-runs.mjs');
const { fmChunks } = require('../core/slide-boundaries.mjs');

const RULE = 'title-missing';
/** A good guess is one to eight words (§3.4); the opening words are cut to six. */
const MAX_WORDS = 8;
const OPENING_WORDS = 6;

const wordsOf = (s) => String(s || '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));

/** The content lines of `text`: comments and fences blanked, blank lines dropped. */
const contentLines = (text) => blankCommentsAndFences(text).filter((l) => l.trim());

/** A list item's text (`- a`, `1. a`), or null. */
const itemText = (line) => {
  const t = String(line).trimStart();
  let i = 0;
  if (t[0] === '-' || t[0] === '*' || t[0] === '+') i = 1;
  else {
    while (i < 9 && t[i] >= '0' && t[i] <= '9') i++;
    if (i === 0 || (t[i] !== '.' && t[i] !== ')')) return null;
    i++;
  }
  if (t[i] !== ' ' && t[i] !== '\t') return null;
  return t.slice(i).trim();
};

/** The layout's own label (§3.4 order 2): a contact's `name`, a big number's figure and caption, a quote's attribution. */
function layoutLabel(lines, layout) {
  if (layout === 'contact') {
    for (const l of lines) {
      const item = itemText(l)?.trimEnd();
      if (item?.endsWith('`name`') && item.length > 6) return clean(item.slice(0, -6));
    }
  }
  if (layout === 'big-number') {
    const at = lines.findIndex((l) => itemText(l) !== null && !/^\s/.test(l));
    if (at >= 0) {
      const figure = clean(itemText(lines[at]));
      const nested = lines[at + 1] && /^\s+/.test(lines[at + 1]) ? itemText(lines[at + 1]) : null;
      const caption = nested ? clean(nested) : '';
      if (figure && caption && wordsOf(`${figure} ${caption}`).length <= MAX_WORDS) return `${figure} · ${caption}`;
      if (figure) return figure;
    }
  }
  // A quote's attribution, where there is a quotation: a `— Name` line after it, or the pill under a pull quote. A
  // `— ` line with no quotation above it is a slide's closing note, never a name.
  const quoted = lines.findIndex((l) => /^\s*>/.test(l));
  if (quoted < 0) return null;
  for (let n = quoted + 1; n < lines.length; n++) {
    if (/^\s*>/.test(lines[n])) continue;
    const t = lines[n].trim();
    const lead = t.startsWith('—') || t.startsWith('–') ? 1 : t.startsWith('--') ? 2 : 0;
    if (lead && t.slice(lead).trim()) return clean(t.slice(lead));
    if (isPillLine(lines[n])) return clean(pillText(lines[n]));
  }
  return null;
}

/** A table's delimiter row (`|---|:---:|`): only pipes, colons, dashes and spaces, with a dash. */
const isTableRule = (l) => {
  const t = String(l).trim();
  return t.includes('-') && [...t].every((c) => c === '|' || c === ':' || c === '-' || c === ' ' || c === '\t');
};

/** The opening words of the main text (§3.4 order 3): its first line of words (a list's first item, a table's head
 *  row), cut to six with an ellipsis. One line, so two list items never run together into one name. */
function openingWords(lines) {
  for (const l of lines) {
    if (isPillLine(l) || isTableRule(l)) continue;
    const words = clean(itemText(l) ?? atxHeading(l) ?? l.replace(/^\s*(?:>\s*)+/, '')).split(/\s+/).filter(Boolean);
    if (!wordsOf(words.join(' ')).length) continue;
    return words.length > OPENING_WORDS ? `${words.slice(0, OPENING_WORDS).join(' ')}…` : words.join(' ');
  }
  return null;
}

/**
 * The title guess for a slide's or a pane's text, or null when no guess is good. `taken` is the deck's other titles,
 * lower-cased. Deterministic and model-free, so `lattice lint` prints the same guess the Studio prefills.
 * @param {string} text
 * @param {{ layout?: string, taken?: Set<string> }} [o]
 * @returns {string | null}
 */
function titleGuess(text, { layout = '', taken = new Set(), fallback = null } = {}) {
  const lines = contentLines(text);
  const first = lines[0];
  const candidates = [
    first && isPillLine(first) ? clean(pillText(first)) : null,
    layoutLabel(lines, layout),
    openingWords(lines),
  ];
  // The first GOOD candidate: an attribution too long to be a name falls through to the opening words.
  const good = (c) => {
    const n = c ? wordsOf(c).length : 0;
    return n >= 1 && n <= MAX_WORDS && !taken.has(c.toLowerCase());
  };
  // Else the last step (owner, 2026-12-14): the component and where it sits, `Quote · slide 7`, which a slide number keeps
  // unique, so an offer always exists when the caller names one.
  return candidates.find(good) ?? fallback ?? null;
}

/** A component's class word as a reader names it: `big-number` → `Big number`, nothing → `Slide`. */
const componentName = (cls) => {
  const w = String(cls || '').trim().replace(/-/g, ' ');
  return w ? w[0].toUpperCase() + w.slice(1) : 'Slide';
};

/** The fill rule's last step for a slide (`Quote · slide 7`) or one of its panes (`Chart · slide 7, pane 2`). */
const titleFallback = (cls, slide, pane = null) => `${componentName(cls)} · slide ${slide}${pane === null ? '' : `, pane ${pane + 1}`}`;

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
    const head = headingSource(masthead);
    // The masthead opens the chunk, so its heading's line index is the chunk's.
    const headLine = head === null ? -1 : headingAt(blankCommentsAndFences(masthead)).first;
    const slide = { idx, slide: idx - fm + 1, chunk, masthead, layout: layoutOf(idx) || '', head, headLine, title: (head && clean(head)) || recordTitle(masthead), panes: [] };
    if (split) {
      const chunkLines = chunk.split('\n');
      split.panes.forEach((p, n) => {
        const paneHead = p.title != null ? headingSource(chunkLines[p.title]) : null;
        slide.panes.push({ n, cls: p.cls, line: p.line, marker: paneMarker(chunkLines, p), markdown: p.markdown, title: paneTitle(chunkLines, p), head: paneHead, headLine: p.title });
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
  const census = o.census || titleCensus(source, o);
  const taken = new Set();
  for (const s of census) {
    if (s.title) taken.add(s.title.toLowerCase());
    for (const p of s.panes) if (p.title) taken.add(p.title.toLowerCase());
  }
  const out = [];
  for (const s of census) {
    // A comment left open swallows the rest of the slide, its heading included: `unterminated-comment` names that
    // cause, and a second finding for its symptom would only send the author looking for a title they wrote.
    if (swallowed(s.chunk)) continue;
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

/** A slide still inside an unterminated comment: `unterminated-comment` names it, and its heading is swallowed. */
const swallowed = (chunk) => {
  // A closer on a line of its own after the chunk ends a comment still open (the line blanks), and is text otherwise.
  // A comment that opens inside a code fence hides nothing (the checker's review).
  const lines = blankCommentsAndFences(`${chunk}\n.-->`);
  return !lines[lines.length - 1];
};

/** `title-marks`, by the mark: why the house style refuses it in a heading (design/editorial.md §One title per slide), and the fix. */
const MARK_ADVICE = {
  bold: ['Bold does nothing in a heading: a heading is already bold.', 'Drop the `**` or `__`; to stress a word, use `*italic*`.'],
  strike: ['A strikethrough in a heading hides what changed, and a screen reader still reads the struck words.', 'Say what changed: `from 8% to 5%`, not `~~8%~~ 5%`.'],
};

/**
 * `title-marks`: a warning on a slide's or pane's heading whose source pairs `**`/`__` or `~~`, as the title kernel's
 * own scan reads it (lib/core/title-runs.mjs), never a second parse. Bold fixes itself when dropping every `**`/`__` on
 * the line leaves the same words; a strike never does, since a person must say what changed.
 * @param {ReturnType<typeof titleCensus>} census
 */
function findTitleMarks(census) {
  const out = [];
  for (const s of census) {
    // No `swallowed` skip: `headingSource` already blanks what an unterminated comment hides, fences aware.
    const lines = s.chunk.split('\n');
    for (const { head, headLine } of [s, ...s.panes]) if (head) out.push(...headingMarks(s.slide, head, lines[headLine], headLine));
  }
  return out;
}

/** One heading's `title-marks` findings: one per mark its source pairs, bold with its fix when the fix is safe. */
function headingMarks(slide, head, line, chunkLine) {
  const f = titleForms(head);
  if (!f.bold && !f.strike) return [];
  const fixed = line.split('**').join('').split('__').join('');
  // A link or image address, a tag's attribute or a comment hides its text from `text`, so the fix would rewrite
  // it unseen (`[a](x__y__z)`): no fix on a line that carries one.
  const hidden = line.includes('<') || line.includes('](') || line.includes('][');
  const g = titleForms(atxHeading(fixed) ?? '');
  return ['bold', 'strike'].filter((k) => f[k]).map((k) => ({
    slide, rule: 'title-marks', severity: 'warning', line: line.trim(), chunkLine,
    ...(k === 'bold' && !hidden && !g.bold && g.text === f.text ? { autofixable: true, replaceLine: fixed } : {}),
    message: MARK_ADVICE[k][0], fix: MARK_ADVICE[k][1],
  }));
}

module.exports = { RULE, findTitleMissing, findTitleMarks, titleGuess, titleFallback, titleCensus, headingText };
