---
marp: true
size: 16:9
palette: laguna-dark
pagination: true
header: "Dark diagram fills"
---

<!-- @meta{layout=title, header="", footer=Dark diagram fills · title} -->



# Jewel tones, not primaries

`Palette · eight dark faces`

Eight palettes painted dark-mode diagram boxes in raw electric blue and violet. They now match indaco's restraint.

---

<!-- @meta{layout=diagram, footer=Flowchart · laguna-dark} -->


`Flow & sequence · Flowchart`

## Each box is a deep fill of its own hue, under a pale edge.

```mermaid
flowchart LR
  A{{"Raw signals"}} --> B["Classify"]
  B --> C(["Score & weight"])
  C --> D["Decision log"]
  D --> E["Calibration"]
  E -.->|"tune weights"| C
```

---

<!-- @meta{layout=diagram, footer=Slots one to six · laguna-dark} -->


`Categorical cycle · the working six`

## Six neighbors, six colors, and none of them glows.

```mermaid
flowchart LR
  A["Intake"] --> B["Triage"]
  B --> C["Score"]
  C --> D["Review"]
  D --> E["Decide"]
  E --> F["Log"]
```

---

<!-- @meta{layout=content, footer=The measurement · content} -->


`What changed`

## The dark fills were up to 70% more saturated than indaco's.

- Before: dark `--cat-N-pale` chroma reached 0.215–0.256 in eight palettes; indaco and cuoio cap at 0.150.
- After: every fill above 0.16 is held at 0.16, lightness and hue kept, with one exception (next slide).
- Themes: ardesia, atelier, brina, burgundy, crepuscolo, laguna, magnolia, mustard.

---

<!-- @meta{layout=content, footer=Where a cap was not enough · content} -->


`Two exceptions`

## Near-twin neighbors had been told apart by glare alone.

- Laguna's indigo sat at hue 270, beside its blue at 260. Its own light fill and mark sit at 290, so its dark fill returns to 295.
- Ardesia, burgundy, crepuscolo and laguna each had near-twin neighbors in the first six slots. One swap each parts them.
- The adjacency ratchet now counts no hue palette below its floor.

---

<!-- @meta{layout=closing, header="", footer=Dark diagram fills · closing} -->



`Eight dark faces`

## A dark deck's diagrams now read as a palette, not a warning light.
