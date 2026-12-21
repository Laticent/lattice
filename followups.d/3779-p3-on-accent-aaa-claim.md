---
origin: 3779
priority: P3
recorded: 2026-12-04
area: docs
severity: low
deferred: off-path — a canonical design doc and a palette, outside the kit; changing either is the owner's call
swimlane: engineering/decisions/2026-12-02-design-kit.md
source: https://github.com/Laticent/lattice/pull/3779
---

# design/theming.md says each palette tunes --on-accent for AAA; indaco measures AA

```text
  P3 · [no ticket] make theming.md's on-accent claim match the palettes, or retune them
       why now   — The design-kit review on #3779 measured indaco: --on-accent on --accent is
                   5.47:1 light (#FFFFFF on #006FA8) and 6.10:1 dark (#003D66 on #82C8E5). Both
                   clear AA (4.5:1) and miss AAA (7:1). design/theming.md §Containers says "each
                   theme tunes it for AAA contrast against its --accent in both modes", and says
                   --on-accent-soft "reads AAA on the pale tint"; indaco's own comment puts that
                   pair at 5.02:1. indaco's comment also puts white on #006FA8 at 5.83:1, but WCAG's
                   formula gives 5.47:1. lib/palette/contract.js gates AA, so nothing is broken; the
                   doc overstates. The kit (#3779) now states 4.5:1 and no longer repeats the claim.
       where     — design/theming.md lines 110 and 121; palettes/indaco/indaco.css lines 113-115
       done when — theming.md states the floor the contract gates (AA) and, if AAA is the aim,
                   says which palettes reach it, measured across all of them; indaco's comment
                   carries the WCAG ratio.
       why not now — changing a canonical doc's meaning is the owner's call (CLAUDE.md SECOND
                   FILTER); retuning a palette changes exported bytes and needs a sign-off render.
```
