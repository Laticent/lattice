/**
 * svg-label.js — the shared wrapping `<text>` emitter for IN-DIAGRAM chart
 * labels (funnel stages, radar rim axes, quadrant dots/corners, gantt lanes,
 * state-chart nodes + edges).
 *
 * WHY THIS EXISTS. Native SVG `<text>` does not wrap. Every diagram label used
 * to be a single-line `<text x y>`, so a long label ran straight off the
 * viewBox (the funnel clipped "…Procurement Qualification Review" at the left
 * edge) or straight through its neighbor (quadrant dot labels overprinted each
 * other). The SVG-native legend already solved the same problem for KEY rows —
 * `svg-legend.js` wraps a label to a character budget and emits one `<tspan>`
 * per line. This module lifts that solved mechanism out to the diagram side
 * rather than growing a second wrapper (HARD RULE #15): the greedy line-breaker
 * `wrapLabelToLines` is IMPORTED from svg-legend, not reimplemented here.
 *
 * WHY NOT `<foreignObject>` + CSS flex. It wraps natively, but it loses on all
 * three axes that matter here: it is not "fully SVG", it is unreliable in the
 * Chromium→PDF export path, and — decisively — a `foreignObject` label is an
 * HTML `<div>`, so `chartToScene` (docs/src/lib/chart-anima.ts) would never see
 * it as a `<text>` node and would never animate it. `<tspan>` lines stay inside
 * one `<text>`, which keeps the label a single addressable motion target and a
 * single `[data-mark]` popover target. See
 * engineering/decisions/2026-07-26-svg-chart-labels-motion.md §2.
 *
 * EVERYTHING IS VIEWBOX USER UNITS. Widths, font sizes and line heights are all
 * expressed in the chart's own coordinate space, never device px. That is what
 * makes the result resolution-independent: the same vector drawn at 1280×720
 * and at 8K is the same shape scaled, so a label keeps its proportion to the
 * geometry and stays crisp at any output size. Sizing in px would pin the text
 * to one output resolution and break the moment the SVG scaled.
 *
 * WHO OWNS THE FONT SIZE. The caller does, and it must match what CSS renders,
 * because the line-breaker measures in units of the font size. This follows the
 * legend's precedent exactly: `chart-family.styles.css` deliberately sets NO
 * `font-size` on `.chart-key-label` — the kernel emits it as an attribute, so
 * the wrap math and the painted glyphs can never desync. A chart that wraps a
 * label therefore owns that label's nominal size too.
 *
 * NO LIVE MEASUREMENT. A pure kernel has no DOM, so it cannot ask the browser
 * how wide a string paints; width is ESTIMATED, and every estimate here is
 * deliberately CONSERVATIVE. The budget breaks EARLY rather than late: a label
 * may wrap one word sooner than a perfect measurer would, but it never overruns
 * its box. Erring the other way would put us back to clipping, which is the
 * defect this module exists to remove.
 *
 * Two estimators, and the difference is about the VOCABULARY, not the ambition:
 *   · a flat average advance (`ADVANCE`, the legend's tuned 0.6, and the two
 *     tracked constants) where the strings are closed or the headroom is large;
 *   · a per-glyph SUM (`GLYPH_UPPER` / `upperAdvance`) for uppercase tracked
 *     labels, which are open AUTHOR text — there, one average cannot describe
 *     both `IL ILI` and `WORKFLOW`, and measurement showed a flat constant
 *     missing by −39%/+104%. See §"The UPPERCASE label estimate".
 *
 * So this module DOES carry font metrics now, for that one case. They are
 * static numbers about specific woff2 files, which makes them a drift risk the
 * flat constants did not have — the honest statement of that, and what does and
 * does not protect it, is on the table itself and on `GLYPH_UPPER_FONTS`.
 *
 * Pure string-in/string-out — no fs, no DOM — so it runs identically on both
 * render paths (HARD RULE #1) and is safe in every browser bundle.
 */

const { wrapLabelToLines, xmlEsc } = require('./svg-legend');
const { rolesActive } = require('./chart-roles');
const { formActive } = require('./chart-form-state');
const { wrapWords, textWidth } = require('./text-measure');

// Average glyph advance as a fraction of the font size. Shared with the legend
// (legend-svg-key.js AVG_ADVANCE_R) so a diagram label and a key label break at the
// same visual width — the family reads as one system.
const ADVANCE = 0.6;
const ADVANCE_MONO_TRACKED = 0.75;
// The same tracked-label budget for the HAND face (`--font-label` under
// `drawing: sketch` = Shantell Sans). A static advance cannot describe two faces —
// mono paints 0.720 per character no matter what the string says, while a
// proportional hand runs 0.561 ('Jul '11') to 0.889 ('May') on the very same
// label set — so the sketch path needs its own constant rather than a shared
// fudge. Pass this INSTEAD of ADVANCE_MONO_TRACKED when the label's CSS resolves
// to the hand (see gantt.transform.js §gantt axis, which selects on the slide's
// `sketch` class so the math and the painted face can never desync).
//
// MEASURED against Shantell Sans in a real browser at the tick's own CSS
// (weight 600, 0.12em tracking), over the tick vocabulary `buildGanttTicks` can
// emit: `Q1`…`Q4` and `Jan`…`Dec`, each optionally carrying a year tag. That set
// is CLOSED — no author text reaches this label — which is what makes a measured
// maximum a real bound rather than a sample. The longest form is 7 characters
// (`Jan '26`); the widest per character is a bare 3-letter month.
//
//   worst   0.889  'May'      ← the calibration point
//   typical 0.686  'Jan '26'
//   best    0.561  'Jul '11'
//
// Deliberately NOT stated as a string count: the tag is `String(year).slice(2)`,
// so a 3-digit year yields a ONE-character tag (`Q1 '0`), and the accepted year
// range is whatever `parseTimePoint` round-trips. Enumerating exactly is brittle
// and beside the point — the bound is set by the widest per-character form, and
// no reachable label is longer than 7.
//
// 0.90 is pinned inside a NARROW window, and both walls matter:
//   ≥ 0.889 — the measured worst case. Below it the COLLISION CULL under-counts
//             (gantt.transform.js §gantt axis computes each tick's half-width from
//             this number) and adjacent ticks overprint. Note it is the cull, not
//             the wrapper, that this wall protects: the widest label paints under
//             44 units into a 56-unit box, so no advance in this range can make a
//             tick overrun the box it wraps to.
//   ≤ 0.941 — tickBoxW / (7 chars × fsTick), i.e. 56 / (7 × 8.5). Above that the
//             one-line budget falls to 6 characters and `maxLines: 1` ELLIPSIZES
//             the ordinary 7-character tick ('Jan '26' → 'Jan …'). Here "break
//             early" means lose text, so the usual generous safety margin is
//             itself the bug — which is why this is calibrated to the vocabulary
//             instead of rounded up to a comfortable number.
//
// Both walls hold on either metric: re-measured on the REAL rendered ticks,
// `getBBox().width` exceeds `getComputedTextLength()` by at most 0.016 per
// character here, and the worst tick is 0.8885 on both.
const ADVANCE_HAND_TRACKED = 0.90;
// Default line height as a ratio of the font size — the legend's LH_R. Diagram
// labels sit against geometry, so lines stay tight.
const LINE_HEIGHT = 1.16;

