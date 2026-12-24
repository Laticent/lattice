
// ── THE GLOW BAKE SPEC (--fin-bake) ────────────────────────────────────────────────────────────────
// A faint full-bleed glow drawn by the browser bands on a screen that does not dither (decision
// 2026-12-21-finish-banding). A preset whose wash is a radial glow (mesh, corner-glow, spotlight) also writes its
// numbers here; the glow bake (lib/runtime/glow-bake.mjs) draws them once, already dithered, into a small palette
// picture that takes the wash's place (`--fin-wash`), so the texture, mark and edge layers are untouched. A vignette
// edge is baked the same way.
//
// `w rx ry x y pct end` is a bloom (top first), `e rx ry x y from pct` the vignette; radii and centers in % of the box.
//
// These numbers restate finish-generate.js washImage/edgeImage on the rich (screen) face. They live here, not there,
// because finish-generate.js ships in the Studio's first load and only the build's preset writer (builtin-finish-css.js) needs
// them. test/unit/runtime/glow-bake.test.js draws every recipe both ways and fails when the two disagree.

const { coerceRecipe } = require('./finish-generate.js');

// The rich face lifts a wash by 3 points, capped at 22 (finish-generate.js painter `lift`).
const lift = (pct) => Math.min(22, pct + 3);

// The mesh wash's four blooms, top layer first: size (% of the box, a circle), center x/y (%), the share of the
// strength each takes, and where it fades out (% of its radius).
const MESH = [
  [60, 12, 18, 1, 60],
  [58, 88, 24, 0.7, 58],
  [64, 78, 90, 0.5, 62],
  [50, 28, 88, 0.5, 58],
];

/** The `--fin-bake` value for a recipe: a quoted spec, or `none` when its wash is not a radial glow. */
function bakeSpec(recipe) {
  const { wash: w, edge } = coerceRecipe(recipe);
  let blooms = [];
  if (w.hairline) blooms = [];
  else if (w.type === 'mesh') {
    blooms = MESH.map(([size, x, y, share, end]) => [size, size, x, y, Math.round(lift(share === 1 ? w.intensity : Math.max(3, w.intensity * share))), end]);
  } else if (w.type === 'corner-glow' || w.type === 'spotlight') {
    const glow = w.type === 'corner-glow';
    const sp = w.spread / 100;
    blooms = [[Math.round((glow ? 120 : 80) * sp), Math.round((glow ? 90 : 70) * sp), w.x, w.y, Math.round(lift(w.intensity)), 60]];
  }
  if (!blooms.length) return 'none';
  const parts = blooms.map((b) => `w ${b.join(' ')}`);
  if (edge.type === 'vignette') parts.push(`e 78 78 50 50 60 ${Math.round(Math.min(22, edge.intensity + 2))}`);
  return `"${parts.join(';')}"`;
}

module.exports = { bakeSpec };
