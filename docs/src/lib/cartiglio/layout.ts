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
 *
 * Five marks, one per callout: a `box` frame, a `ring`, viewfinder `brackets`, an `underline`, or a
 * `dot`. A span takes a box and a point a ring unless the callout names another. Every mark but the
 * dot leaves the spot it names clear, and a line to a label leaves from the mark's edge, on the side
 * facing the label, so it never crosses what it points at.
 */

import type { Spot } from './address.js';
import type { Placement, Rect, Size } from './fit.js';
import { toBox, visibility } from './fit.js';
import type { Ink, Texture } from './ink.js';

export type Style = 'leader' | 'chip' | 'pin';

/** How a callout marks its spot. */
export type MarkStyle = 'box' | 'ring' | 'brackets' | 'underline' | 'dot';
export const MARK_STYLES: readonly MarkStyle[] = ['box', 'ring', 'brackets', 'underline', 'dot'];
/** The faintest a mark may be drawn: below this it stops reading on a busy picture. */
export const MIN_OPACITY = 0.1;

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
  /** The mark. Default: `box` on a region, `ring` on a point. */
  readonly mark?: MarkStyle;
  /** The mark's and its line's opacity, 0.1 to 1. Labels and chips stay opaque. Default 1. */
  readonly opacity?: number;
  /**
   * A color name the host defines (`accent`, `cat-3`): the mark, its line and its badge draw in it, as the class
   * `cartiglio-tone--<name>` whose `--cartiglio-tone` the host sets. Lowercase letters, digits and hyphens, up to 24;
   * anything else is ignored. Unset, the mark takes light or dark ink from the picture.
   */
  readonly tone?: string;
}

/** A tone name, or undefined when it is not one: it becomes a class, so it is a closed shape. */
export function toneOf(v: unknown): string | undefined {
  return typeof v === 'string' && /^[a-z][a-z0-9-]{0,23}$/.test(v) ? v : undefined;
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
  /**
   * How busy the picture is (`textureOf`). With it, a chip goes where the picture is flattest among the spots that
   * fit, and may sit inside its own region where the region is empty; a leader's labels and a pin's key are unchanged.
   */
  readonly texture?: Texture;
  /** Where a line may run: the slide. A leader that would turn outside it takes the level route instead. */
  readonly bounds?: Rect;
}

/** The texture under a rectangle in box coordinates, 0 (flat) to 9 (busy): the mean of the cells it covers. */
export function busyness(t: Texture, p: Placement, r: Rect): number {
  const { drawn } = p;
  const c0 = Math.max(0, Math.floor(((r.x - drawn.x) / drawn.w) * t.cols));
  const c1 = Math.min(t.cols - 1, Math.floor(((r.x + r.w - drawn.x) / drawn.w) * t.cols));
  const r0 = Math.max(0, Math.floor(((r.y - drawn.y) / drawn.h) * t.rows));
  const r1 = Math.min(t.rows - 1, Math.floor(((r.y + r.h - drawn.y) / drawn.h) * t.rows));
  let s = 0;
  let n = 0;
  for (let y = r0; y <= r1; y++) {
    for (let x = c0; x <= c1; x++) {
      s += t.cells[y * t.cols + x] ?? 0;
      n++;
    }
  }
  return n ? s / n : 0;
}

/** A spot this flat (on the 0..9 scale) covers nothing a reader needs: a chip may sit there inside its own region. */
export const FLAT = 1;

interface MarkCommon {
  readonly id: string;
  readonly n: number;
  readonly ink: Ink;
  /** 0.1 to 1: the mark's and its line's opacity. */
  readonly opacity: number;
  /** The host's color name for the mark, its line and its badge; unset, the light or dark ink. */
  readonly tone?: string;
  /** What the callout points at: a region, or a point's square of side 2r. */
  readonly on: 'point' | 'region';
  /**
   * The rectangle the mark names: a region, or a point's square of side 2r. No line to a label crosses it, and only
   * a `dot` covers any of it: a dot marks the middle, so its line ends at the dot's rim, inside.
   */
  readonly target: Rect;
}

