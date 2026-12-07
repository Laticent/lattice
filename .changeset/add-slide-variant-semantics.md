---
---

The Studio's New slide gallery now inserts each look as its own documented slide, so no look lints when it lands. Before, a look was the base slide with the look's word added, and 17 of 262 looks wrote a slide the linter flagged: `list · roman` wrote `list roman` over a `-` list, which draws no numerals at all. It now writes `list principles roman` over a `1.` list. Reshape adds what a look needs, so picking `roman` on a list slide writes `principles roman`, and drops a look whose requirement you pick away (`takeaway` on a `principles roman` slide leaves `takeaway`). `list roman` without `principles` is now reported as `variant-inert` instead of `list-modifier-inert`, and its fix is "Add 'principles'".
