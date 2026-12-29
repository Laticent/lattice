---
"@laticent/feybon": patch
---

In a live session on a computer that can't keep up, letters no longer disappear from everyone's deck.

One failed redraw used to cut a person's Source editor off from the session, and their older text could then delete what the others had typed. The redraw is now tried again. If an editor is cut off anyway, it starts again from the shared text with the caret in the same place, and typing the session didn't get is kept as a deck of its own. When the browser's storage is full, a notice offers to copy that text instead.
