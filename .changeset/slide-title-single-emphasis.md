---
"@laticent/lattice": patch
---

A slide title written with single-underscore emphasis, like `# _Why_ now`, now reads "Why now" wherever Lattice reads a title from the source: the Studio's section names, motion sheet, change card and outline, the lint's title rules, and `lattice facts` (`slide.title`, `pane.title`). Before, the underscores showed. A name like `snake_case_name` keeps its underscores, and a single `~` stays as written, because only `~~` is strikethrough. A code span now keeps its marks too: `` `**x**` `` reads `**x**`, not `x`. An escaped `\*` reads `*` instead of leaving a stray backslash. One knock-on: a lens that picks a section by title must name the title as it now reads. A lens that names `_Results_` for a divider titled `# _Results_` now names `Results`, and the old one reads as empty, so the export refuses it rather than cutting the wrong slides.
