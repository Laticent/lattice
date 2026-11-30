---
---

Scatter and funnel charts now set their text in the chart voices every other Lattice chart uses (`--chart-text-face` and `--chart-figure-face`, with tabular lining figures). A bubble scatter's size key and a funnel's conversion rates were in the monospace label face. A funnel's stage values were in the heading face, whose old-style figures do not line up. The values now take the chart's figure face, which is the heading face only in a type set whose heading face has tabular figures (`ledger`). The stage names name the chart text face. Gantt, roadmap and flowchart keep the label face for their column heads, period ticks and edge labels: those are labels, the role the label face exists for.
