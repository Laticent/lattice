---
origin: 4412
priority: P3
recorded: 2026-12-20
area: engine
severity: low
swimlane: engineering/decisions/2026-08-10-preview-pinch-zoom.md
deferred: blocked — the comment rides in the exported player bytes, so editing it needs the owner's export sign-off
source: https://github.com/Laticent/lattice/pull/4412
---

# Correct one stale sentence about Present in the exported player's swipe comment

```text
  P3 · [no ticket] player-core.mjs says Present "reads targetTouches"
       why now   — PR 4412 changed Present to count every contact on its gesture layer and its
                   slide card. The comment near lib/export/player-core.mjs:2966 still says
                   Present "reads targetTouches and so ignores a contact on its own rail or
                   arrows". The second half is still true (the rail and arrows are neither the
                   layer nor the card); the first half is not.
       fix       — reword to "counts the contacts on its gesture layer and slide card, and so
                   ignores a contact on its own rail or arrows".
       done when — `grep -n "reads targetTouches" lib/export/player-core.mjs` prints nothing.
       when      — fold into the next change that already moves exported bytes and carries
                   the export sign-off.
```
