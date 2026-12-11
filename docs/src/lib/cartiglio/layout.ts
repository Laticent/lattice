/**
 * Layout: where each mark, leader, chip and label goes, in the box's own coordinates.
 *
 * Three styles, one per slide:
 *   leader  a hairline from the mark to a label in a free lane beside the picture
 *   chip    a label on the picture, near its mark, tied to it by a short line
 *   pin     marks with numbered badges; the host sets the notes as a numbered key
 *
 * The refusal: a style that cannot be laid out truthfully is not bent until it fits. A leader that
 * would cross more than a quarter of the picture, a chip with no clear spot, a lane too short for its
 * labels: each falls the whole slide back to `pin`, with the reason, and the host can report it.
 */

import type { Spot } from './address.js';
import type { Placement, Rect, Size } from './fit.js';
import { toBox, visibility } from './fit.js';
import type { Ink } from './ink.js';

export type Style = 'leader' | 'chip' | 'pin';

/** A composition, named as the host lays the picture out. */
export type Composition = 'clean' | 'split' | 'full-bleed' | 'gallery' | 'statement';

/** More callouts than this on one picture read as clutter; the slide takes `pin`. */
export const MAX_DRAWN_LABELS = 5;
/** A leader may run over the picture for at most this share of its width. */
export const MAX_LEADER_RUN = 0.25;

export interface CalloutInput {
  /** The host's id for the callout; echoed on every piece of the layout. */
  readonly id: string;
  /** The number the reader matches: on the badge, the chip and the label. */
  readonly n: number;
  readonly spot: Spot;
  readonly ink: Ink;
  /** The label's measured size, as the host will set it (a chip includes its padding and badge). */
  readonly label: Size;
  readonly spotlight?: boolean;
}

/** A free rectangle beside the picture where leader labels may sit. */
export interface Lane extends Rect {
  readonly side: 'left' | 'right';
}

export interface LayoutInput {
  readonly placement: Placement;
  readonly composition: Composition;
  readonly callouts: readonly CalloutInput[];
  /** The author's override; otherwise the composition picks. */
  readonly style?: Style;
  /** Free lanes for leader labels. None means `leader` is not possible. */
  readonly lanes?: readonly Lane[];
  /** Rectangles nothing may cover: a text card, a caption. */
  readonly obstacles?: readonly Rect[];
  /** The ring's radius. Default: 3% of the box's shorter side, between 12 and 28. */
  readonly ring?: number;
}

