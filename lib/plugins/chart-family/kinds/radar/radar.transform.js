/**
 * Radar / spider chart — kernel for the `radar` chart-family member.
 *
 * Pure parsing + SVG-geometry engine. Section dispatch and chart-frame
 * wrapping are owned by lib/plugins/chart-family/chart-family.dispatch.js (radar is one of the
 * CHART_LAYOUTS members alongside progress / timeline-list / piechart /
 * gantt / kanban). This module just turns a parsed value model into a
 * positioned `<div class="radar-figure">` HTML string.
 *
 * Authoring (series-major nested list):
 *
 *   <!-- _class: radar -->
 *
 *   `[{Scale, 0..100}]`        <- optional: the value axis pins the scale
 *   ## Skills audit
 *
 *   - Teacher
 *     - Calculus `85`
 *     - Geometry `70`
 *     - Algebra `90`
 *   - Student
 *     - Calculus `75`
 *     - Geometry `80`
 *     - Algebra `85`
 *
 * Each top-level <li> is a series; nested <li>s are `axis <code>value</code>`.
 * The first series fixes the axis order; later series align by axis label
 * (falling back to position). The scale auto-fits the data max (rounded up
 * to a clean interval) unless the axis list declares a range — `0..100`, read
 * by Segno's range type as every chart's range is.
 *
 * One default plus five modifier variants — each answers a distinct read:
 *   radar                  multi-series overlay (the workhorse)
 *   radar target           series vs a `Target`/`Goal` ring, gap shaded
 *   radar delta            two series (before → after), change shaded
 *   radar benchmark        hero series vs a min–max envelope of the rest
 *   radar quadrant         axes grouped into named sectors (3-level list)
 *   radar small-multiples  one mini radar per series, shared scale
 *
 * `minimal` (stroke-only, faint grid) and `dark` are composable cross-cutting
 * modifiers — they layer on any variant. `minimal` is read here as a flag;
 * `dark` is handled entirely in CSS.
 *
 * This module is pure: HTML string in, HTML string out. No DOM, no markdown-it
 * dependency. The geometry is deterministic — same source, same SVG.
 *
 * Callers of this kernel (three-renderer parity):
 *   - lib/plugins/chart-family/chart-family.dispatch.js     — engine-path dispatch (lib/engine)
 *   - lattice.js     — inline build-path dispatch
 *   - lattice-runtime.js      — DOM mirror for marp-vscode preview / web
 */

const AXIS_CATALOG = require('../../../../core/axis-catalog.generated.js');
const { roleU, ptU, PHONE_PT, PAGE_PX, rolesActive } = require('../../shared/chart-roles');
const { formBox } = require('../../shared/chart-form-state');
const chartForm = require('../../shared/chart-form');
const { wrapWords, textWidth } = require('../../shared/text-measure');
const { liftBracketSpans, axisAcceptor } = require('../../../../core/lift-bracket-span');
const { parseBracketList } = require('@laticent/segno/read');
const { readAxisMember } = require('../../../../core/axis-member');

const RADAR_MODIFIERS = ['target', 'delta', 'benchmark', 'quadrant', 'small-multiples'];

// Series color rotation. Same categorical tokens the other native charts
// cycle (piechart in lib/plugins/chart-family/kinds/piechart/piechart.transform.js — PIE_PALETTE; journey
// in lib/components/journey/journey.transform.js; roadmap in
// lib/components/roadmap/roadmap.transform.js). Palette-blind — every
// active theme supplies --cat-1-edge … --cat-8-edge via its categorical block.
//
// Regression history: this list briefly referenced --cat-blue/--cat-orange/…
// which were valid before the palettes/G-generation refactor on 2026-05-15
// (commit 552e84a) unified categorical tokens to --c{N}-dark. The radar
// feature landed earlier the same day (commit e03a71f) and was never
// caught because the unit tests pin SVG structure, not fill color.
// Each entry resolves to the slot's *canvas-vivid* hue — the saturated end
// lives on a different cN cycle per canvas (--cN-dark on light, --cN-light on
// dark), so light-dark() picks the vivid one for the current canvas and the
// curves stay bold in both modes. Matches the --catN-hue used by the rest of
// the categorical chart family (see _chart-family.css). Each color drives a
// translucent area fill + solid stroke via --series-color.
const RADAR_PALETTE = [
  'var(--chart-cat-1-hue)', 'var(--chart-cat-2-hue)', 'var(--chart-cat-3-hue)', 'var(--chart-cat-4-hue)',
  'var(--chart-cat-5-hue)', 'var(--chart-cat-6-hue)', 'var(--chart-cat-7-hue)', 'var(--chart-cat-8-hue)',
];

/**
 * The mark-contract attributes for a mark painted in `color` (slot-contract.md). The slot
 * is READ OFF the palette entry rather than recomputed from an index, so the attribute
 * can never name a different hue from the one the mark paints. `encodes` is the manifest's
 * declaration for the class: `layered` for the translucent series polygons (a finish keeps
 * their alpha and never repaints the body), `hue` for sectors and vertex dots.
 */
function markContract(color, encodes) {
  const m = /--chart-cat-(\d+)-hue/.exec(color || '');
  return m ? ` data-hue="${m[1]}" data-encodes="${encodes}" data-paint="fill"` : '';
}

// A rim or caption name is TEXT on the slide, so it takes the category's text ink, not its fill hue: the default
// finish deepens the hue for marks, and as small text that fell under AA on the dark palettes (#2887).
const textInk = (color) => color.replace(/-hue\)$/, '-ink)');

// Geometry — a 300×300 viewBox, plot centered with room for rim labels.
// .radar-svg sets overflow:visible so long axis labels can spill the box.
const GEOM = { cx: 150, cy: 150, R: 105, rings: 4, labelGap: 22, viewBox: '0 0 300 300' };
// The shared SVG-native legend + spine builder — radar's key lives inside the
// diagram <svg> (one scaling unit) instead of an HTML <ol> beside it, so it reads
// as one family with the pie/map/quadrant. See svg-legend.js and
// engineering/decisions/2026-06-13-svg-native-legend.md.
const { nextRenderSeq, renderIdPrefix } = require('../../../../core/render-ids');
const { parseValue } = require('../../../../core/chart-values.js');
const { takeRecord, recordRow, settleLead } = require('../../../../core/chart-rows.js');
const { fitKeyToPane, FS_OF_HEIGHT, GAP_R: KEY_GAP_R } = require('../../shared/svg-legend');
const { keySvg } = require('../../shared/legend-svg-key');
const layer = require('../../shared/callout-layer');
// The family's ONE aria-hidden wrapper (HARD RULE #1) — see its docblock for
// why `role="img"` does not do this by itself.
const { ariaHiddenMarks } = require('../../shared/cartesian');

// Shared wrapping <text> emitter — rim labels and the small-multiple captions
// wrap instead of running off the viewBox. See svg-label.js.
const {
  wrapSvgLabel, measureLabel, upperAdvance, LINE_HEIGHT, BASELINE_EXTENT,
} = require('../../shared/svg-label');

const DIAGRAM_W = 300, DIAGRAM_H = 300;   // the radar diagram box; the key rail appends to its right
// Portrait legend-below: the axis labels (anchored at R+labelGap from center)
// spill past the 300-wide diagram box. Landscape hides this in the right rail;
// portrait has no rail, so reserve symmetric room each side so a long rim label
// (e.g. "Geometry") can't clip at the viewBox edge. See chart-adaptive-sizing §9.
const PORTRAIT_LABEL_PAD = 64;

// LANDSCAPE needs the same reservation on the LEFT. The right-hand key rail
// absorbs overflow on the right, which is why this went unnoticed, but nothing
// sits to the left of the diagram: a rim label on the left axis is anchored at
// x ≈ 29 with `text-anchor="end"`, so it paints LEFTWARD out of the viewBox and
// is clipped. (Measured: "Cost predictability" runs to x = -96 in a 0…595
// viewBox.) Reserve room on the left and shift the diagram into it.
const LANDSCAPE_LABEL_PAD = 72;

// A MINI (small-multiples) has neither a key rail nor a portrait pad, so its
// side axes sat 37 units from the viewBox edge — under one wrapped line for a
// six-letter word. "Margin" broke to "Margi" / "n", which is a worse failure
// than an overrun: a mid-word break reads as a different word. Reserve room on
// BOTH sides and widen the mini's viewBox by the same amount, so the diagram
// keeps its rendered size and the labels gain the bleed.
//
// 20 is the largest pad that still fits FOUR minis on one row of the chart body
// (the box is `--radar-mini-size × 340/300` wide, and a fifth of the row is
// flex gap) — a 3-then-1 wrap reads as a mistake, and one orphan below three is
// worse than a slightly tighter label budget. It buys a ~9-character single-word
// budget on the side axes, up from 5.6. The CSS mirrors the ratio (see
// radar.styles.css `--radar-mini-size`).
const MINI_LABEL_PAD = 20;

// Each mini's series name lives INSIDE its own viewBox (2026-07-27). See the
// caption constants below fsAxis() — they are declared there because the size is
// anchored to the mini's own axis-label size.

// The horizontal room reserved beside the diagram for rim labels, by
// orientation. Portrait pads BOTH sides via the legend's diagramPadX; landscape
// pads the left here. Rim labels size their wrap budget against this.
// The pad the chart form kernel measured for this radar's rim labels (radarForm), in its canvas units; null elsewhere.
let formPad = null;
// Where a `quadrant` sector name may move, in the drawing's own units: the plot rectangle the chart form kernel gave
// this radar (radarForm), or the canvas less the key's side (composeFigure). Null while nothing is being drawn.
let rimRoom = null;
function labelPad(orientation) {
  if (formPad != null) return formPad;
  return orientation === 'portrait' ? PORTRAIT_LABEL_PAD : LANDSCAPE_LABEL_PAD;
}

// Rim label typography, in viewBox user units, MIRRORING radar.styles.css.
// --radar-axis-label-size / --radar-tick-size are theme-overridable and this
// tracks their DEFAULTS; a theme that raises them wraps slightly early, which
// is the safe direction. radar.test.js gates the mirror against the stylesheet.
const fsAxis = () => roleU('category', 11);
const fsTick = () => roleU('tick', 9);

