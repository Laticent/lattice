/**
 * The `tree` strategy: every guillotine arrangement of up to MAX_TREE_ITEMS fixed-shape items.
 *
 * A guillotine layout is one where every cut runs all the way across the region it divides, so
 * the layout is a binary tree of side-by-side (`V`) and stacked (`H`) joins. Each node stores
 * its width at height `h` as the line `p·h + q` (q carries the gutters), so a tile that spans
 * several grid tracks keeps its exact shape (BRIC: C. Brian Atkins, ACM Multimedia 2008).
 *
 * This is the collage packer that lived in Feybon's lib/core/collage-pack.js, moved here and
 * made faster without changing one byte of what it returns
 * (engineering/decisions/2026-10-16-mosaico-layout-library.md §3, §8 slice 1):
 *
 * - The dedupe key's tile-balance term is computed by a walk that writes areas into a reused
 *   buffer, not by laying out a fresh array of rectangle objects per candidate, and keys are
 *   packed integers.
 * - `free` builds a mirror (B beside A for A beside B) only when it could survive the dedupe: when
 *   a key term sits on a rounding boundary (see NEAR_HALF in `enumerate`).
 * - `ordered` visits only contiguous runs of the written order (interval dynamic programming).
 *   Within a run it tries splits in the order the subset loop did, longest prefix first, because
 *   the dedupe keeps the first node it sees and a different order could keep a different one.
 * - Checking the roots skips a root as soon as a lower bound on its score already loses to the
 *   best so far: first `empty`, `crop` and the least `share` can be (known before any layout), then
 *   the full score (before the two track passes). A skipped root could never have been chosen, so
 *   the winner is the same root the full check picked.
 *
 * With `unbeaten`, the best score is not the last word: a root that beats it on every measure a viewer
 * sees (empty space, crop, smallest tile, the hero's size and lead) is taken instead (`beats`).
 *
 * The dedupe keeps one of two mirror images, and their gutters fall in different places. So a root
 * that leaves a zero-size track is tried with its sides swapped before it is given up (`drawable`).
 */

import type { Rect, TreeJoin, TreeLeaf, TreeNode, TreeWeights } from './types.js';

export const MAX_TREE_ITEMS = 6;
const MIN_TRACK = 1e-6; // a grid track at or below this is invalid and its layout is skipped
const TIE = 1e-12; // two scores closer than this are a tie, broken by the arrangement string
// A lower bound skips a root only when it loses by more than this, well clear of the TIE test,
// so rounding in the bound can never skip a root the full comparison would have kept.
const SKIP_MARGIN = 4e-12;

export const DEFAULT_TREE_WEIGHTS: Readonly<Required<TreeWeights>> = Object.freeze({
  empty: 1,
  smallTile: 1.5,
  smallTileFloor: 0.4,
  hero: 0.5,
  tiedHero: 0,
  share: 0,
});

const HERO_SHARE = 2; // the hero's share of the container counts this many times in `share`
const HERO_SHARE_ROOT = 1.5874010519681994; // HERO_SHARE ** (2/3), written out: engines may round a power differently
const CLEAR_LEAD = 1.02; // a hero this much larger than every other tile leads; with less it ties
const MAX_LEAD = 2; // a hero larger by more than this scores the same, so the dedupe need not tell them apart

const popcount = (m: number): number => {
  let c = 0;
  while (m) {
    c += m & 1;
    m >>= 1;
  }
  return c;
};

// ── affine nodes ──────────────────────────────────────────────────────────────────────
// A leaf is an item: at height h its width is a·h. Two nodes join in one of two ways (inlined in
// `enumerate`):
//   V, side by side (equal heights): widths add, one column gap gx between.
//                                    p = pl + pr,             q = ql + qr + gx
//   H, stacked (equal widths): heights add with one row gap gy; invert the sum to get width(h).
//                                    p = 1 / (1/pl + 1/pr),   q = p · (ql/pl + qr/pr − gy)
function leaf(i: number, a: number): TreeLeaf {
  return { leaf: true, i, m: 1 << i, p: a, q: 0 };
}

