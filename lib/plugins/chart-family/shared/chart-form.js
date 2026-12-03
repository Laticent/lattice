/**
 * chart-form.js — THE CHART FORM KERNEL: a chart is a Lattice. The chart box is carved into cells (the plot, its
 * key, its notes), each piece declares how small it can be drawn with its text at role size and how it reflows,
 * and this one placer arranges them. engineering/decisions/2026-11-10-chart-form.md is the design; § 2.3 is the
 * search this file runs.
 *
 * THE SCALE IS KNOWN BEFORE ANYTHING IS DRAWN. A chart on a phone page draws on a canvas the shape of its box,
 * `formBox()` drawing units across the box's 972 page px, so one unit prints at a fixed number of page px and a
 * role's size in units is known up front (chart-roles.js `roleU`). Every piece is placed INSIDE that canvas, so
 * the drawing never outgrows its box and is never scaled down. That is what retires the dispatch's fixed-point
 * solve for a kind on the kernel: nothing is drawn twice to learn its own size.
 *
 * THE SEARCH (`arrange`). Each tile (a key, a list of notes) may sit UNDER the plot, across the box's width, or
 * BESIDE it, in a column to its right. For every combination the kernel asks each tile for its form at the room
 * it gets (a key: one, two or three columns, names wrapped at spaces), gives the plot what is left, and keeps,
 * in order: an arrangement where every tile fits with every name whole; the largest plot; the fullest box.
 *
 * Pure, no DOM. The state below is set for exactly one chart's drawing (rendering is synchronous).
 */

const { wrapWords, textWidth } = require('./text-measure');
const { emitRows, KEY_METRICS } = require('./legend-svg-key');

const { FORM_W, withForm, formBox, formActive } = require('./chart-form-state');
const { roleU } = require('./chart-roles');

/**
 * Arrange a plot and its tiles in a box.
 *
 * @param {object} o
 * @param {{w:number,h:number}} o.box       the canvas, drawing units
 * @param {number} [o.gap]                  the space between two cells
 * @param {{minW?:number,minH?:number,aspect?:{min:number,max:number}}} [o.plot]  the plot's floor, and, for a
 *        plot that keeps its shape (a pie, a map, a grid of square cells), the width-over-height range it may take
 * @param {Array<{id:string, sides?:string[], under?:(w:number)=>object|null, beside?:(h:number,maxW:number)=>object|null}>} [o.tiles]
 *        each tile's forms: `under(w)` returns `{h, ...}` for a form across width `w`, `beside(h, maxW)` returns
 *        `{w, h, ...}` for a form no taller than `h`; null when the tile cannot be drawn there with every name whole
 * @param {number} [o.besideMax=0.5]        the widest a column beside the plot may be, a share of the box
 * @returns {null | { plot:{x,y,w,h}, cells:Object<string,{x,y,w,h,side,form}>, w:number, h:number, sides:Object }}
 *          null when no arrangement fits every tile: the kind takes its next form (§ 3 of the design)
 */
