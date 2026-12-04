---
origin: 1895
priority: P2
recorded: 2026-12-04
area: engine
severity: medium
swimlane: engineering/pipeline.md
deferred: off-path — the PNG --image-mode flag, not the default palette
source: https://github.com/Laticent/lattice/issues/1895
---

# `--image-mode dark` renders a light deck as light

```text
  P2 · [no ticket] make --image-mode dark paint the palette's dark side on PNG output
       why now   — found while rendering the default-palette demo for #1895. Reproduced on main
                   (683489f) and on the fix branch, so the fix did not cause it:
                     node lattice.js examples/default-palette-cuoio.md out.png --image-mode dark
                   The content slide comes out on the LIGHT canvas, byte-for-byte the same look as
                   --image-mode light. `color-mode: dark` in the deck's front matter does render dark.
       done when — the PNG set from --image-mode dark matches the color-mode: dark render, with a
                   test that fails on today's code.
```
