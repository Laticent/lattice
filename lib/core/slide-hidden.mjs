/**
 * lib/core/slide-hidden.mjs
 *
 * IS ONE WRITTEN SLIDE HIDDEN, as the engine decides (`data-lattice-hidden`, engineering/decisions/2026-11-06-hidden-slides.md)?
 * The shared boundary parser's TOP-LEVEL comment blocks (a hide shown in a fence, a list item or a quote does not hide),
 * each read as the engine reads authored text since the record cut (record note §15): through `readSettingEntries`, so
 * a `<!-- @meta{hide} -->` record hides and an old `<!-- hide -->` or `<!-- _hide: true -->` comment, which the door
 * blanks, does not. The value is the one rule (./hide-directive.mjs `hideValue`); the last hide on the slide wins.
 * (Until 2026-12-12 this read the old comment form too, so the Studio's strip, Present and the narration called a slide
 * hidden that the PDF rendered.) One function for every reader of a slide's text: the diagnostics' slice equivalence
 * (`slideSourceHidden`) and the Studio's writer (docs/src/lib/lente-write.mjs). Lente's Lattice adapter
 * (lib/core/lente-host.mjs) reads the same record rule through its memoized slide settings, which its outline shares.
 */

import { boundaryParser } from './boundary-parser.mjs';
import { readSettingEntries } from './comment-directive.mjs';
import { hideValue } from './hide-directive.mjs';

const HIDE_ONLY = { known: new Set(['hide']), flags: new Set(['hide']) };

/**
 * @param {string} text one written slide's markdown
 * @returns {boolean}
 */
export function slideHidden(text) {
  const t = String(text ?? '');
  if (!/hide/.test(t)) return false;
  let state = null;
  for (const tok of /** @type {{ type: string, level: number, content: string }[]} */ (boundaryParser.parse(t, {}))) {
    if (tok.type !== 'html_block' || tok.level) continue;
    for (const e of readSettingEntries(tok.content, HIDE_ONLY)) if (e.key === 'hide') state = hideValue(e.value) ?? state;
  }
  return state === 'on';
}
