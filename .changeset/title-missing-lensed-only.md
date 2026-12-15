---
"@laticent/lattice": patch
---

`title-missing` now warns only for a slide in a lens (`lens=` in its record) and that slide's panes. A lens addresses a slide by its title, so that title needs a person's confirmation. On every other slide, the suggestion from the slide's own words stands in and nothing warns.
