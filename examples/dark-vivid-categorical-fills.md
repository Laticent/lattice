---
marp: true
palette: cuoio
pagination: true
header: "Lattice · Categorical fills in dark mode"
---

<!-- @meta{layout=title} -->

# Categorical fills stay vivid in dark mode.

A band, pill or bar painted in a category's color keeps its saturation when the canvas goes dark.

---

<!-- @meta{decision} -->

## Commission the shoe, not the brand.

- I already trust the shoe
  - Three pairs in, the last still fits like the first.
- How I decide
  - Fit first, then the leather, then the price.
- Reasons to commission
  - A last cut to my foot outlives two retail pairs.
- Less uncertainty
  - One maker, one measurement, one answer.

---

<!-- @meta{decision, class=card-tag-band} -->

## Each card carries its camp in a solid band.

- Decide
  - The band carries the stance; the body carries the reason.
- Record
  - Use when the slide is the decision log's public face.
- Review
  - The quarterly look back checks the call against the result.

---

<!-- @meta{list-steps, class=capsule} -->

## Turn the framework into a habit.

1. Name it
   - Say the verb and the reach you operate at today.
2. Pick the next move
   - One deeper verb, or the same verb carried wider.
3. Keep the evidence
   - A doc, a metric, a postmortem: proof the shift happened.

---

<!-- @meta{roadmap} -->

## What ships in each phase, by workstream.

| Workstream | Foundation `{Q2 2026}` | Hardening `{Q3 2026}` | Scale `{Q4 2026}` |
| --- | --- | --- | --- |
| Framework | [x] Signal taxonomy | [-] Scoring model v2 | [ ] Per-team weights |
| Governance | [x] Decision log | [x] Calibration cadence | [ ] Board reporting |

---

<!-- @meta{layout=diagram} -->

## Signals scored each quarter.

```mermaid
xychart-beta
    title "Quarterly signals scored (thousands)"
    x-axis [Q1, Q2, Q3, Q4]
    y-axis "Signals" 0 --> 100
    bar [42, 58, 67, 81]
    line [40, 55, 65, 80]
```

---

<!-- @meta{layout=diagram} -->

## Two review models, scored on five axes.

```mermaid
radar-beta
  title Architecture review · scoring
  axis Speed, Resilience, Auditability, Cost, Simplicity
  curve Edge["Calibrated framework"]{85, 90, 95, 70, 60}
  curve Gateway["Quarterly review"]{60, 70, 80, 50, 80}
```

---

<!-- @meta{layout=diagram} -->

## Each branch keeps its color on a dark slide.

```mermaid
gitGraph
  commit id: "init"
  commit id: "add SDK"
  branch feature/per-team
  commit id: "weights model"
  commit id: "weights tests"
  checkout main
  merge feature/per-team tag: "v1.1"
  branch hotfix/decision-log
  commit id: "log fix"
  checkout main
  merge hotfix/decision-log tag: "v1.1.1"
  commit id: "phase 2"
```
