---
origin: 4566
priority: P2
recorded: 2026-12-26
area: website
severity: medium
deferred: off-path — #4566 fixes release docs; the vault and the deck menu are another lane's code
swimlane: engineering/decisions/2026-11-22-local-first-drive-storage.md
source: https://github.com/Laticent/feybon/pull/4566
---

# A deck copied by hand into Decks/ is adopted by the desktop vault but never listed

```text
  P2 · [no ticket] list a hand-copied Decks/*.md in the desktop deck menu
       why now   — found on the warm harness for #4566 (windows-2025, harness #5): with
                   board-update.md copied into Documents\Feybon\Decks\ and the app relaunched,
                   the app's vault-index-*.json lists "Decks/board-update.md", yet the deck
                   switcher shows only the four sample decks. A deck the Studio imports itself
                   lands as Decks/deck-<id>.md and is listed. Slice 10a's as-built note
                   (2026-12-19-vault-slice-10a-as-built.md §Proof) says a dropped file
                   "appeared in the deck menu" on Linux. Not tried on macOS with the file in
                   Decks/. Read from the run, NOT root-caused.
       where     — docs/src/lib/vault/desktop.ts reconcile; deck-vault.ts (how an outside file
                   becomes a deck); the deck switcher's list source in StudioShell.tsx.
       done when — a .md copied into Decks/ while the app is closed shows in the deck menu
                   after launch, on Windows and macOS, with a test that fails without the fix.
       evidence  — #4566 harness #5 output and its screenshot (PR body, Platform evidence).
       verify    — the warm harness on windows-2025: copy, relaunch, open the switcher.
```
