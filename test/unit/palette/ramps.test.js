/**
 * Unit: THE RAMPS — every palette's nine-step sequential and diverging ramps, their inks and the four text tiers
 * (spec/PALETTE-1.0.md §4.1, engineering/decisions/2026-11-27-token-system-1-0.md §9.12). One algorithm builds them all
 * (lib/palette/ramps.js) and tools/curate-chart-solids.js `--ramps` commits the hex, so this holds PROPERTIES, the same
 * ones on every palette, both faces and the print band, rather than any one hex:
 *
 *   1. ORDER. OKLab L is strictly monotone across the nine sequential steps, evenly spaced, near the page to deep (light
 *      face) or near the dark page to bright (dark face); chroma rises from the near-page end; the order holds under
 *      every dichromacy the repo simulates.
 *   2. SEPARATION. Neighbors stand `MIN_ADJ_DE` apart; step 1 stands off the page and off the empty fill
 *      (`--seq-empty`); the deep end clears 3:1 on the page.
 *   3. INK. Every step's ink clears 4.5:1, and 7:1 wherever black or white could.
 *   4. DIVERGING. L symmetric about step 5, each half strictly ordered away from the middle. Two hues: both ends a real
 *      hue (chroma `MIN_END_CHROMA`), and mirrored steps stand `MIN_MIRROR_DE` apart under the palette's own condition.
 *      No hues (the lightness ramp): mirrored steps are the same gray, and every step but the middle names the ink its
 *      diverging marks draw in (`--div-N-mark`), clearing `DIV_MARK_FLOOR` on the step; the middle names none.
 *   5. TEXT TIERS. Each clears 4.5:1 on `--bg` and `--bg-alt`, the top one 7:1; strictly ordered toward the deep end
 *      and a step apart.
 *   6. ONE SOURCE. Every committed ramp is what the algorithm builds, byte for byte.
 *   7. NO DATA. Every step clears its ramp's empty fill by `EMPTY_FLOOR` on both faces; `--div-empty` clears the page
 *      by `EMPTY_PAGE_FLOOR`; the diverging ends are hues of the theme's own, chosen by one deterministic rule.
 *
 * Each property is a pure check over a list of steps, and each has a failing arm that feeds it a ramp breaking it.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveTokenExpr } = require('../../../lib/core/resolve-token-expr.js');
const { contrastRatio, hexToOklch, oklabDistance, mix } = require('../../../lib/core/color.js');
const { simulate } = require('../../../lib/palette/cvd.js');
const { inkedStep } = require('../../../lib/palette/chart-solids.js');
const R = require('../../../lib/palette/ramps.js');
const { declaredVars, paletteSource, rampPalettes } = require('../../../tools/derive-chart-cat-ink.js');
const { solveRamps, renderRamps, RAMPS_BEGIN, RAMPS_END } = require('../../../tools/curate-chart-solids.js');
const { CVD_TYPES } = require('../../../lib/palette/cvd.js');
const { mergedVars, listAllThemes } = require('../../../tools/composed-contrast.js');
const { STOP_STEP } = require('../../../lib/plugins/chart-family/kinds/heatmap/heatmap.transform.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const N = R.RAMP_STEPS;
const isHex = (v) => /^#[0-9a-f]{6}$/i.test(String(v).trim());
const L = (hex) => hexToOklch(hex).L;
const BLACK = '#000000';
const WHITE = '#FFFFFF';

// ── The properties, as pure checks: each returns the list of what broke ───────────────────────────────────────────
/** Strictly monotone in L, rising (`up`) or falling. */
function orderFailures(colors, up, label = '') {
  const bad = [];
  for (let i = 1; i < colors.length; i += 1) {
    const ok = up ? L(colors[i]) > L(colors[i - 1]) : L(colors[i]) < L(colors[i - 1]);
    if (!ok) bad.push(`${label}step ${i + 1} (${colors[i]}, L ${L(colors[i]).toFixed(3)}) is not past step ${i} (L ${L(colors[i - 1]).toFixed(3)})`);
  }
  return bad;
}
/** Evenly spaced in L, within R.L_STEP_TOL. */
function spacingFailures(colors, label = '') {
  const gaps = colors.slice(1).map((c, i) => Math.abs(L(c) - L(colors[i])));
  const spread = Math.max(...gaps) - Math.min(...gaps);
  return spread > R.L_STEP_TOL ? [`${label}L steps differ by ${spread.toFixed(4)} (tolerance ${R.L_STEP_TOL})`] : [];
}
/** Neighbors a perceptible step apart. */
function adjacentFailures(colors, floor, label = '') {
  const bad = [];
  for (let i = 1; i < colors.length; i += 1) {
    const d = oklabDistance(colors[i], colors[i - 1]);
    if (d < floor) bad.push(`${label}steps ${i} and ${i + 1} are ${d.toFixed(3)} apart (floor ${floor})`);
  }
  return bad;
}
/** Each ink at 4.5:1, and at 7:1 wherever black or white reaches it on that fill. */
function inkFailures(steps, label = '') {
  const bad = [];
  steps.forEach(({ color, ink }, i) => {
    const r = contrastRatio(color, ink);
    const reach = Math.max(contrastRatio(color, BLACK), contrastRatio(color, WHITE));
    if (r < R.INK_FLOOR) bad.push(`${label}step ${i + 1}: ink ${r.toFixed(2)}:1 (floor ${R.INK_FLOOR})`);
    else if (reach >= R.INK_TARGET + 0.05 && r < R.INK_TARGET) bad.push(`${label}step ${i + 1}: ink ${r.toFixed(2)}:1 where ${reach.toFixed(2)}:1 is reachable (target ${R.INK_TARGET})`);
  });
  return bad;
}
/** Step 5 ± k at the same L on both halves, and each half ordered away from the middle. */
function divergingFailures(colors, up, label = '') {
  const bad = [];
  for (let k = 1; k <= 4; k += 1) {
    const gap = Math.abs(L(colors[4 - k]) - L(colors[4 + k]));
    if (gap > R.L_STEP_TOL) bad.push(`${label}steps ${5 - k} and ${5 + k} sit ${gap.toFixed(4)} apart in L`);
  }
  bad.push(...orderFailures(colors.slice(4), up, `${label}high half `));
  bad.push(...orderFailures(colors.slice(0, 5).reverse(), up, `${label}low half `));
  return bad;
}
/** Every step but the middle names a mark ink that clears `DIV_MARK_FLOOR` on it; the middle names none. */
function markFailures(steps, label = '') {
  const bad = [];
  steps.forEach((s, i) => {
    if (i === 4) {
      if (s.mark) bad.push(`${label}the middle step names a mark (${s.mark}): it has no side`);
      return;
    }
    if (!s.mark) { bad.push(`${label}step ${i + 1} names no mark ink`); return; }
    const r = contrastRatio(s.mark, s.color);
    if (r < R.DIV_MARK_FLOOR) bad.push(`${label}step ${i + 1}'s mark ${s.mark} is ${r.toFixed(2)}:1 on ${s.color} (floor ${R.DIV_MARK_FLOOR})`);
  });
  return bad;
}
/** Mirrored steps (k, 10 − k) at least `floor` apart, seen through `see`. */
function mirrorFailures(colors, see = (x) => x, floor = R.MIN_MIRROR_DE, label = '') {
  const bad = [];
  for (let k = 1; k <= 4; k += 1) {
    const d = oklabDistance(see(colors[k - 1]), see(colors[N - k]));
    if (d < floor) bad.push(`${label}steps ${k} and ${N + 1 - k} are ${d.toFixed(3)} apart (floor ${floor})`);
  }
  return bad;
}
/** Both diverging ends a real hue: chroma at least `MIN_END_CHROMA`. */
function endChromaFailures(colors, label = '') {
  return [0, N - 1].filter((i) => hexToOklch(colors[i]).C < R.MIN_END_CHROMA)
    .map((i) => `${label}step ${i + 1} (${colors[i]}) has chroma ${hexToOklch(colors[i]).C.toFixed(3)} (floor ${R.MIN_END_CHROMA}): a gray end`);
}
/** Every step at least `EMPTY_FLOOR` off the empty fill. */
function emptyFailures(colors, empty, label = '') {
  return colors.map((c, i) => [i, contrastRatio(c, empty)]).filter(([, r]) => r < R.EMPTY_FLOOR)
    .map(([i, r]) => `${label}step ${i + 1} is ${r.toFixed(2)}:1 off the empty fill ${empty} (floor ${R.EMPTY_FLOOR})`);
}
/** Text tiers: on both pages, the top one at 7:1, ordered toward the deep end, a step apart. */
function textFailures(tiers, bg, bgAlt, dark, label = '') {
  const bad = [];
  tiers.forEach((c, i) => {
    const r = Math.min(contrastRatio(c, bg), contrastRatio(c, bgAlt));
    const floor = i === tiers.length - 1 ? R.INK_TARGET : R.INK_FLOOR;
    if (r < floor) bad.push(`${label}tier ${i + 1}: ${r.toFixed(2)}:1 on the page (floor ${floor})`);
  });
  bad.push(...orderFailures(tiers, dark, label), ...adjacentFailures(tiers, R.MIN_ADJ_DE, label));
  return bad;
}

