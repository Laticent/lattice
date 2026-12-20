/**
 * THE RAMPS (THEME 1.0 §4.1; engineering/decisions/2026-11-27-token-system-1-0.md §9.12) — one deterministic
 * algorithm that builds every palette's sequential ramp (`--seq-1..9` / `--on-seq-1..9`), its diverging ramp
 * (`--div-1..9` / `--on-div-1..9`) and its text tiers (`--seq-text-1..4`) from four inputs per canvas: the ramp hue,
 * the page, the alternate page and the theme's two text inks. tools/curate-chart-solids.js `--ramps` runs it and
 * commits the hex; lib/palette/derive.js runs it for a generated theme (HARD RULE #1). Nothing here touches the file
 * system, so the Studio's browser generator can load it.
 *
 * NINE STEPS, because nine is ColorBrewer's ceiling for a classed scale (Brewer, Harrower 2003): past nine, two
 * neighboring classes stop reading as two. A component chooses a step; it never mixes a color of its own.
 *
 * THE CONTRACT, held as properties by test/unit/palette/ramps.test.js (properties, not hex):
 *   1. ORDER. OKLab L is strictly monotone across the nine steps and evenly spaced (`L_STEP_TOL`). A light canvas runs
 *      from near the page to deep; a dark canvas mirrors it, from near the dark page to bright. The hue is the ramp hue
 *      (`--ramp-hue`, else category 1). Chroma follows one smooth arc (`chromaArc`): low at the near-page end, peaking
 *      between the middle and the deep end. Out of gamut, chroma gives way and L and hue hold (`oklchToHex`).
 *   2. SEPARATION. Neighbors stand at least `MIN_ADJ_DE` apart in OKLab; step 1 stands `MIN_PAGE_DE` off the page and
 *      `MIN_CELL_DE` off the empty fill (`--seq-empty`); the deep end clears 3:1 on the page, as a graphical mark must.
 *      THE LOW-END FLOOR: every data step of a ramp clears `EMPTY_FLOOR` (1.25:1, WCAG contrast ratio) against that
 *      ramp's empty fill, on both faces, so the faintest class never sits on the land (onyx dark's step 1 read 1.14:1).
 *   3. INK. Every step's ink clears 4.5:1 and reaches 7:1 wherever the fill allows (`inkOn`).
 *   4. COLOR VISION. Order is lightness, so it holds in grayscale and under every dichromacy the repo simulates.
 *   5. DIVERGING. Two ends, each a REAL HUE (`divergingEnds`: chroma at least `HUE_FLOOR`, never a gray), painted at
 *      ONE chroma so a gain and a loss read equally strong; a neutral middle (`--div-5`) that stands off the empty fill
 *      by the low-end floor; and L symmetric about it: step 5 ± k reaches the same lightness on both halves.
 *      Properties 1-4 hold per half. MIRRORED STEPS (1↔9, 2↔8, 3↔7, 4↔6) stand at least `MIN_MIRROR_DE` apart, seen
 *      through the palette's own condition. A palette with no two hues to give (the grayscale a11y set, the print band)
 *      gets the LIGHTNESS ramp instead: lightness by distance from zero, the same on both halves, and the side carried
 *      by the diverging marks (a minus below zero, a plus above it) in a per-step ink.
 *   6. EMPTY. Each ramp names its "no data" fill. `--seq-empty` is the land the map and the heatmap have always painted
 *      (16% of the muted mark over the page, passed in and kept exactly). `--div-empty` is the same land, lifted off
 *      the page to `EMPTY_PAGE_FLOOR` where it sat too close to it; the middle (`--div-5`) then stands off it like any
 *      data step. Color is never the only "no data" signal: the components that paint an empty fill also draw a
 *      dotted edge on it (spec/PALETTE-1.0.md §4.1).
 */
const { contrastRatio, hexToOklch, oklchToHex, oklabDistance, relativeLuminance, hexToRgb } = require('../core/color.js');
const { simulate, CVD_TYPES } = require('./cvd.js');

