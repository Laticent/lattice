---
palette: indaco
size: 16:9
pagination: true
header: "Lattice · Reader views"
lenses:
  recap: { label: Recap, base: none, compose: [{ title: "Revenue grew; month-6 retention is the risk.", panes: ["Q3 revenue grew in both lines, and the margin held. › Revenue by line", "Churn by cohort › Retention by month"], at: { after: "Results" } }], approved: "sha256v2:b5a8a7682465e1e68b8e4a7b2009504ee8cae276d565d6be59083bfabd3fa19f" }
---

<!-- @meta{layout=title, lens=recap} -->

# A recap view can make a slide the deck does not have.

`Lattice · Feature deck`

Two panes from two slides, side by side, for readers who were not in the room.

---

<!-- @meta{layout=divider} -->

# Results

---

<!-- @meta{columns} -->

## Q3 revenue grew in both lines, and the margin held.

### Revenue by line
- Cloud: $41M, up 38%
- Services: $25M, up 12%

### Margin
- 41%, up 3 points
- Hosting costs fell 9%

---

<!-- @meta{layout=divider} -->

# Risks

---

<!-- @meta{columns} -->

## Churn by cohort

### Retention by month
- Month 1: 94%
- Month 6: 81%
- Month 12: 74%

### Cohorts
- 2026 Q1 holds best
- 2025 Q3 lost most in month 2

---

<!-- @meta{lens=recap} -->

## The ask: fund the retention pilot for two quarters.

- $1.2M across Q1 and Q2
- Target: month-6 retention from 81% to 86%
- A go or no-go review at the end of Q1

---

## The view names each pane by its titles, never by position

```yaml
compose:
  - title: Revenue grew; month-6 retention is the risk.
    panes:
      - Q3 revenue grew in both lines, and the margin held. › Revenue by line
      - Churn by cohort › Retention by month
    at: { after: Results }
```

- Two slides share a title? Write the section title first
- Edit a source pane, and the view waits for approval
