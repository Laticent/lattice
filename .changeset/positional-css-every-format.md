---
"@laticent/lattice": patch
---

A slide your CSS picks by its place in the deck (`section:nth-of-type(3)`, `section:first-child`, `section:last-of-type`, `section:not(:first-child)`) now gets the rule in every export. Before, it worked only in the HTML export: the PNG export never applied it, and once a slide was hidden it landed on the wrong slide in PDF and HTML. Lattice counts the place in the deck as you wrote it, hidden slides included, in the CLI's exports and in Export to Marp. A rule that picks a slide by its neighbor (`section + section`) or uses `:nth-child(… of …)` stays as written.
