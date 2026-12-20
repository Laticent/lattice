// Chat threads storage: one Yjs document per deck, in IndexedDB, behind a synchronous view.
//
// engineering/decisions/2026-11-12-chat-threads-crdt.md §11 (as built), §5 (design). Each open tab's author and AI
// write to a deck's thread, so storage merges every writer's changes instead of letting the last save win.
//
// THE SHAPE.
//   · One `Y.Doc` per deck (chat-doc.ts). `readChat` returns a plain view of it, rebuilt on each change; before a
//     deck is loaded, its legacy localStorage thread (or []) stands in, shown but never saved.
//   · A save is a CHANGE, never a whole thread: `writeChat(deckId, next, base)` applies the difference from `base`
//     (the view the caller started from) to `next`; `addReply` puts a reply after its question. The change lands in
//     this tab's document at once, goes to other tabs on a BroadcastChannel, and is stored in one IndexedDB
//     transaction that first applies what is stored (other tabs' saves), then writes the merged state.
//   · `subscribeChat` tells the open panel about every change, this tab's or another's (§3.5).
//
// `yjs` IS NEVER ON THE BOOT PATH. This module is imported at boot (studio-store.ts); it loads `yjs` with `import()`
// on the first load or write of a chat, and the module is in hand before any transaction opens (WebKit ends a
// transaction at the first await).
//
// STORAGE.
//   · `lattice-studio-chats-v2` / `chats`: `{ deckId, v: 2, update, v1? }` (the document's V2 state), a dropped deck's
//     `{ deckId, v: 2, dropped: true }`, and `CLEARS` (how many times Clear all ran). A new database, so a rollback to
//     the previous build still opens its own and sees the chats as they were at the move (§11.4).
//   · `lattice-studio-chats` (the previous build's, records `{ deckId, messages }`): read, never written. A record
//     merges in by content when it is new or an older tab changed it since (`v1` holds its fingerprint).
//   · localStorage `CHAT_PREFIX + deckId`: a thread an older build wrote; merged by content once, then removed.
//   · localStorage `CHAT_DOC_PREFIX + deckId`: this build's fallback (base64 state) when IndexedDB refuses, and the
//     store itself without IndexedDB. Merged in by the next load, then removed.
//
// REMOVALS HOLD. A deleted message's id is kept in the document (chat-doc.ts `goneOf`), so a restore or a stale tab
// never revives it. A dropped deck and Clear all leave a record, so a tab that missed the broadcast (a frozen iOS tab)
// has its next save refused instead of writing the thread back; only an add-only write (a restore) revives one.

import type * as YNS from 'yjs';
import { addReplyOp, applyDiff, CHAT_TRACE_KEEP, fromBase64, goneOf, type MessageMap, mergeLegacyTail, messagesOf, normalize, toBase64, viewOf, type Yjs } from './chat-doc';
import type { ChatMessage } from './studio-store';

/** + deckId → ChatMessage[], the legacy localStorage key an older build wrote. */
export const CHAT_PREFIX = 'lattice-studio-chat-';
/** + deckId → base64 Yjs state: this build's localStorage fallback. Not under CHAT_PREFIX: an older build must never
 *  read it as a thread (and save "[]" over it). */
export const CHAT_DOC_PREFIX = 'lattice-studio-chatdoc-';
/** Keys under CHAT_PREFIX that are NOT a deck's thread: the chat's model choice (`CHAT_SELECTION_KEY`,
 *  lib/model-selection.js; chat-store.test.ts pins the two together) and the previous build's fallback marks. */
export const NOT_A_THREAD: ReadonlySet<string> = new Set(['lattice-studio-chat-selection', 'lattice-studio-chat-fallback']);

const DB_NAME = 'lattice-studio-chats-v2';
const OLD_DB = 'lattice-studio-chats';
const STORE = 'chats';
const CHANNEL = 'lattice-studio-chat-docs';
/** The record that counts Clear all runs. Not a deck id: deck ids never start with a space. */
const CLEARS = ' clears';

type Backend = 'idb' | 'local';
type Rec = { deckId: string; v?: number; update?: Uint8Array; v1?: string; dropped?: boolean; messages?: ChatMessage[]; n?: number };

