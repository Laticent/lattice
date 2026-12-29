---
"@laticent/feybon": patch
---

In a live session on a computer that can't keep up, letters no longer disappear from everyone's deck.

One failed redraw used to cut a person's Source editor off from the session, and their older text could then delete what the others had typed. The redraw is now tried again. If an editor is cut off anyway, it starts again with the caret in the same place, and what was typed meanwhile still goes into the deck. Typing that has no place left there, because someone deleted the words around it, is kept as a deck of its own. If that can't be saved, a notice offers to copy the text.
