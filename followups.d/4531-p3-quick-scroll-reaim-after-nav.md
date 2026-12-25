---
origin: 4531
priority: P3
recorded: 2026-12-24
area: website
severity: low
swimlane: engineering/decisions/2026-12-18-reader-scroll-moves-the-focus.md
deferred: off-path — a pre-existing QuickScroll re-aim defect in a different code path than #4531's reading follow, found by its checker, not reproduced
source: https://github.com/Laticent/lattice/pull/4531
---

# A jump's re-aim can override a navigation made during its flight

```text
  P3 · [no ticket] cancel QuickScroll's pending re-aim when another pane navigates this one
       why now   — PR 4531's checker found it (read from the code, NOT reproduced). QuickScroll's
                   re-aim timer (quick-scroll.tsx reveal, the 150 ms setTimeout) still fires after
                   a preview pick or key reveals the pane mid-jump: it grants intent again and
                   scrolls back to the jump's end, over the pick. It predates 4531, and 4531 does
                   not make it worse (the re-aim moves the jump's way either way).
       where     — docs/src/components/ui/quick-scroll.tsx, reveal's flight re-aim; the hub's
                   nav/pick cancel in docs/src/lib/reading-follow.ts is the signal to reuse.
       done when — a nav or pick during a flight ends the flight (no re-aim), with an e2e arm:
                   jump to bottom, press a preview key mid-flight, the pane stays on that slide.
       evidence  — the e2e arm red before, green after, under load.
       verify    — tier 1 checker.
```