/** How many steps each ramp has: ColorBrewer's nine-class ceiling. */
const RAMP_STEPS = 9;
/** The heatmap's five classes are the odd steps. */
const HEATMAP_STEPS = [1, 3, 5, 7, 9];
/**
 * The near-page end sits this far in L off the page, toward the deep end: farther on a dark canvas, where the same
 * OKLab step near black reads as less (measured on the sign-off renders: at 0.10 a map's lowest classes on onyx's black
 * page sat almost on its land).
 */
const NEAR_PAGE = { light: 0.1, dark: 0.16 };
/** ...and at least this far past the empty cell, so the lowest class never reads as "no data". */
const NEAR_CELL = { light: 0.07, dark: 0.1 };
/** The deep end, in OKLab L: at most this on a light canvas, at least this on a dark one. */
const DEEP_LIGHT = 0.4;
const DEEP_DARK = 0.86;
/**
 * The chroma the arc peaks at, at most. A category solid is tuned to stand alone; nine steps of a saturated one (onyx's
 * red, C 0.21) read as an alarm, not a magnitude. Below the cap a hue keeps its own chroma.
 */
const PEAK_CHROMA = 0.16;
/**
 * Whatever the page, the ramp spans at least this much L, so a mid-tone page (concrete) keeps nine clear steps; and on
 * a light canvas the deep end stops at `DEEP_FLOOR`, below which a hue goes to mud (concrete's plum read as black).
 */
const MIN_SPAN = 0.38;
const DEEP_FLOOR = 0.3;
/** The ink floor every step clears, and the target it reaches where the fill allows. */
/** The L the four text tiers span at least, so neighbors read as two weights of color. */
const TEXT_SPREAD = 0.24;
const INK_FLOOR = 4.5;
const INK_TARGET = 7;
/** How much of the ramp hue an ink may take on, at most, in OKLCH chroma. */
const INK_TINT = 0.035;
/** Property floors the gate holds (reported, then frozen in the test). */
const MIN_ADJ_DE = 0.04;
const MIN_PAGE_DE = 0.06;
const MIN_CELL_DE = 0.05;
const L_STEP_TOL = 0.008; // hex rounding near black moves L by up to ~0.006
/** A graphical mark against the page. */
const MARK_FLOOR = 3;
/**
 * THE LOW-END FLOOR: every data step clears this contrast ratio against its ramp's empty fill. 1.25:1 is the
 * separation a committed light-face land already keeps from its page (1.18-1.25:1), the least a reader sees as two
 * surfaces; the solver builds to `EMPTY_FLOOR + EMPTY_SLACK` so hex rounding cannot drop a step under it.
 */
const EMPTY_FLOOR = 1.25;
const EMPTY_SLACK = 0.02;
/**
 * The diverging empty fill clears the page by at least this ratio. Every light face's land already does (1.18-1.25:1);
 * the floor lifts only the lands a reader cannot find on a dark page (onyx and the a11y set at 1.02:1 on #000).
 */
const EMPTY_PAGE_FLOOR = 1.15;
/** A category is a HUE, and may end a diverging ramp, at this OKLCH chroma or more, seen through the palette's condition. */
const HUE_FLOOR = 0.04;
/**
 * Both diverging halves paint one chroma: the lower of the two ends' own (so neither half outshouts the other), never
 * under `DIV_CHROMA_FLOOR` (a muted palette's hues still read as two hues at the middle steps) nor over `PEAK_CHROMA`.
 */
const DIV_CHROMA_FLOOR = 0.12;
/** A diverging mark's contrast on its step (`--div-N-mark`), and the margin hex rounding may not take from it. */
const DIV_MARK_FLOOR = 2;
const DIV_MARK_SLACK = 0.02;
/** The most one diverging half's chroma may exceed the other's (house first, then balance; `divChroma`). */
const DIV_BALANCE = 1.5;
/**
 * The ceiling of the LEGIBILITY lift. House first means a ramp is never louder than its solids, with one exception: a
 * palette quiet enough (concrete, ardesia, magnolia) that its ends go gray at the deep end, or its mirrored steps read
 * alike, has both halves lifted together, `DIV_LIFT_STEP` at a time, only until the ramp clears `MIN_END_CHROMA` and
 * `MIN_MIRROR_DE`, and never past this.
 */