/** The arrangement as a string, `V(0,H(1,2))`. Cached on the node: the sort asks for it often. */
export function canon(n: TreeNode): string {
  if (n.c === undefined) n.c = n.leaf ? String(n.i) : `${n.cut}(${canon(n.l)},${canon(n.r)})`;
  return n.c;
}

/** Lay a node out in the box (x, y, w, h), gaps gx across and gy down, writing one rect per tile. */
export function layout(n: TreeNode, x: number, y: number, w: number, h: number, gx: number, gy: number, out: Rect[]): void {
  if (n.leaf) {
    out[n.i] = { x, y, w, h };
    return;
  }
  const l = n.l;
  if (n.cut === 'V') {
    const wl = l.p * h + l.q;
    layout(l, x, y, wl, h, gx, gy, out);
    layout(n.r, x + wl + gx, y, w - wl - gx, h, gx, gy, out);
  } else {
    const hl = (w - l.q) / l.p;
    layout(l, x, y, w, hl, gx, gy, out);
    layout(n.r, x, y + hl + gy, w, h - hl - gy, gx, gy, out);
  }
}

// The same walk as `layout`, keeping only each tile's area. Same arithmetic, same order.
function areasOf(n: TreeNode, w: number, h: number, gx: number, gy: number, out: Float64Array): void {
  if (n.leaf) out[n.i] = w * h;
  else areasOfJoin(n.cut, n.l, n.r, w, h, gx, gy, out);
}

// The join taken apart (cut, left, right), so a candidate is measured before a node is allocated.
function areasOfJoin(cut: 'V' | 'H', l: TreeNode, r: TreeNode, w: number, h: number, gx: number, gy: number, out: Float64Array): void {
  if (cut === 'V') {
    const wl = l.p * h + l.q;
    areasOf(l, wl, h, gx, gy, out);
    areasOf(r, w - wl - gx, h, gx, gy, out);
  } else {
    const hl = (w - l.q) / l.p;
    areasOf(l, w, hl, gx, gy, out);
    areasOf(r, w, h - hl - gy, gx, gy, out);
  }
}

const TWO24 = 2 ** 24;

interface Mirror {
  t: number;
  iR: number;
  iL: number;
  cut: number;
  L: TreeNode;
  R: TreeNode;
}

// What the final score can tell two layouts of the same outer shape apart by: how unequal the
// tile areas are, and how much of the box the hero owns. Two nodes with the same (p, q) and the
// same signature score the same wherever they sit, so keeping one is lossless; keying on (p, q)
// alone dropped the layout a hero needed (a 53% empty result where another leaves 6%).
// Both terms are rounded to 1e-4, so the pair packs into one number; anything not finite keeps
// the string the key was always built from. When the score reads each tile's own share (`fine`),
// a second pair tells those apart: the `share` sum, and how far the hero leads.
type Signature = number | string;

// The four signature terms before rounding (×1e4), written to RAW.
const RAW = new Float64Array(4);
function rawSignature(cut: 'V' | 'H', l: TreeNode, r: TreeNode, p: number, q: number, m: number, gx: number, gy: number, hero: number, fine: boolean, buf: Float64Array): void {
  areasOfJoin(cut, l, r, p + q, 1, gx, gy, buf);
  const all = m;
  let lo = Infinity;
  let hi = 0;
  let sum = 0;
  let own = 0;
  // Ascending item index, as the sum always ran: a different order rounds differently.
  for (let i = 0; m; m >>>= 1, i++) {
    if (!(m & 1)) continue;
    const a = buf[i];
    lo = Math.min(lo, a);
    hi = Math.max(hi, a);
    sum += a;
    if (i === hero) own = a;
  }
  RAW[0] = (lo / hi) * 1e4;
  RAW[1] = hero >= 0 ? (own / sum) * 1e4 : 0;
  RAW[2] = fine ? shareSum(all, sum, hero, buf) * 1e4 : 0;
  RAW[3] = fine && own ? leadOf(all, hero, buf) * 1e4 : 0;
}

