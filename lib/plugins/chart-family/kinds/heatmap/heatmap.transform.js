/**
 * Heatmap — a numeric matrix read as intensity.
 *
 * THE CLAIM IT MAKES, and why no existing member makes it: *these two
 * dimensions interact, and here is where the value concentrates*. The family
 * already covers the qualitative grid (`matrix-grid`, whose cells are tagged
 * verbs, not numbers) and the geographic one (`map`, a choropleth over regions),
 * but nothing reads a NUMBER at every row x column crossing. Cohort retention,
 * a risk matrix, usage by hour x weekday — the shape a board deck reaches for
 * when the story is "where does this concentrate", not "how do these compare".
 *
 * AUTHORED AS A MARKDOWN TABLE, which is the notation a matrix actually has.
 * The header row names the columns, each body row leads with its label, and a
 * BLANK cell is a crossing nobody measured. This replaced the family's nested
 * list in 2026-09: the list made an author write every column name once PER ROW,
 * and a heatmap's data starts in a spreadsheet, where a table is paste-compatible
 * and a list has to be transcribed by hand. Measured on the 10-by-12 stress
 * matrix: 94 authored lines as a list against 12 as a table. See
 * `engineering/decisions/2026-09-20-heatmap-table-authoring-label-sets.md`.
 *
 *   <!-- _class: heatmap -->
 *
 *   `Retention · 2026 cohorts`
 *   ## Retention decays fastest in month two.
 *
 *   | Cohort   | M0  | M1 | M2 | M3 |
 *   | -------- | --: | -: | -: | -: |
 *   | Jan 2026 | 100 | 62 | 48 | 44 |
 *   | Feb 2026 | 100 | 58 | 44 |    |
 *
 * The table costs the sublist channel the rest of the family hangs its per-mark
 * detail on, so a cell's annotation rides a `` `note=prose` `` span in the cell —
 * see readCell for why a second value pill cannot do that job.
 *
 * COLOR IS THE THEME'S RAMP, the one `map` paints too (THEME 1.0 §4.1). The
 * kernel classes each value into one of five stops and says which STEP of the
 * theme's nine-step `--seq-N` that stop is (`STOP_STEP`: 1, 3, 5, 7, 9) as
 * `data-ramp`; the stylesheet paints `--seq-N` under `--on-seq-N`. The theme
 * builds every step 1.25:1 off its ramp's empty fill (`--seq-empty`, `--div-empty`), so an
 * authored zero never reads as a missing cell. The kernel emits no color
 * (HARD RULE #3) and computes none.
 *
 * A MISSING CELL IS NOT A ZERO, and the two must not paint alike. A ragged
 * matrix — a cohort that has not reached month 6 yet — is the normal case, not
 * an authoring error, so an absent crossing paints the empty fill and carries no
 * `data-ramp` at all. Printing 0 there would state a measurement nobody made.
 */

const cart = require('../../shared/cartesian');
const { roleU } = require('../../shared/chart-roles');
const { escHtml, plainText, readsHandBody } = require('../../shared/transform-utils');
const { extractFirstTable, spliceFirstTable, parseTable } = require('../../shared/html-tables');
const { readCellNote, readDescription } = require('../../../../core/cell-note');
const { takeRecord, recordCell, settleCell, cellCodeSpans } = require('../../../../core/chart-rows.js');
const { resolveLabelSet, unboundKeys } = require('../../../../core/label-set');
const { liftLabelSet, liftLegends } = require('../../../../core/lift-label-set');
const { gridTarget, targetText, calloutsOff, MAX_ANCHORED } = require('../../../../core/legend');
const { keySvg } = require('../../shared/legend-svg-key');
const { rectMarks } = require('../../shared/diverging-marks');
/** The most slots a key swatch's marks take each way (`buildHeatmap`, the key's marks). */
const KEY_SLOTS = 4;
const { formActive, formBox } = require('../../shared/chart-form-state');
const chartForm = require('../../shared/chart-form');
const { widestWord } = require('../../shared/text-measure');
const layer = require('../../shared/callout-layer');
const markDetail = require('../../shared/mark-detail');
const { divReach, divStep, DIV_STEPS } = require('../../shared/diverging');
const {
  wrapSvgLabel, measureLabel, ADVANCE, ADVANCE_HAND_TRACKED, LINE_HEIGHT,
} = require('../../shared/svg-label');

/**
 * How many columns and rows stay readable.
 *
 * NOT the categorical cap. `parseSeries` defaults to 6 series because past six
 * the categorical palette repeats (Wong 2011) — but a heatmap's columns are AXIS
 * POSITIONS on one hue, not palette slots, so that reasoning does not transfer.
 * What binds here is the COLUMN NAME, not the cell. The shared 320-unit box
 * minus the gutters leaves 264 units of plot, so 12 columns is 20.9 units a
 * cell and the name above it gets `cellW + CELL_GAP` = 22.1 at `FS.col` — five
 * characters of the widest glyph before `measureLabel` ellipsizes, which covers
 * the month and week keys a matrix is actually keyed on (`M0`, `Mar`, `2026`)
 * and stops short of a spelled-out name. Ten columns buys exactly one more
 * character (26.5 units, six), which is not worth two columns of data.
 *
 * THE CELL BINDS TOO, and at twelve columns the two constraints land together:
 * 20.9 units of cell is also about the narrowest a two-digit value sets in at
 * `FS.value`, which is what `cellFitsValue` tests per slide. Below that the
 * number is dropped and the intensity carries the cell alone. Rows are capped
 * lower because each one costs vertical space the box has less of.
 */
const MAX_COLS = 12;
const MAX_ROWS = 10;

// Nominal label sizes in viewBox user units, MIRRORING heatmap.styles.css. CSS
// owns what is painted; the kernel needs the same numbers to size the gutters
// the labels sit in. test/unit/components/svg-label-css-mirror.test.js reads the
// stylesheet and fails when the two drift.
const FS = Object.freeze({
  get row() { return roleU('category', 7.5); },    // .cart-cat (chart-family.styles.css) — a row name in the left gutter
  get col() { return roleU('category', 7); },      // .heatmap-col-label — a column name along the top
  get value() { return roleU('value', 7); },    // .heatmap-value — the number printed in a cell
  get callout() { return roleU('direct', 7.5); }, // .legend-text — an authored callout. KERNEL-owned: emitted as an attribute, no CSS size
});

// Gutters, user units. `left` holds the row names, `top` the column names.
// `bottom`/`right` are air, not content — a cell must not touch the viewBox.
// `left` is the DEFAULT only: `rowGutterFor` sizes the real one per matrix.
const GUT = Object.freeze({ left: 52, right: 4, top: 16, bottom: 4 });

/**
 * The row-name gutter's range, user units. The name sits `ROW_NAME_PAD` inside it.
 *
 * A fixed 52 wrapped ordinary row names. It leaves 47 units of text, and at `FS.row`
 * "February 2026" needs 59, "September 2026" 63 — so a plain monthly cohort matrix
 * stacked every long month onto two lines while the short ones sat on one, and the
 * row labels read as a ragged column. The gutter now GROWS to the widest name on ONE
 * line, and shrinks for short names so the grid gets the room back.
 *
 * The ceiling is `bar`'s row-gutter ceiling (ROW_GUTTER_MAX, bar.transform.js), the
 * family's answer to "how much of a 320-unit box may a category name take". Past it a
 * name wraps to two lines as before — a sentence-length row name is the author's to
 * shorten, not the grid's to make room for.
 */
const ROW_GUTTER_MIN = 32;
const ROW_GUTTER_MAX = 96;
const ROW_NAME_PAD = 5;

/**
 * The left gutter this matrix gets: the widest row name on one line, clamped — but
 * NEVER at the cost of a cell's number or a column's name.
 *
 * The gutter comes out of the grid, so a wider one narrows every cell. That is a
 * worse trade than a wrap: a row name that wraps is still read in full, while a cell
 * value that stops fitting is DROPPED whole (cellFitsValue) and a column name is
 * ellipsized. So the gutter grows only while every value and column name that prints
 * at the default 52 still prints; past that, the long names wrap. `fits` is the
 * caller's count of what prints at a given gutter, so this function holds no layout.
 */
/**
 * The row-name column on the chart form kernel: the narrowest that sets every name whole, on as many lines as a row's
 * height holds (at most two), up to 45% of the canvas; one line past that (bar.transform.js `rowGutterForm` reads the
 * same rule). A name is read in full or not at all, so it is not traded against a cell's number here: on a phone page
 * a cut name was the commonest drop.
 */
/** The lines a row name may take in `view`: what its row's pitch holds (cartesian.js `buildCategoryLabels`), at most two. */
function rowLinesIn(rows, view) {
  const n = Math.max(1, rows.length);
  const pitch = (view.h - GUT.top - GUT.bottom - CELL_GAP * (n - 1)) / n + CELL_GAP;
  return Math.max(1, Math.min(2, Math.floor((pitch * 0.92) / (cart.FS.cat * LINE_HEIGHT))));
}