const DIV_LEGIBLE = 0.12;
const DIV_LIFT_STEP = 0.005;
/** Mirrored diverging steps (k and 10 − k) stand at least this far apart in OKLab, seen through the palette's condition. */
const MIN_MIRROR_DE = 0.08;
/** A painted diverging end (`--div-1`, `--div-9`) keeps at least this chroma after the gamut, on a hue ramp. */
const MIN_END_CHROMA = 0.05;

const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim());
const up = (h) => h.toUpperCase();

/**
 * The chroma arc, as a share of the hue's own chroma at position `t` (0 the near-page end, 1 the deep end): low at the
 * near-page end (0.25), peaking at t ≈ 0.68, easing to 0.81 at the deep end. One curve for every palette.
 */
function chromaArc(t) {
  return Math.sin(Math.PI * (0.08 + 0.62 * t));
}

/** One color at lightness `L`, the hue `h`, and as much of chroma `C` as sRGB holds there. */
const at = (L, C, h) => up(oklchToHex({ L, C, h }));

/**
 * The two ends of a ramp on one canvas: the near-page L and the deep L. The near end sits `NEAR_PAGE` off the page and
 * `NEAR_CELL` past the empty fill (`neutral`, when given), whichever is farther: on a dark canvas the empty fill is
 * lifted off the page, and a first step at the page's distance alone sat on top of it (0.010 OKLab on magnolia dark).
 * Then the LOW-END FLOOR: the near end moves on toward the deep end until the step it paints (`probe(L)`) clears
 * `EMPTY_FLOOR` against the empty fill.
 */
function endsFor(bg, dark, neutral = null, probe = null) {
  const Lbg = hexToOklch(bg).L;
  const Ln = neutral ? hexToOklch(neutral).L : Lbg;
  let near = dark ? Math.max(Lbg + NEAR_PAGE.dark, Ln + NEAR_CELL.dark) : Math.min(Lbg - NEAR_PAGE.light, Ln - NEAR_CELL.light);
  if (neutral && probe) near = clearOf(neutral, near, dark, probe);
  const deep = dark ? Math.min(0.97, Math.max(DEEP_DARK, near + MIN_SPAN)) : Math.max(DEEP_FLOOR, Math.min(DEEP_LIGHT, near - MIN_SPAN));
  return { near, deep };
}

/**
 * A diverging mark's ink on `fill`: the gray (the fill's own hue and chroma) nearest the fill in lightness that clears
 * `DIV_MARK_FLOOR` on it, lighter or darker, whichever moves less. Quiet enough to read as the surface's texture, strong
 * enough to show at the back row, and the same contrast on every step, so the deep ends show their side as well as the
 * steps near the middle.
 */
function markInk(fill, C, h) {
  const L0 = hexToOklch(fill).L;
  const walk = (dir) => {
    for (let i = 1; i <= 1000; i += 1) {
      const L = L0 + dir * i * 0.001;
      if (L < 0 || L > 1) return null;
      const c = at(L, C, h);
      if (contrastRatio(c, fill) >= DIV_MARK_FLOOR + DIV_MARK_SLACK) return { c, d: i };
    }
    return null;
  };
  const [up_, down] = [walk(1), walk(-1)];
  if (up_ && down) return up_.d <= down.d ? up_.c : down.c;
  return (up_ || down || { c: fill }).c;
}

/** The L, from `L0` on toward the deep end, at which `probe(L)` first clears the low-end floor against `empty`. */
function clearOf(empty, L0, dark, probe) {
  let L = L0;
  for (let i = 0; i < 400 && contrastRatio(probe(L), empty) < EMPTY_FLOOR + EMPTY_SLACK; i += 1) L += dark ? 0.001 : -0.001;
  return L;
}

