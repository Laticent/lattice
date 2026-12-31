// @ts-check
/**
 * lib/export/logo-extent.js — how far a shape in an SVG file reaches, without a browser.
 *
 * The answer may be too large (a curve counts with its control points, an arc with its whole circle) and is never too small, so two shapes whose boxes do
 * not touch do not touch. `null` is "cannot tell": words, a reused shape, a skew.
 */

/** @typedef {[number, number, number, number]} Box  left, top, right, bottom */
/** @typedef {[number, number, number, number, number, number]} Matrix  as in `matrix(a b c d e f)` */

/** @type {Matrix} */
const IDENTITY = [1, 0, 0, 1, 0, 0];

/** @param {Matrix} m @param {Matrix} n @returns {Matrix} */
const times = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** The numbers in a list, which may have no space between them (`1.5.5-2`). @param {string} text */
const numbersIn = (text) => (text.match(/[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);

/** @type {Record<string, (n: number[]) => Matrix>} */
const MOVES = {
  translate: ([x, y = 0]) => [1, 0, 0, 1, x, y],
  scale: ([x, y = x]) => [x, 0, 0, y, 0, 0],
  rotate: ([degrees, x = 0, y = 0]) => {
    const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    return [cos, sin, -sin, cos, x - x * cos + y * sin, y - x * sin - y * cos];
  },
  matrix: (n) => /** @type {Matrix} */ (n.length === 6 ? n : Array(6).fill(Number.NaN)),
};

/** @param {string} value  a `transform` attribute @returns {Matrix | null} */
function matrixOf(value) {
  let all = IDENTITY;
  for (const one of value.split(')')) {
    const [name, list] = one.split('(');
    if (list === undefined) {
      if (name.trim()) return null;
      continue;
    }
    const move = MOVES[name.replace(/[\s,]/g, '')];
    if (!move) return null;
    all = times(all, move(numbersIn(list)));
  }
  return all.every(Number.isFinite) ? all : null;
}

/** @param {number[]} xs @param {number[]} ys @param {number} [by]  how much larger @returns {Box | null} */
function around(xs, ys, by = 0) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const x of xs) [left, right] = [Math.min(left, x), Math.max(right, x)];
  for (const y of ys) [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
  const box = /** @type {Box} */ ([left - by, top - by, right + by, bottom + by]);
  return box.every(Number.isFinite) && ![...xs, ...ys].some(Number.isNaN) ? box : null;
}

/** How many numbers each command of a path takes. @type {Record<string, number>} */
const TAKES = { m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7, z: 0 };

/** An arc's two flags are one digit each and may touch what follows: `a5 5 0 01.5.5`. @param {string} list */
function arcNumbers(list) {
  const number = /[\s,]*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)/iy;
  const flag = /[\s,]*([01])/y;
  /** @type {number[]} */
  const found = [];
  for (let at = 0; ; ) {
    const next = found.length % 7 === 3 || found.length % 7 === 4 ? flag : number;
    next.lastIndex = at;
    const m = next.exec(list);
    if (!m) return found;
    found.push(Number(m[1]));
    at = next.lastIndex;
  }
}

/** @typedef {[number, number]} Point */

/** The whole circle, wherever the arc lies on it. @param {Point} from @param {Point} to @param {number[]} radii @returns {Point[]} */
function circleOf(from, to, [rx, ry]) {
  const [least, most] = [Math.min(Math.abs(rx), Math.abs(ry)), Math.max(Math.abs(rx), Math.abs(ry))];
  // One too small to join the two points is made larger until it does.
  const r = least ? 2 * most * Math.max(1, Math.hypot(to[0] - from[0], to[1] - from[1]) / (2 * least)) : 0;
  return [from, to].flatMap(([x, y]) => /** @type {Point[]} */ ([[x - r, y - r], [x + r, y + r]]));
}

/**
 * One step of a path: every point that bounds it, where the pen ends last. `smooth`: the point an `s` or a `t` bends to, the last control point mirrored.
 * @param {string} kind @param {Point} pen @param {Point} origin  what its numbers count from @param {Point} smooth @param {number[]} n @returns {Point[]}
 */
function stepOf(kind, pen, origin, smooth, n) {
  if (kind === 'h') return [[origin[0] + n[0], pen[1]]];
  if (kind === 'v') return [[pen[0], origin[1] + n[0]]];
  /** @type {Point[]} */
  const points = [];
  if (kind === 's' || kind === 't') points.push(smooth);
  for (let k = kind === 'a' ? 5 : 0; k < n.length; k += 2) points.push([origin[0] + n[k], origin[1] + n[k + 1]]);
  return kind === 'a' ? [...circleOf(pen, points[0], n), points[0]] : points;
}

