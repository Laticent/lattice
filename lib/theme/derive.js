/**
 * Theme Studio derivation — pure, fs-free.
 *
 * Takes a small, author-facing ESSENTIAL SET and derives the full Lattice
 * token contract (design/theming.md), CONTRAST-AWARE: every token the palette
 * gate asserts (the categorical pale/deep tiers vs. their paired ink, heading
 * on the canvases, the alarm fill vs. white) is repaired to clear WCAG AA in
 * BOTH canvas modes before it is returned. The output is a flat
 * `{ name: value }` map (names without `--`) that `lib/theme/serialize.js`
 * renders to a `themes/<name>/<name>.css` file and `lib/theme/contrast.js` audits.
 *
 * Derivation is the head start, not a cage: an author can override any derived
 * token afterwards (the studio reveals them). The model, when wired, only ever
 * proposes an ESSENTIAL SET — this deterministic core turns it into a valid,
 * complete, contrast-clean theme. No model is required to run this.
 */

const {
  hexToOklch,
  hexToRgb,
  rgbToHex,
  oklchToHex,
  relativeLuminance,
  withLightness,
  withChroma,
  mix,
  pickInk,
  ensureContrast,
  normalizeHex,
  AA,
  AA_LARGE,
  contrastRatio,
} = require('../core/color.js');
const { solveInkArm, solveInk, bestEffortInk, solveHeatmapRamp } = require('./cat-ink.js');
const { deepFill, midFill, solveStatusSet, divergingRamp, divergingEnds } = require('./chart-solids.js');

// ── The essential set (author-facing inputs) ────────────────────────────────

/** Keys an essential set must carry. */
const ESSENTIAL_KEYS = Object.freeze([
  'bg', 'bgAlt', // light surfaces
  'textHeading', 'textBody', 'textMuted', // ink trio
  'accent', 'accentSoft', // brand
  'pass', 'warn', 'fail', // semantic signals
]);

/** The categorical THREE-LAYER FLIPPING contract's per-mode tiers (design/theming.md,
 * engineering/decisions/2026-07-15-categorical-token-contract.md). Each slot is one hue
 * rendered as a flipping light-dark() pair: LIGHT = pale chromatic fill + deep mark;
 * DARK = dark jewel fill + pale mark. The inks flip with the fill so the label stays
 * legible on both, and every tier is contrast-repaired IN ITS MODE to hold ① mark-vs-bg
 * ≥ 3 (graphical), ③ ink-vs-fill ≥ 4.5 (label), fill ≠ mark. (Pre-#1022 this was a single
 * non-flipping pale/deep pair with a fixed dark ink — which left dark-mode marks ~2.7:1
 * vs the dark canvas, below the graphical floor.) */
const PALE_L = 0.9; // LIGHT fill — pale tier, perceptual L (≈ the L≈87 sRGB tier)
const DEEP_L = 0.45; // LIGHT mark — deep tier starting point; repaired vs bg + white ink
const PALE_C = 0.04; // gentle tint chroma for pale fills
const DEEP_C = 0.13; // saturated chroma for deep marks
const JEWEL_L = 0.42; // DARK fill — a dark jewel tone of the hue (reads under white ink)
const JEWEL_C = 0.12; // saturated chroma for the dark jewel fill
const PALE_MARK_L = 0.82; // DARK mark — a pale tint that reads on the dark canvas
const PALE_MARK_C = 0.085; // gentle chroma for the dark pale mark

// The number of categorical data-viz slots the ramp derives (each a flipping
// fill+mark pair). The single source for this count: the REQUIRED_TOKENS list,
// the derivation loop, AND the theme canon (lib/theme/ai.js) all read it, so the
// "N slots" the model is told can never drift from the N the engine emits.
const CATEGORICAL_COUNT = 12;

// ── Categorical ramp strategies ─────────────────────────────────────────────
// The AI proposes a NAMED strategy (lib/theme/ai.js); this is where it disposes.
// A strategy only chooses the HUE LAYOUT (and, for the mono case, a per-slot
// chroma wobble) — the lightness tiers + AA repair below are unchanged, so every
// strategy still yields a contrast-clean palette. `spectrum` reproduces the
// historical fixed 30°/45° spread exactly, so it is the no-regression default.
const RAMP_STRATEGIES = Object.freeze(['spectrum', 'analogous', 'triad', 'complementary', 'brand-mono']);
const DEFAULT_STRATEGY = 'spectrum';

const norm360 = d => (((d % 360) + 360) % 360);

/** Hue (deg) for slot `i` of `count`, given the base accent hue and strategy. */
function rampHue(strategy, baseH, i, count) {
  switch (strategy) {
    case 'analogous': {
      // A tight fan within ±50° of the accent — calm, cohesive.
      const band = 100;
      return baseH + (count <= 1 ? 0 : (i / (count - 1) - 0.5) * band);
    }
    case 'triad': {
      // Three hue families 120° apart; later rounds drift slightly to stay distinct.
      return baseH + (i % 3) * 120 + Math.floor(i / 3) * 14;
    }
    case 'complementary': {
      // The accent and its complement, split between with a gentle drift.
      return baseH + (i % 2) * 180 + Math.floor(i / 2) * 16;
    }
    case 'brand-mono': {
      // Hue locked to the accent (a tiny ± jitter only); chroma does the work.
      return baseH + (i % 2 ? 8 : -8);
    }
    default: // 'spectrum' — even spread across the full wheel (historical behavior).
      return baseH + i * (360 / count);
  }
}

/** Per-slot chroma multiplier; only `brand-mono` varies it (to keep one hue distinct). */
function rampChromaMul(strategy, i, count) {
  if (strategy !== 'brand-mono' || count <= 1) return 1;
  return 0.45 + (i / (count - 1)) * 0.7; // 0.45×…1.15× across the cycle
}

/**
 * Per-slot lightness delta. Only `brand-mono` uses it: with the hue locked to the
 * accent, chroma alone can't separate 12 slots perceptibly at a fixed lightness
 * (a single-hue cycle collapses to ~2 distinct colors). Spreading lightness ±0.07
 * across the cycle turns it into an honest light→dark single-hue ramp — the
 * distinctness comes from L, which buys far more ΔE per step here than chroma. 0
 * for every other strategy, so `spectrum` (and the rest) are byte-for-byte unchanged.
 */
function rampLightnessDelta(strategy, i, count) {
  if (strategy !== 'brand-mono' || count <= 1) return 0;
  return (i / (count - 1) - 0.5) * 0.14; // −0.07…+0.07 across the cycle
}

/** Normalize a requested strategy to a known one (forgiving; defaults to spectrum). */
function normalizeStrategy(s) {
  const v = String(s || '').toLowerCase().trim();
  return RAMP_STRATEGIES.includes(v) ? v : DEFAULT_STRATEGY;
}