function arrange({ box, gap = 8, plot = {}, tiles = [], besideMax = 0.5 }) {
  const minW = plot.minW || 0;
  const minH = plot.minH || 0;
  const combos = [[]];
  for (const t of tiles) {
    const sides = (t.sides || ['under', 'beside']).filter((s) => (s === 'under' ? t.under : t.beside));
    const next = [];
    for (const c of combos) for (const s of sides) next.push([...c, s]);
    combos.splice(0, combos.length, ...next);
  }
  const cands = [];
  for (const combo of combos) {
    const forms = {};
    let ok = true;
    // UNDER: stacked under the plot, each across the whole width.
    let underH = 0;
    tiles.forEach((t, i) => {
      if (!ok || combo[i] !== 'under') return;
      const f = t.under(box.w);
      if (!f) { ok = false; return; }
      forms[t.id] = { ...f, side: 'under' };
      underH += f.h + gap;
    });
    if (!ok) continue;
    const regionH = box.h - underH;
    // BESIDE: one column at the plot's right, as tall as the plot region.
    let colW = 0;
    let left = regionH;
    tiles.forEach((t, i) => {
      if (!ok || combo[i] !== 'beside') return;
      const f = t.beside(left, box.w * besideMax);
      if (!f) { ok = false; return; }
      forms[t.id] = { ...f, side: 'beside' };
      colW = Math.max(colW, f.w);
      left -= f.h + gap;
    });
    if (!ok) continue;
    const regionW = box.w - (colW ? colW + gap : 0);
    if (regionW < minW || regionH < minH) continue;
    let pw = regionW;
    let ph = regionH;
    // A plot that sizes itself (a grid of cells with a crowding floor): `fit(w, h)` returns the box it draws in, no
    // bigger than the region, or null when it cannot be drawn there.
    if (plot.fit) {
      const f = plot.fit(pw, ph);
      if (!f) continue;
      pw = Math.min(pw, f.w);
      ph = Math.min(ph, f.h);
    }
    if (plot.aspect) {
      const r = pw / ph;
      if (r > plot.aspect.max) pw = ph * plot.aspect.max;
      else if (r < plot.aspect.min) ph = pw / plot.aspect.min;
    }
    // A plot height cap (a chart that reads worse stretched, such as a bar chart's rows) is the kind's to set.
    if (plot.maxH && ph > plot.maxH) ph = plot.maxH;
    const area = pw * ph;
    const filled = area + Object.values(forms).reduce((s, f) => s + (f.w || box.w) * f.h, 0);
    cands.push({ combo, forms, pw, ph, colW, area, filled });
  }
  if (!cands.length) return null;
  // The largest plot; within 3% of it, the fuller box (then the larger plot). Two passes, so the choice does not depend
  // on the order the combinations are tried in: compared pairwise as they came, plots of 100, 98 and 96, each one
  // fuller, chose 96, and the same three in reverse chose 100.
  const most = Math.max(...cands.map((c) => c.area));
  const best = cands.filter((c) => c.area >= most * 0.97).reduce((a, c) => (c.filled > a.filled || (c.filled === a.filled && c.area > a.area) ? c : a));
  const { forms, pw, ph, colW } = best;
  // Place: the plot and its side column centered as a row; the under tiles stacked straight under the plot.
  const rowW = pw + (colW ? gap + colW : 0);
  const x0 = Math.max(0, (box.w - rowW) / 2);
  const cells = {};
  let besideY = 0;
  let bottom = ph;
  for (const t of tiles) {
    const f = forms[t.id];
    if (f.side !== 'beside') continue;
    cells[t.id] = { x: x0 + pw + gap, y: besideY, w: f.w, h: f.h, side: 'beside', form: f };
    besideY += f.h + gap;
    bottom = Math.max(bottom, besideY - gap);
  }
  let y = bottom;
  for (const t of tiles) {
    const f = forms[t.id];
    if (f.side !== 'under') continue;
    y += gap;
    cells[t.id] = { x: 0, y, w: box.w, h: f.h, side: 'under', form: f };
    y += f.h;
  }
  return {
    plot: { x: x0, y: 0, w: pw, h: ph },
    cells,
    w: box.w,
    h: Math.min(box.h, y),
    sides: Object.fromEntries(tiles.map((t) => [t.id, forms[t.id].side])),
  };
}

/**
 * A KEY tile: a list of rows (a marker, a name, an optional value), laid out in one to `maxCols` columns, names
 * wrapped at spaces and never mid-word. Shared by every kind on the kernel, so a key reads one way everywhere.
 *
 * @param {object} o
 * @param {Array<{label:string, value?:string}>} o.rows   in reading order; columns fill top to bottom
 * @param {number} o.fs           the key role's size, drawing units
 * @param {number} o.markerW      the marker's width plus its gap to the name
 * @param {number} [o.markerH=0]  the marker's height, when it is taller than one line (a numbered circle)
 * @param {number} [o.maxCols=3]
 * @param {number} [o.lh=1.16]    line height / fs
 * @param {number} [o.rowGap=0.5] space between rows / fs
 * @param {number} [o.colGap=1.6] space between columns / fs
 * @param {object} [o.text]       textWidth options for the names (weight, face)
 * @param {number} [o.headFs]     a `{ head: true }` row's size (default `fs`): a heading sets across the key's whole
 *                                width above its group's entries, at weight 600, in either form
 */
