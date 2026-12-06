---
origin: 3817
priority: P2
recorded: 2026-12-06
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-05-css-architecture.md
source: https://github.com/Laticent/lattice/pull/3817
deferred: large — a source pass over 22 hand-written sheets is its own line of work and PR (HARD RULE #17); #3817 ships the export trim
---

# Shorter, clearer CSS source, judged by reading cost, not speed

```text
  P2 · [no ticket] make the engine's hand-written CSS shorter and clearer to read and change
       why now   — owner, 2026-12-06 (decision record §10 item 9): "a clean and correct is its own
                   reward". #3817 shipped the export trim; item 8's source-side shortening was never
                   delivered, because speed was the only yardstick and source changes measure no
                   faster. A clean change now ships on correctness alone.
       where     — the most repeated guards first: the three-family list (353 times in 22 sheets, 272 in
                   chart-family.styles.css), the slide prefix, long :not() exclusion lists; more sheets
                   written with nesting (the build lowers them, like base.table-reflow.css).
       done when — reading cost falls by a stated amount, as lines per component and repeated guards per
                   file, measured before and after; no guard gets weaker (the "not wide" lesson in §10).
       evidence  — tools/css-gate.mjs --shapes --palettes at 0 differences; a 4x CPU A/B with no slowdown.
       verify    — tier 1 checker.
```