// Σ weight / √(tile / total) over the tiles in `m`: what the `share` term sums.
function shareSum(m: number, total: number, hero: number, areas: ArrayLike<number>): number {
  let out = 0;
  for (let i = 0; m; m >>>= 1, i++) if (m & 1) out += (i === hero ? HERO_SHARE : 1) / Math.sqrt(areas[i] / total);
  return out;
}

// How many times the largest other tile the hero is, up to MAX_LEAD.
function leadOf(m: number, hero: number, areas: ArrayLike<number>): number {
  let other = 0;
  for (let i = 0; m; m >>>= 1, i++) if (m & 1 && i !== hero) other = Math.max(other, areas[i]);
  return Math.min(MAX_LEAD, areas[hero] / other);
}

// Does any signature term sit on a rounding boundary (see NEAR_HALF)?
const onBoundary = (): boolean => nearHalf(RAW[0]) || nearHalf(RAW[1]) || nearHalf(RAW[2]) || nearHalf(RAW[3]);

function packSignature(rawBalance: number, rawShare: number): number | string {
  const balance = Math.round(rawBalance);
  const share = Math.round(rawShare);
  return Number.isFinite(balance) && Number.isFinite(share) && Math.abs(balance) < TWO24 && Math.abs(share) < TWO24
    ? (balance + TWO24) * 2 ** 25 + (share + TWO24)
    : `:${balance}:${share}`;
}

// A mirror computes its tile areas along a different chain of additions, so they can differ from
// the original's in the last bits: measured as up to about 1e-12 of a term. That moves a rounded
// term only when the term sits within that distance of a .5 boundary, so anything farther than
// this from one rounds the same for both (the checker's counterexample: 3:2 beside 16:9 has a
// balance of exactly 8437.5).
const NEAR_HALF = 1e-5;
const nearHalf = (x: number): boolean => !Number.isFinite(x) || Math.abs(x - Math.floor(x) - 0.5) < NEAR_HALF;

// The cut and the outer line rounded to 1e-3, as one exact number when it fits in 51 bits.
function lineKey(cut: 'V' | 'H', p: number, q: number): number | string {
  const P = Math.round(p * 1000);
  const Q = Math.round(q * 1000);
  return Math.abs(P) < TWO24 && Math.abs(Q) < TWO24
    ? ((P + TWO24) * 2 ** 25 + (Q + TWO24)) * 2 + (cut === 'V' ? 1 : 0)
    : `${cut}${P}:${Q}`;
}

// Is `m` one contiguous run of bits (a run of the written order)?
const isRun = (m: number): boolean => {
  const low = m & -m;
  return ((m + low) & m) === 0;
};

