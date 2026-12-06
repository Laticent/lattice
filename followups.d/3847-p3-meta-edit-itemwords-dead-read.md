---
origin: 3847
priority: P3
recorded: 2026-12-05
source: https://github.com/Laticent/lattice/pull/3847
area: engine
severity: low
swimlane: engineering/decisions/2026-10-17-meta-record.md
deferred: off-path — #3847 adds the layout shorthand; making this path read changes the Studio's class-edit order, a behavior change of its own that needs its own tests and review
---

# The structured edit never reads a record field's class words

```text
  P3 · [no ticket] make `itemWords` in lib/core/meta-edit.mjs read, or delete the path it feeds
       why       — `itemWords` reads `readRecord(' {…} ')`, which returns null since the slice-E cut (a record
                   must open `@meta{`), so it always returns []. `classItems` therefore never keeps a
                   class-shaped field whose words survive an edit: it drops every one and rebuilds the class
                   in token order. That rebuild is what the tests and the Studio rely on (a field kept in place
                   would reorder the class: `class=scorecard dark` renamed became `class=dark scoreboard`,
                   and readers take the first class word as the component). Found and measured on the
                   @meta layout shorthand branch, which left it as it was.
       fix       — delete the dead keep-in-place branch and update the module header, or make it read and
                   keep the class order the edit asked for. Either way, docs/src/components/studio/asset-rename.test.ts
                   and test/unit/core/meta-door.test.js pin the order.
       done when — `itemWords` either returns a field's class words or is gone with the keep-in-place branch,
                   the module header says what classItems does, and the two tests above still pass.
```
