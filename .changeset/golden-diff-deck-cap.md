---
---

`golden-diff` now counts changed decks against its per-PR render cap of 40, new decks first, so a pull request that edits about 130 decks finishes instead of hitting the job's 25-minute timeout. The comment lists the decks past the cap as left to the nightly bless, and the job prints one progress line per render.
