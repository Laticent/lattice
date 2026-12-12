---
"@laticent/lattice": minor
"@laticent/cartiglio": minor
---

A spotlight on a picture now dims the photo alone, so the slide's title, ground and page number keep their strength. Write `dim=slide` on a `@callout` line to dim the whole slide instead, for a stronger theater effect. A word other than `picture` or `slide` is a lint finding, and the spotlight dims the picture. A spotlight now shows in the PDF too: before, the PDF lost the dim over the picture. One limit remains, as before: in a PDF, `dim=slide` dims the slide around the picture but not the photo itself.

Cartiglio's `overlaySvg` takes a `dim` box, the area a spotlight darkens, drawn as one path with each opening cut out; left out, the dim covers the whole overlay through a mask, as before.