// ── the small-multiple caption ─────────────────────────────────────────────
// Each mini's series name lives INSIDE its own viewBox, in a fixed caption band
// below the 300-unit diagram. It used to be an HTML `<figcaption>` sibling — the
// last HTML label in the chart family — which meant a small-multiples radar
// exported as standalone SVG came out as four unnamed shapes, and chart-motion
// animated the minis while their names sat still.
//
// SIZE IS ANCHORED TO THE MINI'S OWN AXIS LABEL, not to the family's
// FS = 0.045·height key rule. That rule exists to make every chart's KEY the same
// PHYSICAL size, and it assumes a diagram rendered at the full chart body. A mini
// is rendered at a fraction of the body (`--radar-mini-size`, ~188px against a
// ~1037px body), so the same user-unit size renders ~⅓ as large: applying the
// constant naively shrank the caption from 10.8px to 8.5px — the family rule
// defeating its own intent. The ratio below reproduces the px size the HTML
// `--fs-meta` caption rendered at, measured on the emulator's print surface at
// the viewport it prints at (10.78px at a 0.6266 px/unit mini scale → 17.2 units).
// Both numbers are user units in the SAME viewBox, so they cannot drift apart.
const MINI_CAPTION_RATIO = 1.565;                                  // caption / axis label
const miniCaptionFs = () => +(fsAxis() * MINI_CAPTION_RATIO).toFixed(2);
const MINI_CAPTION_MAX_LINES = 2;
const miniCaptionGap = () => miniCaptionFs() * 0.5;
const MINI_CAPTION_W = DIAGRAM_W + 2 * MINI_LABEL_PAD;

// The band is sized from the CONTENT, once per chart — every mini in a chart
// shares the tallest name's line count, so the flex row still aligns while a
// chart of one-line names pays for one line.
//
// Reserving two lines unconditionally (the first cut) made every mini 12px
// taller than the HTML caption it replaced, whether or not any name wrapped.
// That is height the Fit Spine has to find: the overflow probe measures the
// rendered box, so a constant band spends the slide's budget on whitespace and
// can tip a tight deck into an autosplit it did not need. Sizing per chart keeps
// the common case (all names on one line) height-neutral against the old figure.
function miniCaptionLines(series) {
  return Math.max(1, ...series.map((s) => measureLabel(stripTags(s.name), {
    width: MINI_CAPTION_W, fontSize: miniCaptionFs(), maxLines: MINI_CAPTION_MAX_LINES,
  }).lines.length));
}
// The last line's DESCENDER hangs below its baseline, and the band has to
// contain it: `gap + lines·LH` measures baseline-to-baseline and stops at the
// final baseline, so a wrapped name ending in a descender (…Ledger, …Supply)
// painted ~1.6 units outside the viewBox the CSS box math is derived from.
// (It was visible only because the svg is overflow:visible — i.e. it looked
// fine and was wrong.) BASELINE_EXTENT's alphabetic descent is that allowance.
const MINI_CAPTION_DESCENT = BASELINE_EXTENT.auto[1];
function miniCaptionBand(lines) {
  return Math.ceil(
    miniCaptionGap() + lines * miniCaptionFs() * LINE_HEIGHT
    + miniCaptionFs() * MINI_CAPTION_DESCENT,
  );
}
function miniViewBox(vbH) {
  return `${-MINI_LABEL_PAD} 0 ${MINI_CAPTION_W} ${vbH}`;
}
// .radar-sector-label — the group name on the rim (radar quadrant variant). `fsSector` is the size it WRAPS at.
const fsSector = () => roleU('title', 9);
// The size and tracking it PAINTS at: on the phone ladder the stylesheet prints it at the REGION role with 0.06em
// tracking (chart-family.styles.css), elsewhere at 9px with 0.04em (radar.styles.css). The wrap still bills the title
// role, as it always has: wrapping at the painted size breaks more names mid-word (PROCES-S), which is
// followups.d/3431-p2-radar-sector-names-overrun.md. The move below tests the painted box.
const fsSectorPaint = () => roleU('region', 9);
const sectorTracking = () => (rolesActive() ? 0.06 : 0.04);
// A rim label wraps to at most three lines. Two ellipsized real axis names
// ("Operational resilience and continuity" needs three at this width) while the
// rim still had room; past three, a label starts crowding its neighboring axis.
const AXIS_MAX_LINES = 3;
// Hard ceiling on how wide a rim label may run, so a single long axis name
// cannot stretch across the diagram it labels.
const AXIS_LABEL_MAX_W = 132;

// Vertical room reserved above AND below the diagram for the top / bottom rim
// labels, which grow away from the plot and would otherwise leave the viewBox
// (a 3-line top label reached y = -11 in a 0…300 box). This is the vertical
// twin of LANDSCAPE_LABEL_PAD.
//
// It is applied by growing the composed viewBox and shifting EVERYTHING down by
// it — deliberately NOT by inflating the `diagramHeight` handed to
// keySvg, because that value also sets the key's font size (the family
// rule, FS = 0.045 × height), so padding through it would silently shrink the
// legend relative to every other keyed chart.
const VERTICAL_LABEL_PAD = 16;

// The size a radar SLIDE prints its rim labels at, in a pane's canvas units (the cartesian
// chart units `data-pane-view` is stamped in: a landscape slide's chart canvas is 180 tall).
// A landscape radar slide is height-bound — its ~667×332 unit letterboxes into the chart body
// by height — so one radar unit prints at 180 / (DIAGRAM_H + 2·VERTICAL_LABEL_PAD) canvas
// units, and fsAxis() at 11 × 180 / 332 ≈ 5.96 (measured: 14.0px on a 1280px slide, where a
// canvas unit is 2.36px). Panes are a 16:9 composition, so landscape is the only host.
// In a pane the type grows toward this size and stops there (composeFigure).
// The key's type scale for a unit whose rim labels scale by `m` (composeFigure): it grows only
// once the rim labels would outgrow it.
// The most the scale TICKS may grow. They stack up the top spoke one ring apart (R / rings =
// 26.25 units), and a tick at fsTick() × m past ~1.6 lines to a ring started to crowd its
// neighbor and the top rim label (measured at m = 2.5 in a 35% pane: boxes overlapping by 2.6px).
// Past it the rim labels still grow; the ticks, gutter furniture, stop.
// Every how many rings a scale figure prints: 1 everywhere but the chart form kernel's canvas (radarForm).
let tickEvery = 1;
const tickScaleMax = () => +((GEOM.R / GEOM.rings) / (fsTick() * 1.6)).toFixed(3);
function tickScale(m) {
  return Math.min(m, tickScaleMax());
}

function keyScale(m) {
  return Math.max(1, m * fsAxis() / (FS_OF_HEIGHT * DIAGRAM_H));
}

const slideAxisText = () => fsAxis() * 180 / (DIAGRAM_H + 2 * VERTICAL_LABEL_PAD);

// (keySvg / wrapSvgLabel / measureLabel / LINE_HEIGHT are required at the
// TOP of the file, unusually — the mini's caption band is computed from
// LINE_HEIGHT at module scope, above where these imports would otherwise sit.)

// Shared per-mark detail substrate (data-mark template payload + speaker-note
// fallback), generalized from the pie. Radar reveals PER-AXIS — the mark is the
// axis (the spoke/label), so detail is authored as a sublist under each axis in
// the first series (one level deeper under a group for the `quadrant` variant).
// See mark-detail.js and engineering/decisions/2026-06-20-chart-detail-reveal-family.md.
const markDetail = require('../../shared/mark-detail');

// Shared string/list helpers for the SVG chart kernels (one home; the
// quadrant/radar copies were the duplication scan's biggest exact clone).
const {
  escAttr, stripTags, plainText, fmtNum, findOuterUL, splitTopLevelLI,
  spliceFirstList, readsHandBody,
} = require('../../shared/transform-utils');

// ── Source parsing ─────────────────────────────────────────────────────────

// One `axis <code>value</code>` leaf item. The trailing inline-code holds the
// value; anything before it is the axis label.
function readAxisItem(liInner) {
  // Split an optional nested detail sublist off the axis BEFORE reading the
  // trailing value pill — it's the per-axis present-mode popover payload, not
  // part of the axis label/value. (For `radar quadrant` this is the 4th list
  // level; for every other variant the 3rd — both free.) See mark-detail.js.
  const { lead, detail } = markDetail.splitDetail(liInner);
  // An axis written as one `{4}` record is claimed and read through the row schema (chart-rows.js `takeRecord`), the reader the
  // narrator uses; an old-form axis reads its trailing pill as it always did (phase 4 deletes that branch).
  // The one number reader every chart shares (lib/core/chart-values.js, Segno phase 2): `$4M` is four million here too, not NaN.
  const read = recordRow('radar', takeRecord('radar', lead.trim()));
  if (read) {
    const n = parseValue(stripTags(read.pills[0]));
    return { label: plainText(read.leadStripped), value: Number.isFinite(n) ? n : 0, raw: plainText(read.pills[0]), detail };
  }
  const settled = settleLead('radar', lead);
  let value = 0;
  // The value pill as the author wrote it (decoded), or null for an axis with no pill (it draws at 0).
  let raw = null;
  let text = settled;
  const m = /<code\b[^>]*>([^<]*)<\/code>\s*$/.exec(settled.trim());
  if (m) {
    const n = parseValue(stripTags(m[1]));
    value = Number.isFinite(n) ? n : 0;
    raw = plainText(m[1]);
    text = settled.trim().slice(0, m.index);
  }
  return { label: plainText(text), value, raw, detail };
}

// The axis item without its value as written: the shape `parseAxisItem` has always returned.
function parseAxisItem(liInner) {
  const { raw: _raw, ...item } = readAxisItem(liInner);
  return item;
}

// One series. For quadrant the nested list is groups → axes (3 levels); for
// every other variant it is axes directly (2 levels).
function readSeries(row, isQuadrant) {
  // A radar series has no single mark (its marks are its axes), so a `>` under the series name
  // is lifted out and never joins the name; lint `chart-row-quote-unread` says to put it under an
  // axis, where it is that axis's detail (parseAxisItem → splitDetail). A `radar quadrant`
  // group row is the same.
  const liInner = markDetail.takeRowDescription(row).item;
  const nested = findOuterUL(liInner);
  const name = plainText(nested ? liInner.slice(0, nested.start) : liInner);
  const points = [];
  if (nested) {
    const childLis = splitTopLevelLI(nested.inner);
    if (isQuadrant) {
      for (const groupRow of childLis) {
        const groupLi = markDetail.takeRowDescription(groupRow).item;
        const groupNested = findOuterUL(groupLi);
        const groupName = plainText(groupNested ? groupLi.slice(0, groupNested.start) : groupLi);
        if (!groupNested) continue;
        for (const axLi of splitTopLevelLI(groupNested.inner)) {
          const { label, value, raw, detail } = readAxisItem(axLi);
          if (label) points.push({ axis: label, group: groupName, value, raw, detail });
        }
      }
    } else {
      for (const axLi of childLis) {
        const { label, value, raw, detail } = readAxisItem(axLi);
        if (label) points.push({ axis: label, group: null, value, raw, detail });
      }
    }
  }
  return { name, points };
}

