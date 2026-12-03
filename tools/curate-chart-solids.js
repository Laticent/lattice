#!/usr/bin/env node
/**
 * Curate every theme's chart SOLIDS: one flat color per chart concept, and the ink that reads on it.
 *
 * ONE INK. Every chart fill carries WHITE text (`--on-mark`, on a category and a status alike), so two charts side by side
 * never wear two text colors (engineering/chart-styling.md §3):
 *
 *   - a CATEGORY (`--chart-catN`) or the neutral (`--chart-neutral-mark`) is a DEEP fill: 7:1 under white on the light face;
 *     on the dark face a mid-tone that white still clears at 4.6:1 and that stands off the dark slide.
 *   - a STATUS (`--pass-mark` … `--mute-mark`) is deep too, in its own hue at its own chroma: done a quiet sage, at
 *     risk a burnt orange, blocked a crimson, info a deep cyan-blue, deferred a deep gray, in two intensities
 *     (`color-intensity: muted|vivid`; vivid makes done an emerald).
 *
 * A status that shares a category's hue is told apart by what the chart family adds to it, not by its fill: every
 * status carries its drawn MARK (lib/core/status-marks.js), and the two exceptions, at risk and blocked, carry a
 * SIGNAL ring (`--warn-signal-mark`, `--fail-signal-mark`): the bright amber and coral-red, 3:1 off their fill. A
 * status drawn as a line or text paints the theme's own status ink (`--pass` … `--mute`), so it needs no seed here.
 *
 * Each move keeps a seed's hue and moves lightness (and chroma, only down, when a hue leaves the sRGB gamut). The
 * category and neutral hues are the theme's own; the status hues are the theme's own status inks (`--pass` …), with
 * each held to its band (lib/theme/chart-solids.js `HUE_BAND`; cyan is reserved for info). The a11y palettes share one
 * design: on the dark face every chart fill is BRIGHT under a near-black ink (still one ink per slide), and they solve
 * their status fills as a trio that clears every colorblind floor (test/unit/palette/cvd-trio-floor.test.js).
 *
 * A BRAND theme that curates THE STATUS TRIPLET (it declares `--pass-on-mark`; engineering/decisions/2026-11-16-status-
 * triplets.md) owns its status fills, rings and inks through tools/curate-status-triplets.js, so this tool leaves its
 * status block alone and solves only its categories and neutral. The `a11y-*` palettes are solved here as before.
 *
 * CURATED, NOT GENERATED. This rewrites the seed literals in the theme file that OWNS them. It is not part of
 * `npm run build`; the palette gates (test/unit/palette/chart-solids.test.js, chart-one-ink.test.js) hold every
 * theme to the bar, so a value an author hand-tunes afterwards stays tuned as long as it clears them. After a run,
 * regenerate the category inks with `node tools/derive-chart-cat-ink.js`.
 *
 * Usage:
 *   node tools/curate-chart-solids.js            # write every solid
 *   node tools/curate-chart-solids.js --report   # print what would change, write nothing
 *   node tools/curate-chart-solids.js --ramps    # re-solve the ramps a palette already declares
 */

const fs = require('node:fs');
const path = require('node:path');
const { resolveTokenExpr } = require('../lib/core/resolve-token-expr');
const { contrastRatio, ensureContrast, hexToOklch, oklchToHex, oklabDistance, relativeLuminance, hexToRgb } = require('../lib/core/color.js');
const lum = (hex) => relativeLuminance(hexToRgb(hex));
const { themeChain } = require('../lib/theme/chain.mjs');
const { simulate, SIMULATED_TYPES, ACHROMATOPSIA } = require('../lib/theme/cvd.js');
const { THEME_EDGES } = require('../lib/theme/edges.generated.mjs');

const ROOT = path.join(__dirname, '..');
const THEMES_DIR = path.join(ROOT, 'themes');
const FAMILY = path.join(ROOT, 'lib', 'plugins', 'chart-family', 'chart-family.styles.css');

