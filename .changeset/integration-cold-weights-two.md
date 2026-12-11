---
---

The integration shard weights for `frame-identity-agrees` and `slide-contrast` are now cold timings (262 s and 176 s, up from warm-cache 2.2 s and 17.5 s), so the merge queue no longer packs both into one leg that hits its 25-minute cap. A unit test holds each at least half its measured cold time. CI only; nothing ships.
