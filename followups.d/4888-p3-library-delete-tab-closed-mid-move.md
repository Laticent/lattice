---
origin: 4888
priority: P3
recorded: 2027-01-01
area: website
severity: low
swimlane: engineering/decisions/2026-12-22-studio-first-render-by-deck-size.md
deferred: off-path — the Library's deletes are another path than a deck's; a refused one already says so and shows the item again
source: https://github.com/Laticent/feybon/pull/4888
---

# A Library item can come back if the tab closes while its delete moves to the Trash

why now   — a deck's delete is now remembered until its file is in the Trash. A Library item's is not: a tab closed in the
            short moment of the move can leave the item in the Library. Read from the code, not reproduced.
where     — `docs/src/components/studio/media-store.ts` `deleteMedia`, and the Library's Undo window that calls it.
done when — a Library delete whose tab closes mid-move is finished by the next visit, or is shown to lose nothing.
evidence  — the same browser test as the deck's closed-tab case in `docs/e2e/studio-deleted.spec.ts`, for a photo.
verify    — tier 1 checker.