/** A circle on a point (rx = ry = r), or the ellipse inscribed in a region. No center dot. */
export interface RingMark extends MarkCommon {
  readonly shape: 'ring';
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
}

/** A rounded frame, its stroke inside the edge. */
export interface BoxMark extends MarkCommon, Rect {
  readonly shape: 'box';
  readonly radius: number;
}

/** Four viewfinder corners, the sides open. */
export interface BracketsMark extends MarkCommon, Rect {
  readonly shape: 'brackets';
  readonly arm: number;
}

/** One stroke just under the target, its width. */
export interface UnderlineMark extends MarkCommon {
  readonly shape: 'underline';
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
}

/** A small solid dot on the spot, or at a region's center. The one mark that covers what it names. */
export interface DotMark extends MarkCommon {
  readonly shape: 'dot';
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

export type Mark = RingMark | BoxMark | BracketsMark | UnderlineMark | DotMark;

export type Pt = readonly [number, number];

export interface Leader {
  readonly id: string;
  readonly ink: Ink;
  /** The mark's opacity, which its leader shares. */
  readonly opacity: number;
  readonly tone?: string;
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
  /** The mark's opacity, which the tie shares; the chip itself stays opaque. */
  readonly opacity: number;
  readonly tone?: string;
  /** The tie from the mark's edge to the chip's near edge. */
  readonly tie: readonly [Pt, Pt];
}

export interface Badge {
  readonly id: string;
  readonly n: number;
  readonly tone?: string;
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
    const busy = input.texture ? (r: Rect) => busyness(input.texture as Texture, placement, r) : null;
    const tried = wanted === 'leader' ? leaders(drawn, marks, box, lanes, obstacles, input.bounds ?? null) : chips(drawn, marks, box, obstacles, ring, busy);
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
  const badges = base.marks.map((m) => {
    const [x, y] = badgeAt(m, r);
    return { id: m.id, n: m.n, x, y, r, ...(m.tone ? { tone: m.tone } : {}) };
  });
  const key = drawn
    .slice()
    .sort((a, b) => a.n - b.n)
    .map((c) => c.id);
  return { ...base, style: 'pin', badges, key, leaders: [], labels: [], chips: [], fallback };
}

/** Where a pin's badge sits: on a ring's upper right, a frame's top-right corner, an underline's end, beside a dot. */
function badgeAt(m: Mark, r: number): Pt {
  switch (m.shape) {
    case 'ring':
      return [m.cx + m.rx * Math.SQRT1_2, m.cy - m.ry * Math.SQRT1_2];
    case 'underline':
      return [m.x1, m.y];
    case 'dot': {
      const d = (m.r + r + 2) * Math.SQRT1_2;
      return [m.cx + d, m.cy - d];
    }
    default:
      return [m.x + m.w, m.y];
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** An underline's distance below its target: the halo's half-width and a hair of air. */
const UNDER_GAP = 5;

function markOf(c: CalloutInput, p: Placement, ring: number): Mark {
  const b = p.box;
  let target: Rect;
  if (c.spot.kind === 'point') {
    const [cx, cy] = toBox(p, c.spot.x, c.spot.y);
    target = { x: cx - ring, y: cy - ring, w: 2 * ring, h: 2 * ring };
  } else {
    const [x0, y0] = toBox(p, c.spot.x0, c.spot.y0);
    const [x1, y1] = toBox(p, c.spot.x1, c.spot.y1);
    // A region the crop cuts is marked where it is visible.
    const cx0 = Math.max(x0, b.x);
    const cy0 = Math.max(y0, b.y);
    target = { x: cx0, y: cy0, w: Math.min(x1, b.x + b.w) - cx0, h: Math.min(y1, b.y + b.h) - cy0 };
  }
  const on = c.spot.kind;
  const shape: MarkStyle = c.mark ?? (on === 'point' ? 'ring' : 'box');
  const opacity = clamp(Number.isFinite(c.opacity) ? (c.opacity as number) : 1, MIN_OPACITY, 1);
  const tone = toneOf(c.tone);
  const common = { id: c.id, n: c.n, ink: c.ink, opacity, on, target, ...(tone ? { tone } : {}) };
  const { x, y, w, h } = target;
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (shape) {
    case 'ring':
      return { ...common, shape, cx, cy, rx: w / 2, ry: h / 2 };
    case 'brackets':
      return { ...common, shape, x, y, w, h, arm: clamp(Math.min(w, h) * 0.22, 6, 40) };
    case 'underline':
      return { ...common, shape, x0: x, x1: x + w, y: Math.min(y + h + UNDER_GAP, b.y + b.h - 2) };
    case 'dot': {
      const r = Math.max(4, ring * 0.3);
      return { ...common, shape, cx, cy, r };
    }
    default:
      return { ...common, shape: 'box', x, y, w, h, radius: Math.min(ring * 0.45, w / 4, h / 4) };
  }
}

/** The length a bracket's arm is drawn at: its own, or half the side when the side is shorter (svg.ts draws the same). */
function armOf(m: BracketsMark): number {
  return Math.max(0, Math.min(m.arm, (m.w - 3) / 2, (m.h - 3) / 2));
}

/**
 * Brackets draw only their corners: a point on their rectangle's side, moved along that side onto the nearest arm, so
 * a line ends on ink and never in the open middle of a side.
 */
function ontoArm(m: BracketsMark, p: Pt): Pt {
  const a = armOf(m);
  const along = (v: number, lo: number, hi: number) => {
    const near = v - lo <= hi - v ? lo : hi;
    return near === lo ? Math.min(Math.max(v, lo + 1.5), lo + 1.5 + Math.max(1, a - 1)) : Math.max(Math.min(v, hi - 1.5), hi - 1.5 - Math.max(1, a - 1));
  };
  const onSide = Math.abs(p[0] - m.x) < 0.01 || Math.abs(p[0] - (m.x + m.w)) < 0.01;
  return onSide ? [p[0], along(p[1], m.y, m.y + m.h)] : [along(p[0], m.x, m.x + m.w), p[1]];
}

/** The rectangle a mark's ink covers. */
export function markBounds(m: Mark): Rect {
  switch (m.shape) {
    case 'ring':
      return { x: m.cx - m.rx, y: m.cy - m.ry, w: 2 * m.rx, h: 2 * m.ry };
    case 'dot':
      return { x: m.cx - m.r, y: m.cy - m.r, w: 2 * m.r, h: 2 * m.r };
    case 'underline':
      return { x: m.x0, y: m.y - 2, w: m.x1 - m.x0, h: 4 };
    default:
      return { x: m.x, y: m.y, w: m.w, h: m.h };
  }
}

/** The mark and what it names together: what another callout's chip must keep clear of. */
function markRect(m: Mark): Rect {
  const a = markBounds(m);
  const t = m.target;
  const x = Math.min(a.x, t.x);
  const y = Math.min(a.y, t.y);
  return { x, y, w: Math.max(a.x + a.w, t.x + t.w) - x, h: Math.max(a.y + a.h, t.y + t.h) - y };
}

/**
 * The point on a mark's edge nearest `to`: where a line toward `to` leaves the mark. A frame's or corners' edge is
 * their rectangle, a ring's its circumference, an underline's its stroke, a dot's its rim.
 */
export function edgeNearest(m: Mark, to: Pt): Pt {
  if (m.shape === 'ring' || m.shape === 'dot') {
    const rx = m.shape === 'ring' ? m.rx : m.r;
    const ry = m.shape === 'ring' ? m.ry : m.r;
    const a = Math.atan2((to[1] - m.cy) / (ry || 1), (to[0] - m.cx) / (rx || 1));
    return [m.cx + rx * Math.cos(a), m.cy + ry * Math.sin(a)];
  }
  if (m.shape === 'underline') return [clamp(to[0], m.x0, m.x1), m.y];
  const px = clamp(to[0], m.x, m.x + m.w);
  const py = clamp(to[1], m.y, m.y + m.h);
  let edge: Pt;
  if (px !== to[0] || py !== to[1]) {
    // Outside: the rectangle's nearest point.
    edge = [px, py];
  } else {
    // Inside: out through the nearest side.
    const d = [px - m.x, m.x + m.w - px, py - m.y, m.y + m.h - py];
    const i = d.indexOf(Math.min(...d));
    edge = i === 0 ? [m.x, py] : i === 1 ? [m.x + m.w, py] : i === 2 ? [px, m.y] : [px, m.y + m.h];
  }
  return m.shape === 'brackets' ? ontoArm(m, edge) : edge;
}

function spotlightOf(drawn: readonly CalloutInput[], marks: readonly Mark[], ring: number): Spotlight | null {
  const i = drawn.findIndex((c) => c.spotlight);
  if (i < 0) return null;
  const m = marks[i];
  const t = m.target;
  if (m.on === 'region') {
    const radius = m.shape === 'box' ? m.radius : Math.min(ring * 0.45, t.w / 4, t.h / 4);
    return { id: m.id, shape: 'box', x: t.x, y: t.y, w: t.w, h: t.h, radius };
  }
  const r = ring * 3;
  const cx = t.x + t.w / 2;
  const cy = t.y + t.h / 2;
  return { id: m.id, shape: 'ring', x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, radius: r };
}

type Placed =
  | { readonly leaders: Leader[]; readonly labels: Label[]; readonly chips: Chip[] }
  | { readonly reason: FallbackReason };

/**
 * The point on a mark's edge a leader leaves from, toward a label in the lane on `side` at height `y`. The run over the
 * picture is level from here to the picture's edge, so it starts where a level line clears the target: a ring's or a
 * dot's widest point, an underline's end, a frame's facing side at the label's height where the frame allows.
 */
function edgeToward(m: Mark, side: 'left' | 'right', y: number): Pt {
  const right = side === 'right';
  switch (m.shape) {
    case 'ring':
      return [right ? m.cx + m.rx : m.cx - m.rx, m.cy];
    case 'dot':
      return [right ? m.cx + m.r : m.cx - m.r, m.cy];
    case 'underline':
      return [right ? m.x1 : m.x0, m.y];
    case 'brackets':
      // On the facing side's arm nearest the label's height: brackets draw nothing in the middle of a side.
      return ontoArm(m, [right ? m.x + m.w : m.x, clamp(y, m.y, m.y + m.h)]);
    default: {
      const inset = Math.min(m.radius + 4, m.h / 2);
      const yy = Math.min(m.y + m.h - inset, Math.max(m.y + inset, y));
      return [right ? m.x + m.w : m.x, yy];
    }
  }
}

/**
 * A mark that hugs the picture's top or bottom edge leaves it the short way: straight out through that edge, then
 * round to its lane beside the picture, so its run over the picture crosses no neighbor on the way. Taken when that
 * run is at most half the level one and short (a toolbar's control, a status bar's), and the level run is neither too
 * short to cross anything nor too long to go round. Null otherwise.
 */
/** Room a leader needs beyond the picture's edge to turn toward its lane. */
const TURN_ROOM = 8;

function shortExit(
  m: Mark,
  box: Rect,
  sideRun: number,
  side: 'left' | 'right',
  bounds: Rect | null,
): { start: Pt; edgeY: number; run: number; room: number } | null {
  const t = m.target;
  // A frame leaves from the middle of its top or bottom side; brackets from the arm on the corner nearest the lane.
  const cx = m.shape === 'brackets' ? (side === 'right' ? m.x + m.w - armOf(m) / 2 : m.x + armOf(m) / 2) : t.x + t.w / 2;
  const top: Pt | null =
    m.shape === 'underline' ? null : m.shape === 'ring' ? [m.cx, m.cy - m.ry] : m.shape === 'dot' ? [m.cx, m.cy - m.r] : [cx, m.y];
  const bottom: Pt =
    m.shape === 'underline' ? [cx, m.y] : m.shape === 'ring' ? [m.cx, m.cy + m.ry] : m.shape === 'dot' ? [m.cx, m.cy + m.r] : [cx, m.y + m.h];
  // The turn runs outside the picture: an edge flush with the slide's (a split panel's) has no room for one.
  const roomUp = bounds ? box.y - bounds.y : Infinity;
  const roomDown = bounds ? bounds.y + bounds.h - (box.y + box.h) : Infinity;
  const up = top && roomUp >= TURN_ROOM ? top[1] - box.y : Infinity;
  const down = roomDown >= TURN_ROOM ? box.y + box.h - bottom[1] : Infinity;
  const run = Math.min(up, down);
  // Worth it only when the level run is long enough to cross a neighbor (8% of the width), and not so long that the way
  // round, in the margin along the picture's edge, reads as a loop rather than a leader (35%).
  if (!(run <= sideRun / 2 && run <= box.h * 0.12 && sideRun >= box.w * 0.08 && sideRun <= box.w * 0.35)) return null;
  return up <= down
    ? { start: top as Pt, edgeY: box.y, run, room: roomUp }
    : { start: bottom, edgeY: box.y + box.h, run, room: roomDown };
}

function leaders(
  drawn: readonly CalloutInput[],
  marks: readonly Mark[],
  box: Rect,
  lanes: readonly Lane[],
  obstacles: readonly Rect[] = [],
  bounds: Rect | null = null,
): Placed {
  if (!lanes.length) return { reason: 'no-lane' };
  const center = (m: Mark) => m.target.x + m.target.w / 2;
  const middle = (m: Mark) => m.target.y + m.target.h / 2;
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
    const sideRun = Math.abs(edgeX - edgeToward(m, l.side, middle(m))[0]);
    if (sideRun > MAX_LEADER_RUN * box.w && !shortExit(m, box, sideRun, l.side, bounds)) return { reason: 'long-leader' };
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
    // Leaders that leave through the top or bottom edge run round in the margin, each a step further out, so two never
    // share a line; the one nearest the lane runs innermost.
    const exits = new Map<number, ReturnType<typeof shortExit>>();
    for (const i of order) {
      const level = edgeToward(marks[i], lane.side, middle(marks[i]));
      exits.set(i, shortExit(marks[i], box, Math.abs(edgeX - level[0]), lane.side, bounds));
    }
    let blocked = false;
    const rank = new Map<number, number>();
    const across = new Map<number, number>();
    for (const edge of [box.y, box.y + box.h]) {
      const on = order.filter((i) => exits.get(i)?.edgeY === edge);
      // Tight room above or below spreads the turns evenly; too tight to keep them 3px apart sends the slide to `pin`.
      const room = on.length ? (exits.get(on[0]) as { room: number }).room : Infinity;
      if (on.length && (room - 3) / on.length < 3) return { reason: 'no-room' };
      for (const i of on) across.set(i, on.length);
      on
        .sort((a, b) => Math.abs(edgeX - (exits.get(a) as { start: Pt }).start[0]) - Math.abs(edgeX - (exits.get(b) as { start: Pt }).start[0]))
        .forEach((i, r) => {
          rank.set(i, r);
        });
    }
    order.forEach((i, k) => {
      const c = drawn[i];
      const lx = right ? lane.x + GAP + 6 : lane.x + lane.w - GAP - 6 - c.label.w;
      const ly = ys[k];
      const cy = ly + c.label.h / 2;
      const label: Label = { id: c.id, n: c.n, x: lx, y: ly, w: c.label.w, h: c.label.h, align: right ? 'start' : 'end' };
      // A lane beside the picture may hold the slide's own words (a split slide's text column): a label never covers them.
      if (obstacles.some((o) => overlaps(label, o, 4))) blocked = true;
      labels.push(label);
      // The line runs into the label's number badge: no gap, no end cap for it to leave hanging.
      const endX = right ? lx : lx + c.label.w;
      const level = edgeToward(marks[i], lane.side, cy);
      const short = exits.get(i);
      let onPicture: Pt[];
      let offPicture: Pt[];
      if (short) {
        const { start, edgeY, room } = short;
        const sign = edgeY === box.y ? -1 : 1;
        const r = rank.get(i) ?? 0;
        // Each a step further out, but never past the slide's edge, and never two on one line.
        const n = across.get(i) ?? 1;
        const band = edgeY + sign * Math.min(10 + 7 * r, ((room - 3) * (r + 1)) / n);
        const elbowX = edgeX + dir * (20 + 7 * r);
        onPicture = Math.abs(edgeY - start[1]) > 1 ? [start, [start[0], edgeY]] : [];
        offPicture = [[start[0], edgeY], [start[0], band], [elbowX, band], [elbowX + dir * 14, cy], [endX, cy]];
      } else {
        const start = level;
        const elbow: Pt = [edgeX + dir * 20, start[1]];
        onPicture = Math.abs(edgeX - start[0]) > 1 ? [start, [edgeX, start[1]]] : [];
        offPicture =
          Math.abs(cy - start[1]) < 2
            ? [[edgeX, start[1]], [endX, start[1]]]
            : [[edgeX, start[1]], elbow, [elbow[0] + dir * 14, cy], [endX, cy]];
      }
      const tone = marks[i].tone;
      out.push({ id: c.id, ink: c.ink, opacity: marks[i].opacity, ...(tone ? { tone } : {}), onPicture, offPicture });
    });
    if (blocked) return { reason: 'no-room' };
  }
  return { leaders: out, labels, chips: [] };
}

const overlaps = (a: Rect, b: Rect, pad = 0) =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

function chips(
  drawn: readonly CalloutInput[],
  marks: readonly Mark[],
  box: Rect,
  obstacles: readonly Rect[],
  ring: number,
  busy: ((r: Rect) => number) | null = null,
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
    // Candidates, in preference. Round on a point, beside and a little above the mark, right then left, then below;
    // otherwise below, above, then below on the right. Every tie leaves the mark's edge nearest its chip.
    const round = m.on === 'point' && (m.shape === 'dot' || m.shape === 'ring');
    const cands: { rect: Rect; from: Pt; to: Pt; within?: boolean }[] = [];
    if (round) {
      const rr = m.shape === 'dot' ? m.r : m.rx;
      const d = tie * Math.SQRT1_2;
      const e = rr * Math.SQRT1_2;
      cands.push(
        chipAt(m.cx + e, m.cy - e, d, -d, w, h, 'right'),
        chipAt(m.cx - e, m.cy - e, -d, -d, w, h, 'left'),
        chipAt(m.cx + e, m.cy + e, d, d, w, h, 'right'),
        chipAt(m.cx - e, m.cy + e, -d, d, w, h, 'left'),
      );
    } else {
      const tied = (rect: Rect, to: Pt) => ({ rect, from: edgeNearest(m, to), to });
      // A frame is tied near its corner; an ellipse at its lowest or highest point, the only part on the region's edge.
      const left = m.shape === 'ring' ? m.cx - 16 : r.x;
      const right = m.shape === 'ring' ? m.cx + 16 : r.x + r.w;
      const below = r.y + r.h + GAP + 4;
      const above = r.y - GAP - 4;
      cands.push(
        tied({ x: left, y: below, w, h }, [left + 16, below]),
        tied({ x: left, y: above - h, w, h }, [left + 16, above]),
        tied({ x: right - w, y: below, w, h }, [right - 16, below]),
      );
      if (busy) {
        // Beside the region, level with its top, right then left.
        const top = r.y + Math.min(12, r.h / 4);
        cands.push(
          tied({ x: r.x + r.w + GAP + 4, y: top, w, h }, [r.x + r.w + GAP + 4, top + h / 2]),
          tied({ x: r.x - GAP - 4 - w, y: top, w, h }, [r.x - GAP - 4, top + h / 2]),
        );
        // Inside its own region, where the region is empty: a screenshot's blank margin covers nothing it names. A
        // coarse grid, top-left first; only a flat spot is kept (below).
        const t = m.target;
        const step = Math.max(h, 24);
        for (let y = t.y + inset; y + h <= t.y + t.h - inset; y += step) {
          for (let x = t.x + inset; x + w <= t.x + t.w - inset; x += step) {
            const at: Pt = [x, y];
            cands.push({ rect: { x, y, w, h }, from: at, to: at, within: true });
          }
        }
      }
    }
    const inside = (q: Rect) =>
      q.x >= box.x + inset && q.y >= box.y + inset && q.x + q.w <= box.x + box.w - inset && q.y + q.h <= box.y + box.h - inset;
    // A chip never covers a mark or what it names, its own included, unless it sits on an empty part of its own region;
    // and a tie never crosses its own target.
    const ownAt = obstacles.length + i;
    const ok = (k: (typeof cands)[number]) =>
      inside(k.rect) &&
      // A round mark's tie runs straight out from its center, so it cannot; a frame's might, from an underline. A dot
      // marks the middle of what it names, so its tie starts inside it.
      (round || m.shape === 'dot' || k.within || !crosses(k.from, k.to, m.target)) &&
      !taken.some((t, j) => !(k.within && j === ownAt) && overlaps(k.rect, t, 6)) &&
      !placed.some((p) => overlaps(k.rect, p, 8)) &&
      (!k.within || (busy !== null && busy(k.rect) <= FLAT));
    let fit: (typeof cands)[number] | undefined;
    if (busy) {
      // The flattest spot that fits wins; the order above breaks a near tie, and a spot inside the region pays a little.
      let best = Infinity;
      cands.forEach((k, j) => {
        if (!ok(k)) return;
        const score = busy(k.rect) + (k.within ? 0.5 : 0) + 0.05 * j;
        if (score < best) {
          best = score;
          fit = k;
        }
      });
    } else fit = cands.find(ok);
    if (!fit) return { reason: 'no-room' };
    placed.push({ id: c.id, n: c.n, ink: c.ink, opacity: m.opacity, ...(m.tone ? { tone: m.tone } : {}), ...fit.rect, tie: [fit.from, fit.to] });
  }
  return { leaders: [], labels: [], chips: placed };
}

/** Whether the segment a→b passes through the inside of `r` (its edge, and a pixel in from it, do not count). */
export function crosses(a: Pt, b: Pt, r: Rect): boolean {
  const x0 = r.x + 1;
  const y0 = r.y + 1;
  const x1 = r.x + r.w - 1;
  const y1 = r.y + r.h - 1;
  if (x1 <= x0 || y1 <= y0) return false;
  // Liang-Barsky: clip the segment to the shrunk rectangle; anything left is inside.
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const sides: [number, number][] = [
    [-dx, a[0] - x0],
    [dx, x1 - a[0]],
    [-dy, a[1] - y0],
    [dy, y1 - a[1]],
  ];
  for (const [p, q] of sides) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return t1 - t0 > 1e-9;
}

/** A chip tied from `(sx, sy)` on the ring's edge, offset by `(dx, dy)`, set to the given side of the tie's end. */
function chipAt(sx: number, sy: number, dx: number, dy: number, w: number, h: number, side: 'left' | 'right') {
  const ex = sx + dx;
  const ey = sy + dy;
  const rect = { x: side === 'right' ? ex : ex - w, y: ey - h / 2, w, h };
  return { rect, from: [sx, sy] as Pt, to: [ex, ey] as Pt };
}
