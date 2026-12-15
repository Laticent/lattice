---
"@laticent/lattice": patch
---

The Playground editor underlines a finding on the right line again when the host leaves math off. With math off, a `---` inside `$$` starts a new slide. The lint counted slides that way, but the editor still found lines with math on. So a finding on the slide after that `---` lost its underline and showed only as a gutter mark on the next slide's first line. The editor now reads slide breaks with the same plugins the lint uses, as the Studio already did.
