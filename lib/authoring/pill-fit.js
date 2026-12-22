/**
 * lib/authoring/pill-fit.js
 *
 * DOES A PILL'S LABEL FIT ITS SHAPE? The `pill-shape-crowded` rule (lint-core.js) and the Compose pill editor's warning
 * (inline-editors.js) both ask it. A leaf of its own so the pill editor's kernels, which the Studio loads at boot as
 * `esm/inline-editors.js` (tools/build-playground.js), never pull in the 256 KB lint core to ask it. The rule's full
 * text, with the shapes and the reasoning, is the comment above `pill-shape-crowded` in lint-core.js.
 *
 * Pure, fs-free and require-free (a CommonJS leaf, so docs/src can import it too).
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
