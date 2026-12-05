---
"@laticent/battuta": patch
"@laticent/ordito": patch
"@laticent/lattice": patch
---

**Breaking:** two libraries have new names before their first publish: `@laticent/ltt` is now `@laticent/battuta`, and `@laticent/markup` is now `@laticent/ordito`.

Neither old name was ever published, so nothing on npm moves. Battuta is still the reference implementation of LTT, the Lattice Timing Track: the format, its `.ltt.json` files, its `ltt` fields and its schema `$id` keep their names. The engine now depends on the two new names (#3776).