/** The solvers and their bars are shared with the Studio's generator (lib/theme/chart-solids.js). */
const { deepFill, midFill, brightFill, solveStatusSet, divergingRamp, divergingEnds, DARK_INK, TEXT_ON_SOLID, CAT_DARK } = require('../lib/theme/chart-solids.js');
const { rampFor, rampSide, rampPalettes, heatmapAnchor, RAMP_END } = require('./derive-chart-cat-ink.js');

/** Twelve category solids (token note §8.2): slots 1-8 were curated first; 9-12 are seeded once by `slotSeed` below. */
const CATS = Array.from({ length: 12 }, (_, i) => `chart-cat${i + 1}`);
/** A tier under this OKLCH chroma is a gray, and a gray has no hue to agree or disagree with. A pale tier at C 0.02 still
 * reads as a tint (cuoio's light fills), so the line sits low. */
const CHROMATIC = 0.015;
/** A deep SOLID shows its hue at a lower chroma than a pale tier does: ardesia's olive solid is C 0.022 and reads olive. */
const SOLID_CHROMATIC = 0.015;
/** A tier within this many degrees of its slot's hue is the slot's hue: only a real break is re-hued. */
const HUE_TOL = 10;
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const LITERAL_PAIR = /^light-dark\(\s*(#[0-9a-fA-F]{6})\s*,\s*(#[0-9a-fA-F]{6})\s*\)$/;
const NEUTRAL = 'chart-neutral-mark';
const ON_SOLID = 'on-mark';
const TRIO = ['pass', 'warn', 'fail'];
const STATES = [...TRIO, 'info', 'mute'];
const FILL = (s) => `${s}-mark`;
const VIVID = (s) => `${s}-vivid-mark`;
/** Every status seed a trio-owning theme declares. `--mute-mark` has no vivid: a neutral has no intensity. */
const SIGNAL_OF = (s) => `${s}-signal-mark`;
const STATUS_SEEDS = [...STATES.map(FILL), ...['pass', 'warn', 'fail', 'info'].map(VIVID), ...['warn', 'fail'].map(SIGNAL_OF)];
/** Retired: amber is no longer the one status with its own ink; a status ink is `--on-mark`, and a status line or
 * text is the slide ink, so neither keeps a token of its own. */
const RETIRED = ['on-warn', 'on-warn-vivid', 'on-status', ...STATES.map((s) => `${s}-solid-edge`)];

/**
 * THE THEME'S CHARACTER, so a status set is on brand rather than one set for every palette. Two measurements of the
 * theme's own palette:
 *   - STRENGTH: its categories' mean light-face chroma against a typical 0.11, held to 0.75-1.2. A quiet palette
 *     (ardesia, onyx) gets calmer status fills, a saturated one (carbone, indaco) richer ones.
 *   - WARMTH: pass and fail lean 20% of the way toward the theme's accent hue, at most 18 degrees, so a leather
 *     palette's green is olive-sage and a frost palette's red is a cool rose. Warn does not lean, and an achromatic
 *     accent (chroma under 0.05) leans nothing. Each hue is then held to its band (`HUE_BAND`).
 */
const TYPICAL_CHROMA = 0.11;
const STRENGTH = [0.75, 1.2];
const LEAN = 0.2;
const LEAN_MAX = 18;
function lean(h, toward) {
  const d = ((toward - h + 540) % 360) - 180;
  return (h + Math.max(-LEAN_MAX, Math.min(LEAN_MAX, d * LEAN)) + 360) % 360;
}
const WHITE = '#FFFFFF';

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const isHex = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());
const inGamut = (x, C) => Math.abs(hexToOklch(x).C - C) <= 0.012;

/** Every declaration in the engine base, the chart family's defaults, and the theme's chain, in cascade order. */
function declaredVars(theme) {
  const files = [
    path.join(ROOT, 'lib', 'base', 'base.tokens.css'),
    FAMILY,
    ...themeChain(theme, THEME_EDGES).map((n) => path.join(THEMES_DIR, n, `${n}.css`)),
  ].filter((f) => fs.existsSync(f));
  const vars = {};
  for (const css of files.map((f) => fs.readFileSync(f, 'utf8'))) {
    for (const m of stripComments(css).matchAll(/--([a-zA-Z0-9-]+)\s*:\s*([^;}]+)[;}]/g)) vars[m[1]] = m[2].trim();
  }
  return vars;
}