export type ChatStoreError = { deckId: string; error: unknown; kind: 'save' | 'read' };

/** Where a change came from: only this tab's own changes are trimmed, stored and broadcast. */
const LOCAL = 'local';
const REMOTE = 'remote';
const STORED = 'stored';

type Deck = {
	doc: YNS.Doc;
	arr: ReturnType<typeof messagesOf>;
	view: ChatMessage[];
	cache: WeakMap<MessageMap, ChatMessage>;
	/** The stored thread could not be read: an in-memory document, whose saves are refused. */
	failed: boolean;
	/** Clear all runs seen when loaded: a save after a later Clear all is refused unless `revive`. */
	clears: number;
	/** An add-only write (a restore) since the load: it may revive a dropped or cleared thread. */
	revive: boolean;
	/** Loaded only for a backup or the stats: released when that is done. */
	bulk: boolean;
	saving: Promise<boolean> | null;
	queued: Promise<boolean> | null;
};

let backend: Backend = typeof indexedDB === 'undefined' ? 'local' : 'idb';
let Y: Yjs | null = null;
let yLoading: Promise<Yjs> | null = null;
const decks = new Map<string, Deck>();
const loading = new Map<string, Promise<void>>();
const heard = new Map<string, Uint8Array[]>(); // updates heard for a deck while it loads (#4088's lesson)
const listeners = new Map<string, Set<() => void>>();
const views = new WeakSet<readonly ChatMessage[]>(); // every array readChat handed out
let generation = 0; // bumped by a clear: a load issued before it must not fill a deck
let dbPromise: Promise<IDBDatabase> | null = null;
let dbOpenFailed = false;
let pending = new Set<Promise<unknown>>();
let channel: BroadcastChannel | null = null;
const errorListeners = new Set<(e: ChatStoreError) => void>();
let migrationScheduled = false;
let migrationEpoch = 0;

function loadY(): Promise<Yjs> {
	if (Y) return Promise.resolve(Y);
	yLoading ??= import('yjs').then((m) => {
		Y = m as Yjs;
		return Y;
	});
	return yLoading;
}

// ── localStorage ────────────────────────────────────────────────────────────

function lsGet(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}
function lsRemove(key: string): void {
	try {
		localStorage.removeItem(key);
	} catch {
		/* storage unavailable */
	}
}
function lsRemoveIf(key: string, raw: string): void {
	if (lsGet(key) === raw) lsRemove(key);
}
function parse(raw: string | null): ChatMessage[] | null {
	if (!raw) return null;
	try {
		const v = JSON.parse(raw);
		return Array.isArray(v) ? (v as ChatMessage[]) : null;
	} catch {
		return null;
	}
}
function lsDeckIds(prefix: string): string[] {
	const ids: string[] = [];
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (k?.startsWith(prefix) && !NOT_A_THREAD.has(k)) ids.push(k.slice(prefix.length));
		}
	} catch {
		/* storage unavailable */
	}
	return ids;
}
function fingerprint(raw: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < raw.length; i++) h = Math.imul(h ^ raw.charCodeAt(i), 0x01000193);
	return `${raw.length}:${(h >>> 0).toString(36)}`;
}

// ── IndexedDB ───────────────────────────────────────────────────────────────

function openDB(): Promise<IDBDatabase> {
	if (dbPromise) return dbPromise;
	const p = new Promise<IDBDatabase>((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = () => {
			if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'deckId' });
		};
		req.onsuccess = () => {
			const db = req.result;
			// A newer tab upgrading, or the browser dropping the connection (a known WebKit failure): the next transaction reopens.
			db.onversionchange = () => {
				db.close();
				if (dbPromise === p) dbPromise = null;
			};
			db.onclose = () => {
				if (dbPromise === p) dbPromise = null;
			};
			resolve(db);
		};
		req.onerror = () => reject(req.error);
		req.onblocked = () => reject(new Error('chat database blocked'));
	});
	p.catch(() => {
		dbOpenFailed = true;
	});
	dbPromise = p;
	return p;
}

/** One transaction; resolves with `result()` once it committed. `run` must do all its work synchronously, in request
 *  callbacks: an await inside ends the transaction. */
