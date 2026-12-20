---
"@laticent/lattice": patch
---

Studio: **Use new name in decks** in the Library no longer loses edits made while it works. It saves each deck's Version history entry first, and during that save you could type in the open deck, or another tab could save a deck. The rename then wrote the deck's earlier text over those edits. Now it renames each deck's text as it is at that moment: your typing and the other tab's save both stay. A deck another tab deleted in the meantime stays deleted.
