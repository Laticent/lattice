---
origin: 3751
priority: P3
recorded: 2026-12-01
area: website
severity: low
deferred: off-path — the lab renderer and its sanitizer sink are outside a docs PR; the intent needs its owner first
swimlane: docs/src/playground/single-slide-render.ts
source: https://github.com/Laticent/lattice/pull/3751
---

# A docs-site lab ignores a deck's `style:` front matter

```text
  P3 · [no ticket] decide whether the single-slide lab should apply a deck's style: block
       why now   — while building the typography labs (#3751), a CraftLab seeded with front
                   matter `style: |` (section h2 { font-family: var(--font-body) }) rendered
                   unchanged, while the CLI (node lattice.js) applied the same block.
                   `typography:` front matter IS honored in the same lab. Probed in Chromium:
                   the lab iframe has no <style> carrying the block's text.
       not known — whether this is deliberate (the preview is a #22 sanitizer sink; see
                   engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md) or a
                   render-path parity gap (HARD RULE #1). Not reproduced in the Playground.
       done when — the intent is written down; if it is a gap, the lab applies style: through
                   sanitizeStyleText like every other sink, with a test.
```
