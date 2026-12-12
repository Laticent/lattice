---
"@laticent/lattice": minor
"@laticent/cartiglio": minor
---

A spotlight on a picture now dims the photo alone, so the slide's title, ground and page number keep their strength. Write `dim=slide` on a `@callout` line to dim the whole slide instead, for a stronger theater effect. A word other than `picture` or `slide` is a lint finding, and the spotlight dims the picture. Both now look the same in the PDF as on screen: before, a PDF lost the dim over the picture, so a spotlight barely showed. In a PDF, a spotlit picture is drawn as part of the slide's image, so a large screenshot is a little softer than it is without a spotlight.

Cartiglio's `overlaySvg` takes a `dim` box (with an optional corner radius), the area a spotlight darkens; left out, the dim covers the whole overlay, as before.
