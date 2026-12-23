---
origin: 4482
priority: P3
recorded: 2026-12-22
area: website
severity: low
deferred: blocked — the save path has no pane rule (it loads lazily in the shell), and carrying it costs Studio eager bytes the route is already past its ceiling for (#4482 waits on #4403's +2 KB)
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md
source: https://github.com/Laticent/lattice/pull/4482
---

# A panes deck's saved count can differ from its chip

```text
  P3 · [no ticket] store a panes deck's count with the pane rule, as the chip counts it
       why now   — #4482 dropped the hedge, so the switcher's row for a closed panes deck reads an exact number.
                   The chip counts with the pane rule (page-runs.tsx `shownPages`, `pieces`); the save
                   (use-local-save.ts) and `deckMetaFor`'s first count (studio-store `slideCount`) call
                   `deckPages` with no `pieces`, so a split pane slide counts as one page there. The open
                   deck's row is the chip and is right; the row after you leave the deck can read lower.
                   A slide the preview drew split corrects both, so the gap is a split pane slide the
                   preview has not shown since its last edit. Predates #4482 (the stored count of #4456).
       where     — docs/src/components/studio/use-local-save.ts (the save's `deckPages`), studio-store.ts
                   `slideCount`; the rule is ./pane-pages `paneRule`, loaded on demand.
       done when — a closed panes deck's row reads the count its chip read, before and after a reload.
       evidence  — a unit test on a panes deck (page-runs.test.ts's DECK: 5 with the rule, 4 without) and
                   a decks.spec row.
```
