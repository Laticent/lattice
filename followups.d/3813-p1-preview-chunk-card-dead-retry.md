---
origin: 3813
priority: P1
recorded: 2026-12-05
area: website
severity: low
swimlane: engineering/decisions/2026-09-15-playground-asset-retention.md
source: https://github.com/Laticent/lattice/pull/3813
deferred: off-path — older than #3813, which swaps a stale Studio tab instead; the remaining case (a current tab on a bad link, and hosts that are not reload-safe) needs new card copy for each host, not this fix
---

# A preview's "couldn't load part of the app" card offers a Retry that cannot work

```text
  P3 · [no ticket] give a chart-kernel load failure the button that can recover it
       why now   — the card reads "This preview couldn't render — Lattice couldn't load part of
                   the app. Reload to continue." but its button is Retry. A failed chart-kernel
                   import is cached for the page's lifetime (the module map, and ensure-charts.ts
                   keeps the rejected promise), so Retry renders the same failure again. On the
                   Studio's deck preview a stale tab now swaps by itself, so this is left for a
                   current tab on a bad link, and for hosts that are not reload-safe (the theme
                   editor, the component lab). Older than the stale-tab fix; read from the code.
       where     — DeckPreview.tsx, the `failed` card's button (`reloadNeeded && reloadSafe`), for a
                   render whose status has `chunkLoad: true`.
       done when — a chunk-load failure on a reload-safe host offers Reload, and on any other host
                   the card says to save first, as the engine-load card does.
       evidence  — DeckPreview.test.tsx arm with `chunkLoad: true`, before and after.
       verify    — tier 1 checker.
```
