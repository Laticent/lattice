---
"@laticent/lente": patch
"@laticent/lattice": patch
---

Checking whether a reader lens is still approved is fast on a large deck: about 0.15 ms after a key on 1,000 slides, where it took 72 ms (the Lente bench).

Approval v2's reads now remember each slide's hash and the inputs it was taken with, and a revision that a key made
inside slides derives its answers from the last one's: the members list, the inputs tables, the style check and, when no
member changed, the hash itself. `sha256Hex` runs on typed arrays (about twice as fast, the same digest as
`node:crypto`). The cut adapter skips the carry and link-definition parses on a slide that cannot hold one. Measured at
1,000 slides (median of five runs' p95): `eligible` after a key 72 to about 0.15 ms, `lens(id)` 64 to about 0.2 ms,
`pages(lens)` 3.7 to about 0.3 ms. `materialize` took 93 ms at p95 before and about 18 ms at its median now (the measure the owner chose for its gate). No approval hash changes. The comment-block memo
behind the slide-settings reader no longer keeps every edited revision of the deck alive.
A host rule may read the new `UnitReader` (`inputs` and `context` take it as an optional last argument) and say
`inputsStable` to let an approval re-hash only the members a key edited.