// One series without each point's value as written: the shape `parseSeries` has always returned.
function parseSeries(row, isQuadrant) {
  const { name, points } = readSeries(row, isQuadrant);
  return { name, points: points.map(({ raw: _raw, ...p }) => p) };
}

// Nested <ul> → { axes, series, groups }. Axis order and grouping come from
// the first series; later series are aligned to it by axis label (case-
// insensitive), falling back to position when a label doesn't match.
function parseRadar(ulInner, isQuadrant) {
  const raw = splitTopLevelLI(ulInner)
    .map(li => readSeries(li, isQuadrant))
    .filter(s => s.name && s.points.length > 0);
  if (raw.length === 0) return null;

  const axes = raw[0].points.map(p => ({ label: p.axis, group: p.group, detail: p.detail }));
  const series = raw.map(s => {
    const byLabel = new Map(s.points.map(p => [p.axis.toLowerCase(), p]));
    // Each spoke's point, matched as the values are: by axis label, else by position, else none (0).
    const points = axes.map((ax, i) => byLabel.get(ax.label.toLowerCase()) || s.points[i] || null);
    // `raws` keeps each value as written (null where the series has no point or no pill), so the
    // drawing can record it on its polygon (`rawIdent`) for the fluid viewer's reader.
    return { name: s.name, values: points.map(p => (p ? p.value : 0)), raws: points.map(p => (p ? p.raw : null)) };
  });

  const groups = [];
  for (const ax of axes) {
    if (ax.group && !groups.includes(ax.group)) groups.push(ax.group);
  }
  return { axes, series, groups };
}

// ── Scale resolution ───────────────────────────────────────────────────────

// Round up to a "nice" axis maximum: 1, 2, 2.5, 5 × 10^k. Keeps the ring
// tick labels readable instead of e.g. 87.3.
function niceCeil(v) {
  if (!(v > 0)) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = 10 ** exp;
  const n = v / base;
  let nice;
  if (n <= 1) nice = 1;
  else if (n <= 2) nice = 2;
  else if (n <= 2.5) nice = 2.5;
  else if (n <= 5) nice = 5;
  else nice = 10;
  return nice * base;
}

// The scale an author pins is the value AXIS, `[{Scale, 0..100}]` on its own line above the
// heading — the bracketed axis list quadrant, scatter and gantt read (Segno phase 2, row 27;
// engineering/decisions/2026-09-22-chart-axis-grammar.md). `explicit` is its range, or null,
// and the scale then derives from the data.
function resolveScale(model, explicit) {
  if (explicit) return explicit;
  let max = 0;
  for (const s of model.series) {
    for (const v of s.values) if (v > max) max = v;
  }
  return { min: 0, max: niceCeil(max) };
}

// ── Geometry primitives ────────────────────────────────────────────────────

// Axis i sits at i × (360° / n), measured clockwise from straight up — the
// same convention buildPieChart uses, so the two charts read alike.
function axisAngle(i, n) {
  return i * 2 * Math.PI / n;
}

function polar(radius, angle) {
  return {
    x: GEOM.cx + radius * Math.sin(angle),
    y: GEOM.cy - radius * Math.cos(angle),
  };
}

function valueRadius(value, scale) {
  const span = scale.max - scale.min || 1;
  const t = (value - scale.min) / span;
  return GEOM.R * Math.max(0, Math.min(1, t));
}

function fmtPt(p) {
  return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
}

// Polygon point string for one series' values across the axes.
function seriesPoints(values, axisCount, scale) {
  const pts = [];
  for (let i = 0; i < axisCount; i++) {
    pts.push(fmtPt(polar(valueRadius(values[i], scale), axisAngle(i, axisCount))));
  }
  return pts.join(' ');
}

// ── SVG fragment builders ──────────────────────────────────────────────────

// Concentric ring polygons + radial spokes. `aria-hidden` — the legend and
// axis labels carry the accessible content.
function gridSvg(axisCount) {
  let out = '<g class="radar-grid" aria-hidden="true">';
  for (let r = 1; r <= GEOM.rings; r++) {
    const frac = r / GEOM.rings;
    const pts = [];
    for (let i = 0; i < axisCount; i++) {
      pts.push(fmtPt(polar(GEOM.R * frac, axisAngle(i, axisCount))));
    }
    out += `<polygon class="radar-ring" data-ring="${r}" points="${pts.join(' ')}"/>`;
  }
  for (let i = 0; i < axisCount; i++) {
    const p = polar(GEOM.R, axisAngle(i, axisCount));
    out += `<line class="radar-spoke" x1="${GEOM.cx}" y1="${GEOM.cy}" x2="${p.x.toFixed(2)}" y2="${p.y.toFixed(2)}"/>`;
  }
  out += '</g>';
  return out;
}

// Axis labels around the rim. text-anchor / dominant-baseline are set per
// label from the axis angle so text never crosses the plot.
function axisLabelsSvg(axes, gap, padX, typeScale = 1, boxes = null) {
  const n = axes.length;
  const labelGap = gap == null ? GEOM.labelGap : gap;
  // How much room this label has before it would leave the padded box. The pad
  // is reserved space to the left of the diagram (and, in portrait, to the
  // right too), so a label anchored at x may run back as far as -padX.
  const pad = padX == null ? 0 : padX;
  // A sectored radar's axes name their sector (its index in first-appearance order, the order
  // `parseRadar` lists groups in), so the fluid viewer's reader can put each axis back under it.
  const groups = [];
  for (const ax of axes) if (ax.group && !groups.includes(ax.group)) groups.push(ax.group);
  let out = '<g class="radar-axes">';
  for (let i = 0; i < n; i++) {
    const a = axisAngle(i, n);
    const p = polar(GEOM.R + labelGap, a);
    const sin = Math.sin(a), cos = Math.cos(a);
    const anchor = sin > 0.34 ? 'start' : sin < -0.34 ? 'end' : 'middle';
    const baseline = cos > 0.34 ? 'auto' : cos < -0.34 ? 'hanging' : 'middle';
    // Width budget from the ACTUAL space on that side, not a constant: the left
    // rim gets the pad plus its own x, the right rim the distance to the
    // diagram's right edge, and a top/bottom label the smaller of the two
    // (it is centered, so it spends its budget symmetrically).
    const roomLeft = p.x + pad;
    const roomRight = DIAGRAM_W + pad - p.x;
    const width = Math.min(AXIS_LABEL_MAX_W * typeScale,
      anchor === 'end' ? roomLeft
        : anchor === 'start' ? roomRight
          : 2 * Math.min(roomLeft, roomRight));
    // Grow AWAY from the plot. Read the baseline correctly: `auto` puts the
    // glyphs ABOVE the anchor (used for the labels above the plot), so those
    // must stack UPWARD — 'bottom' pins y to the last line. `hanging` puts them
    // BELOW (the labels under the plot), so those stack downward. Getting this
    // backwards sent the top label's extra lines straight down into the outer
    // ring's tick number.
    const vAlign = baseline === 'auto' ? 'bottom' : baseline === 'hanging' ? 'baseline' : 'middle';
    const label = wrapSvgLabel(axes[i].label, {
      x: p.x, y: p.y, width, fontSize: fsAxis() * typeScale,
      anchor, vAlign, maxLines: AXIS_MAX_LINES,
      className: 'radar-axis-label',
      baseline,
      // `data-name` is the axis's name as written: the painted text may wrap or be cut short.
      attrs: ` data-mark="${i}" data-name="${escAttr(axes[i].label)}"${axes[i].group ? ` data-group="${groups.indexOf(axes[i].group)}"` : ''}`,
      emitFontSize: false,
    });
    // A caller that sets more labels on the rim (the sector names) reads where these landed.
    if (boxes) boxes.push({ left: label.left, right: label.right, top: label.top, bottom: label.bottom });
    out += label.svg;
  }
  out += '</g>';
  return out;
}

// Tick labels up the top spoke — one per ring.
function tickLabelsSvg(scale, typeScale = 1) {
  // THE TICKS PAINT LAST, OVER THE SERIES. A scale rung is the reference the
  // polygons are read AGAINST, so a polygon covering it costs the reader the
  // number that makes the shape mean something. SVG has no z-index: paint order
  // is document order, and every caller therefore appends this group at the end
  // of its body rather than next to the grid it belongs with.
  //
  // Measured before the move, with each glyph sampled against the pixels behind
  // it: the 2.5 / 5 / 7.5 rungs failed AA on all twelve themes, 2.60-4.36:1
  // against a 4.5 floor. The canvas-coloured halo on `.radar-tick` could not fix
  // that on its own and this is why — a translucent polygon painted afterwards
  // dims the halo and the glyph together.
  // The scale's ends, as numbers: the printed rungs are rounded (`fmtNum`), so the fluid viewer's
  // reader takes the range from here to redraw the same rings.
  let out = `<g class="radar-ticks" aria-hidden="true" data-min="${scale.min}" data-max="${scale.max}">`;
  for (let r = 1; r <= GEOM.rings; r++) {
    // On the chart form kernel's canvas a ring too close to its neighbor for an 11pt figure prints every other figure
    // (or the outer one alone), counted down from the outer ring, which always prints.
    if ((GEOM.rings - r) % tickEvery !== 0) continue;
    const frac = r / GEOM.rings;
    const val = scale.min + (scale.max - scale.min) * frac;
    const p = polar(GEOM.R * frac, 0);
    out += wrapSvgLabel(fmtNum(val), {
      x: p.x + 3 * typeScale, y: p.y, width: 40 * typeScale, fontSize: fsTick() * typeScale,
      anchor: 'start', vAlign: 'baseline', maxLines: 1,
      className: 'radar-tick', baseline: 'middle', emitFontSize: false,
    }).svg;
  }
  out += '</g>';
  return out;
}