function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => () => T): Promise<T> {
	return openDB().then(
		(db) =>
			new Promise<T>((resolve, reject) => {
				let firstError: unknown = null;
				let t: IDBTransaction;
				let result: () => T;
				try {
					t = db.transaction(STORE, mode);
					result = run(t.objectStore(STORE));
				} catch (e) {
					reject(e);
					return;
				}
				t.onerror = () => {
					firstError ??= t.error;
				};
				t.oncomplete = () => {
					try {
						resolve(result());
					} catch (e) {
						reject(e);
					}
				};
				t.onabort = () => reject(firstError ?? t.error ?? new Error('chat transaction aborted'));
			}),
	);
}

/** The previous build's record for a deck, or undefined. Never creates that database. */
function oldRecord(deckId: string): Promise<ChatMessage[] | undefined> {
	if (backend !== 'idb') return Promise.resolve(undefined);
	return new Promise((resolve) => {
		let req: IDBOpenDBRequest;
		try {
			req = indexedDB.open(OLD_DB);
		} catch {
			return resolve(undefined);
		}
		req.onupgradeneeded = () => req.transaction?.abort(); // it does not exist: leave it so
		req.onerror = () => resolve(undefined);
		req.onblocked = () => resolve(undefined);
		req.onsuccess = () => {
			const db = req.result;
			try {
				if (!db.objectStoreNames.contains(STORE)) {
					db.close();
					return resolve(undefined);
				}
				const get = db.transaction(STORE, 'readonly').objectStore(STORE).get(deckId);
				get.onsuccess = () => {
					db.close();
					const r = get.result as { messages?: unknown } | undefined;
					resolve(Array.isArray(r?.messages) ? (r.messages as ChatMessage[]) : undefined);
				};
				get.onerror = () => {
					db.close();
					resolve(undefined);
				};
			} catch {
				db.close();
				resolve(undefined);
			}
		};
	});
}
/** Delete from the previous build's database too (a drop, Clear all), so its records do not merge back in. */
function oldDelete(deckId: string | null): Promise<void> {
	if (backend !== 'idb') return Promise.resolve();
	return new Promise((resolve) => {
		let req: IDBOpenDBRequest;
		try {
			req = indexedDB.open(OLD_DB);
		} catch {
			return resolve();
		}
		req.onupgradeneeded = () => req.transaction?.abort();
		req.onerror = () => resolve();
		req.onblocked = () => resolve();
		req.onsuccess = () => {
			const db = req.result;
			try {
				if (!db.objectStoreNames.contains(STORE)) {
					db.close();
					return resolve();
				}
				const t = db.transaction(STORE, 'readwrite');
				const s = t.objectStore(STORE);
				if (deckId === null) s.clear();
				else s.delete(deckId);
				t.oncomplete = t.onabort = t.onerror = () => {
					db.close();
					resolve();
				};
			} catch {
				db.close();
				resolve();
			}
		};
	});
}

