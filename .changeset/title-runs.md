---
"@laticent/lattice": minor
---

A slide title keeps its styling wherever the Studio lists titles. In the slide rail, Present's section rail, the motion sheet and the chat's change card, `## Revenue grew; *costs* grew faster` now shows "costs" in italics. Strikethrough (`~~x~~`), code (`` `x` ``), and underline, superscript, subscript and highlight (written as `<u>`, `<sup>`, `<sub>`, `<mark>`) carry over too. Bold drops, because a title is already bold, and any other HTML tag drops but keeps its words. The plain words stay the title's name everywhere else: a lens, search, PDF bookmarks, the browser tab and a screen reader. A title's plain words are also read more faithfully: a tag inside a code span, like `` `<figure>` ``, now stays in the title instead of vanishing, and a lone `*`, like in `Split-* family`, stays as written. A lens that named one of those titles by its old reading must name it as it now reads.
