---
origin: 4083
priority: P2
recorded: 2026-12-12
area: theming
severity: medium
deferred: off-path — the a11y palettes got a dark side in the player, PDF and per-slide dark (PR 4083); the docs site and the Studio preview each have their own dark-mode wiring, and moving them is a visible change on two surfaces that needs the owner's say
swimlane: engineering/decisions/2026-12-12-a11y-dark-side.md
source: https://github.com/Laticent/lattice/pull/4083
---

# The docs site and the Studio preview still show a11y palettes light in dark mode

why now   — Since PR 4083 the four a11y palettes have a real dark side, and the player's toggle, the PDF and a
            per-slide `_class: dark` all use it. Two surfaces do not: the docs portal resolves a11y tokens from
            the LIGHT `--bg` in both modes (`tools/build-docs-portal.js` `isModeInvariant`), and the Studio's
            preview swaps to a `-dark` palette file in dark mode, which the a11y palettes do not ship.
where     — tools/build-docs-portal.js (isModeInvariant, resolvePalettes); the Studio's dark preview path
            (docs/src/playground/deck-preview.js, single-slide-render.ts) and a possible `a11y-*-dark` wrapper per
            palette (`npm run new:theme` stamps the 3-line form).
done when — on the site and in the Studio, an a11y palette in dark mode renders its dark side, or the owner
            decides these two surfaces stay light and the comment says so.
evidence  — site screenshots at 1440, 820 and 390 px in both modes, and a Studio preview of examples/a11y-dark-side.md
            in dark.
verify    — open the palette picker on the docs site in dark mode, pick a11y-deuteranopia, and look at a chart page.
