---
"@laticent/lattice": patch
---

A `@legend{…}` span is a key. One whose labels name a mark (`for=`, `row=`/`col=`) or carry the `anchored` word, the
pre-1.0 way to write a callout, no longer draws a callout. `lint:deck` reports it as `callout-spelling`, now an error,
whose fix writes `@callout{…}`.