// ── The committed ramps ────────────────────────────────────────────────────────────────────────────────────────────
const palettes = rampPalettes();
const vars = Object.fromEntries(palettes.map((t) => [t, declaredVars(paletteSource(t))]));
const read = (raw, token, dark) => {
  const v = raw[token] === undefined ? undefined : resolveTokenExpr(raw[token], raw, dark);
  return isHex(v) ? v.toUpperCase() : null;
};
const faceOf = (raw, dark, pre = '') => ({
  bg: read(raw, `${pre}bg`, dark),
  bgAlt: read(raw, `${pre}bg-alt`, dark),
  seq: Array.from({ length: N }, (_, i) => ({ color: read(raw, `${pre}seq-${i + 1}`, dark), ink: read(raw, `${pre}on-seq-${i + 1}`, dark) })),
  div: Array.from({ length: N }, (_, i) => ({
    color: read(raw, `${pre}div-${i + 1}`, dark), ink: read(raw, `${pre}on-div-${i + 1}`, dark), mark: read(raw, `${pre}div-${i + 1}-mark`, dark),
  })),
  text: Array.from({ length: 4 }, (_, i) => read(raw, `${pre}seq-text-${i + 1}`, dark)),
  seqEmpty: read(raw, `${pre}seq-empty`, dark),
  divEmpty: read(raw, `${pre}div-empty`, dark),
});
/** How each palette's diverging ramp is built (lib/palette/ramps.js `divergingEnds`), and the eye it is held under. */
const KIND = Object.fromEntries(palettes.map((t) => {
  const type = t.slice('a11y-'.length);
  return [t, { source: solveRamps(t).ends.source, see: t.startsWith('a11y-') && CVD_TYPES.concat('achromatopsia').includes(type) ? (x) => simulate(x, type) : (x) => x }];
}));
/** Every ramp on every face: each base palette light and dark, and the print band (one face, light). */
const FACES = [
  ...palettes.flatMap((t) => [false, true].map((dark) => ({ label: `${t} ${dark ? 'dark' : 'light'}: `, dark, ...KIND[t], ...faceOf(vars[t], dark) }))),
  { label: 'print band: ', dark: false, source: 'lightness', see: (x) => x, ...faceOf(declaredVars(fs.readFileSync(path.join(ROOT, 'lib', 'base', 'base.tokens.css'), 'utf8')), false, 'print-') },
];

