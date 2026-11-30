---
origin: 3670
priority: P3
recorded: 2026-11-30
area: engine
severity: low
deferred: off-path — pre-existing for Noto Color Emoji; #3670's checker found it while reviewing the fallback
swimlane: lib/plugins/mermaid/mermaid.draw-shim.mjs
source: https://github.com/Laticent/lattice/pull/3670
---

# The Studio's Mermaid draw frame drops `unicode-range` and `size-adjust`

why now   — `fontAsks` copies faces into the draw frame without their `unicode-range` or `size-adjust`, so the
            sliced families (Noto Color Emoji, Lattice Symbols) shadow each other and only the last slice declared
            draws there; a label can measure differently from the slide. Code read, not reproduced.
where     — `lib/plugins/mermaid/mermaid.draw-shim.mjs` (`fontAsks`, about lines 36-57).
done when — the frame declares each slice with its range and adjust, and a Studio test measures a label holding
            `→` and an emoji the same in the frame and on the slide.
evidence  — the test, red before and green after.
verify    — the Studio e2e or a unit test over `fontAsks`' output.
