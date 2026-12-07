---
"@laticent/lattice": minor
---

`lattice lint` warns when a kpi status pill's words contradict the color its row paints. A kpi colors the first pill on each row by the row's position, never by its words, so `{At risk}` on a green row showed a green check. The new `kpi-pill-status-row` warning names the row and the rows or modifier that would color it right.
