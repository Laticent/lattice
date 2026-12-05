---
name: review-jank
description: Use when anything on a screen should hold still but might move: anchors that drift as content grows, boxes that collide, content that crowds its frame, and text that re-flows when a font loads.
---

# Jank: fixed things stay fixed

Jank here is not dropped frames. It is **a fixed element that does not stay fixed as the content
around it varies.** It looks fine in one screenshot and wobbles across many.

## The four failure modes

- **Drift.** An anchor (a header, a toolbar, a page number) moves as content grows: a toolbar that
  sits lower when the title wraps to two lines. Measure its position across content lengths; it
  should not change.
- **Collision.** An anchor reaches readable content. The trap: one box is `position: absolute`, the
  other flows, so neither overflows and no overflow check fires. Test for overlap, not overflow.
- **Crowding.** Content stays inside the frame but eats all its padding. Measure the gap left, not
  only whether it fits.
- **Re-solve.** Nothing changed but the font, an image or late data: the view lays out, paints, then
  jumps when the real thing lands. Reserve the space, or hold the reveal until it settles (on the
  web: `font-display`, `document.fonts.ready`, image `aspect-ratio`).

## The method

1. Pick the anchors: everything that should not move.
2. Render the same view with short, typical and worst-case content (see `review-break-it`).
3. Measure each anchor's box in every render. Any change beyond 1px is drift.
4. Check every pair of boxes for overlap, and the space left at each edge.
5. For a page that assembles in view, sample every animation frame and count how many distinct
   layouts a person was shown. More than one is a re-solve.

## The fixes

Anchor to the frame, not to flowing content. Reserve space for what loads late (images get
`aspect-ratio`, fonts get a gate or a metric-matched fallback). Make absolute boxes and flowing
boxes share one layout (grid areas) so they cannot overlap.

Sources: `engineering/jank.md`.
