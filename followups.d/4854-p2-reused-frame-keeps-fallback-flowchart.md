---
origin: 4854
priority: P2
recorded: 2026-12-31
area: website
severity: low
deferred: off-path — the runtime of the frame fetches the layout script itself there; `main` saves the same picture
swimlane: engineering/jank.md
source: https://github.com/Laticent/feybon/pull/4854
---

# A flowchart given to a frame that showed a plain slide can be saved in its fallback layout

why now   — the map keeps the picture, so a slide can show badly routed lines in the map until it is edited.
where     — the frame's runtime fetches the layout script after the page is complete, so `slotShows` and `stillToCome`
            (`docs/src/components/studio/pool-capture.ts`) see nothing left to wait for.
done when — with that script delayed 4 s, no still is taken before the flowchart has its real layout.
evidence  — the checker of #4854, script delayed 4 s, Chromium and WebKit: the same picture on `main` and with the fix.
verify    — a test like "a poster waits for the flowchart's layout" that starts from a plain slide.
