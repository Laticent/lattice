---
"@laticent/lattice": patch
---

A second click in Compose soon after the first now puts the caret where it lands, even where no word is.
A click, a quick scroll and a click at the same spot counted as a double click, and where the second click found no word (a slide's padding, the gap between blocks) nothing was selected: the caret stayed in the first slide, and the next words typed went there. The caret now lands where the second click did, as a single click's would. A double click on a word still selects the word.