function keyTile(opts) {
  const { rows, fs, lh = 1.16, rowGap = 0.5, text = {}, headFs = fs } = opts;
  if (!rows.some((r) => r.head)) return keyBody(opts);
  // A HEADING (the bar a key's values read, a map's continent) is not an entry: it opens a GROUP. The heading takes a
  // line of its own across the key, wrapping at spaces, and its entries lay out under it in their own columns; groups
  // stack top to bottom, so a heading never strands at the foot of a column. Entries before the first heading are a
  // group with no heading.
  const groups = [];
  for (const r of rows) {
    if (r.head || !groups.length) groups.push({ head: r.head ? r : null, rows: [] });
    if (!r.head) groups[groups.length - 1].rows.push(r);
  }
  // One value width and one name width for every group: at a width, groups with the same column count take the same
  // column, so a value reads at the same place under each heading.
  const entries = rows.filter((r) => !r.head);
  const valueW = entries.reduce((m, r) => Math.max(m, r.value != null ? textWidth(String(r.value), fs, { ...text, weight: 700 }) : 0), 0);
  const natural = Math.max(0, ...entries.map((r) => textWidth(r.label, fs, text)));
  const GAP = fs * rowGap;
  const bodyOf = (g, more) => g.rows.length ? keyBody({ ...opts, ...more, rows: g.rows, valueW, natural }) : null;
  const bodies = groups.map((g) => bodyOf(g));
  const headAt = (head, w) => {
    const wr = wrapWords(head.label, w, headFs, { ...text, weight: 600 });
    return wr.fits ? { lines: wr.lines, w: wr.widest, h: wr.lines.length * headFs * lh + GAP } : null;
  };
  /** Stack the groups `idx` top to bottom, each heading laid at width `w` over its body's form (`forms[i]` for group i);
   *  null when any piece does not fit. */
  const stack = (idx, w, forms) => {
    let y = 0;
    let wide = 0;
    let first = null;
    const placed = [];
    for (const [k, i] of idx.entries()) {
      const g = groups[i];
      if (k) y += GAP;
      if (g.head) {
        const hd = headAt(g.head, w);
        if (!hd) return null;
        placed.push({ ...g.head, headFs, lines: hd.lines, h: hd.h - GAP, x: 0, y });
        // A heading with no entries under it keeps no gap below it: the next group's gap follows.
        y += g.rows.length ? hd.h : hd.h - GAP;
        wide = Math.max(wide, hd.w);
      }
      const f = forms[i];
      if (!g.rows.length) continue;
      if (!f) return null;
      first ??= f;
      // Each entry carries its group's column width: the value column sits at the column's right edge.
      placed.push(...f.placed.map((r) => ({ ...r, colW: f.colW, y: r.y + y })));
      y += f.h;
      wide = Math.max(wide, f.w);
    }
    if (!first) return { cols: 1, colW: wide, h: y, w: wide, columns: [], placed, textW: wide, lh: fs * lh, gap: GAP, valueW, markerW: opts.markerW };
    return { ...first, h: y, w: wide, placed };
  };
  const all = groups.map((_, i) => i);
  if (groups.length === 1) {
    // One group: the heading at the width the key may take, its body under it at the height left.
    const [g] = groups;
    return {
      under: (w) => stack(all, w, [bodies[0]?.under(w)]),
      beside(h, maxW) {
        const hd = g.head && headAt(g.head, maxW);
        const f = (!g.head || hd) && stack(all, maxW, [bodies[0]?.beside(h - (hd ? hd.h : 0), maxW)]);
        return f && f.h <= h + 1e-6 ? f : null;
      },
    };
  }
  // Several groups always lay out in columns: a group run as a line has no column for its values to share.
  const columnBodies = groups.map((g) => bodyOf(g, { flow: false }));
  const CG = fs * (opts.colGap ?? 1.6);
  /** Under the plot, the groups may also stand side by side: whole groups in `c` columns across `w`, in reading order
   *  top to bottom, split where the tallest column is shortest. Null when a group does not fit its column. */
  const packed = (w, c) => {
    const colW = (w - CG * (c - 1)) / c;
    const one = all.map((i) => stack([i], colW, { [i]: columnBodies[i]?.under(colW) }));
    if (one.some((f) => !f)) return null;
    // Every split of the groups into c runs (a handful of groups, so all of them): the one with the shortest tallest run.
    let best = null;
    const split = (from, left, runs) => {
      if (left === 1) {
        const all2 = [...runs, all.slice(from)];
        const h = Math.max(...all2.map((r) => r.reduce((s, i) => s + one[i].h, 0) + GAP * (r.length - 1)));
        if (!best || h < best.h) best = { h, runs: all2 };
        return;
      }
      for (let to = from + 1; to <= groups.length - left + 1; to++) split(to, left - 1, [...runs, all.slice(from, to)]);
    };
    split(0, c, []);
    let x = 0;
    const placed = [];
    for (const run of best.runs) {
      const f = stack(run, colW, columnBodies.map((b) => b?.under(colW)));
      placed.push(...f.placed.map((r) => ({ ...r, x: r.x + x })));
      x += f.w + CG;
    }
    return { ...one.find((f) => f.colW != null), h: best.h, w: x - CG, placed };
  };
  /** VALUE AFTER NAME (`inline`): whole groups in `c` columns, each column as wide as its own widest heading or row,
   *  so a column of short names leaves room for another. Every split in reading order; the one with the shortest
   *  tallest column that fits `w`. Null when none does. */
  const natW = groups.map((g, i) => Math.max(g.head ? textWidth(g.head.label, headFs, { ...text, weight: 600 }) + 1 : 0,
    g.rows.length ? columnBodies[i].natural?.w ?? Infinity : 0));
  const packedNatural = (w, c) => {
    let best = null;
    const tryRuns = (runs) => {
      const cols = runs.map((run) => {
        const rw = Math.max(...run.map((i) => natW[i]));
        return stack(run, rw, Object.fromEntries(run.map((i) => [i, columnBodies[i]?.under(rw)])));
      });
      if (cols.some((f) => !f)) return;
      const W = cols.reduce((sum, f) => sum + f.w, 0) + CG * (c - 1);
      const h = Math.max(...cols.map((f) => f.h));
      if (W <= w + 1e-6 && (!best || h < best.h - 0.5 || (Math.abs(h - best.h) <= 0.5 && W < best.W))) best = { h, W, cols };
    };
    const split = (from, left, runs) => {
      if (left === 1) { tryRuns([...runs, all.slice(from)]); return; }
      for (let to = from + 1; to <= groups.length - left + 1; to++) split(to, left - 1, [...runs, all.slice(from, to)]);
    };
    split(0, c, []);
    if (!best) return null;
    let x = 0;
    const placed = [];
    for (const f of best.cols) {
      placed.push(...f.placed.map((r) => ({ ...r, x: r.x + x })));
      x += f.w + CG;
    }
    return { ...best.cols[0], h: best.h, w: best.W, placed };
  };
  // With values after names, a group may also run as a line under its heading: it has no value column to share.
  const flowBodies = opts.inline ? groups.map((g) => bodyOf(g, { flow: true })) : null;
  const maxC = Math.min(opts.maxCols ?? 3, groups.length);
  /** THE RUN-IN FORM (values after names only): each heading at the left of its own line, in a column as wide as the
   *  widest heading, and its entries running to its right, wrapping under one another, never under the heading. A
   *  group costs one line instead of two, and the headings still read down one edge. Null when the headings would
   *  take more than half of `w` or an entry does not fit beside them. */
  const headW = Math.max(0, ...groups.map((g) => (g.head ? textWidth(g.head.label, headFs, { ...text, weight: 600 }) + 1 : 0)));
  const runIn = (w) => {
    if (!opts.inline || headW > w / 2) return null;
    const ex = headW + CG;
    // The key's top and bottom pads (the swatch's overhang, the descenders) count once, not once per group.
    const padTop = opts.padTop || 0;
    const padBottom = opts.padBottom || 0;
    let y = padTop;
    let wide = 0;
    const placed = [];
    for (const [k, g] of groups.entries()) {
      if (k) y += GAP;
      const f = g.rows.length ? flowBodies[k].under(w - ex) : null;
      if (g.rows.length && !f) return null;
      const top = f ? f.placed[0].y : 0;
      // The heading's baseline sits on its first entry's: a row's baseline is its top plus its size (emitRows).
      if (g.head) placed.push({ ...g.head, headFs, lines: [g.head.label], h: headFs * lh, x: 0, y: y + fs - headFs });
      if (f) placed.push(...f.placed.map((r) => ({ ...r, colW: f.colW, x: r.x + ex, y: r.y - top + y })));
      y += Math.max(f ? f.h - top - padBottom : 0, headFs * lh);
      wide = Math.max(wide, ex + (f ? f.w : 0));
    }
    return { cols: 1, colW: wide, h: y + padBottom, w: wide, columns: [], placed, textW: wide, lh: fs * lh, gap: GAP, valueW: 0, markerW: opts.markerW };
  };
  return {
    under(w) {
      let best = stack(all, w, columnBodies.map((b) => b?.under(w)));
      for (let c = 2; c <= maxC; c++) {
        const f = packed(w, c);
        if (f && (!best || f.h < best.h - 0.5)) best = f;
      }
      if (opts.inline) {
        for (let c = 2; c <= maxC; c++) {
          const f = packedNatural(w, c);
          // As short, and narrower: the key keeps to its own text and the room is left to the plot's side.
          if (f && (!best || f.h < best.h - 0.5 || (f.h <= best.h + 0.5 && f.w < best.w - 0.5))) best = f;
        }
        const f = stack(all, w, flowBodies.map((b) => b?.under(w)));
        if (f && (!best || f.h < best.h - 0.5)) best = f;
        const r = runIn(w);
        if (r && (!best || r.h < best.h - 0.5)) best = r;
      }
      return best;
    },
    // Beside the plot, the groups share one height: walk the key's width up from its narrowest, each group taking the
    // fewest-rows form at that width, and keep the first width whose stack fits `h`. No group runs as a line there.
    beside(h, maxW) {
      const step = fs * 0.5;
      let one = null;
      for (let w = Math.min(maxW, step * 4); ; w = Math.min(maxW, w + step)) {
        const f = stack(all, w, columnBodies.map((b) => b?.under(w)));
        if (f && f.h <= h) { one = f; break; }
        if (w >= maxW) break;
      }
      // Values after names: groups side by side may make a narrower column than one stack of them all.
      if (!opts.inline) return one;
      let best = one;
      for (let c = 2; c <= maxC; c++) {
        const f = packedNatural(maxW, c);
        if (f && f.h <= h && (!best || f.w < best.w)) best = f;
      }
      for (let w = Math.min(maxW, headW * 2); w <= maxW + 1e-6; w += step) {
        const f = runIn(w);
        if (f && f.h <= h) { if (!best || f.w < best.w) best = f; break; }
      }
      return best;
    },
  };
}

