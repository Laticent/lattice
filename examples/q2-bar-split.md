---
marp: true
palette: indaco
pagination: true
header: "Lattice · Line and stroke"
footer: "Acme · Q3 board review"
progress-track: on line
eyebrow: stroke
stamp-shape: stroke
---

<!-- @meta{layout=title} -->

# One word, one meaning.

`Lattice · Renames Q2`

The section rail draws a line. The eyebrow and the stamp draw a stroke.

---

<!-- @meta{layout=divider, header=""} -->

`Part 1`

## The section rail

---

`progress-track: line`

## The rail is a line of segments

- One thin segment per section, the current one filled
- It sits beside the page number, in the footer band
- Past eight sections the rail turns into a line by itself

---

<!-- @meta{class=progress-track-edge} -->

`progress-track: edge line`

## A slide can stand the line upright

- `progress-track-edge` on one slide moves only that slide's rail
- The line keeps its segments; they stand vertical on the edge

---

<!-- @meta{layout=divider, header=""} -->

`Part 2`

## The eyebrow and the stamp

---

`eyebrow: stroke`

## The kicker wears a short accent stroke

- The stroke sits before the label, in the accent color
- `eyebrow-plain` on one slide takes it off again

---

<!-- @meta{class=draft} -->

`stamp-shape: stroke`

## The stamp names its state on a dark strip

- Every state stamp in the deck draws in this shape
- `draft`, `confidential` and `wip` share it

---

<!-- @meta{class=confidential} -->

`stamp-shape: stroke · confidential`

## The same strip carries every state

- The label is set in light caps on the stamp color
- A slide's own `stamp-shape-*` class overrides the deck's