/**
 * Required output token groups — the completeness contract.
 *
 * THE ADMISSION RULE, since #1457: a token belongs here when the engine reads it
 * with NO SAFE DEFAULT — no `:root` default in the base layer and no `var(…, …)`
 * fallback at the read — because then a theme that omits it does not fall back,
 * it fails visibly. `checkNoSafeDefaultTokens` (tools/check-ownership.js) computes
 * that set from the CSS and this list, so the next such token is caught by the
 * machine rather than by a render. What a miss actually looks like, measured on
 * the export path before this contract was widened:
 *
 *   --c-container / --c-container-edge   Mermaid's `clusterBkg`/`clusterBorder`
 *       read through lib/plugins/mermaid/shared/mermaid-theme-map.js, whose PDF-path reader
 *       substitutes a black sentinel that SHIPS — solid black subgraph boxes on
 *       5 of 8 slides of examples/containment-tier.md, up to 23.9% of a slide.
 *   --spectrum / --spectrum-vertical     read bare inside a `background`
 *       shorthand, so a miss invalidates the WHOLE declaration at computed-value
 *       time: `section.dark` and `.divider` lost their canvas entirely and painted
 *       near-white text on white paper.
 *   --cat-N-ink                          the one family with a fallback at every
 *       read (`var(--cat-N-ink, var(--cat-N-mark))`, gated by checkCatInkFallback),
 *       so it degrades rather than breaks — but it degrades onto a mark curated to
 *       the 3:1 GRAPHICAL floor. Sampling 200 essential sets PER RAMP STRATEGY, the
 *       share carrying at least one sub-AA categorical label is 23-34 of 200 under the
 *       four hue-spread ramps and 176 of 200 under `brand-mono` (worst 2.99:1), where a
 *       single-hue cycle puts most slots at one lightness. With the tier: 0 of 200 on
 *       every strategy. Contract, not fallback.
 */
const REQUIRED_TOKENS = Object.freeze({
  surfaces: ['bg', 'bg-alt', 'surface-inverse', 'border'],
  // `code-inline-fg` is INK, not an accent container, and that distinction is the whole
  // reason it is here. It used to be absent, with `section code` reading
  // `var(--code-inline-fg, var(--accent))` — ink falling back onto an AREA token held to no
  // text-contrast contract. That is the --cat-N-ink shape, and it shipped the same result:
  // the chip painted --accent at 4.36:1 on a card against a 4.5 floor.
  ink: ['text-display', 'text-heading', 'text-body', 'text-secondary', 'text-label', 'text-muted', 'code-inline-fg'],
  // `muted-mark` is GRAPHICAL, not ink — it is the de-emphasis tier for rules,
  // hairlines and empty/skipped marks, held to 3:1 rather than 4.5:1 (#1715).
  graphical: ['muted-mark'],
  accent: ['accent', 'accent-soft', 'on-accent', 'on-accent-soft', 'accent-soft-body'],
  semantic: ['pass', 'fail', 'warn', 'info', 'mute', 'on-mark', 'pass-mark', 'warn-mark', 'fail-mark', 'info-mark', 'mute-mark', 'pass-vivid-mark', 'warn-vivid-mark', 'fail-vivid-mark', 'info-vivid-mark', 'warn-signal-mark', 'fail-signal-mark', 'pass-bg', 'fail-bg', 'warn-bg'],
  dark: [
    'scheme-dark-bg', 'scheme-dark-bg-alt', 'scheme-dark-border',
    'scheme-dark-text-heading', 'scheme-dark-text-body', 'scheme-dark-text-display',
    'scheme-dark-text-secondary', 'scheme-dark-text-label', 'scheme-dark-text-muted',
    'scheme-dark-muted-mark',
  ],
  categorical: [
    ...Array.from({ length: CATEGORICAL_COUNT }, (_, i) => `cat-${i + 1}-fill`),
    ...Array.from({ length: CATEGORICAL_COUNT }, (_, i) => `cat-${i + 1}-mark`),
    // The ON-CANVAS ink tier: the slot's hue as TEXT on --bg / --bg-alt, solved
    // by lib/theme/cat-ink.js — the same recipe tools/derive-cat-ink.js writes
    // into the hand-authored palettes.
    ...Array.from({ length: CATEGORICAL_COUNT }, (_, i) => `cat-${i + 1}-ink`),
    'cat-on-fill', 'cat-on-mark',
    // diagram-structural (flipped to canonical, group 2 — ADR §11.3)
    'diagram-stroke', 'diagram-line', 'diagram-accent-warm',
  ],
  // The heatmap's quantized ramp: five stop positions and the ink solved against
  // the fill each stop paints. Here rather than on a var() fallback for the reason
  // the note above `code-inline-fg` gives — ink that falls back onto a token held
  // to no text contract is the --cat-N-ink shape, and this ink sits on a SATURATED
  // FILL, where --text-body is not merely untested but wrong by construction.
  heatmap: [
    ...Array.from({ length: 5 }, (_, i) => `heatmap-step${i + 1}`),
    ...Array.from({ length: 5 }, (_, i) => `heatmap-step${i + 1}-ink`),
  ],
  // Containment — two nested structural surfaces (flowchart cluster, sankey area,
  // kanban column / a box nested in one), each with its own edge and label ink.
  // No engine default at all, and Mermaid reads the first two through the export
  // path's black sentinel, so an omission is a solid black box rather than a
  // missing tint.
  containment: [
    'c-container', 'c-subcontainer',
    'c-container-edge', 'c-subcontainer-edge',
    'c-on-container', 'c-on-subcontainer',
  ],
  // The brand ribbon. `--spectrum` rides inside `background:` shorthands, where a
  // miss takes the whole declaration down with it; `--spectrum-end` is the curated
  // endpoint the `spectrum: duo` register reads.
  spectrum: ['spectrum', 'spectrum-vertical', 'spectrum-end'],
  // The sequential ramp's anchor. This one is NOT here because a miss is
  // undefined — `base.tokens.css` declares `--seq-500: var(--accent)` and the
  // other nine stops derive from it, so a generated theme without an anchor
  // still paints. It is here because that fallback is the DEFECT: the dark
  // --accent is near-white on a near-black canvas by design, and with the
  // canvas-relative poles (#1697) --seq-600..900 climb toward WHITE from a
  // value already there, so the tiers land 1.08-1.90:1 apart (OKLab
  // 0.025-0.173) — legible, and barely told apart. `word-cloud gradient`
  // paints four of those stops as word fills. The fourteen committed palettes
  // each carry a hand-solved anchor; a Studio-generated theme carried none, so
  // it reproduced the collapse the curation exists to prevent. See
  // engineering/decisions/2026-08-17-sequential-anchor-in-the-contract.md.
  sequential: ['seq-500'],
  // Universal semantic — the others (c-warm/cool/mark/note) default in
  // lattice.css; the alarm fill is gate-checked (c-ink-dark on c-alarm) so a
  // generated theme must define it explicitly.
  universal: ['diagram-critical'],
  // The ten syntax roles the contract requires (spec/THEME-1.0.md §4.1). `syntax-parameter`,
  // `syntax-markup` and the diff pair are derived below too, but stay optional: the engine gives
  // each a `:root` default, which is the test for leaving a token out of this list (gate.js).
  syntax: [
    'syntax-comment', 'syntax-keyword', 'syntax-builtin', 'syntax-number', 'syntax-constant',
    'syntax-string', 'syntax-entity', 'syntax-type', 'syntax-variable', 'syntax-punctuation',
  ],
  chart: [
    ...Array.from({ length: 8 }, (_, i) => `chart-cat${i + 1}`),
    'chart-neutral-mark',
  ],
});

