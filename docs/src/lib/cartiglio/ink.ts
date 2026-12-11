/**
 * Ink: light or dark, per callout, from the brightness of the picture under its mark.
 *
 * A mark is two strokes: a thin ink stroke over a wider, translucent edge of the opposite
 * lightness. The ink is the one with more contrast against the picture where the mark sits, so a
 * ring on a night sky is white and a ring on a pale wall is black. The edge carries it across any
 * detail the average hides.
 */

import type { Spot } from './address.js';

/** Mean relative luminance (0 black, 1 white) of a picture-space rectangle. */
export type Sampler = (x0: number, y0: number, x1: number, y1: number) => number;

export type Ink = 'light' | 'dark';

/** A grayscale picture: `data[y * w + x]` is relative luminance, 0..1. */
export interface Luma {
  readonly w: number;
  readonly h: number;
  readonly data: Float32Array;
}

/** The share of the picture a point's ring covers, on each side of its center, when its ink is read. */
export const RING_SAMPLE = 0.035;

const toLinear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** Relative luminance (WCAG) of every pixel of an RGBA buffer, 8 bits a channel. Alpha is composed over white. */
export function lumaOf(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Luma {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = toLinear(i);
  const data = new Float32Array(w * h);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    const a = rgba[p + 3] / 255;
    const l = 0.2126 * lut[rgba[p]] + 0.7152 * lut[rgba[p + 1]] + 0.0722 * lut[rgba[p + 2]];
    data[i] = l * a + (1 - a);
  }
  return { w, h, data };
}

/**
 * A sampler over a grayscale picture: a summed-area table, so any rectangle's mean costs four reads.
 * Coordinates are picture space (0..1); a rectangle is clamped to the picture and is at least one pixel.
 */
export function sampler(luma: Luma): Sampler {
  const { w, h, data } = luma;
  const sat = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1] + row;
    }
  }
  return (x0, y0, x1, y1) => {
    let a = Math.floor(Math.min(x0, x1) * w);
    let b = Math.ceil(Math.max(x0, x1) * w);
    let c = Math.floor(Math.min(y0, y1) * h);
    let d = Math.ceil(Math.max(y0, y1) * h);
    a = Math.min(w - 1, Math.max(0, a));
    c = Math.min(h - 1, Math.max(0, c));
    b = Math.min(w, Math.max(a + 1, b));
    d = Math.min(h, Math.max(c + 1, d));
    const W = w + 1;
    const sum = sat[d * W + b] - sat[c * W + b] - sat[d * W + a] + sat[c * W + a];
    return sum / ((b - a) * (d - c));
  };
}

/** WCAG contrast ratio between two relative luminances. */
export function contrast(l1: number, l2: number): number {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/** The ink for a spot: the one with more contrast against the picture where its mark is drawn. */
export function pickInk(sample: Sampler, spot: Spot): Ink {
  const l =
    spot.kind === 'point'
      ? sample(spot.x - RING_SAMPLE, spot.y - RING_SAMPLE, spot.x + RING_SAMPLE, spot.y + RING_SAMPLE)
      : outline(sample, spot.x0, spot.y0, spot.x1, spot.y1);
  return contrast(1, l) >= contrast(0, l) ? 'light' : 'dark';
}

/** A region's ring is drawn on its edge, so read the band along the edge, not the middle. */
function outline(sample: Sampler, x0: number, y0: number, x1: number, y1: number): number {
  const bx = Math.min(RING_SAMPLE, (x1 - x0) / 4);
  const by = Math.min(RING_SAMPLE, (y1 - y0) / 4);
  const top = sample(x0, y0, x1, y0 + by) * (x1 - x0);
  const bottom = sample(x0, y1 - by, x1, y1) * (x1 - x0);
  const left = sample(x0, y0, x0 + bx, y1) * (y1 - y0);
  const right = sample(x1 - bx, y0, x1, y1) * (y1 - y0);
  return (top + bottom + left + right) / (2 * (x1 - x0) + 2 * (y1 - y0));
}

/**
 * How busy a picture is, cell by cell: the spread of lightness in each cell of a `cols`-wide grid, as a digit 0 (flat)
 * to 9 (text, edges, detail). Layout reads it to set a label where it covers the least: a chip on a screenshot's empty
 * margin, not on its toolbar. Small enough to travel with a page as digits.
 */
export interface Texture {
  readonly cols: number;
  readonly rows: number;
  /** Row by row, `cols × rows` digits 0..9. */
  readonly cells: readonly number[];
}

/** The most cells a texture has along either axis: a phone screenshot keeps its full width and fewer, taller cells. */
export const TEXTURE_MAX = 64;

export function textureOf(luma: Luma, cols = 32): Texture {
  const { w, h, data } = luma;
  const c = Math.max(1, Math.min(cols, w, TEXTURE_MAX));
  const rows = Math.max(1, Math.min(h, TEXTURE_MAX, Math.round((c * h) / w)));
  const cells: number[] = [];
  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r * h) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * h) / rows));
    for (let k = 0; k < c; k++) {
      const x0 = Math.floor((k * w) / c);
      const x1 = Math.max(x0 + 1, Math.floor(((k + 1) * w) / c));
      let s = 0;
      let s2 = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          // Lightness, near enough: the square root of linear luminance, so dark text on white counts as much as light on dark.
          const v = Math.sqrt(data[y * w + x]);
          s += v;
          s2 += v * v;
          n++;
        }
      }
      const sd = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
      cells.push(Math.min(9, Math.round(sd * 30)));
    }
  }
  return { cols: c, rows, cells };
}
