---
"@laticent/feybon": patch
---

Text typed in one tab is no longer lost when a second tab edits a starter deck that was never saved.

A deck nobody has edited yet had no stored text, so the second tab took the first tab's words as its own starting
point and deleted them with its next save. Each tab now remembers the text it opened and merges against that (#4603).
