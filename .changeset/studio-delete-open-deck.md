---
---

Deleting the deck you have open now opens the next deck with its own text. Before, the editor kept the deleted deck's text under the next deck's name, and the first keystroke saved it over that deck.

`StudioShell` `finishRemoveDeck`: the switch to the next deck showed its text only after a check of `deckIdRef`, which moves when the switch commits, so the check always failed in the same batch and the next deck's text never loaded. It now loads at once; the check stays on the path that waits for the vault. Regression test: `docs/e2e/decks.spec.ts`, "deleting the open deck opens the next deck with its own text, and saves nothing over it" (fails on main).