/**
 * ── The UPPERCASE label estimate: a glyph table, not a constant ──────────
 *
 * WHY THIS IS NOT A CONSTANT. The two constants above bound CLOSED
 * vocabularies — the gantt tick emits only `Q1`…`Q4` / `Jan`…`Dec`, so a
 * measured maximum is a real bound. The quadrant's corner + cohort names and
 * the radar's sector names are AUTHOR TEXT. There is no worst-case string to
 * measure, and one average cannot describe both `IL ILI` and `WORKFLOW`.
 *
 * The flat 0.68 this replaces was calibrated on four short gallery strings, and
 * measuring the real rules against a 42-string vocabulary in a real Chromium
 * showed how far that generalizes — predicted width ÷ actually-painted width:
 *
 *   flat 0.68        0.61 … 2.04   over the vocabulary as a whole
 *   this table       1.02 … 1.11   never under-counts
 *
 * Read those endpoints as properties of the VOCABULARY, not of any one string —
 * an earlier draft attached them to `WORKFLOW` and `IL ILI`, which the file's own
 * recorded measurements contradict: 0.68 / 0.790 is 13.9% short on `WORKFLOW`,
 * and 0.68 / 0.404 is 68.3% over on `IL ILI`. The −39% / +104% ends belong to
 * other strings in the set. An independent re-measurement on a different
 * 49-string vocabulary put the table's own upper end at 1.098 on fully-mapped
 * text and 1.114 with an unmapped script, so "at most 8% generous" was a
 * property of the first vocabulary too. What holds across BOTH sets, and is the
 * claim worth making, is the lower wall: it never under-counts.
 *
 * BOTH ends of that range are defects, and they are different defects. An
 * under-count breaks the box: the line is allowed past the width it was
 * measured against, and — because `left`/`right` below feed `placeLabels` /
 * `deCollideLabels` — the de-collision pass guards a box narrower than the
 * painted glyphs, so an item label is routed straight through a corner name. An
 * over-count is not the safe direction either: an inflated box wraps text that
 * would have fit and shoves neighbors out of positions that were clear, which on
 * a crowded plot ends in `placeLabels`' hide-overlap drop — a name deleted from
 * the artifact. So the goal is not a generous bound, it is a TIGHT one that is
 * never short.
 *
 * AND IT IS NOT A SKETCH-ONLY DEFECT. `drawing: sketch` re-points `--font-body` at
 * the hand sans and widens these labels (`WIDE MOAT` 0.679 → 0.745), which is
 * how this surfaced — but the clean face already broke 0.68 on ordinary author
 * text (`WORKFLOW` 0.790, `AUTOMATE` 0.737, `COST` 0.702, `DEFER` 0.685). A
 * second per-face CONSTANT would have carried the same class of error into both
 * faces; a table per face removes it from both.
 *
 * MEASURED against the shipped woff2s in headless Chromium at each rule's real
 * CSS (weight 700 — `.quadrant-label` and friends say 700, not the 600 an early
 * draft assumed), `letter-spacing` held at 0 so TRACKING IS ADDED BY THE CALLER
 * and one table serves all four tracked rules (0.04em / 0.06em / 0.08em).
 * Each entry is `getComputedTextLength()` of a 20-glyph run ÷ 20 ÷ font-size,
 * then ROUNDED UP to the nearest 0.05 — which is what buys the "never short"
 * property, and keeps the table readable at a glance.
 */
const GLYPH_UPPER = {
  clean: {
    A: 0.70, B: 0.65, C: 0.70, D: 0.80, E: 0.65, F: 0.60, G: 0.80, H: 0.75, I: 0.30,
    J: 0.50, K: 0.70, L: 0.60, M: 0.90, N: 0.75, O: 0.85, P: 0.65, Q: 0.85, R: 0.65,
    S: 0.60, T: 0.65, U: 0.75, V: 0.70, W: 1.00, X: 0.70, Y: 0.65, Z: 0.60,
    0: 0.70, 1: 0.40, 2: 0.60, 3: 0.60, 4: 0.65, 5: 0.60, 6: 0.60, 7: 0.55, 8: 0.60, 9: 0.60,
    ' ': 0.25, '.': 0.35, ',': 0.30, '-': 0.50, "'": 0.30, '&': 0.70, '/': 0.40,
    '(': 0.35, ')': 0.35, '·': 0.20, ':': 0.30, '!': 0.30, '?': 0.50, '%': 0.70, '+': 0.60,
    // The WIDE punctuation. The em-quad dashes are exactly what their names say
    // — a flat 2em and 3em — and THAT is what cannot ride the fallback below,
    // which bills 1.10.
    //
    // TWO OF THESE ARE NOT IN EITHER WOFF2: `⸺` `⸻`. The HOST paints them, so
    // their numbers are readings of the host's fonts and no digest in
    // GLYPH_UPPER_FONTS pins them — `npm run fonts:measure` labels them
    // `unpinned` for exactly this reason, and holds them at their committed
    // values rather than overwriting them with one machine's reading.
    //
    // They measure identically under system-ui, `sans-serif` and a family that
    // cannot exist, so 2.00 / 3.00em is the LAST-RESORT notdef box, not a
    // measurement of any face that has the glyph. That still makes 2.05 / 3.05 a
    // real bound (a font that HAS them draws them at a definitional 2em and 3em,
    // and a font that lacks them draws the same box we measured), which is why
    // these two stay mapped: no single fallback value could bound them.
    //
    // THREE MORE USED TO SIT HERE — `―` (1.05), `→` (0.90) and `　` (1.05) — and
    // were DROPPED (2026-08-17) so they bill GLYPH_UPPER_MAX. They were unpinned
    // too, and every one was mapped BELOW the fallback: a narrower bound than
    // the fallback already gave, so on a host whose fonts paint them wider the
    // MAPPING was the thing under-counting. `fonts:measure` has been printing
    // "consider dropping the entry" for all three on every run.
    //
    // Dropping them was held back by one question — a wider advance breaks lines
    // earlier, which can change wrapping and push `placeLabels` into dropping a
    // name — and that question is now measured rather than assumed. Across the
    // 24 shipped decks carrying a quadrant or radar slide the rendered HTML is
    // BYTE-IDENTICAL (the three characters never reach this table at all: 66
    // billed label strings, 37 distinct characters, none non-ASCII), and so is a
    // purpose-built fixture whose labels DO carry them — 55 billed strings over
    // both faces and all three tracked rules. The advance is a per-character
    // average over the whole string, so re-billing one character of a 16-33
    // character label moves it +0.20% to +3.79%, never enough to flip
    // `charBudget`'s floor. Sensitivity was proven, not assumed: billing the
    // same three at 3.00 re-wraps 19 of the fixture's 24 labels.
    // See engineering/decisions/2026-08-12-sketch-label-voice.md.
    '—': 0.90, '–': 0.60, '⸺': 2.05, '⸻': 3.05,
    '…': 0.85, '•': 0.40, '™': 0.75, '°': 0.40, '×': 0.60,
    '€': 0.75, '£': 0.65,
  },
  hand: {
    A: 0.80, B: 0.65, C: 0.60, D: 0.75, E: 0.70, F: 0.60, G: 0.85, H: 0.75, I: 0.60,
    J: 0.65, K: 0.70, L: 0.55, M: 1.05, N: 0.80, O: 0.75, P: 0.65, Q: 0.80, R: 0.75,
    S: 0.60, T: 0.65, U: 0.70, V: 0.75, W: 1.05, X: 0.70, Y: 0.65, Z: 0.70,
    0: 0.70, 1: 0.45, 2: 0.70, 3: 0.70, 4: 0.70, 5: 0.65, 6: 0.75, 7: 0.70, 8: 0.75, 9: 0.70,
    ' ': 0.35, '.': 0.30, ',': 0.35, '-': 0.55, "'": 0.30, '&': 0.70, '/': 0.40,
    '(': 0.50, ')': 0.45, '·': 0.35, ':': 0.35, '!': 0.30, '?': 0.55, '%': 1.00, '+': 0.75,
    // See the clean table — including why `―` `→` `　` are no longer here.
    '—': 1.10, '–': 0.75, '⸺': 2.05, '⸻': 3.05,
    '…': 0.90, '•': 0.55, '™': 1.20, '°': 0.65, '×': 0.75,
    '€': 0.75, '£': 0.75,
  },
};

/**
 * What an UNMAPPED character bills, per UTF-16 unit.
 *
 * NOT "the widest glyph in the table", which is what an earlier cut said and
 * what the code did. That framing sounds safe and is not: the fallback would
 * then be the widest glyph we happened to MEASURE, while the set of characters
 * an author can type is unbounded. Measured against the shipped faces, a
 * three-em dash paints 3.00em — three times the widest letter — so a label of
 * them was estimated at 0.34x its painted width, an under-count and therefore
 * the clipping direction. The em-quad dashes are mapped above for that reason;
 * this constant covers what is left.
 *
 * 1.10 is chosen against the widest UNMAPPED thing measured: CJK, fullwidth
 * Latin and the ideographic space all sit at exactly 1.00em, Greek at 0.85,
 * arrows at 0.84, currency at <= 0.75. 1.10 clears the 1.00 cluster by 10%,
 * where the old `= widest mapped` gave CJK exactly ZERO margin.
 *
 * THE RESIDUAL, stated rather than implied away: a character that is neither in
 * the table nor narrower than 1.10em still under-counts. Nothing this repo can
 * enumerate is left in that gap, but a per-character table cannot promise a
 * universal bound — only real measurement could, and the module has no DOM. If
 * a label ever clips on an exotic script, this is the line to revisit.
 */
const GLYPH_UPPER_MAX = { clean: 1.10, hand: 1.10 };

