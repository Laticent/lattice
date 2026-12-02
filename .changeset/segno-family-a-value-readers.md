---
"@laticent/lattice": patch
---

A slide's background position or size that leaves a `[` open (`center [`) is now dropped, as one that leaves a `(`
open already was. Chromium read the open `[` to the end of the slide's style and dropped the engine's own later
declarations with it. A sample slide's Mermaid diagram may no longer spell `url(`, `@import` or `image-set(` with a CSS
escape (`u\72l(x.png)`): the gallery gate refuses it, as it refuses the plain spelling.

The Studio's Mermaid diagram sanitizer now removes every `@import` from a diagram's style sheet, however the cuts join.
It cut each one once, so `@im@import x;port url(…);` came out as a live `@import` and the preview fetched the remote
sheet.