function keyBody({ rows, fs, markerW, markerH = 0, maxCols = 3, lh = 1.16, rowGap = 0.5, colGap = 1.6, text = {}, padTop = 0, padBottom = 0, flow = false, inline = false, valueW: sharedValueW, natural: sharedNatural }) {
  const n = rows.length;
  // VALUE AFTER NAME (`inline`): each value sets right after its own name, so a row is as wide as its own name and
  // value, not the widest name plus the widest value. A row's value width is its own; the shared column is gone.
  if (inline) return inlineBody({ rows, fs, markerW, markerH, maxCols, lh, rowGap, colGap, text, padTop, padBottom, flow });
  // A grouped key (keyTile) hands every group the widest value of all of them, so the values line up across groups.
  const valueW = sharedValueW ?? rows.reduce((m, r) => Math.max(m, r.value != null ? textWidth(String(r.value), fs, { ...text, weight: 700 }) : 0), 0);
  const valueGap = valueW ? fs * 0.8 : 0;
  const LH = fs * lh;
  const GAP = fs * rowGap;
  const CG = fs * colGap;
  const natural = sharedNatural ?? Math.max(...rows.map((r) => textWidth(r.label, fs, text)));
  const widestWordOf = (t) => String(t).trim().split(/[ \t\n\r\f]+/).reduce((m, w) => Math.max(m, textWidth(w, fs, text)), 0);
  /** The key at `cols` columns of width `colW`: each row's lines, each column's height. Null when a word cannot fit. */
  const at = (cols, colW) => {
    const textW = colW - markerW - valueW - valueGap;
    if (textW <= fs) return null;
    const laid = [];
    for (const r of rows) {
      const wr = wrapWords(r.label, textW, fs, text);
      if (!wr.fits) return null;
      laid.push({ ...r, lines: wr.lines, h: Math.max(wr.lines.length * LH, markerH) });
    }
    const per = Math.ceil(n / cols);
    const colsOut = [];
    for (let c = 0; c < cols; c++) colsOut.push(laid.slice(c * per, (c + 1) * per));
    const used = colsOut.filter((c) => c.length);
    const h = padTop + Math.max(...used.map((c) => c.reduce((s, r) => s + r.h, 0) + GAP * (c.length - 1))) + padBottom;
    const widest = Math.max(...laid.map((r) => textWidth(r.lines.reduce((a, b) => (textWidth(b, fs, text) > textWidth(a, fs, text) ? b : a), ''), fs, text)));
    // Every row's top-left corner in the key's own frame, so one drawer serves every form.
    const placed = [];
    used.forEach((col, ci) => {
      let y = padTop;
      for (const r of col) { placed.push({ ...r, x: ci * (colW + CG), y, textW }); y += r.h + GAP; }
    });
    return { cols: used.length, colW, h, columns: used, placed, textW, rowW: markerW + widest + (valueW ? valueGap + valueW : 0), lh: LH, gap: GAP, colGap: CG, valueW, markerW };
  };
  /** THE RUNNING FORM: entries one after another across width `w`, as words run in a line, wrapping to a new line
   *  where the next entry would not fit. The densest form a key has; null when one entry is wider than the line. */
  const flowAt = (w) => {
    const itemGap = fs * 1.1;
    const rowH = Math.max(LH, markerH);
    const placed = [];
    let x = 0;
    let y = padTop;
    for (const r of rows) {
      const tw = textWidth(r.label, fs, text);
      const iw = markerW + tw + (r.value != null ? valueGap + valueW : 0);
      if (iw > w) return null;
      if (x > 0 && x + iw > w) { x = 0; y += rowH + GAP; }
      placed.push({ ...r, lines: [r.label], h: rowH, x, y, textW: tw + 1 });
      x += iw + itemGap;
    }
    return { cols: 0, colW: w, h: y + rowH + padBottom, columns: [], placed, textW: w, lh: LH, gap: GAP, colGap: CG, valueW, markerW, flow: true };
  };
  const counts = [];
  for (let c = 1; c <= Math.min(maxCols, n); c++) if (!counts.includes(Math.ceil(n / Math.ceil(n / c)))) counts.push(Math.ceil(n / Math.ceil(n / c)));
  const tile = {
    /** Across width `w`: the column count that takes the least height. */
    under(w) {
      let best = null;
      for (const c of counts) {
        const colW = Math.min((w - CG * (c - 1)) / c, markerW + natural + valueGap + valueW + fs);
        const f = at(c, colW);
        if (f && (!best || f.h < best.h - 0.5)) best = f;
      }
      if (flow) {
        const f = flowAt(w);
        // The line's width runs to the end of its last value: a width that stops at the name centers the key off by the value.
        if (f && (!best || f.h < best.h - 0.5)) best = { ...f, w: Math.max(...f.placed.map((r) => r.x + markerW + r.textW + (r.value != null ? valueGap + valueW : 0))) };
      }
      if (!best) return null;
      return { ...best, w: best.w ?? best.cols * best.colW + CG * (best.cols - 1) };
    },
    /** Beside the plot, no taller than `h`: the narrowest column set that fits. */
    beside(h, maxW) {
      // The NARROWEST column set no taller than `h`: names wrap at their spaces to get there, never mid-word.
      const least = markerW + valueGap + valueW + Math.max(...rows.map((r) => widestWordOf(r.label))) + 1;
      for (const c of counts) {
        const full = markerW + natural + valueGap + valueW + fs * 0.5;
        const most = Math.min(full, (maxW - CG * (c - 1)) / c);
        for (let colW = Math.min(least, most); colW <= most + 1e-6; colW = Math.min(most, colW + fs * 0.5) + (colW >= most ? 1 : 0)) {
          const f = at(c, colW);
          if (f && f.h <= h) return { ...f, w: c * colW + CG * (c - 1) };
        }
      }
      return null;
    },
  };
  return tile;
}