/**
 * ── The FONT PIN: which bytes the table above is a claim about ────────────
 *
 * THE HOLE THIS CLOSES. `GLYPH_UPPER` is a measurement of two specific woff2
 * files, frozen as literals. So are the browser measurements the unit suite
 * compares it against (`MEASURED` in test/unit/transformers/svg-label.test.js).
 * Both sides of that comparison sit in the same repo, and NEITHER is derived
 * from the font. Bump `assets/fonts/outfit-700.woff2` and the painted width
 * moves while the table and the "measurements" hold still: the suite stays
 * green, `build:check` stays green, and quadrant + radar labels start
 * overrunning their boxes silently — which also hands `deCollideLabels` a box
 * narrower than the painted glyphs, so a name is routed straight through a
 * corner label. A green gate that cannot see the thing it is guarding is worse
 * than no gate, because it manufactures confidence.
 *
 * So the table names the bytes it was measured against, and
 * `checkFontMetricsPin` (tools/check-ownership.js, via `build:check`) fails the
 * build the moment a pinned face's digest moves. That does not re-derive the
 * table — it makes the font swap IMPOSSIBLE TO LAND SILENTLY, which is the
 * actual defect. The remediation is a command, not archaeology:
 * `npm run fonts:measure` re-measures every entry in real Chromium against the
 * new bytes and prints the corrected rows.
 *
 * KEYED BY FACE, and the gate holds the two key sets equal in both directions:
 * a face with a table but no pin fails, and a pin naming a face the table
 * dropped fails as stale. A third face therefore cannot be added un-pinned.
 *
 * EVERY HAND-MAINTAINED SUPPLY IS PINNED, not just the first one. Each face
 * ships TWICE from source: `assets/fonts/` is what the engine and the export
 * embed, and `docs/src/playground/fonts/` is a separate vendored copy (carrying
 * a wider latin subset — see assets/fonts/README.md) that `font-embed.js`
 * inlines into the Studio's live preview. That preview paints these very labels
 * through this very kernel, so pinning only `assets/` would have left the
 * Studio's supply free to move with every check green — the same hole one level
 * over. The two copies are metrically equivalent today: measured glyph by glyph
 * in Chromium at weight 700, they agree within 0.0004em across the whole table,
 * far inside the 0.05 quantization, so one table legitimately serves both.
 * `dist/fonts/` and `dist/marp-kit/fonts/` are deliberately NOT listed — they
 * are generated from `assets/` (HARD RULE #2) and `build:check` already
 * byte-diffs them.
 *
 * WHAT THE PIN DOES NOT CATCH, stated rather than implied away — and stated
 * accurately, because an earlier draft of this paragraph claimed cover that does
 * not exist. It watches FONT BYTES, and nothing else:
 *
 *   · THE LABELS' OWN CSS IS UNGUARDED. Re-tune `.quadrant-label` to
 *     `font-weight: 400` / `letter-spacing: 0.12em` and every gate stays green —
 *     verified, the unit suite passes 39/39 through exactly that edit. Nothing
 *     in test/unit/transformers/svg-label.test.js reads a stylesheet: it drives
 *     `upperAdvance` against frozen numbers with `TRACK` hardcoded. The same is
 *     true of the `tracking:` values the transforms pass. What that suite
 *     actually catches is an edit to `GLYPH_UPPER` or to `upperAdvance` itself.
 *   · THE THEME OVERRIDE SEAM IS UNGUARDED. `--font-body` / `--sketch-font-body`
 *     are documented as swappable (lib/base/base.docs.md), and a theme that
 *     re-points either paints a face this table never measured. `upperAdvance`'s
 *     unknown-face fallback does NOT cover that: `face` is computed as
 *     `hand ? 'hand' : 'clean'`, so both keys always exist and the `||` branch is
 *     unreachable — as its own comment says.
 *   · A CHROMIUM SHAPING CHANGE is caught by nothing here, and would surface as
 *     a `npm run fonts:measure` diff whenever someone runs it.
 */
const GLYPH_UPPER_FONTS = {
  clean: {
    family: 'Outfit',
    sources: [
      {
        file: 'assets/fonts/outfit-700.woff2',
        sha256: '5d5e3734089a74707292ce8a3e186def34cd63e33879f9ac3689a8d8da9d0706',
      },
      {
        file: 'docs/src/playground/fonts/outfit-700.woff2',
        sha256: '5d5e3734089a74707292ce8a3e186def34cd63e33879f9ac3689a8d8da9d0706',
      },
    ],
  },
  hand: {
    family: 'Shantell Sans',
    sources: [
      {
        file: 'assets/fonts/shantell-700.woff2',
        sha256: 'f7e25716f7da1d461996fa14050e92b6b7b9f271e7ef3d0d8b67872fc7aa7112',
      },
      {
        file: 'docs/src/playground/fonts/shantell-sans-700.woff2',
        sha256: 'f7e25716f7da1d461996fa14050e92b6b7b9f271e7ef3d0d8b67872fc7aa7112',
      },
    ],
  },
};

/**
 * The per-character advance of ONE uppercase, tracked string — the value to
 * pass as `advance`. Returns a per-character average deliberately: it drops
 * into the existing `advance` plumbing unchanged, and `measureLabel` re-asks
 * PER LINE (see the tighten loop there), so a narrow word averaged in with a
 * wide one cannot buy the wide one a budget it does not deserve.
 *
 * @param {string} text
 * @param {object} o
 * @param {boolean} [o.hand]     the label's CSS resolves to the hand sans
 *                               (`drawing: sketch`), selected from the slide's
 *                               class exactly as the gantt axis selects its
 *                               tick advance — so the math and the painted face
 *                               can never desync.
 * @param {number} [o.tracking]  the rule's `letter-spacing`, in em. Additive per
 *                               character, which is why the table holds glyphs
 *                               only and every tracked rule shares it.
 */
function upperAdvance(text, opts) {
  // `= {}` only defaults `undefined`, so an explicit null threw. Cheap to accept.
  const { hand = false, tracking = 0 } = opts || {};
  const face = hand ? 'hand' : 'clean';
  // An unknown face bills at the widest glyph across ALL known faces, not at the
  // clean table. Only two faces exist today, so this is unreachable — but the
  // `--sketch-font-body` / `--font-body` tokens are a documented theme override
  // seam (`lib/base/base.docs.md`), and the day a theme uses it the silent
  // failure would be measuring one face while painting another. Unknown → widest
  // keeps that in the direction that cannot clip, matching how an unmapped
  // CHARACTER is billed.
  const tbl = GLYPH_UPPER[face] || GLYPH_UPPER.clean;
  const max = GLYPH_UPPER[face]
    ? GLYPH_UPPER_MAX[face]
    : Math.max(...Object.values(GLYPH_UPPER_MAX));
  const src = String(text == null ? '' : text);
  if (!src.length) return max + tracking;
  // DIVIDE BY THE SOURCE LENGTH, NOT THE UPPERCASED ONE. This returns a
  // PER-CHARACTER number, and both consumers multiply it back by a count of the
  // SOURCE string — `charBudget` feeds a character budget to the line-breaker,
  // and `widestOf` does `line.length × advance`. `toUpperCase()` can EXPAND
  // (`ß`→`SS`, and the ligatures a paste out of a PDF or Word carries: `ﬄ`→`FFL`,
  // 1 character to 3), and CSS `text-transform: uppercase` performs the same
  // mapping — so the paint expands while the count does not. Dividing by the
  // expanded length diluted the advance by exactly the expansion factor, which
  // is an UNDER-count and therefore the clipping direction: measured, a corner
  // name of 16 `ﬄ` painted 356.97u into a 140u box, ran off the left edge of the
  // viewBox and printed through its neighbor. Billing the expansion against the
  // source count keeps the number consistent with what multiplies it.
  const upper = [...src.toUpperCase()];
  let sum = 0;
  for (const ch of upper) {
    // An unmapped ASTRAL code point (emoji, most historic scripts) is ONE glyph
    // spread over TWO UTF-16 units, and `src.length` — what the consumers count
    // — counts the units. Billing it once therefore halves it: `🙂🙂` estimated
    // 0.81x its painted width. Bill per unit so the denominator agrees.
    sum += tbl[ch] === undefined ? max * ch.length : tbl[ch];
  }
  return (sum + upper.length * tracking) / src.length;
}

/** Resolve `advance` — a number, or a per-string function from `upperAdvance`. */
function advanceFor(advance) {
  return typeof advance === 'function' ? advance : () => advance;
}

/**
 * How many characters fit on one line of `width` user units at `fontSize`.
 * Floors at 1 so a pathologically narrow box still makes progress (a 0-char
 * budget would make the line-breaker loop forever on a single long token).
 *
 * `advance` is a NUMBER here — callers holding a per-string function resolve it
 * first (`measureLabel` does). One passed in anyway is billed at its widest
 * reading (`upperAdvance('')` returns the face's widest glyph), so the mistake
 * costs an early break rather than a NaN budget.
 */
