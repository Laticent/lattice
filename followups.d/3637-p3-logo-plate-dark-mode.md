---
origin: 3637
priority: P3
recorded: 2026-11-30
area: engine
severity: low
deferred: off-path — a pre-existing token choice; #3637 is a rename that must move no export pixels
swimlane: engineering/decisions/2026-08-04-finish-stacking-displaces-frame-chrome.md
source: https://github.com/Laticent/lattice/pull/3637
---

# The logo plate disappears in dark mode, so a dark-stroked mark has nothing to stand on.

```text
  P3 · [no ticket] The logo plate disappears in dark mode.
       why now   — found rendering #3637's demo deck in dark: on examples/logo-finish.md slide 8
                   (`logo-brand logo-plate`, theme indaco) the plate is invisible and the lattice
                   mark's dark strokes vanish into the canvas; only its colored dots show. Main renders
                   the same pixels, so it predates #3637.
       where     — lib/base/base.modifiers.css `section.logo-plate img.deck-logo`: the plate is
                   color-mix(var(--bg-alt) 70%, transparent), and in a dark palette --bg-alt sits
                   next to the canvas, so the plate has almost no contrast with it.
       done when — the plate reads as a plate in both modes on every shipped theme (a token with
                   contrast against the canvas, or a mode-aware mix), with the mark's strokes visible.
       evidence  — light and dark renders of examples/logo-finish.md slide 8 across the themes,
                   before and after; tools/pixel-check.js on the plate.
       verify    — test/integration/invariants/logo-plate.test.js extended to dark mode.
```
