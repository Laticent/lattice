---
"@laticent/lattice": patch
---

A deck's name now follows one rule everywhere: the front matter's `title:`, else slide 1's title (any heading level, a setext heading, or its record's `title`), as plain text. The Studio's shelf, trash, backups and Rename, and the playground's galleries list, all read it from `lib/core/deck-title.mjs` `deckTitle`. Before, the Studio took the first `#` to `###` heading anywhere in the deck with its markup kept, and the galleries list took the first `#` line only. Rename now keeps a setext heading's underline and can rewrite a title kept in slide 1's record. A deck whose name the Studio stored keeps it.