// On the phone ladder (chart-roles.js) every chart label is set in the body face (chart-family.styles.css § THE
// PHONE LADDER), which runs narrower than the conservative mono-calibrated default: Outfit measured 0.45 em a
// glyph in prose and 0.66 em in capitals at 47px (2026-11-09). 0.52 keeps a whole word on its line where 0.6 split
// `Enterprise` mid-word at the ladder's larger sizes.
const ADVANCE_LADDER = 0.52;

function charBudget(width, fontSize, advance = ADVANCE) {
  const adv = advance === ADVANCE && rolesActive() ? ADVANCE_LADDER : advance;
  const per = fontSize * (typeof adv === 'function' ? adv('') : adv);
  if (!(per > 0) || !(width > 0)) return 1;
  return Math.max(1, Math.floor(width / per));
}

/**
 * Break `text` to the given width WITHOUT emitting markup — the measurement
 * half of the emitter, for callers that need a label's box before they can
 * place it (the quadrant's de-collision pass measures every label first, then
 * nudges, then emits).
 *
 * `maxLines` caps the block height where geometry is hard-limited (a funnel
 * band's height, a gantt lane's height). Overflow past the cap ellipsizes the
 * LAST line rather than silently dropping text: a visible "…" is honest about
 * truncation, where a dropped line reads as data that was never there. Callers
 * generally derive maxLines from the space they actually have, so the cap is a
 * backstop, not the common path.
 */
/**
 * `line` cut to at most `cut` characters, ending on a whole word: a cut that lands inside a word
 * drops that word ("peaked afte…" reads as a typo; "peaked…" as a cut). A line that is one word
 * keeps its characters, since there is no whole word to fall back to.
 */
