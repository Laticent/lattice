/**
 * The diverging marks: a minus on every shape below zero and a plus on every shape above it, drawn by the kernel as
 * whole marks, never as a tiled pattern. A gray theme (no two hues to give a diverging ramp) and the print band show
 * which side of zero a shape is on with them; lightness still carries the distance from zero, the same on both sides.
 *
 * WHY PLACED, NOT TILED. An SVG pattern tiles from one origin for the whole page, so a shape's edge cuts the marks
 * where the page's grid happens to fall: half a minus at a cell's edge, a fragment at a state's border, one stray stroke
 * in a key swatch. Placing each mark lets every shape carry only whole marks, clear of its edge, at the one size that
 * reads from the back row, and lets a key swatch show its cells' checkerboard (at most four slots each way).
 *
 * WHICH SHAPES. Only where nothing else says the sign: a heatmap cell that prints no number, a map region. A printed
 * number carries its own sign, and a bar its side of the zero line.
 *
 * THE INK IS THE THEME'S. A mark is drawn in `--div-N-mark` (`.div-marks[data-div-marks="N"]`), transparent by default
 * (lib/base/base.tokens.css), so a theme with two hues draws nothing and a gray theme names an ink a few shades off each
 * step that clears 2:1 on it. The shape is the engine's.
 *
 * Pure: no fs, no deps.
 */

/** One slot of the marks' checkerboard at size 1, in user units: a mark sits in every other slot. */
const SLOT = 4.5;
/** The marks' stroke at size 1. */
const STROKE = 1.125;
/**
 * Half a mark's stroke length at size 1. A minus stops a quarter unit short of its slot (round caps included). The two
 * marks put down near-equal ink (measured: within 0.31 L* on every step, under a third of the least step a reader sees),
 * so a loss and a gain the same distance from zero read as the same gray.
 */
const ARM = { minus: SLOT / 2 - STROKE / 2 - 0.25, plus: 0.85 };
/** The neutral middle step: no mark. */
const MIDDLE = 5;
/** How far a mark keeps from its shape's edge at size 1, beyond its own extent. */
const MARGIN = 0.75;
/** The marks a map region needs to show its sign plainly: fewer read as a stray mark. */
const ENOUGH = 3;

/** The mark a diverging step wears: minus below the middle, plus above it, none at it. */
function markKind(step) {
  const n = Number(step);
  if (!Number.isFinite(n) || n === MIDDLE) return null;
  return n < MIDDLE ? 'minus' : 'plus';
}

/** Half a mark's width and height at size `s`, its round caps included. */
function extent(kind, s) {
  const reach = (ARM[kind] + STROKE / 2) * s;
  return { x: reach, y: kind === 'plus' ? reach : (STROKE / 2) * s };
}

const r2 = (v) => Math.round(v * 100) / 100;

/** The path data for marks of `kind` at `points`, at size `s`. */
function markPath(kind, points, s) {
  const a = ARM[kind] * s;
  return points.map(([x, y]) => {
    const h = `M${r2(x - a)} ${r2(y)}H${r2(x + a)}`;
    return kind === 'plus' ? `${h}M${r2(x)} ${r2(y - a)}V${r2(y + a)}` : h;
  }).join('');
}

/**
 * The `<path>` that draws `points` for a step, or '' when there is nothing to draw. `markFor` is the index of the mark
 * the marks sit on (`data-mark-for`), so the reveal layer dims them with it; a key swatch's marks name none.
 */
function marksSvg(step, points, s, markFor = null) {
  const kind = markKind(step);
  if (!kind || !points.length) return '';
  const forAttr = Number.isInteger(markFor) ? ` data-mark-for="${markFor}"` : '';
  return `<path class="div-marks" aria-hidden="true" data-div-marks="${Number(step)}"${forAttr}`
    + ` stroke-width="${r2(STROKE * s)}" d="${markPath(kind, points, s)}"/>`;
}

/**
 * How many slots a rectangle `w` × `h` holds at size `s`: an even count each way, at least 2, so the checkerboard is
 * balanced (an odd count puts two marks over one, which reads as a face).
 */
function slotsFor(w, h, s) {
  const n = (len) => Math.max(2, 2 * Math.floor(len / (2 * SLOT * s)));
  return { nx: n(w), ny: n(h) };
}

/**
 * Mark centers for a rectangle: `nx` × `ny` slots spread evenly across it, a mark in every other slot. The marks keep
 * their size; the spacing stretches to fit, so no mark is cut or squeezed.
 */
function rectPoints(x, y, w, h, nx, ny) {
  const pts = [];
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      if ((i + j) % 2) continue;
      pts.push([x + (w * (i + 0.5)) / nx, y + (h * (j + 0.5)) / ny]);
    }
  }
  return pts;
}

