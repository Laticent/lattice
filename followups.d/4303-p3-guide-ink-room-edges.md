---
origin: 4303
priority: P3
recorded: 2026-12-18
area: engine
severity: low
deferred: large — each needs its own probe slide and a render to show whether it reaches the glyphs (none was seen), and the snapshot one shares the resting point's design across every surface
swimlane: engineering/decisions/2026-12-18-guide-proportional-marks.md
source: https://github.com/Laticent/lattice/pull/4303
---

# Four edges of the Guide's ink room

```text
  P3 · [no ticket] measure, then fix or rule out, four edges of the ink room
       why now   — found by the independent code checker on PR 4303:
                   1. One tight side sets both sides of its axis (sideOutsets takes the min, so
                      the mark stays centered). A side with 1px of room takes the outset to 0,
                      and the border sits on its words' line box. Leading should keep it off the
                      glyphs; nobody has looked.
                   2. `grow` and `room` are snapshots from decision time, in root px. A resize or
                      refit during one cue rescales the live target but not them. `rest` has the
                      same pattern.
                   3. roomAround treats any word that overlaps the box as the target's own, so a
                      word of another item that overlaps the edge (tight or negative leading)
                      sets no limit.
                   4. A tap on a bullet's dot ripples out over the dot's own words, as on main
                      (31x31 at 1440, crossing "Churn fell in the mid-market"). The "no edge
                      crosses a word" guard has no bullet tap in its fixture. A pill around the
                      dot, clamped to its room, would hold the rule, but it changes exported
                      output, so it needs the owner's sign-off on renders first.
       where     — docs/src/lib/vetrina/stage.ts sideOutsets; docs/src/components/studio/
                   present-guide.ts roomAround, restFor, guideCueFor / sceneCue
       done when — each is shown on a rendered slide (npm run look) and fixed, or shown not to
                   reach the glyphs, with a test for any fix.
```
