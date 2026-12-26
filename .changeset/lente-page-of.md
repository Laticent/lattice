---
"@laticent/lente": minor
"@laticent/feybon": patch
---

Lente gains `rendered(doc, { pieces })`: the pages a full render makes from the source, in order, hidden ones included. Feybon's `pageOf(doc, stamp)` uses it to map a render's page stamp back to the slide it came from. In Feybon Studio, the preview's page map now reads this order, so a deck that opens with a chunk holding only a link definition no longer shows each page one slide early.
