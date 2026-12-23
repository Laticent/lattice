---
"@laticent/lattice": patch
---

Studio: a deck you start typing into in the Studio's first seconds now moves into storage in the same session. Before,
a save that landed while the one-time move copied that deck left it in the browser's older storage until the next time
the Studio opened. The move now tries that deck again with your latest text. And if you deleted such a deck, Deleted
now keeps the text you last typed, not the older copy the move had made.