/** @param {string} d @returns {Box | null} */
function pathBox(d) {
  const parts = d.split(/([mlhvcsqtaz])/i);
  if (parts[0].trim()) return null;
  /** @type {Point[]} */
  const reached = [];
  /** @type {Point} */
  let pen = [0, 0];
  let start = pen;
  let smooth = pen;
  let last = '';
  for (let i = 1; i < parts.length; i += 2) {
    const kind = parts[i].toLowerCase();
    const list = kind === 'a' ? arcNumbers(parts[i + 1]) : numbersIn(parts[i + 1]);
    if (kind === 'z') [pen, last] = [start, 'z'];
    else if (!list.length || list.length % TAKES[kind]) return null;
    for (let at = 0; at < list.length; at += TAKES[kind]) {
      if (!(kind === 's' ? 'cs' : 'qt').includes(last)) smooth = pen; // it mirrors a curve of its own kind only
      last = kind;
      const points = stepOf(kind, pen, parts[i] === kind ? pen : [0, 0], smooth, list.slice(at, at + TAKES[kind])); // a small letter counts from the pen
      reached.push(...points);
      pen = points[points.length - 1];
      const bend = /[csqt]/.test(kind) ? points[points.length - 2] : pen;
      smooth = [2 * pen[0] - bend[0], 2 * pen[1] - bend[1]];
      if (kind === 'm' && at === 0) start = pen;
    }
  }
  return around(reached.map((point) => point[0]), reached.map((point) => point[1]));
}

/**
 * @param {string} name  the element
 * @param {Record<string, string>} style  its attributes
 * @param {{ width: number, height: number }} view  what a percentage is of
 * @returns {Box | null}
 */
function ownBox(name, style, view) {
  const length = (/** @type {string} */ key, /** @type {number} */ of) => {
    const m = /^(-?[\d.]+(?:e[-+]?\d+)?)(px|%)?$/i.exec(style[key] ?? '0');
    return m ? Number(m[1]) * (m[2] === '%' ? of / 100 : 1) : Number.NaN;
  };
  const [w, h] = [view.width, view.height];
  if (name === 'rect') {
    const [x, y] = [length('x', w), length('y', h)];
    return around([x, x + length('width', w)], [y, y + length('height', h)]);
  }
  if (name === 'circle' || name === 'ellipse') {
    const [x, y] = [length('cx', w), length('cy', h)];
    const [rx, ry] = name === 'circle' ? [length('r', Math.max(w, h)), length('r', Math.max(w, h))] : [length('rx', w), length('ry', h)];
    return around([x - rx, x + rx], [y - ry, y + ry]);
  }
  if (name === 'line') return around([length('x1', w), length('x2', w)], [length('y1', h), length('y2', h)]);
  if (name === 'path') return pathBox(style.d ?? '');
  if (name !== 'polygon' && name !== 'polyline') return null;
  const points = numbersIn(style.points ?? '');
  return around(points.filter((_n, i) => i % 2 === 0), points.filter((_n, i) => i % 2 === 1));
}

/** The box of a shape on the drawing. @param {Box | null} box @param {Matrix | null} matrix @param {number} pen  how wide its line is @returns {Box | null} */
function placed(box, matrix, pen) {
  if (!box || !matrix || Number.isNaN(pen)) return null;
  const [left, top, right, bottom] = [box[0] - pen, box[1] - pen, box[2] + pen, box[3] + pen];
  const corners = [[left, top], [right, top], [left, bottom], [right, bottom]];
  return around(corners.map(([x, y]) => matrix[0] * x + matrix[2] * y + matrix[4]), corners.map(([x, y]) => matrix[1] * x + matrix[3] * y + matrix[5]));
}

/** Do they touch, by more than a hair? One it cannot tell of touches everything. @param {Box | null} a @param {Box | null} b */
function overlap(a, b) {
  if (!a || !b) return true;
  const across = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const down = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  const hair = 0.02 * Math.min(a[2] - a[0], a[3] - a[1], b[2] - b[0], b[3] - b[1]);
  return across > hair && down > hair;
}

module.exports = { IDENTITY, times, matrixOf, ownBox, placed, overlap };
