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

import paneSpec from './pane-spec.js';
import { frontMatterBlockOf, slideBoundaries } from './slide-boundaries.mjs';
import { blankCommentsAndFences, clean, commentsOf, headingAt, mastheadOf, recordTitle } from './slide-title.mjs';

const { splitPaneMarkdown, mayHavePanes } = paneSpec;

/**
 * @typedef {{ text: string, from: 'front-matter' }
 *   | { text: string, from: 'heading', raw: string, start: number, end: number, setext: { level: 1 | 2, end: number } | null }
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
 * The span of slide 1's first heading's raw text within `raw` (slide 1's masthead lines): for ATX, the text between the
 * `#` run and any closing run; for setext, the paragraph above the underline, up to its last visible character (an
 * inline comment after the text stays outside). Comments and fences are blanked first, as `headingAt` reads them.
 * @param {string[]} raw  the masthead's raw lines
 * @returns {{ first: number, last: number, from: number, to: number, underline: number | null } | null}
 */
function headingSpan(raw) {
  const lines = blankCommentsAndFences(raw.map(bare).join('\n'));
  const h = headingAt(lines);
  if (!h) return null;
  if (h.atx !== null) {
    const line = lines[h.first];
    const from = h.atx ? line.indexOf(h.atx, line.indexOf('#') + 1) : line.length;
    return { first: h.first, last: h.first, from, to: from + h.atx.length, underline: null };
  }
  const head = lines[h.first];
  return { first: h.first, last: h.last, from: head.length - head.trimStart().length, to: lines[h.last].trimEnd().length, underline: h.underline };
}

/**
 * The front matter's `title:` as the engine reads a key (the LAST column-0 line wins; an indented line is a block
 * scalar's body, never the key), its value unquoted: a double-quoted value loses the escapes the Studio's writer adds
 * (docs/src/lib/front-matter.ts `frontMatterValue`: `\\` and `\"`), a single-quoted one YAML's doubled quote, and a block
 * scalar (`>` or `|`) is its lines joined as one. '' when absent or blank.
 * @param {string} fm  the front-matter block, fences included
 */
function frontMatterTitle(fm) {
  const lines = fm.split('\n').map(bare);
  let at = -1;
  for (let i = 0; i < lines.length; i++) if (/^title[ \t]*:/.test(lines[i])) at = i;
  if (at < 0) return '';
  const raw = lines[at].slice(lines[at].indexOf(':') + 1);
  // A block scalar (`title: >` or `title: |`): its indented lines, joined as one line (a title is one line).
  if (/^[ \t]*[>|][+-]?[ \t]*(?:#.*)?$/.test(raw)) {
    const body = [];
    for (let i = at + 1; i < lines.length && (/^[ \t]/.test(lines[i]) || !lines[i].trim()); i++) body.push(lines[i].trim());
    return body.filter(Boolean).join(' ');
  }
  const dq = /^[ \t]*"((?:[^"\\]|\\.)*)"[ \t]*(?:#.*)?$/.exec(raw);
  if (dq) return dq[1].replace(/\\(["\\])/g, '$1').trim();
  // A single-quoted value: YAML's one escape is a doubled quote.
  const sq = /^[ \t]*'((?:[^']|'')*)'[ \t]*(?:#.*)?$/.exec(raw);
  if (sq) return sq[1].replace(/''/g, "'").trim();
  // A plain scalar: a ` #` starts a comment (YAML), the rest is the value.
  const hash = raw.search(/[ \t]#/);
  return (hash < 0 ? raw : raw.slice(0, hash)).trim();
}

/**
 * The deck's title by the one rule, or null when it has none (the caller falls back, e.g. to a stored label).
 * @param {string} source  the whole deck
 * @returns {DeckTitle | null}
 */
export function deckTitle(source) {
  const text = String(source ?? '');
  // A byte-order mark is not the deck's first character: read past it, and give spans in the source's own chars.
  if (text.charCodeAt(0) !== 0xfeff) return titleOf(text);
  const t = titleOf(text.slice(1));
  if (!t || !('start' in t)) return t;
  const shift = (/** @type {any} */ o) => ({ ...o, start: o.start + 1, end: o.end + 1 });
  return t.from === 'heading' ? { ...shift(t), setext: t.setext && { ...t.setext, end: t.setext.end + 1 } } : shift(t);
}

/** `deckTitle` on a source with no byte-order mark. @param {string} src @returns {DeckTitle | null} */
function titleOf(src) {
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
    // A setext heading also names its level and where its underline ends, so a writer can turn it into an ATX heading
    // when a new title would not read as paragraph text over the underline (`1. Intro` over `---` is a list and a break).
    const u = span.underline;
    const setext = u === null ? null : { level: /** @type {1|2} */ (masthead[u].trimStart()[0] === '=' ? 1 : 2), end: fm.length + starts[first + u] + bare(masthead[u]).length };
    if (text) return { text, from: 'heading', raw: rawText, start, end, setext };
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