// Vertex dots for one series.
function dotsSvg(values, axisCount, scale, seriesIdx, color) {
  let out = '';
  for (let i = 0; i < axisCount; i++) {
    const p = polar(valueRadius(values[i], scale), axisAngle(i, axisCount));
    out += `<circle class="radar-dot" data-series="${seriesIdx}"${markContract(color, 'hue')} style="--series-color:${color}" ` +
      `cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="2.6"/>`;
  }
  return out;
}

function figure(variant, model, inner, co = null) {
  // Optional per-AXIS detail: an inert <template> payload inside the figure
  // (read by the reveal layer via data-mark on the axis label) + a speaker-note
  // fallback after it. Indexed by axis order (== the data-mark on each
  // radar-axis-label). Empty when no axis carries a sublist — a plain radar
  // stays byte-identical. See mark-detail.js.
  const axes = co ? layer.mergeDetail(model.axes, co.res, escAttr) : model.axes;
  const detailWrap = markDetail.detailPayload(axes);
  const note = markDetail.detailNote(
    axes.map((ax) => ({ label: ax.label, valueRaw: '', detail: ax.detail })));
  return `<div class="radar-figure" data-variant="${variant}" ` +
    `data-axes="${model.axes.length}" data-series="${model.series.length}">${inner}${detailWrap}</div>${note}`;
}

function openSvg(extraClass, viewBox, label, titled = false) {
  // `aria-hidden` is right for a radar whose meaning is carried by the
  // surrounding prose — the shape is decoration over data stated elsewhere.
  //
  // It is WRONG for a small-multiples mini, whose series NAME used to be an
  // exposed `<figcaption>` sibling. Moving that caption inside an aria-hidden
  // svg took four option names out of the accessibility tree with nothing left
  // to read: the slide's only remaining text was its heading and chrome. So a
  // labeled mini is `role="img"` with an accessible name instead of hidden.
  // NOTE the aria-hidden default is what the NON-mini radars get — they are
  // built by composeFigure, not through here, so this function only ever runs
  // for a mini today. The branch is kept because the signature is the natural
  // place for it if another caller appears; it is not currently reachable.
  //
  // `titled`: the caller writes its own `<title>` + `<desc>` as the first
  // children, so the root is a named, described image with no `aria-label`
  // (an `aria-label` would win over the `<title>` and drop the description's
  // pairing). That is how a mini is built now.
  const name = label == null ? '' : String(label);
  const a11y = titled
    ? 'role="img"'
    : name
      ? `role="img" aria-label="${escAttr(name)}"`
      : 'role="img" aria-hidden="true"';
  return `<svg class="radar-svg${extraClass ? ` ${extraClass}` : ''}" ` +
    `viewBox="${viewBox || GEOM.viewBox}" ${a11y}>`;
}

// THE RADAR'S ACCESSIBLE DESCRIPTION, with the scores in it.
//
// The shared legend's `<desc>` is "Key — Meridian, Vantage, Helios": the series
// NAMES, which is all a key row carries. On a pie or a map the key rows hold the
// values too, so that desc is complete; on a radar the values live on the spokes,
// and the one thing a screen reader user most needed — how each series scored on
// each axis — was the one thing the description left out. Narration already reads
// every score (`narrateRadar`); this puts the same facts in the tree.
function seriesScores(model, s) {
  return model.axes.map((ax, i) => `${plainText(ax.label)} ${fmtNum(s.values[i])}`).join(', ');
}
function radarDesc(model) {
  const lines = model.series.map((s) => `${plainText(s.name)}: ${seriesScores(model, s)}`);
  // A sectored radar (`quadrant`) groups its axes; the groups are what it shades, so they are
  // named with their axes rather than flattened into one list.
  const axes = model.groups?.length
    ? `Sectors — ${model.groups.map((g) => `${plainText(g)}: ${model.axes.filter((ax) => ax.group === g).map((ax) => plainText(ax.label)).join(', ')}`).join('; ')}`
    : `Axes — ${model.axes.map((ax) => plainText(ax.label)).join(', ')}`;
  return lines.length ? `<desc>${escAttr(`${axes}. ${lines.join('; ')}`)}</desc>` : '';
}
// The series NAME a polygon draws, as its mark identity for the Present Guide:
// `narrateRadar` reads "Meridian: Performance, nine; …", so the polygon that
// label leads is the one the pointer lands on.
const seriesIdent = (name) => ` data-label="${escAttr(plainText(name))}"`;
// A series' values as the author wrote them, one per spoke in axis order (null where it has none),
// as JSON. The polygon's points hold only the rounded geometry, so this is how the fluid viewer's
// reader (lib/runtime/chart-readers/radar.js) gets the source back. A new attribute, not
// `data-value`: a polygon has no one value, and the Present Guide reads `data-value` as one.
const rawIdent = (s) => ` data-raw="${escAttr(JSON.stringify(s.raws))}"`;

// Compose the diagram (defs + body, in the 300×300 box) with the shared
// SVG-native key into ONE <svg>, then the figure — the radar analog of
// buildPieChart's tail. `entries` is the legend model ({name, color, kind?});
// radar keys carry NO value column. A muted reference entry (target / before /
// comparison band) gets a quiet chip so it still reads as the reference, not a
// series. The diagram is vertically centered by the builder's diagramDy.
// The slide's width over height (its `data-aspect` stamp), set by transformSection for one synchronous build, so the
// key picks its columns at the slide's real shape and not at both portrait shapes (callout-choose.js `stageAspects`).
let KEY_ASPECT;

/**
 * THE CHART FORM KERNEL'S radar (chart-form.js). The 300-unit diagram is drawn at type scale m = 1/k and the group is
 * scaled by k, so its rim labels and ticks print at their role sizes while the polygon takes whatever the cell leaves:
 * the label pads come out as fixed canvas units (64 a side, 16 above and below). The key is a kernel tile, under or
 * beside, stepping 13 to 11pt. A ring too close to its neighbor for its figure prints every other figure. A radar no
 * arrangement holds at the floor is laid out on the least larger box and scaled by the page (`data-chart-form="over"`).
 */
/**
 * THE SIDE PAD, MEASURED: `padAt(k)`, in canvas units, for a radar drawn at scale k. A rim label at the side reaches
 * past the diagram's edge by its width less the room between its anchor and that edge (which scales with k); the pad
 * is the furthest reach, so the polygon takes the rest of the width.
 */
function rimPad(model, labelGap) {
  const n = model.axes.length;
  const capW = AXIS_LABEL_MAX_W; // canvas units: the wrap width scales by m, the group by k = 1/m
  const reach = model.axes.map((ax, i) => {
    const sin = Math.sin(axisAngle(i, n));
    if (Math.abs(sin) <= 0.34) return null; // a top or bottom label is centered on its anchor
    const lw = Math.min(capW, wrapWords(plainText(ax.label), capW, fsAxis(), { weight: 600 }).widest) + 2;
    return { lw, edge: GEOM.cx - (GEOM.R + labelGap) * Math.abs(sin) };
  }).filter(Boolean);
  return (k) => Math.max(4, ...reach.map((r) => r.lw - k * r.edge));
}

/** The largest k whose diagram and side pads fit `w` (a bisection: the pad shrinks as k grows, the diagram grows). */
function widestK(padAt, w, kMax) {
  let lo = 0;
  let hi = kMax;
  for (let i = 0; i < 30; i++) {
    const k = (lo + hi) / 2;
    if (k * DIAGRAM_W + 2 * padAt(k) <= w) lo = k; else hi = k;
  }
  return lo;
}

/**
 * THE CHART FORM KERNEL'S small multiples: every mini in ONE drawing, in the column count that prints them largest.
 * Each mini is drawn like `radarForm`'s radar (type scale 1/k, scaled by k, so its rim labels print at their role),
 * with its name under it at the heading role. A grid no column count holds at the floor draws on the least larger box.
 */
function smallMultiplesForm(model, scale) {
  const { axes, series } = model;
  const n = axes.length;
  // An eyebrow line this grid added (scaleEyebrow) is 47 page px the dispatch's box did not count.
  const lead = model.scaleEyebrow ? ptU((47 * PHONE_PT) / PAGE_PX, 0) : 0;
  const box = { ...formBox(), h: formBox().h - lead };
  const gap = fsAxis();
  const PADY = 6;
  const MIN_K = 0.25;
  const capFs = roleU('heading', 9);
  const padAt = rimPad(model, GEOM.labelGap - 8);
  const capLines = (w) => Math.max(1, ...series.map((s) => Math.min(MINI_CAPTION_MAX_LINES, wrapWords(plainText(s.name), w, capFs, { weight: 600 }).lines.length)));
  const plan = (c, boxH) => {
    const cellW = (box.w - (c - 1) * gap) / c;
    const rows = Math.ceil(series.length / c);
    const band = capFs * 0.5 + capLines(cellW) * capFs * LINE_HEIGHT;
    const kW = widestK(padAt, cellW, 4);
    const kH = ((boxH - (rows - 1) * gap) / rows - 2 * PADY - band) / DIAGRAM_H;
    return { c, rows, cellW, band, k: Math.min(kW, kH) };
  };
  const cols = [1, 2, 3, 4].filter((c) => c <= series.length);
  let best = cols.map((c) => plan(c, box.h)).reduce((a, b) => (b.k > a.k ? b : a));
  let boxH = box.h;
  let over = false;
  // Over capacity: the least larger box that holds a mini at MIN_K.
  for (let f = 1.05; best.k < MIN_K && f <= 2; f += 0.05) {
    boxH = box.h * f;
    best = cols.map((c) => plan(c, boxH)).reduce((a, b) => (b.k > a.k ? b : a));
    over = true;
  }
  const { c, rows, cellW, band, k } = best;
  const m = 1 / k;
  const pad = padAt(k);
  const cellH = k * DIAGRAM_H + 2 * PADY + band;
  const r2 = (v) => Number(v.toFixed(2));
  const fsVars = `--chart-fs-category:${r2(fsAxis() * m)}px`;
  const parts = series.map((s, idx) => {
    const color = RADAR_PALETTE[idx % RADAR_PALETTE.length];
    const col = idx % c;
    const row = Math.floor(idx / c);
    // A short last row centers under the rows above it.
    const inRow = row === rows - 1 ? series.length - row * c : c;
    const x0 = (box.w - (inRow * cellW + (inRow - 1) * gap)) / 2 + col * (cellW + gap);
    const y0 = row * (cellH + gap);
    const dx = x0 + (cellW - k * DIAGRAM_W) / 2;
    const diagram = gridSvg(n) + axisLabelsSvg(axes, GEOM.labelGap - 8, pad * m, m) +
      `<g class="radar-plot"><polygon class="radar-poly" data-anima-role="region" data-series="${idx}"${markContract(color, 'layered')}${seriesIdent(s.name)} style="--series-color:${color}" ` +
      `points="${seriesPoints(s.values, n, scale)}"/>${dotsSvg(s.values, n, scale, idx, color)}</g>`;
    const name = wrapSvgLabel(s.name, {
      x: x0 + cellW / 2, y: y0 + PADY + k * DIAGRAM_H + capFs * 0.5, width: cellW, fontSize: capFs, anchor: 'middle',
      vAlign: 'hanging', maxLines: MINI_CAPTION_MAX_LINES, className: 'radar-mini-label', emitFontSize: false,
      attrs: ` style="--series-color:${textInk(color)}"`,
    }).svg;
    return `<g class="radar-mini" style="--series-color:${color}"><g transform="translate(${r2(dx)} ${r2(y0 + PADY)}) scale(${+k.toFixed(4)})" style="${fsVars}">${diagram}</g>${name}</g>`;
  }).join('');
  const h = rows * cellH + (rows - 1) * gap;
  const svg = `<svg data-chart-form="${over ? 'over' : 'fit'}" class="radar-svg radar-svg--multiples" viewBox="0 0 ${r2(box.w)} ${r2(h)}" role="img">` +
    `<title>Radar chart</title><desc>${escAttr(series.map((s) => `${plainText(s.name)}: ${seriesScores(model, s)}`).join('; '))}</desc>` +
    ariaHiddenMarks(parts) + '</svg>';
  return figure('small-multiples', model, svg);
}

