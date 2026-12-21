---
origin: 4324
priority: P3
recorded: 2026-12-18
area: engine
severity: low
deferred: off-path — PR 1 measured and fixed the outside symbol (disc, circle, square) the owner saw; no committed deck narrates an outside numbered list, so there is no surface to measure the fix on yet
swimlane: engineering/decisions/2026-12-18-guide-addressing.md
source: https://github.com/Laticent/lattice/pull/4324
---

# The Guide's handle on an outside NUMBERED or theme-drawn marker is still placed flush against its item

```text
  P3 · [no ticket] measure an outside decimal marker's ink, then place it like the dot
       why now   — markerBox places an outside `disc`/`circle`/`square` where each engine paints
                   it (0.78 em left, measured; #4324). An outside `decimal` or `lower-alpha`
                   marker still takes the old rule, flush against the item's words, which put
                   the dot 10 to 13 px off. A number's ink is wider and its suffix ("1.")
                   differs by engine, so the dot's constant does not carry over.
                   The same holds for a symbol list whose theme paints its own marker text:
                   `.sketch` draws an en dash (base.sketch.css), measured 4.8 to 5.1 px off the
                   handle in all three engines (checker, #4324).
       where     — docs/src/components/studio/present-guide.ts markerBox (outside branch)
       done when — test/integration/export-nightly/guide-dot.test.js covers an `ol` in all three
                   engines within its 3.5 px, or the branch returns null rather than guess.
```