/**
 * Tokens derivation ALSO emits but the contract does not require, because the engine gives each a
 * `:root` default (the test gate.js applies for leaving a name out of REQUIRED_TOKENS). They are
 * known names, so the serializer writes them beside their group rather than in its extras block,
 * and the gate never indicts a theme that omits them (spec/THEME-1.0.md §4.1).
 */
const OPTIONAL_TOKENS = Object.freeze({
  syntax: ['syntax-parameter', 'syntax-markup', 'syntax-inserted', 'syntax-deleted'],
  // Token system T4 (#3562): slots 9-12 and the two ramps are emitted for every generated theme. They join the
  // required contract with THEME 1.0's next revision (T7), which also brings the conformance cases for them.
  chart: Array.from({ length: CATEGORICAL_COUNT - 8 }, (_, i) => `chart-cat${i + 9}`),
  ramps: ['seq', 'div'].flatMap((r) => Array.from({ length: 5 }, (_, i) => [`${r}-${i + 1}`, `on-${r}-${i + 1}`]).flat()),
});

/** Flat list of every token derivation guarantees. */
function requiredTokenList() {
  return Object.values(REQUIRED_TOKENS).flat();
}

/** Every name derivation emits: the required contract plus the optional tokens it also solves. */
function knownTokenList() {
  return [...requiredTokenList(), ...Object.values(OPTIONAL_TOKENS).flat()];
}

// ── Validation ──────────────────────────────────────────────────────────────

/** Throw on a malformed essential set; returns a normalized copy on success. */
function validateEssentials(essentials) {
  if (!essentials || typeof essentials !== 'object') {
    throw new Error('essentials must be an object');
  }
  const out = {};
  for (const k of ESSENTIAL_KEYS) {
    if (essentials[k] == null) throw new Error(`essential set missing "${k}"`);
    try {
      out[k] = normalizeHex(essentials[k]);
    } catch {
      throw new Error(`essential "${k}" is not a hex color: ${essentials[k]}`);
    }
  }
  return out;
}

const ld = (light, dark) => `light-dark(${light}, ${dark})`;

/**
 * Repair an ink against the surface IT WILL ACTUALLY PAINT ON, when that surface is the
 * element's own translucent wash over a canvas.
 *
 * The inline-code chip fills itself with `color-mix(in srgb, currentColor 10%, transparent)`
 * (base.tokens.css), so what sits behind the glyphs is not the card — it is `0.1·ink +
 * 0.9·card`, composited in sRGB. Repairing against the bare card is one step short, and
 * short by exactly enough to matter: measured, it left indaco's derived chip at 4.38:1 on
 * the real surface while reporting 5.01 against the card, i.e. still failing the 4.5 floor
 * this token exists to hold. Five of fourteen shipped palettes derived a sub-AA chip that
 * way, including the very case the token was added to fix.
 *
 * The target depends on the ink, so this solves rather than computes: repair, recompute the
 * wash the repaired ink would lay down, repair again. Each pass moves the surface by only a
 * tenth of the ink's own move, so it settles in two or three; the cap is a guard, not a
 * schedule. `ensureContrast` returns its input unchanged once the target is met, so a
 * fixed point is an exact equality test.
 *
 * NOTE the sRGB compositing. `mix()` here is OKLab, which is right for choosing colors and
 * wrong for predicting a browser's alpha blend — CSS composites in the destination space.
 */
const WASH_ALPHA = 0.1; // must track --code-inline-bg in base.tokens.css
function washOver(ink, canvas) {
  const a = hexToRgb(ink);
  const b = hexToRgb(canvas);
  return rgbToHex(a.map((v, i) => Math.round(v * WASH_ALPHA + b[i] * (1 - WASH_ALPHA))));
}
function inkOnWash(ink, canvas, direction) {
  let out = ink;
  for (let pass = 0; pass < 4; pass++) {
    const next = ensureContrast(out, washOver(out, canvas), AA, direction);
    if (next === out) break;
    out = next;
  }
  return out;
}
const tint = (color, pct) => `color-mix(in srgb, var(--${color}) ${pct}%, transparent)`;

// ── Derivation ──────────────────────────────────────────────────────────────

/**
 * Derive the full token contract from an essential set.
 * @param {object} essentials  see ESSENTIAL_KEYS
 * @param {object} [options]
 * @param {string} [options.rampStrategy] one of RAMP_STRATEGIES; chooses the
 *   categorical/chart hue layout. Unknown/absent → 'spectrum' (no regression).
 * @returns {object} flat token map (names without `--`)
 */
/**
 * One arm of a `light-dark(a, b)` pair this file has already built. Used where a
 * later tier has to SOLVE against an earlier tier's value rather than just emit
 * it — the heatmap ramp needs the concrete hue per canvas, not the pair.
 */
function ldArm(pair, i) {
  const m = /^light-dark\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)$/.exec(String(pair));
  return m ? m[i + 1] : String(pair);
}

