---
---

Opening a deck in the Studio now reads only the Library photos that deck uses, not every photo in the Library. An export names any photo whose bytes could not be read, instead of leaving it out without a word.

The asset map is now built from the stored rows alone (names, descriptions, sizes), so frames keep their size before any bytes arrive. `ensureAssetUrlsFor` reads the bytes of the names a render's source uses, once per photo, and keeps no failed or empty read, so the next ask reads it again; `ensureAssetUrls` still reads every visible photo for the picker and the chat, and an export still reads every photo the deck uses, in full, before it renders. The chat reads only the photos a message or the strip shows, and the attach menu's grid only while it is open (#3644).
