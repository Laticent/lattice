---
origin: 4368
priority: P3
recorded: 2026-12-19
area: engine
severity: low
deferred: off-path — older than #4368 and reached through the journey task's scene or gesture unit (sceneCue), not the declared-handle path #4368 fixes; changing it moves exported marks, so it needs renders and the owner's sign-off
swimlane: engineering/decisions/2026-12-18-guide-proportional-marks.md
source: https://github.com/Laticent/lattice/pull/4368
---

# The Guide's tap and ring on a journey task wrap the whole task card

```text
  P3 · [no ticket] decide whether a journey task's mark names its label or its card
       why now   — found by the checker grading PR 4368, measured in Present at 1440x900
                   on main and on the PR head alike: a task's tap and ring are 243x90
                   around a 207x15 label chip, enclosing the actor dots and touching
                   the stage bar above ("Onboard"). The card already has its own
                   boundary, the redundant-boundary shape #2251 removed for a
                   team-profile card. It may be intended (the task card is the unit).
       where     — docs/src/components/studio/present-guide.ts sceneCue / paintedBox;
                   the journey `task` unit in its manifest (guideUnits).
       done when — a render of a journey slide shows the task's mark on its label, or
                   the owner confirms the card is the intended unit; a test pins it.
```
