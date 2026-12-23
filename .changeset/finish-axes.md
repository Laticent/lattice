---
"@laticent/lattice": minor
---

`finish:` now carries a finish's strength and mask, and the `backdrop:` key is gone. Write `finish: atrium 40 clear` where you wrote `finish: atrium` plus `backdrop: 40 clear`. Each word is optional and has one place: the name, a strength (`20`, `40`, `60`, `80` or `full`), and a mask (`clear`, `open`, `clear-hero`, `clear-footer` or a `spot-*` position). A word you leave out comes from the theme, one axis at a time. Per slide, the classes `finish-40` and `finish-clear` replace `backdrop-40` and `backdrop-clear`, and `lattice lint --fix` rewrites the old ones. `lattice lint --fix` and the Studio fold an old `backdrop:` line into `finish:`, and the Studio shows one Finish setting with Name, Strength and Mask. The paint layer's classes are now `.finish-layer` and `.finish-layer-mask`, and its custom properties are `--finish-*` (theme overrides: `--fin-*`). A finish can no longer be named for a strength or mask word. Every slide renders as before.