function rowGutterForm(rows, view) {
  const names = rows.map((r) => r.label).filter(Boolean);
  if (!names.length) return ROW_GUTTER_MIN;
  const room = rowLinesIn(rows, view);
  // A WORD WIDER THAN THE COLUMN does not fit, whatever the line budget says: that budget bills capitals at the flat
  // ladder advance, so `AMER` (34 units measured) read as whole in a 27-unit column and painted past the canvas edge.
  // The measured pass runs first; a word too wide for any column under the cap takes the old rule.
  const fitsAt = (w, lines, measured) => names.every((t) => {
    if (measured && widestWord(t, FS.row) > w - ROW_NAME_PAD) return false;
    const m = measureLabel(t, { width: w - ROW_NAME_PAD, fontSize: FS.row, maxLines: lines });
    return !m.truncated && !m.split;
  });
  for (const measured of [true, false]) {
    for (const lines of room >= 2 ? [2, 1] : [1]) {
      for (let w = ROW_GUTTER_MIN; w <= view.w * 0.45; w += 2) if (fitsAt(w, lines, measured)) return w;
    }
  }
  return view.w * 0.45;
}

/** Whether every row name, column name and cell value prints whole on the kernel's grid in `view`. */
function gridPrintsWhole(model, view, ctx) {
  const { rows, cols } = model;
  const left = rowGutterForm(rows, view);
  const names = rows.map((r) => r.label).filter(Boolean);
  const lines = rowLinesIn(rows, view);
  if (!names.every((t) => { const m = measureLabel(t, { width: left - ROW_NAME_PAD, fontSize: FS.row, maxLines: lines }); return !m.truncated && !m.split; })) return false;
  const w = cart.plotBox({ view, gutter: { ...GUT, left } }).w;
  const cw = (w - CELL_GAP * (cols.length - 1)) / cols.length;
  if (!cols.every((c) => !measureLabel(c, { width: cw + CELL_GAP, fontSize: FS.col, maxLines: 1 }).lines.some((l) => l.endsWith('\u2026')))) return false;
  const advance = readsHandBody(ctx.classTokens || []) ? ADVANCE_HAND_TRACKED : ADVANCE;
  const fmt = valueFormatter(model);
  return rows.every((r) => r.cells.every((cell) => !cell || cellFitsValue(fmt(cell.num), cw, advance)));
}

function rowGutterFor(rows, fits) {
  // measureLabel reports lines, not a width, so a name's one-line width is found the
  // way bar's rowGutterFor finds its own: the narrowest gutter that sets it unbroken.
  const oneLine = (label, left) => {
    const m = measureLabel(label, { width: left - ROW_NAME_PAD, fontSize: FS.row, maxLines: 2 });
    return m.lines.length === 1 && !m.lines[0].endsWith('\u2026');
  };
  let left = ROW_GUTTER_MIN;
  for (const r of rows) {
    if (!r.label) continue;
    while (left < ROW_GUTTER_MAX && !oneLine(r.label, left)) left += 1;
  }
  if (left <= GUT.left) return left;
  const floor = fits(GUT.left);
  while (left > GUT.left && fits(left) < floor) left -= 1;
  return left;
}

/** Space between cells, user units — the grid reads as cells, not as a slab. */
const CELL_GAP = 1.2;

/**
 * A cell's annotation, `` `note="dipped after onboarding"` `` — the detail a reader sees on
 * hover, and the line that folds into the speaker note for print.
 *
 * WHY A CODE SPAN IN THE CELL RATHER THAN A SECOND VALUE PILL. A table has no
 * sublist channel, which is exactly why `roadmap` scored Tier 3 in the
 * detail-reveal ADR, so the house's nested-bullet idiom is unavailable here and
 * the annotation has to live in the cell. A bare trailing pill was measured and
 * cannot work: the family's `readLeadValue` takes the LAST `<code>` as the value,
 * so a second pill becomes the value, fails `isValuePill`, and the crossing is
 * dropped — and a heatmap paints a dropped crossing as UNMEASURED, so the slide
 * does not merely lose a number, it asserts something false about the data.
 *
 * WHY `note=`. It is a Segno named item (lib/core/cell-note.js, row 20 of the Segno
 * note), so the span says what it is. It replaced a `# ` sigil whose required space
 * was all that told an annotation from a hex color (`#7DE38A`) or an issue
 * reference (`#1311`) pasted into a cell.
 *
 * SCOPED TO THE CELL, not registered with `inline-code-directives.js`: read from
 * a known position, it competes with no other inline grammar. Same posture as
 * `matrix-grid`, whose `[x]` markers are parsed off the cell's own text.
 */

/**
 * Split one authored cell into its value text and its optional annotation.
 * The annotation is removed from the value text, so `100 \`note=why\`` measures and
 * paints exactly as `100` does — an annotated cell and a bare one are the same
 * number.
 */
function readCell(inner) {
  const raw = String(inner ?? '');
  // A cell written as one `{4.2}` record is claimed and read through the row schema (chart-rows.js `takeRecord`), the reader the
  // narrator uses; an old-form cell reads its text as it always did (phase 4 deletes that branch).
  const cell = recordCell('heatmap', takeRecord('heatmap', raw));
  if (cell != null) return { raw: plainText(cell).trim(), detail: '' };
  const html = settleCell('heatmap', raw);
  // EVERY annotation span comes out, not just the first. A single match left
  // a second note in the value text, where it reached `affixOf` — on a
  // single-column matrix that made the stray note the matrix's common suffix and
  // printed it on every cell. The extra spans join the detail rather than being
  // dropped, so nothing an author wrote disappears. The span is decoded before
  // Segno reads it; `plainText` already returns decoded text, and every sink escapes.
  const notes = cellCodeSpans(html)
    .map((m) => ({ span: m[0], note: readCellNote(plainText(m[1])) }))
    .filter((n) => n.note);
  const body = notes.reduce((acc, n) => acc.replace(n.span, ''), html);
  return {
    raw: plainText(body).trim(),
    detail: notes.map((n) => n.note).join(' '),
  };
}

/**
 * Split one HEADER cell into its column name and its optional description. `M1 \`{> the second month}\``
 * names the column `M1` and describes it; a header that is only `\`{>}\`` heads the description column
 * (one plain-text description per row), which holds no data and is taken out BEFORE the column cap.
 */
function readHead(inner) {
  const html = String(inner ?? '');
  const spans = cellCodeSpans(html).map((m) => ({ span: m[0], desc: readDescription(plainText(m[1])) })).filter((s) => s.desc !== null);
  const body = spans.reduce((acc, n) => acc.replace(n.span, ''), html);
  const name = plainText(body).trim();
  // A description needs the column's name before it. With none, the span is the cell's whole text and stays the column's name, as it
  // always was (an unnamed column would be dropped with its data); `{>}` alone is the one span that heads the description column.
  if (!name) {
    const bare = spans.length === 1 && spans[0].desc === '' && !plainText(html.replace(spans[0].span, '')).trim();
    if (!bare) return { name: plainText(html).trim(), note: '', describes: false };
    return { name: '', note: '', describes: true };
  }
  return { name, note: spans.map((n) => n.desc.trim()).filter(Boolean).join(' '), describes: false };
}

/**
 * Parse the authored TABLE into a matrix.
 *
 * The table is the notation a matrix actually has: a heatmap's data starts in a
 * spreadsheet or a SQL result, and a table is paste-compatible where the nested
 * list this replaced had to be transcribed by hand, repeating every column name
 * once PER ROW (measured: the 10-by-12 stress matrix is 94 authored lines as a
 * list against 12 as a table).
 *
 * Shape: the header row's first cell is the row-axis name (usually empty, and
 * ignored either way); the rest are the column names. Each body row leads with
 * its row label and carries one value per column.
 *
 * AN EMPTY CELL IS UNMEASURED, NOT ZERO — the distinction the component is built
 * around, and the table states it better than the list did: a crossing nobody
 * measured is a blank cell rather than an omitted bullet a reader has to notice
 * is missing.
 *
 * Returns `null` when there is nothing to draw — the family's contract
 * for "leave the markup alone" rather than an error — so a slide whose table is
 * not a matrix renders as the plain table it is.
 */
