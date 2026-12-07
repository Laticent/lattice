/**
 * bar chart kernel — the chart family's magnitude comparison.
 *
 * THE CLAIM: *these categories differ in magnitude.* Length from a zero
 * baseline is the most accurately decoded visual encoding there is (Cleveland &
 * McGill 1984, position on a common scale), which is why the bar is the most
 * used chart in a board deck and why the family's nearest neighbor is not a
 * substitute: `progress` is an HTML percentage fill with no value axis and no
 * grouping, so it cannot say "revenue by region" at all.
 *
 * FOUR FORMS, one authoring shape:
 *   default      vertical columns, categories along the bottom
 *   `row`        horizontal bars — the correct form whenever the category
 *                names are long, because a row label reads on one line in a
 *                gutter instead of wrapping into a 40-unit band
 *   `grouped`    side-by-side bars per category, from the nested series DSL
 *   `diverging`  signed values off a CENTERED zero rule (tornado / variance)
 *
 * Everything Cartesian — the viewBox, the plot box, the ticks, the grid, the
 * category labels, the canonical rectangular fill — comes from the shared
 * substrate (`chart-family/shared/cartesian.js`, HARD RULE #1). This file owns the
 * bars, where the value is printed, and the four decisions that make a bar
 * chart read like a board chart rather than a spreadsheet plot:
 *
 *   1. VALUE LABELS INSTEAD OF A VALUE AXIS, wherever the labels fit. A bar
 *      chart with a number on every bar does not need a gridded axis to read
 *      the same number off; carrying both spends a third of the plot on
 *      redundant chrome. See `wantsValueAxis`.
 *   2. BAR WIDTH ADAPTS TO n AND IS CAPPED. `bandScale`'s 0.28 default gives a
 *      3-bar chart 67-unit barn doors and a 10-bar chart a comb. See `padFor`
 *      and MAX_BAR / MAX_ROW_BAR.
 *   3. ONE SERIES IS ONE HUE. A single-series chart whose every bar is a
 *      different color encodes nothing with that color. The categorical
 *      rotation is reserved for `grouped`, where it encodes the series.
 *   4. NEGATIVES HANG FROM THE ZERO RULE, in every form. `niceTicks` includes
 *      zero by default, so the axis already admits them; the bar geometry is
 *      written from `min(v,0)` to `max(v,0)` rather than from the baseline up.
 *
 * Pure CommonJS string-in/string-out: no fs, no DOM, no color (HARD RULE #3).
 */

const cart = require('../../shared/cartesian');
const { signStep } = require('../../shared/diverging');
const markDetail = require('../../shared/mark-detail');
const { measureLabel, ADVANCE, LINE_HEIGHT } = require('../../shared/svg-label');
const { formActive, formBox } = require('../../shared/chart-form-state');
const chartForm = require('../../shared/chart-form');
const { textWidth, widestWord } = require('../../shared/text-measure');
const { roleU } = require('../../shared/chart-roles');
const { keySvg } = require('../../shared/legend-svg-key');
const layer = require('../../shared/callout-layer');
const { spliceFirstList, escAttr } = require('../../shared/transform-utils');
const { takeRecord, settleLead } = require('../../../../core/chart-rows.js');

// A row written as one `{…}` record is claimed and read through the row schema (chart-rows.js `takeRecord`), the reader the
// narrator uses; an old-form row reads its trailing pill as it always did (phase 4 deletes that branch). A detail bullet the
// reader leaves as markup shows its claimed record as the old form would.
const seriesReader = {
  readLead: (lead) => cart.readLeadValue(lead, takeRecord('bar', cart.flatLead(lead)), 'bar'),
  settle: (html) => settleLead('bar', html),
};

// ── Tunables, all in viewBox user units ───────────────────────────────────

// The widest a single bar may paint. Without a cap, a 2-category chart at any
// sane padding paints two barn doors: the eye reads AREA on a shape that wide
// and the length encoding — the entire reason to use a bar — stops being the
// thing you see.
// A bar too wide reads as AREA and the length encoding stops being what you
// see; a bar too narrow reads as a stick and its end is hard to place against
// its neighbor's. Both ends are relative to the plot, not absolute, because
// the portrait viewBox is 300 tall against landscape's 180: at a fixed 40 the
// same four-category chart that looks right in landscape paints 1:6 thermometer
// tubes in portrait. Tied to the plot's own depth, the cap lands at 40 in
// landscape and 64 in portrait, and the bars keep the same proportion in both.
const MAX_BAR_LO = 28;
const MAX_BAR_HI = 64;
const MAX_ROW_BAR_LO = 12;
const MAX_ROW_BAR_HI = 36;

/** The widest a column may paint, from the plot's depth. */
function maxBarFor(plot) {
  return Math.min(MAX_BAR_HI, Math.max(MAX_BAR_LO, plot.h * 0.28));
}

/** The thickest a row bar may paint, from the plot's depth. */
function maxRowBarFor(plot) {
  return Math.min(MAX_ROW_BAR_HI, Math.max(MAX_ROW_BAR_LO, plot.h * 0.13));
}

// A category label is CULLED or shortened when it will not fit its band, and on
// a bar chart that is data loss the reader cannot detect: "Global Transacti…"
// and "Global Transaction Services" are two different business units. The row
// form has no such limit — the name sits in a gutter and reads on one line —
// so the column form hands over to it rather than shorten a name. Measured on
// the real wrapper, so the trigger is "this label would actually be cut", not a
// character count guess.
const ROW_GUTTER_MIN = 56;
const ROW_GUTTER_MAX = 96;

// Gutters. `left` is the value-tick column and shrinks to a hairline when the
// chart labels its bars directly (no ticks to hold); `bottom` holds two lines
// of category label at FS.cat plus the 5-unit gap `buildCategoryLabels` uses.
const GUT_COL = { left: 30, right: 10, top: 13, bottom: 27 };
const GUT_COL_NOAXIS = { left: 8, right: 10, top: 13, bottom: 27 };
const GUT_ROW = { left: 72, right: 30, top: 8, bottom: 10 };

// The substrate's default. It was briefly 11 here, to clear an ascender that
// `buildCategoryLabels` did not actually leave room for — it passed
// `vAlign: 'top'`, which `wrapSvgLabel` does not know, so the value fell
// through to `baseline` and the glyphs straddled the line the bars stand on.
// That was fixed in the substrate (`vAlign: 'hanging'`) in the same commit that
// added this component, and the compensation then DOUBLE-counted: the second
// line of a two-line category label landed at y=180.2 in a 0 0 320 180 viewBox
// and the SVG clipped it. Keep this at the substrate default; `GUT_COL.bottom`
// is derived from it.
const CAT_GAP_X = 5;