/** The chart family names each category seed's ENGINE default inside its consumer; a theme with no seed paints it. */
function familyDefault(seed) {
  const css = stripComments(fs.readFileSync(FAMILY, 'utf8'));
  const m = css.match(new RegExp(`var\\(--${seed},\\s*(light-dark\\([^;]*?\\))\\)\\s*;`));
  return m ? m[1] : null;
}





/**
 * THE COLORBLIND TRIO (the a11y palettes only). The three status fills, bright under the ink, as far apart under the
 * palette's OWN condition as its floor asks (the gate's rule, cvd-trio-floor.test.js), each as close to its own hue as that allows.
 */
const cvdFloor = (type) => (type === ACHROMATOPSIA ? 0.11 : 0.15);
const FLOOR_MARGIN = 1.02;
/** The pair distance under the palette's OWN condition, as a multiple of that condition's floor. */
function floorMultiple(a, b, type) {
  return oklabDistance(simulate(a, type), simulate(b, type)) / cvdFloor(type);
}
/**
 * THE COLORBLIND TRIO (the a11y palettes only): pass, warn and fail, each deep under white at `min` and 3:1 off the
 * slide (`surfaces`: a fill stands off the slide by itself, chart-solids.test.js), as far apart under the palette's own condition as its floor
 * asks, and each as close to the scheme's own fill (`aim`) as that allows.
 *
 * `ordered` asks for pass lighter than warn lighter than fail, by luminance. A monochromacy reads a status by its
 * lightness alone, so on its light face the risk matrix's bands (low pass, medium warn, high fail, then critical a
 * step past fail) must darken in that order (engineering/decisions/2026-11-16-status-triplets.md § 4, Achromatopsia's light ramp).
 */
function solveCvdTrio(hue, aim, min, type, surfaces, ink = WHITE, ordered = false) {
  if (!SIMULATED_TYPES.includes(type)) throw new Error(`unknown condition ${type}`);
  const candidates = (s) => {
    const out = [];
    for (let L = 0.2; L <= 0.99; L += 0.01) {
      for (let C = 0; C <= 0.24; C += 0.02) {
        const x = oklchToHex({ L, C, h: hue[s] });
        if (C > 0.012 && !inGamut(x, C)) continue;
        if (contrastRatio(x, ink) >= min && surfaces.every((bg) => contrastRatio(x, bg) >= 3.05)) out.push([x.toUpperCase(), oklabDistance(x, aim[s])]);
      }
    }
    return out.sort((p, q) => p[1] - q[1]);
  };
  const P = candidates('pass'); const W = candidates('warn'); const F = candidates('fail');
  let best = null;
  for (const [p, dp] of P) {
    for (const [f, df] of F) {
      if (best && dp + df >= best.cost) continue;
      const pf = floorMultiple(p, f, type);
      if (pf < FLOOR_MARGIN) continue;
      if (ordered && !(lum(p) > lum(f))) continue;
      for (const [w, dw] of W) {
        if (ordered && !(lum(p) > lum(w) && lum(w) > lum(f))) continue;
        const cost = dp + dw + df;
        if (best && cost >= best.cost) break;
        if (Math.min(pf, floorMultiple(p, w, type), floorMultiple(w, f, type)) >= FLOOR_MARGIN) { best = { cost, pass: p, warn: w, fail: f }; break; }
      }
    }
  }
  if (!best) throw new Error(`no status trio clears the ${type} floor at ${min}:1 under ${ink}`);
  return best;
}

/**
 * THE SEED OF A NEW SLOT (9-12), chosen once. A colorblind palette keeps the slot's own light mark: its cycle was built
 * for its reader. A slot with no hue (a monochrome palette's grays) takes the gray lightness farthest from the grays
 * before it. A brand palette keeps the slot's existing hue (from its fill or mark, either face) whose solid stands
 * farthest from every solid before it, if that is at least as far as the palette's own closest pair among slots 1-8;
 * otherwise it takes the hue whose solid stands farthest. The seed carries the median chroma of the slots before it,
 * so a quiet palette's new slots are as quiet as its old ones.
 */