function parseHeatmapTable(tableHtml) {
  const { head, rows: bodyRows } = parseTable(tableHtml);
  if (!head.length || !bodyRows.length) return null;

  // The corner cell names the row axis, so the columns start at index 1.
  //
  // EACH COLUMN REMEMBERS WHERE IT SAT, and that is not bookkeeping for its own
  // sake. A first cut filtered the unnamed columns out and then read body cells by
  // the POST-filter position, so a blank header in the middle re-bound every
  // column after it to its neighbor's data and dropped the tail — silently, with
  // nothing in `overflowCols` and nothing in the description. `| X |  | A |  | C |`
  // over `10 20 30 40` painted A with 10 and C with 20. That is the
  // silently-wrong-data failure this component's own docblock promises never
  // happens, so a column now carries the index it was authored at and the body is
  // read by THAT.
  const heads = head.slice(1).map((c, at) => ({ ...readHead(c.inner), at }));
  const descAt = heads.find((c) => c.describes)?.at; // the `{>}` column: one description per row, never data
  const named = heads.filter((c) => c.name);
  if (!named.length) return null;
  const overflowCols = named.slice(MAX_COLS).map((c) => c.name);
  const kept = named.slice(0, MAX_COLS);
  const keptCols = kept.map((c) => c.name);

  const rows = [];
  const overflowRows = [];
  for (const cells of bodyRows) {
    if (!cells.length) continue;
    const label = plainText(settleCell('heatmap', cells[0].inner)).trim();
    const read = kept.map((c) => (cells[c.at + 1] ? readCell(cells[c.at + 1].inner) : { raw: '', detail: '' }));
    const note = descAt !== undefined && cells[descAt + 1] ? plainText(settleCell('heatmap', cells[descAt + 1].inner)).trim() : '';
    if (!label && read.every((r) => !r.raw)) continue;
    if (rows.length >= MAX_ROWS) { overflowRows.push(label); continue; }
    rows.push({
      label,
      // `null` — not 0 — for a crossing the author left blank. See the docblock:
      // a missing cell and a measured zero are different facts.
      cells: read.map((r) => {
        if (!r.raw) return null;
        const num = cart.parseValue(r.raw);
        if (!Number.isFinite(num)) return null;
        const cell = { raw: r.raw, num };
        if (r.detail) cell.detail = r.detail;
        return cell;
      }),
      // A description on a crossing nobody measured is kept: the cell stays unmeasured, its words reach the mark.
      cellNotes: read.map((r) => (r.raw ? '' : r.detail)),
      note,
      detail: [],
    });
  }
  if (!rows.length) return null;

  const values = rows.flatMap((r) => r.cells.filter(Boolean).map((c) => c.num));
  if (!values.length) return null;

  return {
    rows,
    cols: keptCols,
    colNotes: kept.map((c) => c.note),
    min: Math.min(...values),
    max: Math.max(...values),
    // The ramp's class boundaries, computed once over the whole matrix — see
    // rampBreaks. Carried on the model rather than recomputed per cell because
    // they are a property of the matrix, not of any one crossing.
    breaks: rampBreaks(values),
    // Reported, never silently truncated — same contract parseSeries used for
    // its own overflow, so a deck that exceeds the grid is told which crossings
    // did not make it rather than quietly losing them.
    overflowCols,
    overflowRows: overflowRows.filter(Boolean),
    affix: cart.affixOf(rows.flatMap((r) => r.cells.filter(Boolean).map((c) => c.raw))),
  };
}

/**
 * The ramp's class boundaries — RAMP_STEPS-1 values, cut at the QUANTILES of the
 * matrix's own numbers rather than at even slices of its range.
 *
 * WHY NOT EQUAL INTERVAL, which this shipped first and which is the obvious
 * encoding: a heatmap's data is usually skewed, and an equal-interval cut then
 * spends most of the ramp on empty range. Measured across every heatmap slide we
 * ship, equal-interval used all five tones on 1 of 8 slides (mean 4.13 of 5);
 * quantile uses all five on 8 of 8. The component's own flagship slide is the
 * worst case and shows why: a retention table's M0 column is 100% BY
 * CONSTRUCTION, so it pins the top of the domain while every value the headline
 * is about clusters low — 15 cells across 4 tones, with step 4 never used at all,
 * `48` and `44` the same color and `62`/`59`/`58`/`57`/`55` all another.
 *
 * THE CONTRAST GUARANTEE IS UNAFFECTED, which is what makes this cheap. The ink
 * is solved per STOP and the stops are fixed mix percentages; which values land
 * in which stop changes no color at all. No theme regeneration, no re-solve.
 *
 * WHAT IT COSTS: tone is no longer linear in value, so a reader cannot infer a
 * magnitude from a shade. That is the classed-choropleth tradeoff and it is the
 * standard default for skewed data. It does NOT cost cross-slide comparability,
 * which is the argument it looks like it should lose to — the domain was already
 * per-slide (`min`/`max` come from each matrix's own values), so a cell at 50 on
 * a 0-100 slide and one at 50 on a 40-60 slide already painted the same tone.
 *
 * A FLAT matrix yields no boundaries at all: every value identical means there is
 * no gradient to cut, so this returns `[]` and `stepFor` takes the middle step
 * rather than reading every cell as the maximum.
 */
function rampBreaks(values) {
  const sorted = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!sorted.length || sorted[0] === sorted[sorted.length - 1]) return [];
  const breaks = [];
  for (let k = 1; k < RAMP_STEPS; k += 1) breaks.push(sorted[Math.floor((k * sorted.length) / RAMP_STEPS)]);
  return breaks;
}

/**
 * Which of the heatmap's five STOPS a value falls in — 1-based. `STOP_STEP` turns a
 * stop into the step of the theme's nine-step `--seq-N` it paints.
 *
 * THE KERNEL QUANTIZES AND NOTHING ELSE. It does not know a step's color: that
 * lives in the theme, built per palette by lib/palette/ramps.js. That is what keeps
 * this palette-blind (HARD RULE #3) and what keeps a rendered deck theme-swappable —
 * the same HTML has to paint correctly under all 33 palettes, so a color decided
 * here would be wrong the moment the stylesheet changed.
 *
 * WHY STOPS AT ALL, since a continuous ramp is the obvious encoding and was the
 * first cut: a number printed on a continuous fill cannot be kept legible (see THE
 * VALUE IS PRINTED IN THE CELL, below). Quantizing is what lets each fill carry an
 * ink solved against it; a continuous ramp has no fills to solve against — it has
 * all of them.
 *
 * A FLAT matrix (every value identical) has no gradient to show, so it takes the
 * middle stop rather than dividing by zero and painting everything at the floor.
 */
function stepFor(num, breaks) {
  // No boundaries means no gradient — a flat matrix, or one with no finite value.
  // The middle step is the honest answer: painting everything at the floor would
  // read as "all minimum", and everything at the top as "all maximum".
  if (!Array.isArray(breaks) || !breaks.length || !Number.isFinite(num)) {
    return Math.ceil(RAMP_STEPS / 2);
  }
  let step = 1;
  for (let i = 0; i < breaks.length; i += 1) if (num >= breaks[i]) step += 1;
  // CLAMPED, and the clamp is a contract guard rather than a live bug: with
  // RAMP_STEPS-1 boundaries the count cannot leave 1..RAMP_STEPS. `STOP_STEP`, the
  // stylesheet's step rules, the finish step tables and the tests all assume a stop
  // in that range; a stop outside it maps to no step, matches no rule, and the cell
  // paints the inherited BLACK. Measured on the equal-interval version this replaced,
  // an out-of-range step put a value at 1.83:1 on a solid black cell. So the range
  // holds unconditionally rather than by argument about the caller.
  return Math.max(1, Math.min(RAMP_STEPS, step));
}

/**
 * How many stops the heatmap classes a matrix into, and the step of the theme's
 * nine-step `--seq-N` each one paints: the odd steps, so neighboring stops sit two
 * steps apart and read as two (lib/palette/ramps.js HEATMAP_STEPS, which
 * test/unit/components/heatmap.test.js holds this to).
 *
 * FIVE, which is the classed-choropleth default for the same reason it applies
 * here: enough stops that a cliff or a diagonal reads across the grid, few enough
 * that a reader can tell two adjacent cells apart without consulting a legend.
 * Four through eight all solve on every shipped palette; five is the pick.
 */
const RAMP_STEPS = 5;
const STOP_STEP = [1, 3, 5, 7, 9];

/**
 * THE `diverging` VARIANT: a SIGNED matrix (a change, a variance) painted on the theme's diverging ramp around zero.
 * Every cell takes one of all NINE steps (`--div-1..9`: 1 the negative end, 5 the neutral middle, 9 the positive end),
 * classed by shared/diverging.js `divStep` — symmetric equal intervals on one reach, so a −3 and a +3 sit on mirrored
 * steps and a cell within a ninth of the reach of zero paints the middle. Not quantiles: a diverging scale's claim is
 * the DISTANCE from the center, which quantiles would bend. The step rides on `data-div`, never `data-ramp`, so the
 * sequential rules and a finish's sequential table never reach a diverging cell.
 */
const DIV_CENTER = 0;

/**
 * How a cell's value prints: the family's mark formatter, and on a diverging matrix a `+` on every value above zero,
 * since the sign is what the chart is about (a negative already prints its minus). One formatter for the cell, the
 * fit check, the key and the description, so the number a reader sees and the one a screen reader hears agree.
 */
function valueFormatter(model) {
  const base = cart.markFormatter({ affix: model.affix, sig: 3 });
  return model.diverging ? (v) => (v > 0 ? `+${base(v)}` : base(v)) : base;
}

/** The attribute and step a cell's value paints: `data-div` on a diverging matrix, `data-ramp` (a stop's step) else. */
function paintOf(model, num) {
  if (model.diverging) return { attr: 'data-div', step: divStep(num, DIV_CENTER, model.reach) };
  return { attr: 'data-ramp', step: STOP_STEP[stepFor(num, model.breaks) - 1] };
}

