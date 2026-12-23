---
marp: true
palette: cuoio
pagination: true
header: "Lattice · Mermaid gantt status"
---

<!-- @meta{layout=title, class=silent} -->

# A gantt bar keeps its section's color

`Diagram · Mermaid gantt status`

Every bar now takes its section's pale color with that color's outline, like every other diagram. Status reads in the outline: done is dashed and lighter, active is heavier, and critical is thick with bold text.

---

<!-- @meta{layout=diagram} -->

`01 · Every status in one plan`

## The Studio ships in March if beta holds its dates.

```mermaid
gantt
  dateFormat YYYY-MM-DD
  axisFormat %b %d
  section Build
  Engine        :done,    e1, 2026-01-05, 20d
  Studio        :active,  s1, after e1, 30d
  Docs          :         d1, after e1, 15d
  section Ship
  Beta          :crit, active, b1, after s1, 12d
  Security fix  :crit, done, f1, 2026-01-20, 8d
  Launch        :crit, milestone, l1, after b1, 0d
```

---

<!-- @meta{layout=diagram} -->

`02 · Four sections, four colors`

## Each workstream reads as its own color.

```mermaid
gantt
  dateFormat YYYY-MM-DD
  axisFormat %b %d
  section Research
  Interviews    :done,   r1, 2026-02-02, 10d
  section Design
  Prototype     :active, d1, after r1, 14d
  section Build
  Engine        :        b1, after d1, 20d
  section Launch
  Go-live       :crit,   g1, after b1, 5d
```
