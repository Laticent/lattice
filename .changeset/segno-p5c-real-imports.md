---
"@laticent/lattice": patch
---

A theme's `@import` is resolved only where CSS reads one. Text inside a string, a `url()` or after an escaped `\@` that
looked like `@import 'onyx'` spliced that palette into the theme (and `@import 'lattice'` inside a string inlined the
whole base sheet there). A hoisted `@import` now ends at its own `;`, not at one inside a string
(`supports(content:";")`), which cut the rule and swallowed the rules after it; one with no `;` of its own stays where it is. Real imports resolve exactly as before.
