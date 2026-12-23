/**
 * Unit: adjacent categorical slots may improve, never erode — the gate #1864 asks for.
 *
 * The sibling arm, `cvd-trio-floor.test.js`, does this for the three status signals and says
 * why: `tools/cvd-audit.js` is a report that exits 0, so a re-tune driven by some other
 * constraint can collapse a pair with every gate green — and in #1704 it did. Nothing did the
 * same for the twelve-slot categorical cycle, which is the larger population, and a red team
 * found the reason it was easy to miss: the two tools that could have covered it each say the
 * OTHER one does. `tools/cvd-audit.js` excludes pale-fill pairs because "contrast-audit already
 * covers normal distinctness"; `tools/contrast-audit.js` says the curated `--cat-N-pale` slots
 * are "NOT re-audited here" and points at `checkCatContrast`, whose only distance floors are
 * fill-vs-mark within ONE slot. The loop closes with nobody holding the token.
 *
 * THE DESIGN IS NOT NEW HERE. `engineering/decisions/2026-07-15-categorical-token-contract.md`
 * §5 already specified this gate six weeks before #1864 was filed, and this file implements that
 * spec: measure the SATURATED tier, calibrate the threshold to what `indaco` + `cuoio` already
 * pass rather than to a guessed constant, check ADJACENT slots among the FIRST 6 (chart-family's
 * own N — past ~6 categories perceptual distinction collapses anyway, Wong 2011), both canvas
 * modes, every theme.
 *
 * WHY THE TIER IS DERIVED AND NOT NAMED — the correction that makes the numbers mean anything.
 * #1864 measures `--cat-N-pale` on `indaco` at ΔE 0.013 and reads the ramp as broken. §5 says to
 * measure the mark instead. **Both assume the saturated tier is the same token in both modes,
 * and it is not — the two tiers SWAP by canvas.** Measured over the catalog, as chroma maxima
 * and lightness midpoints:
 *
 *              chroma max (median)   L mid (median)
 *   mark light        0.150               0.450     <- saturated
 *   fill light        0.056               0.862     <- wash
 *   fill dark         0.243               0.440     <- saturated
 *   mark dark         0.053               0.869     <- wash
 *
 * The flip is correct and deliberate: on a dark canvas the roles must swap or one tier is
 * invisible against its ground (`design/theming.md` says the `--on-cat-*` inks flip for the same
 * reason). But it means a gate naming a TOKEN measures the wash in one mode and the code in the
 * other. Reading the wrong tier is not a rounding error — on `indaco` the fill gives 0.013 and
 * the mark gives 0.1549, a factor of twelve, and the difference between "the ramp is broken" and
 * "the ramp is the healthiest in the catalog". So the tier is derived per theme, by chroma.
 *
 * BOTH TIERS ARE GATED, and the wash arm is not politeness. The natural reading is that the wash
 * is a quiet surface a label sits on while the saturated tier carries identity beside it — and on
 * most surfaces that is true. **It is false on the Mermaid pie**, which is a documented supported
 * type: `lib/plugins/mermaid/mermaid.styles.css` paints all twelve wedges from
 * `var(--cat-N-texture, var(--cat-N-pale))` and declares NO stroke, so the separator is Mermaid's
 * own white spacer and the per-slot mark is not on screen at all. There the wash IS the whole
 * discrimination channel, for twelve categories. Same on `list-steps`' categorical badges, which
 * were `background: var(--cat-N-pale)` on a `border-radius:999px` pseudo-element with no border
 * (since 2026-12-07 a solid `--cat-N` corner tag) — and which cannot be rescued by texture, because `--cat-N-texture` resolves to `url(#…)`, an SVG
 * paint server that a CSS `background` cannot use.
 *
 * THE FLOORS ARE BOTH DERIVED, per tier, from §5's named references (`indaco`, `cuoio`, and their
 * dark faces): the smallest adjacent distance those four already reach on that tier. Nothing is
 * chosen. No margin is subtracted, because the references are themselves the best rows in the
 * table and a margin would only excuse the fifth.
 *
 * WHAT THIS GATE DOES NOT CLAIM. Most of the catalog sits below both floors today and this file
 * ships GREEN, on the shape `cvd-trio-floor.test.js` established: a value frozen BELOW the floor
 * may not erode further; one frozen at or above it must stay above. Reading a green run as "the
 * catalog is fine" is the exact inversion #1864 warns about, so every failure message prints the
 * floor and the DEFICIT — the number a fix has to close.
 *
 * AND THE DEFICIT IS NOT A LAW OF COLOR. An earlier draft of this file was going to record "12
 * slots at 0.15 is unreachable"; a red team measured that false and it is worth stating here so
 * nobody re-derives it. Greedy packing of sRGB in OKLab reaches 25 mutually-distinct colors at
 * ΔE 0.15; holding the fill's own gated contract (≥4.5:1 against `--on-cat-pale`) still reaches
 * 15. What actually binds is an UNSTATED CHROMA CEILING — indaco's fills sit at C ≤ 0.056 — and
 * inside indaco's own wash band at that ceiling there is room for 15 slots at ΔE 0.05 and 7 at
 * 0.075, against a shipped minimum of 0.0130. The ramp is roughly 4x below what its own restraint
 * permits. This gate holds the line; it does not say the line is where it belongs.
 *
 * EXEMPT FROM THE HUE FLOOR, per §6: the a11y palettes and the texture-first identities (`onyx`,
 * `concrete`), "already texture+luminance; exempt from the hue-distinctness gate, held to the
 * a11y distinctness rule instead". They are still frozen against erosion. **`concrete` is on that
 * list on a technicality and the technicality is worth naming**: `onyx` and `a11y-base` ship a
 * genuine twelve-step luminance-spread ramp (0.0276 adjacent — better than every brand palette),
 * which is what §6 asks for. `concrete` ships twelve grays differing by ±2 in one channel
 * (0.0013) and got the textures without the ramp. It is exempt here because it does carry a
 * texture channel, not because 0.0013 is a design.
 *
 * If this fails: a token move eroded an adjacent pair. Solve the ramp TOGETHER rather than
 * nudging one token back, and remember LIGHTNESS is the only channel every deficiency preserves.
 * Do not re-bless a number downward without saying why.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { oklabDistance, hexToOklch } = require('../../../lib/core/color.js');
const { resolveTokenExpr } = require('../../../lib/core/resolve-token-expr.js');
const { mergedVars, listAllThemes } = require('../../../tools/composed-contrast.js');
const { themeChain } = require('../../../lib/palette/chain.mjs');
const { THEME_EDGES } = require('../../../lib/palette/edges.generated.mjs');

const THEMES_DIR = path.join(__dirname, '../../../palettes');
/** chart-family's own categorical N. §5: past ~6, perceptual distinction collapses anyway. */
const N = 6;
/** §5's named references. Both floors are what THEY reach, so they move only when the references do. */
const REFERENCES = ['indaco', 'indaco-dark', 'cuoio', 'cuoio-dark'];
/**
 * §6's exempt bucket for the HUE floor: their categorical channel is the `--cat-N-texture`
 * pattern, not hue, so measuring their hue separation measures the wrong thing. Membership is
 * checked against the tree below — a palette that drops its textures while staying on this list
 * would be exempted from the hue floor with no channel left at all.
 */
