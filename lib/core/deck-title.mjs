/**
 * lib/core/deck-title.mjs — A DECK'S TITLE, read from its source alone: the one rule the Studio's shelf, trash and
 * backup, Rename and the galleries index share (HARD RULE #1). The owner's rule (2026-12-19, event eb0218b2): the front
 * matter's `title:`, else slide 1's title as `slideTitles` reads it (any heading level, ATX or setext, else its record's
 * `title`), as plain text.
 *
 * A heading title also carries the char span of its RAW text in `source`, so Rename can write a new title in its place
 * and keep the heading's level and style: an ATX heading keeps its `#` run, a setext heading keeps its underline. A
 * front-matter title's span is the writer's (docs/src/lib/front-matter.ts `frontMatterKeySpan`); a record title's span
 * is its whole record comment, which the record writer rewrites.
 */

import frontMatterKey from './front-matter-key.js';
import paneSpec from './pane-spec.js';
import { frontMatterBlockOf, slideBoundaries } from './slide-boundaries.mjs';
import { atxHeading, blankCommentsAndFences, clean, commentsOf, mastheadOf, paragraphLine, recordTitle, setextUnderline } from './slide-title.mjs';

const { frontMatterScalar } = frontMatterKey;
const { splitPaneMarkdown, mayHavePanes } = paneSpec;

/**
 * @typedef {{ text: string, from: 'front-matter' }
 *   | { text: string, from: 'heading', raw: string, start: number, end: number }
 *   | { text: string, from: 'record', start: number, end: number }} DeckTitle
 */

/** Where each line of `text` starts, in `text`'s own chars (a `\r\n` line keeps its `\r` inside the line). */
function lineStarts(text) {
  const out = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) out.push(i + 1);
  return out;
}

/** A line without its trailing `\r`. */
const bare = (/** @type {string} */ line) => (line.endsWith('\r') ? line.slice(0, -1) : line);

/**
 * The span of slide 1's first heading's raw text, within `lines` (slide 1's masthead, comments and fences blanked):
 * for ATX, the text between the `#` run and any closing run; for setext, the paragraph above the underline.
 * @param {string[]} raw  the masthead's raw lines
 * @returns {{ first: number, last: number, from: number, to: number } | null}  line range, and char range within it
 */
function headingSpan(raw) {
  const lines = blankCommentsAndFences(raw.map(bare).join('\n'));
  let para = -1;
  for (let i = 0; i < lines.length; i++) {
    const h = atxHeading(lines[i]);
    if (h !== null) {
      const line = bare(raw[i]);
      const from = h ? line.indexOf(h, line.indexOf('#') + 1) : line.length;
      return { first: i, last: i, from, to: from + h.length };
    }
    if (para >= 0 && setextUnderline(lines[i])) {
      const head = bare(raw[para]);
      return { first: para, last: i - 1, from: head.length - head.trimStart().length, to: bare(raw[i - 1]).trimEnd().length };
    }
    if (paragraphLine(lines[i])) {
      if (para < 0) para = i;
    } else para = -1;
  }
  return null;
}

/**
 * The front matter's `title:` as the engine reads a key (the LAST column-0 line wins; an indented line is a block
 * scalar's body, never the key), its value unquoted; a double-quoted value also loses the escapes the Studio's writer
 * adds (docs/src/lib/front-matter.ts `frontMatterValue`: `\\` and `\"`). '' when absent or blank.
 * @param {string} fm  the front-matter block, fences included
 */
function frontMatterTitle(fm) {
  let raw = null;
  for (const line of fm.split('\n')) {
    const m = /^title[ \t]*:(.*)$/.exec(bare(line));
    if (m) raw = m[1];
  }
  if (raw === null) return '';
  const q = /^[ \t]*"((?:[^"\\]|\\.)*)"[ \t]*(?:#.*)?$/.exec(raw);
  return (q ? q[1].replace(/\\(["\\])/g, '$1') : frontMatterScalar(raw)).trim();
}

/**
 * The deck's title by the one rule, or null when it has none (the caller falls back, e.g. to a stored label).
 * @param {string} source  the whole deck
 * @returns {DeckTitle | null}
 */
export function deckTitle(source) {
  const src = String(source ?? '');
  const fm = frontMatterBlockOf(src);
  const v = fm ? frontMatterTitle(fm) : '';
  if (v) return { text: v, from: 'front-matter' };
  const body = src.slice(fm.length);
  const { lines: cuts, leadingEmpty } = slideBoundaries(body);
  const first = leadingEmpty ? cuts[0] + 1 : 0;
  const last = (leadingEmpty ? cuts[1] : cuts[0]) ?? Number.POSITIVE_INFINITY;
  const starts = lineStarts(body);
  const raw = body.split('\n').slice(first, last);
  const chunk = raw.map(bare).join('\n');
  const split = mayHavePanes(chunk) ? splitPaneMarkdown(chunk, null) : null;
  const masthead = split ? raw.slice(0, split.panes[0].line) : raw;
  const span = headingSpan(masthead);
  if (span) {
    const start = fm.length + starts[first + span.first] + span.from;
    const end = fm.length + starts[first + span.last] + span.to;
    const rawText = src.slice(start, end);
    const text = clean(rawText.replace(/\r?\n[ \t]*/g, ' '));
    if (text) return { text, from: 'heading', raw: rawText, start, end };
  }
  // A record title: its span is the whole record comment, which the record writer rewrites
  // (docs/src/components/studio/slide-title-edit.mjs `setTitleField`).
  const head = mastheadOf(chunk, split);
  for (const c of commentsOf(head)) {
    const rec = recordTitle(c);
    if (!rec) continue;
    const at = head.indexOf(c);
    const line = head.slice(0, at).split('\n').length - 1;
    const start = fm.length + starts[first + line] + (at - head.lastIndexOf('\n', at - 1) - 1);
    return { text: rec, from: 'record', start, end: start + c.length };
  }
  return null;
}
