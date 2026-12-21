---
"@laticent/lattice": patch
---

A new lint warning, `title-marks`, flags a slide heading or pane heading that uses bold (`**x**`, `__x__`) or a strikethrough (`~~x~~`). A heading is already bold, so bold changes nothing; Fix all drops it, and italic (`*x*`) stresses a word instead. A strikethrough hides what changed and a screen reader still reads the struck words, so the warning asks you to say what changed: `## Churn fell from 8% to 5%`, not `## Churn ~~8%~~ 5%`.

Fix all leaves a heading's bold alone when the line also carries a link, a bare web address, an HTML tag or a comment, so it never rewrites text you can't see. And `title-missing` no longer goes quiet on a slide where a `<!--` sits inside a code fence.
