---
marp: true
palette: indaco
pagination: true
header: "Lattice · the design voice"
---

<!-- @meta{layout=title, class=silent} -->

# Diagrams speak in the slide's type

`Mermaid · function-plot · the design voice`

Diagram labels print at the slide's own label size, on every deck shape, venue and `scale-*`. `examples/design-voice-hall.md` shows the same flowchart at `venue: hall`.

---

<!-- @meta{layout=diagram} -->

`Label role · 15 px`

## Every label prints at the slide's label size.

```mermaid
flowchart LR
  A[Lead captured] --> B[Qualified]
  B --> C{Fit?}
  C -->|yes| D[Proposal]
  C -->|no| E[Nurture]
  D --> F[Closed won]
```

---

<!-- @meta{layout=diagram, class=scale-xl} -->

`scale-xl · 19.5 px labels`

## A scale step moves the diagram with the slide.

```mermaid
flowchart LR
  A[Lead captured] --> B[Qualified]
  B --> C{Fit?}
  C -->|yes| D[Proposal]
  C -->|no| E[Nurture]
```

---

<!-- @meta{layout=diagram} -->

`Pie · the body roles`

## A pie's words take the body sizes.

```mermaid
pie title Revenue by region
  "North America" : 42
  "Europe" : 31
  "Asia Pacific" : 19
  "Rest of world" : 8
```

---

<!-- @meta{layout=diagram} -->

`Radar · axis names`

## The radar's axis names follow the same label.

```mermaid
radar-beta
  title Product fit
  axis speed["Speed"], cost["Cost"], fit["Fit"], support["Support"], scale["Scale"]
  curve a["Ours"]{4, 3, 5, 4, 3}
  curve b["Theirs"]{3, 4, 3, 2, 4}
  max 5
```

---

<!-- @meta{layout=math, class=canvas, footer="Tick labels read the same label role as the diagrams."} -->

`Logistic link · sigmoid`

## The plot's ticks read the same label size.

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
