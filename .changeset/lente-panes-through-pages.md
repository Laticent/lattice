---
"@laticent/lattice": patch
---

The Studio counts pages the way the export does, through Lente. The deck chip now says "N pages, more if a slide overflows" ("N pages or more" below 1440 px) instead of "N slides": it counts heading parts, split panes at the deck's size and hidden slides the way the PDF does, and says a render can add pages. Present now steps through every heading part of a slide, not only the first, and its Stage stays on the same page. Read-aloud narration on a deck that splits slides on headings now comes from the rendered slide, as on a panes deck, instead of the markdown fallback. A deck that opens with a link definition now gets its PDF review comments and narration on the right slides.
