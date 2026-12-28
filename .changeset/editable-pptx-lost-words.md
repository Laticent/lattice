---
"@laticent/calco": patch
"@laticent/feybon": patch
---

An editable PowerPoint or LibreOffice file made in Safari on an iPhone keeps every word of its code blocks.

Safari lists an empty box first for a word that follows a line break. `readSlide` took it as the word's place and dropped the word.

The searchable text of a PDF made from pictures took a word's place in the same way, and is fixed too.