/**
 * The two "no data" fills on one canvas. `--seq-empty` is the land as committed (`neutral`, kept exactly).
 * `--div-empty` is that land, moved along its own hue away from the page until it clears `EMPTY_PAGE_FLOOR` on it,
 * when it did not already: a diverging map's no-data land must be found before the dotted edge can be read on it.
 */
function emptyFills(neutral, bg, dark) {
  const { L, C, h } = hexToOklch(neutral);
  let div = up(neutral);
  for (let i = 1; i <= 400 && contrastRatio(div, bg) < EMPTY_PAGE_FLOOR + EMPTY_SLACK / 2; i += 1) div = at(L + (dark ? 0.001 : -0.001) * i, C, h);
  return { seqEmpty: up(neutral), divEmpty: div };
}

/**
 * THE DIVERGING ENDS — which two of the theme's own colors end the diverging ramp. A candidate is a HUE when its
 * OKLCH chroma, seen through `see` (a colorblind palette's own condition), is at least `HUE_FLOOR`; a gray never ends
 * a diverging ramp (onyx's farthest category was achromatic, and its gain side painted gray).
 *
 *   1. CATEGORIES. When two or more of `cats` (cat-1..8, in slot order) are hues: the LOW end (`--div-1`) is the first
 *      of them, and the HIGH end (`--div-9`) is the one farthest from it as the ramp would paint the pair (both at the
 *      shared diverging chroma, at a mid lightness), measured as the LEAST OKLab distance across `views`: normal vision
 *      and the three dichromacies for a brand palette, so the farthest pair is the one every reader can split; a
 *      colorblind palette's own condition for an a11y one. Ties go to the lower slot.
 *   2. STATUS. Else, when the theme's fail and pass marks are both hues: low the fail mark, high the pass mark (a loss
 *      and a gain, the same pair the theme already uses for bad and good). The a11y CVD palettes land here: their
 *      categories are grays by design (texture carries the category), and their status trio is the hue they keep.
 *   3. LIGHTNESS. Else the palette has no two hues to give (the achromatopsia palette, the print band): `null`, and the
 *      ramp is built in lightness alone (`divergingRamp`).
 *
 * @param {{ name: string, hex: string }[]} cats
 * @param {{ fail?: string, pass?: string }} [status]
 * @returns {{ source: 'categories'|'status'|'lightness', low: string|null, high: string|null }} token names
 */
function divergingEnds(cats, status = {}, { see = (x) => x, views = null } = {}) {
  const lens = views || [see];
  const isHue = (hex) => isHex(hex) && hexToOklch(see(hex)).C >= HUE_FLOOR;
  const hues = cats.filter((c) => isHue(c.hex));
  if (hues.length >= 2) {
    const [low, ...rest] = hues;
    let best = null;
    for (const c of rest) {
      const [Ca, Cb] = divChroma(low.hex, c.hex);
      const a = at(0.6, Ca, hexToOklch(low.hex).h);
      const b = at(0.6, Cb, hexToOklch(c.hex).h);
      const d = Math.min(...lens.map((v) => oklabDistance(v(a), v(b))));
      if (!best || d > best.d + 1e-9) best = { name: c.name, d };
    }
    return { source: 'categories', low: low.name, high: best.name };
  }
  if (isHue(status.fail) && isHue(status.pass)) return { source: 'status', low: 'fail-mark', high: 'pass-mark' };
  return { source: 'lightness', low: null, high: null };
}

/** The views a brand palette's diverging ends are chosen under: normal vision and the three dichromacies. */
const ALL_VIEWS = [(x) => x, ...CVD_TYPES.map((t) => (x) => simulate(x, t))];

/**
 * The chroma each diverging half paints, HOUSE FIRST: each end at its own category's chroma, never above it, so a
 * ramp is never louder than the solids that carry the house look. Balance comes second: when one end is more than
 * `DIV_BALANCE` times the other, the stronger comes down to that ratio, so a loss never shouts over a gain of the
 * same size. Returns `[lowC, highC]`.
 */
