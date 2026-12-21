---
"@laticent/lattice": patch
---

A new lint warning, `title-marks`, flags a slide heading or pane heading that uses bold (`**x**`, `__x__`) or a strikethrough (`~~x~~`). A heading is already bold, so bold changes nothing; Fix all drops it, and italic (`*x*`) stresses a word instead. A strikethrough hides what changed and a screen reader still reads the struck words, so the warning asks you to say what changed: `## Churn fell from 8% to 5%`, not `## Churn ~~8%~~ 5%`.
