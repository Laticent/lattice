---
origin: 4303
priority: P3
recorded: 2026-12-18
area: engine
severity: low
deferred: off-path — a design change to how big the ring is, not to how it scales; it needs its own before/after sweep and the owner's eye
swimlane: engineering/decisions/2026-12-18-guide-proportional-marks.md
source: https://github.com/Laticent/lattice/pull/4303
---

# The Guide's ring reaches past its target into the next words

```text
  P3 · [no ticket] fit the ring's outset to the room around its target
       why now   — the proportional-marks fix made every mark the same at every size, which
                   leaves two design misses visible everywhere (seen at 390, 1440 and 2560):
                     - the ring on an agenda item's number reaches the item's first word;
                     - the box on a kpi hero number crosses the label under it ("ARR").
                   Both come from inflating the ring by the hand's clearance (INK_OUT plus the
                   keep-out), not from scale.
       where     — docs/src/lib/vetrina/stage.ts circleGesture `out`; the Guide passes the
                   clearance from guideClearance (present-guide.ts).
       done when — a ring clears its own target and stops short of the nearest painted word on
                   the same row or below, on the guide-proportion fixture at 1440, with
                   test/integration/export/guide-proportion.test.js still green.
```