function clipToWords(line, cut) {
  const head = line.slice(0, cut);
  if (line.length <= cut || /\s/.test(line.charAt(cut))) return head.trimEnd();
  const space = head.search(/\s\S*$/);
  return (space > 0 ? head.slice(0, space) : head).trimEnd();
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;

function measureLabel(text, { width, fontSize, maxLines = Infinity, advance = ADVANCE, lineHeight = LINE_HEIGHT, weight }) {
  // ON THE CHART FORM KERNEL (./chart-form.js) a label breaks by its MEASURED width (./text-measure.js), at spaces
  // only. A word wider than the box takes the character budget below, which reports the cut it has to make.
  if (formActive() && advance === ADVANCE) {
    const src = String(text == null ? '' : text);
    const wr = wrapWords(src, width, fontSize, { weight });
    if (wr.fits && (wr.lines.length <= maxLines || !(maxLines >= 1))) {
      return { lines: wr.lines, height: (wr.lines.length - 1) * fontSize * lineHeight + fontSize, lineHeight: fontSize * lineHeight, truncated: false, split: false };
    }
    if (wr.fits) {
      const kept = wr.lines.slice(0, maxLines);
      let last = `${kept[maxLines - 1]} ${wr.lines[maxLines]}`;
      // Drop whole words off the end until the line and its ellipsis fit.
      while (last.includes(' ') && textWidth(`${last}…`, fontSize, { weight }) > width) last = last.slice(0, last.lastIndexOf(' '));
      kept[maxLines - 1] = textWidth(`${last}…`, fontSize, { weight }) <= width ? `${last}…` : `${kept[maxLines - 1]}…`;
      return { lines: kept, height: (kept.length - 1) * fontSize * lineHeight + fontSize, lineHeight: fontSize * lineHeight, truncated: true, split: false };
    }
  }
  const advOf = advanceFor(advance === ADVANCE && rolesActive() ? ADVANCE_LADDER : advance);
  const src = String(text == null ? '' : text);
  let budget = charBudget(width, fontSize, advOf(src));
  let lines = wrapLabelToLines(src, budget);
  // TIGHTEN PER LINE. A string-derived advance (`upperAdvance`) is the average
  // over the WHOLE label, so a narrow word can subsidize a wide one: `IL ILI
  // WORKFLOW` averages well under what the line `WORKFLOW` alone paints, and
  // that line would then be allowed past the width it was measured against.
  // Re-ask with the widest LINE's own advance and re-wrap until the budget
  // stops shrinking. Monotonic, so it converges; the guard bounds the
  // pathological case, and a single unbreakable word simply keeps its budget
  // (nothing can wrap one word — that is the same outcome as before).
  //
  // A NUMERIC advance is unaffected: `advOf` returns the same number for every
  // line, so the recomputed budget equals the first one and the loop exits on
  // its first pass. Every existing caller is byte-identical through here.
  for (let guard = 0; guard < 8 && budget > 1; guard++) {
    const worst = lines.reduce((w, l) => Math.max(w, advOf(l)), 0);
    const tighter = charBudget(width, fontSize, worst);
    if (tighter >= budget) break;
    budget = tighter;
    lines = wrapLabelToLines(src, budget);
  }
  // A word the breaker had to SPLIT: the lines no longer rejoin to the source's words.
  // `wrapLabelToLines` hard-breaks a token longer than the budget, so `FY20` in a 3-char
  // column paints as `FY2` over `0` — not a name the reader can match to its bar.
  // CJK wraps between characters by design (no spaces to break on), so a break there is not a
  // split word.
  const split = !CJK_RE.test(src) && lines.join(' ') !== src.trim().split(/\s+/).filter(Boolean).join(' ');
  let truncated = false;
  if (lines.length > maxLines && maxLines >= 1) {
    truncated = true;
    const kept = lines.slice(0, maxLines);
    const last = kept[maxLines - 1];
    // Trim to make room for the ellipsis, so the truncated line still fits the
    // budget it was broken to.
    let cut = Math.max(0, budget - 1);
    let ell = `${clipToWords(last, cut)}…`;
    // THE ELLIPSIZED LINE IS A NEW STRING, so it needs its own check. This runs
    // AFTER the tighten loop and replaces the last line's content, and `…` is
    // not one of the characters the budget was derived over — so a line at
    // exactly `budget` characters can paint past `width` once the ellipsis is
    // swapped in. Measured: an Arabic label (every glyph unmapped, so billed at
    // the fallback) came out at 140.8u in a 140u box. Shrink until it fits.
    // Bounded by `cut`; one character plus `…` is the floor, past which the
    // caller has asked for a box too narrow for any label.
    while (cut > 1 && ell.length * fontSize * advOf(ell) > width + 0.01) {
      cut -= 1;
      ell = `${clipToWords(last, cut)}…`;
    }
    kept[maxLines - 1] = ell;
    lines = kept;
  }
  return {
    lines,
    height: (lines.length - 1) * fontSize * lineHeight + fontSize,
    lineHeight: fontSize * lineHeight,
    // Whether the painted text is LESS than the label: ellipsized past `maxLines`, or a word
    // split mid-token. Read by the chart family's drop channel (label-drops.js `truncate`);
    // no placement decision reads it.
    truncated,
    split,
  };
}

/**
 * Emit one wrapping `<text>` element: a single `<text>` carrying one `<tspan>`
 * per line, each with an explicit `x` + `y` (absolute per-line placement, the
 * legend's convention — more robust than cumulative `dy`, which drifts if a
 * line is ever dropped and re-anchors wrong under `text-anchor`).
 *
 * @param {string} text         the label (tags already stripped by the caller)
 * @param {object} o
 * @param {number} o.x          anchor x, in viewBox user units
 * @param {number} o.y          anchor y — see `vAlign`
 * @param {number} o.width      the width the label may occupy, user units
 * @param {number} o.fontSize   nominal font size, user units (must match CSS)
 * @param {string} [o.anchor]   SVG `text-anchor`: start | middle | end
 * @param {string} [o.vAlign]   where `y` sits on the block:
 *                              'baseline' — y is the FIRST line's baseline (the
 *                                 single-line default; a 1-line label emits at
 *                                 exactly the y it always did);
 *                              'middle'  — the whole block is centered on y, so
 *                                 a label centered against geometry (a funnel
 *                                 band, a quadrant dot) STAYS centered as it
 *                                 grows lines instead of drifting downward;
 *                              'hanging' — y is the block's top edge.
 * @param {number} [o.maxLines] cap; the last line ellipsizes past it
 * @param {string} [o.className] class attribute
 * @param {string} [o.attrs]    extra attributes, pre-escaped by the caller
 *                              (data-mark, data-anima-role, dominant-baseline…)
 * @param {number} [o.lineHeight] line height as a ratio of fontSize
 * @param {boolean} [o.emitFontSize] emit the font-size attribute (default true —
 *                              the kernel owns the size it wrapped to). Pass
 *                              false only where CSS is the sole owner AND the
 *                              caller passed that same size in.
 * @returns {{ svg: string, lines: string[], height: number, top: number, bottom: number }}
 *          `top`/`bottom` are the block's vertical extent in user units — the
 *          caller uses them to grow its geometry or de-collide neighbors.
 */
// Where a `dominant-baseline` puts the GLYPHS relative to the anchor y, as
// multiples of the font size: [above, below]. This is not cosmetic — the
// de-collision pass compares these boxes, so a box computed for the wrong
// baseline guards empty space while the painted text sits somewhere else.
// (Exactly that: corner names are painted `hanging`, whose glyphs sit ENTIRELY
// BELOW y, but were boxed as if they sat above it — so item labels were routed
// around a phantom box and printed straight through "STRATEGIC BETS".)
const BASELINE_EXTENT = {
  auto: [0.78, 0.28],        // alphabetic — glyphs sit above the baseline
  alphabetic: [0.78, 0.28],
  hanging: [0.06, 1.00],     // glyphs hang below y
  middle: [0.53, 0.53],      // centered on y
  central: [0.53, 0.53],
};

function wrapSvgLabel(text, {
  x, y, width, fontSize,
  anchor = 'start',
  baseline = null,
  vAlign = 'baseline',
  maxLines = Infinity,
  className = '',
  attrs = '',
  lineHeight = LINE_HEIGHT,
  advance = ADVANCE,
  emitFontSize = true,
}) {
  const m = measureLabel(text, { width, fontSize, maxLines, advance, lineHeight });
  const LH = m.lineHeight;
  const ext = BASELINE_EXTENT[baseline] || BASELINE_EXTENT.auto;
  const n = m.lines.length;
  // First-line baseline. 'baseline' keeps a single-line label byte-identical to
  // the un-wrapped emitter it replaces; 'middle' lifts the block by half its
  // extra height so growth is symmetric about y; 'hanging' drops a full
  // font-size so y reads as the top edge.
  let firstBaseline = y;
  if (vAlign === 'middle') firstBaseline = y - ((n - 1) * LH) / 2;
  else if (vAlign === 'hanging') firstBaseline = y + fontSize;
  // 'bottom' — y is the LAST line's baseline, so the block grows UPWARD. This is
  // what a label sitting above the thing it names needs: extra lines must climb
  // away from the mark, never descend onto it. (With vAlign 'baseline' a
  // two-line label above a dot would put its second line on the dot.)
  else if (vAlign === 'bottom') firstBaseline = y - (n - 1) * LH;

  const cls = className ? ` class="${className}"` : '';
  const fs = emitFontSize ? ` font-size="${round(fontSize)}"` : '';
  // The emitter OWNS dominant-baseline when the caller declares one, so the box
  // math below and the painted glyphs cannot disagree.
  //
  // It is emitted on the <text> AND on every <tspan>, and the duplication is
  // load-bearing rather than belt-and-braces. A `<tspan>` carries its own
  // `dominant-baseline: auto`, and both SVG 1.1 (10.9.2) and SVG 2 say that on a
  // tspan `auto` keeps the PARENT's dominant baseline. Chromium does that.
  // WebKit resolves it to `alphabetic` instead — conforming to neither spec — so
  // y becomes the glyph baseline and the label paints high: 0.35em for `central`,
  // 0.72em for `hanging`, measured at 20px in both engines. Across the chart
  // gallery that put 107 of 256 labels 4-13px high on a 1280x720 slide in WebKit
  // and 0 in Chromium — and every gate in this repo renders through headless
  // Chromium, so nothing here could see it (#2297,
  // engineering/decisions/2026-09-22-webkit-tspan-baseline.md).
  const db = baseline ? ` dominant-baseline="${baseline}"` : '';
  const tspans = m.lines
    .map((ln, i) => `<tspan x="${round(x)}" y="${round(firstBaseline + i * LH)}"${db}>${xmlEsc(ln)}</tspan>`)
    .join('');
  const svg = `<text${cls}${fs} text-anchor="${anchor}"${db}${attrs}>${tspans}</text>`;

  return {
    svg,
    lines: m.lines,
    truncated: m.truncated,
    split: m.split,
    height: m.height,
    // Optical extent — the box the DE-COLLISION pass compares, so it brackets
    // the painted glyphs, not the baselines: ascent above the first baseline,
    // descent below the last. For the body faces this engine ships a baseline
    // sits ~0.78em below the ascender top and ~0.28em above the descender
    // bottom, which makes this box slightly TALLER than `height` (a pure
    // baseline-to-baseline + one line measure). That surplus is deliberate:
    // two labels whose optical boxes merely touch would still visually crowd,
    // so the pass separates them a hair before they actually overlap.
    top: firstBaseline - fontSize * ext[0],
    bottom: firstBaseline + (n - 1) * LH + fontSize * ext[1],
    // Horizontal extent, derived from the WIDEST line and the anchor. Two
    // labels only collide if they share horizontal space, so the de-collision
    // pass needs this as well as top/bottom — without it, a label on the left
    // of the chart would shove one on the right. Estimated with the same
    // conservative advance the line-breaker used, so it errs WIDE: the pass
    // separates a borderline pair rather than letting it print through.
    left: anchor === 'middle' ? x - widestOf(m.lines, fontSize, advance) / 2
      : anchor === 'end' ? x - widestOf(m.lines, fontSize, advance) : x,
    right: anchor === 'middle' ? x + widestOf(m.lines, fontSize, advance) / 2
      : anchor === 'end' ? x : x + widestOf(m.lines, fontSize, advance),
  };
}

/**
 * The painted width of the widest line, estimated in user units.
 *
 * Widest by PAINTED width, not by character count — with a per-string advance
 * the two disagree, and it is the painted one the de-collision pass compares.
 * (`ILLINOIS` is 8 characters and `WORKFLOW` is 8, and the second paints more
 * than twice the first.) A numeric advance collapses this to the old
 * `longest × fontSize × advance` exactly.
 */
function widestOf(lines, fontSize, advance) {
  const advOf = advanceFor(advance);
  return lines.reduce((w, l) => Math.max(w, l.length * advOf(l)), 0) * fontSize;
}

function round(n) {
  return Number(Number(n).toFixed(2)).toString();
}

/**
 * Push overlapping labels apart — the placement half of the problem.
 *
 * Wrapping fixes a label that is too WIDE for its box. It does nothing for two
 * labels that simply land on top of each other, which is a placement problem:
 * on a scatter chart, two points plotted close together carry two labels that
 * overprint no matter how narrow each one is. (Verified on the quadrant: two
 * dots in the same corner printed their names straight through each other, and
 * through the corner's own quadrant label.) So after wrapping, boxes get nudged.
 *
 * The pass is DETERMINISTIC and runs at build time — same input, same output,
 * every render path, and identical in the exported PDF. A runtime reflow would
 * diverge from the export and fight the anima clone.
 *
 * Greedy in the order given, so pass boxes in PRIORITY order: an earlier box
 * holds its place and later ones move around it. A box marked `fixed` never
 * moves at all — that is how a chart pins its structural labels (the quadrant's
 * corner names, an axis title) and lets only the data labels shift.
 *
 * Each box moves along its OWN `dir` (-1 = up, +1 = down), which is the
 * direction that carries it AWAY from the mark it names — a label sitting above
 * its dot moves further up, never down through the dot.
 *
 * @param {Array<{left:number,right:number,top:number,bottom:number,dir?:number,fixed?:boolean}>} boxes
 * @param {object} [o]
 * @param {number} [o.minGap]   clear space to keep between two boxes, user units
 * @param {number} [o.maxShift] give up past this much travel and leave the box
 *                              where it started: a label dragged half the chart
 *                              away from its own dot is worse than one that
 *                              slightly overlaps, because it now reads as
 *                              labeling something else.
 * @returns {number[]} the dy to apply to each input box, in the same order.
 */
function deCollideLabels(boxes, { minGap = 1.5, maxShift = 24 } = {}) {
  const shifts = new Array(boxes.length).fill(0);
  const placed = [];

  // Slide `b` along `dir` until it clears everything already placed. Re-scans
  // after each nudge, because moving clear of one box can slide it into
  // another. Bounded so a pathological cluster can't spin.
  const settle = (b, dir) => {
    let top = b.top;
    let bottom = b.bottom;
    let shift = 0;
    let guard = 0;
    let moved = true;
    while (moved && guard++ < 64) {
      moved = false;
      for (const q of placed) {
        const hits = b.left < q.right && b.right > q.left && top < q.bottom + minGap && bottom > q.top - minGap;
        if (!hits) continue;
        const delta = dir === 1 ? q.bottom + minGap - top : q.top - minGap - bottom;
        top += delta; bottom += delta; shift += delta;
        moved = true;
      }
    }
    return { top, bottom, shift, clear: !moved };
  };

  boxes.forEach((b, i) => {
    if (b.fixed) { placed.push({ ...b }); return; }
    const dir = b.dir === -1 ? -1 : 1;
    // The PREFERRED direction wins whenever it works. `dir` is not a hint, it
    // is the direction that carries the label away from the mark it names — a
    // label above its dot must climb, because descending would land it ON the
    // dot. Taking merely the SHORTER of the two would do exactly that.
    //
    // The opposite direction is a FALLBACK, used only when the preferred one
    // cannot succeed inside maxShift. That case is real: a dot near the top of
    // the plot wants its label above it, which is precisely where the
    // quadrant's corner name sits, so climbing would have to clear the whole
    // corner label and end up outside the plot. Dropping the label just below
    // its dot still reads as that dot's label; hovering it off in the margin
    // does not.
    const fwd = settle(b, dir);
    let pick = fwd;
    if (Math.abs(fwd.shift) > maxShift) {
      const back = settle(b, -dir);
      if (Math.abs(back.shift) <= maxShift) pick = back;
    }
    if (Math.abs(pick.shift) > maxShift) {
      // Both ways are too far to still read as this mark's label — leave it put
      // and accept the overlap. Recorded as 0 rather than clamped, so the label
      // stays anchored to its own dot instead of hovering at an arbitrary
      // distance from it.
      placed.push({ ...b });
      return;
    }
    shifts[i] = pick.shift;
    placed.push({ ...b, top: pick.top, bottom: pick.bottom });
  });
  return shifts;
}

/**
 * Where a label may sit relative to the mark it names. Eight anchors around the
 * dot, each carrying the anchor/baseline/vAlign that makes the block grow AWAY
 * from the mark — so a second line never descends onto the dot it labels.
 *
 * `cost` is the preference, and VERTICAL WINS. A name centered over or under its
 * point reads as that point's caption at a glance; a name off to one side reads
 * as a row in a list that happens to sit near a dot. So above and below come
 * first, the diagonals next (still mostly vertical), and pure left/right last —
 * and the gap is wide enough that a vertical position on a FURTHER ring beats a
 * horizontal one on the nearest (see RING_COST). A side placement is what you
 * fall back to when the column above and below a point is genuinely full.
 */
const LABEL_ANCHORS = [
  { key: 'above', dx: 0, dy: -1, cost: 0, anchor: 'middle', baseline: 'auto', vAlign: 'bottom' },
  { key: 'below', dx: 0, dy: 1, cost: 1, anchor: 'middle', baseline: 'hanging', vAlign: 'baseline' },
  { key: 'above-right', dx: 1, dy: -1, cost: 6, anchor: 'start', baseline: 'auto', vAlign: 'bottom' },
  { key: 'above-left', dx: -1, dy: -1, cost: 7, anchor: 'end', baseline: 'auto', vAlign: 'bottom' },
  { key: 'below-right', dx: 1, dy: 1, cost: 8, anchor: 'start', baseline: 'hanging', vAlign: 'baseline' },
  { key: 'below-left', dx: -1, dy: 1, cost: 9, anchor: 'end', baseline: 'hanging', vAlign: 'baseline' },
  { key: 'right', dx: 1, dy: 0, cost: 14, anchor: 'start', baseline: 'middle', vAlign: 'middle' },
  { key: 'left', dx: -1, dy: 0, cost: 15, anchor: 'end', baseline: 'middle', vAlign: 'middle' },
];

// What one extra ring of distance costs, in the same units as an anchor's
// `cost`. At 2, `above` on the THIRD ring (0 + 4) still beats `right` on the
// first (14) — which is the intent: a caption a little further above its point
// is read correctly, one beside it is read as a neighbor.
const RING_COST = 2;

/**
 * ── ORDER, in the same currency as the anchors ───────────────────────────
 *
 * WHAT A COLUMN OF NAMES CLAIMS. Two labels stacked in one column are read
 * top-to-bottom as an order, whether or not the pass meant one. So the rule is
 * not "rank the labels" — it is that the column must not CONTRADICT the marks
 * it names. Measured over 20,000 randomized layouts through this pass, 18.6% of
 * the label pairs sharing a column read against their own marks, and 6.3% did
 * so with marks a reader can plainly separate. That second number is not a
 * matter of taste: the reader can see one dot above the other and the names say
 * the opposite.
 *
 * WHY IT IS A COST AND NOT A COLLISION. An out-of-order position is still a
 * CLEAN position — nothing overlaps — so the penalty rides the anchor `cost`,
 * never the collision `score`. Two things follow, and both are the point. The
 * pass answers "that reads backwards" with a different ANCHOR, which is its own
 * native move (see the docblock on `placeLabels`); and when every clear
 * position reads backwards it takes one anyway, rather than dropping the label
 * or shoving it through a neighbor. Order is worth an anchor, never a name.
 *
 * WHY 10. The anchor scale runs 0 (`above`) to 15 (`left`), so 10 buys the
 * whole vertical family and both diagonals before it gives up on the order —
 * an inverted `above` (0 + 10) loses to a correct `below-left` (9) and to a
 * correct `above` one ring out (0 + 2). It stops short of buying a pure side
 * placement (14), which is the read this module deliberately avoids. Measured
 * on the same corpus, 10 takes the inversion rate from 18.61% to 6.04% and the
 * separable half from 6.33% to 2.50%. The neighbors bracket it: 1 is too weak
 * to change an anchor (16.78%), while 100 buys 0.31 points more and DROPS THREE
 * MORE NAMES for them (84 hidden against 81), which is the trade this module
 * refuses. What remains at 10 is the honest residue —
 * clusters where EVERY clear position reads backwards — so this pass makes a
 * column that does not contradict its marks, and never advertises one as a rank
 * readout.
 */
const ORDER_COST = 10;

// How much of the narrower box two labels must share horizontally before they
// count as ONE COLUMN. At half, a name set directly over another is a column
// and a name a full box-width to the side is not — which is the distinction a
// reader makes. Boxes that barely graze each other carry no order at all.
const COLUMN_SHARE = 0.5;

// Below this the label is already touching its mark, and a connector between
// two things that are visibly together is noise — a 2-unit stub reads as a
// speck of dirt, not as a leader. Measured against what it is FOR: on the two
// densest slides in the tree, every label whose nearest mark is not its own
// (3 of 12 on the scatter stress slide, 6 of 14 on the quadrant one) is still
// covered at this threshold, and raising it further covers no more.
const LEADER_MIN_GAP = 5;

/** Horizontal share of the narrower box — see COLUMN_SHARE. */
function columnShare(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  // `w > 0` and not `!(w <= 0)`: a NaN box must fail CLOSED. Written the other
  // way, NaN slips past the guard and returns NaN, and the caller's
  // `NaN < COLUMN_SHARE` is false — so a pair with no computable overlap gets
  // billed as sharing a column. Not reachable from a finite mark today; free to
  // rule out, and the wrong side to be wrong on.
  if (!(w > 0)) return 0;
  return w / Math.min(a.right - a.left, b.right - b.left);
}

/**
 * A hairline from a mark to the label that names it.
 *
 * THE DEFECT THIS FIXES, seen on real renders of both callers. `placeLabels`
 * searches three rings out from a mark, and on a tight cluster the labels that
 * lose the first ring end up a line-height or two away — far enough that a
 * reader cannot tell which of several adjacent marks a name belongs to. It is
 * not a placement problem the pass can solve: there is genuinely nowhere
 * adjacent left to put them. So the label keeps the position the pass found and
 * a leader states the ownership.
 *
 * PROXIMITY IS THE THING BEING REPAIRED, and it is measurable. On the quadrant's
 * fourteen-initiative stress slide, SIX of the fourteen names sit nearer another
 * initiative's dot than their own — so proximity, the only channel that chart
 * had, gives the wrong answer six times. This draws ten lines there and covers
 * all six. On an ordinary six-item quadrant it draws none and the render is
 * unchanged, because no label had to travel.
 *
 * Drawn only when it is NEEDED — a label already touching its mark gets none.
 * The line stops a hair outside the mark and a hair short of the box, so it
 * touches neither and reads as a pointer rather than a tether.
 *
 * AND ONLY WHEN THE CORRIDOR IS CLEAR. `placeLabels` guarantees the label's BOX
 * clears everything; it says nothing about the space between the box and the
 * mark, and this pass paints exactly that space. On the quadrant's `bubble`
 * gallery slide the first cut drew "Weekly signal brief" straight down through
 * the word *calibration* in the name above it — 10.1 of the segment's 12.3
 * units inside another label's box, entering the ink mid-word. A reader tracing
 * that line lands on the wrong name, which is the misattribution this whole
 * mechanism exists to remove.
 *
 * So a caller hands over what the corridor must not cross, and the line is
 * aimed at the NEAREST POINT OF THE LABEL THAT CAN BE REACHED CLEANLY: the
 * point a reader's own eye would pick first, then the box's corners and edge
 * midpoints, in order of distance from the mark. A label reachable at none of
 * them gets no leader at all — the same call the module already makes about a
 * label it cannot place, because an honestly missing pointer beats a
 * confidently wrong one.
 *
 * The re-route is not decoration, and the first cut of this pass left it out on
 * the guess that a corner would read as pointing past the name. Measured on the
 * quadrant's fourteen-initiative stress slide, eight names want a leader: seven
 * are reachable head-on and ONE is only reachable at a corner, so dropping the
 * re-route is the difference between every name being attributable and one
 * orphan. On a genuinely packed corner it stops helping — six names inside four
 * points leave three whose every corridor is blocked, and drawing nothing there
 * is the honest answer.
 *
 * @param {{cx:number, cy:number, r:number}} mark the mark being named
 * @param {{svg:string, box:object}} placed one `placeLabels` result; a hidden
 *        label (empty `svg`) gets no leader, because there is nothing to lead to
 * @param {object} [o]
 * @param {string} [o.className] the painted class — one shared rule, see
 *        chart-family.styles.css § Label leaders
 * @param {number} [o.minGap] the clearance below which no line is drawn
 * @param {Array} [o.avoid] boxes the segment must not enter — the other labels
 *        and the other marks. The label's OWN box is not one of them: the line
 *        ends there by construction.
 * @param {Function} [o.onBlocked] called when the label needs a leader and no corridor to it is clear
 * @returns {string} one `<line>`, or '' when no leader is warranted
 */
function leaderLine(mark, placed, { className = 'chart-leader', minGap = LEADER_MIN_GAP, avoid = [], onBlocked = null } = {}) {
  if (!mark || !placed?.svg || !placed.box) return '';
  const { cx, cy, r } = mark;
  const b = placed.box;
  const targets = leaderTargets(cx, cy, b);
  // WHETHER a leader is warranted is decided on the NEAREST point and nowhere
  // else: that is what "the label is already touching its mark" means. Asking
  // each candidate in turn would draw a line to a far corner of a box the mark
  // is sitting inside — a leader for a label that needs none.
  const [n0x, n0y] = targets[0];
  if (!(Math.hypot(n0x - cx, n0y - cy) > r + minGap)) return '';
  for (const [px, py] of targets) {
    const dx = px - cx;
    const dy = py - cy;
    const dist = Math.hypot(dx, dy);
    if (dist === 0) continue;
    const ux = dx / dist;
    const uy = dy / dist;
    const x1 = cx + ux * (r + 0.9);
    const y1 = cy + uy * (r + 0.9);
    const x2 = px - ux * 1.2;
    const y2 = py - uy * 1.2;
    if (avoid.some((box) => box && segmentEntersBox(x1, y1, x2, y2, box))) continue;
    return `<line class="${className}" x1="${round(x1)}" y1="${round(y1)}" `
      + `x2="${round(x2)}" y2="${round(y2)}"/>`;
  }
  // The label sits away from its mark and every corridor to it is blocked: it is painted with nothing tying it to
  // its mark. A caller that can do better (a larger canvas, scatter on the chart form kernel) is told.
  if (onBlocked) onBlocked();
  return '';
}

/**
 * Where a leader may land on its label's box, nearest first.
 *
 * The first entry is the point a reader's own eye would pick — the closest
 * point on the box to the mark — and it is what gets drawn whenever its
 * corridor is clear, which is the overwhelming majority. The rest are the four
 * corners and the four edge midpoints, sorted by distance so a blocked head-on
 * line falls back to the closest alternative rather than the far side of the
 * name.
 */
function leaderTargets(cx, cy, b) {
  const midX = (b.left + b.right) / 2;
  const midY = (b.top + b.bottom) / 2;
  const nearest = [Math.min(Math.max(cx, b.left), b.right), Math.min(Math.max(cy, b.top), b.bottom)];
  const rest = [
    [b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom],
    [midX, b.top], [midX, b.bottom], [b.left, midY], [b.right, midY],
  ].sort((p, q) => Math.hypot(p[0] - cx, p[1] - cy) - Math.hypot(q[0] - cx, q[1] - cy));
  return [nearest, ...rest];
}

/**
 * Does the segment pass through the INTERIOR of this box?
 *
 * Liang-Barsky, which is the cheap standard answer and the one that gets the
 * degenerate cases right: a segment that merely grazes an edge, or ends exactly
 * on one, is not "through" it, so a leader is not refused for touching the
 * neighbor it is trying to avoid. A zero-length segment is inside nothing.
 */
function segmentEntersBox(x1, y1, x2, y2, box) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (p === 0) return q >= 0;   // parallel to this edge: inside iff not beyond it
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  if (!clip(-dx, x1 - box.left) || !clip(dx, box.right - x1)
    || !clip(-dy, y1 - box.top) || !clip(dy, box.bottom - y1)) return false;
  // A positive-length overlap is a crossing; a single touching point is not.
  return t1 > t0;
}

