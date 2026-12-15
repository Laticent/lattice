---
"@laticent/lattice": minor
"@laticent/lente": minor
---

Export one approved reader view as its own file with `lattice deck.md board.pdf --lens brief`: the other slides are left out of the file, not hidden.

`--lens` refuses, naming the reason and writing nothing, when the view is unknown, staged, unapproved, empty or changed since approval. It renders the full deck and the view in a browser and refuses when a kept slide looks different once the others are dropped (CSS that selects a slide by position, #2053). It refuses a `.lattice` output, which runs no browser for that check. Speaker notes and say lines are removed unless `--lens-notes` is given. A `carry` setting on a left-out slide still reaches the slides after it, and a link definition a kept slide uses is kept. The Studio's view preview now shows the same deck the export writes.

Lente adds `materialize(doc, lensId)` and `lensKeep(doc, lensId)`, with a host `cut` on the adapter; `lensEligibility`, `approvalHash` and `lensPairs` take an optional tag carrier.
