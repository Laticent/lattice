---
---

Each component page on lattice.style now shows the layout's agent contract in its HTML, without JavaScript: how many items it holds (**Capacity**), the words per item (**Density**), the items per `venue:`, and under **Slots** what to write for each slot (a `## ` heading, a list) instead of the CSS selector the engine reads, plus how a slot changes under a variant. These were only in the Markdown copies, which `robots.txt` keeps out of search, so a search-backed agent never saw them. Both come from one generator, and the docs build fails when a component page is missing any of them (#3522).