function overlapArea(a, b, gap) {
  const w = Math.min(a.right, b.right + gap) - Math.max(a.left, b.left - gap);
  const h = Math.min(a.bottom, b.bottom + gap) - Math.max(a.top, b.top - gap);
  return w > 0 && h > 0 ? w * h : 0;
}

function escapesBounds(box, bounds) {
  if (!bounds) return 0;
  return Math.max(0, bounds.x0 - box.left) + Math.max(0, box.right - bounds.x1)
    + Math.max(0, bounds.y0 - box.top) + Math.max(0, box.bottom - bounds.y1);
}

/**
 * Place a set of scatter labels next to the marks they name.
 *
 * THE PROBLEM THIS REPLACES. Placement used to be one guess plus a slide along
 * one axis: a zone heuristic picked above/below/beside per dot, then
 * `deCollideLabels` pushed the box until it cleared. Two things followed, both
 * visible on a real deck. A label that started in a crowded spot slid a long way
 * from its dot — up to `maxShift`, a fifth of the plot — and read as labeling
 * something else. And every label in a cluster slid the SAME direction, so three
 * names stacked into a column while their three dots stayed where they were.
 *
 * A slide cannot fix that, because the problem is not that the label is in the
 * wrong PLACE; it is that there is only one place on offer. So this pass offers
 * eight (`LABEL_ANCHORS`) and picks per label:
 *
 *   - reject a position that overlaps an already-placed label, any mark, any
 *     fixed obstacle, or that leaves `bounds`;
 *   - among what survives, take the most preferred (above > below > sides >
 *     diagonals);
 *   - if NOTHING survives, take the position with the least overlap and nudge it
 *     a little (bounded by `nudge`, not by half the chart).
 *
 * The property that matters: a label is always ADJACENT to its own mark. The
 * distance is bounded by the mark's radius plus `gap`, never by a travel budget.
 * Two dots close together get different SIDES rather than a stack.
 *
 * Greedy in the order given and fully deterministic — same input, same output,
 * every render path, identical in the exported PDF.
 *
 * @param {Array<{text:string, cx:number, cy:number, r:number, spec:object}>} items
 *        `spec` is the wrap spec minus placement (width, fontSize, maxLines,
 *        className, attrs, advance, emitFontSize).
 * @param {object} [o]
 * @param {Array} [o.obstacles] fixed boxes {left,right,top,bottom} to avoid
 * @param {object} [o.bounds]   {x0,y0,x1,y1} the label must stay inside
 * @param {number} [o.gap]      clear space between a mark and its label
 * @param {number} [o.minGap]   clear space between two labels
 * @param {number} [o.nudge]    max travel for the no-feasible-position fallback
 * @returns {Array<{svg:string, box:object, anchorKey:string}>} in input order
 */