function radarForm(variant, model, extraClass, defsInner, bodyFor, rows, co) {
  const PADY = VERTICAL_LABEL_PAD;
  const MIN_K = 0.45;
  const padAt = rimPad(model, GEOM.labelGap);
  const fitPlot = (w, h) => {
    const k = widestK(padAt, w, (h - 2 * PADY) / DIAGRAM_H);
    return k >= MIN_K ? { w: k * DIAGRAM_W + 2 * padAt(k), h: k * DIAGRAM_H + 2 * PADY } : null;
  };
  const keyed = chartForm.arrangeKeyed({ rows, plot: { fit: fitPlot } });
  if (!keyed) return null;
  const { layout, over } = keyed;
  const { plot } = layout;
  const fitted = fitPlot(plot.w, plot.h);
  const k = (fitted.h - 2 * PADY) / DIAGRAM_H;
  const PADX = padAt(k);
  const m = 1 / k;
  // The ring gap in canvas units, against the 1.6 lines a figure needs (tickScaleMax).
  const gapU = (GEOM.R / GEOM.rings) * k;
  const every = [1, 2, GEOM.rings].find((e) => gapU * e >= fsTick() * 1.6) ?? GEOM.rings;
  const r2 = (n) => Number(n.toFixed(2));
  const dx = plot.x + PADX + (plot.w - (k * DIAGRAM_W + 2 * PADX)) / 2;
  const dy = plot.y + PADY + (plot.h - (k * DIAGRAM_H + 2 * PADY)) / 2;
  let body;
  const prev = [tickEvery, formPad, rimRoom];
  tickEvery = every;
  formPad = PADX;
  rimRoom = { left: (plot.x - dx) / k, right: (plot.x + plot.w - dx) / k, top: (plot.y - dy) / k, bottom: (plot.y + plot.h - dy) / k };
  try { body = bodyFor('portrait', m); } finally { [tickEvery, formPad, rimRoom] = prev; }
  // The role sizes the stylesheet reads, in the scaled group's own units, so the text prints at its role.
  const fsVars = [['category', fsAxis()], ['tick', fsTick()], ['region', roleU('region', 9)]]
    .map(([role, v]) => `--chart-fs-${role}:${r2(v * m)}px`).join(';');
  const keyG = keyed.keySvg(r2);
  const none = co ? escAttr(layer.describe(co.res, (i) => plainText(model.axes[i].label), { kind: 'axis' })) : '';
  const svg = `<svg data-chart-form="${over ? 'over' : 'fit'}" class="radar-svg${extraClass ? ' ' + extraClass : ''}" ` +
    `viewBox="0 0 ${r2(layout.w)} ${r2(layout.h)}" role="img"><title>Radar chart</title>${layer.addToDesc(radarDesc(model), none)}` +
    `<defs>${defsInner}</defs>` +
    ariaHiddenMarks(`<g transform="translate(${r2(dx)} ${r2(dy)}) scale(${+k.toFixed(4)})" style="${fsVars}">${body}</g>${keyG}`) +
    '</svg>';
  return figure(variant, model, svg, co);
}

function composeFigure(variant, model, extraClass, defsInner, bodyFor, entries, orientation, paneView, callouts = null) {
  const rows = entries.map((e) => {
    const muted = e.kind === 'target' || e.kind === 'before' || e.kind === 'band';
    // A series swatch names its polygon's slot as `keyHue`, which the legend stamps as
    // `data-key-hue` (legend-svg-key.js swatchContract) so a chart finish repaints the key with the
    // polygons. Never `cat`/`data-hue`: that would pull in the a11y themes' key textures, which
    // radar's polygons do not take. A reference chip names no category and carries none.
    const slot = muted ? null : /--chart-cat-(\d+)-hue/.exec(e.color || '');
    return {
      ...(slot ? { keyHue: Number(slot[1]) } : {}),
      swatchFill: muted
        ? 'color-mix(in oklab, var(--muted-mark) 32%, var(--bg))'
        : `color-mix(in oklab, ${e.color} 82%, var(--chart-cat-base))`,
      swatchStroke: e.color,
      label: e.name,
    };
  });
  // Landscape reserves room to the LEFT of the diagram for rim labels (the key
  // rail only ever covered the right). The diagram box handed to the legend is
  // widened by that pad so the rail still starts clear of the labels, and the
  // diagram itself is translated into the pad. Portrait keeps using the
  // legend's own symmetric diagramPadX.
  //
  // `m` is the unit's TYPE SCALE: 1 on every slide (byte-identical), larger only in a pane. The
  // rim labels, ticks and sector names grow by it, and so do the pads reserved for them, while
  // the 300-unit diagram stays the same size in its own units — so a bigger `m` means larger
  // text and a smaller plot once the unit is fitted into the pane. The KEY grows only to keep
  // pace with the rim labels (its 13.5 units already print larger than their 11): scaling it by
  // `m` too widened the rail, and in a width-bound pane that cost the plot for no gain in the
  // text the radar is read by (measured, 65% pane: plot 160px -> 184px at the same 14px labels).
  // (keyScale, above.)
  //
  // In landscape the key's spine stands one divider gap past the diagram (svg-legend.js GAP_R ×
  // the key's type). A right rim label is anchored no further out than cx + R + labelGap and
  // grows rightward by `m`, so the room from that anchor to the spine grows by `m` too: the
  // rail moves right by what the key's own (slower) gap does not cover, and every right label
  // keeps the clearance a slide gives it, in proportion. Without it "Integration" ran into the
  // spine in a 50% pane (measured: 8px clear at 11.8px type, against 20px at 11.4px on a slide).
  const railShift = (m) => {
    const gap = FS_OF_HEIGHT * DIAGRAM_H * KEY_GAP_R;
    const room = DIAGRAM_W + gap - (GEOM.cx + GEOM.R + GEOM.labelGap);
    return room * (m - 1) + gap * (1 - keyScale(m));
  };
  const unit = (o, m, more = { w: 0, h: 0 }) => {
    const pad = o === 'portrait' ? 0 : LANDSCAPE_LABEL_PAD * m;
    const right = o === 'portrait' ? 0 : railShift(m);
    const vpad = +(VERTICAL_LABEL_PAD * m).toFixed(2);
    const key = keySvg({ aspects: layer.keyAspects({ paneView, orientation, aspect: KEY_ASPECT }), rows, diagramRight: DIAGRAM_W + pad + right + more.w, diagramHeight: DIAGRAM_H + more.h, hasValues: false, orientation: o, diagramPadX: PORTRAIT_LABEL_PAD * m, fontScale: keyScale(m) });
    // The vertical pad is part of the unit the pane fits, so it is counted in `viewH`.
    return { ...key, viewH: Math.ceil(key.viewH + vpad * 2), pad, vpad, o, m };
  };
  // AUTHORED CALLOUTS (callout-layer.js): a note names an AXIS by its name; the axis name is ringed and
  // marked, its words sit beside the radar or under it, whichever leaves the plot larger, and the series
  // key goes around that whole unit. A pane keeps its own fit and takes no callouts; a venue canvas (`ctx.textCanvas`, passed here as `paneView`) keeps them.
  const co = callouts && !callouts.ctx?.paneView ? resolveAxisCallouts(model, callouts, bodyFor('landscape', 1)) : null;
  // The chart form kernel runs only on a phone page, where no venue canvas is passed, so `paneView` here is a real pane.
  if (formBox() && !paneView && !co?.res.callouts.length) {
    const formed = radarForm(variant, model, extraClass, defsInner, bodyFor, rows, co);
    if (formed) return formed;
  }
  if (co?.res.callouts.length) {
    const view = { w: DIAGRAM_W, h: DIAGRAM_H };
    const plot = { x0: GEOM.cx - GEOM.R, x1: GEOM.cx + GEOM.R, y0: GEOM.cy - GEOM.R, y1: GEOM.cy + GEOM.R };
    const attempt = (at) => {
      const o = at.key === 'below' ? 'portrait' : 'landscape';
      const r = layer.place(co.res.callouts, { view, plot, side: at.callouts, keyed: true, avoid: co.avoid, laneMax: 150 });
      const key = unit(o, 1, { w: at.callouts === 'right' ? r.w - DIAGRAM_W : 0, h: r.h - DIAGRAM_H });
      return { ...r, key, w: key.viewW, h: key.viewH, o };
    };
    const won = layer.choose({ ctx: { ...callouts.ctx, paneView }, view, hasCallouts: true, hasKey: true, attempt });
    co.res.dropped = won.lost;
    co.res.callouts = won.kept;
    const u2 = won.key;
    const said = escAttr(layer.describe(co.res, (i) => plainText(model.axes[i].label), { kind: 'axis' }));
    const desc = radarDesc(model);
    const desc2 = layer.addToDesc(desc || u2.desc, said);
    const svg2 = `<svg class="radar-svg${extraClass ? ' ' + extraClass : ''}" ` +
      `viewBox="0 0 ${u2.viewW} ${u2.viewH}" role="img"><title>Radar chart</title>${desc2}` +
      `<defs>${defsInner}${u2.defs}</defs>` +
      ariaHiddenMarks(
        `<g transform="translate(0 ${u2.vpad})">`
        + `<g transform="translate(${(u2.diagramDx + u2.pad).toFixed(2)} ${u2.diagramDy})">${bodyFor(won.o, 1)}${won.svg}</g>`
        + `${u2.body}`
        + '</g>',
      ) + '</svg>';
    return figure(variant, model, svg2, co);
  }
  // In a PANE the radar lays out for the pane's box, scored by its RIM LABELS as well as its
  // key: they are the text a radar is read by, and they live in the diagram, so the
  // key-only score would grow the key and shrink them. `labelText` makes the score the
  // smaller of the two; `ceiling` stops the type at the size a radar SLIDE prints its rim
  // labels (past it, larger type only costs plot). Without a pane: `orientation` at scale 1.
  const { key: u } = fitKeyToPane(unit, {
    orientation, paneView, diagramHeight: DIAGRAM_H, labelText: fsAxis(), ceiling: slideAxisText(),
  });
  // Diagram AND key both shift down by the vertical pad, so the reserved band
  // is added around the whole unit rather than sliding the diagram off its key.
  // A pane's type scale rides the root as `--radar-type-scale` (rim and sector labels) and
  // `--radar-tick-scale` (the ticks, capped: tickScaleMax()), which radar.styles.css multiplies
  // into their font sizes — the sizes the kernel wrapped them to.
  const typeScale = u.m === 1 ? ''
    : ` style="--radar-type-scale:${+u.m.toFixed(3)};--radar-tick-scale:${+tickScale(u.m).toFixed(3)}"`;
  // Callouts that draw nothing (switched off, or none naming an axis) still say so in the description.
  const none = co ? escAttr(layer.describe(co.res, (i) => plainText(model.axes[i].label), { kind: 'axis' })) : '';
  const ox = u.diagramDx + u.pad, oy = u.vpad + u.diagramDy;
  let body;
  const prevRoom = rimRoom;
  rimRoom = {
    left: -ox, top: -oy,
    right: u.o === 'portrait' ? u.viewW - ox : Math.min(u.viewW - ox, DIAGRAM_W),
    bottom: u.o === 'portrait' ? Math.min(u.viewH - oy, DIAGRAM_H) : u.viewH - oy,
  };
  try { body = bodyFor(u.o, u.m); } finally { rimRoom = prevRoom; }
  const svg = `<svg class="radar-svg${extraClass ? ' ' + extraClass : ''}" ` +
    `viewBox="0 0 ${u.viewW} ${u.viewH}"${typeScale} role="img"><title>Radar chart</title>${layer.addToDesc(radarDesc(model) || u.desc, none)}` +
    `<defs>${defsInner}${u.defs}</defs>` +
    ariaHiddenMarks(
      `<g transform="translate(0 ${u.vpad})">`
      + `<g transform="translate(${(u.diagramDx + u.pad).toFixed(2)} ${u.diagramDy})">${body}</g>`
      + `${u.body}`
      + '</g>',
    ) + '</svg>';
  return figure(variant, model, svg, co);
}

