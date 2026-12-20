/**
 * lib/core/slide-title.mjs — A SLIDE'S TITLE AND ITS PANES' TITLES, read from the slide's text alone
 * (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4). A slide's title is its first heading above its
 * panes (any level), else its record's `title`; a pane's heading is its `###`, else its marker record's `title`. A record
 * title is never drawn.
 *
 * Two readers share it: the `title-missing` rule (lib/authoring/slide-titles.js, through the lint core) and the outline
 * Lente's Lattice adapter builds (lib/core/lente-host.mjs `rules.outline`), so the lint and the outline cannot disagree
 * about which slide has a title (HARD RULE #1). Pure, fs-free and lint-safe: it reads records with the record grammar
 * (lib/core/meta-door.mjs), never lib/core/meta-edit.mjs, which reaches the engine's boundary parser that the browser
 * lint core must not share (tools/build-playground.js `assertLintParserIsolated`). Scans are indexOf or anchored, so they
 * stay linear on any line (HARD RULE #32).
 *
 * TWO FORMS PER TITLE (engineering/decisions/2026-12-20-title-text-and-runs.md). `text` (`clean`, `headingText`,
 * `slideTitles().title`) is the plain words: the title's identity, which the lint, a lens, search, PDF bookmarks, the tab
 * and aria labels read. `runs` (`headingRuns`, `slideTitles().runs`) is the same words in pieces with their marks (em, s,
 * code, u, sup, sub, mark; bold dropped), for display only. Both come from one scan of the title's raw source
 * (lib/core/title-runs.mjs), and `text` is the runs joined, so they cannot disagree. A surface draws runs as text nodes
 * inside a fixed mark-to-element map, never as HTML, so runs are not a sanitizer sink (HARD RULE #22).
 */

import { readDirectiveComment } from './comment-directive.mjs';
import { isRecordOpener } from './meta-door.mjs';
import paneSpec from './pane-spec.js';
import { titleRuns, titleText } from './title-runs.mjs';

const { splitPaneMarkdown, mayHavePanes } = paneSpec;

/** The slide's masthead: its text above the first pane, where the slide's own record lives. */
export function mastheadOf(chunk, split) {
  return split ? chunk.split('\n').slice(0, split.panes[0].line).join('\n') : chunk;
}

/** The record or marker comment that opens pane `p` (its lines), or null for a pane a `###` started. */
export function paneMarker(chunkLines, p) {
  if (p.heading) return null;
  const text = chunkLines.slice(p.line).join('\n');
  const open = text.indexOf('<!--');
  if (open !== 0 && text.slice(0, open).trim()) return null;
  const close = text.indexOf('-->', open);
  if (open < 0 || close < 0) return null;
  const comment = text.slice(open, close + 3);
  return { comment, lines: comment.split('\n').length };
}


/** `text` with every HTML comment and fenced code block blanked line for line, so line numbers hold. */
export function blankCommentsAndFences(text) {
  const lines = String(text || '').split('\n');
  let fence = null;
  let comment = false;
  return lines.map((raw) => {
    if (fence) {
      const close = raw.trim().match(/^(`{3,}|~{3,})\s*$/);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      return '';
    }
    let line = raw;
    let out = '';
    for (;;) {
      if (comment) {
        const end = line.indexOf('-->');
        if (end < 0) return out;
        comment = false;
        line = line.slice(end + 3);
        continue;
      }
      const start = line.indexOf('<!--');
      if (start < 0) {
        out += line;
        break;
      }
      out += line.slice(0, start);
      comment = true;
      line = line.slice(start + 4);
    }
    const open = !out.trim() ? null : out.match(/^ {0,3}(`{3,}|~{3,})/);
    if (open) {
      fence = open[1];
      return '';
    }
    return out;
  });
}

/** An ATX heading's text (`## Text ##` → `Text`, a bare `#` → ''), or null when `line` is not one. A plain scan, no
 *  pattern, so it stays linear on any line (HARD RULE #32). */
export function atxHeading(line) {
  let i = 0;
  while (i < 3 && line[i] === ' ') i++;
  let n = 0;
  while (line[i + n] === '#') n++;
  if (n < 1 || n > 6) return null;
  const rest = line.slice(i + n);
  if (rest && rest[0] !== ' ' && rest[0] !== '\t') return null;
  let text = rest.trim();
  // A closing run of `#` after a space is not part of the text.
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end--;
  if (end === 0) return '';
  if (end < text.length && (text[end - 1] === ' ' || text[end - 1] === '\t')) text = text.slice(0, end).trim();
  return text;
}

/** Whether `line` is a setext underline (`===` or `---`, up to three spaces in, nothing else on the line). */
export function setextUnderline(line) {
  let i = 0;
  while (i < 3 && line[i] === ' ') i++;
  const c = line[i];
  if (c !== '=' && c !== '-') return false;
  let j = i;
  while (line[j] === c) j++;
  return !line.slice(j).trim();
}

/** Block tags whose HTML block may interrupt a paragraph (CommonMark §4.6, kinds 1 to 6); any other tag may not. */
const BLOCK_TAGS = new Set(
  'address article aside base basefont blockquote body caption center col colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option p param pre script section source style summary table tbody td textarea tfoot th thead title tr track ul'.split(' '),
);

/** The block a non-blank line starts, as CommonMark reads it: 'quote', 'list' (a bullet, or an ordered item; `one`
 *  when it starts at 1, the only kind that may interrupt a paragraph), 'html' (`block` when its tag may interrupt a
 *  paragraph), 'code' (indented four or more), 'break' (a thematic break) or null for paragraph text. */
function blockStart(line) {
  const s = line.trimStart();
  if (line.length - s.length > 3) return { kind: 'code' };
  if (s[0] === '>') return { kind: 'quote' };
  const bullet = /^[-*+](?:[ \t]|$)/.test(s);
  const ordered = /^(\d{1,9})[.)](?:[ \t]|$)/.exec(s);
  if (/^(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|(?:-[ \t]*){3,})$/.test(s)) return { kind: 'break' };
  if (bullet || ordered) return { kind: 'list', one: bullet || ordered[1] === '1', empty: !s.slice(bullet ? 1 : ordered[0].length).trim() };
  const tag = /^<\/?([A-Za-z][A-Za-z0-9-]*)/.exec(s);
  if (tag) return { kind: 'html', block: BLOCK_TAGS.has(tag[1].toLowerCase()) };
  return null;
}

