---
"@laticent/lente": minor
"@laticent/lattice": patch
---

Lente gains `applyOps(doc, ops, { base })`, the exact way to change a document's structure, from its own entry, `@laticent/lente/apply`, so a host that only types never loads it. It takes seven ops (replace, insert, delete, move, copy, hide and show a slide) and applies all of them or none. Each slide is named by id, number or fingerprint, resolved once against the text the caller read. Every id carries over: a moved or replaced slide keeps its id, and a copy gets a new one. A receipt per op says what happened, or why the changeset was refused (`STALE`, `AMBIGUOUS`, `NOT_FOUND`, `GATED`, `INVALID`). Nothing is clamped: a slide number past the end, a delete of the only slide or a move to where the slide already is changes nothing. A changeset can never touch the front matter or mint a lens approval.

In Lattice Studio, the slide strip's and the palette's Add, Duplicate, Delete, Move, Hide and Show now run through it. A slide whose first line is indented code keeps its indent when it is moved or edited; it used to lose it, which turned the code into a paragraph. An op that would also have silently dropped a blank slide now leaves the deck unchanged.
