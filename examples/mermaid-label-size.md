---
marp: true
theme: cuoio
pagination: true
header: "Lattice · Mermaid label size"
---

<!-- @meta{layout=title, class=silent} -->

# Diagram labels read at one size across the deck

`Diagram · Mermaid label size`

Labels now set at the slide's compact body size. A small diagram stops growing when its labels reach that size instead of filling the slide with giant type, and the chart-like diagrams draw at slide scale so their axes stay readable.

---

<!-- @meta{layout=diagram} -->

`01 · A small diagram stops growing`

## Three boxes no longer fill the slide with 66 px type.

```mermaid
block-beta
  columns 3
  a["Input"] b["Kernel"] c["Output"]
  d["Plugins"]:3
  a --> b
  b --> c
```

The diagram stops when its labels reach the slide's label size and sits centered in its box.

---

<!-- @meta{layout=diagram} -->

`02 · Axis labels at slide scale`

## Quarterly revenue climbs past plan in every quarter.

```mermaid
xychart-beta
  title "Revenue"
  x-axis [Q1, Q2, Q3, Q4]
  y-axis "USD m" 0 --> 100
  bar [30, 55, 70, 90]
  line [25, 45, 65, 85]
```

---

<!-- @meta{layout=diagram} -->

`03 · Point labels at slide scale`

## Studio and Docs sit in the quadrants that pay back first.

```mermaid
quadrantChart
  x-axis Low effort --> High effort
  y-axis Low impact --> High impact
  quadrant-1 Plan
  quadrant-2 Do now
  quadrant-3 Skip
  quadrant-4 Delegate
  Docs: [0.3, 0.6]
  Engine: [0.45, 0.23]
  Studio: [0.57, 0.69]
  Themes: [0.78, 0.34]
```

---

<!-- @meta{layout=diagram} -->

`04 · A shrink-to-fit diagram keeps its labels`

## An order holds many lines, and each line names one product.

```mermaid
erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE : contains
  PRODUCT ||--o{ LINE : "ordered in"
  CUSTOMER {
    string name
    string email
  }
```

---

<!-- @meta{layout=diagram} -->

`05 · Context and packet labels`

## The author writes; Lattice publishes to the CDN.

```mermaid
C4Context
  Person(user, "Author")
  System(lattice, "Lattice", "Renders decks")
  System_Ext(cdn, "CDN")
  Rel(user, lattice, "Writes")
  Rel(lattice, cdn, "Publishes")
```

---

<!-- @meta{layout=diagram} -->

`06 · Packet fields`

## A TCP header opens with its ports and sequence numbers.

```mermaid
packet-beta
  0-15: "Source Port"
  16-31: "Destination Port"
  32-63: "Sequence Number"
  64-95: "Ack Number"
```

---

<!-- @meta{layout=diagram} -->

`07 · Gantt dates`

## The beta ships in March, two weeks after the Studio build.

```mermaid
gantt
  dateFormat YYYY-MM-DD
  axisFormat %b %d
  section Build
  Engine :done, e1, 2026-01-05, 4w
  Studio :active, s1, after e1, 6w
  section Ship
  Beta   :crit, b1, after s1, 3w
  Launch :milestone, after b1, 0d
```

The date ticks print at the label size, not Mermaid's 10 px.

---

<!-- @meta{layout=diagram} -->

`08 · Git history`

## Features land on develop before they reach main.

```mermaid
gitGraph
  commit id: "init"
  branch develop
  commit id: "api"
  branch feature
  commit id: "ui"
  commit id: "tests"
  checkout develop
  merge feature
  checkout main
  merge develop
  commit id: "v1.0" tag: "release"
```

Commit and tag labels sit one step under the branch names.
