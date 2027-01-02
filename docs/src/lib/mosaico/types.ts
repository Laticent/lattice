/** A rectangle in layout units: the layout is 1 tall and `aspect` wide. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * One box to place, as a size rule. `aspect` is width / height. A number is a fixed shape; an aspect that
 * is missing, not finite or outside (0.05, 20) is read as 1:1, the stand-in for an item whose shape is
 * not known (a data URL, an unreadable header).
 *
 * The `template` strategy reads the whole rule (design note §4.1): `aspect: [min, max]` is a shape
 * range, `minWidth`, `maxWidth`, `minHeight` and `maxHeight` are limits in the container's units, and
 * an item with limits and no `aspect` is flexible. `tree` and `rows` read only a fixed `aspect`; for a
 * range they use its geometric mean as the stand-in shape.
 */
export interface Item {
  aspect?: number | readonly [number, number];
  /** `template`: the narrowest the item may be, in the container's units (default 0). */
  minWidth?: number;
  /** `template`: the widest the item may be (default: no limit). */
  maxWidth?: number;
  /** `template`: the shortest the item may be (default 0). */
  minHeight?: number;
  /** `template`: the tallest the item may be (default: no limit). */
  maxHeight?: number;
  /** `template`: the item's share of the join's free space (default 1; a nested join counts as one child). */
  weight?: number;
  /**
   * `template`, for an item with an `aspect`: `exact` (default) makes the item fill its cell, so its shape
   * sizes the cell; `contain` lets the cell be any shape and puts the largest item of that shape inside,
   * centered, which is what an image beside a text pane wants. See `PackResult.fitted`.
   */
  fit?: 'exact' | 'contain';
}

/**
 * The box to fill. `tree` needs its shape: `aspect`, or `width` and `height`. `rows` fills the
 * width and grows downward, so it needs nothing: pass `{}`.
 *
 * Units. Without a size, every length option is a fraction: of the container's height for `tree`
 * (the container is `aspect` wide and 1 tall), of its width for `rows` (the container is 1 wide).
 * Give the container a size and every length option (`gap`, `rowGap`, `columnGap`, `padding`, and
 * for `rows` `heightCap`, `minHeightCap`, `maxHeight`, `minCell`, `area` squared) is read in that
 * size's unit, pixels or anything else, and `frame` and `placed` come back in it.
 */
export interface Container {
  aspect?: number;
  /** The container's width, in any unit. */
  width?: number;
  /**
   * The container's height, in the same unit. `tree`: with `width`, it sets the shape. `rows`: the
   * tallest the layout may stand, padding included (with `maxHeight`, the smaller wins).
   */
  height?: number;
}

/** Space inside the container's edges: one length for all four sides, or one per side (default 0). */
export type Padding = number | { top?: number; right?: number; bottom?: number; left?: number };

/**
 * Where the layout sits in the space it leaves. `tree`: along the axis the container has to spare.
 * `rows`: each row across the width; `justify` spreads a row's leftover width into its gaps.
 */
export type Align = 'start' | 'center' | 'end' | 'justify';

/** Score weights for the `tree` strategy's `fill` goal. Each must be finite and ≥ 0 (`pack` throws otherwise). */
export interface TreeWeights {
  /** Weight of the container area the layout leaves empty (default 1). */
  empty?: number;
  /** Penalty per unit the smallest/largest tile area ratio falls below `smallTileFloor` (default 1.5). */
  smallTile?: number;
  /** Smallest/largest tile area ratio below which the small-tile penalty starts (default 0.4). */
  smallTileFloor?: number;
  /** Added when the hero item does not hold the largest tile (default 0.5). */
  hero?: number;
  /** Added when the hero item holds the largest tile only in a tie: another is within 2% of it (default 0). */
  tiedHero?: number;
  /**
   * Weight of how small the tiles are on the container itself (default 0): the mean over the items of
   * `2·(1/√(n·share) − 1)`, `share` being the tile's part of the container and the hero counting twice. It is 0 when every
   * item has 1/n of the container. `smallTile` only compares tiles with each other, so an even layout of small tiles
   * pays nothing there.
   */
  share?: number;
}

