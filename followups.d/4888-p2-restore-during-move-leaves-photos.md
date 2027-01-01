---
origin: 4888
priority: P2
recorded: 2027-01-01
area: website
severity: medium
swimlane: engineering/decisions/2026-12-22-studio-first-render-by-deck-size.md
deferred: off-path — older than #4888, nothing is lost (each photo keeps its own Restore in Deleted), and the order of photo and deck moves needs its own change
source: https://github.com/Laticent/feybon/pull/4888
---

# A deck restored at the moment it moves to the Trash can leave its photos in Deleted

why now   — `purgeStagedDeck` starts `deleteDeckMedia` and does not wait for it. A Restore pressed in that moment brings the
            deck back first, and its photos reach the Trash after it. The deck then shows gaps where its photos were.
where     — `docs/src/components/studio/StudioShell.tsx` `purgeStagedDeck`; `trash-list.ts` `restoreDeckItem`, which brings
            back only the photos already in the Trash.
done when — a deck restored during its move comes back with every photo it owns, in every open tab.
evidence  — the checker on #4888: 8 of 8 store-level runs, on `main` and on the branch. Cause read from the code, not proved.
verify    — a browser test that holds the photo's move, presses Restore, then lets it go; tier 1 checker.