/** Tie each callout to an axis by its name: the tip of its spoke is ringed and the marker sits beside it. A
 *  marker keeps clear of every printed word (the rim names are read back from the figure). */
function resolveAxisCallouts(model, callouts, bodyHtml) {
  const read = layer.fromSvg(bodyHtml, { fontSize: fsAxis() });
  const n = model.axes.length;
  const names = model.axes.map((ax) => plainText(ax.label));
  const res = layer.resolve(callouts.legends, {
    off: callouts.off,
    find: (target) => {
      const i = layer.matchName(target, names);
      if (i < 0) return null;
      const p = polar(GEOM.R, axisAngle(i, n));
      return { mark: i, box: { cx: p.x, cy: p.y, w: 4, h: 4, pin: 'beside' } };
    },
  });
  return { res, avoid: read.texts.map((b) => layer.pad(b, 1)) };
}

// One flat translucent fill per series. A series overlays the others, so the alpha is functional (you must see through
// it), and the solid --series-color stroke carries the hue at the edge. A paint server is the vehicle because the hue
// rides a var() an SVG attribute cannot read; it carries one color at one alpha. Unique ids per render avoid the SVG
// duplicate-id trap where the first def wins for every later chart. Siblings: piechart.transform.js wedges,
// quadrant.transform.js region rects.
//
// The "one Node process per deck" assumption the old comment rested on was false for the docs
// site, which renders many times per page — so a module-level counter made render() output
// depend on how many renders preceded it. The sequence is RENDER-scoped now
// (lib/core/render-ids.js); see that module for why determinism is load-bearing.
function areaGradient(color) {
  const id = `${renderIdPrefix()}radar-area-${nextRenderSeq('radar-area')}`;
  const def = `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" ` +
    `cx="${GEOM.cx}" cy="${GEOM.cy}" r="${GEOM.R}">` +
      // FLAT: one alpha over the whole polygon. A series overlays the others, so alpha is functional; a graded
      // alpha read as a fourth color where two polygons cross.
      `<stop offset="0%" style="stop-color:${color}" stop-opacity="0.16"/>` +
    `</radialGradient>`;
  return { id, def };
}

// ── Variant renderers ──────────────────────────────────────────────────────

// default + minimal: every series as its own polygon, overlaid. `minimal`
// drops the fills (CSS) — same DOM, the variant flag rides on .radar-figure.
function renderStandard(model, scale, isMinimal, orientation, paneView, callouts) {
  const { axes, series } = model;
  const n = axes.length;
  // Per-series area-fade gradients (default only; `minimal` keeps unfilled
  // curves, so no gradient and no inline fill that would override CSS).
  const grads = isMinimal
    ? null
    : series.map((_s, idx) => areaGradient(RADAR_PALETTE[idx % RADAR_PALETTE.length]));
  const defsInner = grads ? grads.map(g => g.def).join('') : '';
  let plot = '<g class="radar-plot">';
  series.forEach((s, idx) => {
    const color = RADAR_PALETTE[idx % RADAR_PALETTE.length];
    const fill = grads ? `; fill:url(#${grads[idx].id})` : '';
    plot += `<polygon class="radar-poly" data-anima-role="region" data-series="${idx}"${markContract(color, 'layered')}${seriesIdent(s.name)}${rawIdent(s)} style="--series-color:${color}${fill}" ` +
      `points="${seriesPoints(s.values, n, scale)}"/>`;
  });
  series.forEach((s, idx) => {
    const color = RADAR_PALETTE[idx % RADAR_PALETTE.length];
    plot += dotsSvg(s.values, n, scale, idx, color);
  });
  plot += '</g>';

  const bodyFor = (o, m) => gridSvg(n) + axisLabelsSvg(axes, null, labelPad(o) * m, m) + plot + tickLabelsSvg(scale, tickScale(m));
  const entries = series.map((s, i) => ({ name: s.name, color: RADAR_PALETTE[i % RADAR_PALETTE.length] }));
  return composeFigure(isMinimal ? 'minimal' : 'default', model, '', defsInner, bodyFor, entries, orientation, paneView, callouts);
}

// target: an actual series against a `Target`/`Goal` reference polygon. The
// per-axis gap is drawn as a segment along the spoke — data-dir under/over so
// CSS can tint shortfall vs surplus.
function renderTarget(model, scale, orientation, paneView, callouts) {
  const { axes, series } = model;
  const n = axes.length;
  let targetIdx = series.findIndex(s => /^(target|goal|plan)$/i.test(s.name.trim()));
  if (targetIdx < 0) targetIdx = series.length - 1;
  const actualIdx = targetIdx === 0 ? Math.min(1, series.length - 1) : 0;
  const actual = series[actualIdx];
  const target = series[targetIdx];
  const actualColor = RADAR_PALETTE[0];
  // The target polygon records its place in the source (`data-index`): which series came first is
  // otherwise only in the description, and the fluid viewer's reader needs it to write the list back.

  let gaps = '<g class="radar-gaps" aria-hidden="true">';
  for (let i = 0; i < n; i++) {
    const a = axisAngle(i, n);
    const pa = polar(valueRadius(actual.values[i], scale), a);
    const pt = polar(valueRadius(target.values[i], scale), a);
    const dir = actual.values[i] < target.values[i] ? 'under' : 'over';
    gaps += `<line class="radar-gap" data-dir="${dir}" ` +
      `x1="${pa.x.toFixed(2)}" y1="${pa.y.toFixed(2)}" x2="${pt.x.toFixed(2)}" y2="${pt.y.toFixed(2)}"/>`;
  }
  gaps += '</g>';

  const bodyFor = (o, m) => gridSvg(n) + axisLabelsSvg(axes, null, labelPad(o) * m, m) +
    `<polygon class="radar-poly radar-poly--target" data-anima-role="region"${seriesIdent(target.name)}${rawIdent(target)} data-index="${targetIdx}" points="${seriesPoints(target.values, n, scale)}"/>` +
    gaps +
    `<g class="radar-plot">` +
      `<polygon class="radar-poly" data-anima-role="region" data-series="0"${markContract(actualColor, 'layered')}${seriesIdent(actual.name)}${rawIdent(actual)} style="--series-color:${actualColor}" ` +
        `points="${seriesPoints(actual.values, n, scale)}"/>` +
      dotsSvg(actual.values, n, scale, 0, actualColor) +
    `</g>` + tickLabelsSvg(scale, tickScale(m));
  return composeFigure('target', model, '', '', bodyFor, [
    { name: actual.name, color: actualColor },
    { name: target.name, color: 'var(--muted-mark)', kind: 'target' },
  ], orientation, paneView, callouts);
}