/** Whether `line`, written where a paragraph would start, reads as paragraph text: not blank, not a heading, quote,
 *  list item, HTML block, thematic break or indented code. A title that is not would change the block it is written
 *  into (Rename writes such a title as an ATX heading). */
export function paragraphLine(line) {
  return !!line.trim() && atxHeading(line) === null && blockStart(line) === null;
}

/**
 * Where the first heading in `lines` (comments and fences already blanked) sits, as the engine reads it, or null: an
 * ATX heading's line, or a setext heading's paragraph lines and its underline. A paragraph runs until a blank line or
 * a block that may interrupt it (an ATX heading, a quote, a bullet or a `1.` item, a block-tag HTML block, a break);
 * a quote, list, HTML block or indented code runs until a blank line, so a lazy line inside one is never a title.
 * @param {string[]} lines
 * @returns {{ first: number, last: number, atx: string | null, underline: number | null } | null}
 */
export function headingAt(lines) {
  let state = 'none';
  let para = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const atx = line.trim() && line.length - line.trimStart().length <= 3 ? atxHeading(line) : null;
    if (atx !== null) return { first: i, last: i, atx, underline: null };
    if (state === 'para' && setextUnderline(line)) return { first: para, last: i - 1, atx: null, underline: i };
    const next = nextState(state, line);
    if (next === 'para' && state !== 'para') para = i;
    state = next;
  }
  return null;
}

/** The block state after `line`, from `state` ('none', 'para' or 'block'): a blank line ends any block; a paragraph
 *  runs on until a block that may interrupt it; a quote, list, HTML block or indented code runs until a blank line. */
function nextState(state, line) {
  if (!line.trim()) return 'none';
  if (state === 'block') return 'block';
  const b = blockStart(line);
  if (state === 'para') return b && interrupts(b) ? afterBlock(b) : 'para';
  return b ? afterBlock(b) : 'para';
}

/** Whether block `b` may interrupt a paragraph (CommonMark): not indented code, a list item only when it is a bullet
 *  or starts at 1 and has text, an HTML block only for a block tag. */
const interrupts = (b) => b.kind !== 'code' && (b.kind !== 'list' || (b.one && !b.empty)) && (b.kind !== 'html' || b.block);

/** A thematic break ends at its own line; any other block runs until a blank line. */
const afterBlock = (b) => (b.kind === 'break' ? 'none' : 'block');

/** The first heading's raw inline text in `text`, ATX or setext, comments and fences skipped; '' for a bare `#`, or
 *  null when there is none. A setext heading is the paragraph right above its underline, as the engine reads it: a
 *  `---` under a blank line is a break, never an underline. */
export function headingSource(text) {
  const lines = blankCommentsAndFences(text);
  const h = headingAt(lines);
  if (!h) return null;
  return h.atx ?? lines.slice(h.first, h.last + 1).map((l) => l.trim()).join(' ');
}

/** The first heading's text in `text` (ATX or setext, markup removed), '' for a bare `#`, or null when there is none. */
export function headingText(text) {
  const h = headingSource(text);
  return h === null ? null : clean(h);
}

/** The first heading's runs in `text`, for display (lib/core/title-runs.mjs), or null when there is none. */
export function headingRuns(text) {
  const h = headingSource(text);
  return h === null ? null : titleRuns(h);
}


/** Markup removed: a title's plain text, its identity (lib/core/title-runs.mjs, the runs joined). */
export const clean = titleText;

