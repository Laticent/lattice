---
origin: 4457
priority: P3
recorded: 2026-12-21
area: website
severity: low
deferred: off-path — the owner's pick "1A + 2A" names decks; the Library stages photos in its own store (library-staged-delete.ts), its own change
swimlane: docs/src/content/docs/pentimento.md
source: https://github.com/Laticent/lattice/pull/4457
---

# List the Library's staged deletes in Deleted at once, as decks now are

```text
  P3 · [no ticket] a photo deleted in the Library shows in Deleted only once its Undo window ends
       why now   — #4457 lists a deck in Deleted the moment it is deleted (Pentimento §5: the list takes a
                   delete back "if you only notice later"). The Library stages its own deletes in
                   `lattice-library-staged-deletes` (library-staged-delete.ts), and a photo reaches the
                   Trash, so Deleted, only when that window ends. Themes and components have no Trash.
       done when — a photo deleted in the Library is a Deleted row at once, with Restore and Delete now,
                   the same way trash-list.ts lists a staged deck.
```
