/**
 * lib/core/prose-words.js
 *
 * THE ONE PROSE WORD COUNTER: how many words a slide puts in front of the room. The deck linter's density rule
 * (lib/authoring/review-core.js) and Lente's deck facts (lib/core/deck-facts.mjs, `slide.words`) read this one copy
 * (engineering/decisions/2026-12-12-lente-deck-facts.md §2.2). It moved here from the authoring layer, unchanged, so
 * lib/core can read it too.
 *
 * Pure, fs-free, linear.
 */

// A STRIP, not a resolve — this module never asks WHICH class, only "take the
// directive out of the prose". BOTH forms and every occurrence: a running global
// `<!-- class: … -->` used to survive the strip and count as words.
//
// A SCAN, NOT A REGEX (#1890). The regex this replaces, `/<!--\s*_?class:\s*[^>]*?\s*-->/g`, put
// three quantifiers that all accept whitespace side by side, so an unterminated `<!-- class:`
// followed by 4000 spaces backtracked for 24 s (cubic) and froze the Studio, including on a
// shared deck. Collapsing it to `[^>]*-->` fixes that input but is still quadratic: every
// unterminated `<!-- class:` rescans to the next `>`, so 20,000 of them in 240 KB took 5 s. This
// scan matches the same spans (a differential test pins it to the old regex) and finds each `>`
// once, so it is linear.
const CLASS_HEAD = /\s*_?class:/y;

/** `text` with every `<!-- class: … -->` and `<!-- _class: … -->` directive removed. */
function stripClassComments(text) {
  const s = String(text);
  let out = '';
  let from = 0; // start of the text not yet copied to `out`
  let gt = -1; // the next `>` at or after the cursor; found once, reused while it is ahead
  let at = s.indexOf('<!--');
  while (at >= 0) {
    CLASS_HEAD.lastIndex = at + 4;
    if (CLASS_HEAD.test(s)) {
      const head = CLASS_HEAD.lastIndex;
      if (gt < head) gt = s.indexOf('>', head);
      if (gt < 0) break; // no `>` anywhere ahead: no later directive can close either
      // The body may not hold a `>`, so the directive ends at the first one, and only if that `>`
      // closes a `-->` that starts after `class:`.
      if (gt - 2 >= head && s[gt - 1] === '-' && s[gt - 2] === '-') {
        out += s.slice(from, at);
        from = gt + 1;
        at = s.indexOf('<!--', from);
        continue;
      }
    }
    at = s.indexOf('<!--', at + 1);
  }
  return out + s.slice(from);
}

function proseWordCount(slide) {
  return stripAllComments(stripClassComments(slide))
    .replace(/^##?\s.*$/gm, '') // drop headings
    .replace(/[#>*`_[\]()|-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
}
/**
 * `text` with every closed `<!-- … -->` removed: a speaker note, a slide-metadata record and its `note: |` block are
 * never on the slide, so they are never its words (a record's two-paragraph note used to trip `wall-of-text`). Linear:
 * each opener pairs with the first `-->` after it by `indexOf`, and an unclosed one ends the scan.
 */
function stripAllComments(text) {
  const s = String(text);
  let out = '';
  let from = 0;
  for (let at = s.indexOf('<!--'); at !== -1; ) {
    const close = s.indexOf('-->', at + 4);
    if (close === -1) break;
    out += s.slice(from, at);
    from = close + 3;
    at = s.indexOf('<!--', from);
  }
  return out + s.slice(from);
}

module.exports = { proseWordCount, stripAllComments, stripClassComments };