/** Every arrangement of all items; one kept per distinct outer shape and score signature. */
export function enumerate(aspects: number[], ordered: boolean, gx: number, gy: number, hero: number, fine = false): TreeNode[] {
  const n = aspects.length;
  const full = (1 << n) - 1;
  const memo: TreeNode[][] = new Array(full + 1);
  const buf = new Float64Array(n);
  const masks: number[] = [];
  // ordered: the left part is always a prefix of the right, so only runs are ever reachable.
  for (let m = 1; m <= full; m++) if (!ordered || isRun(m)) masks.push(m);
  masks.sort((x, y) => popcount(x) - popcount(y) || x - y);
  for (const m of masks) {
    if ((m & (m - 1)) === 0) {
      const i = 31 - Math.clz32(m);
      memo[m] = [leaf(i, aspects[i])];
      continue;
    }
    // The dedupe key is the cut, the outer line (p, q) and the signature. Nodes are grouped by
    // the first two; a signature is computed only when a second node joins a group, since a node
    // alone on its line is new whatever its signature. Same nodes kept, same order, as keying
    // every node on the full string.
    // A group is one node until a second node shares its line, then an array.
    const groups = new Map<number | string, TreeJoin | TreeJoin[]>();
    const out: TreeNode[] = [];
    const sign = (node: TreeJoin): void => {
      if (node.s !== undefined) return;
      rawSignature(node.cut, node.l, node.r, node.p, node.q, node.m, gx, gy, hero, fine, buf);
      node.s = packSignature(RAW[0], RAW[1]);
      node.s2 = packSignature(RAW[2], RAW[3]);
    };
    // A dropped candidate allocates nothing. `s` and `s2`: its signature, when the caller has it.
    const offer = (cut: 'V' | 'H', L: TreeNode, R: TreeNode, p: number, q: number, s?: Signature, s2?: Signature): void => {
      const k = lineKey(cut, p, q);
      const group = groups.get(k);
      if (group !== undefined && s === undefined) {
        rawSignature(cut, L, R, p, q, m, gx, gy, hero, fine, buf);
        s = packSignature(RAW[0], RAW[1]);
        s2 = packSignature(RAW[2], RAW[3]);
      }
      const same = (kept: TreeJoin): boolean => {
        sign(kept);
        return kept.s === s && kept.s2 === s2;
      };
      if (group !== undefined && (Array.isArray(group) ? group.some(same) : same(group))) return;
      const node: TreeJoin = { leaf: false, cut, l: L, r: R, m, p, q, s, s2 };
      if (group === undefined) groups.set(k, node);
      else if (Array.isArray(group)) group.push(node);
      else groups.set(k, [group, node]);
      out.push(node);
    };
    // free: a split and its mirror (B beside A for A beside B) give nodes with the same outer line
    // (p, q), bit for bit, and the same tile areas up to rounding in the last bits. So the
    // mirror's key repeats the original's, and the dedupe drops it, unless a signature term sits
    // on a rounding boundary (see NEAR_HALF). The subset loop meets every split holding m's top
    // item first: the first pass takes those, and queues the mirrors of the near-boundary
    // candidates; the second pass offers the queued mirrors in the order the subset loop would
    // have met them, so the dedupe keeps exactly the nodes it always kept.
    const top = ordered ? 0 : 1 << (31 - Math.clz32(m));
    const mirrors: Mirror[] = [];
    // A gutter as tall as the box makes the subtractions cancel badly enough that the last-bits
    // bound above no longer holds, so every mirror is queued, which is exactly the old search.
    const allMirrors = gx >= 1 || gy >= 1;
    for (let s = (m - 1) & m; s > 0 && (s & top) === top; s = (s - 1) & m) {
      const t = m ^ s;
      // ordered: the left part must be a prefix of the written order within this subset
      if (ordered && 31 - Math.clz32(s) >= 31 - Math.clz32(t & -t)) continue;
      const left = memo[s];
      const right = memo[t];
      for (let iL = 0; iL < left.length; iL++) {
        const L = left[iL];
        for (let iR = 0; iR < right.length; iR++) {
          const R = right[iR];
          // joinV and joinH, inlined so a dropped candidate allocates nothing.
          const pv = L.p + R.p;
          const qv = L.q + R.q + gx;
          const ph = 1 / (1 / L.p + 1 / R.p);
          const qh = ph * (L.q / L.p + R.q / R.p - gy);
          if (ordered) {
            offer('V', L, R, pv, qv);
            offer('H', L, R, ph, qh);
            continue;
          }
          rawSignature('V', L, R, pv, qv, m, gx, gy, hero, fine, buf);
          if (allMirrors || onBoundary()) mirrors.push({ t, iR, iL, cut: 0, L, R });
          offer('V', L, R, pv, qv, packSignature(RAW[0], RAW[1]), packSignature(RAW[2], RAW[3]));
          rawSignature('H', L, R, ph, qh, m, gx, gy, hero, fine, buf);
          if (allMirrors || onBoundary()) mirrors.push({ t, iR, iL, cut: 1, L, R });
          offer('H', L, R, ph, qh, packSignature(RAW[0], RAW[1]), packSignature(RAW[2], RAW[3]));
        }
      }
    }
    // The subset loop met a mirror's split at s' = t (descending), then its left part (the
    // original's right) in memo order, then its right part, then V before H.
    mirrors.sort((a, b) => b.t - a.t || a.iR - b.iR || a.iL - b.iL || a.cut - b.cut);
    for (const { cut, L, R } of mirrors) {
      // The mirror joins R then L, in the arithmetic the subset loop used for it.
      if (cut === 0) {
        offer('V', R, L, R.p + L.p, R.q + L.q + gx);
      } else {
        const p = 1 / (1 / R.p + 1 / L.p);
        offer('H', R, L, p, p * (R.q / R.p + L.q / L.p - gy));
      }
    }
    memo[m] = out;
  }
  return memo[full];
}

