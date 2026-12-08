---
---

Four design skills now give exact code where Haiku skipped a rule: `web-type` applies the line-length measure to paragraphs and list items, `web-layout` centers a section with padding instead of `margin-inline: auto`, `web-tokens` says a theme toggle sets only `color-scheme`, and `review-break-it` tests past any limit the design states.

Measured with `tools/design-kit-eval.mjs` on Haiku 5.5, 5 runs per task, old text against new: the type-scale task rose from 88% to 95% of checks and the pricing CSS task from 93% to 98%. Rules alone moved nothing; the exact snippets did. Sonnet 5.5 stayed at 100% on both.