/** Every length option follows the unit rule on `Container`: a fraction of it, or its own unit when it has a size. */
export interface PackOptions {
  /**
   * `tree` (default): every guillotine arrangement, for up to six items. `rows`: an ordered list
   * broken into centered rows, any number of items.
   */
  strategy?: 'tree' | 'rows' | 'template' | 'grid';
  /**
   * `fill` (default for `tree`, the only goal it takes): least empty space and crop, with a penalty
   * on very small tiles. `equal-weight` (default for `rows`): every item at the same area unless that
   * would make it taller than `heightCap`. `justified` (`rows` only): every row fills the width exactly,
   * its items at one height, the rows as close as they can be to `targetRowHeight`; the last row is
   * not stretched (see `lastRow`) and the height is an output. `template` and `grid` take no goal.
   */
  goal?: 'fill' | 'equal-weight' | 'justified';
  /** `tree`: `free` (default) may reorder items; `ordered` keeps them in written order, read left to right, top to bottom. */
  order?: 'free' | 'ordered';
  /** `tree`: `tight` (default) never crops; `fill` may stretch the layout by up to `stretch` to close empty space. */
  fit?: 'tight' | 'fill';
  /** `tree`: the most a `fill` layout may stretch, as a fraction (default 0.08). */
  stretch?: number;
  /**
   * Gutter between items (default 0), across and down: for `tree` a fraction of the container
   * height, for `rows` of its width (see `Container` for the units with a size).
   */
  gap?: number;
  /** Gutter between items side by side (default: `gap`). */
  columnGap?: number;
  /** Gutter between items stacked, or between rows for `rows` (default: `gap`). */
  rowGap?: number;
  /** Space inside the container's edges, in the same units as `gap` (default 0). */
  padding?: Padding;
  /**
   * Where the layout sits in the space it leaves (default `center`). `tree` takes `start`,
   * `center` and `end`; `rows` also takes `justify`.
   */
  align?: Align;
  /** `rows`: how the last row sits (default: `align`, or `start` when `align` is `justify`). */
  lastRow?: Align;
  /**
   * `template`: the arrangement, as the string a `tree` result reports: `V(0,H(1,2))` puts item 0 beside
   * items 1 over 2, and a join may take more than two children, `V(0,1,2)`. Every item appears once.
   * The strategy takes no goal and does not search.
   */
  template?: string;
  /** `tree`: index of the item that must hold the largest tile, or -1 (default). */
  hero?: number;
  /** `tree`: score weights. */
  weights?: TreeWeights;
  /**
   * `tree`: never return a layout that another one beats on everything a viewer sees: no more empty space and no more crop, no
   * smaller smallest tile, no smaller hero and no weaker lead, and clearly better on one of them (default `false`: the best score wins).
   */
  unbeaten?: boolean;
  /** `rows`: the tallest an item may be (default: 0.1 of the width inside the padding). */
  heightCap?: number;
  /** `rows`: the lowest the cap may fall, before every area shrinks, to fit `maxRows` and `maxHeight` (default: `heightCap`). */
  minHeightCap?: number;
  /**
   * `rows`: the area every item starts from, in the container's units squared (default: the
   * largest at which an item of aspect max(narrowest, `aspectFloor`) is exactly `heightCap` tall,
   * and never more than a square at the cap). Set it when the host knows the size it wants, e.g. a
   * wall that must keep the size it had before: `heightCap` still holds every item, and the area
   * still shrinks to fit the limits.
   */
  area?: number;
  /** `rows`: most items in one row (default: no limit). */
  maxPerRow?: number;
  /** `rows`: most rows; the area shrinks until the items fit (default: no limit). */
  maxRows?: number;
  /** `rows`: the tallest the layout may be; the area shrinks until it fits (default: no limit). */
  maxHeight?: number;
  /** `rows`: the narrowest cell (default 0). */
  minCell?: number;
  /** `rows` with the `justified` goal: the row height to aim for, in the container's units (default 0.2 of the width). */
  targetRowHeight?: number;
  /** `grid`: a fixed number of columns (default: the count that makes the items biggest; required when the container has only a width). */
  columns?: number;
  /** `grid`: most columns to try when choosing (default: the item count). */
  maxColumns?: number;
  /** `grid`: a cell's width / height when the container has only a width (default 1). */
  cellAspect?: number;
  /** `rows`: items narrower than this aspect are held at `heightCap` instead of shrinking every item (default 0.5). */
  aspectFloor?: number;
}