function track<T>(p: Promise<T>): Promise<T> {
	pending.add(p);
	p.finally(() => pending.delete(p)).catch(() => undefined);
	return p;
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

// ── Documents ───────────────────────────────────────────────────────────────

type Msg = { deckId: string; update: Uint8Array } | { drop: string } | { all: true };
function broadcast(msg: Msg): void {
	try {
		channel?.postMessage(msg);
	} catch {
		/* a closed channel costs another tab only a stale view until its next load */
	}
}
function listen(): void {
	if (channel || typeof BroadcastChannel === 'undefined') return;
	channel = new BroadcastChannel(CHANNEL);
	channel.onmessage = (ev: MessageEvent<Msg>) => {
		const m = ev.data;
		if ('all' in m) forgetAll();
		else if ('drop' in m) forget(m.drop);
		else {
			const d = decks.get(m.deckId);
			if (d && Y) Y.applyUpdateV2(d.doc, m.update, REMOTE);
			else if (loading.has(m.deckId)) heard.set(m.deckId, [...(heard.get(m.deckId) ?? []), m.update]);
		}
	};
}
function notify(deckId: string): void {
	for (const fn of listeners.get(deckId) ?? []) {
		try {
			fn();
		} catch {
			/* one listener's failure must not hide the next one */
		}
	}
}

function makeDeck(doc: YNS.Doc, deckId: string, opts: { failed?: boolean; clears: number; bulk?: boolean }): Deck {
	const arr = messagesOf(doc);
	const cache = new WeakMap<MessageMap, ChatMessage>();
	const d: Deck = { doc, arr, view: [], cache, failed: !!opts.failed, clears: opts.clears, revive: false, bulk: !!opts.bulk, saving: null, queued: null };
	const rebuild = () => {
		d.view = viewOf(arr, cache);
		views.add(d.view);
	};
	rebuild();
	// A changed message's map loses its cached object, so the next view rebuilds only that message.
	arr.observeDeep((events) => {
		for (const e of events) if (e.target !== arr) cache.delete(e.target as MessageMap);
	});
	doc.on('updateV2', (update: Uint8Array, origin: unknown) => {
		rebuild();
		if (origin === LOCAL) broadcast({ deckId, update });
		notify(deckId);
	});
	return d;
}

/** A document from a stored record (and the legacy sources for the deck), in the load transaction. */
function buildDoc(Ym: Yjs, rec: Rec | undefined): { doc: YNS.Doc; changed: boolean } {
	const doc = new Ym.Doc();
	if (rec?.v === 2 && rec.update) {
		Ym.applyUpdateV2(doc, rec.update, STORED);
		return { doc, changed: false };
	}
	if (Array.isArray(rec?.messages)) {
		// A v1 record in this store (only a test seeds one): converted here, inside the transaction that read it.
		doc.transact(() => mergeLegacy(Ym, doc, rec.messages as ChatMessage[]), LOCAL);
		return { doc, changed: true };
	}
	return { doc, changed: false };
}
/** Merge an older build's thread by content, tail only (chat-doc.ts `mergeLegacyTail`, §11.4). */
function mergeLegacy(Ym: Yjs, doc: YNS.Doc, legacy: ChatMessage[]): void {
	mergeLegacyTail(Ym, doc, legacy);
}

function forget(deckId: string): void {
	const d = decks.get(deckId);
	if (d) {
		decks.delete(deckId);
		d.doc.destroy();
	}
	heard.delete(deckId);
	notify(deckId);
}
function forgetAll(): void {
	generation++;
	const ids = [...decks.keys()];
	for (const d of decks.values()) d.doc.destroy();
	decks.clear();
	loading.clear();
	heard.clear();
	for (const id of ids) notify(id);
}

/** The session moved to localStorage (the database would not open). Every loaded document is stored there. */
function fallBackToLocal(): void {
	if (backend === 'local') return;
	backend = 'local';
	// Said once: threads stored in IndexedDB are out of reach this session, so a chat can look empty and a backup leaves them out.
	report({ deckId: '', error: new Error('the chat database would not open'), kind: 'read' });
	for (const id of decks.keys()) void persist(id);
}

// ── Load ────────────────────────────────────────────────────────────────────

/** Load one deck's document: its record (converted or merged with the previous build's and the legacy keys, in one
 *  readwrite transaction), then the updates heard meanwhile. */
async function load(deckId: string, bulk: boolean): Promise<void> {
	const gen = generation;
	const Ym = await loadY();
	const old = await oldRecord(deckId);
	if (gen !== generation || decks.has(deckId)) return;
	const legacyRaw = lsGet(CHAT_PREFIX + deckId);
	const docRaw = lsGet(CHAT_DOC_PREFIX + deckId);
	let built: { doc: YNS.Doc; clears: number } | null = null;
	let failed = false;
	if (backend === 'idb') {
		const attempt = () =>
			tx('readwrite', (store) => {
				let out: { doc: YNS.Doc; clears: number } | null = null;
				const meta = store.get(CLEARS);
				const get = store.get(deckId);
				get.onsuccess = () => {
					const rec = get.result as Rec | undefined;
					const clears = (meta.result as Rec | undefined)?.n ?? 0;
					const { doc, changed } = buildDoc(Ym, rec?.dropped ? undefined : rec);
					let dirty = changed;
					const oldSum = old ? fingerprint(JSON.stringify(old)) : undefined;
					doc.transact(() => {
						if (old && oldSum !== rec?.v1) {
							mergeLegacy(Ym, doc, old);
							dirty = true;
						}
						dirty = mergeLocalKeys(Ym, doc, legacyRaw, docRaw) || dirty;
					}, LOCAL);
					if (dirty) store.put({ deckId, v: 2, update: Ym.encodeStateAsUpdateV2(doc), ...(oldSum ? { v1: oldSum } : {}) });
					out = { doc, clears };
				};
				return () => out;
			});
		try {
			built = await attempt().catch(() => attempt()); // one retry: a dropped WebKit connection reopens
		} catch (error) {
			if (dbOpenFailed) fallBackToLocal();
			else {
				// The stored thread exists and cannot be read: an in-memory document, whose saves are refused.
				failed = true;
				report({ deckId, error, kind: 'read' });
			}
		}
	}
	if (backend === 'local' && !built) {
		const doc = new Ym.Doc();
		doc.transact(() => mergeLocalKeys(Ym, doc, legacyRaw, docRaw), LOCAL);
		built = { doc, clears: 0 };
	}
	if (gen !== generation || decks.has(deckId)) return;
	const doc = built?.doc ?? new Ym.Doc();
	const d = makeDeck(doc, deckId, { failed, clears: built?.clears ?? 0, bulk });
	decks.set(deckId, d);
	// The keys went into the stored record (or, without IndexedDB, they are the store): remove them while unchanged.
	if (built && backend === 'idb') {
		if (legacyRaw != null) lsRemoveIf(CHAT_PREFIX + deckId, legacyRaw);
		if (docRaw != null) lsRemoveIf(CHAT_DOC_PREFIX + deckId, docRaw);
	} else if (built && legacyRaw != null) {
		// Without IndexedDB the legacy thread now lives in this build's key.
		void persist(deckId).then((ok) => ok && lsRemoveIf(CHAT_PREFIX + deckId, legacyRaw));
	}
	for (const u of heard.get(deckId) ?? []) Ym.applyUpdateV2(doc, u, REMOTE);
	heard.delete(deckId);
	notify(deckId);
}
/** Merge the two localStorage sources into `doc`. True when either held anything. */
function mergeLocalKeys(Ym: Yjs, doc: YNS.Doc, legacyRaw: string | null, docRaw: string | null): boolean {
	let any = false;
	const bytes = docRaw ? fromBase64(docRaw) : null;
	if (bytes) {
		try {
			Ym.applyUpdateV2(doc, bytes, LOCAL);
			any = true;
		} catch {
			/* a damaged fallback key is left for the next load to report nothing from */
		}
	}
	const legacy = parse(legacyRaw);
	if (legacy) {
		mergeLegacy(Ym, doc, legacy);
		any = true;
	}
	return any;
}

// ── Save ────────────────────────────────────────────────────────────────────

/** Store the deck's document, one write at a time per deck; a write asked for while one runs waits and covers both. */
function persist(deckId: string): Promise<boolean> {
	const d = decks.get(deckId);
	if (!d) return Promise.resolve(false);
	if (d.failed) {
		report({ deckId, error: new Error('the stored chat could not be read'), kind: 'save' });
		return Promise.resolve(false);
	}
	if (d.queued) return d.queued;
	const prev = d.saving ?? Promise.resolve(true);
	const run = prev
		.catch(() => true)
		.then(() => {
			d.queued = null;
			return persistNow(deckId, d);
		});
	d.queued = run;
	d.saving = run;
	return track(run);
}

async function persistNow(deckId: string, d: Deck): Promise<boolean> {
	const Ym = Y as Yjs;
	if (decks.get(deckId) !== d) return false; // dropped or cleared meanwhile
	if (backend === 'idb') {
		try {
			const docRaw = lsGet(CHAT_DOC_PREFIX + deckId);
			const outcome = await tx('readwrite', (store) => {
				let ok: 'stored' | 'refused' = 'stored';
				const meta = store.get(CLEARS);
				const get = store.get(deckId);
				get.onsuccess = () => {
					const rec = get.result as Rec | undefined;
					const clears = (meta.result as Rec | undefined)?.n ?? 0;
					// Dropped or cleared since this tab loaded the deck, and nothing here asked to revive it: refuse, so a tab
					// that missed the broadcast does not write the thread back.
					if ((rec?.dropped || clears > d.clears) && !d.revive) {
						ok = 'refused';
						return;
					}
					if (rec?.v === 2 && rec.update) Ym.applyUpdateV2(d.doc, rec.update, STORED);
					else if (Array.isArray(rec?.messages)) d.doc.transact(() => mergeLegacy(Ym, d.doc, rec.messages as ChatMessage[]), LOCAL);
					// Another tab's fallback write: merged before it is superseded.
					const bytes = docRaw ? fromBase64(docRaw) : null;
					if (bytes) Ym.applyUpdateV2(d.doc, bytes, REMOTE);
					store.put({ deckId, v: 2, update: Ym.encodeStateAsUpdateV2(d.doc), ...(rec?.v1 ? { v1: rec.v1 } : {}) });
					d.clears = clears;
				};
				return () => ok;
			});
			if (outcome === 'refused') {
				forget(deckId);
				return false;
			}
			if (docRaw != null) lsRemoveIf(CHAT_DOC_PREFIX + deckId, docRaw);
			return true;
		} catch {
			if (dbOpenFailed) fallBackToLocal();
			// fall through to localStorage
		}
	}
	return lsPersist(deckId, d);
}

/** The document's state into its localStorage key, merged with what another tab put there; traces cut to fit. */
function lsPersist(deckId: string, d: Deck): boolean {
	const Ym = Y as Yjs;
	const key = CHAT_DOC_PREFIX + deckId;
	const theirs = fromBase64(lsGet(key) ?? '');
	if (theirs) {
		try {
			Ym.applyUpdateV2(d.doc, theirs, REMOTE);
		} catch {
			/* damaged: overwritten below with a state that holds everything this tab has */
		}
	}
	let last: unknown = null;
	for (const keep of [CHAT_TRACE_KEEP, 3, 0]) {
		let bytes = Ym.encodeStateAsUpdateV2(d.doc);
		if (keep !== CHAT_TRACE_KEEP) {
			// Cut on a COPY: one refusal must not delete traces from the thread in every tab for good (red-team 14).
			const trimmed = new Ym.Doc();
			Ym.applyUpdateV2(trimmed, bytes);
			normalize(messagesOf(trimmed), keep);
			bytes = Ym.encodeStateAsUpdateV2(trimmed);
			trimmed.destroy();
		}
		try {
			localStorage.setItem(key, toBase64(bytes));
			return true;
		} catch (e) {
			last = e ?? new Error('localStorage write failed');
		}
	}
	report({ deckId, error: last, kind: 'save' });
	return false;
}

// ── Public API ──────────────────────────────────────────────────────────────

/** A deck's thread, synchronously: its loaded document's view, else the legacy stand-in, else []. */
export function readChat(deckId: string): ChatMessage[] {
	const d = decks.get(deckId);
	if (d) return d.view;
	const standIn = parse(lsGet(CHAT_PREFIX + deckId)) ?? [];
	views.add(standIn);
	return standIn;
}

/** Whether `readChat` returns the stored thread (true) or a stand-in while the first load is in flight (false). */
export function chatLoaded(deckId: string): boolean {
	return decks.has(deckId);
}

/** Whether this deck's stored thread could not be read: its writes are refused this session. */
export function chatReadFailed(deckId: string): boolean {
	return !!decks.get(deckId)?.failed;
}

/** Load one deck's thread. Settles at once when loaded. */
export function hydrateChat(deckId: string, opts: { bulk?: boolean } = {}): Promise<void> {
	const d = decks.get(deckId);
	if (d) {
		if (!opts.bulk) d.bulk = false;
		return Promise.resolve();
	}
	const running = loading.get(deckId);
	if (running) return running;
	listen();
	scheduleChatMigration();
	const p = load(deckId, !!opts.bulk).finally(() => {
		if (loading.get(deckId) === p) loading.delete(deckId);
	});
	loading.set(deckId, p);
	return p;
}

/** Every deck id that has a stored thread. */
async function storedDeckIds(): Promise<string[]> {
	const ids = new Set<string>([...lsDeckIds(CHAT_PREFIX), ...lsDeckIds(CHAT_DOC_PREFIX)]);
	if (backend === 'idb') {
		const keys = () =>
			tx('readonly', (store) => {
				const r = store.getAll();
				return () => (r.result as Rec[]).filter((x) => x.deckId !== CLEARS && !x.dropped).map((x) => x.deckId);
			});
		try {
			for (const id of await keys().catch(() => keys())) ids.add(id);
		} catch (error) {
			if (dbOpenFailed) fallBackToLocal();
			// A backup must not be saved without the threads it could not read.
			else throw error;
		}
	}
	return [...ids];
}

/** Load every deck's thread (the backup, a restore, the Privacy & Data stats). Release them with `releaseBulkChats`. */
export async function hydrateAllChats(): Promise<void> {
	listen();
	await migrateLegacyChats();
	const ids = await storedDeckIds();
	await Promise.all(ids.map((id) => hydrateChat(id, { bulk: true })));
	const failed = ids.filter((id) => decks.get(id)?.failed);
	if (failed.length) throw new Error(`${failed.length} chat thread(s) could not be read`);
}

/** Let go of the documents `hydrateAllChats` loaded only for itself (no panel, no write since). */
export function releaseBulkChats(): void {
	for (const [id, d] of decks) {
		if (!d.bulk || d.saving || listeners.get(id)?.size) continue;
		decks.delete(id);
		d.doc.destroy();
	}
}

/**
 * Store a change to a deck's thread: the difference from `base` (the view `next` was built from) to `next`
 * (chat-doc.ts `applyDiff`). Without `base`, only adds (a restore, a new deck's first line), and skips a message with
 * no id whose words are already there. Resolves true once durable.
 */
export function writeChat(deckId: string, next: ChatMessage[], base?: readonly ChatMessage[]): Promise<boolean> {
	return change(deckId, (Ym, d) => {
		if (!base) {
			// A restore or a new deck's first line: add-only, never a deleted id. A message with no id (a backup from
			// before ids) merges by content, tail only, like an older build's thread.
			if (next.every((m) => typeof m.id === 'string' && m.id)) applyDiff(Ym, d.doc, next);
			else mergeLegacyTail(Ym, d.doc, next);
			d.revive = true;
			return true;
		}
		if (import.meta.env?.DEV && !views.has(base)) console.warn('chat-store: a save whose base is not a view the store handed out');
		// A base this document has never seen any of (the thread was cleared or the deck dropped and loaded afresh since
		// the panel built it): refused, so a stale panel cannot write a gone conversation back.
		const gone = goneOf(d.doc);
		const known = new Set(d.view.map((m) => m.id));
		if (base.length && !base.some((b) => typeof b.id === 'string' && (known.has(b.id) || gone.has(b.id)))) return false;
		applyDiff(Ym, d.doc, next, { base });
		return true;
	});
}

/** A reply lands: after its question (by id), not at the end, so another tab's turn meanwhile cannot split them (§5.2).
 *  `replacing`: the ids of replies it replaces (Regenerate). */
export function addReply(deckId: string, questionId: string | undefined, reply: ChatMessage, replacing: readonly string[] = []): Promise<boolean> {
	return change(deckId, (Ym, d) => addReplyOp(Ym, d.doc, questionId, reply, replacing));
}

function change(deckId: string, op: (Ym: Yjs, d: Deck) => boolean): Promise<boolean> {
	const d = decks.get(deckId);
	if (!d || !Y) return hydrateChat(deckId).then(() => (decks.has(deckId) ? change(deckId, op) : false));
	const Ym = Y;
	d.bulk = false;
	let ok = true;
	d.doc.transact(() => {
		ok = op(Ym, d);
		if (ok) normalize(d.arr);
	}, LOCAL);
	return ok ? persist(deckId) : Promise.resolve(false);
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

/** Forget one deck's thread (the deck was deleted), in every tab; a tab that missed it has its next save refused. */
export function dropChat(deckId: string): Promise<boolean> {
	lsRemove(CHAT_PREFIX + deckId);
	lsRemove(CHAT_DOC_PREFIX + deckId);
	forget(deckId);
	if (backend === 'local') {
		broadcast({ drop: deckId });
		return Promise.resolve(true);
	}
	return track(
		Promise.all([
			tx('readwrite', (store) => {
				store.put({ deckId, v: 2, dropped: true });
				return () => true;
			}),
			oldDelete(deckId),
		]).then(
			([ok]) => {
				broadcast({ drop: deckId });
				return ok;
			},
			() => false,
		),
	);
}

let lastClear: Promise<boolean> = Promise.resolve(true);

/** Delete every thread, in every tab. The legacy keys are swept here and by the caller's prefix sweep. */
export function clearChats(): Promise<boolean> {
	forgetAll();
	for (const id of lsDeckIds(CHAT_PREFIX)) lsRemove(CHAT_PREFIX + id);
	for (const id of lsDeckIds(CHAT_DOC_PREFIX)) lsRemove(CHAT_DOC_PREFIX + id);
	lsRemove('lattice-studio-chat-fallback'); // the previous build's marks name decks: they go with the threads
	if (backend === 'local') {
		broadcast({ all: true });
		lastClear = Promise.resolve(true);
		return lastClear;
	}
	lastClear = track(
		Promise.all([
			tx('readwrite', (store) => {
				const meta = store.get(CLEARS);
				meta.onsuccess = () => {
					const n = ((meta.result as Rec | undefined)?.n ?? 0) + 1;
					store.clear();
					store.put({ deckId: CLEARS, n });
				};
				return () => true;
			}),
			oldDelete(null),
		]).then(
			([ok]) => {
				broadcast({ all: true });
				return ok;
			},
			() => false,
		),
	);
	return lastClear;
}

/** The outcome of the most recent `clearChats`. */
export function lastChatClear(): Promise<boolean> {
	return lastClear;
}

/** Every write, drop and clear issued so far has settled. */
export async function chatsSettled(): Promise<void> {
	while (pending.size || loading.size) await Promise.allSettled([...pending, ...loading.values()]);
}

/** Characters the loaded threads hold, as JSON (the Privacy & Data stats; call `hydrateAllChats` first). A thread
 *  still in a localStorage key is counted by the caller's scan of localStorage. */
export function chatChars(): number {
	if (backend === 'local') return 0;
	let n = 0;
	for (const [id, d] of decks) if (lsGet(CHAT_PREFIX + id) == null && lsGet(CHAT_DOC_PREFIX + id) == null) n += JSON.stringify(d.view).length;
	return n;
}

/**
 * Move every legacy localStorage thread into the database, one transaction each, and free its key. A deck this page
 * has loaded is left alone: its load merged its key already.
 */
export async function migrateLegacyChats(): Promise<void> {
	if (backend === 'local') return;
	const ids = lsDeckIds(CHAT_PREFIX).filter((id) => !decks.has(id) && !loading.has(id));
	if (!ids.length) return;
	await Promise.all(ids.map((id) => hydrateChat(id, { bulk: true }).catch(() => undefined)));
	releaseBulkChats();
}

/** Run `migrateLegacyChats` once, when the page is idle. It loads `yjs` only when a legacy key exists. */
export function scheduleChatMigration(): void {
	if (migrationScheduled || backend === 'local') return;
	migrationScheduled = true;
	const epoch = migrationEpoch;
	const run = () => {
		if (epoch !== migrationEpoch) return;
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

/** Test seam: forget all module state. Not used by the app. */
export function __resetChatStoreForTests(opts: { backend?: Backend } = {}): void {
	backend = opts.backend ?? (typeof indexedDB === 'undefined' ? 'local' : 'idb');
	for (const d of decks.values()) d.doc.destroy();
	decks.clear();
	loading.clear();
	heard.clear();
	listeners.clear();
	generation++;
	try {
		dbPromise?.then((db) => db.close()).catch(() => undefined);
	} catch {
		/* nothing open */
	}
	dbPromise = null;
	dbOpenFailed = false;
	pending = new Set();
	try {
		channel?.close();
	} catch {
		/* already closed */
	}
	channel = null;
	errorListeners.clear();
	unheard = [];
	migrationScheduled = false;
	migrationEpoch++;
	lastClear = Promise.resolve(true);
}