export interface RingMark {
  readonly shape: 'ring';
  readonly id: string;
  readonly n: number;
  readonly ink: Ink;
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

export interface BoxMark extends Rect {
  readonly shape: 'box';
  readonly id: string;
  readonly n: number;
  readonly ink: Ink;
  readonly radius: number;
}

export type Mark = RingMark | BoxMark;

export type Pt = readonly [number, number];

export interface Leader {
  readonly id: string;
  readonly ink: Ink;
  /** The run over the picture, drawn in the mark's ink with a halo. Empty when the mark sits on the edge. */
  readonly onPicture: readonly Pt[];
  /** The run beside the picture, drawn as a plain hairline; its last point carries a small dot. */
  readonly offPicture: readonly Pt[];
}

export interface Label extends Rect {
  readonly id: string;
  readonly n: number;
  /** Which edge the leader meets: a right-lane label starts at its left edge. */
  readonly align: 'start' | 'end';
}

export interface Chip extends Rect {
  readonly id: string;
  readonly n: number;
  readonly ink: Ink;
  /** The tie from the mark's edge to the chip's near edge. */
  readonly tie: readonly [Pt, Pt];
}

export interface Badge {
  readonly id: string;
  readonly n: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface Spotlight {
  readonly id: string;
  readonly shape: 'ring' | 'box';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly radius: number;
}

export type DropReason = 'cropped';
export type FallbackReason = 'crowded' | 'long-leader' | 'no-lane' | 'no-room';

export interface Layout {
  readonly style: Style;
  readonly marks: readonly Mark[];
  readonly badges: readonly Badge[];
  readonly leaders: readonly Leader[];
  readonly labels: readonly Label[];
  readonly chips: readonly Chip[];
  /** For `pin`: the drawn callouts' ids in reading order, for the host's numbered key. */
  readonly key: readonly string[];
  readonly spotlight: Spotlight | null;
  /** Callouts not drawn, and why. */
  readonly dropped: readonly { readonly id: string; readonly reason: DropReason }[];
  /** Callouts drawn but cut by the crop's edge. */
  readonly clipped: readonly string[];
  /** Set when the slide asked for (or its composition picked) another style that could not be laid out. */
  readonly fallback: { readonly from: Style; readonly reason: FallbackReason } | null;
}

/** The style a composition picks before any override: a margin takes leaders, a full-bleed picture takes chips. */
export function pickStyle(composition: Composition, count: number, hasLanes: boolean): Style {
  if (count > MAX_DRAWN_LABELS) return 'pin';
  if (composition === 'full-bleed' || composition === 'statement') return 'chip';
  return hasLanes ? 'leader' : 'pin';
}

const GAP = 10;

export function layout(input: LayoutInput): Layout {
  const { placement } = input;
  const box = placement.box;
  const ring = input.ring ?? Math.min(28, Math.max(12, Math.min(box.w, box.h) * 0.03));
  const lanes = input.lanes ?? [];
  const obstacles = input.obstacles ?? [];

  const dropped: { id: string; reason: DropReason }[] = [];
  const clipped: string[] = [];
  const marks: Mark[] = [];
  const drawn: CalloutInput[] = [];
  for (const c of input.callouts) {
    const v = visibility(placement, c.spot);
    if (v === 'hidden') {
      dropped.push({ id: c.id, reason: 'cropped' });
      continue;
    }
    if (v === 'partial') clipped.push(c.id);
    marks.push(markOf(c, placement, ring));
    drawn.push(c);
  }

  const picked = pickStyle(input.composition, drawn.length, lanes.length > 0);
  const wanted: Style = input.style ?? picked;
  const spotlight = spotlightOf(drawn, marks, ring);
  const base = { marks, dropped, clipped, spotlight };

  if (wanted !== 'pin') {
    if (drawn.length > MAX_DRAWN_LABELS) return pin(base, drawn, ring, { from: wanted, reason: 'crowded' });
    const tried = wanted === 'leader' ? leaders(drawn, marks, box, lanes) : chips(drawn, marks, box, obstacles, ring);
    if ('reason' in tried) return pin(base, drawn, ring, { from: wanted, reason: tried.reason });
    return {
      ...base,
      style: wanted,
      badges: [],
      key: [],
      leaders: tried.leaders,
      labels: tried.labels,
      chips: tried.chips,
      fallback: null,
    };
  }
  return pin(base, drawn, ring, null);
}

type Base = Pick<Layout, 'marks' | 'dropped' | 'clipped' | 'spotlight'>;

function pin(base: Base, drawn: readonly CalloutInput[], ring: number, fallback: Layout['fallback']): Layout {
  const r = Math.max(9, ring * 0.62);
  const badges = base.marks.map((m) =>
    m.shape === 'ring'
      ? { id: m.id, n: m.n, x: m.cx + m.r * Math.SQRT1_2, y: m.cy - m.r * Math.SQRT1_2, r }
      : { id: m.id, n: m.n, x: m.x + m.w, y: m.y, r },
  );
  const key = drawn
    .slice()
    .sort((a, b) => a.n - b.n)
    .map((c) => c.id);
  return { ...base, style: 'pin', badges, key, leaders: [], labels: [], chips: [], fallback };
}

function markOf(c: CalloutInput, p: Placement, ring: number): Mark {
  if (c.spot.kind === 'point') {
    const [cx, cy] = toBox(p, c.spot.x, c.spot.y);
    return { shape: 'ring', id: c.id, n: c.n, ink: c.ink, cx, cy, r: ring };
  }
  const [x0, y0] = toBox(p, c.spot.x0, c.spot.y0);
  const [x1, y1] = toBox(p, c.spot.x1, c.spot.y1);
  const b = p.box;
  // A region the crop cuts is ringed where it is visible.
  const cx0 = Math.max(x0, b.x);
  const cy0 = Math.max(y0, b.y);
  const cx1 = Math.min(x1, b.x + b.w);
  const cy1 = Math.min(y1, b.y + b.h);
  const w = cx1 - cx0;
  const h = cy1 - cy0;
  return { shape: 'box', id: c.id, n: c.n, ink: c.ink, x: cx0, y: cy0, w, h, radius: Math.min(ring * 0.45, w / 4, h / 4) };
}

function spotlightOf(drawn: readonly CalloutInput[], marks: readonly Mark[], ring: number): Spotlight | null {
  const i = drawn.findIndex((c) => c.spotlight);
  if (i < 0) return null;
  const m = marks[i];
  if (m.shape === 'box') return { id: m.id, shape: 'box', x: m.x, y: m.y, w: m.w, h: m.h, radius: m.radius };
  const r = ring * 3;
  return { id: m.id, shape: 'ring', x: m.cx - r, y: m.cy - r, w: 2 * r, h: 2 * r, radius: r };
}

type Placed =
  | { readonly leaders: Leader[]; readonly labels: Label[]; readonly chips: Chip[] }
  | { readonly reason: FallbackReason };

/** The point on a mark's edge a line leaves from, toward `side`, at height `y` where a box allows. */
function edgeToward(m: Mark, side: 'left' | 'right', y: number): Pt {
  if (m.shape === 'ring') return [side === 'right' ? m.cx + m.r : m.cx - m.r, m.cy];
  const inset = Math.min(m.radius + 4, m.h / 2);
  const yy = Math.min(m.y + m.h - inset, Math.max(m.y + inset, y));
  return [side === 'right' ? m.x + m.w : m.x, yy];
}

function leaders(drawn: readonly CalloutInput[], marks: readonly Mark[], box: Rect, lanes: readonly Lane[]): Placed {
  if (!lanes.length) return { reason: 'no-lane' };
  const center = (m: Mark) => (m.shape === 'ring' ? m.cx : m.x + m.w / 2);
  const middle = (m: Mark) => (m.shape === 'ring' ? m.cy : m.y + m.h / 2);
  const laneOf = (m: Mark): Lane => {
    const c = center(m);
    let best = lanes[0];
    for (const l of lanes) {
      const d = Math.abs(l.x + l.w / 2 - c);
      if (d < Math.abs(best.x + best.w / 2 - c)) best = l;
    }
    return best;
  };

  // Every leader first: one that would cross too much of the picture sends the slide to `pin`.
  const byLane = new Map<Lane, number[]>();
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    const l = laneOf(m);
    const edgeX = l.side === 'right' ? box.x + box.w : box.x;
    if (Math.abs(edgeX - edgeToward(m, l.side, middle(m))[0]) > MAX_LEADER_RUN * box.w) return { reason: 'long-leader' };
    if (drawn[i].label.w > l.w - 2 * GAP) return { reason: 'no-room' };
    byLane.set(l, [...(byLane.get(l) ?? []), i]);
  }

