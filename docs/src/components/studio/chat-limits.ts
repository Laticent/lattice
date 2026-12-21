// A thread's limits and the store's names, in a module of their own so the boot path (studio-store.ts, chat-store.ts)
// and the lazily loaded engine can share them without either importing the other, and without loading chat-doc.ts, which chat-store.ts loads with `yjs` only when a chat is first read
// (engineering/decisions/2026-11-12-chat-threads-crdt.md §11.5; the route budget checks it).

/** The newest messages a thread keeps. Older ones are deleted (their briefing carried forward). */
export const CHAT_CAP = 60;
/** Only this many of a thread's newest replies keep their Show-work trace. A trace is up to ~8 KB (chat-trace.ts). */
export const CHAT_TRACE_KEEP = 20;
/** The newest deleted ids a thread remembers (chat-doc.ts `goneOf`), about 40 B each. A restore or a tab staler than
 *  this many deletions is not guarded by them; the restore's "only where this browser has none" rule still is. Without a
 *  bound the record grew with every capped message: 1,940 entries, half the state, after 1,000 sessions (measured). */
export const CHAT_GONE_KEEP = 1000;

/** + deckId → ChatMessage[], the legacy localStorage key an older build wrote. */
export const CHAT_PREFIX = 'lattice-studio-chat-';
/** + deckId → base64 Yjs state: this build's localStorage fallback. Not under CHAT_PREFIX: an older build must never
 *  read it as a thread (and save "[]" over it). */
export const CHAT_DOC_PREFIX = 'lattice-studio-chatdoc-';
/** Keys under CHAT_PREFIX that are NOT a deck's thread: the chat's model choice (`CHAT_SELECTION_KEY`,
 *  lib/model-selection.js; chat-store.test.ts pins the two together) and the previous build's fallback marks. */
export const NOT_A_THREAD: ReadonlySet<string> = new Set(['lattice-studio-chat-selection', 'lattice-studio-chat-fallback']);

/** A chat that could not be stored or read, for the author's notice (storage-notices.ts). */
export type ChatStoreError = { deckId: string; error: unknown; kind: 'save' | 'read' };
