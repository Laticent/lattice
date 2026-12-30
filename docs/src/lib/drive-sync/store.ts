/**
 * Where the sync engine keeps its own state: the Drive id of each synced path, the changes feed's page token, and
 * the paths still to push. One record per Google account, so a switch of account starts clean.
 *
 * Browser: IndexedDB `feybon-sync`. Tests: memory. Never a vault file: the engine's state must not sync itself,
 * and every vault write lands in the journal the engine drains.
 */

/** What the engine knows about one synced path. */
export type Synced = {
	id: string;
	/** Drive's sha256 of the file as last seen there. */
	remote: string;
	/** The vault's sha256 of the same content (text paths are normalized on the way in, so the two can differ). */
	local: string;
	/** Drive's createdTime, for picking one file when two devices made the same path. */
	created: string;
	/** A mergeable file: Drive's revision id of the copy this device last merged or sent, where the walk stops (§6.3). */
	rev?: string;
};

export type SyncState = {
	v: 1;
	/** Drive's permissionId this state belongs to. */
	account: string;
	root: string | null;
	/** When this device chose the root (the engine's clock): a young root is checked again (engine ROOT_SETTLE_MS). */
	rootAt?: number;
	/** The changes feed's page token; null until the first full walk. */
	token: string | null;
	/** The vault journal's last seq this engine has read. */
	seq: number;
	files: Record<string, Synced>;
	/** Folder path ('' is the root) → Drive id. */
	folders: Record<string, string>;
	/** Drive-only head files (`heads/<device>.json`): path → id. */
	heads: Record<string, string>;
	/** Drive-only deck tombstones (`.feybon/deleted/<id>.json`): deck id → file id. */
	tombs: Record<string, string>;
	/** The tombstones this device uploaded: deck id → file id. Its own come back through the changes feed and are skipped. */
	ownTombs?: Record<string, string>;
	/** Reviews removed here because their file left Drive, not because they were answered: path → that file's id. */
	dropped?: Record<string, string>;
	/** Files over the big-media threshold that stay in Drive until opened (§6.3): path → what Drive holds. */
	remote: Record<string, { id: string; sha: string; bytes: number }>;
	/** Paths the journal named that are not on Drive yet. Kept, so trimming the journal loses none. */
	dirty: string[];
	/** The recovery point (S6c): every edit this browser saved before this time (the engine's clock) is in Drive. */
	savedAt?: number;
};

export const emptyState = (account: string): SyncState => ({ v: 1, account, root: null, token: null, seq: 0, files: {}, folders: {}, heads: {}, tombs: {}, remote: {}, dirty: [] });

export interface SyncStore {
	get(account: string): Promise<SyncState | null>;
	put(state: SyncState): Promise<void>;
	clear(account: string): Promise<void>;
}

export function memoryStore(): SyncStore {
	const m = new Map<string, string>();
	return {
		async get(a) {
			const s = m.get(a);
			return s ? (JSON.parse(s) as SyncState) : null;
		},
		async put(s) {
			m.set(s.account, JSON.stringify(s));
		},
		async clear(a) {
			m.delete(a);
		},
	};
}

export const SYNC_DB = 'feybon-sync';

export function idbStore(idb: IDBFactory = indexedDB): SyncStore {
	let dbP: Promise<IDBDatabase> | null = null;
	const db = () =>
		(dbP ??= new Promise<IDBDatabase>((resolve, reject) => {
			const r = idb.open(SYNC_DB, 1);
			r.onupgradeneeded = () => r.result.createObjectStore('state');
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => {
				dbP = null;
				reject(r.error);
			};
		}));
	const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
		const d = await db();
		return new Promise<T>((resolve, reject) => {
			const tx = d.transaction('state', mode);
			const req = fn(tx.objectStore('state'));
			tx.oncomplete = () => resolve(req.result);
			tx.onerror = () => reject(tx.error);
			tx.onabort = () => reject(tx.error);
		});
	};
	return {
		async get(a) {
			return ((await run('readonly', (s) => s.get(a))) as SyncState | undefined) ?? null;
		},
		async put(st) {
			await run('readwrite', (s) => s.put(st, st.account));
		},
		async clear(a) {
			await run('readwrite', (s) => s.delete(a));
		},
	};
}
