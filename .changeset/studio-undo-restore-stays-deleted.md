---
"@laticent/lattice": patch
---

Studio: a deck you delete no longer reappears in the deck switcher while its Undo is open. Before, if the Studio re-read
your decks in that window (another restore from Deleted, or a different deck that sync brought in), the deleted deck came
back in the switcher and stayed until the next reload. Pressing Undo on a restore hit the same race now and then. Opening
that ghost showed starter text, not the deck, and anything typed there was saved to a file no deck list showed, so it was
lost after a reload.
