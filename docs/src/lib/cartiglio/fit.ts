/**
 * Fit: where the picture lands in its box, what the crop hides, and how to steer the crop so
 * every callout stays in view. All of it is the arithmetic of CSS `object-fit` and
 * `object-position`, so a host that sets those two properties gets the same picture this computes.
 */

import type { Region, Spot } from './address.js';
import { boundsOf } from './address.js';

export interface Size {
  readonly w: number;
  readonly h: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** How the picture fills its box: `cover` crops to fill, `contain` shows it whole. */
export type FitMode = 'cover' | 'contain';

export interface FitOptions {
  readonly mode: FitMode;
  /** `object-position` as 0..1 on each axis. Default 0.5, 0.5 (centered). */
  readonly focusX?: number;
  readonly focusY?: number;
}

/** The picture placed in its box. `drawn` is the full picture's rectangle; `visible` the part inside the box, in picture space. */
export interface Placement {
  readonly box: Rect;
  readonly drawn: Rect;
  readonly visible: Region;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Place a picture of natural size `natural` in `box`, as `object-fit` and `object-position` would. */
export function place(natural: Size, box: Rect, options: FitOptions): Placement {
  const sx = box.w / natural.w;
  const sy = box.h / natural.h;
  const scale = options.mode === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  const dw = natural.w * scale;
  const dh = natural.h * scale;
  const fx = clamp01(options.focusX ?? 0.5);
  const fy = clamp01(options.focusY ?? 0.5);
  const drawn = { x: box.x + (box.w - dw) * fx, y: box.y + (box.h - dh) * fy, w: dw, h: dh };
  const visible: Region = {
    kind: 'region',
    x0: clamp01((box.x - drawn.x) / dw),
    y0: clamp01((box.y - drawn.y) / dh),
    x1: clamp01((box.x + box.w - drawn.x) / dw),
    y1: clamp01((box.y + box.h - drawn.y) / dh),
  };
  return { box, drawn, visible };
}

/** A picture-space point in the box's coordinates. */
export function toBox(p: Placement, x: number, y: number): readonly [number, number] {
  return [p.drawn.x + x * p.drawn.w, p.drawn.y + y * p.drawn.h];
}

/** How much of a spot the crop leaves: all of it, some of it, or none. */
export type Visibility = 'whole' | 'partial' | 'hidden';

/** The margin, as a share of the picture, a point needs around it to count as in view: its ring must fit. */
export const POINT_CLEARANCE = 0.02;

export function visibility(p: Placement, spot: Spot): Visibility {
  const v = p.visible;
  if (spot.kind === 'point') {
    const inside = spot.x >= v.x0 && spot.x <= v.x1 && spot.y >= v.y0 && spot.y <= v.y1;
    if (!inside) return 'hidden';
    const clear =
      spot.x - v.x0 >= POINT_CLEARANCE &&
      v.x1 - spot.x >= POINT_CLEARANCE &&
      spot.y - v.y0 >= POINT_CLEARANCE &&
      v.y1 - spot.y >= POINT_CLEARANCE;
    return clear ? 'whole' : 'partial';
  }
  const ix = Math.min(spot.x1, v.x1) - Math.max(spot.x0, v.x0);
  const iy = Math.min(spot.y1, v.y1) - Math.max(spot.y0, v.y0);
  if (ix <= 0 || iy <= 0) return 'hidden';
  const whole = spot.x0 >= v.x0 && spot.x1 <= v.x1 && spot.y0 >= v.y0 && spot.y1 <= v.y1;
  return whole ? 'whole' : 'partial';
}

export interface Steer {
  readonly focusX: number;
  readonly focusY: number;
  /** True when one window holds every spot; false when the spots span more than the crop can show. */
  readonly holdsAll: boolean;
}

/**
 * Choose `object-position` for a `cover` fit so the crop holds every spot. Among the positions that
 * do, keep the one closest to `preferred` (default centered), so a picture with one callout near its
 * middle is not shifted at all. When no position holds them all, center the window on their bounds.
 */
export function steer(natural: Size, box: Size, spots: readonly Spot[], preferred?: { x?: number; y?: number }): Steer {
  const px = clamp01(preferred?.x ?? 0.5);
  const py = clamp01(preferred?.y ?? 0.5);
  const bounds = boundsOf(spots);
  if (!bounds) return { focusX: px, focusY: py, holdsAll: true };
  const scale = Math.max(box.w / natural.w, box.h / natural.h);
  const ax = axis(box.w / (natural.w * scale), bounds.x0 - POINT_CLEARANCE, bounds.x1 + POINT_CLEARANCE, px);
  const ay = axis(box.h / (natural.h * scale), bounds.y0 - POINT_CLEARANCE, bounds.y1 + POINT_CLEARANCE, py);
  return { focusX: ax.focus, focusY: ay.focus, holdsAll: ax.holds && ay.holds };
}

/** One axis: the window is `win` long (0..1 of the picture); it must hold [lo, hi]. */
function axis(win: number, lo: number, hi: number, preferred: number): { focus: number; holds: boolean } {
  const slack = 1 - win;
  if (slack <= 1e-9) return { focus: preferred, holds: true };
  const a = clamp01(lo);
  const b = clamp01(hi);
  // The window starts at s = focus * slack and covers [s, s + win].
  const sMin = Math.max(0, b - win);
  const sMax = Math.min(slack, a);
  const want = preferred * slack;
  if (sMin <= sMax) {
    const s = Math.min(sMax, Math.max(sMin, want));
    return { focus: s / slack, holds: true };
  }
  const s = Math.min(slack, Math.max(0, (a + b) / 2 - win / 2));
  return { focus: s / slack, holds: false };
}
