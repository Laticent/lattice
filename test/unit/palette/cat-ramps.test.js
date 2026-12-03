/**
 * Unit: the categories and the two ramps every theme carries at 1.0 (token system T4, #3562;
 * engineering/decisions/2026-11-27-token-system-1-0.md §8.2).
 *
 *   1. TWELVE STRONG SOLIDS. Every palette that owns a chart cycle declares `--chart-cat1` … `--chart-cat12`, and slots
 *      9-12 meet the bar slots 1-8 meet (chart-solids.test.js): white text (`--on-mark`) at 7:1 on the light face and
 *      4.5:1 on the dark one, and the solid stands 3:1 off the slide on both, so it can be a bar, a line or a box.
 *   2. ONE HUE PER SLOT. A category's strong, pale, text and ink tiers are one hue (the 2026-07-15 categorical
 *      contract). A tier that carries color sits within `HUE_TOL` of its solid's hue, on both faces. A gray tier has no
 *      hue to disagree with; a slot whose solid is a gray (onyx, the a11y palettes) is told apart by texture instead.
 *   3. NEW SLOTS STAY APART. Slots 9-12 stand at least a just-noticeable step (OKLab) from every other slot, on both
 *      faces, and never closer than they were first solved (a raise-only table). The texture-first palettes are exempt,
 *      as in cat-adjacency-floor.test.js.
 *   4. TWO RAMPS. Every base palette declares `--seq-1..5` / `--on-seq-1..5` and `--div-1..5` / `--on-div-1..5`; every
 *      step carries its ink at 4.5:1; the sequential steps climb away from the slide; the diverging middle (3) is the
 *      step nearest the slide and its two ends stand apart; and each `--seq-N` is the color the heatmap paints at
 *      stop N, so a renderer that reads the ramp paints what it paints today.
 *
 * If this fails on a value, re-run `node tools/curate-chart-solids.js` (with `--ramps` for the ramps), then
 * `node tools/derive-chart-cat-ink.js` and `node tools/derive-cat-ink.js`. Do not lower a bar.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { resolveTokenExpr } = require('../../../lib/core/resolve-token-expr.js');
const { contrastRatio, hexToOklch, oklabDistance } = require('../../../lib/core/color.js');
const { declaredVars, paletteSource, rampPalettes, chartCyclePalettes, rampSide } = require('../../../tools/derive-chart-cat-ink.js');
const { mergedVars, listAllThemes } = require('../../../tools/composed-contrast.js');

const SLOTS = 12;
const HUE_TOL = 12; // the solver re-hues past 10; the ink solve moves hue up to 2.6 (derive-*-ink reports)
const SOLID_CHROMATIC = 0.015;
const CHROMATIC = 0.015;
const TEXTURE_FIRST = new Set(['a11y-achromatopsia', 'a11y-base', 'a11y-deuteranopia', 'a11y-protanopia', 'a11y-tritanopia', 'onyx', 'concrete']);
const FACES = [false, true];
/** About one just-noticeable difference in OKLab. A palette whose own slots 1-8 already sit closer is held to those. */
const JND = 0.02;
/**
 * The closest any of slots 9-12 sits to another slot, either face, as first solved (2026-12-03). Raise-only. Twelve
 * deep solids that all carry white at 7:1 share a narrow band, so these sit under each palette's closest pair among
 * slots 1-8 where the band is full (carbone, magnolia); past six a chart repeats nothing it can avoid anyway
 * (`parseSeries` caps Cartesian charts at six), and past twelve the texture channel tells repeats apart.
 */
const NEW_SLOT_FROZEN = new Map([
  ['ardesia', 0.0198], ['atelier', 0.0454], ['brina', 0.0349], ['burgundy', 0.0311], ['carbone', 0.0610],
  ['carta', 0.0450], ['crepuscolo', 0.0427], ['cuoio', 0.0441], ['indaco', 0.0450], ['laguna', 0.0252],
  ['magnolia', 0.0353], ['mustard', 0.0501],
]);
const face = (dark) => (dark ? 'dark' : 'light');
const isHex = (v) => /^#[0-9a-f]{6}$/i.test(String(v).trim());
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