function divChroma(lowHex, highHex, floor = 0) {
  const a = Math.max(floor, hexToOklch(lowHex).C);
  const b = Math.max(floor, hexToOklch(highHex).C);
  return [Math.min(a, b * DIV_BALANCE), Math.min(b, a * DIV_BALANCE)];
}

/**
 * The ink for one fill. The theme's own text ink first: the dark one where a dark ink reads better, the light one
 * where a light ink does. It is kept as it is when it reaches `INK_TARGET`. Otherwise it is solved along its own hue,
 * moving only its lightness, to the least move that reaches the target, or as far as it can go. A variant tinted
 * toward the fill's hue (at most `INK_TINT` of chroma) replaces it when it reads at least as well (up to the target):
 * the ink then belongs to the ramp without giving up any contrast.
 * @returns {{ ink: string, ratio: number }}
 */
function inkOn(fill, inks) {
  const { h: fh } = hexToOklch(fill);
  const options = [];
  for (const base of [inks.dark, inks.light]) {
    const ratio0 = contrastRatio(base, fill);
    if (ratio0 >= INK_TARGET) { options.push({ ink: up(base), ratio: ratio0, own: true }); continue; }
    const { L, C, h } = hexToOklch(base);
    const toward = relativeLuminance(hexToRgb(base)) < relativeLuminance(hexToRgb(fill)) ? 0 : 1;
    for (const [hue, chroma, tinted] of [[h, C, false], [fh, Math.min(INK_TINT, Math.max(C, INK_TINT)), true]]) {
      // The least lightness move that reaches the target, else the far end of this ink's own hue.
      let best = null;
      for (let i = 0; i <= 200; i += 1) {
        const Li = L + ((toward - L) * i) / 200;
        const c = at(Li, chroma, hue);
        const r = contrastRatio(c, fill);
        if (!best || r > best.ratio) best = { ink: c, ratio: r };
        if (r >= INK_TARGET) { best = { ink: c, ratio: r }; break; }
      }
      options.push({ ...best, tinted });
    }
  }
  const reach = (o) => Math.min(o.ratio, INK_TARGET);
  // The theme's own ink as it stands, when it reaches the target.
  const own = options.filter((o) => o.own).sort((a, b) => b.ratio - a.ratio)[0];
  if (own) return { ink: own.ink, ratio: own.ratio };
  const top = Math.max(...options.map(reach));
  const pick = options.filter((o) => reach(o) >= top - 1e-9).sort((a, b) => Number(b.tinted) - Number(a.tinted) || b.ratio - a.ratio)[0];
  return { ink: pick.ink, ratio: pick.ratio };
}

/**
 * The sequential ramp on one canvas.
 * @param {{ hue: string, bg: string, inks: { dark: string, light: string }, dark: boolean, neutral?: string }} o
 *   `hue` the ramp's solid on this canvas; `inks.dark` / `inks.light` the theme's dark and light text inks; `neutral`
 *   the empty cell the ramp's first step must stand off.
 * @returns {{ color: string, ink: string, ratio: number }[]}
 */
function sequentialRamp({ hue, bg, inks, dark, neutral = null }) {
  // House first: the ramp paints the hue's own chroma, the house solid's, along the arc (sRGB clips it where needed).
  const { C, h } = hexToOklch(hue);
  const { near, deep } = endsFor(bg, dark, neutral, (L) => at(L, C * chromaArc(0), h));
  return Array.from({ length: RAMP_STEPS }, (_, k) => {
    const t = k / (RAMP_STEPS - 1);
    const color = at(near + (deep - near) * t, C * chromaArc(t), h);
    return { color, ...inkOn(color, inks) };
  });
}