/**
 * Inner padding as a fraction of the band step, chosen from n.
 *
 * `bandScale`'s 0.28 default is tuned for a mid-count categorical axis. At n=3
 * on a 280-unit plot it yields a 67-unit bar; at n=12 it yields 16 units with a
 * 6-unit gutter between them, which reads as a comb. The ladder below keeps the
 * GAP between roughly a third and a half of the bar at every count the chart
 * claims to support, and MAX_BAR takes over at the low end.
 */
function padFor(n) {
  if (n <= 2) return 0.55;
  if (n <= 4) return 0.42;
  if (n <= 6) return 0.34;
  if (n <= 9) return 0.28;
  return 0.24;
}

// ── Parse ─────────────────────────────────────────────────────────────────

/**
 * Parse the section's first list into the Cartesian series model.
 * Returns null when there is nothing to draw — the kernels' pass-through
 * signal, which leaves the section markup untouched.
 */
function parseBar(ulInner) {
  return cart.parseSeries(ulInner, seriesReader);
}

// ── Shape resolution ──────────────────────────────────────────────────────

/**
 * Which of the four forms this slide is, from the class tokens plus the shape
 * of the data itself.
 *
 * `grouped` is DERIVED, not merely declared: a nested series list can only be
 * drawn grouped, and a flat list cannot be. The token is accepted (and
 * documented) so an author can say what they meant, but it never overrides the
 * data — a `grouped` token on a flat list draws the single-series chart rather
 * than an empty one.
 */
function resolveShape(model, ctx) {
  const tokens = Array.isArray(ctx.classTokens) ? ctx.classTokens : [];
  const shape = {
    grouped: !model.flat && model.series.length > 1,
    diverging: tokens.includes('diverging'),
    row: tokens.includes('row'),
    autoRow: false,
  };
  shape.axis = wantsValueAxis(model, shape, ctx);
  if (!shape.row && wouldShortenALabel(model, shape, ctx)) {
    shape.row = true;
    shape.autoRow = true;
    shape.axis = false;
  }
  return shape;
}

/**
 * Would the COLUMN form have to shorten a category name?
 *
 * The trigger is deliberately "a name would be LOST", not "a name is long".
 * Rotating a chart because a label is tight would make the whole composition
 * flip on a one-word edit, with no visible cause — a real objection, and the
 * reason `roadmap`'s auto-switch keys on the deck orientation stamp (a stable,
 * author-visible fact) rather than on content. What makes this case different
 * is what the alternative costs: the column form does not merely crowd a long
 * name, it ELLIPSIZES it, and a shortened business-unit name is wrong data
 * rather than tight typography. Rotating is visible and self-explaining; a
 * silently truncated name is not. So the switch fires only where the choice is
 * "rotate or lose the name", and `row` can always be asked for outright.
 */
function wouldShortenALabel(model, shape, ctx) {
  const view = cart.viewFor(ctx.orientation, ctx.paneView, ctx.textScale, ctx.textCanvas);
  const plot = cart.plotBox({ view, gutter: colGutter(model, shape, view, shape.axis) });
  const n = model.groups.length;
  const band = cart.bandScale(n, [plot.x0, plot.x1], { padInner: padFor(n), padOuter: 0.14 });
  const width = catLabelWidth(band.step);
  return model.groups.some((g) => {
    if (!g.label) return false;
    const m = measureLabel(g.label, { width, fontSize: cart.FS.cat, maxLines: 2 });
    // On the chart form kernel a name broken mid-word is lost too: the row form names it whole.
    return m.lines.some((l) => l.endsWith('\u2026')) || (formActive() && (m.split || m.truncated));
  });
}

/**
 * Does this chart carry a value axis, or does it label its bars directly?
 *
 * Direct labeling wins whenever it fits — the family's standing rule
 * (design/skills/chart-component.md) — and it is worth more on a bar than
 * anywhere else, because a bar's value is one short number that sits naturally
 * at the end of the bar. Carrying BOTH spends a tenth of the plot on a tick
 * column and four gridlines so a reader can re-derive a number already printed
 * two units away. So the axis is not the default that direct labels replace; it
 * is the FALLBACK for when the labels will not fit.
 *
 * "Will not fit" is MEASURED rather than guessed at a mark count. An earlier cut
 * used "more than eight marks", which called a ten-column single series
 * unlabelable — each of those labels has its own 28-unit band and fits with room
 * to spare — while passing a 3x3 grouped chart whose bars are 10 units apart.
 * The quantity that actually decides it is the room ONE label has: a whole band
 * when there is one series per category, and just its own bar's slot when the
 * bars are grouped.
 *
 * A ROW chart always labels directly: its values print into the right gutter,
 * which is sized to hold the longest of them, so there is no crowding to fall
 * back from.
 */
function wantsValueAxis(model, shape, ctx) {
  if (shape.row) return false;
  const view = cart.viewFor(ctx.orientation, ctx.paneView, ctx.textScale, ctx.textCanvas);
  const plot = cart.plotBox({ view, gutter: colGutter(model, shape, view, false) });
  const n = model.groups.length;
  const band = cart.bandScale(n, [plot.x0, plot.x1], { padInner: padFor(n), padOuter: 0.14 });
  const nS = shape.grouped ? model.series.length : 1;
  const groupW = Math.min(band.width, maxBarFor(plot) * nS);
  const inner = cart.bandScale(nS, [0, groupW], { padInner: nS > 1 ? 0.14 : 0, padOuter: 0 });
  const room = nS > 1 ? inner.step : band.step * 0.98;
  return marksOf(model).some((m) => estWidth(m.raw) > room);
}

/** The painted width of a short value label, user units — the same conservative
 *  per-character advance the shared line-breaker budgets with. */
function estWidth(text) {
  if (formActive()) return textWidth(String(text == null ? '' : text), cart.FS.value, { weight: 700 });
  return String(text == null ? '' : text).length * cart.FS.value * ADVANCE;
}

/**
 * The column form's gutters. On the CHART FORM KERNEL (chart-form.js) each is as big as the text it holds MEASURES at
 * its role size: the tick column its widest tick, the category band its names' lines at the band's width (a second
 * row when one-line names would touch), the headroom one value label. Elsewhere, the fixed gutters.
 */
