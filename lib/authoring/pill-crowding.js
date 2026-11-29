/**
 * A `circle` or `diamond` pill holding more than the shape can. WARNING, never an
 * error (HARD RULE #29's deck posture: we coach, we do not refuse the deck).
 *
 * THE BUDGET IS ONE CHARACTER, OR A NUMBER UP TO TWO DIGITS, and it is set by what
 * renders, not by a character count. Measured on the capsule-height shapes (Outfit, body
 * size), label width against the box a shape draws around it:
 *   - `3` `!` `%` `W` `12` `99` (0.3–1.2em): the circle stays round (aspect 1.00–1.09)
 *     and the diamond stays at about 2:1 or flatter;
 *   - `OK` `AB` `1/2` (1.4–1.6em): the circle is already an oval (1.2–1.3);
 *   - `WM` `100` `NEW` (1.8–2.4em): the circle is a capsule (1.4–1.8) and the diamond a
 *     sliver (2.4–2.8:1).
 * Two DIGITS fit where two LETTERS do not because digits are narrow and even; a width
 * estimate would need the deck's font metrics, which this browser-free core cannot know,
 * so the rule is the one an author can hold in their head.
 */
const CROWDABLE_PILL_SHAPES = new Set(['circle', 'diamond']);
// GRAPHEME CLUSTERS, not code points: `é` typed as e + a combining accent, a
// skin-toned or flag emoji, and a ZWJ family are each ONE glyph on the slide and
// several code points in the string. `Intl.Segmenter` ships in Node and every browser
// the Playground supports; the code-point count is only a fallback.
const GRAPHEMES = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;
function graphemeCount(text) {
  return GRAPHEMES ? [...GRAPHEMES.segment(text)].length : [...text].length;
}
function pillFitsShape(label) {
  // `\p{Nd}`, so a two-digit number in any script counts as a number, not two letters.
  return graphemeCount(label) <= 1 || /^\p{Nd}{1,2}$/u.test(label);
}
/** Is this pill (`{value, shape}` as the engine reads it) a circle or diamond with a label too long to fit it? The linter's `pill-shape-crowded` and the pill editor's warning both ask this. */
function pillIsCrowded(pill) {
  return Boolean(pill && CROWDABLE_PILL_SHAPES.has(pill.shape) && !pillFitsShape(pill.value));
}

module.exports = { pillFitsShape, pillIsCrowded };