describe('the ramps resolve everywhere', () => {
  test('every base palette and the print band declare every step, ink and text tier', () => {
    const missing = [];
    for (const f of FACES) {
      for (const r of ['seq', 'div']) f[r].forEach((s, i) => { if (!s.color || !s.ink) missing.push(`${f.label}${r} ${i + 1}`); });
      f.text.forEach((c, i) => { if (!c) missing.push(`${f.label}text ${i + 1}`); });
      for (const e of ['seqEmpty', 'divEmpty']) if (!f[e]) missing.push(`${f.label}${e}`);
    }
    assert.deepEqual(missing, []);
  });

  test('every theme, dark variants included, resolves the ramps it inherits on both faces', () => {
    const missing = [];
    const names = [...Array.from({ length: N }, (_, i) => [`seq-${i + 1}`, `on-seq-${i + 1}`, `div-${i + 1}`, `on-div-${i + 1}`]).flat(),
      ...Array.from({ length: 4 }, (_, i) => `seq-text-${i + 1}`), 'seq-empty', 'div-empty'];
    for (const theme of listAllThemes()) {
      const v = mergedVars(theme);
      for (const dark of [false, true]) for (const n of names) if (!isHex(resolveTokenExpr(v[n], v, dark))) missing.push(`${theme} --${n} ${dark ? 'dark' : 'light'}`);
    }
    assert.deepEqual(missing, []);
  });
});