function colGutter(model, shape, view, axis) {
  if (!formActive()) return axis ? GUT_COL : GUT_COL_NOAXIS;
  const { ticks, step } = domainFor(model, shape, axis);
  const left = axis ? cart.tickGutter({ ticks, step, affix: model.affix, gap: 4 }) : GUT_COL_NOAXIS.left;
  const right = GUT_COL.right;
  const n = model.groups.length;
  const band = cart.bandScale(n, [left, view.w - right], { padInner: padFor(n), padOuter: 0.14 });
  const width = catLabelWidth(band.step);
  const fs = cart.FS.cat;
  const laid = model.groups.map((g) => (g.label ? measureLabel(g.label, { width, fontSize: fs, maxLines: 2 }) : null));
  let lines = Math.max(1, ...laid.map((m) => (m ? m.lines.length : 1)));
  // One-line names wider than their pitch stagger onto a second row (cartesian.js `buildCategoryLabels`).
  if (lines === 1 && laid.some((m) => m && textWidth(m.lines[0], fs) > band.step - 1)) lines = 2;
  return { left, right, top: cart.FS.value * 1.4 + 2, bottom: CAT_GAP_X + lines * fs * LINE_HEIGHT + 2 };
}

/**
 * The row form's name column on the kernel: the narrowest that sets every name on at most two lines of whole words,
 * up to 45% of the canvas; three lines past that.
 */
function rowGutterForm(model, view) {
  const fs = cart.FS.cat;
  const names = model.groups.map((g) => g.label).filter(Boolean);
  if (!names.length) return ROW_GUTTER_MIN;
  // The lines a row's PITCH holds (cartesian.js `buildCategoryLabels` reads the same): a short canvas with many
  // rows sets each name on one line, so the column widens to hold it instead of cutting it.
  const n = model.groups.length;
  const plotH = view.h - GUT_ROW.top - GUT_ROW.bottom;
  const pitch = cart.bandScale(n, [0, plotH], { padInner: padFor(n), padOuter: 0.1 }).step;
  const room = Math.max(1, Math.floor((pitch * 0.92) / (fs * LINE_HEIGHT)));
  // A WORD WIDER THAN THE COLUMN does not fit, whatever the line budget says: that budget bills capitals at the flat
  // ladder advance, so `AMER` (34 units measured) read as whole in a 27-unit column and painted past the canvas edge.
  // The measured pass runs first; a word too wide for every column the caps allow (a 28-letter compound) takes the
  // old rule, so it is never broken into a narrower column than before.
  const fitsAt = (w, lines, measured) => names.every((t) => {
    if (measured && widestWord(t, fs) > w - 5) return false;
    const m = measureLabel(t, { width: w - 5, fontSize: fs, maxLines: lines });
    return !m.truncated && !m.split;
  });
  for (const measured of [true, false]) {
    for (const [lines, share] of [[2, 0.45], [3, 0.45], [1, 0.6], [2, 0.6]]) {
      if (lines > room) continue;
      for (let w = 24; w <= view.w * share; w += 2) if (fitsAt(w, lines, measured)) return w;
    }
  }
  return view.w * 0.45;
}

// ── Build ─────────────────────────────────────────────────────────────────

function buildBar(model, ctx = {}) {
  const orientation = ctx.orientation;
  const shape = resolveShape(model, ctx);
  let view = cart.viewFor(orientation, ctx.paneView, ctx.textScale, ctx.textCanvas);
  // ON THE CHART FORM KERNEL (chart-form.js) a grouped chart's key is a tile: under the plot or beside it, in one to
  // three columns, whichever leaves the plot largest; the plot is drawn in what is left. Authored notes keep their
  // own placement (callout-layer.js) for now.
  let form = null;
  // When no arrangement holds the key, the old key draws on the old view, which the kernel did not place: it must
  // not claim `data-chart-form="fit"`, or the phone pass (chart-phone.js) skips the shrink and over-capacity steps
  // that would have scaled it whole instead of cutting a long series name mid-word.
  let formMiss = false;
  if (formActive() && shape.grouped && !ctx.callouts) {
    const fs = roleU('key', 9);
    const rows = (shape.diverging ? signedKeyRows(model).map((r) => r.label) : model.series).map((label, i) => ({ label, i }));
    const at = (box) => chartForm.arrange({
      box, gap: fs, plot: { minW: 120, minH: 90 },
      tiles: [{ id: 'key', ...chartForm.swatchKeyTile(rows, fs) }],
    });
    const box = formBox();
    let layout = at(box);
    // OVER CAPACITY, as chart-form.js `arrangeKeyed`: a taller box, then a wider and taller one (a series name wider
    // than the box at the key's size), up to 2.5 times, and the page scales the drawing (`data-chart-form="over"`).
    let over = false;
    for (let k = 1.05; !layout && k <= 2.5 + 1e-9; k += 0.05) { layout = at({ w: box.w, h: box.h * k }); over = !!layout; }
    for (let k = 1.05; !layout && k <= 2.5 + 1e-9; k += 0.05) { layout = at({ w: box.w * k, h: box.h * k }); over = !!layout; }
    if (layout) {
      form = { layout, fs, over };
      view = { w: layout.plot.w, h: layout.plot.h };
    } else formMiss = true;
  }
  const args = { view, axis: shape.axis, orientation, ctx: form ? { ...ctx, form } : formMiss ? { ...ctx, formMiss } : ctx };
  return shape.row ? buildRows(model, shape, args) : buildColumns(model, shape, args);
}

/**
 * The value domain, its ticks, and the scale onto the value axis.
 *
 * WITHOUT AN AXIS the domain is the DATA's own extent, not a nice-numbered one.
 * There are no ticks to land on round numbers, and rounding 4.4 up to 6 would
 * spend a quarter of the plot on headroom nobody can read a value off — the
 * tallest bar should reach the top of the plot it is drawn in.
 *
 * WITH an axis, `bestTicks` picks the tick target rather than pinning it at the
 * family default of 4: `niceTicks` snaps the STEP to the 1/2/2.5/5 ladder and
 * then widens the domain to whole steps, so a fixed target routinely lands a
 * 4.4 series on a 0-6 axis. Trying a few targets and keeping the one that wastes
 * the least headroom costs nothing and stays inside the substrate's generator.
 */