/**
 * THE VALUE IS PRINTED IN THE CELL, and the ramp is quantized so that it can be.
 *
 * The family's rule is that labels and values sit on the canvas, never on the
 * colored mark — "so contrast is never at the mercy of a narrow band or a fill
 * ramp" (design/skills/chart-component.md). A heatmap is the member that has to
 * break it: intensity IS the encoding, and a reader who wants to know whether a
 * cell is 44 or 48 cannot get it from a tint. So the ramp is built to remove the
 * mercy rather than to ask for an exception.
 *
 * THE FIRST CUT ASKED FOR THE EXCEPTION AND FAILED. It printed the number on a
 * CONTINUOUS ramp and flipped its ink black/white at one crossover, derived on
 * one palette. Measured across all 33 palettes on both canvases, one crossover
 * left 318 cells below AA, worst 2.60:1, and a per-palette crossover cannot be
 * expressed: it is a NUMBER, `section.dark` flips `color-scheme` per slide, and
 * CSS has `light-dark()` for colors only.
 *
 * QUANTIZING IS WHAT SOLVES IT. Five stops instead of a continuum turn the
 * per-palette knowledge into COLORS, which `light-dark()` carries, and leave only
 * a handful of fills to solve an ink against. The theme carries both: each
 * `--seq-N` comes with an `--on-seq-N` solved on it, at 4.5:1 always and 7:1
 * wherever the fill allows (lib/palette/ramps.js `inkOn`; the gate is
 * test/unit/palette/ramps.test.js). This kernel only says which STEP a value is in.
 */
/**
 * Whether this cell's own formatted value can be PRINTED WHOLE.
 *
 * PER CELL, AND ON THE TEXT — not on the geometry, which is the mistake the
 * first cut made and which no gate caught. It tested `cellW >= 18 && cellH >= 12`,
 * and those are unreachable: the shared 320-unit box gives 20.90 units of cell at
 * MAX_COLS and 14.92 at MAX_ROWS, on every orientation, so the guard returned
 * true always and was dead code advertising itself as a guard.
 *
 * What it was supposed to stop happened anyway, one layer down. `buildValueLabel`
 * wraps at `maxLines: 1` and ELLIPSIZES what does not fit, reporting nothing — so
 * a twelve-column grid of seven-digit values printed `123…` in every cell. A
 * truncated number is worse than an absent one: `123…` still reads as a number,
 * and a reader has no way to know it is not the value. The intensity is already
 * carrying the reading, and the whole number is in the `<desc>`.
 *
 * So the question is the text's, per cell: does THIS string set whole at
 * `FS.value` in THIS cell. Measured with the substrate's own `measureLabel`, so
 * the answer comes from the same advance table that would do the truncating.
 *
 * THE ADVANCE IS THE PAINTED FACE'S, which the first cut got wrong. It took
 * `measureLabel`'s default — the flat 0.6 calibrated on the clean face — while
 * `.heatmap-value` sets `var(--font-body)`, and `drawing: sketch` re-points that at
 * a hand face that sets about 50% wider. Measured at 11 columns with five-digit
 * values: the guard estimated 21.0 units into a 22.91-unit cell and said yes;
 * the painted run came back 24.88 and adjacent values OVERLAPPED by 0.77 units.
 * Neither dropped nor truncated — overrun, which is the one outcome this
 * function exists to make impossible.
 *
 * AND THE PREDICATE IS `readsHandBody`, NOT `includes('sketch')`, which the
 * SECOND cut got wrong in the other direction. `drawing: sketch-headings` resolves to
 * `sketch sketch-headings`, and that token puts `--font-body` BACK on the clean
 * face while the headings stay hand-drawn. A `sketch` substring test therefore
 * measures the hand advance against clean glyphs — 50% too wide, so the guard
 * refuses, and because cell width is uniform it refuses for EVERY cell at once:
 * measured, a 12-column grid of four-digit values loses all 72 of its printed
 * numbers, silently, with the `<desc>` carrying only one peak per row. The family
 * already owns this predicate in `transform-utils`, put there when the inversion
 * lens caught quadrant and radar making the same mistake, and its docblock states
 * the rule this broke: ask which TOKEN a rule names, never which mode looks
 * hand-drawn. `gantt` reads the face off the slide for its tick advance for the
 * same reason; this now does the same, through the shared predicate.
 *
 * NO VERTICAL ARM. The first cut carried `cellH < FS.value * 1.6` — 11.2 units
 * against a minimum `cellH` of 14.92 at MAX_ROWS, on every orientation the
 * engine offers. Unreachable: the same dead-guard defect this function was
 * written to replace, at a LOOSER bound than the 12 it replaced. A guard that
 * cannot fire is worse than none, because it reads as protection. Height is
 * bounded by MAX_ROWS, which is where that constraint actually lives.
 */
function cellFitsValue(text, cellW, advance) {
  const m = measureLabel(text, { width: cellW, fontSize: FS.value, maxLines: 1, advance });
  return m.lines.length === 1 && m.lines[0] === text;
}

/**
 * Where the callouts and the key sit, chosen by measure (design note
 * 2026-10-20-callout-placement.md § 5). No fixed layout keeps the plot largest at every slide shape:
 * notes on the right keep 99% of it at 16:9 and 60% at 9:16, and notes below keep 100% at 9:16 and
 * 46% at 16:9. So each candidate is laid out whole, in a trial that leaves the render's ids and
 * label-drop report untouched, and the one that leaves the plot largest at the stage's shape wins.
 *
 * Callouts try the right first and the key its orientation's own side first, so a tie keeps today's
 * layout. A later candidate wins only by clearing `PLACEMENT_MARGIN` (below). A layout that draws
 * fewer callouts never beats one that draws more: a note is not dropped for a bigger grid. A figure
 * with neither callouts nor a key has nothing to choose and renders as it always did.
 */
function buildHeatmap(model, ctx = {}) {
  const hasCallouts = !!model.callouts?.length;
  const hasKey = !!model.bands;
  // On the chart form kernel a band key is placed by the kernel (layoutHeatmap), so only notes need a placement search.
  if (!hasCallouts && (!hasKey || (formActive() && !ctx.paneView))) return layoutHeatmap(model, ctx, {}).svg;
  const noteSides = model.calloutSide === 'beside' ? ['right'] : model.calloutSide === 'under' ? ['below'] : ['right', 'below'];
  return layer.choose({
    ctx,
    view: cart.viewFor(ctx.orientation, ctx.paneView, ctx.textScale, ctx.textCanvas),
    hasCallouts,
    hasKey,
    noteSides,
    // The trial lays out a copy so a losing layout leaves `model` alone; the winner is laid out once more on `model`.
    attempt: (at, final) => layoutHeatmap(final ? model : { ...model }, ctx, at),
  }).svg;
}

/**
 * One heatmap laid out for one placement. Returns the markup, how many callouts it drew, its plot's
 * area in viewBox units and the viewBox it was drawn in, which is what `buildHeatmap` ranks the
 * placements by.
 * @param {{callouts?: 'right'|'below', key?: 'right'|'below'}} place
 */