function slotSeedFor(n, { raw, R, a11y, strongLight, strongDark, theme }) {
  const val = (t, dark) => (raw[t] ? R(raw[t], dark) : null);
  const mark = val(`cat-${n}-mark`, false);
  const tiers = [`cat-${n}-mark`, `cat-${n}-fill`].flatMap((t) => [val(t, false), val(t, true)]).filter(isHex);
  const chromatic = tiers.filter((x) => hexToOklch(x).C >= CHROMATIC);
  if (a11y) {
    if (!isHex(mark)) throw new Error(`${theme}: --cat-${n}-mark did not resolve, so slot ${n} has no seed`);
    return mark;
  }
  if (!chromatic.length) {
    // A gray slot (onyx): every deep gray under white is one gray unless lightness keeps them apart, so it takes the
    // lightness farthest from every gray solid before it, between 13:1 and 9.4:1 under white, the band whose
    // dark-face mirrors stay apart.
    const grays = strongLight.slice(0, n - 1).map(hexToOklch).filter((o) => o.C < CHROMATIC).map((o) => o.L);
    // The floor: a gray deeper than 13:1 under white mirrors to the same dark-face tone as every gray past it (`midFill`).
    // The ceiling: a gray lighter than 9.4:1 under white mirrors to the dark face's lightest tone, the same for all.
    const top = hexToOklch(deepFill('#808080', 9.4)).L;
    let floor = top;
    while (floor > 0.05 && contrastRatio(oklchToHex({ L: floor - 0.005, C: 0, h: 0 }), WHITE) < 13) floor -= 0.005;
    let best = floor;
    const room = (L) => Math.min(...grays.map((g) => Math.abs(g - L)), Infinity);
    for (let L = floor; L <= top; L += 0.005) if (room(L) > room(best) + 1e-9) best = L;
    return oklchToHex({ L: best, C: 0, h: 0 }).toUpperCase();
  }
  const before = strongLight.slice(0, n - 1);
  const chromas = before.map(hexToOklch).filter((o) => o.C >= CHROMATIC).map((o) => o.C).sort((a, b) => a - b);
  const C = chromas.length ? chromas[Math.floor(chromas.length / 2)] : 0.12;
  const seedAt = (h) => oklchToHex({ L: 0.45, C, h }).toUpperCase();
  // Distance is measured between the SOLIDS the seed becomes, on both faces, so it is the separation a reader sees.
  const room = (h) => {
    const light = deepFill(seedAt(h));
    const dark = midFill(light, CAT_DARK);
    return Math.min(...before.map((x, i) => Math.min(oklabDistance(light, x), oklabDistance(dark, strongDark[i]))));
  };
  // The bar a new slot must clear: the palette's own closest pair among the slots it curated first (1-8), so slots
  // 9-12 are never the least distinct pair in a palette that was not already that tight.
  const first = before.slice(0, 8);
  let floor = Infinity;
  for (let i = 0; i < first.length; i += 1) for (let j = i + 1; j < first.length; j += 1) {
    floor = Math.min(floor, oklabDistance(first[i], first[j]), oklabDistance(strongDark[i], strongDark[j]));
  }
  const own = chromatic.map((x) => hexToOklch(x).h).sort((a, b) => room(b) - room(a))[0];
  if (room(own) >= floor) return seedAt(own);
  let h = own;
  for (let k = 0; k < 360; k += 2) if (room(k) > room(h) + 1e-9) h = k;
  return seedAt(h);
}

/**
 * ONE HUE PER SLOT (engineering/decisions/2026-07-15-categorical-token-contract.md: fill and mark are tiers of ONE hue).
 * A slot's hue is its solid's (the face with more chroma). Every pale (`--cat-N-fill`) or text (`--cat-N-mark`) arm that strays more than
 * `HUE_TOL` from it turns to that hue at its own lightness and chroma (chroma gives way only at the sRGB gamut), then
 * moves lightness only as far as it must to keep the contrast the arm had against its ink, and a mark against the
 * slide. A gray arm, a slot whose solid is a gray, and a tier the theme writes as anything but two literals are left
 * alone. Re-run `node tools/derive-cat-ink.js` after, which re-solves `--cat-N-ink` from the marks.
 */