function deriveTheme(essentials, options = {}) {
  const e = validateEssentials(essentials);
  const strategy = normalizeStrategy(options.rampStrategy);
  const t = {};

  const accentHue = hexToOklch(e.accent).h;

  // ── Dark canvas band — derived from the accent hue at very low lightness ──
  const darkBg = oklchToHex({ L: 0.16, C: 0.012, h: accentHue });
  const darkBgDeeper = oklchToHex({ L: 0.12, C: 0.012, h: accentHue });
  const darkBgAlt = oklchToHex({ L: 0.19, C: 0.014, h: accentHue });
  // Light inks for the dark band, repaired to clear AA on the dark canvas.
  const darkHeading = ensureContrast(mix(e.bg, '#ffffff', 0.4), darkBgDeeper, AA, 'lighten');
  const darkBody = ensureContrast(mix(e.textBody, '#ffffff', 0.55), darkBgDeeper, AA, 'lighten');
  const darkLabel = ensureContrast(withLightness(e.accent, 0.82), darkBgDeeper, AA, 'lighten');
  const darkMuted = mix(e.textMuted, '#ffffff', 0.35);
  const darkBorder = mix(darkBg, darkBody, 0.22);

  // ── Surfaces ──────────────────────────────────────────────────────────────
  t.bg = ld(e.bg, darkBgDeeper);
  t['bg-alt'] = ld(e.bgAlt, darkBgAlt);
  t['surface-inverse'] = darkBg;
  t.border = ld(mix(e.bg, e.textBody, 0.18), darkBorder);

  // ── Ink ramp ──────────────────────────────────────────────────────────────
  // text-display rides on dark surfaces in BOTH modes → a single near-white.
  t['text-display'] = mix(e.bg, '#ffffff', 0.6);
  // Heading must clear AA on bg AND bg-alt, both modes (the gate's assertion).
  const headingLight = ensureContrast(ensureContrast(e.textHeading, e.bg, AA, 'darken'), e.bgAlt, AA, 'darken');
  t['text-heading'] = ld(headingLight, darkHeading);
  const bodyLight = ensureContrast(ensureContrast(e.textBody, e.bg, AA, 'darken'), e.bgAlt, AA, 'darken');
  t['text-body'] = ld(bodyLight, darkBody);
  // Accent-hued label — AA on the canvas.
  t['text-label'] = ld(ensureContrast(e.accent, e.bg, AA, 'darken'), darkLabel);
  // #1715 SPLIT THE ROLE. This said "Muted is DECORATIVE / WCAG-exempt — pass
  // through, no repair", and every hand-authored palette carried the same comment on
  // the same token — while `--text-muted` was ALSO the color 53 engine-CSS sites painted real
  // text with, and it was below AA on 44 of 72 palette-mode-surface pairs (worst
  // 2.11:1). The name says text; the comment said exempt; both could not be true.
  //
  // So the TEXT role keeps the name and gains the floor the name always promised,
  // and the DECORATIVE role — rules, hairlines, empty/skipped marks, glyph washes —
  // moves to `--muted-mark`, which is named for what it is and takes the 3:1
  // graphical floor instead. `mutedLight`/`darkMuted` stay the author's own value
  // wherever it already clears; the repair is a minimum lightness move.
  // SOLVED, NOT DARKENED. `ensureContrast(…, 'darken')` walks one direction and gives up
  // rather than reversing, so on a DARK `bg` or `bgAlt` it moves AWAY from the target and
  // returns a value under its own floor — measured on this repo's own "cruel" essential set
  // (theme-derive.test.js: `bg #FFFFFF`, `bgAlt #111111`) it produced 4.11:1 against
  // `--bg-alt`, and on a carbone-shaped dark canvas 1.97:1. `solveInk` tries BOTH lightness
  // poles against BOTH surfaces and keeps the smaller move, which is the same recipe the
  // hand-authored palette values use (HARD RULE #1) and what the record claims this path
  // does. `bestEffortInk` is the non-strict fallback the Studio needs: a browser mid-edit
  // gets the most legible value available rather than a throw (lib/theme/cat-ink.js).
  //
  // THE LADDER IS MONOTONE BY CONSTRUCTION, and it did not used to be. `--text-body`,
  // `--text-secondary` and `--text-muted` are one ordered contract — design/theming.md
  // says muted is "Still quieter than --text-secondary", which is only meaningful if
  // secondary is in turn quieter than body. Solving each tier independently against the
  // canvas broke that in BOTH directions, measured on all four shipped starters:
  //
  //   · LIGHT: muted and secondary both landed on the AA floor from opposite
  //     mechanisms (`solveInk` walking the author's pale seed down, `ensureContrast`
  //     walking a body/muted mix down) and converged — dusk emitted them
  //     BYTE-IDENTICAL at #646c7a, ember/pine/slate within dE 0.0049.
  //   · DARK: worse, and invisible to a separation predicate because the two are far
  //     apart. `darkMuted` lifted the author's LIGHT-mode muted seed toward white, and
  //     on a near-black canvas that is the LOUDEST ink in the ramp — dusk's muted read
  //     10.30:1 against body's 7.46:1. The de-emphasis tier out-shouted the prose it
  //     exists to be quieter than, on every starter.
  //
  // So the two quiet tiers are now derived FROM the ladder rather than beside it:
  // muted is the quietest ink the canvas still allows, and secondary is placed between
  // body and muted. `mix` is monotone in OKLab L and contrast is monotone in luminance
  // on one side of a surface, so an ink between two AA-clearing inks clears AA too —
  // the ordering needs no repair pass, only the fallbacks below for a canvas pair that
  // straddles (bg light, bg-alt dark), where "one side" does not exist.
  const worstOn = (hex, bgA, bgB) => Math.min(contrastRatio(hex, bgA), contrastRatio(hex, bgB));
  /**
   * The muted TEXT tier: the author's own seed wherever it both clears AA and is
   * already quieter than body, else the quietest ink this canvas admits — walked from
   * `body` toward the canvas until one more step would break the floor.
   */
  const mutedTier = (seed, body, bgA, bgB) => {
    const solved = solveInk(seed, bgA, bgB) ?? bestEffortInk(seed, bgA, bgB);
    if (worstOn(solved, bgA, bgB) <= worstOn(body, bgA, bgB)) return solved;
    let lo = 0, hi = 1, best = null;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      const cand = mix(body, bgA, mid);
      if (worstOn(cand, bgA, bgB) >= AA + 0.05) { best = cand; lo = mid; } else hi = mid;
    }
    return best ?? solved;
  };
  const mutedTextLight = mutedTier(e.textMuted, bodyLight, e.bg, e.bgAlt);
  const mutedTextDark = mutedTier(darkMuted, darkBody, darkBgDeeper, darkBgAlt);
  t['text-muted'] = ld(mutedTextLight, mutedTextDark);
  /**
   * The secondary content tier sits BETWEEN body and the muted tier above — 45% of the
   * way toward quiet, the same fraction the old body/seed mix used. On a straddling
   * canvas the between-ness argument does not hold, so the AA repair stays as a net.
   */
  const secondaryTier = (body, muted, bgA, bgB, dir) => {
    const between = mix(body, muted, 0.45);
    if (worstOn(between, bgA, bgB) >= AA) return between;
    return ensureContrast(ensureContrast(between, bgA, AA, dir), bgB, AA, dir);
  };
  const secondaryLight = secondaryTier(bodyLight, mutedTextLight, e.bg, e.bgAlt, 'darken');
  const secondaryDark = secondaryTier(darkBody, mutedTextDark, darkBgDeeper, darkBgAlt, 'lighten');
  t['text-secondary'] = ld(secondaryLight, secondaryDark);
  // The decoration tier: the author's muted, repaired only to the GRAPHICAL floor, and only
  // when it misses it — so a palette whose muted already clears 3:1 keeps the author's value.
  const graphical = (seed, bg, bgAlt) => {
    const worst = (h) => Math.min(contrastRatio(h, bg), contrastRatio(h, bgAlt));
    if (worst(seed) >= AA_LARGE) return seed;
    const solved = solveInk(seed, bg, bgAlt);
    return solved ?? bestEffortInk(seed, bg, bgAlt);
  };
  const mutedMarkLight = graphical(e.textMuted, e.bg, e.bgAlt);
  const mutedMarkDark = graphical(darkMuted, darkBgDeeper, darkBgAlt);
  t['muted-mark'] = ld(mutedMarkLight, mutedMarkDark);

  // ── Accent containers ─────────────────────────────────────────────────────
  const darkAccent = ensureContrast(withLightness(e.accent, 0.78), darkBgAlt, AA, 'lighten');
  t.accent = ld(e.accent, darkAccent);
  // accent-soft: pale tint surface (given for light; mid panel for dark).
  const darkAccentSoft = oklchToHex({ L: 0.3, C: Math.min(0.06, hexToOklch(e.accent).C), h: accentHue });
  t['accent-soft'] = ld(e.accentSoft, darkAccentSoft);
  // on-accent: white or espresso, whichever reads on the accent fill; repaired.
  t['on-accent'] = ld(
    ensureContrast(pickInk(e.accent, withLightness(e.accent, 0.12)), e.accent, AA),
    ensureContrast(pickInk(darkAccent, withLightness(e.accent, 0.12)), darkAccent, AA),
  );
  // on-accent-soft = accent itself per contract; repaired onto the soft fill.
  t['on-accent-soft'] = ld(
    ensureContrast(e.accent, e.accentSoft, AA, 'darken'),
    ensureContrast(darkAccent, darkAccentSoft, AA, 'lighten'),
  );
  t['accent-soft-body'] = 'var(--text-body)';
  // Inline-code chip ink. The chip is surface-aware by design — its wash and border are
  // color-mix(currentColor) deltas off this ink — so this ONE value carries the chip's
  // legibility on every surface it can land on, and it is TEXT, so the floor is 4.5 and not
  // the 3:1 graphical one --accent is held to.
  //
  // Repaired against both canvases, and against each one AS THE CHIP ACTUALLY PAINTS IT —
  // see inkOnWash. Repairing against the bare canvas is one step short, and short by exactly
  // enough to matter.
  t['code-inline-fg'] = ld(
    inkOnWash(inkOnWash(e.accent, e.bg, 'darken'), e.bgAlt, 'darken'),
    inkOnWash(inkOnWash(darkAccent, darkBgDeeper, 'lighten'), darkBgAlt, 'lighten'),
  );

  // ── Semantic signals, in two jobs (base.tokens.css § STATUS, IN TWO JOBS) ──
  // The status INK: AA on the light canvas and on the dark one. It is also the dark-face FILL, under the dark canvas
  // as ink, at 4.5:1.
  const statusInkDark = (hex) => ensureContrast(mix(hex, '#ffffff', 0.3), darkBgDeeper, AA, 'lighten');
  const passDark = statusInkDark(e.pass);
  const failDark = statusInkDark(e.fail);
  const warnDark = statusInkDark(e.warn);
  t.pass = ld(ensureContrast(e.pass, e.bg, AA, 'darken'), passDark);
  t.fail = ld(ensureContrast(e.fail, e.bg, AA, 'darken'), failDark);
  t.warn = ld(ensureContrast(e.warn, e.bg, AA, 'darken'), warnDark);
  // ONE INK (engineering/chart-styling.md §3), solved by the same function as the curated themes
  // (lib/theme/chart-solids.js `solveStatusSet`). Every chart fill, a category, the neutral or a status, is DEEP under
  // white: 7:1 on the light face, 4.6:1 on the dark face, in two intensities, and the two exceptions a bright SIGNAL ring. A status drawn as a
  // line or text paints its slide ink (`--pass` … `--mute`), so it needs no token of its own.
  // Info and mute as INK on the slide: a tone at 7:1 under white on the light face, lifted for the dark canvas.
  const ON_SOLID = 7.05;
  const solid = (hex) => ld(ensureContrast(hex, '#ffffff', ON_SOLID, 'darken'), ensureContrast(mix(hex, '#ffffff', 0.3), darkBgDeeper, ON_SOLID, 'lighten'));
  t['on-mark'] = '#FFFFFF';
  t.info = solid(oklchToHex({ L: 0.5, C: 0.1, h: 250 }));
  t.mute = solid(e.textMuted);
  const statusSet = solveStatusSet({
    hue: {
      pass: hexToOklch(e.pass).h,
      warn: hexToOklch(e.warn).h,
      fail: hexToOklch(e.fail).h,
      info: 220,
      mute: hexToOklch(e.textMuted).h,
    },
    dark: [darkBgDeeper, darkBgAlt],
  });
  for (const [token, [light, dark]] of Object.entries(statusSet)) t[token] = ld(light, dark);
  t['pass-bg'] = tint('pass', 10);
  t['fail-bg'] = tint('fail', 10);
  t['warn-bg'] = tint('warn', 10);

  // ── Dark-variant tokens ───────────────────────────────────────────────────
  t['scheme-dark-bg'] = darkBgDeeper;
  t['scheme-dark-bg-alt'] = darkBgAlt;
  t['scheme-dark-border'] = darkBorder;
  t['scheme-dark-text-heading'] = darkHeading;
  t['scheme-dark-text-body'] = darkBody;
  t['scheme-dark-text-display'] = mix(e.bg, '#ffffff', 0.6);
  t['scheme-dark-text-secondary'] = secondaryDark;
  t['scheme-dark-text-label'] = darkLabel;
  t['scheme-dark-text-muted'] = mutedTextDark;
  t['scheme-dark-muted-mark'] = mutedMarkDark;

  // ── Categorical cycle — 12 hues around the accent, THREE-LAYER FLIPPING ─────
  // The inks flip with the fill tier (each is a light-dark() pair): a dark ink on
  // the pale LIGHT fill / a white ink on the jewel DARK fill (cat-on-fill), and the
  // inverse on the mark (cat-on-mark). Each fill/mark is a flipping pair too, and
  // each tier is repaired IN ITS MODE to hold the three-layer contract:
  //   ① mark vs bg ≥ 3 (graphical),  ③ ink vs fill ≥ 4.5 (label),  fill ≠ mark.
  const inkLight = ensureContrast(headingLight, '#ffffff', AA, 'darken'); // dark ink
  const inkDark = '#ffffff'; // light ink
  t['cat-on-fill'] = ld(inkLight, inkDark); // dark on pale (light) ↔ white on jewel (dark)
  t['cat-on-mark'] = ld(inkDark, inkLight); // white on deep (light) ↔ dark on pale (dark)
  const marksLight = [];
  const marksDark = [];
  for (let i = 0; i < CATEGORICAL_COUNT; i++) {
    const h = norm360(rampHue(strategy, accentHue, i, CATEGORICAL_COUNT));
    const cMul = rampChromaMul(strategy, i, CATEGORICAL_COUNT);
    const dL = rampLightnessDelta(strategy, i, CATEGORICAL_COUNT);
    // LIGHT: pale chromatic fill (dark ink reads on it) + deep mark (reads on the
    // light canvas AND carries the white on-mark ink).
    const fillLight = ensureContrast(oklchToHex({ L: PALE_L + dL, C: PALE_C * cMul, h }), inkLight, AA, 'lighten');
    let markLight = ensureContrast(oklchToHex({ L: DEEP_L + dL, C: DEEP_C * cMul, h }), e.bg, AA_LARGE, 'darken');
    markLight = ensureContrast(markLight, inkDark, AA, 'darken');
    // DARK: jewel fill (white ink reads on it) + pale mark (reads on the dark canvas
    // AND carries the dark on-mark ink).
    const fillDark = ensureContrast(oklchToHex({ L: JEWEL_L + dL, C: JEWEL_C * cMul, h }), inkDark, AA, 'darken');
    let markDark = ensureContrast(oklchToHex({ L: PALE_MARK_L + dL, C: PALE_MARK_C * cMul, h }), darkBgDeeper, AA_LARGE, 'lighten');
    markDark = ensureContrast(markDark, inkLight, AA, 'lighten');
    t[`cat-${i + 1}-fill`] = ld(fillLight, fillDark);
    t[`cat-${i + 1}-mark`] = ld(markLight, markDark);
    marksLight.push(markLight);
    marksDark.push(markDark);
  }

  // ── Categorical ON-CANVAS ink ──────────────────────────────────────────────
  // The mark is repaired to the GRAPHICAL floor (3:1 vs the canvas) because it is
  // a shape — a bar, a node, a chip. The same hue used as LABEL TEXT is held to
  // 4.5:1 on BOTH slide surfaces, which is a different number, so it gets its own
  // tier rather than being borrowed. Every consumer in lib/ reads it as
  // `var(--cat-N-ink, var(--cat-N-mark))`, so a theme without this tier renders
  // the mark instead: legible as a shape, and measurably not as text — sampling 200
  // essential sets per ramp strategy, 23-34 of 200 carry a sub-AA label that way under
  // the hue-spread ramps and 176 of 200 under `brand-mono` (worst 2.99:1); with this
  // tier, 0 of 200 on every strategy. The sampler is in
  // engineering/decisions/2026-08-10-no-safe-default-token-contract.md §2, seeded, so
  // the figures are reproducible. Solved by the shared recipe in lib/theme/cat-ink.js, NON-STRICT: this
  // runs in a browser on a color the user just picked, and `deriveTheme` has never
  // thrown for a valid essential set (see that module's failure-policy note).
  const inkLightArm = solveInkArm({ marks: marksLight, bg: e.bg, bgAlt: e.bgAlt, arm: 'light' });
  const inkDarkArm = solveInkArm({ marks: marksDark, bg: darkBgDeeper, bgAlt: darkBgAlt, arm: 'dark' });
  for (let i = 0; i < CATEGORICAL_COUNT; i++) {
    t[`cat-${i + 1}-ink`] = ld(inkLightArm.inks[i], inkDarkArm.inks[i]);
  }


  // ── Containment tier ───────────────────────────────────────────────────────
  // Two nested structural SURFACES — a monotonic luminance ladder away from the
  // canvas, one step per nesting level, brand-hue-tinted at a barely-there chroma
  // so they never compete with the categorical fills that sit on them. Each rung
  // carries its own edge and label ink, because the fill is deliberately a hair
  // off the canvas: the EDGE is what makes the grouping perceivable
  // (test/unit/palette/containment-contrast.test.js — ink ≥ 4.5:1 on its rung,
  // edge ≥ 3:1 on the fill it outlines, and the ladder must not step back).
  const containment = (canvas, brandEdge) => {
    const { L } = hexToOklch(canvas);
    const away = L >= 0.5 ? -1 : 1; // a light deck steps down, a dark one steps up
    const lum = hex => relativeLuminance(hexToRgb(hex));
    const canvasLum = lum(canvas);
    const rung = step => oklchToHex({ L: Math.min(1, Math.max(0, L + away * step)), C: 0.012, h: accentHue });
    // The ladder is asserted on RELATIVE LUMINANCE, not on OKLCH lightness, and in
    // principle the two can disagree when the canvas is chromatic and the rung is
    // not. This widens the step until the rung has measurably moved away.
    //
    // IT HAS NEVER FIRED. Across 20,000 random canvases plus all four starters in
    // both arms it never widened once, and replacing it with `base` produces
    // byte-identical output. It is a clamp, not a check — kept because it costs one
    // predicate on a path that runs once per theme and it makes the invariant true
    // by construction rather than by an argument about OKLCH monotonicity. What
    // actually carries the ladder is `away` above: invert that and 4 of 8 arms step
    // back toward the canvas, which the ladder test catches.
    const step = (from, base) => {
      let s = base;
      for (let i = 0; i < 20 && (lum(rung(s)) - from) * away <= 0; i++) s = base + (i + 1) * 0.02;
      return s;
    };
    const s1 = step(canvasLum, 0.06);
    const container = rung(s1);
    const s2 = step(lum(container), s1 + 0.07);
    const subcontainer = rung(s2);
    // Edge: the brand hue, moved only as far as the 3:1 graphical floor demands.
    // Ink: whichever pole reads on the rung, repaired to AA as label text.
    return {
      'c-container': container,
      'c-subcontainer': subcontainer,
      'c-container-edge': ensureContrast(brandEdge, container, AA_LARGE),
      'c-subcontainer-edge': ensureContrast(brandEdge, subcontainer, AA_LARGE),
      'c-on-container': ensureContrast(pickInk(container, inkLight, inkDark), container, AA),
      'c-on-subcontainer': ensureContrast(pickInk(subcontainer, inkLight, inkDark), subcontainer, AA),
    };
  };
  // Both arms run the same recipe against their own canvas; the tier ships as six
  // light-dark() pairs, like every other surface token.
  const cLight = containment(e.bg, e.accent);
  const cDark = containment(darkBgDeeper, darkAccent);
  for (const name of REQUIRED_TOKENS.containment) t[name] = ld(cLight[name], cDark[name]);

  // ── Structural (diagram-*) ──────────────────────────────────────────────────
  t['diagram-stroke'] = withChroma(withLightness(e.accent, 0.5), 0.09);
  t['diagram-line'] = ld(withLightness(e.textBody, 0.32), withLightness(darkBody, 0.78));
  t['diagram-accent-warm'] = 'var(--accent)';

  // ── Universal alarm ────────────────────────────────────────────────────────
  // A flipping alarm red: DEEP on the light canvas ↔ PALE on the dark canvas, so it
  // reads as "critical" against either canvas and stays the darkest/most-saturated of
  // the diagram-active/done/critical severity ramp. (Historically this also had to let
  // --cat-on-mark clear it, because the mermaid error box painted that ink on it; that
  // coupling was retired in #1181 — the error box now uses the gated ['bg','fail'] pair
  // — so this value now serves only the gantt critical bar + the severity ramp.)
  t['diagram-critical'] = ld(
    ensureContrast('#c20000', inkDark, AA, 'darken'),
    ensureContrast(withLightness('#c20000', 0.68), inkLight, AA, 'lighten'),
  );

  // ── Spectrum ribbon ────────────────────────────────────────────────────────
  // The brand bar on the section edge, the divider's left rail, and (via
  // `--spectrum-structure`) the hairline under a table head. Three stops in the
  // theme's own hue family — a deep canvas-side anchor, the accent at full voice,
  // and a curated endpoint — which is the shape the shipped palettes use
  // (indaco: navy → bright blue → green). The endpoint hue comes from the SAME
  // ramp strategy as the categorical cycle, so `brand-mono` yields a single-hue
  // ribbon rather than a rainbow that contradicts the rest of the theme.
  //
  // These are DECORATIVE and carry no contrast contract — but they are read bare
  // inside `background:` shorthands (`section.dark`, `.divider`), where an
  // undefined custom property invalidates the whole declaration at computed-value
  // time. A missing ribbon does not drop the ribbon; it drops the CANVAS.
  //
  // AN ACHROMATIC BRAND STAYS ACHROMATIC. The first cut floored chroma at 0.09 with
  // no opt-out, so a gray accent (`#3A3A3A`, C = 0.0000, hue = numerical noise) got a
  // brown-gold-to-teal ribbon across the top of every slide and down every divider
  // rail — a brand color invented out of a rounding error. The three shipped
  // near-monochrome palettes answer this exact input deliberately and differently:
  // `onyx` runs #000000 → #666666 → one curated pop, and `carbone`/`concrete` the
  // same shape. So below a visible-chroma threshold the ribbon becomes a lightness
  // ramp of the accent itself and the endpoint hue is not rotated.
  const accentC = hexToOklch(e.accent).C;
  const achromatic = accentC < 0.02;
  const ribbonC = achromatic ? accentC : Math.max(0.09, accentC);
  const endHue = achromatic ? accentHue : norm360(rampHue(strategy, accentHue, 4, CATEGORICAL_COUNT));
  const spectrumStops = achromatic
    ? [
        oklchToHex({ L: 0.20, C: ribbonC, h: accentHue }),
        oklchToHex({ L: 0.45, C: ribbonC, h: accentHue }),
        oklchToHex({ L: 0.68, C: ribbonC, h: accentHue }),
      ]
    : [
        oklchToHex({ L: 0.34, C: ribbonC * 0.85, h: accentHue }),
        oklchToHex({ L: 0.62, C: ribbonC, h: accentHue }),
        // Stop 3 sits a touch lighter than stop 2 as well as hue-rotated: on a tight
        // ramp (`analogous` Δh ≈ 13.6°, `brand-mono` Δh = 8°) two stops at the same
        // lightness read as one flat band across the last 45% of the bar.
        oklchToHex({ L: 0.68, C: ribbonC, h: endHue }),
      ];
  const ribbon = deg => `linear-gradient(${deg}deg, ${spectrumStops[0]} 0%, ${spectrumStops[1]} 55%, ${spectrumStops[2]} 100%)`;
  t.spectrum = ribbon(90);
  t['spectrum-vertical'] = ribbon(180);
  t['spectrum-end'] = spectrumStops[2];

  // ── Sequential ramp anchor ────────────────────────────────────────────────
  // The one stop a palette declares; base.tokens.css derives the other nine from
  // it, receding toward --seq-pole-low and advancing toward --seq-pole-high —
  // both canvas-relative, so on a DARK canvas 600-900 climb toward WHITE.
  //
  // SOLVE THE ARM AGAINST THE STOPS, NOT THE ANCHOR. The light arm restates
  // --accent's own light arm, which is what ten of the fourteen committed
  // palettes do: it is authored to clear AA on a light canvas, so it sits well
  // below the white pole and the derived stops have room in both directions.
  // The dark arm CANNOT be `darkAccent` — that is `withLightness(accent, 0.78)`
  // at minimum and contrast-repaired upward from there, high on a near-black
  // canvas because it is an accent on one, and an anchor parked that close to
  // the high pole leaves --seq-700 nowhere to travel: 1.08-1.90:1 from --seq-500
  // across the shipped palettes before they were re-anchored (#1697). L 0.68 is
  // the same mid-range the thirteen curated dark arms were re-solved to — where
  // the weaker of the two adjacent perceptual steps is largest, subject to every
  // painted stop clearing 3:1 on its own canvas.
  //
  // HUE IS HELD; CHROMA IS HELD ONLY WHERE THE GAMUT ALLOWS. `oklchToHex` gamut-
  // maps by reducing chroma, so a high-chroma accent lands at L 0.68 with less
  // chroma than it had (#6D28D9, C 0.241 -> C 0.186, hue within 0.1deg). That is
  // the right map — clipping chroma preserves the hue a brand is recognized by —
  // but it is a reduction, not a preservation, and saying otherwise would make
  // this comment the kind of claim the repo keeps catching in prose.
  t['seq-500'] = ld(e.accent, withLightness(e.accent, 0.68));

  // ── Syntax roles (TEXT on the code surface — held to the AA floor) ──
  const onCode = darkBg;
  // NOT the 3:1 graphical floor. Syntax highlighting is small text a human reads,
  // so it takes 4.5:1 like any other text — the same floor `checkSyntaxContrast`
  // holds every committed palette to. This said "decorative; 3:1" until 2026-08-11,
  // which meant every theme the Studio generated shipped comments at ~3.1:1: the
  // exact defect the committed palettes were repaired for, still being manufactured
  // downstream. A generated theme committed to `themes/` would fail `build:check`.
  const synth = (rot, L = 0.72, C = 0.11) =>
    ensureContrast(oklchToHex({ L, C, h: (((accentHue + rot) % 360) + 360) % 360 }), onCode, 4.5, 'lighten');
  t['syntax-comment'] = ensureContrast(mix(e.textMuted, onCode, 0.2), onCode, 4.5, 'lighten');
  t['syntax-keyword'] = synth(0);
  t['syntax-builtin'] = synth(120);
  t['syntax-number'] = synth(60);
  t['syntax-constant'] = synth(330);
  t['syntax-string'] = synth(40);
  t['syntax-entity'] = synth(20);
  t['syntax-type'] = synth(180);
  t['syntax-variable'] = synth(120);
  t['syntax-punctuation'] = synth(0, 0.78, 0.04);
  t['syntax-parameter'] = synth(150);
  t['syntax-markup'] = synth(210);
  // The diff pair holds its HUE, not the accent's: a diff reads green for added and red for
  // removed whatever the brand, and the +/- marker on every line carries it without color.
  const fixed = (h) => ensureContrast(oklchToHex({ L: 0.8, C: 0.13, h }), onCode, 4.5, 'lighten');
  t['syntax-inserted'] = fixed(145);
  t['syntax-deleted'] = fixed(22);

  // ── Chart-family spectrums ────────────────────────────────────────────────
  // Each category is a DEEP fill under white `--on-mark`: 7:1 on the light face, and on the dark face the lightest
  // tone of its hue white still clears at 4.6:1, so it stands off the dark slide.
  // TWELVE, each on the SAME hue as its `--cat-N-*` tiers above (one hue per slot: the 2026-07-15 categorical contract,
  // and token note §8.2's strong job). An earlier cut spaced 8 chart hues and 12 cycle hues separately, so category 2
  // was one hue in a chart and another in a diagram.
  for (let i = 0; i < CATEGORICAL_COUNT; i++) {
    const h = norm360(rampHue(strategy, accentHue, i, CATEGORICAL_COUNT));
    const lightPigment = oklchToHex({ L: 0.5 + rampLightnessDelta(strategy, i, CATEGORICAL_COUNT), C: 0.12 * rampChromaMul(strategy, i, CATEGORICAL_COUNT), h });
    const deep = deepFill(lightPigment);
    t[`chart-cat${i + 1}`] = ld(deep, midFill(deep));
  }
  // ── Heatmap ramp ink ───────────────────────────────────────────────────────
  // The heatmap prints a value INSIDE a colored cell — the one placement the chart
  // family otherwise refuses, allowed here because the ramp is QUANTIZED so each
  // stop carries an ink solved against the fill actually under it. Why quantized,
  // and the dead zone that forces it, are in lib/theme/cat-ink.js §
  // solveHeatmapRamp. Emitted here for the same reason `cat-N-ink` is: a token read
  // through a var() fallback is a token that can go missing for a year and degrade
  // silently (the --cat-N-ink lesson, #1545). NON-STRICT, per this file's policy.
  //
  // THE HUE IS THE THEME'S OWN, and it has to be. An earlier cut solved against
  // chart-family.styles.css's engine blue on the reasoning that a derived theme names no
  // `--chart-catN` cycle — which is false: `REQUIRED_TOKENS.chart` carries
  // `chart-cat1`..`chart-cat8` and this file assigns them above, so
  // `--chart-cat-1-hue: var(--chart-cat1, …)` resolves to the theme's, never the
  // fallback. Solving against the engine blue produced an ink for a color the
  // theme does not paint: measured over the four shipped starters, 16 of 40 pairs
  // below AA, worst 3.68:1 on `ember`. It reported a clean 4.65:1 the whole time,
  // because it was re-asking its own assumption.
  //
  // THIS BLOCK THEREFORE RUNS AFTER the chart spectrum above, not before it. That
  // ordering is load-bearing, not stylistic.
  const heatmapHue = { light: ldArm(t['chart-cat1'], 0), dark: ldArm(t['chart-cat1'], 1) };
  // heatmap.styles.css --heatmap-base: 16% of the muted mark over the canvas. The two ramps below reuse it.
  const heatAnchor = { light: mix(e.bg, mutedMarkLight, 0.16), dark: mix(darkBgDeeper, mutedMarkDark, 0.16) };
  const heatRamp = solveHeatmapRamp({
    light: {
      hue: heatmapHue.light,
      anchor: heatAnchor.light,
      seed: bodyLight,
    },
    dark: {
      hue: heatmapHue.dark,
      anchor: heatAnchor.dark,
      seed: darkBody,
    },
    fillAt: (hue, anchor, pct) => mix(anchor, hue, pct / 100),
  });
  for (let i = 0; i < heatRamp.inks.length; i++) {
    t[`heatmap-step${i + 1}-ink`] = ld(heatRamp.inks[i].light, heatRamp.inks[i].dark);
    // The POSITIONS travel with the inks or the pairing is broken: an ink solved at
    // a nudged stop is wrong at the even one. They are plain numbers because they
    // serve both canvases — see solveHeatmapRamp on why that is load-bearing.
    t[`heatmap-step${i + 1}`] = `${Number(heatRamp.mixes[i].toFixed(2))}%`;
  }
  // ── The two ramps (token note §8.2), the same recipe tools/curate-chart-solids.js commits ─────────────────────
  // --seq-N is the heatmap's own stop N, so a renderer reading it paints what the heatmap paints; --div-N runs from
  // the first category through the heatmap's neutral to the category farthest from it (lib/theme/chart-solids.js).
  const seqAt = (side, i) => mix(side.anchor, side.hue, heatRamp.mixes[i] / 100);
  const divSides = [0, 1].map((arm) => Array.from({ length: 8 }, (_, i) => ldArm(t[`chart-cat${i + 1}`], arm)));
  const [lo, hi] = divergingEnds(divSides[0]);
  const divInks = [headingLight, darkHeading];
  const div = [
    { hue: heatmapHue.light, anchor: heatAnchor.light, solids: divSides[0] },
    { hue: heatmapHue.dark, anchor: heatAnchor.dark, solids: divSides[1] },
  ].map((side) => ({
    seq: heatRamp.inks.map((_, i) => seqAt(side, i).toUpperCase()),
    div: divergingRamp({ low: side.solids[lo - 1], high: side.solids[hi - 1], mid: side.anchor, inks: divInks }),
  }));
  for (let i = 0; i < 5; i++) {
    t[`seq-${i + 1}`] = ld(div[0].seq[i], div[1].seq[i]);
    t[`on-seq-${i + 1}`] = ld(heatRamp.inks[i].light, heatRamp.inks[i].dark);
    t[`div-${i + 1}`] = ld(div[0].div[i].color, div[1].div[i].color);
    t[`on-div-${i + 1}`] = ld(div[0].div[i].ink, div[1].div[i].ink);
  }
  t['chart-neutral-mark'] = (() => { const deep = deepFill(e.textMuted); return ld(deep, midFill(deep)); })();

  return t;
}

module.exports = {
  ESSENTIAL_KEYS,
  REQUIRED_TOKENS,
  OPTIONAL_TOKENS,
  knownTokenList,
  requiredTokenList,
  validateEssentials,
  deriveTheme,
  RAMP_STRATEGIES,
  DEFAULT_STRATEGY,
  normalizeStrategy,
  CATEGORICAL_COUNT,
  PALE_L,
  DEEP_L,
};