function domainFor(model, shape, axis) {
  let lo = Math.min(0, model.min);
  let hi = Math.max(0, model.max);
  if (shape.diverging) {
    // A diverging chart's claim is "how far off zero, and which way" — so zero
    // sits at the CENTER of the plot and both sides share one scale. An
    // asymmetric domain would put zero off-center and make a -3 look longer
    // than a +3.
    const m = Math.max(Math.abs(lo), Math.abs(hi)) || 1;
    lo = -m; hi = m;
  }
  if (!axis) {
    if (lo === hi) hi = lo + 1;
    return { min: lo, max: hi, step: 1, ticks: [0] };
  }
  return bestTicks(lo, hi);
}

/**
 * The nicest axis for [lo, hi]: fewest wasted units, 3-5 gridlines, and every
 * tick printable.
 *
 * The printability check is not belt-and-braces. `niceTicks` will happily
 * choose a 2.5 step off its 1/2/2.5/5 ladder, and the shared formatter decides
 * its decimals from the step — any step of 1 or more prints whole numbers — so
 * a 0/2.5/5 axis paints "0 · 3 · 5". Rendered, the gridline at 2.5 is labeled
 * 3. So a candidate is kept only when re-reading each printed tick gives the
 * number back; otherwise the next target is tried.
 */
function bestTicks(lo, hi) {
  let best = null;
  for (const target of [4, 3, 5, 2]) {
    const t = cart.niceTicks(lo, hi, { target, includeZero: true });
    if (t.ticks.length < 3 || t.ticks.length > 5) continue;
    if (!ticksPrintTruthfully(t)) continue;
    const span = t.max - t.min;
    const waste = span > 0 ? ((t.max - hi) + (lo - t.min)) / span : 1;
    if (!best || waste < best.waste - 1e-9) best = { t, waste };
  }
  return best ? best.t : cart.niceTicks(lo, hi, { target: 4, includeZero: true });
}

/** Does every tick survive a round trip through the shared axis formatter? */
function ticksPrintTruthfully({ ticks, step }) {
  const fmt = cart.axisFormatter({ ticks, step });
  return ticks.every((v) => {
    const back = cart.parseValue(fmt(v));
    return Number.isFinite(back) && Math.abs(back - v) <= Math.abs(step) * 0.001;
  });
}

/**
 * Room to reserve INSIDE the plot for a value label that would otherwise be
 * printed outside it.
 *
 * A directly-labeled bar prints its number just past the bar's far end. For a
 * positive bar that end is the top (column) or the right (row), and the gutter
 * there already holds the label. For a NEGATIVE bar the far end is the bottom
 * or the left — where the category labels live — so at full reach the value
 * landed on top of the category name ("-2.9" printed through "FX exposure").
 *
 * The fix is in the RANGE, not the domain: the scale maps onto a slightly
 * inset plot rather than onto a padded domain, so zero stays exactly where the
 * zero rule is drawn and the bars keep their proportions to each other.
 */
function valueRoom(model, axis, horizontal) {
  if (axis) return 0;
  const negs = marksOf(model).filter((m) => m.num < 0);
  if (!negs.length) return 0;
  if (!horizontal) return cart.FS.value * 1.5;
  const widest = negs.reduce((w, m) => Math.max(w, String(m.raw || '').length), 0);
  return widest * cart.FS.value * 0.6 + 4;
}

/** Every categorical slot this chart paints, so `buildFillDefs` mints one gradient each. A diverging chart paints
 *  no category: its two signs are steps of the theme's diverging ramp (shared/diverging.js `signStep`), so it mints none. */
function slotsFor(model, shape) {
  if (shape.diverging) return [];
  if (shape.grouped) return model.series.map((_, i) => (i % 6) + 1);
  return [1];
}

/**
 * Which categorical slot a mark takes: the series when grouped, slot 1 otherwise. A diverging chart's marks take
 * no slot (shared/diverging.js `signStep`).
 */
function slotOf(shape, { seriesIndex = 0 } = {}) {
  if (shape.grouped) return (seriesIndex % 6) + 1;
  return 1;
}

/*
 * THE SIGN, on a diverging chart: the step of the theme's diverging ramp a bar paints (shared/diverging.js
 * `signStep`). Below zero is `--div-2`, at or above it `--div-8`: one step in from each end of the ramp, where the
 * theme builds `--div-1` in its first category's hue and `--div-9` in the category farthest from it
 * (lib/theme/chart-solids.js `divergingEnds`), so the two signs are the pair the theme separates hardest. The ramp's
 * low end is the negative one, as an axis reads. Not the extreme step: a bar is a large mark, and step 2 and 8 are
 * deep enough to stand off the page while leaving the ends for a heatmap's or a map's largest values.
 */

/**
 * The width one category label may occupy, from the band step.
 *
 * The substrate states the rule: passing the band width EXACTLY means two
 * labels that each paint their full budget overlap by `MIN_LABEL_GAP` and the
 * widest ones cull. Measured at twenty categories, `step * 0.98` painted
 * fifteen of twenty names; this formula painted all twenty.
 */
function catLabelWidth(step) {
  return step * Math.min(0.99, 1 - 2 / step);
}

/** One data point, flattened out of the group model into what the geometry needs. */
function marksOf(model) {
  const out = [];
  model.groups.forEach((g, gi) => {
    // A group with NO nested points draws its own lead value — whether or not
    // the model as a whole is flat. Branching on the model-wide `flat` flag
    // meant that in a MIXED list (an author converts one group to multi-series
    // and leaves another alone, which `parseSeries` calls the commonest
    // authoring edit there is) the flat group emitted no bar at all, while its
    // value still set the domain. The chart squashed into its bottom eighth for
    // a number that appeared nowhere on it.
    if (!g.points.length) {
      if (Number.isFinite(g.num)) out.push({ gi, si: 0, label: g.label, raw: g.raw, num: g.num });
      return;
    }
    model.series.forEach((name, si) => {
      const p = g.points.find((q) => q.series === name);
      if (p) out.push({ gi, si, label: g.label, series: name, raw: p.raw, num: p.num });
    });
  });
  return out.filter((m) => Number.isFinite(m.num));
}

/**
 * The reference line every bar is read against.
 *
 * `buildAxisRule` is deliberately NOT used. It draws at the plot EDGE, and on a
 * bar chart the line that matters is ZERO — which is the edge only while every
 * value is positive. A signed series drawn with both got a floating zero rule
 * AND a meaningless rule under the negative bars, reading as two baselines.
 * `buildGrid` already emits zero as its own emphasized `cart-zero` class, so
 * one call covers both cases: the ticks when there is an axis, zero alone when
 * there is not.
 */