export type PackFailure = 'empty' | 'too-many' | 'no-valid-layout' | 'too-wide' | 'does-not-fit';

export interface PackResult {
  ok: true;
  /**
   * One rectangle per item, in written order, in layout units: for `tree` the layout is 1 tall,
   * for `rows` 1 wide, inside the padding. `toGrid` reads these; to draw, use `placed`.
   */
  rects: Rect[];
  /** The layout's natural width / height. */
  aspect: number;
  /** Share of the container the layout leaves empty, 0..1. */
  empty: number;
  /** Share of the layout cut off to fit the container (non-zero only under `fit: 'fill'`), 0..1. */
  crop: number;
  /** Smallest tile area / largest tile area. */
  ratio: number;
  /** The goal's score; lower is better. */
  score: number;
  /** The arrangement as data: `V(0,H(1,2))` puts item 0 beside items 1 over 2. */
  arrangement: string;
  /** The gutter the rects were laid out with, side by side, in layout units (`columnGap`). */
  gap: number;
  /** The gutter between items side by side, in layout units. */
  columnGap: number;
  /** The gutter between items stacked (or between rows), in layout units. */
  rowGap: number;
  /**
   * Where the layout sits in the container, in the container's units (see `Container`): inside
   * the padding, placed by `align`.
   */
  frame: Rect;
  /**
   * One box per item, in written order, in the container's units: what to draw. Under
   * `fit: 'fill'` the tracks along the short axis grow by one factor, up to 1 + `stretch`, with the
   * gutters kept: a box is the visible part of its item, which overflows it by at most `stretch`
   * (crop it, e.g. `object-fit: cover`). `empty`, `crop` and `score` are the search's figures,
   * read at the layout's natural height; `frame` is what is drawn.
   */
  placed: Rect[];
  /**
   * What the search did. `tree`: distinct arrangements it kept, and how many it laid out and
   * scored (the rest lost on a lower bound). `rows`: one arrangement, and the bisection steps it
   * took to fit `maxRows` as `scored`. `unbeaten` scores some again and counts them again. Deterministic, so a benchmark can gate on it.
   */
  work: { arrangements: number; scored: number };
  /**
   * `template` and `grid`: each item's visible rectangle, in the container's units. `template`: equal to
   * `placed` for an `exact` item, and for a `contain` item the largest rectangle of its shape inside its
   * cell. `grid`: every item contained in its cell, where `placed` holds the cells.
   */
  fitted?: Rect[];
  /** `rows`: item indices per row. */
  rows?: number[][];
  /** `rows`: each item's cell (its box widened to the cell width, as tall as its row), in layout units like `rects`. */
  cells?: Rect[];
  /** `rows`: the area every item gets unless the height cap holds it, in the container's units squared. */
  area?: number;
  /** `rows`: the height cap the layout settled on, in the container's units. */
  heightCap?: number;
}

export interface PackRefusal {
  ok: false;
  reason: PackFailure;
}

/** A node of a guillotine tree; at height h its width is `p·h + q`. Internal, exported for tests. */
export type TreeNode = TreeLeaf | TreeJoin;

interface TreeNodeBase {
  /** Bit mask of the items under this node. */
  m: number;
  p: number;
  q: number;
  /** Cached arrangement string. */
  c?: string;
}

/** One item. */
export interface TreeLeaf extends TreeNodeBase {
  leaf: true;
  i: number;
}

/** Two nodes side by side (`V`) or stacked (`H`). */
export interface TreeJoin extends TreeNodeBase {
  leaf: false;
  cut: 'V' | 'H';
  l: TreeNode;
  r: TreeNode;
  /** Cached dedupe signature, in two parts. */
  s?: number | string;
  s2?: number | string;
}

/** CSS grid output: track sizes in layout units and one 1-based [rowStart, colStart, rowEnd, colEnd] per item. */
export interface GridTracks {
  cols: number[];
  rows: number[];
  areas: number[][];
}
