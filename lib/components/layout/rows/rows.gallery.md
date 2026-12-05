---
marp: true
theme: indaco
pagination: true
header: "Lattice · rows"
---

<!-- @meta{layout=title, class=silent} -->

# rows

`Layout · Split · Mixed`

Two components stacked on one slide, one above the other.

---

<!-- @meta{layout=rows, footer=Default · rows} -->

## Hiring kept pace with the plan through Q3.

<!-- @meta{pane=progress} -->
### Hired against plan

- Engineering `98%`
- Sales `92%` `at-risk`

<!-- @meta{pane=table} -->
### By function

| Function | Plan | Hired |
|---|---|---|
| Engineering | 120 | 118 |
| Sales | 60 | 55 |


---

<!-- @meta{layout=rows, class=ratio-35-65 no-spine, footer="no rule · rows no-spine — Drops the rule between the panes."} -->

## Three regions carried the quarter.

### What happened

Two renewals and a price rise lifted EMEA and APAC; North America held.

<!-- @meta{pane=bar} -->
### Revenue by region
`$M, Q3`

- North America `4.2`
- EMEA `3.1`
- APAC `1.8`


---

<!-- @meta{layout=rows, class=ratio-45-55, footer="Stress test · rows — Progress over a four-column table, with the slide's Key Insight below both."} -->
<!-- @meta{stress-slide} -->

## Hiring kept pace with the plan through Q3.

<!-- @meta{pane=progress} -->
### Hired against plan

- Engineering `98%`
- Sales `92%` `at-risk`

<!-- @meta{pane=table} -->
### By function

| Function | Plan | Hired | Open |
|---|---|---|---|
| Engineering | 120 | 118 | 2 |
| Sales | 60 | 55 | 5 |

> Sales is the one function still hiring into Q4.


---

<!-- @meta{layout=rows, class=dark, footer=Composition: dark · rows dark} -->

## Hiring kept pace with the plan through Q3.

<!-- @meta{pane=progress} -->
### Hired against plan

- Engineering `98%`
- Sales `92%` `at-risk`

<!-- @meta{pane=table} -->
### By function

| Function | Plan | Hired |
|---|---|---|
| Engineering | 120 | 118 |
| Sales | 60 | 55 |


---

<!-- @meta{layout=rows, class=compact, footer=Composition: compact · rows compact} -->

## Hiring kept pace with the plan through Q3.

<!-- @meta{pane=progress} -->
### Hired against plan

- Engineering `98%`
- Sales `92%` `at-risk`

<!-- @meta{pane=table} -->
### By function

| Function | Plan | Hired |
|---|---|---|
| Engineering | 120 | 118 |
| Sales | 60 | 55 |


---

<!-- @meta{layout=rows, class=accent, footer=Composition: accent · rows accent} -->

## Hiring kept pace with the plan through Q3.

<!-- @meta{pane=progress} -->
### Hired against plan

- Engineering `98%`
- Sales `92%` `at-risk`

<!-- @meta{pane=table} -->
### By function

| Function | Plan | Hired |
|---|---|---|
| Engineering | 120 | 118 |
| Sales | 60 | 55 |


---

<!-- @meta{layout=cards-grid, class=three claim-hero, footer=Anti-patterns · rows} -->

## When NOT to reach for rows.

- Two unrelated points
  - Two panes are one argument. If the halves say different things, make two slides.
- A tall component
  - A component that needs height (a `quote`, a `kpi` row, `radar`) does not read in a band; the engine re-orients or splits the slide, and `lattice lint` says so (`pane-arrange`).
- Three or more things
  - A pane layout holds two panes. Three parallel items are `cards-stack` or `list`.

---

<!-- @meta{layout=closing, class=silent index} -->

## See also.

`Related components`

- `columns` — the two components read better side by side
- `cards-stack` — three or more parallel items, stacked
- `split-panel` — one featured element beside supporting points
