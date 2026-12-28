---
"@laticent/feybon": patch
---

Typing in one deck from two tabs at once no longer loses words in the first moments after they open, and doubles them far less often.

Until a new deck had moved into the browser's file storage, the last tab to save replaced what the other had typed. Text
could also be deleted by the next save, or saved twice. A line typed while the browser's storage was full is no longer
doubled by the next save either (#4618).
