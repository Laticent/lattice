---
---

The home page's close now shows three real slides from Lattice's own example decks: a lecture, a client pitch and a donor report. They appear in the palette and mode you picked on the site, and follow the picker when you change it. As you scroll to the close, the three screens light one after another, and the lecture's diagram builds in. With reduced motion on, they fade in gently.

Every slide on the home page, the venue demo's included, now loads about 35 KB instead of the whole engine. The docs build draws each slide once with the engine and keeps the result, and the build fails if a kept slide looks any different from the live one, checked pixel for pixel in light and dark across several palettes. The lecture's diagram follows your palette too.
