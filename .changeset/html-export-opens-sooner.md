---
"@laticent/feybon": minor
---

A long deck exported as a web page opens much sooner, and freezes for less time while it opens.

A plain `.html` export now shows its first slide before it lays out the slides below it, then lays those out one at a time while the browser is idle. The overflow check follows the same order, one slide at a time. When the page has finished opening it is the page it was before: the same slides, pixels, print and screen-reader text. The PDF, the images, `--player`, `--fluid` and `--read` are unchanged.