/**
 * The marks for one rectangle (a heatmap cell, a key swatch), inset by the margin. `slots` fixes the count (a key
 * swatch shows exactly its cells' marks); otherwise the rectangle takes as many as fit at size `s`. Where the slots
 * would be smaller than a mark, the marks shrink to fit them.
 */
function rectMarks(step, { x, y, w, h }, s, slots, markFor = null) {
  const kind = markKind(step);
  if (!kind) return { svg: '', slots: null };
  // A fixed count (a key swatch) sizes the marks to the box; otherwise the box takes as many as fit at size `s`.
  let fit = s;
  let { nx, ny } = slots || {};
  if (!slots) ({ nx, ny } = slotsFor(Math.max(0, w - 2 * MARGIN * s), Math.max(0, h - 2 * MARGIN * s), s));
  fit = Math.min(fit, w / (nx * SLOT + 2 * MARGIN), h / (ny * SLOT + 2 * MARGIN));
  const m = MARGIN * fit;
  const pts = rectPoints(x + m, y + m, w - 2 * m, h - 2 * m, nx, ny);
  return { svg: marksSvg(step, pts, fit, markFor), slots: { nx, ny } };
}

/** The rings of an absolute M/L/Z path (a basemap region's `d`), as arrays of [x, y]. */
function ringsOf(d) {
  const rings = [];
  let ring = null;
  const tokens = String(d).match(/[MLZ]|-?\d+(?:\.\d+)?/g) || [];
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t === 'M') { ring = []; rings.push(ring); continue; }
    if (t === 'L' || t === 'Z') continue;
    if (ring) { ring.push([Number(t), Number(tokens[i + 1])]); i += 1; }
  }
  return rings.filter((r) => r.length > 2);
}

/** Even-odd: is the point inside the region drawn by `rings`? */
function inside(rings, px, py) {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

/** Does a mark of `kind` at size `s`, centered at (x, y), sit whole inside the region with the margin around it? */
function fits(rings, kind, s, x, y) {
  const e = extent(kind, s);
  const ex = e.x + MARGIN * s;
  const ey = Math.max(e.y, e.x * 0.6) + MARGIN * s;
  return [[0, 0], [-ex, 0], [ex, 0], [0, -ey], [0, ey], [-ex, -ey], [ex, -ey], [-ex, ey], [ex, ey]]
    .every(([dx, dy]) => inside(rings, x + dx, y + dy));
}

/**
 * The marks for one map region at size `s`: the checkerboard laid over the region's box, keeping only the marks that
 * sit whole inside it. A region that keeps fewer than two tries the checkerboard's other offsets, then a closer spacing (the
 * marks keep their size); one too small for any mark at that size gets none, and the key carries its sign.
 */
function regionMarks(step, d, s, markFor = null) {
  const kind = markKind(step);
  if (!kind) return '';
  const rings = ringsOf(d);
  if (!rings.length) return '';
  const xs = rings.flat().map((p) => p[0]);
  const ys = rings.flat().map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // The largest marks that give the region ENOUGH of them, closer spacing first: a sign shown by one mark is a guess.
  // A region too small for that at full size takes smaller marks, down to 40% (smaller is a speck, not a sign),
  // before it takes none. Measured on the shipped basemaps at laptop: 1 of 51 US regions and 74 of 175 countries
  // hold no mark even then (Europe's, the Caribbean's, the Gulf's), and more at a larger venue, whose marks are
  // larger on the same land; their sign is the key's, where every region's swatch and number show it.
  const tries = [];
  for (const size of [1, 0.8, 0.65, 0.5, 0.4]) {
    for (const spacing of [1, 0.75, 0.6]) {
      const ms = s * size;
      const slot = SLOT * ms * spacing;
      let best = [];
      for (const [ox, oy] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) {
        const pts = [];
        for (let j = 0, y = y0 + slot * (0.5 + oy); y < y1; j += 1, y += slot) {
          for (let i = 0, x = x0 + slot * (0.5 + ox); x < x1; i += 1, x += slot) {
            if (!((i + j) % 2) && fits(rings, kind, ms, x, y)) pts.push([x, y]);
          }
        }
        if (pts.length > best.length) best = pts;
      }
      if (best.length >= ENOUGH) return marksSvg(step, best, ms, markFor);
      tries.push({ pts: best, ms });
    }
  }
  const fallback = tries.find((t) => t.pts.length >= 2) || tries.find((t) => t.pts.length) || { pts: [], ms: s };
  return marksSvg(step, fallback.pts, fallback.ms, markFor);
}

module.exports = { SLOT, STROKE, ARM, MIDDLE, markKind, rectMarks, regionMarks, ringsOf, inside };
