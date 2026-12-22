studio: +62
Chats and roaming settings sync (storage slice 8). The sync hooks load only in the tab that syncs; what is eager is a
setting another tab wrote re-sent as this tab's settings event (`studio-store.ts` `heardActive`), the chat store's
engine loader shared with the sync hook (`chat-store.ts` `chatEngine`), and Rollup's chunk split moving with the new
importers. Given back first: the merge code moved out of `chat-doc.ts` (eager) into `chat-merge.ts` (lazy), and the
sync modules reach the chat engine through the store, which removed a new 137-byte `chat-limits` chunk (+184 to +62).