/** How a layout of natural shape `A` meets a container of shape `F`. */
export function fitStats(A: number, F: number, fit: 'tight' | 'fill', stretch: number): { empty: number; crop: number } {
  let ae = A;
  if (fit === 'fill') ae = Math.min(Math.max(F, A / (1 + stretch)), A * (1 + stretch));
  return { empty: 1 - Math.min(ae / F, F / ae), crop: 1 - Math.min(ae / A, A / ae) };
}

/**
 * Distinct cut lines of one axis → track sizes and each tile's [start, end) line indices.
 * A tile edge that starts after a gap marks a cut; a track runs from one cut to the next.
 */
export function tracksFor(rects: Rect[], g: number, axis: 'x' | 'y'): { sizes: number[]; span: number[][] } {
  const pos = axis === 'x' ? 'x' : 'y';
  const len = axis === 'x' ? 'w' : 'h';
  const total = Math.max(...rects.map((r) => r[pos] + r[len]));
  const byKey = new Map<number, number>(); // dedupe cut lines by value rounded to 1e-6, keep the exact value
  for (const r of rects) if (r[pos] > 1e-6 && !byKey.has(Math.round(r[pos] * 1e6))) byKey.set(Math.round(r[pos] * 1e6), r[pos]);
  const cuts = [...byKey.values()].sort((a, b) => a - b);
  const starts = [0, ...cuts];
  const ends = [...cuts.map((c) => c - g), total];
  const sizes = starts.map((s, i) => ends[i] - s);
  const lineOf = (v: number, list: number[]): number => {
    let best = 0;
    for (let i = 0; i < list.length; i++) if (Math.abs(list[i] - v) < Math.abs(list[best] - v)) best = i;
    return best;
  };
  const span = rects.map((r) => [lineOf(r[pos], starts), lineOf(r[pos] + r[len], ends) + 1]);
  return { sizes, span };
}

// Does every track of this layout have a positive size? Two cuts in different branches can land
// closer together than one gutter, which leaves a track of zero or negative size: invalid CSS
// that voids the whole grid. Same test as `tracksFor(...).sizes.every(v > MIN_TRACK)`, without
// building the spans.
function tracksValid(rects: Rect[], g: number, axis: 'x' | 'y'): boolean {
  const { sizes } = tracksFor(rects, g, axis);
  for (const v of sizes) if (v <= MIN_TRACK) return false;
  return true;
}

export interface TreeChoice {
  node: TreeNode;
  A: number;
  rects: Rect[];
  ratio: number;
  empty: number;
  crop: number;
  score: number;
  tree: string;
  /** Distinct arrangements the search kept, and how many of them were laid out and scored. */
  work: { arrangements: number; scored: number };
}

const drawn = (rects: Rect[], gx: number, gy: number): boolean => tracksValid(rects, gx, 'x') && tracksValid(rects, gy, 'y');

/** `node` with the sides swapped at the joins `swaps` has a bit for, counted from the root down, left first. */
function swapped(node: TreeNode, swaps: number, at = { i: 0 }): TreeNode {
  if (node.leaf) return node;
  const swap = (swaps >> at.i++) & 1;
  const l = swapped(node.l, swaps, at);
  const r = swapped(node.r, swaps, at);
  return { leaf: false, cut: node.cut, m: node.m, p: node.p, q: node.q, l: swap ? r : l, r: swap ? l : r };
}

/**
 * The root and its rects when a grid can hold it, else the first of its mirror images that one can: sides swapped at some
 * joins, so every tile keeps its size and the score is the same. Null when there is none, or when the order is given.
 */
