// Chat threads storage: the boot-time face (engineering/decisions/2026-11-12-chat-threads-crdt.md §11).
//
// Every caller imports this module, and it is on the Studio's boot path (studio-store.ts imports it). So it is SMALL:
// the store itself (one Yjs document per deck, chat-engine.ts) and `yjs` load with `import()` the first time a chat is
// read or written, never at boot. What stays here is what must answer before that:
//   · `readChat` before a deck is loaded: the deck's legacy localStorage thread (or []), shown but never saved;
//   · the listeners: `subscribeChat` (an open panel) and `onChatStoreError` (storage-notices.ts, which subscribes
//     before any chat loads, so a failure raised before anyone listens is held for the first listener);
//   · `scheduleChatMigration`, which loads the engine at idle only when a legacy thread is waiting to move.
// Once the engine is loaded, every call goes to it SYNCHRONOUSLY: a save changes the view `readChat` returns at once,
// which the panel relies on (Undo compaction keeps the view right after the save).

import type { ChatMessage } from './studio-store';

type Engine = typeof import('./chat-engine');

/** + deckId → ChatMessage[], the legacy localStorage key an older build wrote. */
export const CHAT_PREFIX = 'lattice-studio-chat-';
/** + deckId → base64 Yjs state: this build's localStorage fallback. Not under CHAT_PREFIX: an older build must never
 *  read it as a thread (and save "[]" over it). */
export const CHAT_DOC_PREFIX = 'lattice-studio-chatdoc-';
/** Keys under CHAT_PREFIX that are NOT a deck's thread: the chat's model choice (`CHAT_SELECTION_KEY`,
 *  lib/model-selection.js; chat-store.test.ts pins the two together) and the previous build's fallback marks. */
export const NOT_A_THREAD: ReadonlySet<string> = new Set(['lattice-studio-chat-selection', 'lattice-studio-chat-fallback']);

export type ChatStoreError = { deckId: string; error: unknown; kind: 'save' | 'read' };

let engine: Engine | null = null;
let loadingEngine: Promise<Engine> | null = null;
/** A test's backend choice, applied when the engine loads. */
let testBackend: { backend?: 'idb' | 'local' } | null = null;
const listeners = new Map<string, Set<() => void>>();
const errorListeners = new Set<(e: ChatStoreError) => void>();
let pending = new Set<Promise<unknown>>();
let lastClear: Promise<boolean> = Promise.resolve(true);
let migrationScheduled = false;
let epoch = 0; // bumped by a test reset: an engine load or a migration started before it does nothing

function notify(deckId: string): void {
	for (const fn of listeners.get(deckId) ?? []) {
		try {
			fn();
		} catch {
			/* one listener's failure must not hide the next one */
		}
	}
}
// A failure raised before anyone listens (storage-notices.ts subscribes after boot) waits for the first listener.
let unheard: ChatStoreError[] = [];
function report(e: ChatStoreError): void {
	if (!errorListeners.size) {
		unheard = [...unheard.slice(-4), e];
		return;
	}
	for (const fn of errorListeners) {
		try {
			fn(e);
		} catch {
			/* one listener's failure must not hide the next one */
		}
	}
}

function load(): Promise<Engine> {
	if (engine) return Promise.resolve(engine);
	const at = epoch;
	loadingEngine ??= import('./chat-engine').then((m) => {
		if (at === epoch) {
			m.connect({ notify, report, hasListeners: (id) => !!listeners.get(id)?.size });
			if (testBackend) m.__resetChatStoreForTests(testBackend);
			engine = m;
		}
		return m;
	});
	return loadingEngine;
}
function track<T>(p: Promise<T>): Promise<T> {
	pending.add(p);
	p.finally(() => pending.delete(p)).catch(() => undefined);
	return p;
}
function lsGet(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}
function legacyDeckIds(): string[] {
	const ids: string[] = [];
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (k?.startsWith(CHAT_PREFIX) && !NOT_A_THREAD.has(k)) ids.push(k.slice(CHAT_PREFIX.length));
		}
	} catch {
		/* storage unavailable */
	}
	return ids;
}

/** A deck's thread, synchronously: its loaded document's view, else the legacy stand-in, else []. */
export function readChat(deckId: string): ChatMessage[] {
	if (engine) return engine.readChat(deckId);
	try {
		const v = JSON.parse(lsGet(CHAT_PREFIX + deckId) ?? '[]');
		return Array.isArray(v) ? (v as ChatMessage[]) : [];
	} catch {
		return [];
	}
}

/** Whether `readChat` returns the stored thread (true) or a stand-in while the first load is in flight (false). */
export function chatLoaded(deckId: string): boolean {
	return !!engine?.chatLoaded(deckId);
}

/** Whether this deck's stored thread could not be read: its writes are refused this session. */
export function chatReadFailed(deckId: string): boolean {
	return !!engine?.chatReadFailed(deckId);
}