/**
 * A key body whose values sit right after their names (`keyBody` with `inline`). Its column forms are as wide as
 * their own rows: a column of short names next to a column of long ones takes only the room it needs, so three
 * columns fit where two equal ones did. A name still wraps at spaces, never mid-word, when a column is capped.
 */
function inlineBody({ rows, fs, markerW, markerH = 0, maxCols = 3, lh = 1.16, rowGap = 0.5, colGap = 1.6, text = {}, padTop = 0, padBottom = 0, flow = false }) {
  const n = rows.length;
  const LH = fs * lh;
  const GAP = fs * rowGap;
  const CG = fs * colGap;
  const VG = fs * 0.6;
  const valueWidth = (r) => (r.value != null ? textWidth(String(r.value), fs, { ...text, weight: 700 }) : 0);
  const vws = rows.map(valueWidth);
  const nameW = rows.map((r) => textWidth(r.label, fs, text));
  const tail = (i) => (vws[i] ? VG + vws[i] : 0);
  const widestWord = (t) => String(t).trim().split(/[ \t\n\r\f]+/).reduce((m, w) => Math.max(m, textWidth(w, fs, text)), 0);
  const counts = [];
  for (let c = 1; c <= Math.min(maxCols, n); c++) if (!counts.includes(Math.ceil(n / Math.ceil(n / c)))) counts.push(Math.ceil(n / Math.ceil(n / c)));
  /** `cols` columns, top to bottom; each name wraps at `cap` less its marker and value (Infinity: never wraps). */
  const at = (cols, cap) => {
    const per = Math.ceil(n / cols);
    const placed = [];
    let x = 0;
    let h = 0;
    const columns = [];
    for (let c = 0; c * per < n; c++) {
      let y = padTop;
      let cw = 0;
      const col = [];
      for (let i = c * per; i < Math.min(n, (c + 1) * per); i++) {
        const r = rows[i];
        const tw = cap - markerW - tail(i);
        let lines = [r.label];
        let lw = nameW[i];
        if (lw > tw) {
          if (tw <= fs) return null;
          const wr = wrapWords(r.label, tw, fs, text);
          if (!wr.fits) return null;
          lines = wr.lines;
          lw = wr.widest;
        }
        const rh = Math.max(lines.length * LH, markerH);
        // The value sets on the name's first line (emitRows), so it follows that line, not the widest one.
        const first = lines.length > 1 ? textWidth(lines[0], fs, text) : lw;
        const rw = markerW + Math.max(lw, first + tail(i));
        col.push({ ...r, lines, h: rh, x, y, textW: lw + 1, vx: markerW + first + tail(i) });
        y += rh + GAP;
        cw = Math.max(cw, rw);
      }
      columns.push(col);
      placed.push(...col);
      h = Math.max(h, y - GAP);
      x += cw + CG;
    }
    return { cols: columns.length, colW: x - CG, w: x - CG, h: h + padBottom, columns, placed, textW: x - CG, lh: LH, gap: GAP, colGap: CG, valueW: 0, markerW };
  };
  /** THE RUNNING FORM, each value after its name: entries one after another across `w`. */
  const flowAt = (w) => {
    const itemGap = fs * 1.1;
    const rowH = Math.max(LH, markerH);
    const placed = [];
    let x = 0;
    let y = padTop;
    let wide = 0;
    rows.forEach((r, i) => {
      const iw = markerW + nameW[i] + tail(i);
      if (x > 0 && x + iw > w) { x = 0; y += rowH + GAP; }
      placed.push({ ...r, lines: [r.label], h: rowH, x, y, textW: nameW[i] + 1, vx: iw });
      wide = Math.max(wide, x + iw);
      x += iw + itemGap;
    });
    if (rows.some((_, i) => markerW + nameW[i] + tail(i) > w)) return null;
    return { cols: 0, colW: wide, w: wide, h: y + rowH + padBottom, columns: [], placed, textW: wide, lh: LH, gap: GAP, colGap: CG, valueW: 0, markerW, flow: true };
  };
  // Every column form worth trying: each count at its natural widths, then capped so names wrap, in half-size steps.
  const least = markerW + Math.max(...rows.map((r, i) => widestWord(r.label) + tail(i))) + 1;
  const forms = [];
  for (const c of counts) {
    const nat = at(c, Infinity);
    if (nat) forms.push(nat);
    for (let cap = least; cap < Math.max(...rows.map((_, i) => markerW + nameW[i] + tail(i))); cap += fs * 0.5) {
      const f = at(c, cap);
      if (f) forms.push(f);
    }
  }
  return {
    /** One column, no name wrapped: the width a group needs to stand as its own column. */
    natural: forms.find((f) => f.cols === 1),
    /** Across width `w`: the form that takes the least height (then the narrower). */
    under(w) {
      let best = null;
      for (const f of forms) if (f.w <= w + 1e-6 && (!best || f.h < best.h - 0.5 || (Math.abs(f.h - best.h) <= 0.5 && f.w < best.w))) best = f;
      // The running form only when it is shorter: at the same height, columns read down and keep their rows aligned.
      const run = flow && flowAt(w);
      if (run && (!best || run.h < best.h - 0.5)) best = run;
      return best;
    },
    /** Beside the plot, no taller than `h`: the narrowest form that fits. */
    beside(h, maxW) {
      let best = null;
      for (const f of forms) if (f.h <= h + 1e-6 && f.w <= maxW + 1e-6 && (!best || f.w < best.w)) best = f;
      return best;
    },
  };
}