function referenceLines({ plot, ticks, scale, axis, which }) {
  return cart.buildGrid({ plot, ticks: axis ? ticks : [0], scale, axis: which });
}

/** Whether category i drew any bar: the `markFor` predicate for its linked labels. */
function drewBar(model) {
  const drawn = new Set(marksOf(model).map((m) => m.gi));
  return (i) => drawn.has(i);
}

// ── Columns (default + grouped + diverging) ───────────────────────────────

function buildColumns(model, shape, { view, axis, orientation, ctx }) {
  const plot = cart.plotBox({ view, gutter: colGutter(model, shape, view, axis) });
  const { min, max, step, ticks } = domainFor(model, shape, axis);
  const room = valueRoom(model, axis, false);
  const y = cart.linearScale([min, max], [plot.y1 - room, plot.y0]);
  const n = model.groups.length;
  const band = cart.bandScale(n, [plot.x0, plot.x1], { padInner: padFor(n), padOuter: 0.14 });

  const chrome = [referenceLines({ plot, ticks, scale: y, axis, which: 'y' })];
  if (axis) {
    chrome.push(cart.buildValueTicks({ plot, ticks, scale: y, step, affix: model.affix, axis: 'y' }));
  }
  chrome.push(cart.buildCategoryLabels({
    plot, labels: model.groups.map((g) => g.label), center: (i) => band.center(i),
    width: catLabelWidth(band.step), maxLines: 2, axis: 'x', gap: CAT_GAP_X,
    // Mark i IS category i here (every series' rect in band i carries `data-mark="i"`), so the
    // name recedes with its bar under the chart hover and the Present Guide — when band i drew a
    // bar at all (a non-numeric value draws none).
    markFor: drewBar(model),
  }));

  // Inner band: one slot per SERIES inside each category band, so grouped bars
  // sit side by side. A single series collapses to one slot of the full width.
  const nS = shape.grouped ? model.series.length : 1;
  const groupW = Math.min(band.width, maxBarFor(plot) * nS);
  const inner = cart.bandScale(nS, [0, groupW], { padInner: nS > 1 ? 0.14 : 0, padOuter: 0 });

  const bars = [];
  const values = [];
  const valueBoxes = [];
  for (const m of marksOf(model)) {
    const x0 = band.center(m.gi) - groupW / 2 + inner.start(m.si);
    const w = inner.width;
    const top = y(Math.max(m.num, 0));
    const bot = y(Math.min(m.num, 0));
    bars.push({ m, x: x0, y: top, w, h: Math.max(0, bot - top) });
    if (!axis && m.raw) {
      const above = m.num >= 0;
      values.push(cart.buildValueLabel(m.raw, {
        x: x0 + w / 2,
        y: above ? top - 2.5 : bot + 2,
        anchor: 'middle',
        // 'bottom' grows the block UPWARD off the bar top; 'hanging' puts y at
        // the block's TOP edge so a label under a negative bar clears it. The
        // substrate has no 'top' — passing one silently means 'baseline', which
        // printed every negative value inside its own bar.
        vAlign: above ? 'bottom' : 'hanging',
        // The BAND, not the bar. `wantsValueAxis` decides these labels fit by
      // measuring against the band step; painting them at the bar width meant a
      // figure that passed the fit test was then ellipsized — `$1,234,567,890`
      // printed as `$1,234,…`, a well-formed and wrong number beside a correct
      // bar. Measure and paint against the same box.
      width: Math.max(band.step, 30),
      // The value recedes with its bar (see `markFor` above).
      extra: ` data-mark-for="${m.gi}"`,
      }));
      valueBoxes.push(layer.textBox({ x: x0 + w / 2, y: above ? top - 2.5 : bot + 2, text: m.raw, fontSize: cart.FS.value, anchor: 'middle', vAlign: above ? 'bottom' : 'hanging' }));
    }
  }

  return assemble({ model, shape, view, plot, chrome, bars, values, valueBoxes, orientation, ctx });
}

// ── Rows ──────────────────────────────────────────────────────────────────

/**
 * The left gutter a row chart needs: enough for the longest category name on
 * two lines, clamped. Fixed at 72 the stress deck still shortened "Global
 * Transaction Services"; unclamped, one long name would eat the plot the bars
 * are drawn in.
 */
function rowGutterFor(model) {
  let need = ROW_GUTTER_MIN;
  for (const g of model.groups) {
    if (!g.label) continue;
    for (let w = ROW_GUTTER_MIN; w <= ROW_GUTTER_MAX; w += 4) {
      const m = measureLabel(g.label, { width: w - 5, fontSize: cart.FS.cat, maxLines: 2 });
      if (!m.lines.some((l) => l.endsWith('\u2026'))) { need = Math.max(need, w); break; }
      if (w + 4 > ROW_GUTTER_MAX) need = ROW_GUTTER_MAX;
    }
  }
  return need;
}

