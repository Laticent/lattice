---
"@laticent/lattice": patch
---

A slide that draws no title (a quote, a big number) now gives screen readers its title from the record, `<!-- @meta{quote, title=Customer voice} -->`: the slide's section carries it as its `aria-label`. The HTML player's Read · Article view heads that slide with it too, so it gets a table-of-contents entry. Nothing drawn changes. A slide that draws its `#`/`##` keeps that as its name, a pane's `title=` names only the pane, and the front-matter `title:` names only the deck.
