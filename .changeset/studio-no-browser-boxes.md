---
"@laticent/lattice": patch
---

The Studio no longer opens the browser's own OK/Cancel boxes. Renaming a deck now happens in place: the deck's name in the top bar becomes a field you type in, Enter or a tap elsewhere keeps the new name, and Escape puts the old one back. Leaving a deck while a live session is running still asks first, since it ends the session for everyone, but now in the Studio's own dialog, with Cancel and a button that says what it does: End session or Leave session. After you confirm, the Studio carries on with what you asked for: the new deck, the deck you picked, or the import. A unit test now fails if a Studio file opens a browser box or labels a button OK, Yes, Sure?, Confirm or Bring back.
