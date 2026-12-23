---
origin: 4405
priority: P4
recorded: 2026-12-20
source: https://github.com/Laticent/lattice/pull/4405
area: engine
severity: low
swimlane: engineering/decisions/2026-08-09-color-theme-ownership.md
deferred: blocked — a palette-blind `mark` changes exported bytes, so it stops for the owner's dark and light render sign-off (CLAUDE.md, Quality bar)
---

# A raw `<mark>` on a slide draws the browser's yellow, not a palette color

why now   — #4405 teaches `<mark>` in titles (the Studio draws it with `bg-primary/15`), and its demo deck shows the
            slide itself drawing `<mark>` in the user agent's default yellow and black, on every palette and in dark
            mode (examples/title-runs.md slide 7). Every other color on a slide is a `var(--token)`.
where     — the engine's base CSS (lib/base/), a `mark` rule on a token such as an accent tint; the player and the
            Studio preview read the same sheet.
done when — `<mark>` on a slide draws a palette color in light and dark on every palette, and the owner signed off the
            demo deck's renders.
evidence  — `npm run look -- examples/title-runs.md` in both modes, before and after; the css gate at 0 diffs elsewhere.
verify    — tier 2: render the demo deck in two palettes, light and dark.
