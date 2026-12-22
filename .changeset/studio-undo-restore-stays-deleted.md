---
"@laticent/lattice": patch
---

Studio: a deck you delete no longer reappears in the deck switcher while its Undo is open. Before, if the Studio re-read
your decks in that window (another restore from Deleted, or a different deck that sync brought in), the deleted deck came
back in the switcher and stayed until the next reload. Pressing Undo on a restore hit the same race now and then. Once
the delete finished, that ghost opened with starter text instead of the deck, and typing into it brought the deck back
for good on the next reload, holding only what was typed there.