const TEXTURE_FIRST = new Set([
  'a11y-achromatopsia', 'a11y-base', 'a11y-deuteranopia', 'a11y-protanopia', 'a11y-tritanopia',
  'onyx', 'onyx-dark', 'concrete', 'concrete-dark',
]);
/** Absorbs last-digit movement in the frozen table, nothing more — the sibling arm's value. */
const EROSION_TOLERANCE = 0.002;

/**
 * theme -> { saturated, sat: [d(1,2) … d(5,6)], wash: [ … ] } on the theme's SHIPPED canvas mode.
 *
 * `saturated` names which TOKEN carries the chroma, recorded as well as checked: it is derived,
 * so a derivation change that silently swapped it would otherwise be invisible, and reading the
 * wrong tier is a factor-of-twelve error.
 */
//
// RE-BLESSED 2026-12-03 (token system T4, #3562): every category is now ONE hue across its tiers, the hue of its chart
// solid (engineering/decisions/2026-11-27-token-system-1-0.md §8.2). The old cycles rotated their hues independently of
// the charts (indaco's slot 2 was a yellow fill under a red mark beside a rust bar), so most adjacent distances fell:
// the chart order is less spread than a free rotation. Three readings now sit under the saturated floor, and each is
// the chart order's own distance, not a new collapse: magnolia-dark 2^3 (0.0758; its forest and steel solids are 0.072
// apart on the dark face), mustard-dark 2^3 (0.1128; teal and violet, 0.143 as solids), and carta-dark 4^5 (0.1050,
// unchanged; the floor rose past it because indaco-dark's 4^5 improved from 0.1050 to 0.1736).
const FROZEN = new Map([
  ['a11y-achromatopsia', { saturated: 'fill', sat: [0.0304, 0.0276, 0.0278, 0.0280, 0.0283], wash: [0.0199, 0.0196, 0.0193, 0.0191, 0.0226] }],
  ['a11y-base', { saturated: 'fill', sat: [0.0304, 0.0276, 0.0278, 0.0280, 0.0283], wash: [0.0199, 0.0196, 0.0193, 0.0191, 0.0226] }],
  ['a11y-deuteranopia', { saturated: 'fill', sat: [0.0304, 0.0276, 0.0278, 0.0280, 0.0283], wash: [0.0199, 0.0196, 0.0193, 0.0191, 0.0226] }],
  ['a11y-protanopia', { saturated: 'fill', sat: [0.0304, 0.0276, 0.0278, 0.0280, 0.0283], wash: [0.0199, 0.0196, 0.0193, 0.0191, 0.0226] }],
  ['a11y-tritanopia', { saturated: 'fill', sat: [0.0304, 0.0276, 0.0278, 0.0280, 0.0283], wash: [0.0199, 0.0196, 0.0193, 0.0191, 0.0226] }],
  ['ardesia', { saturated: 'mark', sat: [0.2130, 0.2381, 0.2823, 0.2601, 0.2454], wash: [0.1275, 0.1423, 0.1395, 0.1254, 0.1375] }],
  ['ardesia-dark', { saturated: 'fill', sat: [0.1731, 0.1734, 0.2132, 0.1263, 0.1959], wash: [0.0847, 0.0938, 0.1029, 0.0878, 0.0899] }],
  ['atelier', { saturated: 'mark', sat: [0.2023, 0.2036, 0.3254, 0.2225, 0.2719], wash: [0.1251, 0.1005, 0.1649, 0.1204, 0.1377] }],
  ['atelier-dark', { saturated: 'fill', sat: [0.1467, 0.1794, 0.2481, 0.1957, 0.2247], wash: [0.0810, 0.0652, 0.1094, 0.0809, 0.0976] }],
  ['brina', { saturated: 'mark', sat: [0.2675, 0.2291, 0.2250, 0.2180, 0.2503], wash: [0.1462, 0.1246, 0.1285, 0.0966, 0.0953] }],
  ['brina-dark', { saturated: 'fill', sat: [0.1650, 0.1705, 0.1735, 0.1897, 0.2149], wash: [0.1035, 0.0886, 0.0864, 0.0659, 0.0696] }],
  ['burgundy', { saturated: 'mark', sat: [0.2789, 0.2753, 0.2703, 0.1988, 0.2230], wash: [0.1277, 0.1172, 0.1389, 0.1246, 0.1548] }],
  ['burgundy-dark', { saturated: 'fill', sat: [0.1909, 0.1979, 0.2102, 0.1444, 0.1577], wash: [0.0846, 0.0831, 0.1015, 0.0831, 0.1029] }],
  ['carbone', { saturated: 'mark', sat: [0.2696, 0.2600, 0.2905, 0.2085, 0.2690], wash: [0.0903, 0.0842, 0.0890, 0.0736, 0.1065] }],
  ['carbone-dark', { saturated: 'mark', sat: [0.2825, 0.2737, 0.2962, 0.2498, 0.3095], wash: [0.0925, 0.0865, 0.0888, 0.0758, 0.0921] }],
  ['carta', { saturated: 'mark', sat: [0.2028, 0.1994, 0.2863, 0.1997, 0.1489], wash: [0.1020, 0.1027, 0.1024, 0.0549, 0.0800] }],
  ['carta-dark', { saturated: 'fill', sat: [0.2488, 0.2042, 0.2877, 0.1050, 0.2097], wash: [0.0385, 0.0466, 0.0601, 0.0369, 0.0321] }],
  ['concrete', { saturated: 'mark', sat: [0.0722, 0.0519, 0.0517, 0.0570, 0.0627], wash: [0.0053, 0.0034, 0.0036, 0.0034, 0.0053] }],
  ['concrete-dark', { saturated: 'fill', sat: [0.0828, 0.0608, 0.0517, 0.0570, 0.0731], wash: [0.0053, 0.0034, 0.0036, 0.0034, 0.0053] }],
  ['crepuscolo', { saturated: 'mark', sat: [0.2829, 0.2482, 0.3099, 0.2190, 0.2959], wash: [0.1639, 0.1233, 0.1415, 0.0870, 0.1007] }],
  ['crepuscolo-dark', { saturated: 'fill', sat: [0.1736, 0.1265, 0.2715, 0.1784, 0.2480], wash: [0.1147, 0.0787, 0.0909, 0.0723, 0.0834] }],
  ['cuoio', { saturated: 'mark', sat: [0.1598, 0.1978, 0.2194, 0.1332, 0.1803], wash: [0.0733, 0.0360, 0.0510, 0.0331, 0.0773] }],
  ['cuoio-dark', { saturated: 'fill', sat: [0.1916, 0.1210, 0.1348, 0.1170, 0.2757], wash: [0.0331, 0.0356, 0.0434, 0.0318, 0.0295] }],
  ['indaco', { saturated: 'mark', sat: [0.2018, 0.1971, 0.2790, 0.2179, 0.1415], wash: [0.1020, 0.1027, 0.1000, 0.0673, 0.0760] }],
  ['indaco-dark', { saturated: 'fill', sat: [0.2488, 0.2042, 0.2753, 0.1736, 0.1954], wash: [0.0385, 0.0466, 0.0585, 0.0413, 0.0308] }],
  ['laguna', { saturated: 'mark', sat: [0.2118, 0.2634, 0.2928, 0.2745, 0.2778], wash: [0.1249, 0.1411, 0.1584, 0.1132, 0.1035] }],
  ['laguna-dark', { saturated: 'fill', sat: [0.1531, 0.1426, 0.1715, 0.2089, 0.2137], wash: [0.0817, 0.0931, 0.1180, 0.0876, 0.0798] }],
  ['magnolia', { saturated: 'mark', sat: [0.2744, 0.2002, 0.2879, 0.2456, 0.2401], wash: [0.1306, 0.1095, 0.1563, 0.1114, 0.1244] }],
  ['magnolia-dark', { saturated: 'fill', sat: [0.2415, 0.0758, 0.1999, 0.1545, 0.2414], wash: [0.0867, 0.0718, 0.1124, 0.0743, 0.0798] }],
  ['mustard', { saturated: 'mark', sat: [0.2441, 0.2165, 0.2867, 0.1997, 0.3198], wash: [0.1236, 0.0901, 0.1408, 0.1144, 0.1423] }],
  ['mustard-dark', { saturated: 'fill', sat: [0.1483, 0.1128, 0.2260, 0.1443, 0.2381], wash: [0.0818, 0.0640, 0.1027, 0.0824, 0.1049] }],
  ['onyx', { saturated: 'fill', sat: [0.0304, 0.0276, 0.0278, 0.0280, 0.0283], wash: [0.0199, 0.0196, 0.0193, 0.0191, 0.0226] }],
  ['onyx-dark', { saturated: 'mark', sat: [0.0304, 0.0276, 0.0278, 0.0280, 0.0283], wash: [0.0199, 0.0196, 0.0193, 0.0191, 0.0226] }],
]);

