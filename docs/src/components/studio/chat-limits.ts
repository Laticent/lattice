// A thread's limits, in a module of their own so the boot path can name them (studio-store.ts re-exports them) without
// loading chat-doc.ts, which chat-store.ts loads with `yjs` only when a chat is first read
// (engineering/decisions/2026-11-12-chat-threads-crdt.md §11.5; the route budget checks it).

/** The newest messages a thread keeps. Older ones are deleted (their briefing carried forward). */
export const CHAT_CAP = 60;
/** Only this many of a thread's newest replies keep their Show-work trace. A trace is up to ~8 KB (chat-trace.ts). */
export const CHAT_TRACE_KEEP = 20;
