---
"@laticent/feybon": patch
---

Typing from two open tabs in a deck already in the browser's file storage loses or doubles words far less often in the first moments after they open.

Text from the other tab could be deleted by the next save, or saved twice. A line typed while the browser's storage was full
is doubled less often by the next save, and is kept when you switch decks and reload (#4618). This is on where the Studio can tell it runs on a computer:
phones, tablets and Linux or ChromeOS touch screens save as before.