function oneHue({ raw, R, own, owns, strongLight, strongDark }) {
  const out = {};
  const awayFrom = (x, ink) => (hexToOklch(ink).L > hexToOklch(x).L ? 'darken' : 'lighten');
  const keep = (y, x, ink, floor) => {
    if (!isHex(ink)) return y;
    const target = Math.min(floor, contrastRatio(x, ink));
    return ensureContrast(y, ink, target, awayFrom(y, ink)).toUpperCase();
  };
  strongLight.forEach((strong, i) => {
    // The slot's hue is read off whichever face of its solid carries more chroma: a quiet palette's deep light solid
    // can sit just under `CHROMATIC` while its dark face plainly has a hue (ardesia's olive, atelier's verdigris).
    const slot = [strong, strongDark[i]].map(hexToOklch).sort((a, b) => b.C - a.C)[0];
    if (slot.C < SOLID_CHROMATIC) return;
    for (const tier of ['fill', 'mark']) {
      const token = `cat-${i + 1}-${tier}`;
      const m = owns(token) && (own.match(new RegExp(`--${token}\\s*:\\s*([^;]+);`)) || [])[1]?.trim().match(LITERAL_PAIR);
      if (!m) continue;
      const arms = [m[1], m[2]].map((x, dark) => {
        const o = hexToOklch(x);
        if (o.C < CHROMATIC || hueGap(o.h, slot.h) <= HUE_TOL) return x.toUpperCase();
        let y = oklchToHex({ L: o.L, C: o.C, h: slot.h }).toUpperCase();
        y = keep(y, x, R(raw[tier === 'fill' ? 'cat-on-fill' : 'cat-on-mark'], !!dark), 4.5);
        if (tier === 'mark') y = keep(y, x, R(raw.bg, !!dark), 3);
        return y;
      });
      if (arms[0] !== m[1].toUpperCase() || arms[1] !== m[2].toUpperCase()) out[token] = `light-dark(${arms[0]}, ${arms[1]})`;
    }
  });
  return out;
}