function drawable(node: TreeNode, rects: Rect[], ordered: boolean, gx: number, gy: number): { node: TreeNode; rects: Rect[] } | null {
  if (drawn(rects, gx, gy)) return { node, rects };
  if (ordered) return null;
  for (let swaps = 1; swaps < 1 << (rects.length - 1); swaps++) {
    const other = swapped(node, swaps);
    const at: Rect[] = [];
    layout(other, 0, 0, node.p + node.q, 1, gx, gy, at);
    if (drawn(at, gx, gy)) return { node: other, rects: at };
  }
  return null;
}

/**
 * The part of the score that reads each tile's own share of the container, `areas` being `all` of it less what is empty: 0 when
 * every item has 1/n of the container, more as tiles shrink. An even layout of small tiles pays here, and not in `smallTile`.
 */
function shareTerm(areas: number[], all: number, empty: number, hero: number): number {
  const n = areas.length;
  const weight = hero >= 0 && hero < n ? n - 1 + HERO_SHARE : n;
  return 2 * (shareSum((1 << n) - 1, all / (1 - empty), hero, areas) / (weight * Math.sqrt(n)) - 1);
}

/** The least `shareTerm` can be with this much empty: every tile's area in proportion to its weight ** (2/3). */
function leastShare(n: number, empty: number, hero: number): number {
  const led = hero >= 0 && hero < n;
  const s = led ? n - 1 + HERO_SHARE_ROOT : n;
  const weight = led ? n - 1 + HERO_SHARE : n;
  return 2 * ((s * Math.sqrt(s)) / (weight * Math.sqrt(n * (1 - empty))) - 1);
}

/** What a hero that does not lead costs: all of `hero` when another tile is larger, `tiedHero` when it only ties. */
function heroTerm(areas: number[], hi: number, hero: number, W: Required<TreeWeights>): number {
  if (!(hero >= 0 && hero < areas.length)) return 0;
  const ties = W.tiedHero > 0 && areas.length > 1 && leadOf((1 << areas.length) - 1, hero, areas) < CLEAR_LEAD;
  return (areas[hero] < hi - 1e-9 ? W.hero : 0) + (ties ? W.tiedHero : 0);
}

// What a viewer sees of a layout. `lead` and `margin` are the hero's share of the container and how far it leads, 0 without one.
interface Look {
  empty: number;
  crop: number;
  small: number;
  lead: number;
  margin: number;
}
const SAME = 1e-6; // a measure this little worse is not worse (a part of the box for empty and crop, a part of the size for the rest)
const SEEN_EMPTY = 0.005; // and one is better by what shows: half a point of empty space,
const SEEN_SIZE = 1.02; // or a tile, or a lead, a fiftieth larger

function lookOf(areas: number[], all: number, empty: number, crop: number, hero: number): Look {
  const share = (1 - empty) / all;
  const led = hero >= 0 && hero < areas.length && areas.length > 1;
  const margin = led ? Math.min(CLEAR_LEAD, leadOf((1 << areas.length) - 1, hero, areas)) : 0;
  return { empty, crop, small: Math.min(...areas) * share, lead: led ? areas[hero] * share : 0, margin };
}

/** Is `x` no worse than `y` on every measure, and better on one by what shows? */
function beats(x: Look, y: Look): boolean {
  if (x.empty > y.empty + SAME || x.crop > y.crop + SAME) return false;
  const least = 1 - SAME; // relative, like SEEN_SIZE: two layouts of tiny tiles must not each beat the other
  if (x.small < y.small * least || x.lead < y.lead * least || x.margin < y.margin * least) return false;
  return x.empty < y.empty - SEEN_EMPTY || x.small > y.small * SEEN_SIZE || x.lead > y.lead * SEEN_SIZE || x.margin > y.margin * SEEN_SIZE;
}