/** The whole comments of `text` that sit outside a code fence, in order. */
export function commentsOf(text) {
  const out = [];
  let fence = null;
  let open = null;
  for (const raw of String(text || '').split('\n')) {
    if (open !== null) {
      open += `\n${raw}`;
      if (raw.includes('-->')) {
        out.push(open.slice(0, open.lastIndexOf('-->') + 3));
        open = null;
      }
      continue;
    }
    if (fence) {
      const close = raw.trim().match(/^(`{3,}|~{3,})\s*$/);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      continue;
    }
    const f = raw.match(/^ {0,3}(`{3,}|~{3,})/);
    if (f) {
      fence = f[1];
      continue;
    }
    for (let at = raw.indexOf('<!--'); at >= 0; at = raw.indexOf('<!--', at + 4)) {
      const end = raw.indexOf('-->', at + 4);
      if (end < 0) {
        open = raw.slice(at);
        break;
      }
      out.push(raw.slice(at, end + 3));
    }
  }
  return out;
}

/** A record field's value in `text` when one holds a non-empty value (the last record wins, as every repeated field does). */
const recordField = (text, key) => {
  const known = new Set([key]);
  let value = null;
  for (const c of commentsOf(text)) {
    if (!isRecordOpener(c.slice(4, -3))) continue;
    const e = readDirectiveComment(c, { known });
    if (e) value = String(e.value ?? '').trim() ? String(e.value).trim() : null;
  }
  return value;
};

/** A record's `title` in `text`, markup removed, or null. */
export const recordTitle = (text) => {
  const v = recordField(text, 'title');
  return v === null ? null : clean(v);
};

/** The raw source of a title: the first heading's when it has words, else the record's `title`, else null. */
function titleSource(text) {
  const h = headingSource(text);
  if (h !== null && clean(h)) return h;
  return recordField(text, 'title');
}

/** Whether the slide record in `text` puts the slide in a lens (`lens=…`, lib/core/lens-carrier.mjs): a lens addresses
 *  the slide by its title, so its title must be one a person confirmed (design/editorial.md §One title per slide). */
export const inLens = (text) => recordField(text, 'lens') !== null;

/**
 * One slide's title and its panes' titles, each null when it has none: `title` and `panes` are the plain text (the
 * identity: the lint, a lens, the facts), `runs` and `paneRuns` the same words with their marks, for display
 * (engineering/decisions/2026-12-20-title-text-and-runs.md). Both come from one read of each title's source.
 * @param {string} chunk  the slide's text
 * @param {object | null} [specs]  the pane specs (lib/core/pane-spec.js); null reads the built-in ones
 * @returns {{ title: string | null, panes: (string | null)[], runs: readonly import('./title-runs.mjs').TitleRun[] | null, paneRuns: (readonly import('./title-runs.mjs').TitleRun[] | null)[] }}
 */
export function slideTitles(chunk, specs = null) {
  const text = String(chunk ?? '');
  const split = mayHavePanes(text) ? splitPaneMarkdown(text, specs) : null;
  // A slide's title is its OWN heading, above its panes: a pane's `###` is that pane's heading, never the slide's title
  // (design/editorial.md §One title per slide, one heading per pane).
  const src = titleSource(mastheadOf(text, split));
  const title = src === null ? null : clean(src);
  const runs = src === null ? null : titleRuns(src);
  if (!split) return { title, panes: [], runs, paneRuns: [] };
  const lines = text.split('\n');
  const sources = split.panes.map((p) => paneTitleSource(lines, p));
  return {
    title,
    panes: sources.map((s) => (s === null ? null : clean(s))),
    runs,
    paneRuns: sources.map((s) => (s === null ? null : titleRuns(s))),
  };
}

/**
 * The source of pane `k` of a slide, as a lens composes it into a slide of its own (the Lente note §3.4): its marker
 * record, when it has one, then its body as the engine's own pane split reads it (lib/core/pane-spec.js). Null when the
 * slide has no pane `k`.
 * @param {string} chunk  the slide's text
 * @param {number} k
 * @returns {string | null}
 */
export function paneSource(chunk, k) {
  const text = String(chunk ?? '');
  const split = mayHavePanes(text) ? splitPaneMarkdown(text, null) : null;
  const p = split?.panes[k];
  if (!p) return null;
  const marker = paneMarker(text.split('\n'), p);
  return `${marker ? `${marker.comment}\n\n` : ''}${p.markdown.replace(/^\n+/, '').trimEnd()}\n`;
}

/** A pane's title source: its `###` when it has words, else its marker record's `title`, else null. */
function paneTitleSource(chunkLines, p) {
  const marker = paneMarker(chunkLines, p);
  const head = p.title != null ? headingSource(chunkLines[p.title]) : null;
  if (head !== null && clean(head)) return head;
  return marker ? recordField(marker.comment, 'title') : null;
}

/** A pane's title: its `###`, else its marker record's `title`, else null. */
export function paneTitle(chunkLines, p) {
  const s = paneTitleSource(chunkLines, p);
  return s === null ? null : clean(s);
}