/** Solve one theme's solids from its own chain. Returns { seed: value } for every seed the theme should declare. */
function solveTheme(theme) {
  const raw = declaredVars(theme);
  const own = stripComments(fs.readFileSync(path.join(THEMES_DIR, theme, `${theme}.css`), 'utf8'));
  const owns = (seed) => new RegExp(`--${seed}\\s*:`).test(own);
  const R = (expr, dark) => resolveTokenExpr(expr, raw, dark);
  const out = {};
  const arm = (seed, dark) => {
    const expr = raw[seed] ?? familyDefault(seed);
    const v = expr && R(expr, dark);
    if (!isHex(v)) throw new Error(`${theme}: --${seed} did not resolve (${dark ? 'dark' : 'light'})`);
    return v;
  };

  // Categories and the neutral: deep under white on the light face, the matching mid-tone on the dark face. A colorblind
  // palette's dark face is BRIGHT under the near-black ink (lib/theme/chart-solids.js `DARK_INK`): its own hue at 7:1,
  // and a gray mirrored in lightness, so a monochrome palette's grays keep their spacing.
  const a11y = theme.startsWith('a11y-');
  const brightFace = (light) => {
    const { h, C, L } = hexToOklch(light);
    if (C >= 0.02) return brightFill(h, C, DARK_INK, TEXT_ON_SOLID);
    const floor = hexToOklch(brightFill(h, C, DARK_INK, TEXT_ON_SOLID)).L;
    return oklchToHex({ L: Math.min(0.97, Math.max(floor, 1.12 - L)), C, h }).toUpperCase();
  };
  // A theme that owns a cycle owns all twelve slots: 9-12 are seeded once (`slotSeed`), then curated like the rest.
  const ownsCycle = owns(CATS[0]);
  const strongLight = [];
  const strongDark = [];
  const slotSeed = (n) => slotSeedFor(n, { raw, R, a11y, strongLight, strongDark, theme });
  for (const seed of [...CATS, NEUTRAL]) {
    const n = CATS.indexOf(seed) + 1;
    if (n && !owns(seed) && !(ownsCycle && n > 8)) continue;
    const light = deepFill(n && !owns(seed) ? slotSeed(n) : arm(seed, false));
    const dark = a11y ? brightFace(light) : midFill(light, CAT_DARK);
    if (n) { strongLight[n - 1] = light; strongDark[n - 1] = dark; }
    out[seed] = `light-dark(${light}, ${dark})`;
  }
  Object.assign(out, oneHue({ raw, R, own, owns, strongLight, strongDark }));
  out[ON_SOLID] = a11y ? `light-dark(${WHITE}, ${DARK_INK})` : WHITE;

  // Status: only a theme that owns its trio declares fills; one that inherits wears its owner's. One ink: the status
  // fills carry `--on-mark`, the same ink as the categories. A colorblind palette always declares its set, `a11y-base` included: it turns the dark face around
  // (bright fills under a near-black ink), so the brand set it would inherit from its parent would carry the wrong ink.
  const triplet = !a11y && owns('pass-on-mark');
  if ((owns('pass') || a11y) && !triplet) {
    const darkFace = [R(raw.bg, true), R(raw['bg-alt'], true)].filter(isHex);
    const hue = Object.fromEntries(['pass', 'warn', 'fail', 'info', 'mute'].map((s) => [s, hexToOklch(arm(s, false)).h]));
    const accent = R(raw.accent, false);
    if (!a11y && isHex(accent) && hexToOklch(accent).C >= 0.05) for (const s of ['pass', 'fail']) hue[s] = lean(hue[s], hexToOklch(accent).h);
    const meanC = CATS.slice(0, 6).reduce((sum, seed) => sum + hexToOklch(arm(seed, false)).C, 0) / 6;
    const strength = a11y ? 1 : Math.min(STRENGTH[1], Math.max(STRENGTH[0], meanC / TYPICAL_CHROMA));
    const darkInk = a11y ? DARK_INK : WHITE;
    let set = solveStatusSet({ hue, strength, dark: darkFace, darkInk });
    if (a11y && theme !== 'a11y-base') {
      // A colorblind palette solves its trio against its own condition, near the scheme's own fills, on each face; the
      // trio's hues are its own (a colorblind palette picks hues for its condition, not for a band). One set serves
      // both intensities.
      const type = theme.slice('a11y-'.length);
      const trio = [false, true].map((dark) => solveCvdTrio(hue, Object.fromEntries(TRIO.map((s) => [s, set[FILL(s)][dark ? 1 : 0]])), TEXT_ON_SOLID, type, [R(raw.bg, dark)], dark ? darkInk : WHITE, !dark && type === ACHROMATOPSIA));
      const override = Object.fromEntries(TRIO.map((s) => [s, [trio[0][s], trio[1][s]]]));
      set = solveStatusSet({ hue, strength, dark: darkFace, override, darkInk });
    }
    for (const [token, [l, d]] of Object.entries(set)) out[token] = `light-dark(${l}, ${d})`;
    // A colorblind palette has one intensity: `a11y-base` aliases vivid to the solid once, and each child inherits the
    // aliases, which resolve against the child's own fills (both declare on `:root`).
    if (a11y) for (const s of ['pass', 'warn', 'fail', 'info']) {
      if (theme === 'a11y-base') out[VIVID(s)] = `var(--${FILL(s)})`;
      else delete out[VIVID(s)];
    }
  }
  return out;
}

/** Replace `--seed: <value>;` in place, keeping any trailing comment; or append the declaration after `anchor`. */
function writeSeed(css, seed, value, anchor) {
  // A declaration may share its line with another (carbone pairs fill and mark), so it starts after any space, `;` or `{`.
  const re = new RegExp(`((?:^|[\\s;{])--${seed}\\s*:\\s*)([^;]+)(;)`);
  if (re.test(css)) return css.replace(re, (_, head, _old, semi) => `${head}${value}${semi}`);
  const at = css.indexOf(anchor);
  if (at === -1) throw new Error(`no anchor ${anchor} to add --${seed} after`);
  const lineEnd = css.indexOf('\n', at);
  return `${css.slice(0, lineEnd + 1)}  --${seed}: ${value};\n${css.slice(lineEnd + 1)}`;
}