describe('1. order', () => {
  test('the nine sequential steps are strictly monotone in L, toward the deep end, evenly spaced', () => {
    const bad = FACES.flatMap((f) => [...orderFailures(f.seq.map((s) => s.color), f.dark, f.label), ...spacingFailures(f.seq.map((s) => s.color), f.label)]);
    assert.deepEqual(bad, []);
  });

  test('chroma rises off the near-page end on every chromatic ramp', () => {
    const bad = [];
    for (const f of FACES) {
      const C = f.seq.map((s) => hexToOklch(s.color).C);
      if (Math.max(...C) < 0.03) continue; // a gray ramp (onyx's print band, the achromatic palettes) has no arc to hold
      if (!(C[0] < Math.max(...C.slice(3)))) bad.push(`${f.label}step 1 (C ${C[0].toFixed(3)}) is not below the ramp's peak`);
    }
    assert.deepEqual(bad, []);
  });

  test('the order holds under deuteranopia, protanopia and tritanopia', () => {
    const bad = [];
    for (const f of FACES) {
      for (const type of ['deuteranopia', 'protanopia', 'tritanopia']) {
        bad.push(...orderFailures(f.seq.map((s) => simulate(s.color, type)), f.dark, `${f.label}${type} `));
      }
    }
    assert.deepEqual(bad, []);
  });

  test('failing arm: the midpoint ramp (curated odd steps, each even step moved to clear a neighbor\'s ink) breaks order', () => {
    // carta's light five-step ramp at 95b10311, its inks, and the even steps the (B) ruling built from them: the step
    // between 7 and 9 sits where neither neighbor's ink reads, and `inkedStep`, held to the sequential gate's 4.65:1,
    // moved it past step 7.
    const odd = [
      { color: '#C1CACD', ink: '#3A3127' }, { color: '#9BB1C0', ink: '#3A3127' }, { color: '#7598B2', ink: '#322920' },
      { color: '#4E80A4', ink: '#100903' }, { color: '#226895', ink: '#ECE1D4' },
    ];
    const nine = odd.flatMap((s, i) => (i === odd.length - 1 ? [s]
      : [s, inkedStep(mix(s.color, odd[i + 1].color, 0.5), [...new Set([s.ink, odd[i + 1].ink])], 4.65)]));
    assert.ok(orderFailures(nine.map((s) => s.color), false).length > 0, 'the midpoint ramp is out of order');
    assert.ok(spacingFailures(['#FFFFFF', '#EEEEEE', '#777777']).length > 0, 'uneven spacing is caught');
    assert.ok(orderFailures(['#888888', '#888888'], false).length > 0, 'two equal steps are not strictly monotone');
  });
});

