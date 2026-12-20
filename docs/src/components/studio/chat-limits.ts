// A thread's limits, in a module of their own so the boot path can name them (studio-store.ts re-exports them) without
// loading chat-doc.ts, which chat-store.ts loads with `yjs` only when a chat is first read
// (engineering/decisions/2026-11-12-chat-threads-crdt.md §11.5; the route budget checks it).

/** The newest messages a thread keeps. Older ones are deleted (their briefing carried forward). */
export const CHAT_CAP = 60;
/** Only this many of a thread's newest replies keep their Show-work trace. A trace is up to ~8 KB (chat-trace.ts). */
export const CHAT_TRACE_KEEP = 20;
/** The newest deleted ids a thread remembers (chat-doc.ts `goneOf`), about 40 B each. A restore or a tab staler than
 *  this many deletions is not guarded by them; the restore's "only where this browser has none" rule still is. Without a
 *  bound the record grew with every capped message: 1,940 entries, half the state, after 1,000 sessions (measured). */
export const CHAT_GONE_KEEP = 1000;
