---
"@laticent/feybon": minor
---

A long deck exported as a web page opens much sooner in Chrome, and freezes for less time while it opens.

In Chrome, Edge and other Chromium browsers, a plain `.html` export now shows its first slide before it lays out the slides below it, then lays those out in short steps while the browser is idle. The last slides can be ready a little later than before. The overflow check follows the same order, one slide at a time. When the page has finished opening it is the page it was before: the same slides, print and screen-reader text. Firefox and Safari open the page as before: the change gained nothing there. The PDF, the images, `--player`, `--fluid` and `--read` are unchanged.
