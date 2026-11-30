---
---

A deck that names a Library photo opens in the Studio without waiting for the whole Library to load: the preview reads only the photos the open slide shows, and the rest load when a slide or an export needs them.

The asset map is now built from the stored rows alone (names, descriptions, sizes), so frames keep their size before any bytes arrive. `ensureAssetUrlsFor` reads the bytes of the names a render's source uses, once per photo; `ensureAssetUrls` still reads every visible photo for the picker and the chat, and an export still reads every photo the deck uses, in full, before it renders. The chat reads only the photos a message or the strip shows, and the attach menu's grid only while it is open (#3644).
