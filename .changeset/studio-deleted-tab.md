---
---

The Studio's Version history now has a Deleted tab beside History: every deck and photo you deleted in the last 7 days, newest first, with when it went and how many days are left. Restore brings it back, with Undo on its notice: a deck returns to your shelf with the photos deleted along with it, and a photo whose deck is gone returns to the whole Library. Delete now ends it at once, after one question. It opens from a new Deleted row in the deck switcher and a Deleted button in the Library. A deleted photo shows its own picture. Deleting the deck you have open now saves your last keystrokes first, so its Undo and the restored copy hold the deck as you left it.

`components/studio/DeletedList.tsx` and `trash-list.ts`; the vault gains `readDeleted(path)` and `purge({ paths })`, and `DeckVault.restore(id)`. A photo's delete writes its record to the vault first (`media-trash.ts`), so the Trash can name it without Drive sync. `docs/src/lib/vault/README.md` §The Trash. Storage line, #3581.
