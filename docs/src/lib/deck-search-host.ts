/**
 * Where the deck index lives: a worker in the browser (`deck-search.worker.ts`), or the page itself where there is
 * no Worker (a test). At 5,000 decks, parsing the saved index takes 140 ms and loading it about 800 ms unthrottled,
 * and a long query costs up to 37 ms: work kept off the thread that draws the Studio.
 *
 * Messages, in order: `open` restores the saved index (or starts empty) and answers with the stamps it holds;
 * `sync` keeps the named decks and adds or replaces the given ones; `search` answers with hits. Syncs run one at a
 * time, and a search waits for the syncs sent before it, so it never answers from a half-built index. A sync that
 * changed something saves the index after `saveAfterMs`, so a burst of edits writes once.
 */
import { applyDeckSync, type DeckIndex, emptyDeckIndex, restoreDeckIndex, type SavedDeckIndex, saveableDeckIndex, searchDecks } from './deck-search';
import type { DeckHit, StampedDeck } from './deck-search-text';

export type DeckSearchStore = { load(): Promise<SavedDeckIndex | null>; save(saved: SavedDeckIndex): Promise<void> };

export type DeckSearchRequest = { type: 'open' } | { type: 'sync'; keep: string[]; put: StampedDeck[] } | { type: 'search'; seq: number; q: string; limit?: number };
export type DeckSearchReply = { type: 'opened'; stamps: [string, string][]; restored: boolean } | { type: 'synced'; moved: number } | { type: 'hits'; seq: number; hits: DeckHit[] };

export function createDeckSearchHost(store: DeckSearchStore, { saveAfterMs = 1500 }: { saveAfterMs?: number } = {}) {
	let index: DeckIndex | null = null;
	let opening: Promise<DeckIndex> | null = null;
	let syncs: Promise<unknown> = Promise.resolve();
	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	let restored = false;

	const open = () =>
		(opening ??= (async () => {
			let saved: SavedDeckIndex | null = null;
			try {
				saved = await store.load();
			} catch {
				// No saved index (storage refused or damaged): build from the decks instead.
			}
			const back = await restoreDeckIndex(saved);
			restored = !!back;
			index = back ?? emptyDeckIndex();
			return index;
		})());

	const save = () => {
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => {
			saveTimer = null;
			if (index) store.save(saveableDeckIndex(index)).catch(() => {});
		}, saveAfterMs);
	};

	return {
		async handle(msg: DeckSearchRequest): Promise<DeckSearchReply> {
			const idx = await open();
			if (msg.type === 'open') return { type: 'opened', stamps: [...idx.stamps], restored };
			if (msg.type === 'search') {
				await syncs;
				return { type: 'hits', seq: msg.seq, hits: searchDecks(idx, msg.q, msg.limit) };
			}
			const run = syncs.then(() => applyDeckSync(idx, msg.keep, msg.put));
			syncs = run.catch(() => {});
			const moved = await run;
			if (moved) save();
			return { type: 'synced', moved };
		},
		/** Writes a pending save now (tests, and the worker before it is closed). */
		async flush(): Promise<void> {
			await syncs;
			if (!saveTimer || !index) return;
			clearTimeout(saveTimer);
			saveTimer = null;
			await store.save(saveableDeckIndex(index));
		},
	};
}

/** The saved index in IndexedDB `lattice-deck-search`, one record. It is a cache: losing it costs one rebuild. */
export function idbDeckSearchStore(idb: IDBFactory = indexedDB, name = 'lattice-deck-search'): DeckSearchStore {
	const STORE = 'index';
	const KEY = 'decks';
	let dbp: Promise<IDBDatabase> | null = null;
	const db = () =>
		(dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
			const req = idb.open(name, 1);
			req.onupgradeneeded = () => req.result.createObjectStore(STORE);
			req.onsuccess = () => {
				const d = req.result;
				// Let a delete through ("Delete everything", from this tab or another): close, and reopen on the next use.
				d.onversionchange = () => {
					d.close();
					dbp = null;
				};
				resolve(d);
			};
			req.onerror = () => {
				dbp = null;
				reject(req.error);
			};
		}));
	const run = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) =>
		db().then(
			(d) =>
				new Promise<T>((resolve, reject) => {
					const tx = d.transaction(STORE, mode);
					const r = fn(tx.objectStore(STORE));
					tx.oncomplete = () => resolve(r.result);
					tx.onerror = tx.onabort = () => reject(tx.error ?? r.error);
				}),
		);
	return {
		load: () => run<SavedDeckIndex | undefined>('readonly', (s) => s.get(KEY)).then((v) => v ?? null),
		save: (saved) => run('readwrite', (s) => s.put(saved, KEY)).then(() => {}),
	};
}