/** The score of a layout: its empty and cropped part, then the terms that read the tiles. The order of the sums is part of the result. */
function scoreOf(areas: number[], all: number, empty: number, crop: number, hero: number, W: Required<TreeWeights>): number {
  const hi = Math.max(...areas);
  let score = W.empty * empty + crop + W.smallTile * Math.max(0, W.smallTileFloor - Math.min(...areas) / hi);
  score += heroTerm(areas, hi, hero, W);
  if (W.share > 0) score += W.share * shareTerm(areas, all, empty, hero);
  return score;
}

/**
 * Pick the best-scoring valid root, or null when every root leaves a zero-size track or, wider
 * than the box, no height for its items once its gutters span the box's width.
 */
export function chooseTree(
  aspects: number[],
  F: number,
  opts: { ordered: boolean; fit: 'tight' | 'fill'; stretch: number; columnGap: number; rowGap: number; hero: number; weights: Required<TreeWeights>; unbeaten?: boolean },
): TreeChoice | null {
  const { ordered, fit, stretch, columnGap: gx, rowGap: gy, hero, weights: W } = opts;
  const n = aspects.length;
  const roots = enumerate(aspects, ordered, gx, gy, hero, W.share > 0 || W.tiedHero > 0 || opts.unbeaten === true);
  const first = roots.map((node) => {
    const { empty, crop } = fitStats(node.p + node.q, F, fit, stretch);
    // Every other term is ≥ 0, so this bounds the score from below.
    const least = W.empty * empty + crop + (W.share > 0 ? W.share * leastShare(n, empty, hero) : 0);
    return { node, empty, crop, least };
  });
  first.sort((x, y) => x.empty - y.empty || (canon(x.node) < canon(y.node) ? -1 : 1));

  let best: TreeChoice | null = null;
  let scored = 0;
  const buf = new Float64Array(n);
  const measure = (c: (typeof first)[number]): number[] => {
    areasOf(c.node, c.node.p + c.node.q, 1, gx, gy, buf);
    return Array.from(buf);
  };
  // The choice this root gives when it scores better than `best`, or `best`.
  const better = (c: (typeof first)[number], areas: number[], best: TreeChoice | null): TreeChoice | null => {
    scored++;
    const A = c.node.p + c.node.q;
    const score = scoreOf(areas, A, c.empty, c.crop, hero, W);
    if (best && score - best.score > SKIP_MARGIN) return best;
    // A layout wider than the box is drawn at the box's width, which shortens it while every
    // gutter keeps its size. Gutters as wide as the box leave its items no height there.
    if (A > F && !((F - c.node.q) / c.node.p > 0)) return best;
    const rects: Rect[] = [];
    layout(c.node, 0, 0, A, 1, gx, gy, rects);
    const held = drawable(c.node, rects, ordered, gx, gy);
    if (!held) return best;
    const tree = canon(held.node);
    if (best && !(score < best.score - TIE || (Math.abs(score - best.score) <= TIE && tree < best.tree))) return best;
    const ratio = Math.min(...areas) / Math.max(...areas);
    return { node: held.node, A, rects: held.rects, ratio, empty: c.empty, crop: c.crop, score, tree, work: { arrangements: 0, scored: 0 } };
  };
  for (const c of first) if (!(best && c.least - best.score > SKIP_MARGIN)) best = better(c, measure(c), best);

  // `unbeaten`: while some root beats the choice on every measure a viewer sees, take the best-scoring of those. Each step is
  // better by what shows and worse in nothing, so it ends. A root with more empty space cannot beat it, and `first` is in that order.
  for (let from: TreeChoice | null = opts.unbeaten ? best : null; from; ) {
    const areas = from.rects.map((r) => r.w * r.h);
    const look = lookOf(areas, from.A, from.empty, from.crop, hero);
    let next: TreeChoice | null = null;
    for (const c of first) {
      if (c.empty > look.empty + SAME) break;
      const own = measure(c);
      if (beats(lookOf(own, c.node.p + c.node.q, c.empty, c.crop, hero), look)) next = better(c, own, next);
    }
    if (next) best = next;
    from = next;
  }
  if (best) best.work = { arrangements: roots.length, scored };
  return best;
}
