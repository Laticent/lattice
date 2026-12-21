/**
 * docs/src/lib/lente-write.mjs
 *
 * THE LATTICE WRITER FOR LENTE'S `applyOps` (engineering/decisions/2026-11-28-slide-spine-on-segno.md §5; the state
 * machine note §2.2, §8.1). Lente plans a changeset over slide ids and checks the result; this file is the text side:
 * it lays a deck's written slides out again, one primitive at a time (insert, copy, remove, move, replace), and says
 * whether a slide is hidden and how to hide or show it, and `applyDeck` hands it to Lente per call.
 *
 * WHERE IT LIVES. Beside its one user, the Studio (its palette and strip, ../components/studio/deck-apply.ts, and the
 * one editor write in deck-ops.ts), as tools/structure.js asks of a file with one consumer. It moves to lib/core with
 * the second: the use-case layer's `edit_slides`, when E3 routes the chat's edits through `applyOps` (spine §8, §10
 * step 4), so the CLI and the Studio then share it (HARD RULE #1). It is not part of the adapter in
 * lib/core/lente-host.mjs, which every editor loads at startup: a host loads the writer when it first writes.
 *
 * THE SLOTS. The text side is ./deck-slots.mjs `deckEdit` (touch only what you change; a body keeps its first line's
 * indent). Lente re-reads the result and refuses a changeset whose slides do not read back as written, so a slip there
 * is a refusal, never a deck with a merged or split slide.
 */

import { applyOps } from '@laticent/lente/apply';
import { boundaryParser } from '../../../lib/core/boundary-parser.mjs';
import { hideOfComment } from '../../../lib/core/hide-directive.mjs';
import { setCommentField } from '../../../lib/core/meta-edit.mjs';
import { slideHidden } from '../../../lib/core/slide-hidden.mjs';
import { bodyOf, deckEdit } from './deck-slots.mjs';

export { slideHidden };

// ── Hidden slides (engineering/decisions/2026-11-06-hidden-slides.md) ─────────────────────────────────────────────────

// Both directions first remove every line that IS a hide directive, found the way the engine finds one: the shared
// boundary parser's TOP-LEVEL comment blocks that are only a comment, read by the one reader as on or off. So a note
// such as `<!-- hide: if short on time -->`, a sample in code, and a comment in a list item, a blockquote or an HTML
// block all survive both. A removed line takes one adjacent blank line with it, so Hide then Show gives the slide back
// byte for byte. Hiding then writes the record, `<!-- @meta{hide} -->`, as the slide's first line (the one spelling
// Lattice writes, record note §15); since every other hide line is gone, no older `_hide: false` can outvote it. A hide
// written some other way that survives the removal is outvoted at the end: `<!-- @meta{hide} -->` to hide,
// `<!-- @meta{hide=false} -->` to show, the last hide on a slide winning.
/** @param {string} text */
function withoutHideLines(text) {
  if (!/hide/.test(text)) return text;
  const lines = text.split('\n');
  /** @type {[number, number][]} */
  const cut = [];
  /** @type {Map<number, string>} */
  const kept = new Map();
  for (const t of /** @type {{ type: string, level: number, map: [number, number] | null, content: string }[]} */ (boundaryParser.parse(text, {}))) {
    if (t.type !== 'html_block' || t.level || !t.map) continue;
    if (!/^\s*<!--[\s\S]*?-->\s*$/.test(t.content) || !hideOfComment(t.content.trim())) continue;
    // Two comments in one block (`<!-- @meta{hide} --><!-- @meta{class=divider} -->`) set nothing, as the engine reads
    // them (lib/core/slide-hidden.mjs `isWholeRecordComment`), so the block is the author's text and is left as written.
    if (t.content.trim().indexOf('-->') !== t.content.trim().length - 3) continue;
    // A record that sets more than `hide` (`<!-- @meta{hide, footer=Q3} -->`, which a drawer edit makes by joining the
    // record Hide wrote) loses only its `hide` field: its other settings are the slide's, not the hide's.
    const rest = setCommentField(t.content.trim(), 'hide', '');
    // A record left with nothing but `carry` sets nothing, so it goes too.
    if (rest && rest !== t.content.trim() && /^<!--\s*(?:\{|@meta\{)/.test(rest) && !/^<!--\s*(?:@meta)?\{\s*carry\s*\}\s*-->$/.test(rest)) kept.set(t.map[0], rest);
    cut.push(t.map);
  }
  /** @param {number} i */
  const blank = (i) => i < 0 || i >= lines.length || lines[i].trim() === '';
  for (const [a, b] of cut.reverse()) {
    const rest = kept.get(a);
    if (rest !== undefined) {
      lines.splice(a, b - a, ...rest.split('\n'));
      continue;
    }
    // Take one blank line along, but only one the slide does not need: a blank that is the only thing between two blocks
    // (the comment sat flush against text on its other side) stays, or the two would merge. So: the blank after, when
    // the line before the comment is blank or the slide's edge; else the blank before, when the line after is.
    const end = b < lines.length && blank(b) && blank(a - 1) ? b + 1 : b;
    const start = end === b && a > 0 && blank(a - 1) && blank(b) ? a - 1 : a;
    lines.splice(start, end - start);
  }
  return lines.join('\n');
}

/**
 * One written slide's markdown with its hide state set to `hidden`.
 * @param {string} content @param {boolean} hidden
 */
export function withHidden(content, hidden) {
  if (slideHidden(content) === hidden) return content;
  // A removed last line leaves its blank lines behind: trim them, as a slot holds its body.
  const removed = withoutHideLines(content).replace(/\s+$/, '');
  if (hidden) {
    const written = `<!-- @meta{hide} -->\n${removed}`;
    return slideHidden(written) ? written : `${removed}\n\n<!-- @meta{hide} -->`;
  }
  return slideHidden(removed) ? `${removed}\n\n<!-- @meta{hide=false} -->` : removed;
}

/** The writer Lente's `applyOps` runs a Lattice deck through. @type {import('@laticent/lente').DocWriter<any>} */
export const latticeDocWriter = /* @__PURE__ */ Object.freeze({
  edit: deckEdit,
  hidden: slideHidden,
  setHidden: (/** @type {string} */ text, /** @type {boolean} */ hidden) => withHidden(bodyOf(text), hidden),
});

/**
 * Apply `ops` to a Lattice deck's Doc (lib/core/lente-host.mjs `openDeck`) through this writer: Lente's `applyOps`, whole
 * or not at all, every id carried. The one entry every Lattice host writes through.
 * @template S
 * @param {import('@laticent/lente').Doc<S>} doc @param {readonly import('@laticent/lente').Op[]} ops
 * @param {{ base?: string, anchors?: readonly string[] }} [o]
 */
export function applyDeck(doc, ops, o = {}) {
  return applyOps(doc, ops, { ...o, writer: latticeDocWriter });
}