/**
 * The diverging ramp on one canvas, around its empty fill `empty` (`--div-empty`).
 *
 * WITH TWO HUES (`low`, `high`): the middle (`--div-5`) is the empty fill's own tint, moved toward the deep end until
 * it clears the low-end floor against the empty fill (`NEAR_CELL` at least), so a value at the center never reads as
 * "no data". Each half then runs from the middle's L to the sequential deep end in four even steps, step 5 ± k at the
 * same L on both halves, each at its own house chroma within `DIV_BALANCE` of the other (`divChroma`), along the chroma arc.
 *
 * WITH NO HUES (`low` null): the LIGHTNESS ramp. The middle (`--div-5`) sits at the near end (clear of the empty fill
 * and the page, as a sequential step 1 is) and each half runs to the deep end in four even steps, in the empty fill's
 * tint: step 5 ± k at the same L, so lightness says how far from zero, as it does with two hues. The side of zero is
 * the diverging marks' (lib/plugins/chart-family/shared/diverging-marks.js): every step but the middle carries `mark`, the ink they draw in
 * (`markInk`), and a chart draws them wherever nothing else says the sign.
 */
function divergingRamp({ low, high, empty, bg, inks, dark, floor = 0 }) {
  const { C: Ce, h: he } = hexToOklch(empty);
  if (!low || !high) {
    // No two hues: lightness carries the DISTANCE from zero, the same on both sides (the middle nearest the page, both
    // ends deepest), and the side rides the diverging marks (lib/plugins/chart-family/shared/diverging-marks.js) in each step's `mark` ink.
    const { near, deep } = endsFor(bg, dark, empty, (L) => at(L, Ce, he));
    const centre = (RAMP_STEPS - 1) / 2;
    return Array.from({ length: RAMP_STEPS }, (_, k) => {
      const d = Math.abs(k - centre) / centre;
      const color = at(near + (deep - near) * d, Ce, he);
      return { color, ...inkOn(color, inks), ...(d ? { mark: markInk(color, Ce, he) } : {}) };
    });
  }
  const Le = hexToOklch(empty).L;
  const Lm = clearOf(empty, Le + (dark ? NEAR_CELL.dark : -NEAR_CELL.light), dark, (L) => at(L, Ce, he));
  const { deep } = endsFor(bg, dark);
  const half = (solid, C) => {
    const { h } = hexToOklch(solid);
    return [1, 2, 3, 4].map((k) => {
      const t = k / 4;
      return at(Lm + (deep - Lm) * t, C * chromaArc(t), h);
    });
  };
  const mid = at(Lm, Ce, he);
  // COLORS FIRST, INKS ONCE. The lift search reads only the colors, so it walks colors alone and the inks are solved
  // for the one lift it picks. Solving them on every try made the inks ~80% of `deriveTheme`'s time (#3562 grew it 5×).
  const colorsAt = (lift) => {
    const [Clow, Chigh] = divChroma(low, high, lift);
    return [...half(low, Clow).reverse(), mid, ...half(high, Chigh)];
  };
  // House first, then the legibility lift: the smallest lift (raising the quieter half, and the louder with it only as
  // far as balance allows) at which both ends are hues and every mirrored pair stands apart.
  const legible = (c) => {
    const ends = [c[0], c[RAMP_STEPS - 1]].every((x) => hexToOklch(x).C >= MIN_END_CHROMA);
    const mirror = [1, 2, 3, 4].every((k) => oklabDistance(c[k - 1], c[RAMP_STEPS - k]) >= MIN_MIRROR_DE + 0.002);
    return ends && mirror;
  };
  const withInks = (c) => c.map((color) => ({ color, ...inkOn(color, inks) }));
  for (let lift = floor; lift < DIV_LEGIBLE; lift += DIV_LIFT_STEP) {
    const c = colorsAt(lift);
    if (legible(c)) return withInks(c);
  }
  return withInks(colorsAt(DIV_LEGIBLE));
}

/**
 * The text tiers (`--seq-text-1..4`): the ramp hue as WORDS on the page, for a word cloud's weight gradient. Tier 1
 * is the lightest color of the hue that clears 4.5:1 on both `bg` and `bgAlt`; tier 4 clears 7:1 on both and sits at
 * least `TEXT_SPREAD` L deeper; tiers 2 and 3 split the L between them evenly. Chroma is the arc's deep end.
 */
