---
"@laticent/lattice": patch
---

A byte-order mark right after a deck's front matter is now read as text, as the engine renders it, by everything that reads slides through Lente: the outline, the page counts and the CLI's chart narration. A `---` behind such a mark no longer starts a new slide in those readers.
