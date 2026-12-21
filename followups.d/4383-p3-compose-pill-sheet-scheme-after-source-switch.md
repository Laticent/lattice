---
origin: 4383
priority: P3
recorded: 2026-12-20
area: website
severity: low
swimlane: docs/src/lib/compose/pill-sheet.ts
deferred: off-path — pre-existing in the pill sheet, which every Compose pill uses; found by #4383's checker and not caused by it
source: https://github.com/Laticent/lattice/pull/4383
---

# Compose's pills stay light after a deck turns dark from Source

```text
  P3 · a `palette: ardesia` deck edited to `palette: ardesia-dark` in Source keeps light pills in Compose
       why now   — #4383's checker, 2026-12-20 (door probe `themeDark`, 390 phone, preview hidden): after
                   the edit, then Compose, then showing the preview, the slide draws the dark pair
                   (rgb 157,106,60) and Compose's pills still resolve the light one (rgb 138,86,0). A
                   deck opened already dark is right in Compose. Every pill color is a `light-dark()`
                   pair resolved in the pill sheet's color scheme, so the sheet did not take the frame's
                   new scheme.
       where     — pill-sheet.ts `syncPillSheet` (`deckScheme`, the sheet key) and when ComposeView asks
                   it to sync after an in-place frame swap.
       done when — a light-to-dark or dark-to-light switch made in Source shows in Compose's pills
                   once the preview has drawn it, with no reload.
       evidence  — an e2e on mobile: switch the theme to its `-dark` form in Source, show the preview,
                   and compare Compose's pill fill with the slide's; red on main first.
       verify    — tier 1 checker.
```