function buildRows(model, shape, { view, axis, orientation, ctx }) {
  // The right gutter holds the value printed past the end of the longest
  // POSITIVE bar, so it is sized from the values rather than fixed: a series of
  // `$182M` needs more air than one of `9`, and a fixed 30 either wasted plot or
  // pushed the widest label off the viewBox.
  const widestValue = marksOf(model)
    .filter((m) => m.num >= 0)
    .reduce((w, m) => Math.max(w, estWidth(m.raw)), 0);
  // No upper clamp. It was 46, which ellipsized `$1,234,567,890` into
  // `$1,234,…` — a different, readable, wrong number. A value label is never
  // truncated; the gutter grows to hold the widest figure and the plot gives up
  // the width, which is visible and self-correcting.
  const right = formActive() ? widestValue + 6 : Math.max(24, widestValue + 6);
  const plot = cart.plotBox({ view, gutter: { ...GUT_ROW, left: formActive() ? rowGutterForm(model, view) : rowGutterFor(model), right } });
  const { min, max, step, ticks } = domainFor(model, shape, axis);
  const room = valueRoom(model, axis, true);
  const x = cart.linearScale([min, max], [plot.x0 + room, plot.x1]);
  const n = model.groups.length;
  const band = cart.bandScale(n, [plot.y0, plot.y1], { padInner: padFor(n), padOuter: 0.1 });

  const chrome = [referenceLines({ plot, ticks, scale: x, axis, which: 'x' })];
  if (axis) {
    chrome.push(cart.buildValueTicks({ plot, ticks, scale: x, step, affix: model.affix, axis: 'x', gap: CAT_GAP_X }));
  }
  // `pitch` is REQUIRED on the vertical axis. Without it the substrate culls a
  // label that collides with its neighbor, and a dropped category name is
  // invisible data loss — measured, ten business-unit names rendered six. That
  // is the exact failure the auto-`row` flip exists to prevent, so losing names
  // in the destination made the flip self-defeating. With the pitch the budget
  // comes from the row height and a long name ellipsizes instead.
  chrome.push(cart.buildCategoryLabels({
    plot, labels: model.groups.map((g) => g.label), center: (i) => band.center(i),
    width: plot.gutter.left - 5, maxLines: 2, axis: 'y', pitch: band.step, markFor: drewBar(model),
  }));

  const nS = shape.grouped ? model.series.length : 1;
  const groupH = Math.min(band.width, maxRowBarFor(plot) * nS);
  const inner = cart.bandScale(nS, [0, groupH], { padInner: nS > 1 ? 0.14 : 0, padOuter: 0 });

  const bars = [];
  const values = [];
  const valueBoxes = [];
  for (const m of marksOf(model)) {
    const y0 = band.center(m.gi) - groupH / 2 + inner.start(m.si);
    const h = inner.width;
    const left = x(Math.min(m.num, 0));
    const right = x(Math.max(m.num, 0));
    bars.push({ m, x: left, y: y0, w: Math.max(0, right - left), h });
    if (!axis && m.raw) {
      const pos = m.num >= 0;
      values.push(cart.buildValueLabel(m.raw, {
        x: pos ? right + 3 : left - 3,
        y: y0 + h / 2,
        // Centered on the bar's middle, as its collision box (below) already is: without `central` the middle was the
        // baseline, and the number sat above its bar.
        anchor: pos ? 'start' : 'end', vAlign: 'middle', baseline: 'central',
        width: plot.gutter.right - 4,
        extra: ` data-mark-for="${m.gi}"`,
      }));
      valueBoxes.push(layer.textBox({ x: pos ? right + 3 : left - 3, y: y0 + h / 2, text: m.raw, fontSize: cart.FS.value, anchor: pos ? 'start' : 'end', vAlign: 'middle' }));
    }
  }

  return assemble({ model, shape, view, plot, chrome, bars, values, valueBoxes, orientation, ctx });
}

// ── Emission ──────────────────────────────────────────────────────────────

