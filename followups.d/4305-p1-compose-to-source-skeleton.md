---
origin: 4305
priority: P1
recorded: 2026-12-18
area: website
severity: medium
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent; the desk starts these on 12-19
source: https://github.com/Laticent/lattice/pull/4305
---

# The first Compose to Source switch shows a skeleton for 207-507 ms

```text
why now   — the 〰️ Jank Desk audit (session_015KSkL3kvyoVYVyrsXcC3gF, .scratch/jank/ in that session) measured the first
            Compose→Source switch: the pane shows a loading skeleton for 207–507 ms (CLS 0.15) while the lazy
            CodeMirror chunk loads. Every later switch is instant, so the first one is the one people see.
where     — the Source editor's lazy import in StudioShell / Editor.tsx (the CodeMirror chunk).
done when — the chunk is warm before the first switch: prefetched on idle, or on hover or focus of the Source
            button; the first switch paints the editor with no skeleton frame.
evidence  — a frame strip of the first switch before and after, and the CLS of that switch.
verify    — an e2e that samples every frame of the first switch and finds no skeleton frame; tier 1 checker.
```
