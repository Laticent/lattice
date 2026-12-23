---
marp: true
size: portrait
palette: indaco
color-mode: dark
finish: atrium
pagination: true
header: "Dark canvas ownership"
---

<!-- @meta{layout=title} -->

`Engine · base.modifiers.css`

# The dark deck stopped repainting its own frames

Nine of them lost the canvas they paint for themselves, because the deck-wide one was declared later and won.

---

<!-- @meta{layout=divider} -->

`Section 01`

## The anchors get their accent panel back.

---

<!-- @meta{layout=topic, track="The anchors | [The covers] | What the gate holds"} -->


`Section 01 · Dark canvas`

## The covers

An accent cover under dark had kept its accent ink and lost its accent ground.

---

<!-- @meta{layout=decision} -->

`Decision · Dark canvas`

## A frame keeps the canvas it paints.

- Keying on sovereignty
  - Ten frames are sovereign, four of them paint. The list would miss all five covers.
- Keying on the painted surface
  - A frame painting something other than the deck ground keeps it. One painting `var(--bg)` loses nothing.

---

<!-- @meta{layout=split-panel} -->

`Measured`

## What the covers looked like before

- On main
  - `decision-cover` kept its accent ink and lost its accent ground: 1.52:1 in Chromium.
- On this branch
  - The same slide keeps its ground, and the same ink reads 6.10:1.

---

<!-- @meta{layout=topic, class=fact} -->

`Section 02 · Topic`

## Topic joins the list

A topic slide paints an inverse panel in every mode, and had never been named in the finish file at all.

`the print face is in examples/finish-canvas-print-face.md`

---

<!-- @meta{layout=divider, class=no-spectrum} -->

`Section 02`

## The panel survives, even when the rail is switched off.

---

<!-- @meta{layout=closing} -->

## The list cannot rot — a gate reads the stylesheets and fails if it drifts.