const palettes = rampPalettes();
const owners = chartCyclePalettes();
const vars = Object.fromEntries(palettes.map((t) => [t, declaredVars(paletteSource(t))]));
const read = (t, token, dark) => {
  const v = vars[t][token] === undefined ? undefined : resolveTokenExpr(vars[t][token], vars[t], dark);
  return isHex(v) ? v : null;
};

describe('twelve strong category solids', () => {
  test('every theme, base and dark variant, resolves all twelve solids on both faces', () => {
    const missing = [];
    for (const theme of listAllThemes()) {
      const v = mergedVars(theme);
      for (let n = 1; n <= SLOTS; n += 1) {
        for (const dark of FACES) if (!isHex(resolveTokenExpr(v[`chart-cat${n}`], v, dark))) missing.push(`${theme} --chart-cat${n} ${face(dark)}`);
      }
    }
    assert.deepEqual(missing, []);
  });

  test('slots 9-12 carry the one ink and stand off the slide', () => {
    const bad = [];
    for (const t of owners) {
      for (const dark of FACES) {
        const ink = read(t, 'on-mark', dark);
        const bg = read(t, 'bg', dark);
        for (let n = 9; n <= SLOTS; n += 1) {
          const solid = read(t, `chart-cat${n}`, dark);
          const text = contrastRatio(solid, ink);
          const off = contrastRatio(solid, bg);
          if (text < (dark ? 4.5 : 7)) bad.push(`${t} ${face(dark)} slot ${n}: ink ${text.toFixed(2)}:1`);
          if (off < 3) bad.push(`${t} ${face(dark)} slot ${n}: ${off.toFixed(2)}:1 off the slide`);
        }
      }
    }
    assert.deepEqual(bad, []);
  });
});

describe('one hue per slot', () => {
  test('every colored tier of a category sits on its solid\'s hue, on both faces', () => {
    const bad = [];
    for (const t of owners) {
      for (let n = 1; n <= SLOTS; n += 1) {
        const slot = FACES.map((d) => hexToOklch(read(t, `chart-cat${n}`, d))).sort((a, b) => b.C - a.C)[0];
        if (slot.C < SOLID_CHROMATIC) continue;
        for (const token of [`chart-cat${n}`, `chart-cat${n}-ink`, `cat-${n}-fill`, `cat-${n}-mark`, `cat-${n}-ink`]) {
          for (const dark of FACES) {
            const x = read(t, token, dark);
            if (!x) { bad.push(`${t} --${token} ${face(dark)} did not resolve`); continue; }
            const o = hexToOklch(x);
            if (o.C >= CHROMATIC && hueGap(o.h, slot.h) > HUE_TOL) {
              bad.push(`${t} slot ${n} --${token} ${face(dark)} ${x}: hue ${Math.round(o.h)}, the solid's is ${Math.round(slot.h)}`);
            }
          }
        }
      }
    }
    assert.deepEqual(bad, []);
  });

  test('slots 9-12 are never closer than a just-noticeable step, and never closer than they were', () => {
    const bad = [];
    for (const t of owners.filter((x) => !TEXTURE_FIRST.has(x))) {
      let floor = Infinity;
      let least = Infinity;
      for (const dark of FACES) {
        const s = Array.from({ length: SLOTS }, (_, i) => read(t, `chart-cat${i + 1}`, dark));
        for (let i = 0; i < 8; i += 1) for (let j = i + 1; j < 8; j += 1) floor = Math.min(floor, oklabDistance(s[i], s[j]));
        for (let i = 8; i < SLOTS; i += 1) for (let j = 0; j < SLOTS; j += 1) if (j !== i) least = Math.min(least, oklabDistance(s[i], s[j]));
      }
      const bar = Math.min(JND, floor);
      if (least < bar - 0.002) bad.push(`${t}: a new slot sits ${least.toFixed(4)} from another, under ${bar.toFixed(4)}`);
      if (!NEW_SLOT_FROZEN.has(t)) bad.push(`${t}: no frozen distance; add it to NEW_SLOT_FROZEN`);
      else if (least < NEW_SLOT_FROZEN.get(t) - 0.002) bad.push(`${t}: a new slot eroded from ${NEW_SLOT_FROZEN.get(t)} to ${least.toFixed(4)}`);
    }
    assert.deepEqual(bad, []);
  });
});

