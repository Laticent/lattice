---
"@laticent/feybon": patch
---

The Studio now starts by itself when you open it in the seconds after an update, instead of staying on its placeholders.

For some seconds after an update, the site can serve the new page while one of its files is not there yet. The page now asks for its missing files for up to a minute, then loads itself once more when they have all arrived.
