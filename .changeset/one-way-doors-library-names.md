---
"@laticent/battuta": patch
"@laticent/ordito": patch
"@laticent/feybon": patch
---

**Breaking:** two libraries have new names before their first publish: the timing-track library is now `@laticent/battuta`, and `@laticent/markup` is now `@laticent/ordito`.

Neither old name was ever published, so nothing on npm moves. Battuta is still the reference implementation of FTT, the Feybon Timing Track; the entry on the FFM, FPM and FTT names covers the format's own names. The engine now depends on the two new names (#3776).
