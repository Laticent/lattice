---
---

Reading a deck's facts is faster: a slide's notes are parsed only when the slide holds a note, so the per-slide facts pass of a 100-slide deck takes about 3 ms instead of 4.3 to 5 ms. A long-running Node process that edits a deck through Lente no longer keeps every earlier version of the deck in memory (about 1 MB a keystroke on a 1,000-slide deck before).