describe('2. separation', () => {
  test('neighbors stand apart, step 1 stands off the page and the empty cell, the deep end clears 3:1', () => {
    const bad = [];
    for (const f of FACES) {
      const c = f.seq.map((s) => s.color);
      bad.push(...adjacentFailures(c, R.MIN_ADJ_DE, f.label));
      const page = oklabDistance(c[0], f.bg);
      const cell = oklabDistance(c[0], f.seqEmpty);
      const deep = contrastRatio(c[N - 1], f.bg);
      if (page < R.MIN_PAGE_DE) bad.push(`${f.label}step 1 is ${page.toFixed(3)} off the page`);
      if (cell < R.MIN_CELL_DE) bad.push(`${f.label}step 1 is ${cell.toFixed(3)} off the empty cell`);
      if (deep < R.MARK_FLOOR) bad.push(`${f.label}the deep end is ${deep.toFixed(2)}:1 on the page`);
    }
    assert.deepEqual(bad, []);
  });

  test('failing arm: neighbors a hair apart are caught', () => {
    assert.ok(adjacentFailures(['#808080', '#818181'], R.MIN_ADJ_DE).length > 0);
  });
});

describe('3. ink', () => {
  test('every sequential and diverging ink clears 4.5:1, and 7:1 wherever the fill allows', (t) => {
    const bad = [];
    for (const f of FACES) {
      bad.push(...inkFailures(f.seq, `${f.label}seq `), ...inkFailures(f.div, `${f.label}div `));
      const r = [...f.seq, ...f.div].map((s) => contrastRatio(s.color, s.ink)).sort((a, b) => a - b);
      t.diagnostic(`${f.label}ink min ${r[0].toFixed(2)} median ${r[r.length >> 1].toFixed(2)} max ${r[r.length - 1].toFixed(2)}`);
    }
    assert.deepEqual(bad, []);
  });

  test('failing arm: an ink on its own fill, and a weak ink where black would reach 7:1, are caught', () => {
    assert.ok(inkFailures([{ color: '#777777', ink: '#777777' }]).length > 0);
    assert.ok(inkFailures([{ color: '#EEEEEE', ink: '#5A5A5A' }]).length > 0);
  });
});

