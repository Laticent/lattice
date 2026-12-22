---
"@laticent/lattice": minor
---

Studio chats now merge across tabs instead of the last tab to save winning. With the same deck open in two tabs, a message sent in one used to be lost when the other tab saved its own thread. Now both tabs' turns are kept, and each tab shows the other's turns as they arrive, without a reload. A regenerated reply, a compaction, a discarded edit and the 60-message cap stay done: a tab still showing the old messages cannot bring them back, and neither can restoring an older backup. Each deck's chat is now a Yjs document, kept in a new IndexedDB database. Chats from the previous version move over when first opened, and that version's own database is left untouched, so going back to it still shows them. Yjs loads only when a chat is opened, never at startup.