function layoutHeatmap(model, ctx, place) {
  let view = cart.viewFor(ctx.orientation, ctx.paneView, ctx.textScale, ctx.textCanvas);
  // ON THE CHART FORM KERNEL (chart-form.js) a band key is a tile under or beside the grid, whichever leaves the grid
  // larger, and the grid is laid out in what is left. Authored notes keep their own placement (callout-layer.js).
  const onForm = formActive() && !ctx.paneView && !model.callouts?.length;
  let fitted = null;
  let over = false;
  if (onForm) {
    // OVER CAPACITY (the owner's call, design note § 10): a grid whose names or numbers do not all print whole at their
    // role on the box is laid out on the least larger box, 10% at a time up to 2.5 times, and the page scales it. Checked
    // on measures before anything is drawn, so a trial reports no drop.
    const formBands = model.bands ? resolveLabelSet(deriveBands(model, valueFormatter(model)), model.bands) : null;
    const base = formBox();
    for (let k = 1; k <= 2.5 + 1e-9; k += 0.1) {
      const box = { w: base.w * k, h: base.h * k };
      fitted = formBands ? chartForm.arrangeKeyed({ rows: bandKeyRows(formBands), plot: { minW: 150, minH: 120 }, box }) : null;
      view = fitted ? { w: fitted.layout.plot.w, h: fitted.layout.plot.h } : box;
      over = k > 1 + 1e-9 || !!fitted?.over;
      if (gridPrintsWhole(model, view, ctx)) break;
    }
  }
  const { rows, cols } = model;
  // The advance of the face `.heatmap-value` will actually paint. Read once, off
  // the slide, so the fit math and the painted glyphs cannot desync — the seam
  // gantt's own tick advance documents.
  const advance = readsHandBody(ctx.classTokens || []) ? ADVANCE_HAND_TRACKED : ADVANCE;
  const fmtFit = valueFormatter(model);
  // What prints at a given left gutter: every cell value that sets in its cell, and
  // every column name that sets without an ellipsis. rowGutterFor spends gutter only
  // while this does not fall.
  // AUTHORED CALLOUTS take a lane on the right, and the grid gives up that width the way it gives
  // up its rail to a band key (calloutLane says why a grid's callouts cannot sit on the grid).
  const lane = calloutLane(model.callouts, view, { keyed: !!model.bands, side: place.callouts });
  const gut = lane ? { ...GUT, right: GUT.right + lane.reserve } : GUT;
  const printsAt = (left) => {
    const w = cart.plotBox({ view, gutter: { ...gut, left } }).w;
    const cw = (w - CELL_GAP * (cols.length - 1)) / cols.length;
    let n = 0;
    for (const c of cols) {
      const m = measureLabel(c, { width: cw + CELL_GAP, fontSize: FS.col, maxLines: 1 });
      if (!m.lines.some((l) => l.endsWith('\u2026'))) n++;
    }
    for (const r of rows) for (const cell of r.cells) if (cell && cellFitsValue(fmtFit(cell.num), cw, advance)) n++;
    return n;
  };
  const plot = cart.plotBox({ view, gutter: { ...gut, left: onForm ? rowGutterForm(rows, view) : rowGutterFor(rows, printsAt) } });
  // The formatter is needed BEFORE the plot is sized when a key is present, so
  // the band labels exist to measure. Built once and shared with the cells below.
  const fmtEarly = valueFormatter(model);
  const derived = model.bands ? deriveBands(model, fmtEarly) : null;
  const bands = derived ? resolveLabelSet(derived, model.bands) : null;
  // A step the author named that no cell reaches is DROPPED from the key — it
  // would paint a swatch for a tone nowhere on the slide. Dropping it silently is
  // what `label-set.js` explicitly disclaims, and it bit the first demo deck:
  // five severities were authored over a matrix whose quantiles used four steps,
  // one name vanished, and nothing said so. The ramp is cut per matrix, so an
  // author CANNOT predict this from the data alone — they have to be told.
  const unbound = derived ? unboundKeys(derived, model.bands) : [];

  // With a key, the grid gives up the rail it sits in. `keySvg` takes
  // the diagram's right edge and hands back the widened viewBox plus the offset
  // the diagram shifts by, so the two are laid out as one unit and a band swatch
  // can never drift from the row it keys.
  const cellW = (plot.w - CELL_GAP * (cols.length - 1)) / cols.length;
  const cellH = (plot.h - CELL_GAP * (rows.length - 1)) / rows.length;

  // Two consumers now: the printed value and the `<desc>`. One formatter, so the
  // number a reader sees and the number a screen reader hears cannot disagree.
  const fmt = valueFormatter(model);
  const parts = [];
  let belowBottom = -Infinity; // the lowest edge of notes set below the grid, once they are drawn

  // Column names along the TOP, not the bottom: a reader scans a matrix from
  // its top-left, and a column head printed below its column is read after the
  // data it labels.
  //
  // EMITTED DIRECTLY rather than through `buildCategoryLabels`, and the reason
  // is worth stating so nobody "simplifies" it back. That helper places an
  // x-axis label at `plot.y1 + gap` with `vAlign: 'hanging'`, i.e. hanging
  // DOWNWARD from below the plot — the only way to reach the top with it is a
  // negative gap of `-(plot.h + a line height)`, which is arithmetic that
  // happens to land rather than a placement anyone can read. `wrapSvgLabel` is
  // the same emitter the helper calls, so the wrapping and the ellipsis
  // behavior are identical; only the geometry is honest.
  const colBoxes = []; // the column names' extents, which a callout's badge must clear
  cols.forEach((label, i) => {
    const colLabel = wrapSvgLabel(label, {
      x: round(plot.x0 + i * (cellW + CELL_GAP) + cellW / 2),
      y: round(plot.y0 - 3),
      width: cellW + CELL_GAP,
      fontSize: FS.col,
      anchor: 'middle',
      vAlign: 'bottom',
      maxLines: 1,
      className: 'heatmap-col-label cart-cat',
      attrs: ' data-anima-role="label"',
      emitFontSize: false,
    });
    colBoxes.push({ left: colLabel.left, right: colLabel.right, top: colLabel.top, bottom: colLabel.bottom });
    parts.push(colLabel.svg);
  });

  // Row names in the left gutter. `pitch` is passed because the substrate's own
  // docblock is explicit that without it a long row name is CULLED rather than
  // ellipsized — and a dropped row name is invisible data loss, which the
  // family's census (chart-label-drop-census.test.js) holds the line on.
  parts.push(cart.buildCategoryLabels({
    plot,
    labels: rows.map((r) => r.label),
    center: (i) => plot.y0 + i * (cellH + CELL_GAP) + cellH / 2,
    width: plot.gutter.left - ROW_NAME_PAD,
    maxLines: 2,
    axis: 'y',
    pitch: cellH + CELL_GAP,
  }));

  // The slots a marked cell holds (every cell is the same size), so the key's swatches show the same marks.
  let cellSlots = null;
  // ALL OR NONE (owner, 2026-12-05): a grid prints its values only when every one of them fits its cell. Dropping
  // them one cell at a time mixed cells with a number and cells without on one grid, so one step read two ways.
  const printValues = rows.every((r) => r.cells.every((cell) => !cell || cellFitsValue(fmt(cell.num), cellW, advance)));
  rows.forEach((row, ri) => {
    const y = plot.y0 + ri * (cellH + CELL_GAP);
    row.cells.forEach((cell, ci) => {
      const x = plot.x0 + ci * (cellW + CELL_GAP);
      const geom = `x="${round(x)}" y="${round(y)}" width="${round(cellW)}" height="${round(cellH)}"`;
      if (!cell) {
        // The empty fill, carrying NO data-ramp. See the docblock: an unwritten
        // crossing is not a zero and must not read as the bottom of the ramp.
        parts.push(`<rect class="heatmap-cell heatmap-cell--empty" data-empty="${model.diverging ? 'div' : 'seq'}" ${geom}/>`);
        return;
      }
      const paint = paintOf(model, cell.num);
      // A diverging cell with no printed number has only its gray to show its distance from zero, so it carries its
      // side's marks (lib/plugins/chart-family/shared/diverging-marks.js): whole, clear of its edges, in the theme's `--div-N-mark` ink. A
      // printed number says the sign itself. The venue grows the marks to keep their size at its back row
      // (`ctx.markGrowth`); the canvas already prints `textScale` times larger, so they grow by what is left.
      parts.push(`<rect class="heatmap-cell" data-encodes="ramp" data-paint="fill" data-anima-role="region" ${paint.attr}="${paint.step}"`
        + ` data-mark="${ri * cols.length + ci}" data-label="${escAttr(`${row.label} · ${cols[ci]}`)}"`
        + ` data-value="${escAttr(cell.raw)}" ${geom}/>`);
      if (model.diverging && !printValues) {
        const marked = rectMarks(paint.step, { x, y, w: cellW, h: cellH }, (ctx.markGrowth || 1) / (ctx.textScale || 1), null, ri * cols.length + ci);
        if (marked.svg) { parts.push(marked.svg); cellSlots = marked.slots; }
      }
      // Whole grid, on the formatted strings — see printValues and cellFitsValue. A value
      // that would ellipsize is never printed as a misleading stub.
      const shown = fmt(cell.num);
      if (printValues) {
        // `data-ramp` again, on the TEXT this time: the cell carries it to pick a
        // fill, the label to pick the ink solved against that fill. One attribute,
        // two rules, no third place for them to disagree.
        parts.push(cart.buildValueLabel(shown, {
          x: x + cellW / 2,
          y: y + cellH / 2,
          anchor: 'middle',
          vAlign: 'middle',
          baseline: 'central',
          className: 'heatmap-value',
          fontSize: FS.value,
          width: cellW,
          // Linked to its own cell, so the number recedes with the cell under the chart hover and
          // the Present Guide instead of floating at full strength over a dimmed cell.
          extra: ` ${paint.attr}="${paint.step}" data-mark-for="${ri * cols.length + ci}"`,
        }));
      }
    });
  });

  // AUTHORED CALLOUTS — the legend plugin's anchored layout, in the lane calloutLane reserved
  // (lib/plugins/chart-family/shared/legend-svg.js). Drawn LAST, so a ring and its numbered
  // marker sit over the cell. A number ties each label to its cell; no line crosses the grid.
  if (lane) {
    // What a marker on a cell must never cover (legend-svg.js `laneSvg`): every value the grid
    // prints, padded a little; the row names, which end ROW_NAME_PAD left of the grid, with half a unit
    // to spare; each column name's own box, descenders included; and the lane and the space below the
    // grid. The strip
    // between the grid and its names is free: it is where a top-row or left-column cell's badge goes
    // (§ 18), and on a crowded grid it and the gaps between rows are the only space a badge has.
    const pad = FS.value * 0.15;
    const avoid = [
      { left: -Infinity, right: plot.x0 - ROW_NAME_PAD + 0.5, top: -Infinity, bottom: Infinity },
      { left: plot.x1, right: Infinity, top: -Infinity, bottom: Infinity },
      { left: -Infinity, right: Infinity, top: -Infinity, bottom: Math.min(...colBoxes.map((b) => b.top)) },
      { left: -Infinity, right: Infinity, top: plot.y1, bottom: Infinity },
      // Each column name's own box, descenders included, half a unit wider all round.
      ...colBoxes.map((b) => ({ left: b.left - 0.5, right: b.right + 0.5, top: b.top - 0.5, bottom: b.bottom + 0.5 })),
    ];
    rows.forEach((row, ri) => {
      row.cells.forEach((cell, ci) => {
      const shown = cell ? fmt(cell.num) : '';
      if (!cell || !printValues) return;
      const cx = plot.x0 + ci * (cellW + CELL_GAP) + cellW / 2;
      const cy = plot.y0 + ri * (cellH + CELL_GAP) + cellH / 2;
      const half = (shown.length * FS.value * advance) / 2 + pad;
      avoid.push({ left: cx - half, right: cx + half, top: cy - FS.value / 2 - pad, bottom: cy + FS.value / 2 + pad });
      });
    });
    const below = lane.side === 'below';
    const drawn = layer.laneSvg(model.callouts.map((e) => {
      const ri = Math.floor(e.mark / cols.length);
      const ci = e.mark % cols.length;
      const top = plot.y0 + ri * (cellH + CELL_GAP);
      const left = plot.x0 + ci * (cellW + CELL_GAP);
      return { ...e, target: { cx: left + cellW / 2, cy: top + cellH / 2, w: cellW, h: cellH, mark: e.mark, gutter: CELL_GAP } };
    }), {
      // Beside the grid the lane is a column on its right; below it the notes run the grid's width
      // from its left edge, as far as they need (the figure grows to hold them).
      x: below ? plot.x0 : plot.x1 + lane.gap,
      width: below ? plot.w : lane.width,
      // Under the grid the notes flow as the other charts' do: side by side, wrapping to a new row.
      flow: below,
      top: below ? plot.y1 + lane.gap : plot.y0,
      bottom: below ? Infinity : plot.y1,
      fontSize: lane.fontSize,
      markerHeight: calloutMarkerHeight(cellW, cellH),
      minMarkerHeight: MARKER_MIN_HEIGHT,
      minDigit: digitMin(),
      avoid,
    });
    parts.push(drawn.svg);
    if (below) {
      const rowHalf = layer.laneHeight(lane.fontSize) * 0.65;
      belowBottom = Math.max(...drawn.placed.filter(Boolean).map((p) => Math.max(p.box.bottom, (p.box.top + p.box.bottom) / 2 + rowHalf)));
    }
    // What the lane could not hold is named in the description as not drawn, never as a callout.
    model.droppedCallouts = model.callouts.filter((_, i) => !drawn.placed[i]);
    model.callouts = model.callouts.filter((_, i) => drawn.placed[i]);
  }

  // The figure grows by the notes below the grid, and a key beside or under the grid is laid out
  // around that whole unit. The key's type stays the size the figure's own height gives it (the
  // callouts' size), so the two read as one style whatever the unit's height has become.
  const unitH = Number.isFinite(belowBottom) ? Math.ceil(belowBottom + GUT.bottom) : view.h;
  // Past the callout lane when there is one: the lane belongs to the grid, the key sits beyond both.
  // The key wears the pattern when a cell does, so it keys what the grid shows.
  // The key's swatch shows its cells' checkerboard, at most four slots each way: a swatch is a fraction of a cell, and
  // a big cell's full count would shrink its marks to a smear.
  const keySlots = cellSlots && { nx: Math.min(cellSlots.nx, KEY_SLOTS), ny: Math.min(cellSlots.ny, KEY_SLOTS) };
  if (keySlots && bands) bands.forEach((b) => { b.marks = { step: Number(b.key), slots: keySlots }; });
  const key = bands && !fitted
    ? buildBandKey(bands, plot.x1 + (lane && lane.side === 'right' ? lane.reserve : 0), unitH, place.key === 'below' ? 'portrait' : 'landscape', (view.h / unitH) * (ctx.textScale || 1), layer.keyAspects(ctx))
    : null;
  // Every crossing, as a table a screen reader can walk — the `<desc>` above keeps the finding.
  const table = cart.buildSrDataTable({
    caption: 'Heatmap values', corner: '', cols,
    rows: rows.map((r) => ({ head: r.label, cells: r.cells.map((c) => (c ? fmt(c.num) : null)) })),
  });
  const out = fitted ? { w: r2(fitted.layout.w), h: r2(fitted.layout.h) } : key ? { w: key.viewW, h: key.viewH } : { w: r2(view.w), h: r2(unitH) };
  const form = (html) => (onForm ? html.replace('<svg ', `<svg data-chart-form="${over ? 'over' : 'fit'}" `) : html);
  const svg = fitted
    ? form(cart.buildSvgRoot({
      view: out,
      className: 'cart-svg heatmap-svg',
      title: 'Heatmap',
      desc: describe(model, fmt, bands, unbound),
      body: `<g transform="translate(${r2(fitted.layout.plot.x)} ${r2(fitted.layout.plot.y)})">${parts.join('')}</g>${fitted.keySvg(r2)}`,
    })) + table
    : key
    ? cart.buildSvgRoot({
      view: out,
      className: 'cart-svg heatmap-svg',
      title: 'Heatmap',
      desc: describe(model, fmt, bands, unbound),
      defs: key.defs,
      body: `<g transform="translate(${key.diagramDx} ${key.diagramDy})">${parts.join('')}</g>${key.body}`,
    }) + table
    : cart.buildSvgRoot({
      view: out,
      className: 'cart-svg heatmap-svg',
      title: 'Heatmap',
      desc: describe(model, fmt, bands, unbound),
      body: parts.join(''),
    }) + table;
  return { svg: fitted || !onForm ? svg : form(svg), w: out.w, h: out.h, plot: plot.w * plot.h, drawn: lane ? model.callouts.length : 0 };
}

