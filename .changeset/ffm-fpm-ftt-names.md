---
"@laticent/battuta": minor
"@laticent/feybon": minor
---

The three spec names now start with F, for Feybon: Feybon-Flavored Markdown is FFM, the Feybon Plugin Model is FPM, and the Feybon Timing Track is FTT. No old name remains as an alias.

A deck states its version with `ffm: 1.0`, and the lint rule that checks it is `ffm-version`; `feybon lint --fix` rewrites the old key. A timing track's media type is `application/feybon+ftt`, its `format` is `"ftt"`, and Battuta ships its schema as `ftt.schema.json`. The specs are `spec/FFM-1.0.md` and `spec/FTT-1.0.md`, and the docs site serves them at `/spec/ffm/` and `/spec/ftt/`.
