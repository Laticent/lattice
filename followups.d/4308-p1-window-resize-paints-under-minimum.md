---
origin: 4308
priority: P1
recorded: 2026-12-18
area: website
severity: low
swimlane: engineering/jank.md
deferred: off-path — #4308 is "a pane never collapses"; this frame is a library layout lag that main has too, and fixing it means seeding the panes' px minimums after hydration
source: https://github.com/Laticent/lattice/pull/4308
---

# A window resize paints a split pane under its minimum for one frame

```text
why now   — measured on #4308 (docs/e2e/divider-never-collapses.spec.ts, "a narrower window never collapses…"): with the
            editor at its 300px minimum, a window 1440 → 820 paints the editor at 177px for one frame, then 300px. The
            panes keep their old percentages until react-resizable-panels lays them out again on its own observer, a
            render later. Main shows the same frame (and then collapsed the pane, which #4308 stopped).
where     — docs/src/components/ui/use-resizable-split.ts and ui/resizable.tsx: the panes carry no CSS min-width after
            hydration (the pre-paint seeds apply the minimums only before it: playground.astro, studio.astro).
done when — no frame of a window resize shows an expanded pane under its minimum, on Chromium, Gecko and WebKit.
evidence  — the per-frame widths of a 1440 → 820 resize, before and after.
verify    — tighten the resize case in divider-never-collapses.spec.ts to "never under the minimum"; tier 1 checker.
```
