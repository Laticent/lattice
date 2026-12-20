#!/usr/bin/env node
/**
 * Generates lib/plugins/chart-family/chart-family.styles.generated.css — the chart finishes' rules.
 *
 * A finish moves color; it never adds or removes it, and it never touches structure
 * (engineering/chart-styling.md §3). The deck picks one with `chart-finish:`
 * (lib/core/resolve-chart-finish.js), which stamps `chart-finish-<name>` on every section;
 * this writes the rules those classes switch on into
 * lib/plugins/chart-family/chart-family.styles.generated.css, which tools/build-css.js
 * bundles after every chart member's own CSS.
 *
 * WHAT A RULE REACHES. Only a mark that carries the mark contract (slot-contract.md):
 * `data-hue` names the category, `data-encodes` the encoding, `data-paint` the property.
 * A mark with no `data-paint` is not a finish's to touch — the line's stroke-painted series
 * path is the case that proves it. Which marks carry TEXT (and so take the quieter backdrop
 * level) is read from each manifest's `kernel.marks[].bears`, never inferred: every inference
 * of it was wrong on the render (mark-declaration.md). Status marks carry no `data-hue`, so
 * the few that take paint are listed in STATUS_MARKS with the member's own hue/ink channel.
 *
 * THE LEVELS are the ones `finish-coherence.md` settled by measurement, and were first
 * written by the prototype generator tools/gen-chart-finish-css.py. Two floors hold under
 * every finish: every mark carries an ink edge, and every element that NAMES a mark wears
 * that mark's ink — under `tone` there is one hue, so a name wears its ink. (The prototype's
 * "names go neutral under tone" block broke the second floor, and is not carried over.)
 *
 * SPECIFICITY IS KEPT LOW ON PURPOSE. Each rule is `section.chart-finish-X :where(<mark>)` (X is one finish, or an
 * `:is()` of several: the shared rules read the `--finish-*` values and name no finish)
 * — (0,1,1) — with `!important`, because member paint arrives as inline `url(#)` gradient
 * fills. `!important` alone beats every member rule (no chart member marks paint
 * `!important`). What must beat a FINISH is a texture: the a11y themes paint their
 * categorical pattern fills with `!important` rules of (0,3,1) and up, and themes load after
 * lattice.css. Were this rule any more specific, picking a finish would strip the texture
 * channel from a colorblind reader. So a theme's texture wins, and that is the design.
 *
 * TWO ARMS, NOT A LEADING `:is()`, for every mark rule. `section.…` is the slide; `figure.…` is Read·Article's
 * re-hosted chart, which carries the token over (prose-projection.mjs `withMarks`). The ONE leading `:is()` is the
 * token blocks' third head (`:is(section, figure).chart-finish-X .chart-frame`): it declares values, not paint, and must
 * reach the frame a pane nests, where the chart family's variables live.
 *
 * WIDTHS. An SVG `stroke-width` is in viewBox units (chart-styling.md §2), so an edge is
 * `calc(var(--chart-edge) * k)` under `vector-effect: non-scaling-stroke`. An HTML mark
 * takes its edge as an inset box-shadow, never a border: a border changes the box, and a
 * finish never touches structure.
 *
 *   node tools/build-chart-finish-css.js           write the file
 *   node tools/build-chart-finish-css.js --check   freshness gate (build:check)
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'lib', 'plugins', 'chart-family', 'chart-family.styles.generated.css');
const check = process.argv.includes('--check');
const silent = process.argv.includes('--silent');

const { CHART_FINISHES } = require('../lib/core/resolve-chart-finish');

const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8];
// tone: one hue, eight value steps (the ramp the tone key publishes).
const TONE = [92, 76, 61, 47, 34, 22, 14, 9];
// tone on a DARK slide: the same order with a higher floor. Taken toward the navy canvas, the light ladder's last three
// steps (22, 14, 9%) sat within a hair of the slide, so a map's low regions, a quadrant's dots and a tower's small cells
// vanished (the tone audit, #2908). The dark ladder stops at 29%.
const TONE_D = [92, 78, 66, 56, 47, 40, 34, 29];
// tone's light-slide ladder mixes toward a PALE BLUE that keeps the hue's color, not toward white: a pale tint of a deep
// blue taken toward white keeps a fifth of its chroma and reads grey (a journey stage bar, a flowchart node). The base
// is the tone hue ITSELF lifted to near-white with 30% of its color (relative color, so it waits behind the same
// @supports guard as the text inks; an engine without it keeps the plain canvas, the old look). It is NOT a theme token:
// `--cat-1-pale` is the palette's slot-1 fill, a different hue from `--chart-cat-1-hue` on most themes (atelier, laguna,
// crepuscolo), and a base of another hue dragged every pale step toward it (the checker, #2908). The dark ladder mixes
// toward the canvas.
const TONE_BASE_REL = 'oklab(from var(--finish-one) 0.97 calc(a * 0.3) calc(b * 0.3))';
// a pie's wedges on a DARK slide: wedges touch, so each needs a lightness gap to the next, and TONE_D's steps (a mix of the
// hue toward the canvas, which tops out at the hue's own lightness) left adjacent wedges 0.032 to 0.047 OKLab apart on
// indaco (wedge 3 beside wedge 4 read as one blue). The pie mixes the hue's INK (the lighter member of the same hue) toward
// the canvas instead, a wider range of the one hue.
const TONE_PIE_D = [100, 83, 66, 50, 36, 28, 22, 18];
// tone for a mark that CARRIES TEXT — same order, quiet enough to keep its text above
// 4.5:1. The levels and their measurement are finish-coherence.md §Levels (in
// engineering/decisions/2026-09-07-chart-design-language/); the two modes differ.
const TONE_TEXT = [30, 27, 24, 21, 18, 15, 12, 9];
const TONE_TEXT_D = [35, 31, 28, 24, 21, 17, 14, 10];
/**
 * TONE'S ONE STATUS LEVEL, per mode (#2908: one status level per finish). A status keeps its own hue under tone; this
 * is how strongly. It was the text level (30% light, 35% dark), a pale wash beside tone's category shades (which start at
 * 92%), and on a dark slide a wash that all but vanished. The 2026-11-16 status triplets made each status a curated
 * solid that sits with the categories, so tone keeps it near that solid on both faces, under the status's own ink
 * (`--finish-status-k` / `-k-d` at 0%): the curated fill itself on light (100%; any mix toward the paper would take the
 * paper ink under the fill's 4.5:1), and 88% on dark (the least at which the ink keeps 5:1 on every palette, a11y
 * included). A first cut held light at a 40% wash under the heading ink, which read as pastel beside tone's 92% shades
 * and turned blocked a soft pink. tools/chart-finish-reach.mjs holds every text run. engineering/decisions/2026-11-16-status-triplets.md §4.
 */
const TONE_STATUS = [100, 88];

/**
 * ETCH'S DARK BODY clears 3:1 against the slide (WCAG 1.4.11). It was the category hue at 40% toward the canvas, and
 * on every built-in dark face that measured 1.14 to 1.57:1 at its worst slot (onyx the lowest, indaco 1.57): the outline
 * carried the bar and the fill all but vanished. The hue cannot fix it at any level that is still etch: onyx's darkest
 * hue clears 3:1 only at 99%, which is pigment. So the dark body mixes the category INK (the lighter member of the same
 * hue, the one the doubled edge is drawn in) toward the canvas instead. 78% is the least that holds 3:1 on every slot of
 * every built-in palette in dark (onyx slot 3, 3.19:1; most land 3.5 to 4.5:1), and it keeps the edge a step lighter
 * than the body. test/unit/components/chart-finish-contrast.test.js holds it. The light face is unchanged (the hue at 30%).
 */
const ETCH_BODY_INK_D = 78;

/** The levels, per finish (finish-coherence.md §Levels). `[light, dark]` pairs. */
const F = {
  // Pigment IS the solids (chart-family.styles.css § THE SOLID TIER): every body, with text on it or not, is the
  // concept's curated solid at full strength, and its text is `--chart-on-mark` at 7:1.
  pigment: { body: [100, 100], backdrop: [100, 100], layered: 0.22, edge: 1, edgeBackdrop: 1, border: 1 },
  // Etch's dark body is the category INK at 78%, not the hue at 40% (ETCH_BODY_INK_D, below).
  etch: { body: [30, ETCH_BODY_INK_D], backdrop: [14, 19], layered: 0.1, edge: 2.6, edgeBackdrop: 3, border: 0 },
  tone: { edge: 1, edgeBackdrop: 2.5, border: 0 },
};

/**
 * A RAMP UNDER A FINISH — a STEP TABLE, not a band (THEME 1.0 §4.1; token note §9.12). A ramp mark says which step of
 * the theme's nine-step `--seq-N` it is (`data-ramp`); a finish repaints step N as step `STEP_TABLE[finish][N - 1]`,
 * with that step's own curated ink (`--on-seq-M`). No finish mixes a ramp color, so every finished ramp is still a
 * color the theme curated and an ink measured on it. Each table keeps its finish's character on the new ramp:
 *   pigment  identity: the full ramp, deep end included. Pigment is the default finish, so the ramp IS its look.
 *   etch     the quiet lower half: 1,2,2,3,3,4,4,5,5. A heatmap's five stops (steps 1,3,5,7,9) land on 1,2,3,4,5.
 *   tone     banded: a lifted floor and a held top, 2,3,3,4,5,5,6,6,7. A heatmap's stops land on 2,3,5,6,7.
 * A map has nine classes, so under etch and tone two neighboring classes share a step BY DESIGN (the owner's ruling):
 * the finish trades class resolution for its character, and the key shows the same merge, so nothing misreads. A
 * heatmap's five stops never merge under any table.
 */
const STEP_TABLE = {
  pigment: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  etch: [1, 2, 2, 3, 3, 4, 4, 5, 5],
  tone: [2, 3, 3, 4, 5, 5, 6, 6, 7],
};

/**
 * THE DIVERGING STEP TABLE — the sequential table, mirrored onto each half of `--div-N` (THEME 1.0 §4.1). A diverging
 * mark carries its step as `data-div` (1 the negative end, 5 the neutral middle, 9 the positive end). Each half reads
 * as a five-step sequential ramp from the middle out: distance d = |N − 5| (0..4) is the sequential ramp's odd step
 * 2d + 1 (the heatmap's five stops), which the finish's STEP_TABLE moves to step M; the new distance is (M − 1) / 2,
 * rounded half up, and the side is kept. Two guards make it a diverging table, not a copy:
 *   - the middle stays the middle (d 0 → 0): tone's lifted floor would otherwise color "at the center";
 *   - a signed step never reaches the middle (d ≥ 1 → ≥ 1): a finish trades depth, never the sign.
 * So no finish crosses the middle, and every half keeps its finish's character:
 *   pigment  identity.
 *   etch     the quiet half nearer the middle: 1,2,3,4,5,6,7,8,9 → 3,3,4,4,5,6,6,7,7.
 *   tone     a held end: → 2,2,3,4,5,6,7,8,8.
 * The bar's two signs (steps 2 and 8) land on 3/7 under etch and stay 2/8 under tone.
 */
function divTable(seq) {
  return Array.from({ length: 9 }, (_, i) => {
    const n = i + 1;
    const d = Math.abs(n - 5);
    if (d === 0) return 5;
    const to = Math.max(1, Math.min(4, Math.round((seq[2 * d] - 1) / 2)));
    return n < 5 ? 5 - to : 5 + to;
  });
}
const DIV_STEP_TABLE = Object.fromEntries(Object.entries(STEP_TABLE).map(([k, v]) => [k, divTable(v)]));
/** The ink element a text-bearing ramp mark prints its value in, by the mark's class. */
const RAMP_TEXT_INK = { 'heatmap-cell': '.heatmap-value' };

/**
 * Status marks: the member paints each from its OWN status channel, because members do not
 * share a status vocabulary (`live` is info on a gantt bar and pass on a status pill), so a
 * finish reads the channel rather than re-deciding the word.
 */
