---
origin: 3855
priority: P3
recorded: 2026-12-06
area: website
severity: low
swimlane: engineering/decisions/2026-11-06-flaky-tests.md §What a flaky test is (F4)
deferred: off-path — the limits are product budgets in the draw host; #3855 fixes the bake's server and touches no product code
source: home-bake flake fix #3855, raise round 1 (2026-12-06)
---

# The home bake still fails when a draw frame takes over 30 s to open

why now   — The page's draw host gives a frame `OPEN_MS = 30_000` to open and `DRAW_MS = 15_000` per drawing, and a figure
            that misses either stays on its error; it is not drawn again. The bake waits for every figure to settle
            `rendered`, so on a runner slow enough to miss the 30 s, it fails with `close-0: mermaid error`, on the old code
            and on #3855's alike. Measured: holding `frames/mermaid/` 40 s in one capture fails both; 20 s passes on #3855.
            It has not been seen on CI, and #3855 makes the failure name its cause, but it is a known way the bake goes red.
where     — `docs/src/lib/code-packages/draw-host.ts` `OPEN_MS`, `DRAW_MS`; `docs/src/lib/preview-draw-host-impl.ts` `draw`
            (only a `drawUnavailable` failure hands the kind back to the page); `docs/scripts/bake-home-slides.mjs` `pending`.
done when — Either a figure whose draw frame missed its budget is drawn again (by the frame once it opens, or by the page's
            own copy), so a slow open costs time and not the slide; or the budgets are sized for the slowest runner (F4)
            with the measurement that sized them. Reader-facing either way, so the owner picks.
evidence  — `grep -n "OPEN_MS\|DRAW_MS" docs/src/lib/code-packages/draw-host.ts`; the 40 s hold above.
verify    — The bake with `frames/mermaid/` held 40 s in one capture: green, and the kept slide matches live pixel for pixel.
