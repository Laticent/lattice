// Cartiglio: labels set into a picture. Pure, no DOM, no dependencies.
//   address  where a callout points, in the picture's own space
//   fit      where the picture lands in its box, what the crop hides, how to steer it
//   ink      light or dark ink from the brightness under a mark
//   snap     a region's ring fitted to the subject inside it
//   layout   leaders (templates; the host's router when they tangle), chips or pins, placed without collisions, or a fallback with its reason
//   svg      the overlay markup; styles the stylesheet it reads

export type { AddressProblem, AddressResult, AddressWords, Point, Region, Spot } from './address.js';
export { boundsOf, cellName, GRID, NAMED_POINTS, readAddress, readFor, readXY } from './address.js';
export type { FitMode, FitOptions, Placement, Rect, Size, Steer, Visibility } from './fit.js';
export { POINT_CLEARANCE, place, steer, toBox, visibility } from './fit.js';
export type { Ink, Luma, Sampler, Texture } from './ink.js';
export { contrast, lumaOf, pickInk, RING_SAMPLE, sampler, TEXTURE_MAX, textureOf } from './ink.js';
export type {
  Badge,
  BoxMark,
  BracketsMark,
  CalloutInput,
  Chip,
  Composition,
  DotMark,
  DropReason,
  FallbackReason,
  Label,
  Lane,
  Layout,
  LayoutInput,
  Leader,
  LeaderRouter,
  Mark,
  MarkStyle,
  Pt,
  RingMark,
  RouteArgs,
  RoutedLines,
  RouteSide,
  Spotlight,
  Style,
  UnderlineMark,
} from './layout.js';
export { busyness, crosses, edgeNearest, FLAT, layout, MARK_STYLES, MAX_DRAWN_LABELS, MAX_LEADER_RUN, MIN_OPACITY, markBounds, pickStyle, toneOf } from './layout.js';
export type { SnapResult } from './snap.js';
export { snap } from './snap.js';
export { CARTIGLIO_CSS } from './styles.js';
export type { GridSvgOptions, SvgOptions } from './svg.js';
export { gridSvg, overlaySvg } from './svg.js';