// delta: exactly two series read as before → after. The before polygon is
// drawn muted; per-axis change segments (data-dir up/down/flat) ride the
// spokes so the movement is the read.
function renderDelta(model, scale, orientation, paneView, callouts) {
  const { axes, series } = model;
  const n = axes.length;
  const before = series[0];
  const after = series[1] || series[0];
  const afterColor = RADAR_PALETTE[0];

  let segs = '<g class="radar-deltas" aria-hidden="true">';
  for (let i = 0; i < n; i++) {
    const a = axisAngle(i, n);
    const pb = polar(valueRadius(before.values[i], scale), a);
    const pa = polar(valueRadius(after.values[i], scale), a);
    const dir = after.values[i] > before.values[i] ? 'up'
      : after.values[i] < before.values[i] ? 'down' : 'flat';
    segs += `<line class="radar-delta-seg" data-dir="${dir}" ` +
      `x1="${pb.x.toFixed(2)}" y1="${pb.y.toFixed(2)}" x2="${pa.x.toFixed(2)}" y2="${pa.y.toFixed(2)}"/>`;
  }
  segs += '</g>';

  const bodyFor = (o, m) => gridSvg(n) + axisLabelsSvg(axes, null, labelPad(o) * m, m) +
    `<polygon class="radar-poly radar-poly--before" data-anima-role="region"${seriesIdent(before.name)}${rawIdent(before)} points="${seriesPoints(before.values, n, scale)}"/>` +
    segs +
    `<g class="radar-plot">` +
      `<polygon class="radar-poly" data-anima-role="region" data-series="0"${markContract(afterColor, 'layered')}${seriesIdent(after.name)}${rawIdent(after)} style="--series-color:${afterColor}" ` +
        `points="${seriesPoints(after.values, n, scale)}"/>` +
      dotsSvg(after.values, n, scale, 0, afterColor) +
    `</g>` + tickLabelsSvg(scale, tickScale(m));
  return composeFigure('delta', model, '', '', bodyFor, [
    { name: before.name, color: 'var(--muted-mark)', kind: 'before' },
    { name: after.name, color: afterColor },
  ], orientation, paneView, callouts);
}

// benchmark: series[0] is the hero; the rest collapse into a min–max envelope
// band (an even-odd path of the max polygon minus the min polygon) so a wide
// comparison set reads as one shape, not a tangle of overlaid polygons.
function renderBenchmark(model, scale, orientation, paneView, callouts) {
  const { axes, series } = model;
  const n = axes.length;
  const hero = series[0];
  const pack = series.slice(1);
  const heroColor = RADAR_PALETTE[0];

  let band = '';
  if (pack.length > 0) {
    const maxPts = [], minPts = [];
    for (let i = 0; i < n; i++) {
      const vals = pack.map(s => s.values[i]);
      const a = axisAngle(i, n);
      maxPts.push(polar(valueRadius(Math.max.apply(null, vals), scale), a));
      minPts.push(polar(valueRadius(Math.min.apply(null, vals), scale), a));
    }
    const outer = 'M ' + maxPts.map(p => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' L ') + ' Z';
    const inner = 'M ' + minPts.slice().reverse()
      .map(p => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' L ') + ' Z';
    // The band draws only each spoke's extremes, so it records the series it stands for: each one's
    // name and its values as written, in source order (the fluid viewer's reader reads them back).
    const packed = escAttr(JSON.stringify(pack.map(s => ({ label: plainText(s.name), raw: s.raws }))));
    band = `<path class="radar-band" fill-rule="evenodd" data-pack="${packed}" d="${outer} ${inner}"/>`;
  }

  const bodyFor = (o, m) => gridSvg(n) + axisLabelsSvg(axes, null, labelPad(o) * m, m) +
    band +
    `<g class="radar-plot">` +
      `<polygon class="radar-poly radar-poly--hero" data-anima-role="region" data-series="0"${markContract(heroColor, 'layered')}${seriesIdent(hero.name)}${rawIdent(hero)} style="--series-color:${heroColor}" ` +
        `points="${seriesPoints(hero.values, n, scale)}"/>` +
      dotsSvg(hero.values, n, scale, 0, heroColor) +
    `</g>` + tickLabelsSvg(scale, tickScale(m));
  return composeFigure('benchmark', model, '', '', bodyFor, [
    { name: hero.name, color: heroColor, kind: 'hero' },
    { name: pack.length ? 'Comparison range' : hero.name, color: 'var(--muted-mark)', kind: 'band' },
  ], orientation, paneView, callouts);
}

// quadrant: axes grouped into named sectors. Tinted sector wedges sit behind
// the plot, a mean arc marks the hero series' average per group, and the
// group names label the rim. Falls back to the standard overlay when the
// source had no grouping (a 2-level list under a `radar quadrant` class).
function renderQuadrant(model, scale, isMinimal, orientation, hand, paneView, callouts) {
  const { axes, series, groups } = model;
  const n = axes.length;
  if (groups.length === 0) return renderStandard(model, scale, isMinimal, orientation, paneView);

  const half = Math.PI / n;
  const heroVals = series[0].values;

  let sectors = '<g class="radar-sectors" aria-hidden="true">';
  let arcs = '<g class="radar-sector-means" aria-hidden="true">';
  // The sector names scale with the rim labels in a pane (`m`, see composeFigure), so the rim
  // is drawn per type scale; the wedges and mean arcs are geometry and do not change.
  const rims = [];
  groups.forEach((g, gi) => {
    const idxs = [];
    for (let i = 0; i < n; i++) if (axes[i].group === g) idxs.push(i);
    if (idxs.length === 0) return;
    const color = RADAR_PALETTE[gi % RADAR_PALETTE.length];
    const startA = axisAngle(idxs[0], n) - half;
    const endA = axisAngle(idxs[idxs.length - 1], n) + half;
    const largeArc = (endA - startA) > Math.PI ? 1 : 0;
    const p1 = polar(GEOM.R, startA), p2 = polar(GEOM.R, endA);
    // The sector's NAME, for the Present Guide: `narrateRadarSectors` reads a sector a
    // sentence ("People, averaging three: Hiring, four; …"), and this wedge is where it is.
    sectors += `<path class="radar-sector" data-group="${gi}" data-label="${escAttr(plainText(g))}"${markContract(color, 'hue')} style="--series-color:${color}" ` +
      `d="M ${GEOM.cx} ${GEOM.cy} L ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} ` +
      `A ${GEOM.R} ${GEOM.R} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} Z"/>`;

    const mean = idxs.reduce((s, i) => s + heroVals[i], 0) / idxs.length;
    const mr = valueRadius(mean, scale);
    const m1 = polar(mr, startA), m2 = polar(mr, endA);
    arcs += `<path class="radar-sector-mean" data-group="${gi}" style="--series-color:${color}" ` +
      `d="M ${m1.x.toFixed(2)} ${m1.y.toFixed(2)} ` +
      `A ${mr.toFixed(2)} ${mr.toFixed(2)} 0 ${largeArc} 1 ${m2.x.toFixed(2)} ${m2.y.toFixed(2)}"/>`;

    const midA = (startA + endA) / 2;
    const sin = Math.sin(midA), cos = Math.cos(midA);
    const anchor = sin > 0.34 ? 'start' : sin < -0.34 ? 'end' : 'middle';
    const baseline = cos > 0.34 ? 'auto' : cos < -0.34 ? 'hanging' : 'middle';
    // Sector (group) names ride the rim like the axis labels, so they wrap the
    // same way — and their CSS uppercases + tracks them, so they need the wider
    // advance or a line would paint past the budget it was broken to.
    const at = (r, m, dy = 0) => {
      const lp = polar(r, midA);
      return wrapSvgLabel(g, {
        x: lp.x, y: lp.y + dy, width: AXIS_LABEL_MAX_W * m, fontSize: fsSector() * m,
        // uppercase + 0.04em tracked in CSS; per-string and per-face (#1672)
        advance: (s) => upperAdvance(s, { hand, tracking: 0.04 }),
        anchor,
        vAlign: baseline === 'auto' ? 'bottom' : baseline === 'hanging' ? 'baseline' : 'middle',
        maxLines: 2,
        className: 'radar-sector-label',
        baseline,
        attrs: ` data-group="${gi}" style="--series-color:${textInk(color)}"`,
        emitFontSize: false,
      });
    };
    // A sector of an odd number of axes has its middle ON an axis, so its name, 22 units further out on the same
    // angle, sat on that axis's label (RISK under "Resilience" in the gallery). A name that crowds an axis name or an
    // earlier sector name (closer than a quarter of its type) moves the least distance that clears them: away from the
    // center vertically, else out along its angle, and only within the room the drawing already has (`rimRoom`: the
    // plot rectangle on the chart form, else the canvas less the key's side). Its own first place always counts as
    // room. So a move never widens the drawing or runs off its canvas. Where no such
    // spot exists it stays where it was.
    rims.push((m, taken) => {
      const base = GEOM.R + GEOM.labelGap + 16;
      const gap = (fsSector() * m) / 4;
      // The wrap's box is billed short of what paints (role and tracking above; `upperAdvance` under-counts too, GO TO
      // MARKET by 9%). A name's box widens to its lines measured by `textWidth` at the painted size, on the side its
      // anchor grows toward, before any test below.
      const fs = fsSectorPaint() * m;
      const painted = (b) => {
        const w = Math.max(...b.lines.map((l) => textWidth(l.toUpperCase(), fs) + sectorTracking() * fs * l.length));
        const extra = Math.max(0, w - (b.right - b.left));
        const box = { svg: b.svg, top: b.top, bottom: b.bottom, left: b.left, right: b.right };
        if (anchor === 'end') box.left -= extra;
        else if (anchor === 'start') box.right += extra;
        else { box.left -= extra / 2; box.right += extra / 2; }
        return box;
      };
      const crowds = (b) => taken.some((a) => b.left < a.right + gap && b.right > a.left - gap && b.top < a.bottom + gap && b.bottom > a.top - gap);
      let label = painted(at(base, m));
      // The room is the plot rectangle or the canvas (`rimRoom`), never the axis boxes: those are wrap budgets and can
      // reach past the canvas. With no room known (the callout path), the name stays where it was.
      const room = rimRoom ? [rimRoom, label] : [label];
      const ink = {
        left: Math.min(...room.map((b) => b.left)), right: Math.max(...room.map((b) => b.right)),
        top: Math.min(...room.map((b) => b.top)), bottom: Math.max(...room.map((b) => b.bottom)),
      };
      const inside = (b) => b.left >= ink.left && b.right <= ink.right && b.top >= ink.top && b.bottom <= ink.bottom;
      const away = cos >= 0 ? -1 : 1; // upper half moves up, lower half down (SVG y grows downward)
      if (crowds(label)) {
        for (let step = 1; step <= 30; step++) {
          const next = [at(base, m, away * 2 * step), at(base + 2 * step, m)].map(painted).find((c) => inside(c) && !crowds(c));
          if (next) { label = next; break; }
        }
      }
      taken.push({ left: label.left, right: label.right, top: label.top, bottom: label.bottom });
      return label.svg;
    });
  });
  sectors += '</g>'; arcs += '</g>';
  // Each placed sector name joins the boxes the next one must clear.
  const rimFor = (m, axisBoxes) => `<g class="radar-sector-labels">${rims.map((r) => r(m, axisBoxes)).join('')}</g>`;


  let plot = '<g class="radar-plot">';
  series.forEach((s, idx) => {
    const color = RADAR_PALETTE[idx % RADAR_PALETTE.length];
    plot += `<polygon class="radar-poly" data-anima-role="region" data-series="${idx}"${markContract(color, 'layered')}${seriesIdent(s.name)}${rawIdent(s)} style="--series-color:${color}" ` +
      `points="${seriesPoints(s.values, n, scale)}"/>`;
  });
  series.forEach((s, idx) => {
    plot += dotsSvg(s.values, n, scale, idx, RADAR_PALETTE[idx % RADAR_PALETTE.length]);
  });
  plot += '</g>';

  const bodyFor = (o, m) => {
    const axisBoxes = [];
    const axisSvg = axisLabelsSvg(axes, GEOM.labelGap - 6, labelPad(o) * m, m, axisBoxes);
    return sectors + gridSvg(n) + arcs + axisSvg + rimFor(m, axisBoxes) + plot + tickLabelsSvg(scale, tickScale(m));
  };
  const entries = series.map((s, i) => ({ name: s.name, color: RADAR_PALETTE[i % RADAR_PALETTE.length] }));
  return composeFigure('quadrant', model, '', '', bodyFor, entries, orientation, paneView, callouts);
}

