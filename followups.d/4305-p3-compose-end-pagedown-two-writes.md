---
origin: 4305
priority: P3
recorded: 2026-12-18
area: website
severity: low
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent; the desk starts these on 12-19
source: https://github.com/Laticent/lattice/pull/4305
---

# Compose Ctrl+End and PageDown each show one frame at the wrong place

```text
why now   — the 〰️ Jank Desk audit (session_015KSkL3kvyoVYVyrsXcC3gF, .scratch/jank/) measured two scroll writes per
            key: Ctrl+End on a tall deck shows one frame 907 px short (scrollTop 1229→6549→7456), and PageDown
            overshoots 5 px for one frame (1565→1560).
where     — Compose's key handling for Ctrl+End and PageDown (ComposeView.tsx, revealTail and the paging path).
done when — each key computes its final framing before its first write: one scrollTop value per key press.
evidence  — the scrollTop trace of each key before and after.
verify    — an e2e that samples every frame of each key and finds one value; tier 1 checker.
```