//
// `keysText`: a KEY whose marks carry text takes their level, though it carries none itself —
// under tone a gantt key at the middle step sat beside bars at the text step, and the key
// stopped matching the chart. A state-chart tile or key swatch that is `deferred` is left alone:
// its hollowness is its background, which a finish would fill (an SVG shape's is
// `fill-opacity`, which a finish does not touch, so the shape keeps `deferred`).
const STATUS_MARKS = [
  { sel: '.gantt-bar[data-s]', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'fill', bears: true },
  // An UNSTATED gantt mark is the neutral mute ramp (gantt.styles.css: "no status means no status"),
  // and it still wears the finish: a bar with no status beside bars that have one must not keep the
  // member's own vertical gradient while its neighbors go flat.
  { sel: '.gantt-bar:not([data-s])', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'fill', bears: true },
  { sel: '.gantt-milestone:not([data-s])', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'fill', bears: false },
  { sel: '.gantt-legend-swatch:not([data-s])', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'fill', bears: false, keysText: true },
  { sel: '.gantt-milestone[data-s]', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'fill', bears: false },
  { sel: '.gantt-legend-swatch[data-s]', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'fill', bears: false, keysText: true },
  { sel: ':is(.state-node, .state-node-row)[data-s]:not([data-s="deferred"])', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'bg', bears: true, nodeInk: true },
  // An UNSTATED state tile is the neutral `--muted-mark` tile (state-chart.styles.css), and it keeps
  // pace with the stated tiles beside it for the same reason as the gantt marks above. Its KEY has no
  // unstated row on purpose: the only key swatches without a status are the SVG edge-style lines, and
  // a `bg` rule would paint a box behind a line.
  { sel: ':is(.state-node, .state-node-row):not([data-s])', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'bg', bears: true, indexInk: true },
  // The SVG shape the state chart's layout pass draws is the tile people see; the `<li>` above is its
  // harness. An unstated shape keeps the member's `url(#sc-fill-0)` gradient unless a finish owns it too.
  { sel: '.state-node-shape:not([data-s])', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'fill', bears: true },
  { sel: '.state-node-shape[data-s]', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'fill', bears: true },
  // The state chart's and the flowchart's key is the shared graph key (`chart-family/shared/graph-key.js`):
  // its status swatch follows the tiles it keys, and both charts' tiles are finished.
  // Each chart names its status hue in its own channel (state chart `--fill-*`, flowchart `--fc-*`), so the shared
  // key's swatch is reached once per chart, scoped by the key's `data-chart`.
  { sel: '[data-chart="state-chart"] .fc-key-swatch[data-s]:not([data-s="deferred"])', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'bg', bears: false, keysText: true },
  { sel: '[data-chart="flowchart"] .fc-key-swatch[data-s]:not([data-s="deferred"])', hue: 'var(--fc-hue)', ink: 'var(--fc-hue-mark)', paint: 'bg', bears: false, keysText: true },
  // The progress fill carries no text: its readout sits on the slide past the bar's end (`.progress-pct`,
  // the fill's sibling in progress.styles.css), so the text never lands on the body and the fill does
  // not need a text level: `bears: false`. As `true`
  // it took pigment's 40%/46% text level, which in dark mode is near-black against the slide. An
  // UNSTATED bar is the categorical slot (cat 1) and wears the same finish as a stated one, so a
  // chart never has one gradient bar among flat siblings.
  { sel: '.progress-fill[data-s]', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'bg', bears: false },
  { sel: '.progress-fill:not([data-s])', hue: 'var(--fill-hue)', ink: 'var(--fill-ink)', paint: 'bg', bears: false },
  // A flowchart node painted from a status word, or from no color at all (the neutral tile). A slot node is
  // a hue mark (`data-hue`) and is painted by the HUE rule. An author's explicit `fill`/`border` is left alone.
  { sel: '.fc-shape[data-s]:not([data-s="deferred"])', hue: 'var(--fc-hue)', ink: 'var(--fc-hue-mark)', paint: 'fill', bears: true },
  { sel: '.fc-shape:not([data-s]):not([data-slot]):not([data-fill])', hue: 'var(--fc-hue)', ink: 'var(--fc-hue-mark)', paint: 'fill', bears: true },
  // The HTML harness tile each node is measured from (hidden once the layout pass has drawn the SVG shape).
  { sel: '.fc-node[data-s]:not([data-s="deferred"])', hue: 'var(--fc-hue)', ink: 'var(--fc-hue-mark)', paint: 'bg', bears: true },
  { sel: '.fc-node:not([data-s]):not([data-slot]):not([data-fill])', hue: 'var(--fc-hue)', ink: 'var(--fc-hue-mark)', paint: 'bg', bears: true },
  { sel: '.chart-status[data-s]', hue: 'var(--chart-status-hue)', ink: 'var(--chart-status-ink)', paint: 'bg', bears: true },
  { sel: '.waterfall-bar[data-s="up"]', hue: 'var(--state-pass-hue)', ink: 'var(--state-pass-ink)', paint: 'fill', bears: false },
  { sel: '.waterfall-bar[data-s="down"]', hue: 'var(--state-fail-hue)', ink: 'var(--state-fail-ink)', paint: 'fill', bears: false },
  // hub-spoke paints a status on the one spoke that carries it — its node, or a tiered leaf —
  // from its own channel (hub-spoke.styles.css re-points --hs-state-* per status word).
  { sel: ':is(.hub-spoke-node, .hub-spoke-leaf)[data-s]', hue: 'var(--hs-state-hue)', ink: 'var(--hs-state-ink)', paint: 'fill', bears: false },
];

// What a body mixes toward. Pigment reproduces the family's shipped body tier
// (`--chart-cat-N-body`: the hue over `--chart-cat-base`, which is BLACK in dark mode).
// Etch and tone mix toward the CANVAS instead: a whisper or a value step taken toward
// black lands darker than the slide itself and reads as a hole, not a quiet mark. In light
// mode the two bases are the same color, so only the dark face differs.
let BASE = 'var(--chart-cat-base)';
const BODY_BASE = { pigment: 'var(--chart-cat-base)', etch: 'var(--bg)', tone: 'light-dark(var(--finish-base), var(--bg))' };
const BODY_BASE_L = { pigment: 'var(--chart-cat-base)', etch: 'var(--bg)', tone: 'var(--bg)' };
const BODY_BASE_D = { pigment: 'var(--chart-cat-base)', etch: 'var(--bg)', tone: 'var(--bg)' };
const STATUS_BASE = { pigment: 'var(--chart-cat-base)', etch: 'var(--bg)', tone: 'var(--bg)' };
/**
 * THE FIRST HUE, as a finish token. Every rule that draws in "the first hue" (tone's one hue, a neutral tile, a waterfall
 * total) reads `--finish-one` and `--finish-one-ink`, which every finish block sets to chart color one
 * (`--chart-cat-1-hue` / `-ink`). Tone's SOURCE re-points the two tokens (sourceBlocks, below). They are tokens rather
 * than a re-pointed `--chart-cat-1-hue` because the palette gates and tools read the bundle as one flat list of
 * declarations, where a scoped `--chart-cat-1-hue: var(--accent)` would read as the palette's own slot one.
 *
 * A sequential ramp (heatmap, map) takes no hue from here: it paints the theme's own `--seq-N` steps (STEP_TABLE), and
 * no source re-points them. Its edge under etch reads `--chart-ramp-ink`, which heatmap.styles.css and map.styles.css
 * declare from the palette's optional `--ramp-ink` hook, else chart color one.
 */
const ONE = 'var(--finish-one)';
const ONE_INK = 'var(--finish-one-ink)';
/** A sequential ramp's edge ink under etch: the first category's ink unless the palette names its own. */
const RAMP_INK = 'var(--chart-ramp-ink)';
/**
 * The ink for TEXT on a mark, one per finish and never picked per body (a per-body black-or-white cleared 4.5:1,
 * read as mud at a median of 5.6:1, and changed the text color from chart to chart).
 *   pigment  `--chart-on-mark`: each theme curates it with its solids, at 7:1 on every one of them
 *            (chart-solids.test.js).
 *   etch, tone  `--text-heading`: their text tiers are paler than the family's `-fill` tier, on which
 *            chart-contrast.test.js holds `--text-heading` (at least 6.9:1 on a category fill, 5.46:1 on a status).
 */
const textInk = (finish) => (finish === 'pigment' ? 'var(--chart-on-mark)' : 'var(--text-heading)');
/**
 * The ink for TEXT on a STATUS mark (engineering/decisions/2026-11-16-status-triplets.md). Under pigment a status body is
 * the theme's curated solid, so its text is that status's curated ink, `--status-on-ink` (set per member from `data-s`,
 * chart-family.styles.css, and `--chart-on-mark` on the frame, so every element has one). Under etch a status body
 * is a pale wash like a category's, so its text is the finish's own ink, `--text-heading`. The finish picks with a
 * PERCENT, not a fallback chain (this file emits none, chart-finish-css.test.js): `--finish-status-k` (light) and
 * `--finish-status-k-d` (dark) are 100% under etch (a pale wash, under the heading ink) and 0% under pigment and tone,
 * whose status body is the curated fill or near it (TONE_STATUS) and so takes the status's own ink. A
 * color-mix at 0% or 100% IS the one color it names. One expression, every finish.
 */
const statusInk = () => 'light-dark(color-mix(in srgb, var(--finish-ink) var(--finish-status-k), var(--status-on-ink)), '
  + 'color-mix(in srgb, var(--finish-ink) var(--finish-status-k-d), var(--status-on-ink)))';
const hueOf = (n) => `var(--chart-cat-${n}-hue)`;
const inkOf = (n) => `var(--chart-cat-${n}-ink)`;
const mix = (hue, pct) => (pct === '100%' ? hue : `color-mix(in oklab, ${hue} ${pct}, ${BASE})`);
const ld = (a, b) => (a === b ? a : `light-dark(${a}, ${b})`);
const pair = (hue, [l, d]) => ld(mix(hue, `${l}%`), mix(hue, `${d}%`));
/** Tone ladder step k as one color for both modes: the light ladder over the tinted base, the dark ladder over the canvas. */
const tstep = (k) => ld(`color-mix(in oklab, ${ONE} ${TONE[k]}%, var(--finish-base))`, `color-mix(in oklab, ${ONE} ${TONE_D[k]}%, var(--bg))`);
/**
 * The ink that clears a body, picked by the browser from the body's own color: black above
 * CIE relative luminance Y 0.1791, white below it. That is the exact point where the two inks give
 * the same contrast (both 4.58:1), so on ANY body the worse of the two is at least that. It is
 * the only guarantee that holds across 33 themes, where a fixed ink failed on some (--text-body
 * on a 40% cuoio body read 2.62:1).
 *
 * It switches on LUMINANCE, not OKLCH lightness. The first version used OKLCH L 0.565 as the
 * midpoint, and L is not luminance for a saturated hue: a red body at L 0.571 took black ink at
 * 4.31:1 where white gave 4.87:1 (onyx, heatmap top step), and the `* 999` blend zone around the
 * switch returned a mid-grey ink on a body of about the same lightness: 1.003:1 on rgb(210 40 70).
 * The slope is 1e6 so that zone is a rounding error of Y. Measured over a 52-per-channel sRGB grid
 * (140,608 bodies): worst 4.582:1 here, 1.003:1 for the OKLCH form. The ink is grey, written as xyz
 * (white is x 0.95047, y 1, z 1.08883 in D65) scaled by the switch.
 */
const inkOn = (cell) => {
  const k = 'clamp(0, (0.1791 - y) * 1000000, 1)';
  return `color(from ${cell} xyz-d65 calc(0.95047 * ${k}) ${k} calc(1.08883 * ${k}))`;
};
/**
 * A rule that needs relative color, behind the @supports that proves the engine has it. The
 * condition is the ink's own expression, channel math included, not a bare `color(from red xyz-d65
 * x y z)`: an engine that parsed relative color but not the clamp on a channel would pass a bare
 * guard, apply the body and drop the ink (checker finding). Checked in the real engines:
 * Chromium 131, Firefox 142 and WebKit 26 pass it and pick white on rgb(205 60 63); Chrome 118
 * predates relative color and fails it.
 *
 * The origin is a light-dark() pair because every real origin resolves to one (the status and fill
 * tokens are light-dark() pairs). WebKit 17.x (Safari 17.5-17.6) parses relative color and
 * light-dark() but drops a relative color whose origin holds light-dark(): CSS.supports() says
 * false for it, and on a page the ink computed to black, 1.0:1 on the light critical band
 * (#3312). Guarding with that origin sends WebKit 17.x to the plain rules' curated inks; Chromium
 * 153, Firefox 142 and WebKit 26 pass the guard, so nothing changes there.
 */
const SUPPORTS = `@supports (color: ${inkOn('light-dark(red, red)')})`;
const supports = (css) => `${SUPPORTS} {\n${css}\n}`;

/**
 * One guard per RUN of guarded rules, not one per rule. The guard is 185 bytes minified and the
 * generator wrapped each rule in its own (122 copies, 17% of this file). Merging the blocks of a
 * run, with only comments between them, moves no rule: the rules keep their order and their
 * condition, so the cascade is the same (the tests compare it rule by rule). A comment inside a
 * run moves into the merged block.
 * @param {string[]} parts  the pieces `build` writes, in order
 */
function mergeGuardRuns(parts) {
  const head = `${SUPPORTS} {\n`;
  const guarded = (s) => s.startsWith(head) && s.endsWith('\n}');
  const comment = (s) => /^\s*\/\*[\s\S]*?\*\/\s*$/.test(s);
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    if (!guarded(parts[i])) {
      out.push(parts[i]);
      continue;
    }
    const inner = [parts[i].slice(head.length, -2)];
    let pending = [];
    let j = i + 1;
    for (; j < parts.length; j++) {
      if (comment(parts[j])) pending.push(parts[j].trim());
      else if (guarded(parts[j])) {
        inner.push(...pending, parts[j].slice(head.length, -2));
        pending = [];
      } else break;
    }
    out.push(`${head}${inner.join('\n')}\n}`);
    out.push(...pending);
    i = j - 1;
  }
  return out;
}

const edge = (k) => (k === 1 ? 'var(--chart-edge)' : `calc(var(--chart-edge) * ${k})`);
/** The signal ring for a mark whose edge is `k` edges wide: 1.3 hairlines times k (`--state-signal-w` is the 1.3). */
const ring = (k) => `calc(var(--state-signal-w) * ${k})`;

/** Every member that paints a RAMP, with its ramp classes: plain (a map region) and text-bearing (a heatmap cell). */
function rampMembers() {
  const { loadAll } = require('../lib/components');
  const out = [];
  for (const m of loadAll()) {
    // A mark the status table paints (progress-fill: its manifest calls its LENGTH a ramp,
    // and its paint is its status) never carries the ramp stamp, so a ramp rule for it is dead.
    const owned = new Set(STATUS_MARKS.flatMap((x) => [...x.sel.matchAll(/\.([a-z][a-z0-9-]*)/g)].map((c) => c[1])));
    const rows = (m.kernel?.marks || []).filter((r) => r.encodes === 'ramp' && (r.paint === 'fill' || r.paint === 'bg') && !owned.has(r.class));
    if (!rows.length) continue;
    // A class every member shares (`chart-key-swatch`) is scoped to this member's figure, so one member's ramp rule
    // cannot reach another member's key.
    const scoped = (c) => (SHARED_CLASSES.has(c) ? `${m.kernel.figureClass} .${c}` : c);
    out.push({
      name: m.name,
      plain: rows.filter((r) => !r.bears).map((r) => scoped(r.class)),
      text: rows.filter((r) => r.bears).map((r) => scoped(r.class)),
    });
  }
  return out;
}