describe('the two ramps', () => {
  const steps = [1, 2, 3, 4, 5];

  test('every base palette declares both ramps, and every theme resolves them', () => {
    const missing = [];
    for (const theme of listAllThemes()) {
      const v = mergedVars(theme);
      for (const r of ['seq', 'div']) {
        for (const n of steps) {
          for (const token of [`${r}-${n}`, `on-${r}-${n}`]) {
            for (const dark of FACES) if (!isHex(resolveTokenExpr(v[token], v, dark))) missing.push(`${theme} --${token} ${face(dark)}`);
          }
        }
      }
    }
    assert.deepEqual(missing, []);
  });

  test('every step carries its ink at 4.5:1', () => {
    const bad = [];
    for (const t of palettes) {
      for (const dark of FACES) {
        for (const r of ['seq', 'div']) {
          for (const n of steps) {
            const c = contrastRatio(read(t, `${r}-${n}`, dark), read(t, `on-${r}-${n}`, dark));
            if (c < 4.5) bad.push(`${t} ${face(dark)} --${r}-${n}: ${c.toFixed(2)}:1`);
          }
        }
      }
    }
    assert.deepEqual(bad, []);
  });

  test('the sequential ramp climbs away from the slide, step by step', () => {
    const bad = [];
    for (const t of palettes) {
      for (const dark of FACES) {
        const bg = read(t, 'bg', dark);
        const off = steps.map((n) => contrastRatio(read(t, `seq-${n}`, dark), bg));
        for (let i = 1; i < off.length; i += 1) if (!(off[i] > off[i - 1])) bad.push(`${t} ${face(dark)}: step ${i + 1} ${off[i].toFixed(2)} <= step ${i} ${off[i - 1].toFixed(2)}`);
      }
    }
    assert.deepEqual(bad, []);
  });

  test('each sequential step is the color the heatmap paints at that stop', () => {
    const bad = [];
    for (const t of palettes) {
      for (const dark of FACES) {
        const side = rampSide(vars[t], dark);
        for (const n of steps) {
          const painted = resolveTokenExpr(`color-mix(in oklab, ${side.hue} ${vars[t][`heatmap-step${n}`]}, ${side.anchor})`, vars[t], dark);
          const d = oklabDistance(painted, read(t, `seq-${n}`, dark));
          if (d > 0.002) bad.push(`${t} ${face(dark)} --seq-${n} is ${d.toFixed(4)} from the heatmap's stop ${n}`);
          const ink = read(t, `heatmap-step${n}-ink`, dark);
          if (ink && ink.toUpperCase() !== read(t, `on-seq-${n}`, dark).toUpperCase()) bad.push(`${t} ${face(dark)} --on-seq-${n} is not the heatmap's stop-${n} ink`);
        }
      }
    }
    assert.deepEqual(bad, []);
  });

  test('the diverging middle is the step nearest the slide, and its two ends stand apart', () => {
    const bad = [];
    for (const t of palettes) {
      for (const dark of FACES) {
        const bg = read(t, 'bg', dark);
        const off = steps.map((n) => contrastRatio(read(t, `div-${n}`, dark), bg));
        if (Math.min(...off) !== off[2]) bad.push(`${t} ${face(dark)}: the middle is not the step nearest the slide (${off.map((x) => x.toFixed(2)).join(', ')})`);
        const ends = oklabDistance(read(t, 'div-1', dark), read(t, 'div-5', dark));
        if (ends < 0.09) bad.push(`${t} ${face(dark)}: the ends are ${ends.toFixed(3)} apart`);
      }
    }
    assert.deepEqual(bad, []);
  });
});
