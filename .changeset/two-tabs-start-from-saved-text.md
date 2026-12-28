---
"@laticent/feybon": patch
---

Typing in one deck from two open tabs loses or doubles words far less often in the first moments after they open.

Until a new deck had moved into the browser's file storage, the last tab to save replaced what the other had typed. That
text is now added back once the deck has moved, as long as its tab is still open. Text could also be deleted by the next
save, or saved twice. A line typed while the browser's storage was full is no longer doubled by the next save (#4618).