/**
 * A KEY takes the level of the mark it keys, so a key never shows a different step from its
 * marks. Most keys key a mark that carries no text and need no entry; a key that stands for a
 * TEXT-BEARING mark is listed here against that mark's class.
 */
const KEY_FOLLOWS = { 'fc-key-swatch': 'fc-shape' };

/**
 * Members whose identity is a STROKE (`paint: "none"` series path): all edge and no body.
 * Tone leaves every mark of theirs alone, dots and bands included: a tonal dot on a line that
 * kept its category hue is a mark that no longer matches its own series. Pigment and etch
 * keep a dot's hue, so they may repaint it.
 */
/** The highest first-hue wash a kanban card takes on a light slide while its inline code still clears 4.5:1 on every theme. */
const KANBAN_CODE_CAP = 8;
const STROKE_MEMBERS = ['line', 'slope', 'ep-curve'];

/** Mark classes more than one member writes; a ramp rule scopes them to its own figure. */
const SHARED_CLASSES = new Set(['chart-key-swatch']);

/** A bearing entry is a class name, or (for a scoped key) a whole selector. */
const bearSel = (c) => (c.includes(' ') ? c : `.${c}`);

/** The text-bearing mark classes, from every chart manifest's `kernel.marks`. */
function bearingClasses() {
  const { loadAll } = require('../lib/components');
  const out = { fill: new Set(), bg: new Set() };
  for (const m of loadAll()) {
    for (const r of m.kernel?.marks || []) {
      if (r.bears && r.encodes === 'hue' && (r.paint === 'fill' || r.paint === 'bg')) out[r.paint].add(r.class);
    }
  }
  for (const [key, mark] of Object.entries(KEY_FOLLOWS)) {
    if (out.fill.has(mark) || out.bg.has(mark)) out[swatchPaint(key)].add(key);
  }
  // The family's shared key swatch (`chart-key-swatch`) keys whatever its member draws. Where that member's hue mark
  // carries text (a tower share), the key takes the text tier too, scoped to the member's figure: a solid swatch
  // beside a tinted share is a key that does not match its mark.
  for (const m of loadAll()) {
    const marks = m.kernel?.marks || [];
    const key = marks.find((r) => r.class === 'chart-key-swatch' && (r.paint === 'fill' || r.paint === 'bg'));
    const bodies = marks.filter((r) => r.encodes === 'hue' && r.class !== 'chart-key-swatch' && (r.paint === 'fill' || r.paint === 'bg'));
    // Only where EVERY hue body the key stands for carries text: a radar's or a quadrant's key also keys dots,
    // which stay solid, so their key stays with the plain rule.
    if (key && bodies.length && bodies.every((r) => r.bears)) {
      out[key.paint].add(`.${m.kernel.figureClass} .chart-key-swatch`);
    }
  }
  return { fill: [...out.fill].sort(), bg: [...out.bg].sort() };
}

/** How a key swatch takes paint, from the manifests (an HTML swatch is `bg`, an SVG one `fill`). */
function swatchPaint(cls) {
  const { loadAll } = require('../lib/components');
  for (const m of loadAll()) for (const r of m.kernel?.marks || []) if (r.class === cls) return r.paint;
  throw new Error(`KEY_FOLLOWS names ${cls}, which no manifest declares`);
}

/**
 * The selector head for a rule that serves `finishes`. One finish keeps the class on both arms
 * (`section.chart-finish-etch`); a set of them takes `:is()`, which is as specific as its most specific
 * member, so every head stays (0,1,1) with `:where()` after it.
 */
function head(tag, finishes) {
  const names = [].concat(finishes);
  return names.length === 1 ? `${tag}.chart-finish-${names[0]}` : `${tag}:is(${names.map((n) => `.chart-finish-${n}`).join(', ')})`;
}

function rule(finishes, mark, decls, important = true) {
  const sel = [`${head('section', finishes)} :where(${mark})`, `${head('figure', finishes)} :where(${mark})`].join(',\n');
  return `${sel} {\n${decls.map((d) => `  ${d}${important ? ' !important' : ''};`).join('\n')}\n}`;
}

/** `rule`, but only on a slide whose own markup satisfies `guard` (a pseudo-class chain on the section, such as `:not(:has(...))`). */
/**
 * A rule for a kanban BOARD that is neither `keyline` nor `tinted`. The board is the slide itself
 * (`section.kanban`) or a figure, and each carries those classes itself, so the guard sits on the
 * element that IS the board. A pane's twin of the sheet re-hosts `section` on the pane host, so the
 * shipped sheet names no `lat-pane`.
 */
function ruleBoard(finishes, mark, decls) {
  const board = '.kanban:not(.keyline):not(.tinted)';
  const sel = [
    `${head('section', finishes)}${board} :where(${mark})`,
    `${head('figure', finishes)}${board} :where(${mark})`,
  ].join(',\n');
  return `${sel} {\n${decls.map((d) => `  ${d} !important;`).join('\n')}\n}`;
}

function ruleIf(finishes, guard, mark, decls, important = true) {
  const sel = [`${head('section', finishes)}${guard} :where(${mark})`, `${head('figure', finishes)}${guard} :where(${mark})`].join(',\n');
  return `${sel} {\n${decls.map((d) => `  ${d}${important ? ' !important' : ''};`).join('\n')}\n}`;
}
// A hub-spoke that draws GROUPS (a satellite with a category) keeps its neutral hub and satellites: the first hue is category 1's.
const HS_GROUPED = ':has(:is(.hub-spoke-node, .hub-spoke-leaf)[data-hue])';
const HS_PLAIN = `:not(${HS_GROUPED})`;
// A flowchart or state chart that uses CATEGORIES (a node with a slot) keeps its neutral tile for the same reason.
const FC_FIG = '.flowchart-figure:not([data-cats])';
const SC_FIG = '.state-chart-figure:not([data-cats])';

/** Every mark class a stroke member declares, for tone to leave alone. */
function strokeMemberClasses() {
  const { loadAll } = require('../lib/components');
  return loadAll().filter((m) => STROKE_MEMBERS.includes(m.name))
    .flatMap((m) => (m.kernel?.marks || []).map((r) => r.class))
    .filter((c) => !SHARED_CLASSES.has(c)).sort();
}

// ── THE FINISH TOKENS ────────────────────────────────────────────────────────────────────────────────────────────────
// A finish is a block of VALUES on the section, the way `dark` is, and every mark rule below reads them. No rule names
// a finish except the ones that are that finish's alone (tone's containers, pigment's neutral regions). The tokens carry
// numbers and a base, never a color the mark would resolve differently (the hue and the ink edge are read at the mark),
// so a rule's only job is to say WHICH mark takes WHICH token. They are plain declarations: nothing here is `!important`,
// because nothing here paints.
const T = {
  base: '--finish-base', baseD: '--finish-base-d', statusBase: '--finish-status-base', ink: '--finish-ink', edge: '--finish-edge', edgeText: '--finish-edge-text',
  hue: (n) => `--finish-hue-${n}`, hueD: (n) => `--finish-hue-d-${n}`, body: (n) => `--finish-body-${n}`, bodyD: (n) => `--finish-body-d-${n}`,
  text: (n) => `--finish-text-${n}`, textD: (n) => `--finish-text-d-${n}`,
  layer: (n) => `--finish-layer-${n}`, layerInk: (n) => `--finish-layer-ink-${n}`,
  status: '--finish-status', statusD: '--finish-status-d', statusText: '--finish-status-text', statusTextD: '--finish-status-text-d', statusK: '--finish-status-k', statusKD: '--finish-status-k-d',
};
const tv = (name) => `var(${name})`;
/** A hue taken to a percent toward the finish base: the one expression every body, text body and ink picker reads. */
const tmix = (hue, pct, base = T.base) => `color-mix(in oklab, ${hue} ${tv(pct)}, ${tv(base)})`;
const tld = (hue, l, d, base = null) => `light-dark(${tmix(hue, l, base || T.base)}, ${tmix(hue, d, base || T.baseD)})`;
const tEdge = (token) => `calc(var(--chart-edge) * ${tv(token)})`;
const tRing = (token) => `calc(var(--state-signal-w) * ${tv(token)})`;
const num = (v) => String(v);

/** The values one finish sets on its section. */
function finishTokens(name) {
  const f = F[name];
  const tone = name === 'tone';
  const d = [
    `${T.base}: ${BODY_BASE_L[name]}`,
    `${T.baseD}: ${BODY_BASE_D[name]}`,
    `${T.statusBase}: ${STATUS_BASE[name]}`,
    `${T.ink}: ${textInk(name)}`,
    // The first hue and its ink (ONE, ONE_INK): chart color one, unless tone names a source.
    '--finish-one: var(--chart-cat-1-hue)',
    '--finish-one-ink: var(--chart-cat-1-ink)',
    // Etch draws a status as a pale wash, so its text is the heading ink. Pigment and tone paint the status body at (or
    // near) the curated fill (TONE_STATUS), so their text is that status's own ink, curated for the fill: the slide's
    // paper on a brand theme's light face, white on its dark one, near-black on an a11y palette's bright dark face.
    `${T.statusK}: ${name === 'etch' ? '100%' : '0%'}`,
    `${T.statusKD}: ${name === 'etch' ? '100%' : '0%'}`,
    `${T.edge}: ${num(f.edge)}`,
    `${T.edgeText}: ${num(f.edgeBackdrop)}`,
    // 1 keeps a pill's, bar's and key tile's border; 0 drops it, so an ink edge drawn as an inset ring has no halo outside it.
    `--finish-border: ${f.border}`,
  ];
  for (const n of SLOTS) {
    const i = n - 1;
    d.push(`${T.hue(n)}: ${tone ? ONE : hueOf(n)}`);
    // The color a DARK body mixes toward the canvas: the hue, except under etch, whose dark body is the ink (ETCH_BODY_INK_D).
    d.push(`${T.hueD(n)}: ${tone ? ONE : name === 'etch' ? inkOf(n) : hueOf(n)}`);
    d.push(`${T.body(n)}: ${tone ? TONE[i] : f.body[0]}%`, `${T.bodyD(n)}: ${tone ? TONE_D[i] : f.body[1]}%`);
    d.push(`${T.text(n)}: ${tone ? TONE[i] : f.backdrop[0]}%`, `${T.textD(n)}: ${tone ? TONE_D[i] : f.backdrop[1]}%`);
    // Tone's alpha runs 0.32 (the strongest slot) down to 0.104. It used to run 0.6 down to 0.24, and three
    // translucent polygons at that strength stack to a mid-tone center that no ink can read a scale tick on
    // (near-black on concrete's overlap measured 3.73:1, the unfinished paint 4.67:1). tools/chart-finish-reach.mjs
    // RUNS holds it: no theme or mode may push a text run under its threshold that the unfinished paint cleared.
    d.push(`${T.layer(n)}: ${tone ? Math.round((0.06 + 0.14 * (TONE[i] / 92)) * 1000) / 1000 : f.layered}`);
    // The outline is the series: 1px under pigment and tone, 2px under etch. Under tone it takes the series' step of the
    // one ink (the same steps a line uses), dashed from the fifth series, so overlapping polygons stay apart.
    d.push(`${T.layerInk(n)}: ${tone ? `color-mix(in oklab, ${ONE_INK} ${[100, 80, 64, 52][i % 4]}%, var(--bg))` : inkOf(n)}`);
  }
  // A status keeps its own hue under every finish; the finish sets only the level. A mark that carries text takes the
  // quieter one. Under tone the plain level is the middle step and the text level is the first text step.
  // ONE STATUS LEVEL per finish. A status chart (progress, gantt, state chart, roadmap, kanban) is one class, so its
  // marks share one strength: a progress bar has no text on it, but nothing about it earns a louder status than a gantt
  // bar that does, so the plain level IS the text level (owner's rule on #2908: stronger only for an evidenced reason with
  // no alternative). Pigment's two levels were already one (100%).
  d.push(`${T.status}: ${tone ? TONE_STATUS[0] : f.backdrop[0]}%`, `${T.statusD}: ${tone ? TONE_STATUS[1] : f.backdrop[1]}%`);
  d.push(`${T.statusText}: ${tone ? TONE_STATUS[0] : f.backdrop[0]}%`, `${T.statusTextD}: ${tone ? TONE_STATUS[1] : f.backdrop[1]}%`);
  // The values name the chart family's own variables (`--chart-cat-N-hue`, `--chart-on-mark`), and a custom property
  // resolves where it is DECLARED. Those variables live on the chart's own frame (`section.chart-frame`, `.chart-frame`),
  // which is the slide in a plain chart slide and a nested element in a pane, where the slide is a `lat-pane-host` that
  // carries none of them. A block on the slide alone gave every pane chart a black fill; a second target on the frame
  // resolves the values where the variables are.
  const heads = [`section.chart-finish-${name}`, `figure.chart-finish-${name}`, `:is(section, figure).chart-finish-${name} .chart-frame`];
  return [`${heads.join(',\n')} {`, ...d.map((x) => `  ${x};`), '}'].join('\n');
}