function assemble({ model, shape, view, plot, chrome, bars, values, valueBoxes, orientation, ctx = {} }) {
  const slots = slotsFor(model, shape);
  // THE WASH RUNS ACROSS THE BAR'S THICKNESS, NEVER ALONG ITS LENGTH. The
  // canonical fill is a gradient, and on a bar the one thing that must not vary
  // along the bar is its value: a column shaded dark-at-the-top to light-at-the-
  // bottom puts a second, meaningless gradient on the axis the reader is
  // measuring. So a column takes the horizontal axis and a row keeps the
  // substrate's vertical default — in both cases the wash reads as shading on
  // the bar's thickness and the length is carried by geometry alone.
  const fill = cart.buildFillDefs({
    kind: 'cat', slots, name: 'bar-fill',
    ...(shape.row ? {} : { x2: 1, y2: 0 }),
  });

  // Marks are grouped by SERIES so the stylesheet can cycle the categorical
  // palette with `nth-of-type` on the series <g> — never `nth-child`, and never
  // on the rects themselves, whose document order interleaves the series.
  const nS = shape.grouped ? model.series.length : 1;
  const lanes = [];
  for (let si = 0; si < nS; si++) {
    const rects = bars.filter((b) => b.m.si === si).map((b) => {
      const slot = slotOf(shape, { seriesIndex: b.m.si });
      const cls = shape.diverging ? `bar-mark bar-mark--div ${b.m.num < 0 ? 'bar-down' : 'bar-up'}` : 'bar-mark';
      // A diverging bar's color is its SIGN, a step of the theme's diverging ramp, not a category: it carries
      // `data-div` (the step) under the ramp contract, and its fill is the stylesheet's `--div-N`, so it takes no
      // gradient. A finish repaints it through its diverging step table.
      const paint = shape.diverging
        ? ` data-encodes="ramp" data-paint="fill" data-div="${signStep(b.m.num)}"`
        : ` data-hue="${slot}" data-encodes="hue" data-paint="fill"`;
      // data-hue is the 1-BASED categorical slot, the family-wide hook the a11y
      // and print stylesheets texture on (the shared legend already keys its
      // swatches `[data-hue="1"]`, so a bar and its key entry texture alike).
      // data-s carries the diverging chart's own semantics — up / down, which is
      // not the CHART_STATUS vocabulary and deliberately says so. `--i` stays as
      // the family's index idiom. None of the three paints, so the PDF is
      // byte-identical with or without them.
      const sign = shape.diverging ? ` data-s="${b.m.num < 0 ? 'down' : 'up'}"` : '';
      // `data-series-name` is the bar's series as the author wrote it (a nested point's name), so the
      // fluid viewer's reader (lib/runtime/chart-readers/bar.js) reads a grouped chart from the marks
      // alone, never from the painted key, which can shorten a name.
      const series = b.m.series !== undefined ? ` data-series-name="${escAttr(b.m.series)}"` : '';
      return `<rect class="${cls}" data-mark="${b.m.gi}" data-anima-role="bar"` +
        `${paint}${sign}` +
        ` data-label="${escAttr(b.m.label)}"${b.m.raw ? ` data-value="${escAttr(b.m.raw)}"` : ''}${series}` +
        ` x="${cart.round2(b.x)}" y="${cart.round2(b.y)}"` +
        ` width="${cart.round2(b.w)}" height="${cart.round2(b.h)}"` +
        // A category bar carries its paint twice: the `fill` attribute (no stylesheet: the standalone SVG) and
        // `--mark-fill`, the last fallback of the placing rule (bar.styles.css, css-architecture §9.1).
        `${shape.diverging ? '' : ` fill="${fill.url(slot)}" style="--mark-fill:${fill.url(slot)}"`}/>`;
    }).join('');
    lanes.push(`<g class="bar-lane">${rects}</g>`);
  }
  // Two MUTUALLY EXCLUSIVE container classes rather than one, so the
  // sign-colored diverging rules and the per-series lane rotation never meet
  // in the cascade. They did at first — `.bar-marks > g:nth-of-type(1)
  // .bar-mark` is one class-unit MORE specific than `.bar-mark.bar-down`, so
  // every diverging bar took the lane's ink and a cuoio negative bar painted a
  // bronze edge around a teal fill. Winning a specificity race is a fix that
  // holds until the next selector; two containers make the collision
  // unreachable.
  const marks = `<g class="bar-marks ${shape.diverging ? 'bar-signed' : 'bar-cat'}">${lanes.join('')}</g>`;

  const inner = `${chrome.join('')}${marks}${values.join('')}`;
  const title = shape.grouped ? 'Grouped bar chart' : shape.diverging ? 'Diverging bar chart' : 'Bar chart';

  // AUTHORED CALLOUTS (callout-layer.js): the notes sit beside the figure or under it, whichever leaves
  // the plot larger, and the key (grouped bars) goes around that whole unit. A slide with none takes the
  // original path below, byte for byte.
  const co = ctx.callouts
    ? { res: layer.resolve(ctx.callouts.legends, { off: ctx.callouts.off, find: barTarget(model, bars) }) }
    : null;
  if (co?.res.callouts.length) {
    const avoid = calloutAvoid({ plot, bars, valueBoxes, res: co.res });
    const attempt = (at) => {
      const r = layer.place(co.res.callouts, { view, plot, side: at.callouts, keyed: shape.grouped, avoid });
      let legend = null;
      if (shape.grouped) {
        legend = keySvg({ aspects: layer.keyAspects(ctx), fontScale: ctx.textScale || 1,
          rows: groupedKeyRows(model, fill, shape),
          diagramRight: at.callouts === 'right' ? r.w : plot.x1 + 4,
          diagramHeight: r.h,
          hasValues: false,
          orientation: at.key === 'below' ? 'portrait' : 'landscape',
        });
      }
      return { ...r, legend, w: legend ? legend.viewW : r.w, h: legend ? legend.viewH : r.h };
    };
    const won = layer.choose({ ctx, view, hasCallouts: true, hasKey: shape.grouped, attempt });
    co.res.dropped = won.lost;
    co.res.callouts = won.kept;
    const body2 = won.legend
      ? `<g transform="translate(${won.legend.diagramDx} ${won.legend.diagramDy})">${inner}${won.svg}</g>${won.legend.body}`
      : `${inner}${won.svg}`;
    const svg2 = `<svg class="cart-svg bar-svg" viewBox="0 0 ${won.w} ${won.h}"` +
      ` preserveAspectRatio="xMidYMid meet" role="img">` +
      `<title>${title}</title>${buildDesc(model, co)}<defs>${fill.defs}${won.legend ? won.legend.defs : ''}</defs>${cart.ariaHiddenMarks(body2)}</svg>`;
    return barFigure(model, svg2, co);
  }
  const desc = buildDesc(model, co);

  let body = inner;
  let defs = fill.defs;
  let viewW = view.w;
  let viewH = view.h;
  if (ctx.form) {
    // The kernel placed the plot and the key (buildBar): draw each in its cell.
    const { layout, fs } = ctx.form;
    const real = groupedKeyRows(model, fill, shape);
    const kc = layout.cells.key;
    const kf = { ...kc.form, placed: kc.form.placed.map((r) => ({ ...r, ...real[r.i], lines: r.lines })) };
    const kx = kc.x + (kc.side === 'under' ? (kc.w - kf.w) / 2 : 0);
    body = `<g transform="translate(${cart.round2(layout.plot.x)} ${cart.round2(layout.plot.y)})">${inner}</g>` +
      `<g transform="translate(${cart.round2(kx)} ${cart.round2(kc.y)})">${chartForm.drawSwatchKey(kf, fs)}</g>`;
    viewW = layout.w;
    viewH = layout.h;
  } else if (shape.grouped) {
    // THE RIGHT RAIL, which is `keySvg`'s landscape default, and it was
    // worth checking rather than assuming: the key-below layout was tried and
    // measured WORSE. The rail costs width and the key-below costs height, so
    // which wins is decided by the chart body's aspect, and the body is far
    // wider than the viewBox — measured off the rendered PDF it is about
    // 1005x430 px against a 320x180 box, so every Cartesian chart here is
    // HEIGHT-limited and has spare width to give away. At that aspect the rail
    // leaves a 574x293 plot and the key below leaves 437x223 — the rail is 73%
    // more plot. (An earlier round ran this arithmetic on a guessed 710x425
    // body, picked key-below, and shrank the chart by a third; the render is
    // what caught it.)
    const legend = keySvg({ aspects: layer.keyAspects(ctx), fontScale: ctx.textScale || 1,
      rows: groupedKeyRows(model, fill, shape),
      diagramRight: plot.x1 + 4,
      diagramHeight: view.h,
      hasValues: false,
      orientation,
    });
    defs += legend.defs;
    body = `<g transform="translate(${legend.diagramDx} ${legend.diagramDy})">${inner}</g>${legend.body}`;
    viewW = legend.viewW;
    viewH = legend.viewH;
  }

  const svg = `<svg${formActive() && !ctx.formMiss ? ` data-chart-form="${ctx.form?.over ? 'over' : 'fit'}"` : ''} class="cart-svg bar-svg" viewBox="0 0 ${viewW} ${viewH}"` +
    ` preserveAspectRatio="xMidYMid meet" role="img">` +
    `<title>${title}</title>${desc}<defs>${defs}</defs>${cart.ariaHiddenMarks(body)}</svg>`;

  return barFigure(model, svg, co);
}

/** The figure and its hover-card payload and speaker note; a callout's detail joins its category's. */
function barFigure(model, svg, co) {
  const extra = co ? layer.detailByMark(co.res) : new Map();
  const detailMarks = model.groups.map((g, gi) => ({
    label: g.label,
    valueRaw: g.raw || g.totalRaw || '',
    detail: [g.detail.length ? g.detail.map((d) => `<li>${d}</li>`).join('') : '', extra.has(gi) ? `<li>${escAttr(extra.get(gi))}</li>` : ''].join(''),
  }));
  return `<div class="bar-figure">${svg}${markDetail.detailPayload(detailMarks)}</div>` +
    markDetail.detailNote(detailMarks);
}

/**
 * A grouped DIVERGING chart's key (a tornado): its bars are colored by SIGN, so its key keys signs. When every series
 * keeps to one side of zero (Downside and Upside), each row is the series' name in its sign's step; when a series
 * crosses zero, its name cannot say which color it wears, so the key names the two signs instead. The swatch is
 * painted by the stylesheet through the bar's own class and step, so a finish repaints the key with the bars.
 */