/**
 * The family's SWATCH key (a colored square, a name, an optional value) as a kernel tile: the same rows, the same
 * markup and classes as `keySvg` (legend-svg-key.js `emitRows`), so a theme, a finish and the a11y textures paint
 * it exactly as they paint every key.
 * @param {Array<object>} rows  keySvg's rows: { label, swatchFill | swatchClass, cat?, value?, markFor? }
 * @param {number} fs           the key role's size, drawing units
 */
function swatchKeyTile(rows, fs, opts = {}) {
  const SW = fs * (opts.swR ?? KEY_METRICS.SW_R);
  return keyTile({
    rows, fs, markerW: SW + fs * KEY_METRICS.SWATCH_GAP_R, markerH: SW, lh: KEY_METRICS.LH_R, rowGap: KEY_METRICS.ROW_GAP_R,
    // A label's glyphs run about 1.25 of its size, past the 1.16 line box a row reserves: the last row's descenders
    // sat 1.2 units under a key the kernel put on the canvas's bottom edge, and the SVG cropped them (check-chart-fit,
    // the pie's key at portrait and square). The tile reserves them.
    text: { weight: 600 }, padTop: Math.max(0, SW / 2 - fs * 0.32), padBottom: fs * 0.15, ...opts,
  });
}

/** Draw a swatch key's form (from `swatchKeyTile`) with its top-left at the origin. */
function drawSwatchKey(form, fs, swR = KEY_METRICS.SW_R) {
  const SW = fs * swR;
  const LH = fs * KEY_METRICS.LH_R;
  const out = [];
  for (const r of form.placed) {
    if (r.head) {
      // The heading, at the heading role (chart-roles.js), across the key's width: every line it wrapped to.
      const HF = r.headFs;
      out.push(...emitRows([r], [r.h], { startY: r.y, swatchX: r.x, labelX: r.x, valueX: r.x, FS: HF, LH: HF * KEY_METRICS.LH_R, SW, ROW_GAP: 0 }));
      continue;
    }
    out.push(...emitRows([r], [r.h], {
      startY: r.y, swatchX: r.x, labelX: r.x + SW + fs * KEY_METRICS.SWATCH_GAP_R,
      valueX: r.vx != null ? r.x + r.vx
        : form.flow ? r.x + SW + fs * KEY_METRICS.SWATCH_GAP_R + r.textW + fs * 0.8 + form.valueW : r.x + (r.colW ?? form.colW),
      FS: fs, LH, SW, ROW_GAP: form.gap,
    }));
  }
  // The size the kernel laid the key out at is the size it paints: the stylesheet sizes a key's text by
  // `--chart-fs-key` (chart-family.styles.css § THE PHONE LADDER), which a key stepped toward the floor sets here.
  return `<g style="--chart-fs-key:${+fs.toFixed(3)}px">${out.join('')}</g>`;
}

