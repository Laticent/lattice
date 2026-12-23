---
"@laticent/lattice": patch
---

`--lens` export: the check that a reader view looks the same as the full deck now compares the numbers deck CSS draws.
Before, it ignored every digit in what a slide's `::before` and `::after` draw, so a rule that picks a slide by its
neighbor (`section + section h1::after { content: "$9,800,000" }`) could put a different figure on a kept slide and the
export went ahead. Now only the engine's own position numbers are ignored: the page number, the progress track and a
numbered divider's section number. A view whose drawn figures change refuses, and names the page.
