/**
 * Address: read where a callout points, in the picture's own space (0..1 on each axis).
 *
 * Three short forms go in `for=`, and one long form takes two words, spelled by the house
 * notation (`engineering/house-style.md` § Notation):
 *
 *   for=C3           a cell of the 8×8 grid: columns A–H left to right, rows 1–8 top to bottom
 *   for=C3-E4        a span of cells, first to last (a range uses `-`)
 *   for=top-left     one of nine named points, or its short form (TL, TC, TR, L, C, R, BL, BC, BR)
 *   x=62, y=38       a point by percentage of width and height (bare numbers)
 *   x=48-99, y=28-74 a region by percentage ranges
 */

/** A point in picture space: 0..1 from the left and from the top. */
export interface Point {
  readonly kind: 'point';
  readonly x: number;
  readonly y: number;
}

/** A rectangle in picture space: 0..1, x0 < x1, y0 < y1. */
export interface Region {
  readonly kind: 'region';
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export type Spot = Point | Region;

/** Why an address could not be read. Each code is stable: hosts map it to their own words. */
export type AddressProblem =
  | 'empty' // no `for=`, `x=` or `y=`
  | 'two-addresses' // `for=` and `x=`/`y=` both given
  | 'missing-axis' // `x=` without `y=`, or the reverse
  | 'mixed-axes' // one axis a number, the other a range
  | 'unknown-spot' // `for=` matched no form
  | 'out-of-picture' // a percentage outside 0..100, or an empty range
  | 'not-a-number'; // `x=` or `y=` is not a number or a range

export type AddressResult =
  | { readonly ok: true; readonly spot: Spot }
  | { readonly ok: false; readonly problem: AddressProblem; readonly detail: string };

/** The grid's size on each axis. */
export const GRID = 8;

const COLUMNS = 'ABCDEFGH';

const THIRD = 1 / 6;
const NAMED: Readonly<Record<string, readonly [number, number]>> = {
  'top-left': [THIRD, THIRD],
  top: [0.5, THIRD],
  'top-right': [1 - THIRD, THIRD],
  left: [THIRD, 0.5],
  center: [0.5, 0.5],
  right: [1 - THIRD, 0.5],
  'bottom-left': [THIRD, 1 - THIRD],
  bottom: [0.5, 1 - THIRD],
  'bottom-right': [1 - THIRD, 1 - THIRD],
};
const SHORT: Readonly<Record<string, string>> = {
  tl: 'top-left',
  tc: 'top',
  tr: 'top-right',
  l: 'left',
  c: 'center',
  r: 'right',
  bl: 'bottom-left',
  bc: 'bottom',
  br: 'bottom-right',
};

/** The nine named points, long form, in reading order. */
export const NAMED_POINTS: readonly string[] = Object.keys(NAMED);

interface Cell {
  readonly col: number;
  readonly row: number;
}

function readCell(word: string): Cell | null {
  const m = /^([a-h])([1-8])$/i.exec(word);
  if (!m) return null;
  return { col: COLUMNS.indexOf(m[1].toUpperCase()), row: Number(m[2]) - 1 };
}

/** The name of the cell holding a picture-space point, as the author grid labels it. */
export function cellName(x: number, y: number): string {
  const col = Math.min(GRID - 1, Math.max(0, Math.floor(x * GRID)));
  const row = Math.min(GRID - 1, Math.max(0, Math.floor(y * GRID)));
  return `${COLUMNS[col]}${row + 1}`;
}

/** Read a `for=` value: a cell, a span of cells, or a named point. */
export function readFor(value: string): AddressResult {
  const word = value.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!word) return { ok: false, problem: 'empty', detail: 'for= is empty' };
  const named = NAMED[word] ?? NAMED[SHORT[word] ?? ''];
  if (named) return { ok: true, spot: { kind: 'point', x: named[0], y: named[1] } };
  const cell = readCell(word);
  if (cell) {
    return { ok: true, spot: { kind: 'point', x: (cell.col + 0.5) / GRID, y: (cell.row + 0.5) / GRID } };
  }
  const span = /^([a-h][1-8])\s*-\s*([a-h][1-8])$/i.exec(word);
  if (span) {
    const a = readCell(span[1]) as Cell;
    const b = readCell(span[2]) as Cell;
    return {
      ok: true,
      spot: {
        kind: 'region',
        x0: Math.min(a.col, b.col) / GRID,
        y0: Math.min(a.row, b.row) / GRID,
        x1: (Math.max(a.col, b.col) + 1) / GRID,
        y1: (Math.max(a.row, b.row) + 1) / GRID,
      },
    };
  }
  return {
    ok: false,
    problem: 'unknown-spot',
    detail: `for=${value} is not a cell (A1–H8), a span (C3-E4) or a named point (${NAMED_POINTS.join(', ')})`,
  };
}