/**
 * What this candidate position would cost in ORDER — see ORDER_COST.
 *
 * One `ORDER_COST` per already-placed label that shares this candidate's column
 * and would end up on the wrong side of it. Counted rather than flagged, so a
 * position that reads backwards against three neighbors loses to one that reads
 * backwards against one.
 *
 * TIES ARE FREE, on BOTH sides, and each side is a separate escape. Two labels
 * whose box centers land on the same line make no claim about which mark is
 * higher — neither reading is contradicted. And two MARKS at the same height
 * make no claim either: there is no order to contradict, so every position for
 * the second label would otherwise be billed the same penalty and the pass
 * would leave the column for no reason at all.
 */
function orderPenalty(cand, item, placed, placedMarks) {
  let penalty = 0;
  const mid = (cand.top + cand.bottom) / 2;
  for (let i = 0; i < placed.length; i++) {
    if (columnShare(cand, placed[i]) < COLUMN_SHARE) continue;
    const markSign = Math.sign(item.cy - placedMarks[i].cy);
    if (markSign === 0) continue;
    const qMid = (placed[i].top + placed[i].bottom) / 2;
    const labelSign = Math.sign(mid - qMid);
    if (labelSign !== 0 && labelSign !== markSign) penalty += ORDER_COST;
  }
  return penalty;
}