/**
 * TONE'S SOURCE — which one hue tone draws in (`chart-finish: tone ink`, `chart-finish: tone accent`; resolve-chart-finish.js). Tone reads its
 * hue as `--finish-one` and its ink as `--finish-one-ink` everywhere above (ONE, ONE_INK, TONE_BASE_REL). So a source
 * re-points those two on the same three heads as the finish's own block, after it, and every tone rule follows without
 * one of its own. A source does NOT recolor a RAMP (a map, a heatmap): a ramp always paints the theme's one curated
 * sequence (THEME 1.0 §4.1), under tone's step table like plain tone. Both classes are in the selector: a source means nothing under pigment or etch, which draw every
 * category in its own hue. A mark no finish reaches keeps its member's own paint, as under plain tone.
 *
 *   ink     `--text-heading`: a monochrome chart in the deck's own ink, at 14:1 or more on every built-in palette.
 *   accent  `--accent`: the theme's emphasis color, which each theme already holds at AA or better as text on the slide.
 *
 * One color is both the hue and the ink: each source is curated for text on the slide, so a name in it reads, and the
 * ladder's steps are mixes of it. chart-finish-contrast.test.js measures both against every palette, in both modes.
 */
const TONE_SOURCES = { ink: 'var(--text-heading)', accent: 'var(--accent)' };
function sourceBlocks() {
  const { CHART_FINISH_SOURCE_REGISTER, CHART_FINISH_SOURCE_FINISH } = require('../lib/core/resolve-chart-finish');
  const out = ['\n/* ══ TONE\'S SOURCE — the one hue tone draws in, when the deck names one ══ */'];
  for (const [word, cls] of Object.entries(CHART_FINISH_SOURCE_REGISTER)) {
    const on = `.chart-finish-${CHART_FINISH_SOURCE_FINISH}.${cls}`;
    const heads = [`section${on}`, `figure${on}`, `:is(section, figure)${on} .chart-frame`];
    out.push(`${heads.join(',\n')} {\n  --finish-one: ${TONE_SOURCES[word]};\n  --finish-one-ink: ${TONE_SOURCES[word]};\n}`);
  }
  return out.join('\n');
}

const ALL = CHART_FINISHES;
// THE PLACED KINDS (css-architecture §4.1, §9.1): marks whose member sheet carries the one placing rule that reads the
// finish's slot values (`--finish-mark-light-fill/-dark-fill`, `--finish-mark-edge`, `--finish-edge`) as a fallback chain. The
// shared HUE rule below leaves them out, so the finish paints nothing on them and needs no `!important` there. A kind
// joins this list in the same change that gives its member sheet the placing rule; the list grows to every kind (S6).
const PLACED = ['wedge', 'bar-mark'];
/** The placed RAMP marks: a diverging bar paints its step through bar.styles.css's placing rule. */
const PLACED_RAMP = ['bar-mark--div'];
/**
 * The placed marks that CARRY TEXT (an HTML mark painted with `background`): the journey actor disc paints through
 * journey.styles.css's placing rule. Its slot values are set only behind the relative-color @supports, the guard its
 * ink needs, so an engine that cannot pick the ink never sets them and the disc keeps its shipped paint and initial.
 */
const PLACED_TEXT = ['journey-actor-dot'];
// Etch and tone move a ramp's text band, a heatmap value and a hub-spoke icon; pigment is the member's own span there.
const MOVERS = ALL.filter((n) => n !== 'pigment');

