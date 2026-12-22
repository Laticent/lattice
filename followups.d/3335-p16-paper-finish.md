---
origin: 3335
priority: P16
recorded: 2026-11-20
area: theming
severity: low
swimlane: engineering/decisions/2026-11-20-deck-preset-study.md §8
deferred: large — a new engine capability or theme, outside this design-only PR
source: https://github.com/Laticent/lattice/pull/3335
---

# N5: a paper finish

why now   — D7: a paper finish that reads at thumbnail size and stays off the words, reviving Atelier and Letterpress.
where     — lib/finishes/paper/ as a generator recipe, using the extended `clear` keep-out on `finish:` (WP-clear).
done when — `finish: paper` renders in light and dark; an Atelier or Letterpress theme built on it scores 8.5 or higher with both judges.