/**
 * The lane an authored callout sits in, or null when the slide has none.
 *
 * WHY NOT ON THE GRID. A heatmap is the one chart with no free space: every cell is filled and
 * prints its number at its center. A label set on the grid covers a number, or sits on a fill it
 * cannot hold contrast against: dark body ink on the darkest step is unreadable. The usual answer is
 * a halo in the canvas color, and the CLI's vector PDF writer drops it (legend-svg.js). On the canvas
 * beside the grid, a bare label needs no help in any medium.
 *
 * SIZED TO THE WIDEST LABEL, within bounds: never less than a short word needs, never more than a
 * quarter of the figure, so the grid keeps three quarters of its width. A longer label wraps.
 * The sizing is the family's now (callout-layer.js `laneFor`), promoted when the second chart read
 * callouts; its floor, `FS.callout`, is `FS_FLOOR` there.
 */
// No callouts, no lane, and no need to load the half of the layer that sizes one.
const calloutLane = (callouts, ...rest) => (callouts?.length ? layer.laneFor(callouts, ...rest) : null);

/**
 * A callout marker's height, from the cell it marks: a share of the cell's shorter side, so a dense
 * grid gets small markers and a roomy one larger (owner, design note § 18), held between a floor that
 * keeps the shape a shape (measured: the most a crowded grid's top row leaves under its column names)
 * and a ceiling, the lane marker's own height, so a cell's marker is never larger than its label's. Its digit
 * prints only at `digitMin()` or more; below that the shape goes alone. The legend kernel steps the
 * height down toward the floor when the figure has no room for it.
 */
const MARKER_MIN_HEIGHT = layer.MARKER_MIN_HEIGHT;
const digitMin = () => FS.callout * 0.5;
// The ceiling is the lane marker at the floor size, whatever size the lane sets its words at.
const calloutMarkerHeight = (cellW, cellH) => layer.markerHeightFor([{ w: cellW, h: cellH }], FS.callout);
/**
 * The accessible description — the chart's FINDING, now that the marks are
 * `aria-hidden` (cartesian.js § ariaHiddenMarks). Every crossing rides the
 * screen-reader-only table `buildHeatmap` appends (cartesian.js
 * `buildSrDataTable`), so this can stay the summary it is meant to be.
 *
 * It states the RELATIONSHIP a heatmap exists to show — where the value
 * concentrates — rather than reciting every crossing. A 10x12 matrix is 120
 * numbers, and a reader made to hear all of them has been handed the raw data
 * instead of the finding. Each row is summarized by its own peak, and the
 * matrix's high and low corners are named outright.
 *
 * AND IT NAMES WHAT THE CAP CUT. `parseHeatmap` fills `overflowCols`/`overflowRows`
 * under a docblock promising the author is "told which crossings did not make it
 * rather than quietly losing them" — and for one commit NOTHING READ THEM. Not
 * this function, not the markup, not the CLI: a 14-column deck lost two columns of
 * authored data with no signal anywhere, in the component whose own PR opens on a
 * chart silently deleting an author's data. `bar` and `line` already had the
 * sentence ("Not shown, past the six-series limit: …"); this is the same sentence
 * for the two axes a matrix can overflow on.
 */
function describe(model, fmt, bands, unbound) {
  const { rows, cols } = model;
  const callouts = describeCallouts(model);
  const lines = rows.map((r) => {
    const best = r.cells.reduce((acc, c, i) => (c && (!acc || c.num > acc.c.num) ? { c, i } : acc), null);
    if (!best) return `${r.label}: no values`;
    return `${r.label} peaks at ${cols[best.i]}, ${fmt(best.c.num)}`;
  });
  const missing = rows.reduce((n, r) => n + r.cells.filter((c) => !c).length, 0);
  const gap = missing
    ? ` ${missing} crossing${missing === 1 ? ' carries' : 's carry'} no value.`
    : '';
  // The column and row descriptions (`{> …}` in a header cell, the `{>}` column): an author's words about an axis
  // reach a screen reader here, as a callout's do below.
  const said = cols.map((c, i) => (model.colNotes?.[i] ? `Column ${c}: ${model.colNotes[i]}` : ''))
    .concat(rows.map((r) => (r.note ? `Row ${r.label}: ${r.note}` : '')))
    .filter(Boolean);
  const axes = said.length ? ` ${said.join('. ')}.` : '';
  const cut = [];
  if (model.overflowCols?.length) cut.push(`columns ${model.overflowCols.join(', ')}`);
  if (model.overflowRows?.length) cut.push(`rows ${model.overflowRows.join(', ')}`);
  const over = cut.length ? ` Not shown, past the grid's ${MAX_ROWS}-by-${MAX_COLS} limit: ${cut.join('; ')}.` : '';
  // A key a reader cannot SEE still has to reach them: the bands are named in
  // the description or the legend is decoration for sighted readers only.
  const scale = bands?.length
    ? ` Bands: ${bands.map((b) => b.label).join('; ')}.`
    : '';
  const lost = unbound?.length
    ? ` Named but unused, so not keyed: step${unbound.length === 1 ? '' : 's'} ${unbound.join(', ')}.`
    : '';
  const signed = model.diverging ? ` Colored by sign around ${fmt(DIV_CENTER)}: below it one hue, above it the other.` : '';
  return `${rows.length} rows by ${cols.length} columns, `
    + `${fmt(model.min)} to ${fmt(model.max)}.${signed} ${lines.join('; ')}.${gap}${axes}${over}${scale}${lost}${callouts}`;
}

