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
 */

import { readDirectiveComment } from './comment-directive.mjs';
import { isRecordOpener } from './meta-door.mjs';
import paneSpec from './pane-spec.js';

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

/** `s` with every `[words](url)` reduced to its words, and every `![alt](url)` to its alt text: indexOf, no pattern. */
export function unlink(s) {
  let out = '';
  let at = 0;
  for (;;) {
    const open = s.indexOf('[', at);
    if (open < 0) break;
    const close = s.indexOf('](', open + 1);
    const nested = s.indexOf('[', open + 1);
    if (close < 0) break;
    if (nested >= 0 && nested < close) {
      out += s.slice(at, nested);
      at = nested;
      continue;
    }
    const end = s.indexOf(')', close + 2);
    if (end < 0) break;
    const bang = open > 0 && s[open - 1] === '!';
    out += s.slice(at, bang ? open - 1 : open) + s.slice(open + 1, close);
    at = end + 1;
  }
  return out + s.slice(at);
}

/** `s` with every `<…>` tag replaced by a space: indexOf, no pattern. */
export function untag(s) {
  let out = '';
  let at = 0;
  for (let open = s.indexOf('<'); open >= 0; open = s.indexOf('<', at)) {
    const close = s.indexOf('>', open + 1);
    if (close < 0) break;
    out += `${s.slice(at, open)} `;
    at = close + 1;
  }
  return out + s.slice(at);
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

/** Whether `line` can carry a paragraph's text: not blank, not a heading, quote, list item, table row, fence or tag. */
export function paragraphLine(line) {
  const s = line.trimStart();
  if (!s || line.length - s.length > 3) return false;
  if (atxHeading(line) !== null || setextUnderline(line)) return false;
  return !/^(?:[>|<]|[-*+][ \t]|\d{1,9}[.)][ \t])/.test(s);
}

/** The first heading's raw inline text in `text`, ATX or setext, comments and fences skipped; '' for a bare `#`, or
 *  null when there is none. A setext heading is the paragraph right above its underline, as the engine reads it: a
 *  `---` under a blank line is a break, never an underline. */
export function headingSource(text) {
  const lines = blankCommentsAndFences(text);
  let para = -1;
  for (let i = 0; i < lines.length; i++) {
    const h = atxHeading(lines[i]);
    if (h !== null) return h;
    if (para >= 0 && setextUnderline(lines[i])) return lines.slice(para, i).map((l) => l.trim()).join(' ');
    if (paragraphLine(lines[i])) {
      if (para < 0) para = i;
    } else para = -1;
  }
  return null;
}

/** The first heading's text in `text` (ATX or setext, markup removed), '' for a bare `#`, or null when there is none. */
export function headingText(text) {
  const h = headingSource(text);
  return h === null ? null : clean(h);
}


/** Markup removed: images to their alt text, links to their words, code spans to their text, emphasis, tags and table pipes gone. */
export function clean(s) {
  return untag(unlink(String(s || '')))
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/(\*\*|__|\*|~~)/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, '$1')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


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

/** Whether the slide record in `text` puts the slide in a lens (`lens=…`, lib/core/lens-carrier.mjs): a lens addresses
 *  the slide by its title, so its title must be one a person confirmed (design/editorial.md §One title per slide). */
export const inLens = (text) => recordField(text, 'lens') !== null;

/**
 * One slide's title and its panes' titles, each null when it has none.
 * @param {string} chunk  the slide's text
 * @param {object | null} [specs]  the pane specs (lib/core/pane-spec.js); null reads the built-in ones
 * @returns {{ title: string | null, panes: (string | null)[] }}
 */
export function slideTitles(chunk, specs = null) {
  const text = String(chunk ?? '');
  const split = mayHavePanes(text) ? splitPaneMarkdown(text, specs) : null;
  // A slide's title is its OWN heading, above its panes: a pane's `###` is that pane's heading, never the slide's title
  // (design/editorial.md §One title per slide, one heading per pane).
  const masthead = mastheadOf(text, split);
  const title = headingText(masthead) || recordTitle(masthead);
  if (!split) return { title, panes: [] };
  const lines = text.split('\n');
  return { title, panes: split.panes.map((p) => paneTitle(lines, p)) };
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

/** A pane's title: its `###`, else its marker record's `title`, else null. */
export function paneTitle(chunkLines, p) {
  const marker = paneMarker(chunkLines, p);
  const head = p.title != null ? headingText(chunkLines[p.title]) : null;
  return head || (marker ? recordTitle(marker.comment) : null);
}