/** The space between two key rows in a compact key, a share of its size (`arrangeKeyed` with `inline`). */
const COMPACT_ROW_GAP_R = 0.4;
/** A compact key's swatch, a share of its size: one line of its text tall. */
const COMPACT_SW_R = 1.05;

/** Key tiles already built for a list of rows, by size and step, each remembering its forms: a map tries up to 15 plot
 *  floors with the same key, and the key's forms do not depend on the floor. Pure, so a remembered form is the same form. */
const tileCache = new WeakMap();
function cachedTile(rows, key, build) {
  let byKey = tileCache.get(rows);
  if (!byKey) tileCache.set(rows, (byKey = new Map()));
  let t = byKey.get(key);
  if (!t) {
    const raw = build();
    const memo = (fn) => {
      const seen = new Map();
      return (...a) => {
        const k = a.join('|');
        if (!seen.has(k)) seen.set(k, fn(...a));
        return seen.get(k);
      };
    };
    t = { ...raw, under: raw.under && memo(raw.under), beside: raw.beside && memo(raw.beside) };
    byKey.set(key, t);
  }
  return t;
}

/**
 * A PLOT AND ITS SWATCH KEY, the arrangement four kinds share (tower, pie, radar, map). The key tries the key role (13pt),
 * then 12pt, then the floor (11pt); while no arrangement holds the box at the floor, the box grows in 5% steps to 2.5
 * times its height and the drawing is over capacity, scaled by the page (`data-chart-form="over"`).
 * @param {object} o
 * @param {object[]} o.rows   key rows, as `swatchKeyTile` takes them (an empty list arranges the plot alone)
 * @param {object} o.plot     the plot's constraints, as `arrange` takes them
 * @param {boolean} [o.flow=true]  whether the key may run as a line
 * @param {(fs:number)=>number} [o.gap]  the gap between the plot and the key at a key size (default: the key size)
 * @param {{w:number,h:number}} [o.box]  the canvas (default: the kernel's box)
 * @param {boolean} [o.widen=false]  after a taller box, try a wider and taller one (a name wider than the box)
 * @param {boolean} [o.inline=false]  each value sets right after its name (keyBody `inline`), the key's denser form
 * @param {boolean} [o.grow=true]  whether to lay an arrangement that misses at the floor out on a larger box; false
 *        returns null instead, for a kind that tries a looser plot floor before it lets its key print under the floor
 * @returns {{ layout: object, fs: number, over: boolean, keySvg: (r2?: (n:number)=>number) => string }|null}
 */
