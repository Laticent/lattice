---
"@laticent/lattice": patch
---

A `divider light` now opens no section anywhere. It is a waypoint inside the section above it, as Present's rail already read it. The auto-filled agenda lists no item for it, and its lint counts no section for it. A `divider light numbered` prints no numeral, and the next dark divider keeps the count: 02, not 03. The footer section rail, the divider's `2/4` marker, the agenda's page numbers and legend, the watermark glyph and the topic eyebrow also skip it. So does the exported player's section pause. A dark divider followed by a light one no longer warns `empty-section`. One rule, `lib/core/section-boundary.mjs`, now answers the question for every reader.
