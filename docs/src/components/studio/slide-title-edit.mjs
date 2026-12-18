/**
 * docs/src/components/studio/slide-title-edit.mjs — THE ONE WRITER of a confirmed slide or pane title (engineering/decisions/
 * 2026-12-11-lente-deck-state-machine.md §3.4). The `title-missing` rule (lib/authoring/slide-titles.js) finds an untitled
 * slide or pane and offers a guess; a person confirms it, and this writes it:
 *   · `applyTitle(source, finding, title, { specs })` — `title=` into the slide's record (its masthead, never a pane's
 *     record) or the pane's marker record. Null when the title is empty or the finding no longer matches the text (an
 *     edit moved it), so a stale field never writes into the wrong slide.
 *   · `setTitleField(comment, title)` — one whole comment with its `title` set: a record edited in place, its other
 *     fields kept as written; '' for none gives a new record.
 *
 * A module of its own, and not in the lint core, because only a person pressing Done needs it: the Studio imports it on
 * that press (the source editor's card, Compose's title row), so the lint core every Studio open loads is about 1 KB
 * gzipped lighter (#4071). Built on the record grammar (lib/core/meta-door.mjs), never lib/core/meta-edit.mjs, which
 * reaches the engine's boundary parser.
 */

import { noCommentEnd } from '../../../../lib/core/meta-comment.mjs';
import { encodeCommentText, isRecordOpener, recordParts } from '../../../../lib/core/meta-door.mjs';
import { recordValue } from '../../../../lib/core/meta-internal.mjs';
import paneSpec from '../../../../lib/core/pane-spec.js';
import { chunkBoundaryLines, fmChunks, splitTopLevel } from '../../../../lib/core/slide-boundaries.mjs';
import { commentsOf, mastheadOf, paneMarker } from '../../../../lib/core/slide-title.mjs';

const { splitPaneMarkdown, mayHavePanes } = paneSpec;

/** One line of plain text: a title never holds a line break, and never ends the comment that carries it. */
const oneLine = (title) => noCommentEnd(String(title ?? '').replace(/\s+/g, ' ').trim());

/**
 * A record comment's parts with its `title` taken out: `{ parts, items, had }`, or null for a comment that is not a record
 * that reads. `rebuild` writes the comment back from them, closing it as it was closed.
 */
function withoutTitle(text) {
  if (!text.startsWith('<!--') || !text.endsWith('-->')) return null;
  const parts = recordParts(text.slice(4, -3));
  if (!parts) return null;
  const items = parts.items.filter((it) => it.name !== 'title').map((it) => it.text);
  return { parts, items, had: items.length !== parts.items.length };
}
const rebuild = ({ parts, items }) => {
  const close = /\s$/.test(parts.tail) || parts.tail.includes('\n') ? '' : ' ';
  return `<!--${encodeCommentText(`${parts.lead}{${items.join(', ')}}${parts.tail}`)}${close}-->`;
};

/**
 * One whole comment with its record's `title` taken out, other fields kept as written; '' when the record holds nothing
 * else (so the comment goes). Null for a comment that is not a record that reads.
 * @param {string} comment  `<!-- … -->`
 * @returns {string | null}
 */
export function clearTitleField(comment) {
  const text = String(comment ?? '').trim();
  const rec = withoutTitle(text);
  if (!rec) return null;
  if (!rec.had) return text;
  if (!rec.items.length && /^\s*@meta\s*$/.test(rec.parts.lead)) return '';
  return rebuild(rec);
}

/**
 * One whole comment with its record's `title` set to `title`: a record is edited in place (its other fields kept as
 * written, an earlier `title` replaced); '' gives a new record. Null for a comment that is not a record that reads.
 * @param {string} comment  `<!-- … -->`, or '' for none
 * @param {string} title
 * @returns {string | null}
 */
export function setTitleField(comment, title) {
  const value = oneLine(title);
  if (!value) return null;
  const text = String(comment ?? '').trim();
  if (!text) return `<!-- @meta{title=${recordValue(value)}} -->`;
  const rec = withoutTitle(text);
  if (!rec) return null;
  rec.items.push(`title=${recordValue(value)}`);
  return rebuild(rec);
}

/**
 * A slide's directives with its record's title set to `title`, or taken out for '' (a record left empty goes too). Null
 * when nothing would change or the record does not read.
 * @param {string[]} directives
 * @param {string} title
 * @returns {string[] | null}
 */
export function retitleDirectives(directives, title) {
  const next = [...directives];
  const at = next.findIndex((d) => /^\s*<!--\s*(?:@meta)?\{/.test(d));
  const value = oneLine(title);
  const written = value ? setTitleField(at >= 0 ? next[at] : '', value) : at >= 0 ? clearTitleField(next[at]) : null;
  if (written === null || (at >= 0 && written === next[at])) return null;
  if (at < 0) next.unshift(written);
  else if (written === '') next.splice(at, 1);
  else next[at] = written;
  return next;
}

/** The [from, end) line range of chunk `idx` in `lines`, by the same boundaries `splitTopLevel` uses. */
function chunkRange(lines, idx) {
  const seps = chunkBoundaryLines(lines.join('\n'));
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
export function applyTitle(source, finding, title, { specs = null } = {}) {
  const text = String(source || '');
  const value = oneLine(title);
  if (!value || !finding || !(finding.slide >= 1)) return null;
  const fm = fmChunks(text);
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
