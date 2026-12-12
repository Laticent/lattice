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
 *   · `findTitleMissing(source, { specs, layoutOf })` — a warning per untitled slide and per untitled pane, each with
 *     a `guess` (or null) and, for a pane, its `pane` index. Never autofixable: a person confirms the title, so "Fix
 *     all" skips it (the owner, 2026-12-11, question 4).
 *   · `titleGuess(text, { layout, taken })` — the deterministic guess: the eyebrow, else the layout's own label (a
 *     contact's `name`, a big number's figure and caption, a quote's attribution), else the opening words cut to six.
 *     The first GOOD one is offered: one to eight words, markup removed, and not already another title in the deck.
 *   · `applyTitle(source, finding, title)` — writes `title=` into the slide's record (its masthead, never a pane's
 *     record) or the pane's marker record. Null when the title is empty or the finding no longer matches the text (an
 *     edit moved it), so a stale field never writes into the wrong slide. The Studio's Done, in the source editor and
 *     in Compose, reaches it through the lint core it already loads.
 *   · `setTitleField(comment, title)` — one whole comment with its `title` set: a record edited in place, its other
 *     fields kept as written; '' for none gives a new record. Built from the record grammar (lib/core/meta-door.mjs),
 *     not lib/core/meta-edit.mjs, which reaches the engine's boundary parser.
 */

const { splitTopLevel } = require('./slide-split');
const { splitPaneMarkdown, mayHavePanes, isPillLine, pillText } = require('../core/pane-spec');
// The lint-safe record grammar (lint-core reads it already). Never lib/core/meta-edit.mjs here: it reaches the engine's
// boundary parser, which the browser lint core must not share (tools/build-playground.js `assertLintParserIsolated`).
const { blankCommentsAndFences, commentsOf, headingText, clean, mastheadOf, paneMarker, paneTitle, recordTitle } = require('../core/slide-title.mjs');
const { isRecordOpener, recordParts, encodeCommentText } = require('../core/meta-door.mjs');
const { recordValue } = require('../core/meta-internal.mjs');
const { noCommentEnd } = require('../core/meta-comment.mjs');
const { separatorLines } = require('./slide-split');

const RULE = 'title-missing';
const FRONT_MATTER = /^﻿?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/;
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
    const words = clean(itemText(l) ?? l.replace(/^\s*(?:>\s*)+/, '')).split(/\s+/).filter(Boolean);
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
function titleGuess(text, { layout = '', taken = new Set() } = {}) {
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
  return candidates.find(good) ?? null;
}

/**
 * Each slide and pane of `source`, with its title (or null) and what the rule needs to report and guess it.
 * @param {string} source
 * @param {{ specs?: object, layoutOf?: (idx: number) => string }} o
 */
