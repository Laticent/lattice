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

// A COUNT, NOT A REGEX CHAIN. The words are what is left once the comments are out: the runs of characters that are
// neither whitespace (`\s`) nor Markdown punctuation (`#>*\`_[]()|-`), outside a `#` or `##` heading line. It used to
// be three regex passes and a split (`.replace(/^##?\s.*$/gm, '')`, `.replace(/[#>*\`_[\]()|-]/g, ' ')`,
// `.split(/\s+/).filter(Boolean)`), and that chain cost 5x more inside a long-lived process than in a fresh one: it was
// most of Lente's cold deck-facts pass, 8.6 ms against a 5 ms budget (2026-12-12-lente-deck-facts.md §6). This scan
// counts the same words in one pass with no allocation; a differential test pins it to the chain
// (test/unit/core/prose-words.test.js).

/** `\s` in a JavaScript regex without the `u` flag. */
const isSpace = (c) => c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff;
/** A line terminator: where `^` matches after, and `$` before, in a multiline regex; what `.` does not match. */
const isLineEnd = (c) => c === 10 || c === 13 || c === 0x2028 || c === 0x2029;
/** The Markdown punctuation that never makes a word: `#` `>` `*` `` ` `` `_` `[` `]` `(` `)` `|` `-`. */
const isMark = (c) => c === 35 || c === 62 || c === 42 || c === 96 || c === 95 || c === 91 || c === 93 || c === 40 || c === 41 || c === 124 || c === 45;

/**
 * Where a heading `^##?\s.*$` that starts at `i` (a line start holding `#`) ends, or -1 when there is none: `#` or `##`,
 * one whitespace (a line end too, so the next line goes with it), then the rest of the line. It starts at a line start
 * and ends at a line end, so no word spans its edges.
 */
function headingEnd(s, i) {
  const n = s.length;
  let k = -1;
  if (s.charCodeAt(i + 1) === 35 && i + 2 < n && isSpace(s.charCodeAt(i + 2))) k = i + 3;
  else if (i + 1 < n && isSpace(s.charCodeAt(i + 1))) k = i + 2;
  if (k < 0) return -1;
  while (k < n && !isLineEnd(s.charCodeAt(k))) k++;
  return k;
}

function proseWordCount(slide) {
  const s = stripAllComments(stripClassComments(slide));
  const n = s.length;
  let words = 0;
  let inWord = false;
  let lineStart = true;
  for (let i = 0; i < n; ) {
    const c = s.charCodeAt(i);
    if (lineStart && c === 35) {
      const k = headingEnd(s, i);
      if (k >= 0) {
        i = k; // at the line end (which starts the next line) or the text's end
        continue;
      }
    }
    if (isLineEnd(c)) {
      inWord = false;
      lineStart = true;
    } else {
      lineStart = false;
      if (isSpace(c) || isMark(c)) inWord = false;
      else if (!inWord) {
        inWord = true;
        words++;
      }
    }
    i++;
  }
  return words;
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
