---
"@laticent/lattice": patch
---

`banner-tag`, the pre-1.0 name of the `card-tag-band` placement, no longer draws a band. `lint:deck` reports it as an
`unknown-class` error whose fix writes `card-tag-band`; the advisory `tag-alias` rule is retired. A deck that uses
`card-tag-band` renders exactly as before.
