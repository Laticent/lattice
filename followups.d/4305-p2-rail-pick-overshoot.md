---
origin: 4305
priority: P2
recorded: 2026-12-18
area: website
severity: medium
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent; the desk starts these on 12-19
source: https://github.com/Laticent/lattice/pull/4305
---

# A slide rail pick overshoots, then glides back

```text
why now   — the 〰️ Jank Desk audit (session_015KSkL3kvyoVYVyrsXcC3gF, .scratch/jank/) measured it: a Compose pick of
            slide 10 moved the rail's scrollLeft 0→581, then 574/569/567 over 70 ms; in Source 644→62→69…76. The
            rail centers before the pill's ⋯ segment is in layout, then centers again.
where     — docs/src/components/studio/SlideRail.tsx:112-127 `center()`.
done when — the rail centers once, after the ⋯ segment is in layout (or the pill's focus uses `preventScroll`), and
            scrollLeft takes one value per pick.
evidence  — the scrollLeft trace of a pick before and after.
verify    — an e2e that records scrollLeft on every frame of a pick and allows one move; tier 1 checker.
```