type Axis = { readonly lo: number; readonly hi: number; readonly range: boolean };

const NUMBER = '(\\d+(?:\\.\\d+)?|\\.\\d+)';
const AXIS = new RegExp(`^${NUMBER}(?:\\s*-\\s*${NUMBER})?$`);

function readAxis(name: string, value: string): Axis | AddressResult {
  const m = AXIS.exec(value.trim());
  if (!m) {
    return { ok: false, problem: 'not-a-number', detail: `${name}=${value} is not a percentage or a range of them` };
  }
  const a = Number(m[1]);
  const b = m[2] === undefined ? a : Number(m[2]);
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (hi > 100 || (m[2] !== undefined && hi - lo <= 0)) {
    return { ok: false, problem: 'out-of-picture', detail: `${name}=${value} is outside 0–100 or an empty range` };
  }
  return { lo: lo / 100, hi: hi / 100, range: m[2] !== undefined };
}

function isResult(v: Axis | AddressResult): v is AddressResult {
  return 'ok' in v;
}

/** Read the long form: `x=` and `y=`, each a percentage or a range of them. */
export function readXY(x: string, y: string): AddressResult {
  const ax = readAxis('x', x);
  if (isResult(ax)) return ax;
  const ay = readAxis('y', y);
  if (isResult(ay)) return ay;
  if (ax.range !== ay.range) {
    return {
      ok: false,
      problem: 'mixed-axes',
      detail: `x=${x}, y=${y}: write two numbers for a point or two ranges for a region`,
    };
  }
  if (!ax.range) return { ok: true, spot: { kind: 'point', x: ax.lo, y: ay.lo } };
  return { ok: true, spot: { kind: 'region', x0: ax.lo, y0: ay.lo, x1: ax.hi, y1: ay.hi } };
}

/** The address words a callout record may carry. Absent words are `undefined`. */
export interface AddressWords {
  readonly for?: string;
  readonly x?: string;
  readonly y?: string;
}

/** Read a callout's address from its words: exactly one of `for=` or the `x=`/`y=` pair. */
export function readAddress(words: AddressWords): AddressResult {
  const hasFor = words.for !== undefined;
  const hasX = words.x !== undefined;
  const hasY = words.y !== undefined;
  if (hasFor && (hasX || hasY)) {
    return { ok: false, problem: 'two-addresses', detail: 'write for= or x= and y=, not both' };
  }
  if (hasFor) return readFor(words.for as string);
  if (hasX !== hasY) {
    return { ok: false, problem: 'missing-axis', detail: hasX ? 'x= needs a y=' : 'y= needs an x=' };
  }
  if (!hasX) return { ok: false, problem: 'empty', detail: 'no for=, x= or y=' };
  return readXY(words.x as string, words.y as string);
}

/** The smallest region holding every spot, or null for none. */
export function boundsOf(spots: readonly Spot[]): Region | null {
  if (!spots.length) return null;
  let x0 = 1;
  let y0 = 1;
  let x1 = 0;
  let y1 = 0;
  for (const s of spots) {
    const r = s.kind === 'point' ? { x0: s.x, y0: s.y, x1: s.x, y1: s.y } : s;
    x0 = Math.min(x0, r.x0);
    y0 = Math.min(y0, r.y0);
    x1 = Math.max(x1, r.x1);
    y1 = Math.max(y1, r.y1);
  }
  return { kind: 'region', x0, y0, x1, y1 };
}