describe('4. diverging', () => {
  test('a two-hue ramp is symmetric in L about step 5, each half ordered away from the middle, both ends a hue', () => {
    const bad = FACES.filter((f) => f.source !== 'lightness').flatMap((f) => {
      const c = f.div.map((s) => s.color);
      return [...divergingFailures(c, f.dark, f.label), ...endChromaFailures(c, f.label)];
    });
    assert.deepEqual(bad, []);
  });

  test('a lightness ramp (no two hues) is symmetric by distance from zero, and its marks carry the side', () => {
    const faces = FACES.filter((f) => f.source === 'lightness');
    assert.ok(faces.length >= 3, 'the achromatopsia palette and the print band build the lightness ramp');
    const bad = faces.flatMap((f) => {
      const c = f.div.map((s) => s.color);
      return [...divergingFailures(c, f.dark, f.label), ...spacingFailures(c.slice(4), `${f.label}high half `), ...markFailures(f.div, f.label)];
    });
    assert.deepEqual(bad, []);
  });

  test('a two-hue ramp names no mark ink: its hues say the side', () => {
    const named = FACES.filter((f) => f.source !== 'lightness').flatMap((f) => f.div.filter((s) => s.mark).map(() => f.label));
    assert.deepEqual([...new Set(named)], []);
  });

  test('failing arm: a one-way gray ramp, a mark under 2:1, a missing mark and a marked middle are each caught', () => {
    // The one-way gray ramp this replaced: light below zero, dark above, so a loss and a gain differed only in L.
    assert.ok(divergingFailures(['#CDCDCD', '#BBBBBB', '#AAAAAA', '#989898', '#878787', '#777777', '#676767', '#575757', '#484848'], false).length > 0);
    const steps = ['#484848', '#676767', '#878787', '#AAAAAA', '#CDCDCD', '#AAAAAA', '#878787', '#676767', '#484848']
      .map((color, i) => ({ color, mark: i === 4 ? null : '#000000' }));
    assert.deepEqual(markFailures(steps.map((x) => ({ ...x, mark: x.mark && (x.color < '#888888' ? '#FFFFFF' : '#000000') }))), []);
    assert.ok(markFailures(steps.map((x, i) => (i === 0 ? { ...x, mark: '#555555' } : x))).some((m) => /step 1's mark/.test(m)));
    assert.ok(markFailures(steps.map((x, i) => (i === 8 ? { ...x, mark: null } : x))).some((m) => /step 9 names no mark/.test(m)));
    assert.ok(markFailures(steps.map((x, i) => (i === 4 ? { ...x, mark: '#000000' } : x))).some((m) => /middle/.test(m)));
  });

  test('two-hue mirrored steps (1 and 9, 2 and 8, 3 and 7, 4 and 6) stand apart under the palette\'s own condition', (t) => {
    const bad = [];
    // A lightness ramp's mirrored steps are the same gray by design: its marks say the side.
    for (const f of FACES.filter((x) => x.source !== 'lightness')) {
      const c = f.div.map((s) => s.color);
      bad.push(...mirrorFailures(c, f.see, R.MIN_MIRROR_DE, f.label));
      const d = Math.min(...[1, 2, 3, 4].map((k) => oklabDistance(f.see(c[k - 1]), f.see(c[N - k]))));
      t.diagnostic(`${f.label}${f.source} mirrored min ${d.toFixed(3)}`);
    }
    assert.deepEqual(bad, []);
  });

  test('failing arm: a lopsided ramp, identical gray halves and a gray end are each caught', () => {
    const lopsided = ['#222222', '#444444', '#666666', '#888888', '#EEEEEE', '#BBBBBB', '#999999', '#777777', '#555555'];
    assert.ok(divergingFailures(lopsided, false).length > 0);
    // The print band before the mirrored rule: two identical gray halves about #E6E6E6.
    const mirrored = ['#484848', '#6C6C6C', '#939393', '#BCBCBC', '#E6E6E6', '#BCBCBC', '#939393', '#6C6C6C', '#484848'];
    assert.equal(mirrorFailures(mirrored).length, 4);
    // Onyx before the hue rule: its gain end was category 4, a gray.
    assert.ok(endChromaFailures(['#9E2A1F', '#B0574A', '#C98579', '#DDB3AB', '#E6E6E6', '#C0C0C0', '#9A9A9A', '#757575', '#525252']).length > 0);
  });
});

describe('5. text tiers', () => {
  test('each tier reads on both pages, the top at 7:1, ordered toward the deep end and a step apart', () => {
    const bad = FACES.flatMap((f) => textFailures(f.text, f.bg, f.bgAlt, f.dark, f.label));
    assert.deepEqual(bad, []);
  });

  test('failing arm: a tier under 4.5:1, and two tiers out of order, are caught', () => {
    assert.ok(textFailures(['#AAAAAA', '#555555', '#333333', '#111111'], '#FFFFFF', '#FFFFFF', false).length > 0);
    assert.ok(textFailures(['#555555', '#666666', '#333333', '#111111'], '#FFFFFF', '#FFFFFF', false).length > 0);
  });
});

describe('6. one source', () => {
  const committedBlock = (t) => {
    const css = fs.readFileSync(path.join(ROOT, 'palettes', t, `${t}.css`), 'utf8');
    const at = css.indexOf(RAMPS_BEGIN);
    if (at === -1) return null;
    return css.slice(css.lastIndexOf('\n', at) + 1, css.indexOf(RAMPS_END, at) + RAMPS_END.length + 1);
  };

  test('every palette commits exactly what lib/palette/ramps.js builds for it', () => {
    const stale = palettes.filter((t) => committedBlock(t) !== renderRamps(solveRamps(t)));
    assert.deepEqual(stale, [], 'run `node tools/curate-chart-solids.js --ramps`');
  });

  test('failing arm: a hand-edited step no longer matches the build', () => {
    const t = palettes[0];
    const edited = committedBlock(t).replace(/--seq-4: light-dark\(#[0-9A-F]{6}/, '--seq-4: light-dark(#123456');
    assert.notEqual(edited, renderRamps(solveRamps(t)));
  });

  test('the heatmap paints the odd steps', () => {
    assert.deepEqual(STOP_STEP, R.HEATMAP_STEPS);
  });
});

describe('7. no data', () => {
  test('every step clears its ramp\'s empty fill by 1.25:1, on both faces and the print band', (t) => {
    const bad = [];
    for (const f of FACES) {
      bad.push(...emptyFailures(f.seq.map((s) => s.color), f.seqEmpty, `${f.label}seq `), ...emptyFailures(f.div.map((s) => s.color), f.divEmpty, `${f.label}div `));
      t.diagnostic(`${f.label}seq-1 ${contrastRatio(f.seq[0].color, f.seqEmpty).toFixed(2)}:1, div-5 ${contrastRatio(f.div[4].color, f.divEmpty).toFixed(2)}:1 off their empty fills`);
    }
    assert.deepEqual(bad, []);
  });

  test('the diverging empty fill clears the page by 1.15:1, and is never a diverging step', () => {
    const bad = [];
    for (const f of FACES) {
      const r = contrastRatio(f.divEmpty, f.bg);
      if (r < R.EMPTY_PAGE_FLOOR) bad.push(`${f.label}--div-empty is ${r.toFixed(2)}:1 on the page (floor ${R.EMPTY_PAGE_FLOOR})`);
      if (f.div.some((s) => s.color === f.divEmpty)) bad.push(`${f.label}--div-empty is one of the steps`);
    }
    assert.deepEqual(bad, []);
  });

  test('failing arm: onyx dark\'s old step 1 on its land, and a middle painted as the empty fill, are caught', () => {
    assert.ok(emptyFailures(['#27100E'], '#040404').length > 0, '1.14:1 is under the floor');
    assert.ok(emptyFailures(['#E6E6E6'], '#E6E6E6').length > 0);
  });
});

describe('8. the diverging ends', () => {
  const hex = (L, C, h) => require('../../../lib/core/color.js').oklchToHex({ L, C, h });
  const cats = (list) => list.map((c, i) => ({ name: `cat-${i + 1}`, hex: c }));

  test('the ends are hues: a gray category never ends a ramp, even when it stands farthest off', () => {
    // A red, a blue and a black: the black is farthest from the red in OKLab, and it is a gray.
    const ends = R.divergingEnds(cats([hex(0.5, 0.18, 25), hex(0.5, 0.1, 260), '#111111']));
    assert.deepEqual(ends, { source: 'categories', low: 'cat-1', high: 'cat-2' });
  });

  test('no two hue categories: the fail and pass marks; none of either: the lightness ramp', () => {
    const grays = cats(['#2E2E2E', '#3B3B3B', '#484848']);
    assert.deepEqual(R.divergingEnds(grays, { fail: hex(0.45, 0.15, 25), pass: hex(0.45, 0.1, 145) }), { source: 'status', low: 'fail-mark', high: 'pass-mark' });
    assert.deepEqual(R.divergingEnds(grays, { fail: '#555555', pass: '#333333' }), { source: 'lightness', low: null, high: null });
    assert.deepEqual(R.divergingEnds(grays), { source: 'lightness', low: null, high: null });
  });

  test('every shipped palette\'s source, as the rule decides it', () => {
    const by = (src) => palettes.filter((p) => KIND[p].source === src);
    assert.deepEqual(by('lightness'), ['a11y-achromatopsia']);
    assert.deepEqual(by('status'), ['a11y-base', 'a11y-deuteranopia', 'a11y-protanopia', 'a11y-tritanopia']);
    assert.equal(by('categories').length, palettes.length - 5);
  });

  test('failing arm: the farthest-in-OKLab rule this replaced picks the gray', () => {
    const list = [hex(0.5, 0.18, 25), hex(0.5, 0.1, 260), '#111111'];
    const far = list.slice(1).map((c, i) => [i + 2, oklabDistance(list[0], c)]).sort((a, b) => b[1] - a[1])[0][0];
    assert.equal(far, 3, 'the old rule took the black');
    assert.ok(hexToOklch(list[far - 1]).C < R.HUE_FLOOR);
  });
});

describe('house first: a ramp keeps the saturation of the solids that carry the house look', () => {
  const peak = (ramp) => Math.max(...ramp.map((s) => hexToOklch(s.color).C));
  const inks = { dark: '#1A1A1A', light: '#FFFFFF' };

  test('the sequential ramp peaks at the hue\'s own chroma, not a cap below it', () => {
    // Onyx's red solid (OKLCH C 0.20): the 0.16 cap this replaced held its ramp at 0.15.
    const hue = '#B5001F';
    const C0 = hexToOklch(hue).C;
    assert.ok(C0 > 0.19, 'a loud house red');
    const ramp = R.sequentialRamp({ hue, bg: '#FFFFFF', inks, dark: false, neutral: '#E6E6E6' });
    assert.ok(peak(ramp) > 0.17, `peak ${peak(ramp).toFixed(3)} reaches toward the house chroma ${C0.toFixed(3)}`);
    assert.ok(peak(ramp) <= C0 + 0.005, 'and never past it');
  });

  test('failing arm: a ramp capped at 0.16 (the rule this replaced) fails the house check', () => {
    const { oklchToHex } = require('../../../lib/core/color.js');
    const { L, h } = hexToOklch('#B5001F');
    const capped = R.sequentialRamp({ hue: oklchToHex({ L, C: 0.16, h }), bg: '#FFFFFF', inks, dark: false, neutral: '#E6E6E6' });
    assert.ok(peak(capped) <= 0.17, `capped peak ${peak(capped).toFixed(3)} falls under the house threshold the test above holds`);
  });

  test('each diverging half stays at or under its own house chroma, within DIV_BALANCE of the other', () => {
    for (const [a, b] of [['#B5001F', '#3E6FB0'], ['#7A4E63', '#5E7A5A'], ['#2572A4', '#C99A2E']]) {
      const [ca, cb] = R.divChroma(a, b);
      assert.ok(ca <= hexToOklch(a).C + 1e-9 && cb <= hexToOklch(b).C + 1e-9, `${a}/${b}: never louder than the house`);
      assert.ok(Math.max(ca, cb) / Math.min(ca, cb) <= R.DIV_BALANCE + 1e-9, `${a}/${b}: balanced`);
    }
  });

  test('failing arm: the equal-chroma rule this replaced lifts a muted pair over its house and is caught', () => {
    const old = (a, b) => { const c = Math.min(hexToOklch(a).C, hexToOklch(b).C); return Math.min(0.16, Math.max(0.12, c)); };
    const [a, b] = ['#7A4E63', '#5E7A5A']; // a concrete-like plum and sage, both near C 0.07
    assert.ok(old(a, b) > hexToOklch(a).C + 0.02, 'the old rule painted louder than the house');
    const [ca] = R.divChroma(a, b);
    assert.ok(ca <= hexToOklch(a).C + 1e-9);
  });

  test('a quiet pair is lifted only as far as legibility needs, never past DIV_LEGIBLE', () => {
    const [a, b] = ['#7A4E63', '#6E5C7E']; // two close, quiet hues: house chroma alone reads alike
    const ramp = R.divergingRamp({ low: a, high: b, empty: '#E7E2D9', bg: '#FAF7F0', inks, dark: false }).map((s) => s.color);
    const ends = [ramp[0], ramp[8]].map((x) => hexToOklch(x).C);
    assert.ok(Math.max(...ends) <= R.DIV_LEGIBLE + 0.005, 'never past the lift ceiling');
    const mirror = Math.min(...[1, 2, 3, 4].map((k) => oklabDistance(ramp[k - 1], ramp[9 - k])));
    assert.ok(mirror >= R.MIN_MIRROR_DE || Math.max(...ends) >= R.DIV_LEGIBLE * R.chromaArc(1) - 0.01,
      `mirrored ${mirror.toFixed(3)}: legible, or lifted to the ceiling`);
  });
});