function placeLabels(items, { obstacles = [], bounds = null, gap = 4, minGap = 1.5, nudge = 24 } = {}) {
  // Every mark is an obstacle for every label — including its OWN, which is why
  // each anchor starts a radius away. A label over a data point hides the value
  // it is naming, which is worse than a label over another label.
  const marks = items.map((it) => ({
    left: it.cx - it.r, right: it.cx + it.r, top: it.cy - it.r, bottom: it.cy + it.r,
  }));
  const blocked = obstacles.concat(marks);
  const placed = [];
  // The mark each placed label names, in step with `placed`. The order term
  // needs the MARK's position, not the label's, and `placed` carries boxes.
  const placedMarks = [];
  const out = [];

  for (const it of items) {
    let best = null;
    let leastOverlap = null;
    // Eight anchors at three distances. One ring is not enough for a real
    // cluster — four dots inside ~15 units leave no clear spot at a single
    // reach, and the whole point of this pass is that the answer to "no room"
    // is another POSITION, not a long slide. A further ring costs a little
    // adjacency, which is why it is scored, but the label is still unmistakably
    // that dot's.
    //
    // Every clear position is scored and the CHEAPEST wins — not the first one
    // found. Taking the first would make the ring loop the outer preference and
    // put a label beside its point rather than one line further above it, which
    // is the weaker read (see LABEL_ANCHORS).
    const step = (it.spec.fontSize || 8.5) * LINE_HEIGHT;
    for (let ring = 0; ring < 3; ring++) {
      const ringCost = ring * RING_COST;
      // Nothing on a further ring can beat what we already have.
      if (best && ringCost >= best.cost) break;
      for (const a of LABEL_ANCHORS) {
        const cost = ringCost + a.cost;
        if (best && cost >= best.cost) continue;
        const reach = it.r + gap + ring * step;
        const cand = wrapSvgLabel(it.text, {
          ...it.spec,
          x: it.cx + a.dx * reach,
          y: it.cy + a.dy * reach,
          anchor: a.anchor, baseline: a.baseline, vAlign: a.vAlign,
        });
        // A label over a MARK hides the value it names, which is strictly worse
        // than a label over another label — so it is weighted far heavier, and
        // leaving the plot heavier still.
        const onMark = blocked.reduce((s, b) => s + overlapArea(cand, b, 0), 0);
        const onLabel = placed.reduce((s, b) => s + overlapArea(cand, b, minGap), 0);
        // ORDER rides the anchor cost, never the collision score — see
        // ORDER_COST. A position that reads backwards against a label already
        // in this column is still CLEAN; it has just become expensive.
        const ordered = cost + orderPenalty(cand, it, placed, placedMarks);
        // The un-penalized `cost` is a lower bound on `ordered`, so the two
        // prunes above stay valid: nothing further out can beat what we hold.
        if (best && ordered >= best.cost) continue;
        const score = onMark * 1000 + onLabel + escapesBounds(cand, bounds) * 5000;
        if (score === 0) { best = { cand, a, cost: ordered, ring, reach }; continue; }
        // Ring and preference only break ties between equally-bad spots; they
        // must never outweigh an actual collision.
        const ranked = score + ordered * 0.01;
        // Carry the REACH: the least-bad candidate may have come from ring 1 or
        // 2, and the fallback below re-emits it. Re-deriving the reach from ring
        // 0 there would move the label to a position that was never scored.
        if (!leastOverlap || ranked < leastOverlap.score) leastOverlap = { cand, a, ring, reach, score: ranked };
      }
    }

    let chosen = best;
    const fellBack = !chosen;
    if (!chosen) {
      // Nothing clears. Keep the least-bad position — still beside its own mark
      // — and nudge it a little along the direction that leads away from the
      // mark. A small nudge is a tidy-up; a long one is the old defect.
      //
      // Re-emitted at the reach it was SCORED at, not at ring 0: the least-bad
      // candidate can come from any ring, and rebuilding it at a different
      // distance would place the label somewhere the pass never evaluated —
      // possibly straight back into an overlap it had just avoided.
      const { cand, a, reach, ring } = leastOverlap;
      const dir = a.dy === 0 ? 1 : a.dy;
      const [dy] = deCollideLabels(
        blocked.concat(placed).map((b) => ({ ...b, fixed: true })).concat([{ ...cand, dir }]),
        { minGap, maxShift: nudge },
      ).slice(-1);
      chosen = dy
        ? {
          a, ring, reach,
          cand: wrapSvgLabel(it.text, {
            ...it.spec,
            x: it.cx + a.dx * reach,
            y: it.cy + a.dy * reach + dy,
            anchor: a.anchor, baseline: a.baseline, vAlign: a.vAlign,
          }),
        }
        : { cand, a, ring, reach };

      // HIDE-OVERLAP. Some sets simply cannot be laid out: five three-line names
      // in one quadrant is ~76% of that quadrant's area in label, and no choice
      // of position fixes an area problem. The old pass answered by painting
      // them on top of each other, which is the worst available outcome — two
      // overprinted names are not one readable name plus one lost, they are two
      // lost, and the reader cannot tell it happened.
      //
      // So a label that STILL collides after every position and the nudge is
      // dropped rather than painted through its neighbor. Nothing is lost from
      // the artifact: the name rides `data-label` on the mark, the mark-detail
      // popover, and the slide's speaker note. This is the same call the
      // decision note already makes about truncation — an honestly missing label
      // beats a confidently wrong one — and it is what every serious charting
      // library does (ECharts calls it `hideOverlap`).
      const residual = blocked.reduce((t, b) => t + overlapArea(chosen.cand, b, 0), 0) * 1000
        + placed.reduce((t, b) => t + overlapArea(chosen.cand, b, 0), 0);
      if (residual > 0) {
        // `label` rides along so the caller can REPORT what was dropped (#2171).
        // Carried rather than noted here: `quadrant` runs this whole pass once per
        // rung of its nine-rung ladder and keeps one, so a note taken inside the
        // search would report every rejected rung's casualties as if they shipped.
        // The caller notes the array it actually emits — see label-drops.js.
        out.push({ svg: '', box: chosen.cand, anchorKey: chosen.a.key, ring: chosen.ring, reach: chosen.reach, fallback: fellBack, hidden: true, label: it.text });
        continue;
      }
    }
    placed.push(chosen.cand);
    placedMarks.push(it);
    out.push({ svg: chosen.cand.svg, box: chosen.cand, anchorKey: chosen.a.key, ring: chosen.ring, reach: chosen.reach, fallback: fellBack, label: it.text });
  }
  return out;
}

/**
 * A printed value's leading hyphen set as U+2212 MINUS SIGN: `-0.9` → `−0.9`, `-$2M` → `−$2M`. An author's typed
 * value is printed as written except this one character: a hyphen sits low and short beside the figures, where a true
 * minus is the width and height of a `+` (cartesian.js `signed` sets one on every value a chart formats itself). Only a
 * hyphen that leads a number is touched, never one inside a word or a range.
 */
function trueMinus(text) {
  if (typeof text !== 'string' || text.length < 2 || text[0] !== '-') return text;
  return '0123456789.$€£¥'.includes(text[1]) ? `\u2212${text.slice(1)}` : text;
}

module.exports = {
  trueMinus,
  wrapSvgLabel, measureLabel, charBudget, deCollideLabels, placeLabels, leaderLine,
  segmentEntersBox,
  LABEL_ANCHORS, upperAdvance, GLYPH_UPPER, GLYPH_UPPER_MAX, GLYPH_UPPER_FONTS,
  ADVANCE, ADVANCE_MONO_TRACKED, ADVANCE_HAND_TRACKED, LINE_HEIGHT, BASELINE_EXTENT,
  ORDER_COST, COLUMN_SHARE, LEADER_MIN_GAP, columnShare,
};