/**
 * The callouts, for the `<desc>`: an anchored label sits inside the chart's `aria-hidden` group, so
 * the description is the one route a screen reader has to it (legend note § 7 rule 4), and it says
 * each label's detail too. A callout whose `for=` names no cell is not drawn, and the description
 * says so rather than losing it silently.
 */
function describeCallouts(model) {
  const { cols } = model;
  const shown = (model.callouts || []).map((e) => {
    const row = model.rows[Math.floor(e.mark / cols.length)];
    const where = `${row.label} · ${cols[e.mark % cols.length]}`;
    return `${e.text} (${where})${e.detail ? `: ${e.detail}` : ''}`;
  });
  const lost = (model.unplacedCallouts || []).map((e) => (e.layout === 'anchored'
    ? `"${e.text}" (${targetText(e.for)}, which names no cell)`
    : `"${e.text}" (a ${e.layout} legend, which a heatmap does not draw yet)`));
  const crowded = (model.droppedCallouts || []).map((e) => `"${e.text}" (no room for it)`);
  const capped = (model.cappedCallouts || []).map((e) => `"${e.text}" (past the ${MAX_ANCHORED}-callout limit)`);
  const notDrawn = lost.concat(crowded, capped);
  return (shown.length ? ` Callouts: ${shown.join('; ')}.` : '')
    + (notDrawn.length ? ` Not drawn: ${notDrawn.join('; ')}.` : '');
}

/**
 * Resolve the slide's anchored legends against the matrix: each entry's `for=` becomes the cell's
 * `data-mark` index (lib/core/legend.js `gridTarget`), or the entry is set aside to be reported. A
 * `key` legend is not the heatmap's to draw in Wave 0, and is reported the same way.
 */
function resolveCallouts(model, legends, off = false) {
  const callouts = [];
  const unplaced = [];
  const rowLabels = model.rows.map((r) => r.label);
  for (const legend of legends) {
    for (const e of legend.entries) {
      const mark = legend.layout === 'anchored' && e.for !== undefined ? gridTarget(e.for, rowLabels, model.cols) : -1;
      if (mark >= 0) callouts.push({ ...e, mark });
      else unplaced.push({ ...e, layout: legend.layout });
    }
  }
  // CALLOUTS OFF (the author's `callout: off` / `no-callout`, or a host that switched the plugin off):
  // the callouts are not drawn or described, so the slide reads as if the line were not there. Their details still join the
  // cells' cards and speaker notes (cellMarks), so the words the author wrote are not lost.
  // THE CAP: six callouts, one per marker shape, the first six as written (lib/core/legend.js
  // `MAX_ANCHORED`). The rest are listed in the description as not drawn; `lint:deck` warns on them.
  model.callouts = off ? [] : callouts.slice(0, MAX_ANCHORED);
  model.cappedCallouts = off ? [] : callouts.slice(MAX_ANCHORED);
  model.hiddenCallouts = off ? callouts : [];
  model.unplacedCallouts = unplaced;
}

/**
 * Are callouts switched off for this slide? The author's register (`callout: off` in the front matter
 * stamps `no-callout` on every slide; a slide's own `with-callout` wins, lib/core/register-factory.js)
 * or the host's plugin switch (`--disable-plugin callout`).
 */
function calloutsSwitchedOff(ctx) {
  return calloutsOff({ tokens: ctx.classTokens || [], pluginsOff: ctx.pluginsOff || null });
}

/**
 * The set of bands, named by the chart itself — the DERIVED label set.
 *
 * WHY A VALUE RANGE AND NOT A WORD. Naming the stops hot/warm/cold is the
 * obvious default and it is wrong here three times over. The ramp has FIVE
 * stops, not three. Polarity is unknowable — high retention is good, high churn
 * is bad, and the same component serves both — so "hot" asserts a reading the
 * kernel cannot derive. And the bands are QUANTILE-cut per matrix (`rampBreaks`),
 * so a word names different numbers on every slide while a range does not lie
 * about that. A range also answers the one question the printed cell values
 * cannot: why are these two cells the same color?
 *
 * Words stay available — that is what the author's set is for; this is only the
 * spine it merges onto.
 *
 * The boundaries are LOWER-INCLUSIVE, matching `stepFor` (`num >= breaks[i]`
 * advances a step), so the ends read `<` and the interior reads as a span.
 *
 * A FLAT matrix has no boundaries at all, so it has one band and no range to
 * print — `stepFor` puts every cell on the middle step, and the honest label is
 * the single value every cell carries.
 */
function deriveBands(model, fmt) {
  const { breaks } = model;
  const values = model.rows.flatMap((r) => r.cells.filter(Boolean).map((c) => c.num));
  if (!values.length) return [];

  // THE LABEL IS THE VALUES THE BAND ACTUALLY HOLDS, not its cut boundaries, and
  // that is a correctness fix rather than a nicety. The boundaries are half-open
  // — `stepFor` advances on `num >= breaks[i]` — so printing `breaks[i-1]–breaks[i]`
  // as a closed range puts the upper boundary in the label of the band BELOW the
  // one that paints it. On the shipped gallery slide that read "41–48" for band 1
  // while the cell showing 48 painted band 2, and "69–100" for band 4 while 100
  // painted band 5. For a key whose whole purpose is "why are these two cells the
  // same color?", answering with a range the reader can see contradicted on the
  // slide is worse than no key.
  //
  // Reading the extremes off the cells removes the ambiguity instead of papering
  // over it: every number in the label is a number actually on the slide, and a
  // band nobody's data reaches simply does not appear (the rule `roadmap`'s status
  // key already follows — one chip per state ACTUALLY present).
  const seen = new Map();
  // A diverging matrix's band is its STEP of the nine (1..9); a sequential one's is its stop (1..5), painting the
  // stop's step. Each band carries the attribute its swatch paints by (`swatch`), so the key cannot drift from its cells.
  const keyOf = (num) => (model.diverging ? paintOf(model, num).step : stepFor(num, breaks));
  const swatchOf = (n) => (model.diverging ? ` data-div="${n}"` : ` data-ramp="${STOP_STEP[n - 1]}"`);
  for (const num of values) {
    const step = keyOf(num);
    const band = seen.get(step);
    if (!band) seen.set(step, { lo: num, hi: num });
    else { if (num < band.lo) band.lo = num; if (num > band.hi) band.hi = num; }
  }

  // A diverging key reads top to bottom from the positive end to the negative one, as its map's key does.
  const order = model.diverging
    ? Array.from({ length: DIV_STEPS }, (_, i) => DIV_STEPS - i)
    : Array.from({ length: RAMP_STEPS }, (_, i) => i + 1);
  return order
    .filter((n) => seen.has(n))
    .map((n) => {
      const { lo, hi } = seen.get(n);
      // A band holding one distinct value names it once rather than as a range
      // against itself — the case a flat or narrow matrix reaches constantly.
      // A NEGATIVE bound switches the separator to a word: an en-dash between
      // signed numbers reads as `−10–−5`, where the range dash and the minus are
      // the same stroke twice. A delta or variance matrix is an ordinary use.
      const a = fmt(lo);
      const b = fmt(hi);
      const label = a === b ? a : `${a}${lo < 0 || hi < 0 || model.diverging ? ' to ' : '–'}${b}`;
      return { key: String(n), label, swatch: swatchOf(n) };
    });
}

/**
 * The key beside the grid: one row per ramp band, in ramp order.
 *
 * THE SWATCH CARRIES A CLASS AND A STEP, NOT A FILL. A heatmap cell's color is
 * the stylesheet's `--seq-N` for its `[data-ramp]` step, repainted by a chart
 * finish's step table, so handing the swatch the cell's own class and step makes
 * it inherit the very rules its cells paint by, finish included, and the key
 * cannot drift from the grid it keys.
 */
/** The band key's rows: each swatch takes its cell's own class and step, as `buildBandKey` says why. */
function bandKeyRows(bands) {
  return bands.map((b) => ({
    swatchClass: 'heatmap-cell',
    // A marked grid's key shows each band's marks, in its cells' checkerboard capped at four slots each way.
    marks: b.marks || null,
    // The mark contract, so a chart finish repaints the band key with the cells it keys.
    swatchAttrs: `${b.swatch || ` data-ramp="${STOP_STEP[Number(b.key) - 1]}"`} data-encodes="ramp" data-paint="fill"`,
    label: b.label,
  }));
}