function signedKeyRows(model) {
  const marks = marksOf(model);
  const row = (label, step) => ({
    label,
    swatchClass: 'bar-mark--div',
    swatchAttrs: ` data-encodes="ramp" data-paint="fill" data-div="${step}"`,
    // A bar says its side by the zero line, its key swatch cannot: on a gray theme the two sides are one gray
    // (`--div-2` and `--div-8`), so the swatch carries its side's marks (shared/diverging-marks.js), five in a
    // quincunx. A theme with two hues names no mark ink, and they draw nothing.
    marks: { step, slots: { nx: 3, ny: 3 } },
  });
  const steps = model.series.map((_, si) => new Set(marks.filter((m) => m.si === si).map((m) => signStep(m.num))));
  if (steps.every((set) => set.size === 1)) return model.series.map((name, si) => row(name, [...steps[si]][0]));
  return [row('Above zero', signStep(1)), row('Below zero', signStep(-1))];
}

/** The grouped chart's key rows, one per series, in the swatch each series' bars carry (a tornado's: `signedKeyRows`). */
function groupedKeyRows(model, fill, shape = {}) {
  if (shape.diverging) return signedKeyRows(model);
  return model.series.map((name, si) => ({
    // A diverging chart's key would be its two directions, not its series;
    // the legend is suppressed there (see `wantsLegend`), and this asks for
    // the series slot directly.
    swatchFill: fill.url((si % 6) + 1),
    // `cat` makes `svg-legend` stamp `data-hue` on the swatch, which is what
    // the a11y and print texture rules key on. Without it the bars carried
    // six distinct textures and the key carried six flat grays, so on the
    // one palette whose whole job is the non-color channel the key could
    // not be matched to the chart.
    cat: si % 6,
    label: name,
  }));
}

/** What a marker on a bar must not cover: the gutters (axis and category names), every printed value,
 *  and every bar no note names, so a marker never sits on a neighbor. */
function calloutAvoid({ plot, bars, valueBoxes, res }) {
  const named = new Set(res.callouts.map((e) => e.mark));
  return [
    ...layer.gutterBoxes(plot),
    ...valueBoxes.map((b) => layer.pad(b, 0.5)),
    ...bars.filter((b) => !named.has(b.m.gi)).map((b) => ({ left: b.x, right: b.x + b.w, top: b.y, bottom: b.y + b.h })),
  ];
}

/** Tie a callout's `for=` to a bar: a category by name or index, or `Category/Series` in a grouped chart. */
function barTarget(model, bars) {
  const names = model.groups.map((g) => g.label);
  const box = (list) => {
    const l = Math.min(...list.map((b) => b.x)); const r = Math.max(...list.map((b) => b.x + b.w));
    const t = Math.min(...list.map((b) => b.y)); const bt = Math.max(...list.map((b) => b.y + b.h));
    return { cx: (l + r) / 2, cy: (t + bt) / 2, w: r - l, h: bt - t };
  };
  return (target) => {
    let gi = layer.matchName(target, names);
    let series = null;
    if (gi < 0 && typeof target === 'string' && target.includes('/')) {
      const at = target.lastIndexOf('/');
      gi = layer.matchName(target.slice(0, at), names);
      series = layer.matchName(target.slice(at + 1), model.series);
      if (series < 0) return null;
    }
    if (gi < 0) return null;
    const list = bars.filter((b) => b.m.gi === gi && (series === null || b.m.si === series));
    return list.length ? { mark: gi, box: box(list) } : null;
  };
}

/**
 * The accessible description.
 *
 * The marks ride in an `aria-hidden` group (cartesian.js § ariaHiddenMarks), so
 * every `<text>` above is unreachable and this string is the ONLY route to the
 * data. A bar chart exists to say which category is bigger and by how much, so
 * the desc carries the RANKING and the spread as well as the values — the same
 * standard the funnel's desc sets by carrying conversion rates rather than
 * stage values alone.
 */
function buildDesc(model, co = null) {
  const parts = [];
  // Only the points the chart actually DREW. `parseSeries` caps the categorical
  // palette at six and tags the rest `over`; reading `g.points` raw announced a
  // seventh series that is painted nowhere, and then computed a "highest" from
  // the drawn six that the listed seven contradicted. The overflow is named at
  // the end instead, because dropping it silently is the thing the cap is not
  // allowed to do.
  const drawn = (g) => g.points.filter((p) => !p.over);
  if (model.flat) {
    parts.push(model.groups
      .map((g) => (g.raw ? `${g.label} ${g.raw}` : g.label))
      .filter(Boolean).join('; '));
  } else {
    parts.push(model.groups.map((g) => {
      const pts = drawn(g).map((p) => `${p.series} ${p.raw}`).join(', ');
      return pts ? `${g.label} — ${pts}` : g.label;
    }).join('; '));
  }
  if (model.seriesOverflow?.length) {
    parts.push(`Not shown, past the six-series limit: ${model.seriesOverflow.join(', ')}`);
  }
  const ms = marksOf(model);
  if (ms.length > 1) {
    const hi = ms.reduce((a, b) => (b.num > a.num ? b : a));
    const lo = ms.reduce((a, b) => (b.num < a.num ? b : a));
    const name = (m) => (m.series ? `${m.label} ${m.series}` : m.label);
    parts.push(`Highest ${name(hi)} ${hi.raw}, lowest ${name(lo)} ${lo.raw}`);
  }
  const text = parts.filter(Boolean).join('. ') + (co ? layer.describe(co.res, (gi) => model.groups[gi].label, { kind: 'bar' }) : '');
  return text ? `<desc>${escAttr(text)}</desc>` : '';
}

/** The chart-family entrypoint (see the `kernel` block in bar.manifest.json). */
function transformSection(html, ctx) {
  return layer.around(html, ctx, (h, lifted) => spliceFirstList(h, (ext) => {
    const model = parseBar(ext.inner);
    return model ? buildBar(model, lifted ? { ...ctx, callouts: lifted } : ctx) : null;
  }));
}

module.exports = {
  transformSection, parseBar, buildBar, buildDesc,
  resolveShape, wantsValueAxis, padFor, domainFor, bestTicks, marksOf, rowGutterFor, slotOf, valueRoom,
  maxBarFor, maxRowBarFor, estWidth, catLabelWidth,
  GUT_COL, GUT_COL_NOAXIS, GUT_ROW, CAT_GAP_X,
};
