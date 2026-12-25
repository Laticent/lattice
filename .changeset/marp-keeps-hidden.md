---
"@laticent/feybon": patch
---

Export to Marp leaves a slide hidden with `@meta{hide}` out of the bundle again.

Two passes lost the hide: the hide bake's quick check looked for the word `hide` and missed `<!-- _hide -->` (no word boundary after the underscore), and the pass that drops Feybon-only directives removed the `<!-- _hide: true -->` the bundle's own hide reads. Both are fixed, and a test renders the chain end to end.
