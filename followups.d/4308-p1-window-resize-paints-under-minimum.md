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

# A window resize paints the split off its layout until the resize settles

```text
why now   — measured on #4308 (docs/e2e/divider-never-collapses.spec.ts, "a narrower window never collapses…"): with the
            editor at its 300px minimum, a window 1440 → 820 paints the editor at 177px for one frame, then 300px. The
            panes keep their old percentages until react-resizable-panels lays them out again on its own observer, a
            render later. Main shows the same frame (and then collapsed the pane, which #4308 stopped).
where     — docs/src/components/ui/use-resizable-split.ts and ui/resizable.tsx: the panes carry no CSS min-width after
            hydration (the pre-paint seeds apply the minimums only before it: playground.astro, studio.astro).
            Second, wider: back at the first width the split is the person's again only after the resize sync's 150 ms
            debounce (SPLIT_RESIZE_SETTLED): 1440 → 820 → 1440 shows the editor at 508px (the clamped share scaled up)
            for ~150 ms, then 300. Main has the same.
done when — no frame of a window resize shows an expanded pane under its minimum or off the person's saved layout,
            on Chromium, Gecko and WebKit.
evidence  — the per-frame widths of a 1440 → 820 resize, before and after.
verify    — tighten the resize case in divider-never-collapses.spec.ts to "never under the minimum"; tier 1 checker.
```