function buildBandKey(bands, diagramRight, diagramHeight, orientation, fontScale = 1, aspects) {
  return keySvg({
    aspects,
    rows: bandKeyRows(bands),
    diagramRight,
    diagramHeight,
    hasValues: false,
    orientation,
    fontScale,
    // The bands are short numeric ranges, so the key is centered by what they
    // actually ink rather than by the category-name column the kernel reserves.
    fitLabels: true,
  });
}

const round = (n) => Math.round(n * 100) / 100;
const r2 = (n) => Number(n.toFixed(2));
const escAttr = (t) => String(t == null ? '' : t)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The marks a detail-carrying cell contributes, in `data-mark` order.
 *
 * `data-mark` is assigned over the WHOLE grid, row-major and including the
 * crossings nobody measured, because that is the index the rendered `<rect>`
 * carries — the reveal layer looks a template up by it, so the two have to be
 * counted the same way. An unmeasured crossing takes its index and carries no
 * detail, which `detailPayload` emits as nothing.
 */
function cellMarks(model) {
  const marks = [];
  // A callout's detail joins its cell's, after the cell's own note: one card, one speaker-note line
  // per cell, so the PDF and the hover card carry the callout's words (legend note § 7 rule 3).
  const calloutDetail = new Map();
  // A callout past the cap is not drawn, and its words still reach the cell, as they do with the legend off.
  for (const e of [...(model.callouts || []), ...(model.cappedCallouts || []), ...(model.hiddenCallouts || [])]) {
    if (!e.detail) continue;
    calloutDetail.set(e.mark, [calloutDetail.get(e.mark), `${e.text}: ${e.detail}`].filter(Boolean).join(' '));
  }
  for (const [ri, row] of model.rows.entries()) {
    model.cols.forEach((col, i) => {
      const cell = row.cells[i];
      const detail = [cell?.detail || row.cellNotes?.[i], calloutDetail.get(ri * model.cols.length + i)].filter(Boolean).join(' ');
      marks.push(detail
        ? { label: `${row.label} · ${col}`, valueRaw: cell?.raw || '', detail }
        : {});
    });
  }
  return marks;
}

/**
 * The same marks with the detail escaped AND wrapped in an `<li>`, for the
 * MARKUP surface only.
 *
 * THE `<li>` IS THE FAMILY'S CONTRACT, not decoration. The reveal layer reads a
 * mark's card out of the template with
 * `tpl.content.querySelectorAll('li')` (docs/src/playground/chart-interact.js
 * `reveal()`): the first `<li>` is the card's body, the rest join as its meta. A
 * template holding bare text yields ZERO list items, so `body` and `meta` both
 * come back empty — and an empty body is exactly what that layer reads as `lean`,
 * the compact value-only tooltip a mark with no authored detail gets. The
 * annotation does not error, it silently DISAPPEARS on every live surface while
 * still reading correctly in the PDF, because `detailNote` has its own
 * bare-text fallback and never needed the wrapper.
 *
 * Every other member already hands `detailPayload` a run of `<li>`s, by one of two
 * routes: most (funnel, map, quadrant, radar, scatter, gantt, bullet, waterfall) lift
 * the inner HTML of an authored sublist through `markDetail.splitDetail`, where the
 * `<li>`s come free; five more (bar, line, stacked-bar, slope, state-chart) build the
 * `<li>` string themselves. Either way the shape arrives. A heatmap cell has neither —
 * a table cell cannot nest a sublist — so this is where it is put back. (An earlier
 * draft of this note said every member lifts a sublist, which is the right conclusion
 * from the wrong mechanism; the heatmap was still the only bare-text caller.)
 *
 * `detailPayload` interpolates `detail` straight into markup, which is right for
 * every other member — pie, map, quadrant, radar and the rest hand it an authored
 * sublist that markdown-it already rendered, where `<` is still `&lt;`. A heatmap
 * cell does not come through that path: `readCell` runs `plainText`, which DECODES
 * entities back to raw characters so the note reads as prose. Handing the decoded
 * string on unescaped made an annotation a live HTML sink — an authored
 * `` `# </template><img src=x onerror=…>` `` escaped its template and executed in
 * the exported .html (proved in a real browser: document.title became PWNED).
 *
 * THE NOTE KEEPS THE RAW TEXT, and the split is the point. `detailNote` flattens
 * tags and then decodes entities, so handing it pre-escaped text would put the raw
 * markup back into the comment it builds. That comment is inert today — it is a
 * comment, and notes-core escapes it again when it lifts it into the slide's
 * `<aside>` (measured) — but relying on two downstream behaviors to keep a sink
 * closed is how the first version of this got it wrong. Escaping exactly at the
 * surface that needs it leaves neither path depending on the other.
 */
function markupMarks(marks) {
  return marks.map((m) => (m.detail ? { ...m, detail: `<li>${escHtml(m.detail)}</li>` } : m));
}

/**
 * The matrix as the author wrote it, on the figure, for the fluid viewer's reader
 * (lib/runtime/chart-readers/heatmap.js). The drawing holds each measured cell's value as
 * written and marks each hole (`heatmap-cell--empty`), but a row or column name is
 * painted ellipsized or not at all, and the band set, the descriptions and the names past the
 * grid's cap reach only the `<desc>`. So each is recorded here, as JSON of decoded text:
 * `data-cols` and `data-rows` (the names), `data-col-notes` and `data-row-notes` (the
 * descriptions, only when there is one), `data-bands` (the author's set, `[key, label]` per
 * entry, only when there is one) and `data-cut-cols` / `data-cut-rows` (the names past the cap).
 * Attributes only: nothing here changes a pixel.
 */
function sourceAttrs(model) {
  const json = (name, v) => ` ${name}="${escAttr(JSON.stringify(v))}"`;
  let out = json('data-cols', model.cols) + json('data-rows', model.rows.map((r) => r.label));
  if (model.colNotes.some(Boolean)) out += json('data-col-notes', model.colNotes);
  if (model.rows.some((r) => r.note)) out += json('data-row-notes', model.rows.map((r) => r.note));
  if (model.bands?.length) out += json('data-bands', model.bands.map((b) => [b.key, b.label]));
  if (model.overflowCols.length) out += json('data-cut-cols', model.overflowCols);
  if (model.overflowRows.length) out += json('data-cut-rows', model.overflowRows);
  return out;
}

function transformSection(html, ctx) {
  const c = ctx || {};
  // DECIDE BEFORE TOUCHING THE MARKUP. Lifting the author's set first and then
  // discovering there is no matrix to draw deleted a paragraph off a slide that
  // rendered no heatmap at all — content loss, against the family's "leave the
  // markup alone" pass-through contract. So the table is parsed against the
  // ORIGINAL html, and nothing is removed until a chart is certain.
  const ext = extractFirstTable(html);
  if (!ext) return html;
  if (!parseHeatmapTable(ext.full)) return html;

  // The key is OPT-IN, and deliberately so: every shipped heatmap was composed
  // without a rail, the printed cell values already carry magnitude, and a key
  // costs about a quarter of the grid's width. An author asks for it either by
  // naming the bands (an inline set) or by adding the `scale` token to get the
  // derived ranges.
  const lifted = liftLabelSet(html);
  const wants = !!lifted.set || (c.classTokens || []).includes('scale');
  // The slide's `@callout{…}` paragraphs (and pre-split `@legend{…}` ones), lifted the same way: a
  // callout names a cell and draws on the grid (resolveCallouts). No such paragraph, no change to a
  // byte of the output.
  const legends = liftLegends(lifted.set ? lifted.html : html);
  return spliceFirstTable(legends.html, (found) => {
    const model = parseHeatmapTable(found.full);
    if (!model) return null;
    const diverging = (c.classTokens || []).includes('diverging');
    // A label set keys the five SEQUENTIAL bands (the manifest's `labelSet`), so on a diverging matrix it would rename
    // a step it does not mean; that key names each step by the values it holds, and nothing else.
    if (wants) model.bands = (diverging ? null : lifted.set) || [];
    if (diverging) {
      model.diverging = true;
      model.reach = divReach(model.rows.flatMap((r) => r.cells.filter(Boolean).map((x) => x.num)), DIV_CENTER);
    }
    if (legends.legends.length) {
      resolveCallouts(model, legends.legends, calloutsSwitchedOff(c));
      // The author's `side=` pins the notes; with none, the grid keeps its own choice by plot size.
      model.calloutSide = legends.legends.find((g) => g.side)?.side ?? null;
    }
    // One authored annotation, two surfaces, from one source (mark-detail.js):
    // an inert <template> the reveal layer shows on hover, and the slide's
    // speaker note so the static PDF keeps the same words. Both empty when no
    // cell carries an annotation, so an un-annotated heatmap is byte-identical.
    const marks = cellMarks(model);
    const payload = markDetail.detailPayload(markupMarks(marks));
    const note = markDetail.detailNote(marks);
    return `<div class="heatmap-figure"${sourceAttrs(model)}>${buildHeatmap(model, c)}${payload}</div>${note}`;
  });
}

module.exports = {
  transformSection, parseHeatmapTable, readCell, buildHeatmap, layoutHeatmap, stepFor, rampBreaks,
  deriveBands, liftLabelSet, cellMarks, markupMarks, resolveCallouts, chartBoxAspect: layer.chartBoxAspect, stageAspects: layer.stageAspects,
  FS, GUT, CELL_GAP, MAX_COLS, MAX_ROWS, RAMP_STEPS, STOP_STEP, DIV_CENTER, paintOf,
};
