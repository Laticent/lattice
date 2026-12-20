/**
 * THE DIVERGING CLASSING — one kernel for every chart that paints a SIGNED value on the theme's diverging ramp
 * (`--div-1..9`, THEME 1.0 §4.1): the heatmap's and the map's `diverging` variants, and the bar's `diverging`
 * signs. HARD RULE #1: one source, so the three charts cannot class the same value two ways.
 *
 * A component chooses a STEP and nothing else. The color of a step is the theme's (`--div-N`), and the ink on it is
 * the theme's (`--on-div-N`); nothing here, and nothing in a chart's stylesheet, mixes or computes a color.
 *
 * WHICH END IS WHICH. `--div-1` is the NEGATIVE end (below the center) and `--div-9` the POSITIVE end (above it).
 * The theme builds the ramp with `--div-1` in its first category's hue and `--div-9` in the category farthest from it
 * (lib/palette/chart-solids.js `divergingEnds`), so the order is the theme's low-to-high, read left to right like an
 * axis: a value below the center sits on the low side of the ramp, one above it on the high side.
 *
 * THE CLASSING is symmetric and equal-interval, nine classes:
 *   - The REACH is the larger of |max − center| and |center − min|, so both halves share one scale: a −3 and a +3
 *     are the same distance from the middle and paint mirrored steps (`10 − N`), never two different depths.
 *   - The span [center − reach, center + reach] is cut into nine equal classes. Step 5 holds every value within
 *     ±reach/9 of the center (its class straddles the center), and each further class is 2·reach/9 wide.
 *   - A value is classed by its DISTANCE from the center and then given the side of its sign, so a value and its
 *     mirror always land on mirrored steps, edges included (a plain floor over the whole span would put +reach/9 in
 *     step 6 and −reach/9 in step 5). Class edges are closed on the outside: a value exactly on an edge takes the
 *     step nearer the center, and ±reach itself lands on 1 or 9.
 *   - A FLAT series (every value at the center, reach 0) is all step 5: nothing diverges, so nothing is colored.
 *   - All-positive data uses only steps 5..9 (and all-negative only 1..5): the ramp's other half is not stretched
 *     over values that are not there, because the scale is about the center, not about the data's own range.
 */

/** Nine steps, ColorBrewer's ceiling for a classed scale (lib/palette/ramps.js RAMP_STEPS). */
const DIV_STEPS = 9;
/** The neutral middle: the step that holds "at the center". */
const DIV_MID = 5;
/** The bar's two signs, one step in from each end: deep enough to read as a mark, one step short of the extreme. */
const DIV_SIGN_STEP = Object.freeze({ negative: 2, positive: 8 });
/** Float slack on a class edge, so 3/9 of the reach does not read as a hair past it. */
const EDGE_EPS = 1e-9;

/** The reach: the larger distance from `center` to either extreme of the finite `values` (0 when there are none). */
function divReach(values, center = 0) {
  let reach = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    const d = Math.abs(v - center);
    if (d > reach) reach = d;
  }
  return Number.isFinite(reach) ? reach : 0;
}

/**
 * The step (1..9) a value paints on the diverging ramp, around `center` with the given `reach`. A non-finite value
 * or a zero reach is step 5: no distance from the center to show.
 */
function divStep(num, center = 0, reach = 0) {
  if (!Number.isFinite(num) || !(reach > 0) || !Number.isFinite(reach)) return DIV_MID;
  const d = Math.abs(num - center) / reach; // 0..1
  if (!Number.isFinite(d)) return DIV_MID;
  // The middle class is [0, 1/9] of the reach; each further one is 2/9 wide, out to 1.
  const half = Math.min(4, Math.max(0, Math.ceil((d * DIV_STEPS - 1) / 2 - EDGE_EPS)));
  return num < center ? DIV_MID - half : DIV_MID + half;
}

/** The bar's sign step: `--div-2` below zero, `--div-8` at or above it (a zero-length bar draws nothing). */
function signStep(num) {
  return num < 0 ? DIV_SIGN_STEP.negative : DIV_SIGN_STEP.positive;
}

module.exports = { DIV_STEPS, DIV_MID, DIV_SIGN_STEP, divReach, divStep, signStep };
