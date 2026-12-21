---
"@laticent/lattice": patch
---

Studio: a deck you delete stays deleted while its Undo is open. Before, if the Studio re-read your decks in that window
(another restore from Deleted, or a deck that sync brought in), the deleted deck came back in the deck switcher, and it
stayed there until the next reload. Pressing Undo on a restore hit the same race now and then.