  // Each lane's labels, top to bottom, level with their marks where they can be, pushed apart where they meet.
  const labels: Label[] = [];
  const out: Leader[] = [];
  for (const [lane, idx] of byLane) {
    const order = idx.slice().sort((a, b) => middle(marks[a]) - middle(marks[b]));
    const ys = order.map((i) => middle(marks[i]) - drawn[i].label.h / 2);
    for (let k = 0; k < ys.length; k++) {
      const floor = k ? ys[k - 1] + drawn[order[k - 1]].label.h + GAP : lane.y;
      ys[k] = Math.max(ys[k], floor);
    }
    for (let k = ys.length - 1; k >= 0; k--) {
      const h = drawn[order[k]].label.h;
      const ceil = k < ys.length - 1 ? ys[k + 1] - GAP - h : lane.y + lane.h - h;
      ys[k] = Math.min(ys[k], ceil);
    }
    if (ys[0] < lane.y - 0.5) return { reason: 'no-room' };

    const right = lane.side === 'right';
    const dir = right ? 1 : -1;
    const edgeX = right ? box.x + box.w : box.x;
    order.forEach((i, k) => {
      const c = drawn[i];
      const lx = right ? lane.x + GAP + 6 : lane.x + lane.w - GAP - 6 - c.label.w;
      const ly = ys[k];
      const cy = ly + c.label.h / 2;
      labels.push({ id: c.id, n: c.n, x: lx, y: ly, w: c.label.w, h: c.label.h, align: right ? 'start' : 'end' });
      const start = edgeToward(marks[i], lane.side, cy);
      const onPicture: Pt[] = Math.abs(edgeX - start[0]) > 1 ? [start, [edgeX, start[1]]] : [];
      const elbow: Pt = [edgeX + dir * 20, start[1]];
      const endX = right ? lx - 6 : lx + c.label.w + 6;
      const offPicture: Pt[] =
        Math.abs(cy - start[1]) < 2
          ? [[edgeX, start[1]], [endX, start[1]]]
          : [[edgeX, start[1]], elbow, [elbow[0] + dir * 14, cy], [endX, cy]];
      out.push({ id: c.id, ink: c.ink, onPicture, offPicture });
    });
  }
  return { leaders: out, labels, chips: [] };
}

const overlaps = (a: Rect, b: Rect, pad = 0) =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

function markRect(m: Mark): Rect {
  return m.shape === 'ring' ? { x: m.cx - m.r, y: m.cy - m.r, w: 2 * m.r, h: 2 * m.r } : m;
}

function chips(
  drawn: readonly CalloutInput[],
  marks: readonly Mark[],
  box: Rect,
  obstacles: readonly Rect[],
  ring: number,
): Placed {
  const inset = 12;
  const tie = ring * 2.4;
  const taken: Rect[] = [...obstacles, ...marks.map(markRect)];
  const placed: Chip[] = [];
  for (let i = 0; i < drawn.length; i++) {
    const c = drawn[i];
    const m = marks[i];
    const r = markRect(m);
    const { w, h } = c.label;
    // Candidates, in preference: beside and a little above the mark, right then left; then below.
    const d = m.shape === 'ring' ? tie * Math.SQRT1_2 : 0;
    const cands: { rect: Rect; from: Pt; to: Pt }[] =
      m.shape === 'ring'
        ? [
            chipAt(m.cx + m.r * Math.SQRT1_2, m.cy - m.r * Math.SQRT1_2, d, -d, w, h, 'right'),
            chipAt(m.cx - m.r * Math.SQRT1_2, m.cy - m.r * Math.SQRT1_2, -d, -d, w, h, 'left'),
            chipAt(m.cx + m.r * Math.SQRT1_2, m.cy + m.r * Math.SQRT1_2, d, d, w, h, 'right'),
            chipAt(m.cx - m.r * Math.SQRT1_2, m.cy + m.r * Math.SQRT1_2, -d, d, w, h, 'left'),
          ]
        : [
            { rect: { x: r.x, y: r.y + r.h + GAP + 4, w, h }, from: [r.x + 16, r.y + r.h], to: [r.x + 16, r.y + r.h + GAP + 4] },
            { rect: { x: r.x, y: r.y - GAP - 4 - h, w, h }, from: [r.x + 16, r.y], to: [r.x + 16, r.y - GAP - 4] },
            { rect: { x: r.x + r.w - w, y: r.y + r.h + GAP + 4, w, h }, from: [r.x + r.w - 16, r.y + r.h], to: [r.x + r.w - 16, r.y + r.h + GAP + 4] },
            { rect: { x: r.x + 12, y: r.y + 12, w, h }, from: [r.x + 12, r.y + 12], to: [r.x + 12, r.y + 12] },
          ];
    const inside = (q: Rect) =>
      q.x >= box.x + inset && q.y >= box.y + inset && q.x + q.w <= box.x + box.w - inset && q.y + q.h <= box.y + box.h - inset;
    const own = markRect(m);
    const fit = cands.find(
      (k) =>
        inside(k.rect) &&
        !taken.some((t) => t !== own && overlaps(k.rect, t, 6)) &&
        !placed.some((p) => overlaps(k.rect, p, 8)),
    );
    if (!fit) return { reason: 'no-room' };
    placed.push({ id: c.id, n: c.n, ink: c.ink, ...fit.rect, tie: [fit.from, fit.to] });
  }
  return { leaders: [], labels: [], chips: placed };
}

/** A chip tied from `(sx, sy)` on the ring's edge, offset by `(dx, dy)`, set to the given side of the tie's end. */
function chipAt(sx: number, sy: number, dx: number, dy: number, w: number, h: number, side: 'left' | 'right') {
  const ex = sx + dx;
  const ey = sy + dy;
  const rect = { x: side === 'right' ? ex : ex - w, y: ey - h / 2, w, h };
  return { rect, from: [sx, sy] as Pt, to: [ex, ey] as Pt };
}
