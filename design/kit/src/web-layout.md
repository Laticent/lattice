---
name: web-layout
description: Use when laying out a web app: rem spacing tokens, padding and gap instead of margin, container queries, reflow at 320px and 200% zoom, 44px touch targets, and named z-index planes.
---

# Web layout: space, reflow, depth

The web adapter for `design-space`.

## Space

- **Space with `padding` and `gap`, never `margin`.** Margins collapse, leak out of a component and
  double up where two components meet. The parent sets `display: flex | grid; gap: var(--sp-sm)`.
- **Spacing is `rem`**, so it grows with the user's text size along with the type.

<!-- kit:web-space -->

## Reflow and size

- **Reflows at 320px wide** with no horizontal scroll (WCAG 1.4.10; 320px is 400% zoom on a 1280px
  window), and **works at 200% zoom** (WCAG 1.4.4). Test both.
- **Size components by their container**: `container-type: inline-size` and `@container`, so a card
  adapts to its slot, not to the window. Use viewport breakpoints only for the page frame.
- **Touch targets are at least 44 × 44px** (`min-block-size: 2.75rem; min-inline-size: 2.75rem`),
  with space between them.
- **Never fix a height on text.** Let blocks grow; cap width with `--measure`.
- **Reserve space for what loads late**: `aspect-ratio` on images and embeds, a skeleton the same size
  as the content.

## Depth: z-index planes

Never write a bare `z-index` number. Use a plane token; a new layer joins the list with a reason.
These are in this kit's `tokens.css`.

<!-- kit:web-z -->

`z-index` only orders elements inside one stacking context. A `transform`, `opacity` below 1 or
`isolation: isolate` starts a new one, so a dialog belongs at the end of `<body>` (or in the top layer
with `<dialog>` and `popover`), not deep inside a card.

Sources: `design/design-principles.md`, `lib/base/base.tokens.css`.
