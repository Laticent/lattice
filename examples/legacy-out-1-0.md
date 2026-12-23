---
marp: true
palette: indaco
finish: atrium
pagination: true
header: "Lattice 1.0 · one form for each feature"
---

<!-- @meta{layout=title} -->

# Lattice 1.0 has one spelling for each feature.

`Lattice 1.0 · forms`

The engine reads only the 1.0 forms; `lint:deck --fix` rewrites the older ones.

---

<!-- @meta{layout=decision, class=card-tag-band} -->

## The card tag band is `card-tag-band` now.

- Card tag band
  - The 1.0 word for a full-width band that headlines each card with its camp.
- Older banner tag
  - The pre-1.0 alias is gone; lint renames it to `card-tag-band` with a fix.
- Deck-wide setting
  - `card-tag: band` in the front matter puts the band on every tagged card.

---

<!-- @meta{layout=heatmap, class="scale no-finish", footer="A callout marks a cell; no-finish turns the finish off on this slide."} -->

`Retention · 2026 cohorts`

## A pinned note on a cell is a callout.

|  | M0 | M1 | M2 | M3 | M4 |
| --- | --: | --: | --: | --: | --: |
| Jan 2026 | 100 | 62 | 48 | 44 | 41 |
| Feb 2026 | 100 | 58 | 31 | 30 | 27 |
| Mar 2026 | 100 | 71 | 55 | 50 | 40 |
| Apr 2026 | 100 | 66 | 52 | 47 | 44 |

`@callout{[{Onboarding change, row="Feb 2026", col=M2}, {Spring lift, row="Apr 2026", col=M3}]}`

---

<!-- @meta{layout=math, class=canvas, footer="The function plot fence is `functionplot`; lint renames the old `latticeplot` fence."} -->

`Logistic link · sigmoid`

## A function plot uses the `functionplot` fence.

$$ \sigma(x) = \dfrac{1}{1 + e^{-x}} $$

```functionplot
{
  "data": [
    { "fn": "1 / (1 + exp(-x))" }
  ],
  "xAxis": { "domain": [-6, 6], "label": "x" },
  "yAxis": { "domain": [-0.1, 1.1], "label": "f(x)" },
  "grid": true
}
```