/** Load one deck's thread. Settles at once when loaded. */
export function hydrateChat(deckId: string, opts: { bulk?: boolean } = {}): Promise<void> {
	scheduleChatMigration();
	if (engine) return engine.hydrateChat(deckId, opts);
	return load().then((e) => e.hydrateChat(deckId, opts));
}

/** Load every deck's thread (the backup, a restore, the Privacy & Data stats). Release them with `releaseBulkChats`. */
export function hydrateAllChats(): Promise<void> {
	return load().then((e) => e.hydrateAllChats());
}

/** Let go of the documents `hydrateAllChats` loaded only for itself. */
export function releaseBulkChats(): void {
	engine?.releaseBulkChats();
}

/** Store a change to a deck's thread: the difference from `base` (the view `next` was built from) to `next`; without
 *  `base`, add-only (chat-engine.ts `writeChat`). Resolves true once durable. */
export function writeChat(deckId: string, next: ChatMessage[], base?: readonly ChatMessage[]): Promise<boolean> {
	if (engine) return engine.writeChat(deckId, next, base);
	return track(load().then((e) => e.writeChat(deckId, next, base)));
}

/** A reply lands after its question (chat-engine.ts `addReply`). `replacing`: the replies it replaces (Regenerate). */
export function addReply(deckId: string, questionId: string | undefined, reply: ChatMessage, replacing: readonly string[] = []): Promise<boolean> {
	if (engine) return engine.addReply(deckId, questionId, reply, replacing);
	return track(load().then((e) => e.addReply(deckId, questionId, reply, replacing)));
}

/** Call `fn` after every change to a deck's thread (this tab's or another's), and when it loads or goes. */
export function subscribeChat(deckId: string, fn: () => void): () => void {
	let set = listeners.get(deckId);
	if (!set) listeners.set(deckId, (set = new Set()));
	set.add(fn);
	return () => {
		set.delete(fn);
		if (!set.size) listeners.delete(deckId);
	};
}

/** Forget one deck's thread (the deck was deleted), in every tab. */
export function dropChat(deckId: string): Promise<boolean> {
	if (engine) return engine.dropChat(deckId);
	return track(load().then((e) => e.dropChat(deckId)));
}

/** Delete every thread, in every tab. */
export function clearChats(): Promise<boolean> {
	lastClear = engine ? engine.clearChats() : track(load().then((e) => e.clearChats()));
	return lastClear;
}

/** The outcome of the most recent `clearChats`. */
export function lastChatClear(): Promise<boolean> {
	return lastClear;
}

/** Every write, drop and clear issued so far has settled. */
export async function chatsSettled(): Promise<void> {
	while (pending.size) await Promise.allSettled([...pending]);
	if (engine) await engine.chatsSettled();
}

/** Characters the loaded threads hold, as JSON (the Privacy & Data stats; call `hydrateAllChats` first). */
export function chatChars(): number {
	return engine?.chatChars() ?? 0;
}

/** Move every legacy localStorage thread into the store. Loads the engine only when there is one to move. */
export function migrateLegacyChats(): Promise<void> {
	if (!legacyDeckIds().length) return Promise.resolve();
	return load().then((e) => e.migrateLegacyChats());
}

/** Run `migrateLegacyChats` once, when the page is idle. */
export function scheduleChatMigration(): void {
	if (migrationScheduled || typeof indexedDB === 'undefined') return;
	migrationScheduled = true;
	const at = epoch;
	const run = () => {
		if (at !== epoch) return;
		void migrateLegacyChats().catch(() => undefined);
	};
	const idle = (globalThis as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
	if (idle) idle(run, { timeout: 10_000 });
	else setTimeout(run, 2_000);
}

export function onChatStoreError(fn: (e: ChatStoreError) => void): () => void {
	errorListeners.add(fn);
	const held = unheard;
	unheard = [];
	for (const e of held) report(e);
	return () => errorListeners.delete(fn);
}

// Unit tests render the Studio many times in one module, each test a fresh tab: vitest.setup.ts forgets the loaded
// documents after every test, as a new page would. `MODE` is a build-time constant, so the site's build drops this line.
if (import.meta.env?.MODE === 'test') (globalThis as { __latticeResetChatStore?: () => void }).__latticeResetChatStore = () => __resetChatStoreForTests();

/** Test seam: forget all module state (the engine's too). Not used by the app. */
export function __resetChatStoreForTests(opts: { backend?: 'idb' | 'local' } = {}): void {
	testBackend = opts;
	engine?.__resetChatStoreForTests(opts);
	listeners.clear();
	errorListeners.clear();
	unheard = [];
	pending = new Set();
	lastClear = Promise.resolve(true);
	migrationScheduled = false;
	epoch++;
}