/** Remove a retired `--seed: …;` declaration and its line. */
function dropSeed(css, seed) {
  return css.replace(new RegExp(`\\n[ \\t]*--${seed}\\s*:[^;]*;[^\\n]*`), '');
}

/* ── The ramps ───────────────────────────────────────────────────────────────
 * Two five-step scales every base palette declares (token note §8.2), each step a color and the ink on it, solved
 * here ONCE and committed: a palette that already declares `--seq-1` keeps its ramps unless `--ramps` asks again,
 * so a hand-tuned step stays tuned (test/unit/palette/cat-ramps.test.js holds it to the bar).
 *   - `--seq-N` / `--on-seq-N`: the heatmap's five stops as they paint today (tools/derive-chart-cat-ink.js
 *     `rampFor`: the pole mixed into the heatmap's neutral at each stop), with the ink already solved for each.
 *   - `--div-N` / `--on-div-N`: lib/theme/chart-solids.js `divergingRamp`, ends from the palette's own solids
 *     (`divergingEnds`, seen through a colorblind palette's own condition), the heatmap's neutral in the middle.
 */
const RAMPS_BEGIN = '/* ── RAMPS — curated by tools/curate-chart-solids.js ──';
const RAMPS_END = '  /* ── end ramps ── */';

function solveRamps(theme) {
  const raw = declaredVars(theme);
  const R = (expr, dark) => resolveTokenExpr(expr, raw, dark);
  const { mixes, inks } = rampFor(theme);
  const faces = [false, true].map((dark) => {
    const side = rampSide(raw, dark);
    const seq = mixes.map((m, i) => ({
      color: R(`color-mix(in oklab, ${side.hue} ${m}%, ${side.anchor})`, dark).toUpperCase(),
      ink: (dark ? inks[i].dark : inks[i].light).toUpperCase(),
    }));
    return { dark, seq, anchor: heatmapAnchor(raw, dark) };
  });
  const solids = (dark) => CATS.slice(0, 8).map((c) => R(raw[c], dark));
  const type = theme.slice('a11y-'.length);
  const see = SIMULATED_TYPES.includes(type) ? (x) => simulate(x, type) : (x) => x;
  const [lo, hi] = divergingEnds(solids(false), see);
  const headings = [R(raw['text-heading'], false), R(raw['text-heading'], true)].filter(isHex);
  for (const f of faces) {
    const s = solids(f.dark);
    if (![...s, f.anchor].every(isHex)) throw new Error(`${theme}: a solid or --muted-mark did not resolve for the ramps`);
    f.div = divergingRamp({ low: s[lo - 1], high: s[hi - 1], mid: f.anchor, inks: headings });
  }
  return { faces, ends: [lo, hi] };
}

function renderRamps({ faces, ends }) {
  const [L, D] = faces;
  const pair = (a, b) => `light-dark(${a}, ${b})`;
  const lines = [
    `  ${RAMPS_BEGIN}`,
    '   * Five steps each, a color and the ink on it (engineering/decisions/2026-11-27-token-system-1-0.md §8.2).',
    '   * --seq-N: the heatmap\'s five stops, low to high. --div-N: 1 and 5 the two ends (categories ' + `${ends[0]} and ${ends[1]}),`,
    '   * 3 the middle. Solved once; hand-tune a step if you like, the palette gates hold it (cat-ramps.test.js). */',
  ];
  for (let i = 0; i < 5; i += 1) {
    lines.push(`  --seq-${i + 1}: ${pair(L.seq[i].color, D.seq[i].color)};`);
    lines.push(`  --on-seq-${i + 1}: ${pair(L.seq[i].ink, D.seq[i].ink)};`);
  }
  for (let i = 0; i < 5; i += 1) {
    lines.push(`  --div-${i + 1}: ${pair(L.div[i].color, D.div[i].color)};`);
    lines.push(`  --on-div-${i + 1}: ${pair(L.div[i].ink, D.div[i].ink)};`);
  }
  lines.push(RAMPS_END);
  return `${lines.join('\n')}\n`;
}