function titleCensus(source, { specs = null, layoutOf = () => '' } = {}) {
  const text = String(source || '');
  const fm = FRONT_MATTER.test(text) ? 2 : 0;
  const out = [];
  splitTopLevel(text).forEach((chunk, idx) => {
    if (idx < fm || !chunk.trim()) return;
    const split = mayHavePanes(chunk) ? splitPaneMarkdown(chunk, specs) : null;
    const masthead = mastheadOf(chunk, split);
    const slide = { idx, slide: idx - fm + 1, chunk, masthead, layout: layoutOf(idx) || '', title: headingText(chunk) || recordTitle(masthead), panes: [] };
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
const guessed = (guess, fix) => (guess ? `${fix} A guess from its own words: \`title=${guess}\`.` : fix);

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
    if (!s.title) {
      const guess = titleGuess(s.masthead, { layout: s.layout, taken }) ?? (s.panes.length ? titleGuess(s.chunk, { layout: s.layout, taken }) : null);
      out.push({
        slide: s.slide, rule: 'title-missing', severity: 'warning', classToken: s.layout || 'title', line: slideAnchor(s.chunk),
        input: 'title', guess,
        message: 'This slide has no title: no heading, and no `title` in its record. The outline, a lens and the chat name a slide by its title.',
        fix: guessed(guess, 'Write a title into its record (`<!-- @meta{…, title=…} -->`). It names the slide and is never drawn.'),
      });
    }
    for (const p of s.panes) {
      if (p.title || !p.marker) continue;
      const guess = titleGuess(p.markdown, { layout: p.cls, taken });
      out.push({
        slide: s.slide, rule: 'title-missing', severity: 'warning', classToken: p.cls, line: p.marker.comment.split('\n')[0].trim(), chunkLine: p.line,
        input: 'title', pane: p.n, guess,
        message: `This \`${p.cls}\` pane has no title: no \`###\`, and no \`title\` in its record. A title says what the pane holds to someone who was not in the room.`,
        fix: guessed(guess, 'Write a `###` at the top of the pane, or a title into its record (`<!-- @meta{pane=…, title=…} -->`), which is never drawn.'),
      });
    }
  }
  return out;
}

/** One line of plain text: a title never holds a line break, and never ends the comment that carries it. */
const oneLine = (title) => noCommentEnd(String(title ?? '').replace(/\s+/g, ' ').trim());

/**
 * One whole comment with its record's `title` set to `title`: a record is edited in place (its other fields kept as
 * written, an earlier `title` replaced); '' gives a new record. Null for a comment that is not a record that reads.
 * @param {string} comment  `<!-- … -->`, or '' for none
 * @param {string} title
 * @returns {string | null}
 */
function setTitleField(comment, title) {
  const value = oneLine(title);
  if (!value) return null;
  const text = String(comment ?? '').trim();
  if (!text) return `<!-- @meta{title=${recordValue(value)}} -->`;
  if (!text.startsWith('<!--') || !text.endsWith('-->')) return null;
  const parts = recordParts(text.slice(4, -3));
  if (!parts) return null;
  const items = parts.items.filter((it) => it.name !== 'title').map((it) => it.text);
  items.push(`title=${recordValue(value)}`);
  const close = /\s$/.test(parts.tail) || parts.tail.includes('\n') ? '' : ' ';
  return `<!--${encodeCommentText(`${parts.lead}{${items.join(', ')}}${parts.tail}`)}${close}-->`;
}

/** The [from, end) line range of chunk `idx` in `lines`, by the same boundaries `splitTopLevel` uses. */
function chunkRange(lines, idx) {
  const seps = [...separatorLines(lines)].sort((a, b) => a - b);
  const from = idx === 0 ? 0 : (seps[idx - 1] ?? Number.NaN) + 1;
  const end = seps[idx] ?? lines.length;
  return Number.isNaN(from) ? null : { from, end };
}

/** `masthead` with its first record's `title` set, or a new record put first when it has none. */
function titledMasthead(masthead, value) {
  const record = commentsOf(masthead).find((c) => isRecordOpener(c.slice(4, -3)));
  if (!record) {
    const lead = masthead.match(/^\s*/)[0];
    return `${lead}${setTitleField('', value)}\n\n${masthead.slice(lead.length)}`;
  }
  const next = setTitleField(record, value);
  if (!next) return null;
  const at = masthead.indexOf(record);
  return masthead.slice(0, at) + next + masthead.slice(at + record.length);
}

/**
 * The source with `title` written into the finding's slide record (its masthead) or pane record (`finding.pane`), or
 * null when the title is empty or the finding no longer matches the text.
 * @param {string} source
 * @param {{ slide: number, pane?: number }} finding  a `title-missing` finding, or any `{ slide, pane? }`
 * @param {string} title
 * @param {{ specs?: object }} [o]  the pane catalog, as the lint read it
 * @returns {string | null}
 */
function applyTitle(source, finding, title, { specs = null } = {}) {
  const text = String(source || '');
  const value = oneLine(title);
  if (!value || !finding || !(finding.slide >= 1)) return null;
  const fm = FRONT_MATTER.test(text) ? 2 : 0;
  const idx = finding.slide + fm - 1;
  const chunk = splitTopLevel(text)[idx];
  if (chunk == null || !chunk.trim()) return null;
  const lines = text.split('\n');
  const range = chunkRange(lines, idx);
  if (!range) return null;
  const body = lines.slice(range.from, range.end).join('\n');
  const core = chunk.trim();
  // The same chunk the lint read, or nothing: a boundary disagreement must never write into another slide.
  if (body.trim() !== core) return null;
  const split = mayHavePanes(core) ? splitPaneMarkdown(core, specs) : null;
  let next;
  if (finding.pane == null) {
    const masthead = mastheadOf(core, split);
    const titled = titledMasthead(masthead, value);
    if (titled == null) return null;
    next = titled + core.slice(masthead.length);
  } else {
    const p = split?.panes[finding.pane];
    const coreLines = core.split('\n');
    const marker = p && paneMarker(coreLines, p);
    if (!marker) return null;
    const replaced = setTitleField(marker.comment, value);
    if (!replaced) return null;
    next = [...coreLines.slice(0, p.line), replaced, ...coreLines.slice(p.line + marker.lines)].join('\n');
  }
  const lead = body.indexOf(core);
  const rebuilt = body.slice(0, lead) + next.trim() + body.slice(lead + core.length);
  return [...lines.slice(0, range.from), rebuilt, ...lines.slice(range.end)].join('\n');
}

module.exports = { RULE, findTitleMissing, titleGuess, applyTitle, setTitleField, titleCensus, headingText };
