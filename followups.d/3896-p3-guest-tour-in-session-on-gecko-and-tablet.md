---
origin: 3896
priority: P3
recorded: 2026-12-08
area: website
severity: low
swimlane: engineering/gotchas/studio-playground.md
source: https://github.com/Laticent/lattice/pull/3896
deferred: off-path — pre-existing on main (a merge-base build stalls the same way); the stall is in the tour runtime on Gecko and the tablet's tour entry point, not the live text path #3896 fixes
---

# A guest's own tour in a live session: stalls on Gecko, and hard to reach on the tablet

```text
  P3 · [no ticket] make a guest's tour in a session reach its practice deck on Gecko and the tablet
       why now   — #3896 added a browser test of a guest's practice run (filo-live.spec.ts, "a guest's
                   practice run in a live session"). It runs on desktop only, because two engines could
                   not reach the practice run (seen 2026-12-08, NOT root-caused).
                   Both are PRE-EXISTING: a build of this PR's merge base (aacef915, main without
                   #3896) shows the same two on the same test:
                     - Gecko: the guest's `first-look` tour showed its first line ("The Studio builds
                       boardroom slides from plain text. Watch.") and never reached the new-deck step
                       (150 s at the head, 60 s at the merge base). On desktop the same tour reached it
                       in about 14 s.
                     - webkit-tablet: the Show me button (`button[data-demo="show-me"]`) is in the
                       DOM but not visible, so the test could not open the tour menu.
                   The Gecko stall may also be what a real Firefox guest sees when they press a tour.
       where     — use-studio-demo.ts and tours/tour-kit.ts `newDeck` (its first step opens the deck menu,
                   which a session keeps shut); the tablet's tour entry point in StudioShell.tsx.
       done when — the practice-run test is tagged @gecko and @webkit-tablet and passes on both, or a
                   note says why a guest's tour cannot run on that surface.
```