function writeRamps(css, block, theme) {
  const at = css.indexOf(RAMPS_BEGIN);
  if (at !== -1) {
    const start = css.lastIndexOf('\n', at) + 1;
    const end = css.indexOf(RAMPS_END, at) + RAMPS_END.length + 1;
    return css.slice(0, start) + block + css.slice(end);
  }
  const anchor = css.indexOf(RAMP_END);
  if (anchor === -1) throw new Error(`${theme}: no heatmap ramp block to put the ramps after`);
  const lineEnd = css.indexOf('\n', anchor) + 1;
  return css.slice(0, lineEnd) + block + css.slice(lineEnd);
}

function main() {
  const report = process.argv.includes('--report');
  const owners = fs.readdirSync(THEMES_DIR).filter((d) => {
    const f = path.join(THEMES_DIR, d, `${d}.css`);
    return fs.existsSync(f) && /--(chart-cat1|pass)\s*:/.test(stripComments(fs.readFileSync(f, 'utf8')));
  }).sort();
  let changed = 0;
  let total = 0;
  for (const theme of owners) {
    const file = path.join(THEMES_DIR, theme, `${theme}.css`);
    const before = fs.readFileSync(file, 'utf8');
    const own = stripComments(before);
    const solved = solveTheme(theme);
    let css = before;
    const mine = (seed) => new RegExp(`--${seed}\\s*:`).test(own);
    // A new category or neutral seed lands after the last chart seed the theme owns; a new status seed after its fills.
    const lastCat = [...CATS].reverse().find(mine);
    let catAnchor = lastCat ? `--${lastCat}:` : null;
    let statusAnchor = mine('fail-vivid-mark') ? '--fail-vivid-mark:' : mine('fail-mark') ? '--fail-mark:' : '--on-mark:';
    for (const [seed, value] of Object.entries(solved)) {
      const current = (own.match(new RegExp(`--${seed}\\s*:\\s*([^;]+);`)) || [])[1]?.trim();
      total += 1;
      if (current === value) continue;
      changed += 1;
      if (report) { console.log(`${theme.padEnd(20)} --${seed.padEnd(18)} ${current ?? '(new)'}  ->  ${value}`); continue; }
      const isStatus = STATUS_SEEDS.includes(seed);
      css = writeSeed(css, seed, value, isStatus ? statusAnchor : (catAnchor ?? '--on-mark:'));
      // A new seed lands after the one written before it, so the block reads in the solver's order.
      if (!current && isStatus) statusAnchor = `--${seed}:`;
      else if (!current) catAnchor = `--${seed}:`;
    }
    // A colorblind child inherits its vivid aliases from `a11y-base` (solveTheme), so it stops declaring them.
    const retired = theme.startsWith('a11y-') && theme !== 'a11y-base' ? [...RETIRED, ...['pass', 'warn', 'fail', 'info'].map(VIVID)] : RETIRED;
    for (const seed of retired) if (mine(seed)) { changed += 1; total += 1; if (!report) css = dropSeed(css, seed); }
    if (!report && css !== before) fs.writeFileSync(file, css);
  }
  console.log(`curate-chart-solids: ${owners.length} palettes, ${changed} of ${total} seeds ${report ? 'would change' : 'written'}`);
  // The ramps read the solids, so they solve after every solid above is on disk.
  const again = process.argv.includes('--ramps');
  let ramped = 0;
  for (const theme of rampPalettes()) {
    const file = path.join(THEMES_DIR, theme, `${theme}.css`);
    const css = fs.readFileSync(file, 'utf8');
    if (css.includes(RAMPS_BEGIN) && !again) continue;
    const next = writeRamps(css, renderRamps(solveRamps(theme)), theme);
    if (next === css) continue;
    ramped += 1;
    if (report) console.log(`${theme.padEnd(20)} ramps ${css.includes(RAMPS_BEGIN) ? 'would change' : '(new)'}`);
    else fs.writeFileSync(file, next);
  }
  console.log(`curate-chart-solids: ramps ${report ? 'would change' : 'written'} in ${ramped} palettes`);
}

if (require.main === module) main();

module.exports = { solveRamps, renderRamps, RAMPS_BEGIN, RAMPS_END, solveTheme, solveCvdTrio, CATS, STATES, NEUTRAL, ON_SOLID, STATUS_SEEDS };
