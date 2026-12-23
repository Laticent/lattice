---
marp: true
palette: indaco
size: story
pagination: true
header: "Lattice · tone-edge on story split pages"
---

<!-- @note{A `size: story` deck auto-splits `split-panel` into a cover page and body pages. A semantic
     `tone-edge` draws the tone color as the top bar on every page of the run, as on a landscape slide.
     Before the fix each page kept the deck's rainbow bar.} -->

<!-- @meta{layout=split-panel, class=tone-fail tone-edge} -->

`Fail`

## One bar, in the tone's color

Every page of this split run carries the fail color at its top edge.

- Reference
  - The tone replaces the spectrum bar.
- Second point
  - The bar matches the first page.

---

<!-- @meta{layout=split-panel, class=tone-pass tone-edge} -->

`Pass`

## The pass tone

The same run with a pass tone.

- Reference
  - A green top edge on each page.
- Second point
  - No rainbow bar.

---

<!-- @meta{layout=split-panel} -->

`Control`

## No tone: the deck's ribbon

- Reference
  - The control keeps the spectrum bar.
- Second point
  - The tone slides above must not change this.