function arrangeKeyed({ rows, plot, flow = true, gap = (fs) => fs, box = formBox(), widen = false, grow = true, inline = false }) {
  const keyRows = rows.map((r, i) => ({ ...r, i }));
  let { ROW_GAP_R: rowGap, SW_R: swR } = KEY_METRICS;
  const tryAt = (fs, room) => arrange({
    box: room, gap: gap(fs), plot,
    tiles: keyRows.length ? [{ id: 'key', ...cachedTile(rows, [fs, rowGap, swR, flow, inline, roleU('heading', 9)].join('|'),
      () => swatchKeyTile(keyRows, fs, { flow, inline, rowGap, swR, headFs: roleU('heading', 9) })) }] : [],
  });
  let layout = null;
  let fs = roleU('key', 9);
  let over = false;
  // A key whose values sit after their names (`inline`) also has a COMPACT step at each size: its swatch as tall as a
  // line of its text instead of 1.45 times it, and the space between two rows cut from 0.72 to 0.4 of the size, which
  // still leaves more leading than body text. No text changes size. A larger size, compact, comes before a smaller
  // one: the size is what the eye reads by.
  const steps = [[KEY_METRICS.ROW_GAP_R, KEY_METRICS.SW_R], ...(inline ? [[COMPACT_ROW_GAP_R, COMPACT_SW_R]] : [])];
  ladder: for (const f of [roleU('key', 9), roleU('key', 9) * (12 / 13), roleU('category', 9)]) {
    for (const [g, sw] of steps) {
      rowGap = g;
      swR = sw;
      layout = tryAt(f, box);
      fs = f;
      if (layout) break ladder;
    }
  }
  for (let k = 1.05; grow && !layout && k <= 2.5; k += 0.05) { layout = tryAt(fs, { w: box.w, h: box.h * k }); over = !!layout; }
  // `widen`: a name wider than the box at the floor (one long word, a CJK run with no spaces) is held by no taller box,
  // since a name is never broken mid-word, so the box grows in BOTH sides. The page scales a drawing by its larger
  // overshoot, so a box k times as wide and as tall prints at the same scale as one k times as tall, with more room.
  // For a kind whose next form is its pre-kernel drawing, which cut the name mid-word or printed under 9pt (the pie: the
  // red team's CJK key, the checker's 24-entry pie at square). A kind with a placed next form of its own keeps it: the
  // radar's holds 11pt, where a widened box printed its rim at 9.6pt over the 10 tick.
  for (let k = 1.05; grow && widen && !layout && k <= 2.5 + 1e-9; k += 0.05) { layout = tryAt(fs, { w: box.w * k, h: box.h * k }); over = !!layout; }
  if (!layout) return null;
  /** The key, drawn where the arrangement put it: centered under the plot, or at the top of its column beside it. */
  const keySvg = (r2 = (n) => Number(n.toFixed(2))) => {
    if (!keyRows.length) return '';
    const kc = layout.cells.key;
    const kf = { ...kc.form, placed: kc.form.placed.map((r) => ({ ...r, ...keyRows[r.i], lines: r.lines })) };
    const kx = kc.x + (kc.side === 'under' ? (kc.w - kf.w) / 2 : 0);
    return `<g transform="translate(${r2(kx)} ${r2(kc.y)})">${drawSwatchKey(kf, fs, swR)}</g>`;
  };
  return { layout, fs, over, keySvg };
}

module.exports = { FORM_W, withForm, formBox, formActive, arrange, keyTile, swatchKeyTile, drawSwatchKey, arrangeKeyed };
