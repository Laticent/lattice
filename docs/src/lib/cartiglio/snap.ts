/**
 * Snap: fit a region's ring to the subject inside it.
 *
 * The author writes a rough rectangle (`for=C3-E4`); `snap` asks for the ring to hug what is in it.
 * The subject is whatever stands apart from the background, and the background is read from the
 * region's own border, where the subject usually is not. Snap only ever SHRINKS the region: the ring
 * never covers more than the author wrote. When it finds nothing to hug, or the subject fills the
 * whole region, it keeps the rectangle and says why, rather than guess.
 */

import type { Region } from './address.js';
import type { Luma } from './ink.js';

export type SnapResult =
  | { readonly snapped: true; readonly region: Region }
  | { readonly snapped: false; readonly region: Region; readonly reason: 'no-subject' | 'fills-region' | 'too-small' };

/** The least difference from the background, in relative luminance, that counts as subject. */
export const SNAP_THRESHOLD = 0.06;
/** A row or column is part of the subject when at least this share of it differs from the background. */
export const SNAP_LINE_SHARE = 0.04;
/** Padding around the subject, as a share of the region's size on each axis. */
export const SNAP_PAD = 0.04;
/** A subject this share of the region (by area) or less is noise; this share or more is the whole region. */
export const SNAP_MIN_AREA = 0.06;
export const SNAP_MAX_AREA = 0.9;

export function snap(luma: Luma, region: Region): SnapResult {
  const { w, h, data } = luma;
  const a = Math.max(0, Math.floor(region.x0 * w));
  const b = Math.min(w, Math.ceil(region.x1 * w));
  const c = Math.max(0, Math.floor(region.y0 * h));
  const d = Math.min(h, Math.ceil(region.y1 * h));
  const rw = b - a;
  const rh = d - c;
  if (rw < 8 || rh < 8) return { snapped: false, region, reason: 'too-small' };

  // The background: the median of the region's one-pixel border, with its spread (median absolute deviation).
  const border: number[] = [];
  for (let x = a; x < b; x++) border.push(data[c * w + x], data[(d - 1) * w + x]);
  for (let y = c + 1; y < d - 1; y++) border.push(data[y * w + a], data[y * w + b - 1]);
  const bg = median(border);
  const spread = median(border.map((v) => Math.abs(v - bg)));
  const threshold = Math.max(SNAP_THRESHOLD, 3 * spread);

  const rowHits = new Uint32Array(rh);
  const colHits = new Uint32Array(rw);
  for (let y = c; y < d; y++) {
    for (let x = a; x < b; x++) {
      if (Math.abs(data[y * w + x] - bg) > threshold) {
        rowHits[y - c]++;
        colHits[x - a]++;
      }
    }
  }
  const rows = span(rowHits, rw * SNAP_LINE_SHARE);
  const cols = span(colHits, rh * SNAP_LINE_SHARE);
  if (!rows || !cols) return { snapped: false, region, reason: 'no-subject' };

  const area = ((rows[1] - rows[0]) * (cols[1] - cols[0])) / (rw * rh);
  if (area < SNAP_MIN_AREA) return { snapped: false, region, reason: 'no-subject' };
  if (area >= SNAP_MAX_AREA) return { snapped: false, region, reason: 'fills-region' };

  const px = (region.x1 - region.x0) * SNAP_PAD;
  const py = (region.y1 - region.y0) * SNAP_PAD;
  return {
    snapped: true,
    region: {
      kind: 'region',
      x0: Math.max(region.x0, (a + cols[0]) / w - px),
      x1: Math.min(region.x1, (a + cols[1]) / w + px),
      y0: Math.max(region.y0, (c + rows[0]) / h - py),
      y1: Math.min(region.y1, (c + rows[1]) / h + py),
    },
  };
}

/** The first and one-past-last index whose count reaches `min`, or null when none does. */
function span(hits: Uint32Array, min: number): [number, number] | null {
  let first = -1;
  let last = -1;
  for (let i = 0; i < hits.length; i++) {
    if (hits[i] >= min) {
      if (first < 0) first = i;
      last = i;
    }
  }
  return first < 0 ? null : [first, last + 1];
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = values.slice().sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