// small-multiples: one mini radar per series on a shared scale. The honest
// answer when there are more series than a single overlay can carry.
function renderSmallMultiples(model, scale) {
  const { axes, series } = model;
  const n = axes.length;
  // One band height for the whole chart, from the longest name (see
  // miniCaptionLines). Nothing in CSS needs to know it: the mini is sized
  // `width:100%; height:auto`, so the browser derives the height from this
  // viewBox and the band's share is always exactly right.
  const capLines = miniCaptionLines(series);
  const vbH = DIAGRAM_H + miniCaptionBand(capLines);
  const minis = series.map((s, idx) => {
    const color = RADAR_PALETTE[idx % RADAR_PALETTE.length];
    // WRAPPED, like every other chart root in the family. The mini keeps its
    // `role="img"` + `aria-label` (that is its accessible NAME), but everything
    // painted inside is marks — the axis names, the polygon, the dots, and a
    // caption that only repeats the label already on the root. Left exposed, a
    // reader heard the series name and then walked "Adoption", "Margin",
    // "NPS", "Velocity" and the name a second time, which is the verbosity the
    // family-wide pass removed everywhere else. Measured on the shipped radar
    // gallery: 5 of 15 roots still leaked, and these minis were four of them.
    // NAMED AND DESCRIBED, like every full-size chart: a `<title>` (the series)
    // and a `<desc>` with its scores, which the document pass wires to
    // `aria-labelledby` / `aria-describedby`. The bare `aria-label` it replaced
    // named the mini and said nothing about it — "Atlas, image", no scores.
    const svg = openSvg('radar-svg--mini', miniViewBox(vbH), null, true) +
      `<title>${escAttr(plainText(s.name))}</title><desc>${escAttr(seriesScores(model, s))}</desc>` +
      ariaHiddenMarks(
      gridSvg(n) + axisLabelsSvg(axes, GEOM.labelGap - 8, MINI_LABEL_PAD) +
      `<g class="radar-plot">` +
        `<polygon class="radar-poly" data-anima-role="region" data-series="0"${markContract(color, 'layered')}${seriesIdent(s.name)} style="--series-color:${color}" ` +
          `points="${seriesPoints(s.values, n, scale)}"/>` +
        dotsSvg(s.values, n, scale, 0, color) +
      `</g>` +
      // The series name, inside this mini's own viewBox. `hanging` puts y at the
      // band's top edge so a two-line name grows DOWNWARD into the band rather
      // than climbing back over the diagram.
      wrapSvgLabel(s.name, {
        x: DIAGRAM_W / 2,
        y: DIAGRAM_H + miniCaptionGap(),
        width: MINI_CAPTION_W,
        fontSize: miniCaptionFs(),
        anchor: 'middle',
        vAlign: 'hanging',
        maxLines: MINI_CAPTION_MAX_LINES,
        className: 'radar-mini-label',
        attrs: ` style="--series-color:${textInk(color)}"`,
      }).svg,
      ) +
      '</svg>';
    return `<figure class="radar-mini" style="--series-color:${color}">${svg}</figure>`;
  }).join('');
  return figure('small-multiples', model, `<div class="radar-multiples">${minis}</div>`);
}

// ── Variant resolution + dispatch ──────────────────────────────────────────

function pickVariant(tokens) {
  for (const mod of RADAR_MODIFIERS) {
    if (tokens.includes(mod)) return mod;
  }
  return 'default';
}

function buildRadar(model, variant, scale, isMinimal, orientation, hand = false, paneView, callouts = null) {
  switch (variant) {
    case 'target':           return renderTarget(model, scale, orientation, paneView, callouts);
    case 'delta':            return renderDelta(model, scale, orientation, paneView, callouts);
    case 'benchmark':        return renderBenchmark(model, scale, orientation, paneView, callouts);
    case 'quadrant':         return renderQuadrant(model, scale, isMinimal, orientation, hand, paneView, callouts);
    case 'small-multiples':  return formBox() && !paneView ? smallMultiplesForm(model, scale) : renderSmallMultiples(model, scale);
    default:                 return renderStandard(model, scale, isMinimal, orientation, paneView, callouts);
  }
}

/**
 * The value axis, lifted off the slide: `[{Scale, 0..100}]`. Read through `readAxisMember`, the
 * reader quadrant uses, so `0..100` means the same range on both. The ring ticks print the
 * scale, so the list is syntax, not a caption — it is never drawn. Returns null when the slide
 * names no axis. THE DECLARATION IS REQUIRED (radar.manifest.json `axisSet`), as in gantt.
 */
function readRadarAxis(html) {
  const decl = AXIS_CATALOG.radar;
  if (!decl) throw new Error('radar: no axisSet entry — run build-stage-catalog.');
  const lifted = liftBracketSpans(html, {
    below: decl.keyBelow !== false, bodyTags: decl.bodyTags, acceptAbove: axisAcceptor(decl, { maxParts: 3 }),
  });
  if (!lifted.above) return null;
  const m = readAxisMember(parseBracketList(lifted.above, { maxParts: 3 })?.[0]);
  return { html: lifted.html, name: plainText(m.name || ''), range: m.range };
}

// The variant that draws NO ring ticks. Every other renderer prints the scale on its rings,
// which is why the axis line can leave the slide; a small-multiples grid of mini radars
// prints none, so it states a pinned scale in the eyebrow instead (see scaleEyebrow).
const TICKLESS = new Set(['small-multiples']);

/**
 * The eyebrow a tickless radar shows for a pinned scale — `Scale · 0–10`, the line authors
 * wrote before the axis line replaced it, so the slide reads exactly as it did. Placed before
 * the heading, where the eyebrow sat; left out when the slide already has an eyebrow of its own.
 */
function scaleEyebrow(html, axis) {
  if (!axis?.range) return html;
  const h = html.search(/<h[1-6][\s>]/);
  if (h < 0 || /<p[^>]*>\s*<code[^>]*>[^<]*<\/code>\s*<\/p>/.test(html.slice(0, h))) return html;
  const text = `${axis.name || 'Scale'} · ${axis.range.min}–${axis.range.max}`;
  return `${html.slice(0, h)}<p><code>${escAttr(text)}</code></p>\n${html.slice(h)}`;
}

/**
 * The chart-family entrypoint (see the `kernel` block in radar.manifest.json).
 * Signature is the family's ratified one: (html, ctx) -> html | {html, cls} | null.
 */
function transformSection(html, ctx) {
  // A small-multiples grid and a pane lay out their own figures and take no callouts: the paragraph is left on
  // the slide as it always was, never lifted and lost (callout-layer.js `around` lifts only where the chart draws).
  const takes = !ctx.paneView && !ctx.classTokens.includes('small-multiples');
  return (takes ? layer.around : (h, _c, run) => run(h, null))(html, ctx, (h, lifted) => {
    const axis = readRadarAxis(h);
    const body = !axis ? h : TICKLESS.has(pickVariant(ctx.classTokens)) ? scaleEyebrow(axis.html, axis) : axis.html;
    const out = spliceFirstList(body, (ext) => {
      const variant = pickVariant(ctx.classTokens);
      const isMinimal = ctx.classTokens.includes('minimal');
      const model = parseRadar(ext.inner, variant === 'quadrant');
      if (!model) return null;
      // The scale line this grid added above the heading takes a line of the box the dispatch estimated without it.
      if (axis && body !== axis.html) model.scaleEyebrow = true;
      const scale = resolveScale(model, axis?.range || null);
      // `.radar-sector-label` is `--font-body`, re-pointed at the hand sans under
      // the finish, and its wrap + de-collision boxes are estimated at build time.
      // In a PANE (`ctx.paneView`) the unit lays out for the pane's box: composeFigure picks the
      // key's side and the type scale by what prints (svg-legend.js fitKeyToPane).
      // The slide's shape, for the key's column pick (composeFigure); held for this one synchronous build.
      KEY_ASPECT = ctx.aspect;
      try {
        return buildRadar(model, variant, scale, isMinimal, ctx.orientation,
          readsHandBody(ctx.classTokens), ctx.textCanvas || ctx.paneView, lifted ? { ...lifted, ctx } : null);
      } finally { KEY_ASPECT = undefined; }
    });
    // No chart drawn means nothing to be the axis OF — put the list back.
    return axis && out === body ? h : out;
  });
}

module.exports = {
  transformSection,
  RADAR_MODIFIERS,
  RADAR_PALETTE,
  GEOM,
  parseRadar,
  parseSeries,
  parseAxisItem,
  resolveScale,
  niceCeil,
  pickVariant,
  buildRadar,
  seriesPoints,
  valueRadius,
  axisAngle,
  polar,
  findOuterUL,
  splitTopLevelLI,
  readRadarAxis,
};
