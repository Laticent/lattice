---
origin: 4303
priority: P3
recorded: 2026-12-18
area: engine
severity: low
deferred: large — moving the footprint re-places every resting hand in the corpus, so tools/sweep-guide-gestures.mjs must be re-baselined and reviewed
swimlane: engineering/decisions/2026-12-18-guide-proportional-marks.md
source: https://github.com/Laticent/lattice/pull/4303
---

# The Guide checks a hand that hangs down-right of its tip; the stage draws one centered on it

```text
  P3 · [no ticket] make the resolver's hand footprint the hand the stage draws
       why now   — found by the independent checker on PR 4303 (read from the code, not
                   measured on a slide). present-guide.ts boxAt(x, y, half) treats the point as
                   the TIP, with the body hanging 2*half down and right. Vetrina centers the
                   hand's box on the point (translate(-50%,-50%)); the arrow's tip sits about
                   (-8.6, -10.8) px from center at unit 1. So the occupancy check tests a square
                   offset by `half` from the drawn hand. Older than 4303; it now grows with
                   handScale (about 39px at 4K).
       where     — present-guide.ts boxAt / pointerAnchor candidates; stage.ts cursor placement.
       done when — the resolver's footprint is the drawn hand's box at any unit, and a test
                   places a hand next to a word at unit 1 and 3 and asserts it does not cover it.
```