const themeCss = (theme) => themeChain(theme, THEME_EDGES)
  .map((n) => path.join(THEMES_DIR, n, `${n}.css`))
  .filter((f) => fs.existsSync(f))
  .map((f) => fs.readFileSync(f, 'utf8'));

/** A theme's shipped canvas mode — the only one that renders, so the only one worth gating. */
const shipsDark = (theme) =>
  /:root\b[^{}]*\{[^}]*color-scheme\s*:\s*dark\b/.test(themeCss(theme).join('\n').replace(/\/\*[\s\S]*?\*\//g, ''));

/**
 * A theme's two categorical tiers on its shipped mode, split by chroma rather than by token name.
 * Ties go to `mark` as the saturated one, which only happens on a fully achromatic identity where
 * the two tiers read the same distances anyway. Returns null when a slot does not resolve.
 */
function measure(theme) {
  const vars = mergedVars(theme);
  const isDark = shipsDark(theme);
  const read = (kind) => {
    const out = [];
    for (let i = 1; i <= N; i++) {
      const hex = String(resolveTokenExpr(vars[`cat-${i}-${kind}`], vars, isDark)).trim();
      out.push(/^#[0-9a-f]{6}$/i.test(hex) ? hex : null);
    }
    return out;
  };
  const fill = read('pale');
  const mark = read('edge');
  if (fill.some((h) => !h) || mark.some((h) => !h)) return null;
  const chromaMax = (hexes) => Math.max(...hexes.map((h) => hexToOklch(h).C));
  const satIsFill = chromaMax(fill) > chromaMax(mark);
  const adjacent = (hexes) => {
    const out = [];
    for (let i = 0; i < N - 1; i++) out.push(+oklabDistance(hexes[i], hexes[i + 1]).toFixed(4));
    return out;
  };
  return {
    saturated: satIsFill ? 'fill' : 'mark',
    sat: adjacent(satIsFill ? fill : mark),
    wash: adjacent(satIsFill ? mark : fill),
  };
}

const now = new Map();
for (const theme of listAllThemes()) {
  const m = measure(theme);
  if (m) now.set(theme, m);
}

/** Each tier's floor: the smallest adjacent distance §5's references already reach ON THAT TIER. */
const floorFor = (tier) =>
  Math.min(...REFERENCES.filter((t) => now.has(t)).map((t) => Math.min(...now.get(t)[tier])));
const FLOOR = { sat: floorFor('sat'), wash: floorFor('wash') };

/** Every (theme, tier, slot) reading that is short of its tier's floor, worst deficit first. */
function deficits() {
  const out = [];
  for (const [theme, m] of now) {
    for (const tier of ['sat', 'wash']) {
      if (tier === 'sat' && TEXTURE_FIRST.has(theme)) continue;
      m[tier].forEach((d, i) => {
        if (d < FLOOR[tier]) out.push({ theme, tier, pair: `${i + 1}^${i + 2}`, d, short: +(FLOOR[tier] - d).toFixed(4) });
      });
    }
  }
  return out.sort((a, b) => b.short - a.short);
}

describe('categorical adjacency (frozen distances, reference-calibrated floors)', () => {
  test('the references still resolve, so both floors are derived and not guessed', () => {
    const missing = REFERENCES.filter((t) => !now.has(t));
    assert.deepEqual(missing, [], `reference palettes did not resolve: ${missing.join(', ')} — the floors cannot be derived without them.`);
    // Pinned so a reference palette silently losing its saturation is a loud failure rather than a
    // floor that quietly lowers itself to whatever the references now happen to be. These are the
    // numbers to re-derive — and argue for — when indaco or cuoio is re-tuned.
    assert.equal(+FLOOR.sat.toFixed(4), 0.1170, 'the saturated-tier floor moved — re-derive it and say why in the decision note.');
    assert.equal(+FLOOR.wash.toFixed(4), 0.0295, 'the wash-tier floor moved — re-derive it and say why in the decision note.');
  });

  test('every frozen palette still resolves its first six categorical slots', () => {
    const missing = [...FROZEN.keys()].filter((t) => !now.has(t));
    assert.deepEqual(missing, [], `frozen palettes no longer produce a categorical ramp — a theme or token was renamed:\n  ${missing.join('\n  ')}`);
  });

  test('the frozen table is not stale', () => {
    const extra = [...now.keys()].filter((t) => !FROZEN.has(t));
    assert.deepEqual(extra, [], `palettes measured but not frozen — add them:\n  ${extra.join('\n  ')}`);
  });

  // THE TIER, pinned per theme. A swap here is not necessarily a bug; it is a thing that must be
  // looked at, because every number below means something different after one.
  test('the saturated tier is still the one the frozen table names', () => {
    const swapped = [];
    for (const [theme, frozen] of FROZEN) {
      const m = now.get(theme);
      if (m && m.saturated !== frozen.saturated) {
        swapped.push(`${theme}: frozen with the ${frozen.saturated} saturated, now the ${m.saturated} carries the chroma`);
      }
    }
    assert.deepEqual(swapped, [], `the saturated tier moved:\n  ${swapped.join('\n  ')}`);
  });

  for (const tier of ['sat', 'wash']) {
    const label = tier === 'sat' ? 'saturated' : 'wash';

    test(`an adjacent ${label}-tier pair at or above its floor still clears it`, () => {
      const collapsed = [];
      for (const [theme, frozen] of FROZEN) {
        const m = now.get(theme);
        if (!m) continue;
        frozen[tier].forEach((was, i) => {
          if (was < FLOOR[tier]) return;
          const is = m[tier][i];
          if (is != null && is < FLOOR[tier]) {
            collapsed.push(`${theme} slot ${i + 1}^${i + 2} (${label})  ${was.toFixed(4)} -> ${is.toFixed(4)}  (floor ${FLOOR[tier].toFixed(4)})`);
          }
        });
      }
      assert.deepEqual(collapsed, [], `${collapsed.length} adjacent ${label}-tier pair(s) fell through the reference floor:\n  ${collapsed.join('\n  ')}`);
    });

    // THE DEFICIT IS PRINTED, not just the frozen value, and that is the difference between a
    // ratchet and a certificate. A green run here means "no worse than before", never "good
    // enough" — so the failure message carries the target rather than making the reader find it.
    test(`an adjacent ${label}-tier pair already below its floor does not erode further`, () => {
      const eroded = [];
      for (const [theme, frozen] of FROZEN) {
        const m = now.get(theme);
        if (!m) continue;
        frozen[tier].forEach((was, i) => {
          if (was >= FLOOR[tier]) return;
          const is = m[tier][i];
          if (is != null && is < was - EROSION_TOLERANCE) {
            eroded.push(`${theme} slot ${i + 1}^${i + 2} (${label})  ${was.toFixed(4)} -> ${is.toFixed(4)}  ·  still ${(FLOOR[tier] - is).toFixed(4)} short of the ${FLOOR[tier].toFixed(4)} floor`);
          }
        });
      }
      assert.deepEqual(eroded, [], `${eroded.length} already-collapsed ${label}-tier pair(s) eroded further:\n  ${eroded.join('\n  ')}`);
    });
  }

  test('the exempt set is only the palettes that really carry a texture channel', () => {
    assert.ok(listAllThemes().length >= 30);
    assert.equal(FROZEN.size, now.size);
    const declaresTexture = (t) => themeCss(t).some((css) => /--cat-1-texture\s*:/.test(css));
    const unbacked = [...TEXTURE_FIRST].filter((t) => now.has(t) && !declaresTexture(t));
    assert.deepEqual(unbacked, [], `exempt from the hue floor but declaring no --cat-N-texture, so nothing carries the category:\n  ${unbacked.join('\n  ')}`);
  });

  // THE DEFICIT COUNT IS PINNED, and it is the one assertion here that can only be satisfied by
  // making the catalog better. The clauses above hold the line; this one makes crossing it
  // visible, in the direction that matters: it fails when the count RISES, and it fails when the
  // count FALLS, because a fix worth having is worth writing down. It is the closest thing this
  // file has to pressure, and without it a frozen table is just a nicer word for the status quo.
  test('the catalog is no further from the reference floors than it was', () => {
    const d = deficits();
    const worst = d.slice(0, 5).map((x) => `${x.theme} ${x.pair} (${x.tier}) ${x.d.toFixed(4)}, short by ${x.short.toFixed(4)}`);
    // 75 -> 59 when carbone's cycle was reordered most-distinct-first (all 16 of its readings
    // cleared); 59 -> 45 when one slot swap each in ardesia (5<->7), burgundy (5<->6),
    // crepuscolo and laguna (3<->4) parted their near-twin neighbors. The 45 left are the
    // wash tier of the achromatic palettes (a11y x5, onyx, concrete), gray by design; their
    // categories ride the --cat-N-texture channel instead. 45 -> 48 when T4 (#3562) gave every category one hue, its
    // chart solid's: magnolia-dark 2^3 and mustard-dark 2^3 took the chart order's distance, and carta-dark 4^5 fell
    // under a floor that rose (see the note above FROZEN).
    assert.equal(d.length, 48,
      `${d.length} adjacent readings sit below their tier's reference floor (was 48).\nWorst:\n  ${worst.join('\n  ')}\n`
      + 'If this FELL, a palette improved — re-bless the count and say which. If it ROSE, something got worse.');
  });
});
