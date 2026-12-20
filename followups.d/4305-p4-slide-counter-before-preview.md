---
origin: 4305
priority: P4
recorded: 2026-12-18
area: website
severity: low
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent; the desk starts these on 12-19
source: https://github.com/Laticent/lattice/pull/4305
---

# The slide counter changes a frame or two before the preview slide

```text
why now   — the 〰️ Jank Desk audit (session_015KSkL3kvyoVYVyrsXcC3gF, .scratch/jank/) measured the "Slide N/14"
            counter changing 16–34 ms (1–2 frames) before the preview shows slide N.
where     — the preview header's counter and the FocusedPreview slide swap (FocusedPreview.tsx, StudioShell).
done when — the counter and the slide change on the same paint: the preview's.
evidence  — a frame strip of a slide step before and after, showing the counter and the slide together.
verify    — an e2e that samples every frame of a step and finds no frame where they disagree; tier 1 checker.
```
