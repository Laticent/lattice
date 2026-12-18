---
"@laticent/lattice": minor
---

Links now wear the palette. Two new theme tokens, `--link` and `--link-visited`, give every palette its own link color and a separate color for a link the reader has already opened, curated for light and dark and kept on brand. Before, links took the browser's default blue. A link is underlined, its underline thickens on hover, and keyboard focus draws a ring in the link's own color. Every link color clears WCAG AA on the canvas, cards, the accent-soft panel and the dark panels in light and dark, including after the exported player's light/dark toggle, where the browser's blue fell to 1.2–1.8:1. On a dark rail or an accent fill a link takes that surface's own ink. A link inside a diagram keeps the diagram's paint, and an `<a>` with no address reads as text. A theme that sets neither token gets defaults from its inline code color.
