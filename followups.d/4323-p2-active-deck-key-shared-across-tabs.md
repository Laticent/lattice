---
origin: 4323
priority: P2
recorded: 2026-12-18
area: website
severity: medium
swimlane: engineering/decisions/2026-07-18-compose-prosemirror.md
deferred: off-path — the vault's idea of the open deck, not the rename this PR fixes; needs its own three-tab arm
source: https://github.com/Laticent/lattice/pull/4323
---

# A deck switch in one tab stops another tab's open deck from taking edits live

```text
  P2 · the vault decides "the open deck" from a key every tab shares
       why now   — found while writing #4323's two-tab race test (read from the code, NOT
                   reproduced). `heardDeck` (deck-shelf-io.ts) asks `loadActiveDeck()` whether
                   the deck it just heard is the open one. That reads `lattice-studio-active`
                   from localStorage, which every tab shares and the LAST tab to switch decks
                   writes. Tab A has deck O open; tab C switches to deck S; tab B edits O. Tab
                   A's shelf now treats O as not open: it keeps no merge base and does not call
                   the merged listeners, so A's editor does not take B's edit live (it would on
                   the next save or open). The shell's own guard (`deckId !== s.deckId()` in
                   deck-shelf-shell.ts) stops the reverse case from applying a wrong deck.
       where     — deck-shelf-io.ts `heardDeck`; studio-store.ts `loadActiveDeck`.
       done when — "open" is this tab's own deck (from the shell, not the shared key), with a
                   three-tab e2e arm: A on O, C switches to S, B edits O, A shows it live.
       evidence  — that e2e, red before and green after.
       verify    — tier 1 checker (storage path).
```
