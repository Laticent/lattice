---
"@laticent/lattice": patch
---

A theme's `@import` is resolved only where CSS reads one. Text inside a string, a `url()` or after an escaped `\@` that
looked like `@import 'onyx'` spliced that palette into the theme (and `@import 'lattice'` inside a string inlined the
whole base sheet there). Real imports resolve exactly as before.
