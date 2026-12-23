---
"@laticent/lattice": patch
---

The linter warns about deck CSS that picks a slide by its neighbor (`section + section`, `section ~ section`,
`:has(+ …)`) or by `:nth-child(… of …)` (`positional-css-as-written`). Lattice keeps a rule that picks a slide by its
place on that slide in every export, but it cannot place these, so they work in the HTML export only. The warning
names the line and suggests a class on the slide instead.
