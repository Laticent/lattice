---
origin: 3581
priority: P2
recorded: 2026-12-19
area: engine
deferred: off-path — the Storage Desk kept slice 10a to one PR and deferred human-readable names to a follow-up tied to §6.1 (2026-12-19)
severity: medium
swimlane: engineering/decisions/2026-11-22-local-first-drive-storage.md
source: engineering/decisions/2026-12-19-vault-slice-10a-as-built.md
---

# Desktop deck files carry ids, not their titles

```text
  P2 · [no ticket] name each deck file after its title in the desktop Lattice folder
       why now   — slice 10a (the desktop folder) keeps deck-vault's `Decks/<id>.md`, so a person
                   browsing ~/Documents/Lattice sees ids such as `welcome.md`, not "Q3 board review.md".
                   §6.1 of the storage design makes a file's name what a person reads, and a rename a
                   move; the desk deferred it to keep 10a to one PR (Storage Desk, 2026-12-19).
       shape     — an index-only move per deck (title → safe file name, collision suffix), kept in
                   step on rename; deck-vault resolves a deck by id through the index, never the name.
       done when — a deck titled "Q3 board review" is `Decks/Q3 board review.md` in the desktop folder, and a
                   rename in the Studio renames the file without a new deck id.
       evidence  — the Xvfb run in the slice 10a PR: `Decks/welcome.md`, `Decks/dropped-in.md`.
```
