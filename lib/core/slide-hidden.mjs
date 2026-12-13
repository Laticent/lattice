/**
 * lib/core/slide-hidden.mjs
 *
 * IS ONE WRITTEN SLIDE HIDDEN, as the engine decides (`data-lattice-hidden`, engineering/decisions/2026-11-06-hidden-slides.md)?
 * The shared boundary parser's TOP-LEVEL comment blocks (a hide shown in a fence, a list item or a quote does not hide),
 * each read as the engine reads authored text since the record cut (record note §15): one whole record per block, so
 * a `<!-- @meta{hide} -->` record hides and an old `<!-- hide -->` or `<!-- _hide: true -->` comment, which the door
 * blanks, does not. The value is the one rule (./hide-directive.mjs `hideValue`); the last hide on the slide wins.
 * (Until 2026-12-12 this read the old comment form too, so the Studio's strip, Present and the narration called a slide
 * hidden that the PDF rendered.) One function for every reader of a slide's text: the diagnostics' slice equivalence
 * (`slideSourceHidden`) and the Studio's writer (docs/src/lib/lente-write.mjs). Lente's Lattice adapter
 * (lib/core/lente-host.mjs) reads the same record rule through its memoized slide settings, which its outline shares.
 */

import { boundaryParser } from './boundary-parser.mjs';
import { hideOfComment } from './hide-directive.mjs';
import { isRecordOpener } from './meta-door.mjs';

/**
 * True when one top-level comment block is ONE whole record, the only shape the engine expands (lib/engine/slides.js
 * `WHOLE_RECORD`): it opens with `<!--`, closes with its only `-->`, and its body opens a record. Two comments on one
 * line apply nothing. Shared with lib/core/lente-host.mjs `settingsFrom`, so the Studio's writer, the diagnostics and
 * the Doc read a slide's settings by one rule.
 * @param {string} block a top-level html_block's content
 */
export function isWholeRecordComment(block) {
  const c = String(block).trim();
  return c.startsWith('<!--') && c.endsWith('-->') && c.indexOf('-->', 4) === c.length - 3 && isRecordOpener(c.slice(4, -3));
}

/**
 * @param {string} text one written slide's markdown
 * @returns {boolean}
 */
export function slideHidden(text) {
  const t = String(text ?? '');
  if (!/hide/.test(t)) return false;
  let state = null;
  for (const tok of /** @type {{ type: string, level: number, content: string }[]} */ (boundaryParser.parse(t, {}))) {
    if (tok.type !== 'html_block' || tok.level || !isWholeRecordComment(tok.content)) continue;
    state = hideOfComment(String(tok.content).trim()) ?? state;
  }
  return state === 'on';
}