function textTiers({ hue, bg, bgAlt, dark }) {
  const { C, h } = hexToOklch(hue);
  const chroma = Math.min(C, PEAK_CHROMA) * chromaArc(1);
  const worst = (c) => Math.min(contrastRatio(c, bg), contrastRatio(c, bgAlt));
  // L where the hue first reaches `target` on both pages, walking from the page toward the deep end.
  const reach = (target) => {
    const start = hexToOklch(bg).L;
    const end = dark ? 1 : 0;
    for (let i = 0; i <= 1000; i += 1) {
      const L = start + ((end - start) * i) / 1000;
      if (worst(at(L, chroma, h)) >= target) return L;
    }
    return end;
  };
  // A hair past each floor, so hex rounding cannot drop a tier under it.
  const L1 = reach(INK_FLOOR + 0.1);
  const L7 = reach(INK_TARGET + 0.1);
  const L4 = dark ? Math.min(1, Math.max(L7, L1 + TEXT_SPREAD)) : Math.max(0, Math.min(L7, L1 - TEXT_SPREAD));
  return [0, 1, 2, 3].map((k) => {
    const color = at(L1 + ((L4 - L1) * k) / 3, chroma, h);
    return { color, ratio: worst(color) };
  });
}

/**
 * Every ramp for one canvas. `divEnds` is the two diverging end colors on this canvas, low then high (the tokens
 * `divergingEnds` names, resolved on this face), or null for the lightness ramp; `rampHue` the sequential hue;
 * `neutral` the committed empty fill (`--seq-empty`).
 */
function rampsFor({ rampHue, divEnds, divSource = 'categories', neutral, bg, bgAlt, inks, dark }) {
  for (const [k, v] of Object.entries({ rampHue, neutral, bg, bgAlt, dark: inks.dark, light: inks.light })) {
    if (!isHex(v)) throw new Error(`ramps: ${k} did not resolve to a hex (${v})`);
  }
  if (divEnds && !divEnds.every(isHex)) throw new Error(`ramps: a diverging end did not resolve to a hex (${divEnds})`);
  const { seqEmpty, divEmpty } = emptyFills(neutral, bg, dark);
  const [low, high] = divEnds || [null, null];
  return {
    seq: sequentialRamp({ hue: rampHue, bg, inks, dark, neutral: seqEmpty }),
    // Ends borrowed from the status marks (an a11y palette whose categories are gray by design) have no house look to
    // keep: they exist to be told apart, so they paint at least `DIV_CHROMA_FLOOR`.
    div: divergingRamp({ low, high, empty: divEmpty, bg, inks, dark, floor: divSource === 'status' ? DIV_CHROMA_FLOOR : 0 }),
    text: textTiers({ hue: rampHue, bg, bgAlt, dark }),
    seqEmpty,
    divEmpty,
  };
}

module.exports = {
  RAMP_STEPS, HEATMAP_STEPS, NEAR_PAGE, NEAR_CELL, PEAK_CHROMA, TEXT_SPREAD, DEEP_FLOOR, DEEP_LIGHT, DEEP_DARK, MIN_SPAN, INK_FLOOR, INK_TARGET, INK_TINT,
  MIN_ADJ_DE, MIN_PAGE_DE, MIN_CELL_DE, L_STEP_TOL, MARK_FLOOR,
  EMPTY_FLOOR, EMPTY_PAGE_FLOOR, HUE_FLOOR, DIV_CHROMA_FLOOR, DIV_MARK_FLOOR, DIV_BALANCE, DIV_LEGIBLE, DIV_LIFT_STEP, MIN_MIRROR_DE, MIN_END_CHROMA, ALL_VIEWS,
  chromaArc, endsFor, inkOn, sequentialRamp, divergingRamp, textTiers, rampsFor, divergingEnds, divChroma, emptyFills, oklabDistance,
};
