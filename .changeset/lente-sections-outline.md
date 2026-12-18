---
"@laticent/lente": minor
"@laticent/lattice": patch
---

A deck now has sections. A divider slide opens one, in any variant but `light`, and so does a slide that inherits a divider class from a `carry`; the slides before the first divider are the lead section. `doc.outline()` returns the sections, each with its title and its slides, and each slide with its title, its hide mark, its parts and its panes' titles. `doc.outline({ reader: true })` is what a reader sees: hidden slides are left out, and a section whose divider is hidden stays, untitled. An edit that changes what a slide carries re-reads only the slides it reaches.