function build({ mergeGuards = true } = {}) {
  const bears = bearingClasses();
  const leave = strokeMemberClasses();
  const notLeft = `:not(${leave.map((c) => `.${c}`).join(', ')})`;
  const onlyLeft = `:is(${leave.map((c) => `.${c}`).join(', ')})`;
  // Tone paints a series stroke's dots and bands in their own hue, so a tonal dot never stops matching its series.
  const keepsHue = ALL.filter((n) => n !== 'tone');
  const ramps = rampMembers();
  const out = [];
  const w = (s) => out.push(s);
  w('/* GENERATED by tools/build-chart-finish-css.js — do not edit by hand.');
  w(' * The `chart-finish:` key\'s rules. The header of the generator explains every choice');
  w(' * below; engineering/chart-styling.md §3 is the design.');
  w(' *');
  w(' * A finish is a block of --finish-* values on the section, the way `dark` is. The rules after the');
  w(' * three blocks read those values and name no finish, except the few that are one finish\'s alone. */');

  w('\n/* ══ THE FINISHES — the values each one sets ══ */');
  for (const name of ALL) w(`\n/* ${name} */\n${finishTokens(name)}`);
  // Tone's light base: the tone hue lifted to near-white, where the engine has relative color (see TONE_BASE_REL).
  const toneHeads = ['section.chart-finish-tone', 'figure.chart-finish-tone', ':is(section, figure).chart-finish-tone .chart-frame'];
  w(supports(`${toneHeads.join(',\n')} {\n  ${T.base}: ${TONE_BASE_REL};\n}`));
  w(sourceBlocks());

  const MARK_BODY = 'light-dark(var(--finish-mark-light-fill), var(--finish-mark-dark-fill))';
  const MARK_TEXT = 'light-dark(var(--finish-mark-text-l), var(--finish-mark-text-d))';
  const paintShared = (paint, body, ink, edgeToken) => {
    if (paint === 'fill') return [`fill: ${body}`, `stroke: ${ink}`, `stroke-width: ${tEdge(edgeToken)}`, 'vector-effect: non-scaling-stroke'];
    return [`background: ${body}`, `box-shadow: inset 0 0 0 ${tEdge(edgeToken)} ${ink}`];
  };

  // ── THE SLOT — which category a mark is, said once per slot ──────────────
  // A mark's slot picks its own values from the finish's tokens and sets them as private properties on the mark; the
  // rules below then say which KIND of mark paints with them, and name no slot. The category ink is read at the mark,
  // so a member that re-points its inks below the section (the word cloud) keeps its own.
  const SLOT_SEL = `:is(${SLOTS.map((n) => `[data-hue="${n}"], [data-key-hue="${n}"]`).join(', ')})`;
  const HUE_SEL = `:is(${SLOTS.map((n) => `[data-hue="${n}"]`).join(', ')})`;
  w('\n/* ══ THE SLOT — the finish\'s values for the category a mark is. ══ */');
  for (const n of SLOTS) {
    w(rule(ALL, `:is([data-hue="${n}"], [data-key-hue="${n}"])`, [
      // Two plain colors per level, never one light-dark(): the HTML player's dual-mode pass hoists a light-dark() in a
      // custom property to :root, where a mark's own value beats it, so dark mode kept the light level. In a real
      // property (the fill, below) it is scoped to its own rule and survives.
      `--finish-mark-light-fill: ${tmix(tv(T.hue(n)), T.body(n))}`,
      `--finish-mark-dark-fill: ${tmix(tv(T.hueD(n)), T.bodyD(n), T.baseD)}`,
      `--finish-mark-text-l: ${tmix(tv(T.hue(n)), T.text(n))}`,
      `--finish-mark-text-d: ${tmix(tv(T.hue(n)), T.textD(n), T.baseD)}`,
      // The edge is the mark's own category ink under EVERY finish, tone included: tone has one hue for bodies, and the
      // edge is the one place the category survives (tone-is-the-third-finish.md).
      `--finish-mark-edge: ${inkOf(n)}`,
      `--finish-mark-layer: ${tv(T.layer(n))}`,
      `--finish-mark-layer-ink: ${tv(T.layerInk(n))}`,
    ], false));
  }

  // ── HUE — the body a finish is named for ────────────────────────────────
  w('\n/* ══ HUE — the body a finish is named for, under the mark\'s category-ink edge. ══ */');
  for (const paint of ['fill', 'bg']) {
    // A text-bearing mark is left to its own rule below, which waits on relative color.
    // Without this it would take the full body here, under ink solved for the shipped one.
    const notText = bears[paint].length ? `:not(${bears[paint].map(bearSel).join(', ')})` : '';
    const notPlaced = paint === 'fill' ? `:not(${PLACED.map((c) => `.${c}`).join(', ')})` : '';
    const base = `${SLOT_SEL}[data-encodes="hue"][data-paint="${paint}"]${notText}${notPlaced}`;
    const decls = paintShared(paint, MARK_BODY, 'var(--finish-mark-edge)', T.edge);
    w(rule(ALL, base + notLeft, decls));
    // A series stroke's dots and bands: tone leaves them whole, pigment and etch repaint them.
    w(rule(keepsHue, base + onlyLeft, decls));
  }

  w('\n/* HUE on a mark that CARRIES TEXT — the quieter level its text was measured against. */');
  // A placed text mark is not listed: its member's placing rule reads the slot values below.
  const forcedText = (paint) => bears[paint].filter((c) => !PLACED_TEXT.includes(c));
  for (const paint of ['fill', 'bg']) {
    if (!forcedText(paint).length) continue;
    const cls = `:is(${forcedText(paint).map(bearSel).join(', ')})`;
    // An HTML mark's own text was colored for the full-strength body (the journey actor
    // initial is white), so it takes the ink its own body clears. TEXT WAITS: no fixed ink
    // clears every theme (--text-body read 3.54:1 on concrete's status pill, --text-heading
    // 3.34:1 on an a11y heatmap step, measured in WebKit with relative color removed), so
    // on an engine that cannot pick the ink, a mark that carries text keeps its shipped
    // paint and ink, which each theme's gates already hold. Every other mark still moves.
    const sel = `${cls}${SLOT_SEL}[data-encodes="hue"][data-paint="${paint}"]`;
    const text = paint === 'bg' ? [`color: ${tv(T.ink)}`] : [];
    w(supports(rule(ALL, sel, [...paintShared(paint, MARK_TEXT, 'var(--finish-mark-edge)', T.edgeText), ...text])));
  }
  // A PLACED text mark takes the same values as slots, no `!important`: the light and dark halves stay apart, because
  // the player's dual-mode pass hoists a light-dark() held in a custom property to :root; the member's placing rule
  // writes the light-dark(). Tone re-points the two inks below, as it does the forced rule's.
  w('\n/* PLACED TEXT MARKS — slot values only, behind relative color; the member\'s placing rule paints. */');
  for (const c of PLACED_TEXT) {
    w(supports(rule(ALL, `.${c}${SLOT_SEL}[data-encodes="hue"][data-paint="bg"]`, [
      '--finish-text-light-fill: var(--finish-mark-text-l)',
      '--finish-text-dark-fill: var(--finish-mark-text-d)',
      `--finish-text-ring: inset 0 0 0 ${tEdge(T.edgeText)} var(--finish-mark-edge)`,
      `--finish-text-light-ink: ${tv(T.ink)}`,
      `--finish-text-dark-ink: ${tv(T.ink)}`,
    ], false)));
  }

  // ── STATUS — a meaning, so it keeps its own hue under every finish ───────
  // The prototype sent a status body to the one hue under tone and left the status on the
  // edge. On the render that made a gantt key of four identical swatches — done, live,
  // at-risk and blocked told apart by a 1px outline — which is the flattening defect
  // (finish-render-defects.md) in the status channel. A status is not one of the eight
  // categories tone collapses; it is a meaning the reader must decode. So under tone it
  // keeps its hue at tone's quiet level, and the finish still quiets it.
  w('\n/* STATUS — the member\'s own status channel; the hue is the meaning, so it stays. */');
  for (const s of STATUS_MARKS) {
    // A status that carries text takes the text level under every finish: a status hue can be far darker than a
    // category's (concrete's is near-black), and at pigment's 40% the text on it read 3.6:1 where tone's 30% held.
    const textLevel = s.bears || s.keysText;
    // A row with NO status (`:not([data-s])`, the first-hue neutral) is a category mark, so it mixes toward the finish's own
    // base like every other category body; a real status mixes toward the plain canvas.
    const sBase = s.sel.includes(':not([data-s])') ? null : T.statusBase;
    const body = textLevel ? tld(s.hue, T.statusText, T.statusTextD, sBase) : tld(s.hue, T.status, T.statusD, sBase);
    const kTok = s.bears ? T.edgeText : T.edge;
    const decls = paintShared(s.paint, body, s.ink, kTok);
    // THE SIGNAL RING SCALES WITH THE EDGE. An exception's ring replaces its edge, and "nothing else rings" only
    // reads if the ring is the heavier line: 1.3x the edge this finish gives the mark. Fixed at 1.3 hairlines it
    // sat under etch's 2-3x and tone's 2.5x edges, so a done bar outlined louder than an at-risk one (#2887).
    // Only an HTML box draws its ring from its own `--chart-ring` (an inset shadow); an SVG shape's ring is a sibling
    // element, set by name below.
    if (s.paint === 'bg') decls.push(`--chart-ring: ${tRing(kTok)}`);
    // A status pill's gradient is a background-IMAGE; the shorthand clears it.
    if (s.bears && s.paint === 'bg') {
      decls.push(`color: ${statusInk()}`);
      // A state tile's INDEX numeral takes its ink from `--state-index-ink`, which the member fixes to
      // `--text-body` (state-chart.styles.css). That held on the shipped tint, and on a stated tile's
      // vivid hue, but the neutral tile's finish body is darker than its shipped tint: cuoio's numeral fell
      // from 5.95:1 to 4.31:1. Where the finish moves the body, the numeral picks its ink from it too.
      // A status tile's own name and badge read `--state-node-ink` (the status ink), solved for the shipped tint.
      if (s.nodeInk) decls.push(`--state-node-ink: ${statusInk()}`);
      if (s.indexInk) decls.push(`--state-index-ink: ${statusInk()}`);
    }
    // TEXT WAITS (above): a status that carries text, and a key that follows one, move only
    // where the engine can pick the text's ink; elsewhere both keep the shipped paint.
    w(textLevel ? supports(rule(ALL, s.sel, decls)) : rule(ALL, s.sel, decls));
  }

  // ROADMAP — a status chart, so its status discs take the one status level like a gantt bar (#2908's P2 follow-up:
  // they stayed solid under etch and tone, the loudest status marks in the class). A disc is a cell's or key item's
  // ::before / ::after, which no `:where()` can name, so the finish sets the member's own disc channels on the cell and
  // the pseudo-elements inherit them: `--state-fill` (roadmap.styles.css paints it in place of the solid) and the
  // glyph's ink, which on a pale disc is the finish ink, as a gantt key's status mark is. Every FILLED disc moves:
  // shipped, in flight, missed, and out of scope, whose solid muted disc was the loudest mark on an etch slide once the
  // rest went pale. The hollow rings (planned, uncertain) have no body to move, `heat` included: its planned cell takes
  // the pass hue but stays a hollow ring, so a fill set on it would never paint.
  // Pigment's status level is the solid itself, so pigment emits nothing here.
  // It waits behind the guard with the gantt key it matches, so an older engine keeps the shipped discs.
  {
    const rm = ':is(td.cell-state, .horizon-rows > li.cell-state, .roadmap-legend-item)';
    const stated = `.roadmap ${rm}:is(.state-shipped, .state-wip, .state-missed, .state-skipped)`;
    w(supports(rule(MOVERS, stated, [
      `--state-fill: ${tld('var(--state-color)', T.statusText, T.statusTextD, T.statusBase)}`,
    ])));
    // The glyph takes the finish ink only where the disc is a pale wash: etch. Tone paints a status at its curated fill
    // (TONE_STATUS), so its glyph keeps the component's own curated ink (`--state-X-on-ink`), as under pigment; the
    // heading ink there drew a near-black check on a deep fill (1.46-3.56:1, 2026-11-16 maker-checker review).
    w(supports(rule('etch', stated, [`--state-glyph-mark: ${tv(T.ink)}`])));
  }

  // An SVG mark's ring is its own element beside the shape (`.chart-signal-ring`, a gantt bar's), so it cannot
  // inherit the shape's width and is reached by name, at the edge of the text-bearing mark it rings.
  // It waits behind the same guard as the bar's own wider edge (TEXT WAITS), so an engine that keeps the bar's
  // shipped edge keeps its shipped ring too.
  w(supports(rule(ALL, '.chart-signal-ring', [`--chart-ring: ${tRing(T.edgeText)}`])));
  // A milestone diamond and a key swatch carry no text, so their edge is the plain one and their ring follows it.
  w(supports(rule(ALL, ':is(polygon.chart-signal-ring, .gantt-legend .chart-signal-ring)', [`--chart-ring: ${tRing(T.edge)}`])));

  // ── TEXT ON A MARK — every caption, numeral and name printed on a finished body takes the finish's text ink ──
  // Each of these is a sibling of its mark in the SVG (a gantt caption beside its rect, a state caption and its
  // index numeral beside the tile's shape, a flowchart name beside its node), so it cannot inherit the mark's
  // ink and is reached by name. A caption beside its bar (`data-pos="after"`) sits on the canvas and keeps the
  // member's ink, and an author-colored caption (`data-text`) or an author-filled node (`data-fill`) keeps the
  // author's: both were chosen for exactly the tier a finish paints. A DEFERRED mark is hollow (an 18% wash or none),
  // so its caption or name sits on the slide and keeps the member's canvas ink, in every member alike.
  w(supports(rule(ALL, [
    '.gantt-bar-label[data-pos="inside"]:not([data-s="deferred"])',
    '.state-node-group:not([data-text]) > .state-label-t:not([data-s="deferred"])',
    '.state-index-t[data-s]',
    '.state-node-group:has(> .state-node-shape:not([data-s])) .state-index-t',
    '.fc-node-group:not([data-text]):not([data-fill]):not([data-s="deferred"]) > .fc-name',
  ].join(', '), [`fill: ${statusInk()}`])));

  // ── RAMP — a magnitude, so the finish moves the STEP (STEP_TABLE) ─────────
  // A ramp mark carries its step (`data-ramp`); a finish whose table moves step N paints `--seq-M` there, and a
  // text-bearing mark's value takes `--on-seq-M`, the ink the theme measured on that very fill. No color is computed,
  // so nothing waits on relative color. A ramp's own stroke (the cell gap) is the member's, except under etch, where
  // the line is the identity.
  w('\n/* RAMP — each finish repaints step N as its table\'s step M, with that step\'s own ink. */');
  const rampStroke = [`stroke: color-mix(in oklab, ${RAMP_INK} 75%, transparent)`, `stroke-width: ${edge(1)}`, 'vector-effect: non-scaling-stroke'];
  for (const m of ramps) {
    for (const all of [m.plain, m.text]) {
      // A placed ramp mark reads the slots below through its member's placing rule, so it takes no force here.
      const classes = all.filter((c) => !PLACED_RAMP.includes(c));
      if (!classes.length) continue;
      const cls = `:is(${classes.map((c) => `.${c}`).join(', ')})`;
      for (const name of ALL) {
        // The sequential ramp (`data-ramp`, `--seq-N`) and the diverging one (`data-div`, `--div-N`), each through
        // its own table.
        for (const [attr, ramp, table] of [['data-ramp', 'seq', STEP_TABLE], ['data-div', 'div', DIV_STEP_TABLE]]) {
          table[name].forEach((to, i) => {
            const n = i + 1;
            if (to === n) return;
            w(rule(name, `${cls}[data-encodes="ramp"][data-paint="fill"][${attr}="${n}"]`, [`fill: var(--${ramp}-${to})`]));
            w(rule(name, `${cls}[data-encodes="ramp"][data-paint="bg"][${attr}="${n}"]`, [`background: var(--${ramp}-${to})`]));
            for (const c of classes) {
              if (RAMP_TEXT_INK[c]) w(rule(name, `${RAMP_TEXT_INK[c]}[${attr}="${n}"]`, [`fill: var(--on-${ramp}-${to})`]));
            }
          });
        }
      }
      w(rule('etch', `${cls}[data-encodes="ramp"][data-paint="fill"]`, rampStroke));
    }
  }

  // ── THE PLACED RAMP MARKS (css-architecture §4.1): the diverging bar's placing rule (bar.styles.css) reads
  // `--finish-mark-fill` with its own step as the fallback, and under etch `--finish-mark-edge`. The finish sets the
  // values on the mark and paints nothing, so no `!important`.
  w('\n/* PLACED RAMP MARKS — slot values only; the member\'s placing rule paints. */');
  for (const c of PLACED_RAMP) {
    for (const name of ALL) {
      DIV_STEP_TABLE[name].forEach((to, i) => {
        const n = i + 1;
        if (to !== n) w(rule(name, `.${c}[data-div="${n}"]`, [`--finish-mark-fill: var(--div-${to})`], false));
      });
    }
    w(rule('etch', `.${c}`, [`--finish-mark-edge: color-mix(in oklab, ${RAMP_INK} 75%, transparent)`], false));
  }

  // ── THE DIVERGING MARKS follow their shape's fill (lib/plugins/chart-family/shared/diverging-marks.js). A finish
  // repaints step N as step M, so a mark keyed to N sits on M's fill and draws in M's ink, the one measured on M (2:1,
  // spec/PALETTE-1.0.md §4.3 Rule 2). No table moves a marked step onto the middle, which has no ink.
  w('\n/* DIVERGING MARKS — the ink of the step the finish paints. */');
  for (const name of ALL) {
    DIV_STEP_TABLE[name].forEach((to, i) => {
      const n = i + 1;
      if (to === n || n === 5) return;
      if (to === 5) throw new Error(`build-chart-finish-css: ${name} moves marked step ${n} onto the middle, which has no mark ink`);
      w(rule(name, `.div-marks[data-div-marks="${n}"]`, [`stroke: var(--div-${to}-mark)`]));
    });
  }

  // ── A TOWER SHARE FIGURE — printed on its share. Outside a finish the figure reads its ink off --mark-body
  // (tower.styles.css), solved for the shipped share; a finish paints the share's `fill` directly. A share CARRIES
  // TEXT (`bears: true`), so every finish paints it at the text-bearing tier, and the figure takes the one ink
  // curated for that tier.
  w('\n/* TOWER SHARE FIGURE — the ink curated for a text-bearing body. */');
  w(supports(rule(ALL, `.tower-share-value${HUE_SEL}`, [`--tower-ink: ${tv(T.ink)}`])));

  // ── A HUB-SPOKE ICON — a drawing on a disc, so it takes the ink its disc clears ──
  // The icon (`{icon=…}`, engineering/decisions/2026-09-29-inline-icons.md § 14) is a sibling
  // of its disc, not a child, so it cannot read the disc's paint. Under a finish the disc takes the bodies
  // above, and measured, no fixed ink held (a pigment group disc 2.27:1 on onyx dark, an etch status disc
  // 1.62:1). So under etch and tone the icon picks black or white from the SAME body its disc gets (the
  // finish tokens the group rule and the status rule read, so the two cannot drift), and waits on relative
  // color like every text ink here. Pigment's disc is a curated solid, so its icon takes the curated ink.
  //
  // Two of these inks need no relative color, so they apply on every engine (#3232 P1, measured in WebKit 17.4, which
  // fails the guard). The disc moves everywhere, because it carries no text; an icon whose ink waited behind the guard
  // kept the plain slide's ink on the finished disc, and 218 of 528 icons over 32 palettes and three finishes fell
  // under 3:1, the worst 1.11:1 (Chromium 153: none). Pigment's group ink is its curated `--finish-ink`, and every
  // finish's status ink is statusInk(), a percent mix of curated inks. The picked inks below still win where the guard
  // passes: same selector, later in the sheet.
  w('\n/* HUB-SPOKE ICON — the ink its disc\'s finish body clears. */');
  w(rule('pigment', `.hub-spoke-icon${HUE_SEL}`, [`--hs-icon-ink: ${tv(T.ink)}`]));
  w(rule(ALL, '.hub-spoke-icon[data-s]', [`--hs-icon-ink: ${statusInk()}`]));
  // Tone's first slot is its deepest step, and the picked ink is white there on every light face (Chromium 153, all 18
  // light faces); WebKit 17.4 kept the heading ink, 2.25-2.93:1 on 11 brand themes. Its other slots and every dark face
  // already take the plain ink the pick lands on, so this one fixed ink is the whole fallback.
  w(rule('tone', '.hub-spoke-icon[data-hue="1"]', ['--hs-icon-ink: light-dark(var(--chart-on-mark), var(--text-heading))']));
  // The disc's body is the mark's own (THE SLOT), and the icon is a mark of the same slot: one rule for every slot.
  w(supports(rule(MOVERS, `.hub-spoke-icon${HUE_SEL}`, [`--hs-icon-ink: ${`light-dark(${inkOn('var(--finish-mark-light-fill)')}, ${inkOn('var(--finish-mark-dark-fill)')})`}`])));
  const hsStatus = STATUS_MARKS.find((x) => x.sel.includes('.hub-spoke-node'));
  w(supports(rule(MOVERS, '.hub-spoke-icon[data-s]', [`--hs-icon-ink: light-dark(${inkOn(tmix(hsStatus.hue, T.status, T.statusBase))}, ${inkOn(tmix(hsStatus.hue, T.statusD, T.statusBase))})`])));

  // ── LAYERED — translucent and composited, so a FLAT alpha ────────────────
  // A gradient here reads as a fourth color where two polygons cross.
  w('\n/* LAYERED — a flat alpha of the series body; the edge carries the series. */');
  {
    const base = `${HUE_SEL}[data-encodes="layered"][data-paint="fill"]`;
    const decls = [
      `fill: ${MARK_BODY}`, 'fill-opacity: var(--finish-mark-layer)', 'stroke: var(--finish-mark-layer-ink)',
      `stroke-width: ${tEdge(T.edge)}`, 'vector-effect: non-scaling-stroke',
    ];
    w(rule(ALL, base + notLeft, decls));
    w(rule(keepsHue, base + onlyLeft, decls));
  }
  // The radar's scale ticks sit in the CENTER, where every series polygon overlaps, and they are small
  // muted text (`--text-muted`, 9px). The member's own fill is a gradient that is nearly clear there
  // (stop-opacity 0.10 at the center); a finish's fill is FLAT, so the overlap builds up and the tick
  // fell from 5.13:1 to 3.20:1 (pigment), 4.18:1 (etch) and 1.60:1 (tone) on indaco. Lowering the alpha
  // enough to hold the tick would erase the polygons, so the tick takes the strongest ink instead.
  // tools/chart-finish-reach.mjs RUNS measures it on every theme and mode.
  w('\n/* The radar scale ticks sit on the overlap of every series, so they take the heading ink. */');
  w(rule(ALL, '.radar-tick', ['fill: var(--text-heading)']));

  // ════════════════════════════════════════════════════════════════════════
  // What follows is ONE finish's alone: a treatment the others do not have, so it cannot be a value.
  // ════════════════════════════════════════════════════════════════════════
  for (const name of ALL) {
    const f = F[name];
    const tone = name === 'tone';
    BASE = BODY_BASE[name];
    w(`\n/* ══ ${name.toUpperCase()} ONLY ${'═'.repeat(66 - name.length)} */`);

    // ── quadrant's own cell table, under tone ───────────────────────────────
    // The quadrant keeps a per-cell slot table of its own (`--cell-ink`), which its zone names
    // read. Its tints move with a finish (below), so under tone every cell names in the one ink.
    // The FAMILY slot table (`--mark-hue` / `--mark-ink`) is deliberately NOT re-pointed: its
    // only readers a finish does not already paint are stroke- and type-painted (line's series
    // path, slope), and reaching them that way walks around `paint: "none"` — measured, it
    // washed line's series 5–8 out to near-white on a light canvas.
    // The quadrant's zone names take this ink on its zone tints; both wait (TEXT WAITS, below).
    if (tone) w(supports(rule(name, '[data-cell]', [`--cell-ink: ${ONE_INK}`])));

    // ── containers, under tone ───────────────────────────────────────────────
    // A container (a tinted kanban column, a slotted flowchart group) is never repainted as a
    // mark: that buried a group's title under an 82% body. But its faint tint is still a
    // category hue, so under tone its OWN hue property is re-pointed to the one hue. It keeps
    // its level and its structure, the key keeps matching it, and its title wears the one ink.
    if (tone) {
      // A container carries its own title (a kanban column's header, a flowchart group's name),
      // so its re-point waits with every other text-bearing mark (TEXT WAITS, below).
      // The done lane is keyed to the pass STATUS, and a status keeps its hue.
      w(supports([
        rule(name, '.kanban-column:not([data-done])', [`--col-hue: ${ONE}`]),
        rule(name, ':is(.fc-group, .fc-key-swatch[data-kind="group"])[data-slot]', [`--fc-group-hue: ${ONE}`]),
        rule(name, '.fc-group-title[data-slot]', [`fill: ${ONE_INK}`]),
      ].join('\n')));
      // A hub-spoke group's connector band, twig, arrowhead and satellite name are the
      // group's hue at a faint level or as ink, never a body — so, like a container, they
      // keep their level and join the one hue through the member's own group property.
      // Left alone they kept eight category hues beside tonal discs and a tonal key. No text
      // sits on a band (a name sits on the canvas), so nothing here waits on relative color.
      w(rule(name, ':is(.hub-spoke-neck, .hub-spoke-twig, .hub-spoke-arrow, .hub-spoke-name)[data-hue]', [
        `--hs-group-hue: ${ONE}`,
        `--hs-group-ink: ${ONE_INK}`,
      ]));
      // A roadmap's phase color is a container color too: one property per phase column,
      // workstream lane and horizon card, read by its pill, its stripe and its card rule. The
      // `.roadmap` inside :where() matches the finished section itself, so no other table on
      // the slide is reached and the head keeps (0,1,1).
      // The phase pill's text is `--on-cat-edge`, solved for the shipped phase colors, not the
      // one hue: on it the a11y themes' dark faces read 1.54:1 and burgundy dark 4.44:1. So the
      // pill picks black or white from its own ground, as every other text-bearing mark does,
      // and the whole re-point waits on the engine that can pick it (TEXT WAITS, below).
      const pill = ':is(.roadmap .horizon-head > .lat-pill, .roadmap thead th:not(:first-child) > .lat-pill)';
      w(supports([
        rule(name, ':is(.roadmap thead th:not(:first-child), .roadmap td:first-child, .roadmap .horizon-card)', [
          `--phase-accent: ${ONE}`,
          `--phase-ink: ${ONE_INK}`,
        ]),
        // The pills fill from the chart's categorical solid (--phase-fill). Tone's one hue reaches them through
        // the finish's own slot, which the pill's placing rule reads first (roadmap.styles.css), so it needs no
        // force over the horizon card's inline --phase-fill (HARD RULE #36: precedence by structure).
        rule(name, ':is(.roadmap thead th:not(:first-child), .roadmap td:first-child, .roadmap .horizon-card)', [
          `--finish-phase-fill: ${ONE}`,
        ], false),
        rule(name, pill, [`--lat-pill-ink: ${inkOn(ONE)}`]),
      ].join('\n')));
      // A group disc takes tone's body, and on dark it reaches the dimmed hub's own lightness (tone's top step sat
      // OKLab 0.08 from the hub on mustard-dark, under the 0.15 floor the dimmed hub holds with no finish), so the hub
      // goes back to the full heading ink it wears on light. Only a chart that draws a GROUP needs it: a neutral
      // satellite is held under the hub by its own mix, so a neutral or status-only chart keeps the dimmed hub.
      // Pigment's hub is the first-hue solid (REGIONS) and groups are washes there; etch's body (40%) never comes near the hub.
      // The hub is the deepest mark on the slide: the one hue at full strength (its name is the page ground, from the member).
      w(ruleIf(name, HS_PLAIN, '.hub-spoke-hub', [`fill: ${ONE}`, `stroke: ${ONE}`]));
      // The hub's name and value sit on that solid, so they take the solid's own ink (white on a light-face palette solid, 4.6:1
      // or better on a dark-face one); the member's page-ground ink measured 3.69:1 on indaco dark.
      w(rule(name, '.hub-spoke-svg:not(:has(:is(.hub-spoke-node, .hub-spoke-leaf)[data-hue])) :is(.hub-spoke-hub-name, .hub-spoke-hub-value)', ['fill: var(--chart-on-mark)']));
      // A chart that draws GROUPS keeps the heading-ink hub: a group disc takes tone's deep step, which reaches the one hue's own lightness.
      w(rule(name, '.hub-spoke-svg:has(:is(.hub-spoke-node, .hub-spoke-leaf)[data-hue]) .hub-spoke-hub', ['fill: var(--text-heading)', 'stroke: var(--text-heading)']));
      // A neutral satellite (no status, no hue) is a pale step with the one ink edge, like every etch body.
      w(ruleIf(name, HS_PLAIN, ':is(.hub-spoke-node, .hub-spoke-leaf):not([data-s]):not([data-hue])', [`fill: ${tstep(5)}`, `stroke: ${ONE_INK}`]));
      // ONE INK FOR EVERY EDGE. With one ladder the bodies already tell the categories apart by depth, so the outline no
      // longer has to carry the category's hue: every mark wears the one tone ink, and a tone chart is one hue plus status.
      w(rule(name, SLOT_SEL, [`--finish-mark-edge: ${ONE_INK}`], false));
      // ONE LADDER. A text-bearing mark takes the same eight steps as every other body, so category N is the same shade on
      // a tower, a matrix grid and a pie. Its text picks black or white from its OWN body (inkOn clears 4.58:1 on any
      // body), instead of one fixed ink curated for a pale ladder.
      const pickInk = `light-dark(${inkOn('var(--finish-mark-text-l)')}, ${inkOn('var(--finish-mark-text-d)')})`;
      if (forcedText('bg').length) w(supports(rule(name, `:is(${forcedText('bg').map(bearSel).join(', ')})${SLOT_SEL}[data-encodes="hue"][data-paint="bg"]`, [`color: ${pickInk}`])));
      // The placed text mark takes the same pick as its two ink slots, a half for each mode.
      for (const c of PLACED_TEXT) {
        w(supports(rule(name, `.${c}${SLOT_SEL}[data-encodes="hue"][data-paint="bg"]`, [
          `--finish-text-light-ink: ${inkOn('var(--finish-mark-text-l)')}`,
          `--finish-text-dark-ink: ${inkOn('var(--finish-mark-text-d)')}`,
        ], false)));
      }
      // A real property, not the member's `--tower-ink` custom property: the player's dual-mode pass hoists a light-dark() in a custom property to :root.
      w(supports(rule(name, `.tower-share-value${HUE_SEL}`, [`fill: ${pickInk}`])));
      // A MATRIX GRID under tone. Each row is a category and the member colors the row's label and its empty cells'
      // outlines from the row's own hue (`--row-hue`, `--row-ink`), so a tone grid showed one hue in its filled cells and six
      // in its labels and outlines. The row's hue is re-pointed to the one hue, as a kanban column's and a roadmap phase's
      // are; the filled cells keep the one ladder (a row's depth is its category).
      w(rule(name, '.matrix-grid-figure tbody tr', [`--row-hue: ${ONE}`, `--row-ink: ${ONE_INK}`]));
      // A PIE under tone: the dark ladder is TONE_PIE_D (above), for the wedges and the key swatches that repeat them.
      for (const n of SLOTS) {
        w(supports(rule(name, `.piechart-svg :is([data-hue="${n}"], [data-key-hue="${n}"])`, [`--finish-mark-dark-fill: color-mix(in oklab, ${ONE_INK} ${TONE_PIE_D[n - 1]}%, ${tv(T.baseD)})`], false)));
      }
      // An OUTLINED cell (reachable) wears the one ink as its edge, not the one hue. On a light slide the two are the same color;
      // on a dark slide the hue's edge measures 3.69:1 against the slide on indaco and the ink's 5.33:1, where an empty (not
      // applicable) cell's muted edge is 1.81:1, so the ink states "reachable" more firmly beside its neighbors.
      w(rule(name, '.matrix-grid-figure td .cell.cell-outlined', [`border-color: ${ONE_INK}`]));
      // A waterfall's Plan / Actual anchors are neutral columns; under tone they are a solid step of the one hue, like tone's other bars.
      w(rule(name, '.waterfall-bar[data-s="total"]', [`fill: ${tstep(1)}`, `stroke: ${ONE_INK}`]));
      // A delta's up and down bars keep their status hue (pass, fail) at tone's one status level: the STATUS block paints them
      // and tone adds nothing here, so a waterfall's direction is read by hue and by the signed label, as a roadmap disc is.
      // A tone grid's filled cells read like the quadrant's zones: one flat pale tint of the tone hue, the heading ink on it.
      // The row label and the cell's own text carry the meaning, so depth no longer has to say which row a cell is in.
      w(supports(rule(name, `.cell-filled${SLOT_SEL}[data-encodes="hue"][data-paint="bg"]`, [
        `background-color: ${tstep(5)}`,
        'color: var(--text-heading)',
      ])));
      // Tone dashes a layered series from the fifth, so overlapping outlines stay apart.
      for (const n of SLOTS.filter((x) => x > 4)) w(rule(name, `[data-hue="${n}"][data-encodes="layered"][data-paint="fill"]${notLeft}`, ['stroke-dasharray: 5 3']));
      // A SERIES STROKE under tone — line and ep-curve. The stroke is the whole mark, so a series cannot take a body step.
      // It takes a step of the one ink (the steps a layered outline uses, deep enough to clear 3:1 as a line), and is told
      // apart from its neighbors by a dash pattern as well as depth, with its dots and its end label in the same color.
      const STROKE_STEP = [100, 88, 78, 68];
      const STROKE_DASH = ['none', '7 3.5', '1.8 3.2', '8 3 1.8 3'];
      for (const n of SLOTS) {
        const i = n - 1;
        const ink = `color-mix(in oklab, ${ONE_INK} ${STROKE_STEP[i % 4]}%, var(--bg))`;
        w(supports(rule(name, `:is(.line-path, .ep-path)[data-hue="${n}"]`, [`stroke: ${ink}`, `stroke-dasharray: ${STROKE_DASH[i % 4]}`, ...(i % 4 === 2 ? ['stroke-width: 2.3'] : [])])));
        w(supports(rule(name, `:is(.line-dot, .ep-dot)[data-hue="${n}"]`, [`fill: ${ink}`])));
      }
      w(rule(name, ':is(.cart-series, .line-name, .ep-name)[data-hue]', [`fill: ${ONE_INK}`]));
    }

    // ── WORD CLOUD and SLOPE under etch and tone — a word's or a line's color is arbitrary or a status, and both finishes
    // read it as a second hue, so the words step by weight and the lines are the one hue ───────────────────────────
    if (tone || name === 'etch') {
    // A WORD CLOUD under etch and tone. A word's color is arbitrary by default (the categorical inks in rank order, so "pricing" is
    // magenta for no data reason), and its size already carries the weight. Tone makes color say the same thing a second,
    // quiet way, in the tone hue like every other tone chart: the loudest word wears the one tone ink and each tier steps
    // toward the theme's muted ink, which is the quietest ink the palette guarantees readable. (`spectrum`'s own stops are
    // not used: their deepest step is near-black on a light slide, which no other tone chart has.)
    // The tone ink is a 3:1 GRAPHICAL ink, and on a dark slide it measures about 3.7:1 as text, under the 4.5:1 a word owes. So
    // a word's loudest step takes the ink as is on light and 65% of it toward the heading ink on dark (the mix a matrix
    // grid's filled-cell text already takes), and each quieter tier mixes in 25% more of the muted ink.
    const wordInk = `light-dark(${ONE_INK}, color-mix(in oklab, ${ONE_INK} 65%, var(--text-heading)))`;
    for (const [tier, pct] of [[5, 100], [4, 75], [3, 50], [2, 25]]) {
      w(rule(name, `.wc-word[data-tier="${tier}"]`, [`fill: ${pct === 100 ? wordInk : `color-mix(in oklab, ${wordInk} ${pct}%, var(--text-muted))`}`]));
    }
    w(rule(name, '.wc-word[data-tier="1"]', ['fill: var(--text-muted)']));
    // A slope's lines are one quiet ink by default. The quiet ink is a pale step of the one hue, not grey, under both.
    const quietLine = '.slope-svg:not(.slope-signal) .slope-line:not([data-s]), .slope-svg.slope-signal .slope-line[data-dir="flat"]:not([data-s])';
    const quietDot = '.slope-svg.slope-slopegraph:not(.slope-signal) .slope-dot:not([data-s]), .slope-svg.slope-slopegraph.slope-signal .slope-dot[data-dir="flat"]:not([data-s])';
    w(supports(rule(name, quietLine, [`stroke: color-mix(in oklab, ${ONE_INK} 52%, var(--bg))`])));
    if (tone) {
      // Under tone a marked line (the signal) is the one ink at full strength, its direction carried by the geometry.
      w(supports(rule(name, '.slope-svg .slope-line[data-s]', [`stroke: ${ONE_INK}`, 'stroke-width: 1.9'])));
      w(supports(rule(name, '.slope-svg.slope-slopegraph .slope-dot[data-s]', [`fill: ${ONE_INK}`])));
      w(supports(rule(name, quietDot, [`fill: color-mix(in oklab, ${ONE_INK} 62%, var(--bg))`])));
    } else {
      // ETCH ON A SLOPE (engineering/decisions/2026-10-28-finish-invariant.md §5, the owner's D2 pick). A line is one paint
      // channel, so etch cannot wash it; it shows its identity in the LINE instead. A marked or signal line keeps the
      // member's own status ink (`--mark-ink`, `--state-*-ink`), as tone does not, at etch's series weight (2.6, the line
      // and ep-curve stroke). A dot has a body and an edge, so it takes etch's own trait: a pale wash with an edge in its
      // line's ink. The ink, not the dim status hue pigment mixes toward a dark slide: under that hue a dark etch signal
      // line read 1.82-2.02:1 against the slide, where the member's ink reads 6.2-14:1 (maker-checker on #2960). Before
      // this, etch drew a slope exactly as tone did.
      w(supports(rule(name, '.slope-svg .slope-line[data-s], .slope-svg.slope-signal .slope-line:is([data-dir="up"], [data-dir="down"]):not([data-s])', ['stroke-width: 2.6'])));
      w(supports(rule(name, quietDot, [`--slope-dot-ink: color-mix(in oklab, ${ONE_INK} 62%, var(--bg))`])));
      // A status dot only exists on a `marked` slope (slope.transform.js), which is where the member defines --mark-ink.
      w(supports(rule(name, '.slope-svg.slope-slopegraph .slope-dot[data-s]', ['--slope-dot-ink: var(--mark-ink)'])));
      w(supports(rule(name, '.slope-svg.slope-slopegraph.slope-signal .slope-dot[data-dir="up"]:not([data-s])', ['--slope-dot-ink: var(--state-pass-ink)'])));
      w(supports(rule(name, '.slope-svg.slope-slopegraph.slope-signal .slope-dot[data-dir="down"]:not([data-s])', ['--slope-dot-ink: var(--state-fail-ink)'])));
      w(supports(rule(name, '.slope-svg.slope-slopegraph .slope-dot', [
        'fill: color-mix(in oklab, var(--slope-dot-ink) 18%, var(--bg))', 'stroke: var(--slope-dot-ink)', 'stroke-width: 1.4',
      ])));
    }
    }

    // ── A SERIES STROKE — line and ep-curve ─────────────────────────────────────────────────────────
    // The stroke IS the mark (paint `none`: no body, so all of it is edge). ETCH draws the line heavier,
    // because under etch the line is the identity and a line chart has no outline to make it one. TONE draws
    // the series in steps of its one ink with a dash per series (below, in tone's own block).
    if (name === 'etch') {
      w(rule(name, ':is(.line-path, .ep-path)', ['stroke-width: 2.6']));
    }
    if (name === 'etch') {
      // A bullet's measure is the datum; its range bands are a 36/22/10/4% grey wash. At etch's 30% body the bar was paler
      // than the band it sits on, so the row read upside down. The measure takes the category ink at half strength, and on a
      // dark slide at etch's dark body level, so it clears 3:1 like every other etch bar (ETCH_BODY_INK_D).
      w(rule(name, '.bullet-measure[data-hue]', [`fill: light-dark(color-mix(in oklab, var(--finish-mark-edge) 52%, var(--bg)), color-mix(in oklab, var(--finish-mark-edge) ${ETCH_BODY_INK_D}%, var(--bg)))`]));
    }

    {
    // A node with no category and no status is a flowchart's or state chart's NEUTRAL tile. Every finish draws it in the first hue: a grey
    // or slate neutral read as a second color beside the other marks, so the tile takes it; a status node and a category node (the `:not`s) keep theirs. Set on the member's own hue property rather
    // than re-pointing `--chart-neutral-hue`, which test/helpers/chart-color.js reads from dist as the theme's grey.
    const bare = ':not([data-s]):not([data-slot])';
    // A node whose author set its own text or border color keeps the neutral tile too: cN text on the first hue clashed.
    w(supports(rule(name, `${FC_FIG} :is(.fc-node, .fc-node-group)${bare}:not([data-text]):not([data-border])`, [`--fc-hue: ${ONE}`])));
    w(supports(rule(name, `${SC_FIG} :is(.state-node, .state-node-shape, .state-label-t, .state-node-row)${bare}`, [`--fill-hue: ${ONE}`])));
    // A gantt has no categories, so its unstated bar is the first hue on every slide (a live bar wears its dot).
    w(supports(rule(name, `:is(.gantt-bar, .gantt-milestone, .gantt-bar-label, .gantt-legend-swatch)${bare}`, [`--fill-hue: ${ONE}`])));
    // A status mark's shape sits on a pale wash under etch and tone, so it is drawn in the heading ink (white stays on pigment's solid).
    if (name !== 'pigment') w(rule(name, '.chart-status-mark', ['stroke: var(--text-heading)']));
    }
    if (name === 'etch') {
      // Etch's Plan / Actual anchors: the same pale wash and edge every other etch body wears, in the first hue.
      // The columns take the wash and the edge of the status bars beside them (the status level, the etch edge), not the category body
      // and the member's 1x hairline: a hairline column beside 2.6x delta bars read as a second chart.
      w(rule(name, '.waterfall-bar[data-s="total"]', [`fill: ${pair(ONE, f.backdrop)}`, `stroke: ${inkOf(1)}`, `stroke-width: ${edge(f.edge)}`, 'vector-effect: non-scaling-stroke']));
    }

    // ── RISK BANDS — a severity ramp whose hue is the meaning ───────────────
    // The matrix's four bands rise in strength with severity (risk-matrix.styles.css), so order survives
    // grayscale print. Pigment IS that shipped ramp, so it adds nothing. Etch takes the same order at about
    // a third of the strength and draws each cell's edge in the band's ink at 2px (the line is the identity,
    // and it turns the cell hairline into a visible grid). Tone keeps the status hue too, at its own strengths, with a canvas seam for an edge.
    if (name !== 'pigment') {
      const BANDS = [
        ['low', 'pass', { etch: [10, 18], tone: [12, 18] }],
        ['medium', 'warn', { etch: [16, 26], tone: [28, 34] }],
        ['high', 'fail', { etch: [26, 38], tone: [48, 52] }],
        ['critical', 'fail', { etch: [44, 56], tone: [72, 76] }],
      ];
      w('\n/* RISK BANDS — the status hue is the meaning; the finish sets the strength and the edge. */');
      for (const [band, st, lv] of BANDS) {
        const [l, d] = lv[name];
        // The key's disc wears its band's fill (one hue under tone), so the legend matches the cells instead of a solid status badge.
        const kl = mix(`var(--state-${st}-hue)`, `${l}%`);
        const kd = mix(`var(--state-${st}-hue)`, `${d}%`);
        w(rule(name, `.risk-key-marker[data-band="${band}"]`, [
          `fill: ${ld(kl, kd)}`,
          ...(band === 'critical' ? ['stroke: var(--state-fail-ink)'] : []),
        ]));
        // The number picks black or white from its own disc (a wash is not the solid the shipped ink was solved for).
        w(supports(rule(name, `.risk-key-number[data-band="${band}"]`, [`fill: ${ld(inkOn(kl), inkOn(kd))}`])));
        w(rule(name, `.risk-cell[data-band="${band}"]`, [
          // The band IS a severity, so every finish keeps the status hue and only the strength differs.
          `fill: ${ld(mix(`var(--state-${st}-hue)`, `${l}%`), mix(`var(--state-${st}-hue)`, `${d}%`))}`,
          `stroke: ${name === 'etch' ? `var(--state-${st}-ink)` : 'var(--bg)'}`,
          `stroke-width: ${name === 'etch' ? edge(f.edge) : '1.2'}`,
          ...(name === 'etch' ? ['vector-effect: non-scaling-stroke'] : []),
        ]));
      }
      // Etch draws every cell's edge in its band's ink, so the critical band's ring and its key disc's ring scale with
      // that edge, as a status mark's ring does (STATUS above): the exception stays the heaviest line. Tone's cell
      // line is a canvas seam (`--bg`), not an ink edge, so its ring needs nothing.
      if (name === 'etch') w(rule(name, ':is(.risk-band-ring, .risk-key-marker[data-band="critical"])', [`--chart-ring: ${ring(f.edge)}`]));
    }

    // ── KANBAN — a board of neutral tiles gets the finish's first hue ──────────────────────────────────────────────
    // The shipped board is grey cards under a hairline (category no longer paints the surface; status does), which left it
    // the one chart no finish reached. A card with no status takes the finish's wash and a first-hue accent edge, and each
    // lane's title rule takes the first hue; a status card and the done lane keep their status color.
    {
      // A card carries inline code on its own ground, so on a LIGHT slide its wash is capped at KANBAN_CODE_CAP: past 8% the
      // code fell under 4.5:1 (12% read 4.19:1 on carbone, 14% 4.07:1 on carbone, cuoio, indaco and laguna; tint sweep in
      // engineering/decisions/2026-10-28-finish-invariant.md §4). The dark faces clear at the finish's own level.
      const [washL, washD] = name === 'tone' ? [12, 12] : f.backdrop;
      const tint = `light-dark(color-mix(in oklab, ${ONE} ${Math.min(washL, KANBAN_CODE_CAP)}%, var(--bg)), color-mix(in oklab, ${ONE} ${washD}%, var(--bg)))`;
      // Pigment is the default finish and its card keeps the shipped surface: a tint under the inline code a card carries
      // measured 4.19:1 on carbone (palette-sweep), so pigment takes the accent edge and the lane rule only. The accent is a
      // left border (padding gives its width back, and keeps half the card's text size clear of it, where a `compact` deck's
      // small step had set the title against the bar), not a box-shadow: the card's own elevation stack stays, and a border exports as vector.
      // A `keyline` or `tinted` board already colors by lane, and the done lane keeps its status color.
      // Pigment's accent is a solid bar, wider than the washed finishes' edge (5 hairlines against 3). It takes NO tint: a tint under a card's
      // inline code measured 4.19:1 on carbone (the palette sweep catches it, a three-theme probe deck did not).
      const bar = name === 'pigment' ? 5 : 3;
      const cardDecls = [`border-left: calc(var(--chart-hairline) * ${bar}) solid ` + (name === 'pigment' ? ONE : ONE_INK), `padding-left: calc(max(var(--sp-sm), 0.5em) - var(--chart-hairline) * ${bar - 1})`];
      if (name !== 'pigment') cardDecls.unshift(`background: ${tint}`);
      w(supports(ruleBoard(name, '.kanban-column:not([data-done]) .kanban-card:not([data-s])', cardDecls)));
      w(supports(ruleBoard(name, '.kanban-column:not([data-done]) .kanban-column-header', [`border-bottom-color: ${ONE}`, ...(name === 'pigment' ? ['border-bottom-width: calc(var(--chart-hairline) * 3)'] : [])])));
    }

    // ── A NEUTRAL hub-spoke node — no status and no hue ─────────────────────
    // Its shipped body is a flat neutral (`--hs-neutral-body`, a strong mix of the body ink), which is already
    // pigment's solid look and tone's one ink, so those two keep it. Etch is the pale one with the 2px edge:
    // left alone, a whole etched chart read as pigment with two recolored nodes.
    if (name === 'etch') {
      const body = pair(ONE, f.backdrop);
      const grey = ld(mix('var(--hs-neutral-ink)', `${f.backdrop[0]}%`), mix('var(--hs-neutral-ink)', `${f.backdrop[1]}%`));
      w(ruleIf(name, HS_PLAIN, ':is(.hub-spoke-node, .hub-spoke-leaf):not([data-s]):not([data-hue])', [
        `fill: ${body}`, `stroke: ${ONE_INK}`, `stroke-width: ${edge(f.edge)}`, 'vector-effect: non-scaling-stroke',
      ]));
      w(ruleIf(name, HS_GROUPED, ':is(.hub-spoke-node, .hub-spoke-leaf):not([data-s]):not([data-hue])', [
        `fill: ${grey}`, 'stroke: var(--hs-neutral-ink)', `stroke-width: ${edge(f.edge)}`, 'vector-effect: non-scaling-stroke',
      ]));
      w(supports(rule(name, '.hub-spoke-icon:not([data-s]):not([data-hue])', [
        `--hs-icon-ink: ${ld(inkOn(mix('var(--text-body)', `${f.backdrop[0]}%`)), inkOn(mix('var(--text-body)', `${f.backdrop[1]}%`)))}`,
      ])));
    }
    // The HUB is the one mark with no category and no status, and the member makes it the page's heading ink, solid. Under
    // etch every other body retreats to a whisper, so the hub was the loudest mark on the slide, louder than the blocked and
    // at-risk discs it exists to be read beside. It takes the neutral satellite's whisper and 2x edge, its name in the heading
    // ink. Tone keeps the member's solid hub: tone's claim is depth, and the largest mark is its deepest step.
    if (name === 'etch') {
      const body = pair(ONE, f.backdrop);
      const grey = ld(mix('var(--hs-neutral-ink)', `${f.backdrop[0]}%`), mix('var(--hs-neutral-ink)', `${f.backdrop[1]}%`));
      w(ruleIf(name, HS_PLAIN, '.hub-spoke-hub', [`fill: ${body}`, `stroke: ${ONE_INK}`, `stroke-width: ${edge(f.edge)}`, 'vector-effect: non-scaling-stroke']));
      w(ruleIf(name, HS_GROUPED, '.hub-spoke-hub', [`fill: ${grey}`, 'stroke: var(--hs-neutral-ink)', `stroke-width: ${edge(f.edge)}`, 'vector-effect: non-scaling-stroke']));
      w(rule(name, ':is(.hub-spoke-hub-name, .hub-spoke-hub-value)', ['fill: var(--text-heading)']));
    }
    if (name === 'pigment') {
      // Pigment paints the neutral node with the neutral SOLID, like every other unstated mark in the family.
      w(ruleIf(name, HS_PLAIN, ':is(.hub-spoke-node, .hub-spoke-leaf):not([data-s]):not([data-hue])', [
        `fill: ${ONE}`, `stroke: ${ONE_INK}`, `stroke-width: ${edge(f.edge)}`, 'vector-effect: non-scaling-stroke',
      ]));
      // On a chart that draws groups the first hue is group 1's, so the neutral satellite keeps the neutral solid.
      w(ruleIf(name, HS_GROUPED, ':is(.hub-spoke-node, .hub-spoke-leaf):not([data-s]):not([data-hue])', [
        'fill: var(--chart-neutral-hue)', 'stroke: var(--hs-neutral-ink)', `stroke-width: ${edge(f.edge)}`, 'vector-effect: non-scaling-stroke',
      ]));
      // The neutral solid's curated ink needs no relative color, so it applies on every engine, like the group and status
      // icon inks above (#3232 P1: WebKit 17.4 kept the plain heading ink on this solid, 2.33:1 on concrete).
      w(rule(name, '.hub-spoke-icon:not([data-s]):not([data-hue])', [`--hs-icon-ink: ${textInk(name)}`]));
    }

    // ── A JOURNEY STAGE BAR — one constant ground (`encodes: none`), the heaviest mark on the slide ────
    // Pigment paints it with the neutral solid and the solid ink; tone keeps the shipped slate; etch is the pale one
    // with the 2px edge, in the stage's own
    // accent. The stage name's ink is `--journey-stage-fg`, solved against the shipped ground and a paler one holds.
    if (name === 'pigment') {
      w(supports(rule(name, ':is(.journey-stage, .journey-vstage-name)', [
        `background: ${ONE}`, `color: ${textInk(name)}`,
      ])));
    }
    if (name === 'etch') {
      w(rule(name, ':is(.journey-stage, .journey-vstage-name)', [
        `background: ${pair(ONE, f.backdrop)}`,
        `box-shadow: inset 0 0 0 ${edge(f.edge)} ${ONE_INK}`,
        '--section-accent: var(--chart-cat-1-ink)',
      ]));
    }
    if (tone) {
      // Tone's stage bar is a pale step of the one hue with the one ink on its top rule: the shipped slate was a second color.
      w(rule(name, ':is(.journey-stage, .journey-vstage-name)', [`background: ${tstep(5)}`, `--section-accent: ${ONE_INK}`]));
      // A journey persona is a small disc, and four adjacent ladder steps on a disc that size read as one blue (the tone audit).
      // Personas take every other step (slots 1-4 are steps 1, 3, 5, 7): the same ladder, spaced for a mark too small for adjacent steps.
      // Slots 5-8 (a fifth persona and on) take the odd steps, so all eight stay distinct.
      for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const k = [0, 2, 4, 6, 1, 3, 5, 7][n - 1];
        w(rule(name, `.journey-actor-dot[data-hue="${n}"]`, [
          `${T.body(n)}: ${TONE[k]}%`, `${T.bodyD(n)}: ${TONE_D[k]}%`, `${T.text(n)}: ${TONE[k]}%`, `${T.textD(n)}: ${TONE_D[k]}%`,
        ], false));
      }
    }

    // ── REGIONS — pigment puts color on the MARKS and keeps the ground under them neutral ──
    // Apple's HIG: "use color sparingly" and "add visual separation between contiguous areas of color". A zone, a
    // band header or a total is ground, not data, so the base finish paints it neutral and lets the marks on it carry
    // the color. Etch and tone keep their own treatments of the same furniture.
    if (name === 'pigment') {
      w('\n/* REGIONS — the ground is neutral; color sits on the marks (HIG: color sparingly). */');
      // A radar series is a line with dots: a translucent fill per series overlaps into a color in no palette.
      w(rule(name, '.radar-poly', ['fill: none', 'stroke-width: calc(var(--chart-edge) * 2.5)']));
      // A risk band IS a status (low · medium · high · critical), so it wears the status fill, deep enough to stand off
      // the slide by itself and seamed with the canvas. Critical is the DEEPEST step, the vivid fail fill taken 18%
      // toward black, so it outranks `high` in both intensities; its ring and marks come from the kernel
      // (risk-matrix.styles.css says the same).
      // The band is the theme's CURATED status fill on both faces, unmodified: each brand theme tunes it to stand off its
      // slide (engineering/decisions/2026-11-16-status-triplets.md). A dark-face dim, from when the fills were one vivid
      // set no theme had tuned, is gone; only the finishes (etch, tone) change a status's strength.
      for (const [band, st] of [['low', 'pass'], ['medium', 'warn'], ['high', 'fail']]) {
        w(rule(name, `.risk-cell[data-band="${band}"]`, [`fill: var(--state-${st}-hue)`, 'stroke: var(--bg)', 'stroke-width: 1.2']));
      }
      // Critical is blocked one designed step deeper: toward the shade on a light slide, and toward the SLIDE on a dark
      // one. On a brand theme's dark face the two are one (near black); on an a11y palette's bright dark face the shade
      // is white, which lifted critical onto high (1.07:1, the 2026-11-16 maker-checker review), so it steps toward the
      // slide, as it did before the status triplets. How far it steps on the dark face is `--risk-critical-keep`
      // (the share of the fail fill kept, 82% by default). An a11y palette whose dark-face bands are so bright that 18%
      // only lands critical between low and medium (achromatopsia: low 0.39, critical 0.49, medium 0.59 luminance) keeps
      // less, so critical is the DARKEST band there, last in the order as it is on the light face and in print.
      const CRITICAL_DARK = 'color-mix(in oklab, var(--fail-mark-vivid) var(--risk-critical-keep, 82%), var(--bg))';
      // On the light face the step's size is `--risk-critical-shade-keep` (82% by default): a monochromacy palette, which
      // reads severity by lightness alone, keeps less so critical clears high (a11y-achromatopsia, 40%).
      const CRITICAL = `light-dark(color-mix(in oklab, var(--fail-mark-vivid) var(--risk-critical-shade-keep, 82%), var(--status-shade-mark)), ${CRITICAL_DARK})`;
      w(rule(name, '.risk-cell[data-band="critical"]', [`fill: ${CRITICAL}`, 'stroke: var(--bg)', 'stroke-width: 1.2']));
      // A timeline's dots are hollow rings by default; pigment is the solid finish, so its dot is filled with its own ink.
      w(rule(name, '.timeline-dot', ['--timeline-dot-fill: var(--timeline-dot-ink)']));
      // The risk KEY's discs wear the same band fill as the cells, and each number its status's curated ink.
      for (const [band, st] of [['low', 'pass'], ['medium', 'warn'], ['high', 'fail']]) {
        w(rule(name, `.risk-key-marker[data-band="${band}"]`, [`fill: var(--state-${st}-hue)`]));
        w(rule(name, `.risk-key-number[data-band="${band}"]`, [`fill: var(--state-${st}-on-ink)`]));
      }
      w(rule(name, '.risk-key-marker[data-band="critical"]', [`fill: ${CRITICAL}`]));
      // Where relative color is missing (Safari 17.5-17.x, Firefox 120-127; an older engine only where light-dark() is
      // flattened first, as the HTML player does),
      // the @supports pick below does not apply. The number takes `--risk-critical-on-ink` (base.tokens.css, declared per
      // slide so it follows print's ink): the fail ink, and on an a11y palette's dark band black, because its one curated
      // ink sits at 2.97-4.42:1 there.
      w(rule(name, '.risk-key-number[data-band="critical"]', ['fill: var(--risk-critical-on-ink)']));
      // On the dark face critical steps toward the slide, so on an a11y palette's bright fill it is darker than the fill
      // its curated near-black ink was chosen for (4.42:1 on a11y-protanopia); its number picks its own ink there.
      w(supports(rule(name, '.risk-key-number[data-band="critical"]', [`fill: light-dark(var(--state-fail-on-ink), ${inkOn(CRITICAL_DARK)})`])));
      // A slope's signal lines wear the curated status fill, not its text ink (which is neon on a dark slide): the same
      // solid a risk cell takes, unmodified on both faces.
      w(rule(name, '.slope-svg.slope-signal .slope-line[data-dir="up"]', ['stroke: var(--state-pass-hue)']));
      w(rule(name, '.slope-svg.slope-signal .slope-line[data-dir="down"]', ['stroke: var(--state-fail-hue)']));
      // A waterfall's Plan and Actual are totals, not a direction: the neutral solid, the bar's full strength.
      w(rule(name, '.waterfall-bar[data-s="total"]', [`fill: ${ONE}`, `stroke: ${ONE}`]));
      // The hub-spoke HUB is the one mark with no category and no status: the first hue, or the neutral solid on a chart whose
      // groups already wear the first hue; its name in the solid ink.
      w(ruleIf(name, HS_PLAIN, '.hub-spoke-hub', [`fill: ${ONE}`, `stroke: ${ONE}`]));
      w(ruleIf(name, HS_GROUPED, '.hub-spoke-hub', ['fill: var(--chart-neutral-hue)', 'stroke: var(--chart-neutral-hue)']));
      w(rule(name, ':is(.hub-spoke-hub-name, .hub-spoke-hub-value)', ['fill: var(--chart-on-mark)']));
      // A roadmap workstream cell is a row header: neutral ground, its phase kept on the left rule.
      // It carries the workstream's name, so it moves with the other text-bearing marks (TEXT WAITS).
      w(supports(rule(name, '.roadmap td:first-child', ['background: var(--bg-alt)'])));
      // A journey stage's top rule was a category color per stage, decoration that read as data.
      w(rule(name, '.journey-stage', [`--section-accent: ${ONE}`]));
      // Under pigment a quadrant bubble is its DEEP category fill, so a value printed inside it takes the one ink of
      // every chart mark, as a bar's label does; heading ink there was dark on a deep fill on the light face. A value
      // printed above a small bubble sits on the canvas and keeps the heading ink, and etch and tone keep it too: their
      // bubble is a pale wash.
      w(rule(name, '.quadrant-bubble-value[data-pos="inside"]', ['fill: var(--chart-on-mark)']));
      // A radar's compass quarters (`radar quadrant`) are GROUND under the series, so each wears a pale tint of its
      // category, the way a status ground is a tint of its status: the shading the variant exists for, with the
      // polygon and the scale numbers readable on it. As a text-bearing mark they took the deep category fill, which
      // drowned the polygon of the same hue and put dark scale numbers on dark blue.
      for (const n of SLOTS) {
        // A sector carries its quarter's name, so it moves with the other text-bearing marks (TEXT WAITS).
        w(supports(rule(name, `.radar-sector[data-hue="${n}"]`, [`fill: light-dark(color-mix(in oklab, var(--chart-cat-${n}-hue) 12%, var(--bg)), color-mix(in oklab, var(--chart-cat-${n}-hue) 22%, var(--bg)))`, 'fill-opacity: 1'])));
      }
      // A free-standing area under a line is a quantity, not the line: held back on BOTH canvases. The member sets
      // full strength on dark for its old darkened wash; at the deep solid that covered the line, its dots and the
      // grid. A stacked band (`.line-band`) is the data itself and keeps its full strength.
      w(rule(name, '.line-area', ['fill-opacity: 0.62']));
    }

    // ── the quadrant's zone tints ────────────────────────────────────────────
    // Furniture, not marks — but colored, so a finish that left them alone would leave four
    // pastel rectangles behind whatever it did to the dots.
    w('\n/* The quadrant ZONE tints — colored furniture, so they move with the finish. */');
    for (let c = 0; c < 4; c++) {
      // Pigment's zones are the neutral ground (REGIONS, above): the dots carry the category color.
      // Tone's zones on a dark slide stay quiet (30 down to 15% of the hue): at the dark ladder's own steps they were as bright as
      // the dots on them, and a dot on its zone fell under 1.5:1 (the tone audit).
      const body = tone ? ld(`color-mix(in oklab, ${ONE} ${TONE[c]}%, var(--finish-base))`, `color-mix(in oklab, ${ONE} ${[30, 25, 20, 15][c]}%, var(--bg))`) : name === 'pigment' ? 'var(--bg-alt)' : pair(hueOf(c + 1), f.backdrop);
      // The zone names are printed on these tints, so they wait with the text (TEXT WAITS).
      w(supports(rule(name, `.quadrant-tint[data-cell="${c}"]`, [`fill: ${body}`, `fill-opacity: ${tone ? '0.38' : name === 'pigment' ? '1' : '0.5'}`])));
    }
  }
  return (mergeGuards ? mergeGuardRuns(out) : out).join('\n') + '\n';
}

function main() {
  const css = build();
  if (check) {
    const current = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : '';
    if (current !== css) {
      console.error('[build-chart-finish-css] STALE — run `node tools/build-chart-finish-css.js` and commit ' + path.relative(ROOT, OUT_FILE));
      process.exit(1);
    }
    if (!silent) console.log('[build-chart-finish-css] up to date.');
    return;
  }
  fs.writeFileSync(OUT_FILE, css);
  if (!silent) console.log(`[build-chart-finish-css] wrote ${path.relative(ROOT, OUT_FILE)} (${(css.match(/\{\n/g) || []).length} rules)`);
}

if (require.main === module) main();

module.exports = { build, PLACED, PLACED_RAMP, PLACED_TEXT, mergeGuardRuns, F, STEP_TABLE, DIV_STEP_TABLE, RAMP_TEXT_INK, ETCH_BODY_INK_D, TONE_SOURCES, KANBAN_CODE_CAP, TONE, TONE_D, TONE_TEXT, TONE_TEXT_D, TONE_STATUS, STATUS_MARKS, KEY_FOLLOWS, STROKE_MEMBERS };
