---
"@laticent/lattice": minor
"@laticent/lente": minor
---

Send one player with every approved reader view: `lattice deck.md deck.html --player --lenses all` puts each view behind a view picker, and each reader picks their own.

`all` is every approved view; the full deck goes only when named (`--lenses full,board`). Each view is exported as `--lens` exports it, so each is its own deck, passes the same checks, and drops notes; a view that is not approved and unchanged is left out and named, and one that fails stops the file. Each view costs a whole player (597 KB of 1,205 KB for two views on a 7-slide deck). The file holds every view in it. `--lens` also checks that the lens deck renders exactly the pages its slides make. Lente adds `handOver(doc, ids?)`.
