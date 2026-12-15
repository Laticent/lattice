// Version history (checkpoints) storage — IndexedDB behind a synchronous cache.
//
// WHY THIS EXISTS. Checkpoints used to live in localStorage as full copies of the
// deck, 25 per deck, sharing a ~5 M character quota with every deck, chat and
// setting. Measured in real engines (engineering/decisions/2026-10-27-filo-undo-history.md
// §1): 25 checkpoints of a 134 KB deck do not fit WebKit's quota at all (WebKit counts
// two bytes per character, so it holds 18), and in every engine a write that hit the
// quota was swallowed, so "Saved version" silently saved nothing.
//
// THE SHAPE.
//   · Reads are synchronous, from an in-memory cache: about fifteen call sites, the
//     workspace backup and many tests read checkpoints synchronously.
//   · Each checkpoint is its own record, keyed [deckId, id]. Every change is ONE
//     read-modify-write transaction (add, then trim to the cap; or map; or delete), never
//     a blind write of a whole cached list. Two tabs on one deck therefore cannot erase
//     each other's versions, which a whole-list write would (last writer wins).
//   · After each transaction the cache takes the deck's list as the transaction left it,
//     and other tabs hear about it on a BroadcastChannel and re-read.
//   · Every change returns a Promise<boolean> that settles once the change is durable.
//     A caller that must not proceed on an unsaved undo (the Library's rename) awaits it.
//   · A failed write is REPORTED through `onCheckpointWriteError`, never swallowed. A
//     failed save stays in the cache, so it is restorable for the rest of the session.
//
// READS ONE DECK AT A TIME. Showing a deck loads only that deck's records
// (`hydrateDeckCheckpoints`). The whole store is read only by what needs all of it — the
// workspace backup and the Privacy & Data stats call `hydrateCheckpoints`. Reading every deck
// at boot cost a phone-speed boot about a second with 40 decks of 25 versions
// (engineering/decisions/2026-11-11-studio-storage-pointer-records.md §2).
//
// MIGRATION. Loading a deck moves its legacy `SNAP_PREFIX` localStorage list into
// IndexedDB, merged by id with anything already there, and deletes the localStorage key
// only after its transaction committed; the lists of decks this page never opens move once
// the page is idle. Until a deck's read finishes, a deck with no cached list falls back to
// its legacy list, so a returning author never sees an empty history.
//
// NO INDEXEDDB (private modes, a database that will not open, tests without
// fake-indexeddb): the module reads and writes localStorage as the Studio always did,
// and a failed write is reported there too.
//
// This is slice 0 of the Filo plan. Filo (slice 6) later turns checkpoints into marks.

/** `slides`: the deck's rendered slide count when the version was saved, so the Version history row
 *  need not parse every version to show it. Absent on versions saved before it existed, and dropped
 *  from a restored backup (`importStudioState`), so the row then counts from `source`. */
export type Checkpoint = { id: string; ts: number; label: string; source: string; slides?: number; pinned?: true };

export const SNAP_PREFIX = 'lattice-studio-snap-'; // + deckId → Checkpoint[] (legacy localStorage key; exported for the storage-overlay drift test)
export const SNAP_CAP = 25; // keep the most recent N per deck
/** The newest SNAP_CAP versions, plus every PINNED one: the "Before the Drive edit" version a review of an outside
 *  edit saves (outside-review.ts, §6.4 of the local-first storage design: "it never falls out of the 25-version cap"). */
export function capped(newest: Checkpoint[]): Checkpoint[] {
	let kept = 0;
	return newest.filter((c) => c.pinned || kept++ < SNAP_CAP);
}

const DB_NAME = 'lattice-studio-versions';
const DB_VERSION = 1;
const STORE = 'checkpoints'; // records: Checkpoint & { deckId }, keyPath [deckId, id]

type Backend = 'idb' | 'local';
type Rec = Checkpoint & { deckId: string };
/** `read`: a deck's stored versions could not be read (twice in a row); its history shows only what this
 *  page holds until a read succeeds.
 *  `save`: a version the author made did not persist. `migrate`: a legacy list could not
 *  move yet (it stays in localStorage and is retried next load). `clear`: Clear all did not
 *  reach IndexedDB. `save` and `read` are told to the author when they happen. */
export type CheckpointWriteError = { deckId: string; error: unknown; kind: 'save' | 'migrate' | 'clear' | 'read' };

const cache = new Map<string, Checkpoint[]>();
let backend: Backend = typeof indexedDB === 'undefined' ? 'local' : 'idb';
let hydrated = false;
let hydration: Promise<void> | null = null;
let dbPromise: Promise<IDBDatabase> | null = null;
let dbOpenFailed = false; // the database never opened: hydration falls back to localStorage
// Bumped by a clear (here or in another tab). A hydration or change that started before it
// does not write what it read into the cache, so a Clear all is never undone by a read
// already in flight. (Writes need no guard: IndexedDB runs read-write transactions on one
// store in the order they were created, so a write issued before the clear lands before it.)
let generation = 0;
const inflight = new Map<string, number>(); // deckId → transactions not yet settled
// Decks whose stored list is in the cache. A page reads only the decks it shows: the boot used to
// read every version of every deck, and that read cost a phone-speed boot about a second with 40
// decks (engineering/decisions/2026-11-11-studio-storage-pointer-records.md §2).
const deckLoaded = new Set<string>();
const deckLoading = new Map<string, Promise<void>>();
const deckReadReported = new Set<string>(); // decks whose failed read was reported once this session
const deckReadWanted = new Set<string>(); // a caller that wants a failure reported joined a quiet read of this deck
let legacySweepScheduled = false;
let sweepEpoch = 0; // bumped by a test reset: a sweep scheduled before it does nothing
const deckGeneration = new Map<string, number>(); // bumped when a deck is dropped: a change issued before it must not refill the cache
let pending = new Set<Promise<unknown>>();
let channel: BroadcastChannel | null = null;
const changeListeners = new Set<() => void>();
const errorListeners = new Set<(e: CheckpointWriteError) => void>();

// ── localStorage (legacy + fallback) ────────────────────────────────────────

function lsRead(deckId: string): Checkpoint[] | null {
	try {
		const v = localStorage.getItem(SNAP_PREFIX + deckId);
		return v ? (JSON.parse(v) as Checkpoint[]) : null;
	} catch {
		return null;
	}
}
/** Returns the thrown error, or null on success. */
function lsWrite(deckId: string, list: Checkpoint[]): unknown {
	try {
		if (list.length) localStorage.setItem(SNAP_PREFIX + deckId, JSON.stringify(list));
		else localStorage.removeItem(SNAP_PREFIX + deckId);
		return null;
	} catch (e) {
		return e ?? new Error('localStorage write failed');
	}
}
function lsRemove(deckId: string): void {
	try {
		localStorage.removeItem(SNAP_PREFIX + deckId);
	} catch {
		/* storage unavailable — non-fatal */
	}
}
function lsLegacyDeckIds(): string[] {
	const ids: string[] = [];
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (k?.startsWith(SNAP_PREFIX)) ids.push(k.slice(SNAP_PREFIX.length));
		}
	} catch {
		/* storage unavailable */
	}
	return ids;
}
function hasLegacy(deckId: string): boolean {
	try {
		return localStorage.getItem(SNAP_PREFIX + deckId) !== null;
	} catch {
		return false;
	}
}

// ── IndexedDB ───────────────────────────────────────────────────────────────

function openDB(): Promise<IDBDatabase> {
	if (dbPromise) return dbPromise;
	const p = new Promise<IDBDatabase>((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, DB_VERSION);
		req.onupgradeneeded = () => {
			if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: ['deckId', 'id'] });
		};
		req.onsuccess = () => {
			const db = req.result;
			// A newer tab upgrading the schema, or the browser dropping the connection (a
			// known WebKit failure): let go, so the next transaction opens afresh instead of
			// failing for the rest of the session.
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
		req.onblocked = () => reject(new Error('checkpoint database blocked'));
	});
	p.catch(() => {
		dbOpenFailed = true;
	});
	dbPromise = p;
	return p;
}

type Tx = {
	/** Record a request's own error if it fails. */
	watch: (r: IDBRequest) => void;
	/** Wrap a request callback: an exception it throws aborts the transaction AND is kept as
	 *  the reason (IndexedDB would otherwise report a bare AbortError). */
	guard: (fn: () => void) => () => void;
};

/** One transaction. `run` issues its requests and returns a getter for the result. Rejects
 *  with the first real error, so a QuotaExceededError keeps its name. */
function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, h: Tx) => () => T): Promise<T> {
	return openDB().then(
		(db) =>
			new Promise<T>((resolve, reject) => {
				let firstError: unknown = null;
				const t = db.transaction(STORE, mode);
				const watch = (r: IDBRequest) => {
					r.onerror = () => {
						firstError ??= r.error;
					};
				};
				const guard = (fn: () => void) => () => {
					try {
						fn();
					} catch (e) {
						firstError ??= e;
						try {
							t.abort();
						} catch {
							/* already finished */
						}
					}
				};
				let result: () => T;
				try {
					result = run(t.objectStore(STORE), { watch, guard });
				} catch (e) {
					try {
						t.abort();
					} catch {
						/* already finished */
					}
					reject(e);
					return;
				}
				t.oncomplete = () => resolve(result());
				t.onabort = () => reject(firstError ?? t.error ?? new Error('checkpoint transaction aborted'));
			}),
	);
}

const deckRange = (deckId: string) => IDBKeyRange.bound([deckId, ''], [deckId, '￿']);
const strip = ({ deckId: _deckId, ...c }: Rec): Checkpoint => c;
const newestFirst = (list: Checkpoint[]) => [...list].sort((a, b) => b.ts - a.ts);

/**
 * Inside a transaction: read the deck's records, apply `edit` to the newest-first list,
 * write back only the difference, and trim to the cap. Returns a getter for the final list.
 */
function editDeck(store: IDBObjectStore, { watch, guard }: Tx, deckId: string, edit: (list: Checkpoint[]) => Checkpoint[]): () => Checkpoint[] {
	let final: Checkpoint[] = [];
	const all = store.getAll(deckRange(deckId));
	watch(all);
	all.onsuccess = guard(() => {
		const before = newestFirst((all.result as Rec[]).map(strip));
		const after = capped(newestFirst(edit(before)));
		const keep = new Set(after.map((c) => c.id));
		for (const c of before) if (!keep.has(c.id)) watch(store.delete([deckId, c.id]));
		const prev = new Map(before.map((c) => [c.id, c]));
		for (const c of after) {
			const old = prev.get(c.id);
			if (!old || old.source !== c.source || old.label !== c.label || old.ts !== c.ts) watch(store.put({ ...c, deckId }));
		}
		final = after;
	});
	return () => final;
}

function report(e: CheckpointWriteError): void {
	for (const fn of errorListeners) {
		try {
			fn(e);
		} catch {
			/* a listener's own failure must not hide the next one */
		}
	}
}

function notifyChanged(): void {
	for (const fn of changeListeners) {
		try {
			fn();
		} catch {
			/* one listener's failure must not hide the next one */
		}
	}
}

function track<T>(p: Promise<T>): Promise<T> {
	pending.add(p);
	p.finally(() => pending.delete(p)).catch(() => undefined);
	return p;
}

type Msg = { deckId: string } | { all: true };
function broadcast(msg: Msg): void {
	try {
		channel?.postMessage(msg);
	} catch {
		/* a closed channel only costs other tabs a stale list until they reload */
	}
}
function listen(): void {
	if (channel || typeof BroadcastChannel === 'undefined') return;
	channel = new BroadcastChannel(DB_NAME);
	channel.onmessage = (ev: MessageEvent<Msg>) => {
		const msg = ev.data;
		if ('all' in msg) {
			generation++;
			cache.clear();
			notifyChanged();
			return;
		}
		if (backend === 'local') {
			notifyChanged(); // reads go to localStorage, which is already current
			return;
		}
		void refreshDeck(msg.deckId);
	};
}

async function refreshDeck(deckId: string): Promise<void> {
	const gen = generation;
	try {
		const list = await tx('readonly', (s, { watch }) => {
			const r = s.getAll(deckRange(deckId));
			watch(r);
			return () => newestFirst((r.result as Rec[]).map(strip));
		});
		if (gen !== generation) return;
		if (list.length) cache.set(deckId, list);
		else cache.delete(deckId);
		notifyChanged();
	} catch {
		/* the next local change re-reads the deck anyway */
	}
}

/**
 * Run one change against a deck. The cache takes `optimistic` at once (reads stay
 * synchronous); once the transaction commits, it takes the list the database actually
 * holds, which also folds in any version another tab added meanwhile.
 */
function change(deckId: string, optimistic: Checkpoint[], edit: (list: Checkpoint[]) => Checkpoint[]): Promise<boolean> {
	listen();
	if (backend === 'local') {
		// Read-modify-write against localStorage itself, as the Studio always did, so two
		// tabs see each other's versions.
		const next = capped(newestFirst(edit(lsRead(deckId) ?? [])));
		const err = lsWrite(deckId, next);
		if (err) {
			report({ deckId, error: err, kind: 'save' });
			return Promise.resolve(false);
		}
		broadcast({ deckId });
		return Promise.resolve(true);
	}
	void hydrateDeckCheckpoints(deckId);
	if (optimistic.length) cache.set(deckId, capped(optimistic));
	else cache.delete(deckId);
	inflight.set(deckId, (inflight.get(deckId) ?? 0) + 1);
	const gen = generation;
	const dgen = deckGeneration.get(deckId) ?? 0;
	return track(
		tx('readwrite', (s, h) => editDeck(s, h, deckId, edit))
			.then(
				(final) => {
					if (gen === generation && dgen === (deckGeneration.get(deckId) ?? 0)) {
						// A deck whose legacy list has not migrated yet (a change made before its own read
						// landed) keeps showing that list; its migration commits it after this change.
						const legacy = lsRead(deckId);
						const shown = legacy ? capped(newestFirst([...final, ...legacy.filter((c) => !final.some((f) => f.id === c.id))])) : final;
						if (shown.length) cache.set(deckId, shown);
						else cache.delete(deckId);
						// The view showed the optimistic list; the committed one can hold more (versions the
						// deck's read skipped while this change was in flight, or another tab's).
						notifyChanged();
					}
					broadcast({ deckId });
					return true;
				},
				(error) => {
					// A database that will not open is not a lost write: fall back here, not only in a
					// hydration (a loaded deck runs none), so the cache — this version included — moves
					// to localStorage, and only a failure THERE is reported. `dbOpenFailed` is also set
					// by a REOPEN that fails (after another tab's upgrade closed the connection).
					if (dbOpenFailed) {
						// The cache, this change's optimistic list included, moves to localStorage (now, or
						// already when another change fell back first). Durable once that copy holds it: say
						// so, or a caller that waits on it (a rename's undo, an AI apply) refuses work that
						// was in fact saved.
						// Durable when re-applying this change to what localStorage holds changes nothing: the
						// change is in it. Not "localStorage equals this change's optimistic snapshot", which a
						// concurrent change to the same deck (a photo rename's source rewrite) makes false for
						// work that was saved.
						const failed = fallBackToLocal();
						if (failed.has(deckId)) return false;
						const stored = lsRead(deckId) ?? [];
						const again = capped(newestFirst(edit(stored)));
						return again.length === stored.length && again.every((c) => stored.some((s) => s.id === c.id && s.source === c.source && s.label === c.label));
					}
					report({ deckId, error, kind: 'save' });
					return false;
				},
			)
			.finally(() => {
				const n = (inflight.get(deckId) ?? 1) - 1;
				if (n) inflight.set(deckId, n);
				else inflight.delete(deckId);
			}),
	);
}

// ── Public API ──────────────────────────────────────────────────────────────

/** Checkpoints for a deck, newest first. Synchronous. */
export function readCheckpoints(deckId: string): Checkpoint[] {
	listen();
	if (backend === 'local') return lsRead(deckId) ?? [];
	const hit = cache.get(deckId);
	if (hydrated || deckLoaded.has(deckId)) return hit ?? [];
	void hydrateDeckCheckpoints(deckId);
	// Until the deck's own read lands, show its legacy list rather than an empty history.
	return hit ?? lsRead(deckId) ?? [];
}

/** Add one checkpoint as the newest. Settles true once it is durable. */
export function appendCheckpoint(deckId: string, cp: Checkpoint): Promise<boolean> {
	const add = (list: Checkpoint[]) => [cp, ...list.filter((c) => c.id !== cp.id)];
	return change(deckId, newestFirst(add(readCheckpoints(deckId))), add);
}

/** Replace a deck's whole list (a restore from backup into a deck with none). */
export function replaceCheckpoints(deckId: string, list: Checkpoint[]): Promise<boolean> {
	return change(deckId, newestFirst(list), () => list);
}

/** Rewrite every checkpoint's source through `fn` (a restore that renamed a photo). */
export function mapCheckpoints(deckId: string, fn: (source: string) => string): Promise<boolean> {
	const map = (list: Checkpoint[]) =>
		list.map((c) => {
			const source = fn(c.source);
			return source === c.source ? c : { ...c, source };
		});
	const cached = readCheckpoints(deckId);
	const optimistic = map(cached);
	if (backend === 'local' && optimistic.every((c, i) => c === cached[i])) return Promise.resolve(true);
	return change(deckId, optimistic, map);
}

/** Forget a deck's checkpoints (deck deleted). */
export function dropCheckpoints(deckId: string): Promise<boolean> {
	deckGeneration.set(deckId, (deckGeneration.get(deckId) ?? 0) + 1);
	cache.delete(deckId);
	lsRemove(deckId);
	if (backend === 'local') {
		broadcast({ deckId });
		return Promise.resolve(true);
	}
	return track(
		tx('readwrite', (s, { watch }) => {
			watch(s.delete(deckRange(deckId)));
			return () => undefined;
		}).then(
			() => {
				broadcast({ deckId });
				return true;
			},
			() => false,
		),
	);
}

let lastClear: Promise<boolean> = Promise.resolve(true);

/**
 * Forget every deck's checkpoints (Clear all / Delete everything), here and in other tabs.
 * Callers that reload afterwards await `checkpointsSettled()`; `lastCheckpointClear()`
 * says whether it reached the database.
 */
export function clearCheckpoints(): Promise<boolean> {
	listen();
	generation++;
	cache.clear();
	for (const id of lsLegacyDeckIds()) lsRemove(id);
	broadcast({ all: true });
	let p: Promise<boolean>;
	if (backend === 'idb') {
		p = tx('readwrite', (s, { watch }) => {
			watch(s.clear());
			return () => true;
		}).catch((error) => {
			report({ deckId: '*', error, kind: 'clear' });
			return false;
		});
	} else if (typeof indexedDB !== 'undefined') {
		// This page fell back to localStorage, but an earlier session may have stored
		// versions in IndexedDB. Delete that database too, or a later session that can open
		// it would bring the "deleted" history back.
		p = new Promise<boolean>((resolve) => {
			try {
				const req = indexedDB.deleteDatabase(DB_NAME);
				req.onsuccess = () => resolve(true);
				req.onerror = () => {
					report({ deckId: '*', error: req.error, kind: 'clear' });
					resolve(false);
				};
				req.onblocked = () => resolve(true); // completes once other tabs close it
			} catch (error) {
				report({ deckId: '*', error, kind: 'clear' });
				resolve(false);
			}
		});
	} else p = Promise.resolve(true);
	lastClear = track(p);
	return lastClear;
}

/** Whether the most recent clear reached the database. */
export function lastCheckpointClear(): Promise<boolean> {
	return lastClear;
}

/**
 * Bytes the IndexedDB-held checkpoint lists take (UTF-16 characters of their JSON), for
 * the Privacy & Data row. A deck whose legacy localStorage list still exists is left out:
 * the localStorage scan already counts that key.
 */
export function checkpointBytes(): number {
	let n = 0;
	for (const [id, list] of cache) if (!hasLegacy(id)) n += id.length + JSON.stringify(list).length;
	return n;
}

/** Resolves when every change issued so far has settled (or failed and been reported). */
export async function checkpointsSettled(): Promise<void> {
	while (pending.size) await Promise.allSettled([...pending]);
}

/**
 * Load EVERY deck's stored list into the cache and migrate every legacy localStorage list.
 * Idempotent. For what needs the whole store (the workspace backup, the Privacy & Data stats);
 * showing a deck needs only `hydrateDeckCheckpoints`, which `readCheckpoints` starts itself.
 */
export function hydrateCheckpoints(): Promise<void> {
	if (hydration) return hydration;
	listen();
	if (backend === 'local') {
		hydrated = true;
		hydration = Promise.resolve();
		return hydration;
	}
	const gen = generation;
	const dgens = new Map(deckGeneration);
	hydration = (async () => {
		let stored: Rec[];
		try {
			stored = await readStored(null).catch(() => readStored(null));
		} catch (error) {
			// The same policy as one deck's read: only a database that will not open moves the
			// session to localStorage. Any other failure REJECTS, so a backup says it could not read
			// the versions instead of saving a workspace without them (the cache holds only the
			// decks this page opened), and the next call tries again.
			if (dbOpenFailed) {
				fallBackToLocal();
				return;
			}
			hydration = null; // nothing else can start while this one is pending
			throw error;
		}
		if (fellBack()) return; // another read fell back meanwhile: localStorage is the store now
		if (gen === generation) adopt(stored, lsLegacyDeckIds(), (id) => (deckGeneration.get(id) ?? 0) !== (dgens.get(id) ?? 0));
		// else: cleared while the read was in flight, and what it read is gone
		hydrated = true;
		notifyChanged();
	})();
	return hydration;
}

/**
 * Load ONE deck's stored list into the cache and migrate its legacy list. Idempotent; settles at
 * once when the deck (or the whole store) is already loaded.
 */
export function hydrateDeckCheckpoints(deckId: string, opts: { quiet?: boolean } = {}): Promise<void> {
	if (backend === 'local' || hydrated || deckLoaded.has(deckId)) return Promise.resolve();
	// Always its own ranged read, even while a whole-store read is in flight: borrowing that promise
	// made this deck's load fail with it (and reject into callers that never expected it). The two
	// reads see the same records; `adopt` sets a deck's list from either.
	const running = deckLoading.get(deckId);
	if (running) {
		// Joining the idle sweep's quiet read: the author asked for this deck, so a failure is theirs to hear.
		if (!opts.quiet) deckReadWanted.add(deckId);
		return running;
	}
	listen();
	const gen = generation;
	const dgen = deckGeneration.get(deckId) ?? 0;
	const p = (async () => {
		let stored: Rec[];
		try {
			// One retry: a dropped connection (the WebKit failure `openDB` handles) fails the first
			// transaction and reopens for the next.
			stored = await readStored(deckId).catch(() => readStored(deckId));
		} catch (error) {
			// Only a database that will not open moves the session to localStorage. Any other failed
			// read leaves this deck unloaded (its legacy list still shows) and the next read tries again:
			// one deck's hiccup must not hide every other deck's history and copy every cached list into
			// the quota the deck sources share. It is said once, so the author knows the list is short.
			if (dbOpenFailed) fallBackToLocal();
			else if ((!opts.quiet || deckReadWanted.has(deckId)) && !deckReadReported.has(deckId)) {
				deckReadReported.add(deckId);
				report({ deckId, error, kind: 'read' });
			}
			return;
		} finally {
			deckLoading.delete(deckId);
			deckReadWanted.delete(deckId);
		}
		if (fellBack()) return; // another read fell back meanwhile: localStorage is the store now
		if (gen === generation) adopt(stored, hasLegacy(deckId) ? [deckId] : [], () => (deckGeneration.get(deckId) ?? 0) !== dgen);
		deckReadReported.delete(deckId);
		deckLoaded.add(deckId);
		notifyChanged();
		scheduleLegacySweep();
	})();
	deckLoading.set(deckId, p);
	return p;
}

/** Whether the session moved to localStorage. A function, not an inline test: after an `await`
 *  the answer can differ from the one TypeScript narrowed before it. */
function fellBack(): boolean {
	return backend === 'local';
}

/** One deck's records, or every record (`null`). */
function readStored(deckId: string | null): Promise<Rec[]> {
	return tx('readonly', (s, { watch }) => {
		const r = deckId === null ? s.getAll() : s.getAll(deckRange(deckId));
		watch(r);
		return () => r.result as Rec[];
	});
}

/**
 * Put what a read found into the cache, and migrate the legacy lists of `legacyIds`. `dropped`
 * says a deck was deleted after the read began: what the read found for it is gone.
 */
function adopt(stored: Rec[], legacyIds: string[], dropped: (id: string) => boolean): void {
	const byDeck = new Map<string, Checkpoint[]>();
	for (const r of stored) {
		const list = byDeck.get(r.deckId);
		if (list) list.push(strip(r));
		else byDeck.set(r.deckId, [strip(r)]);
	}
	for (const [id, list] of byDeck) {
		// A deck with a change in flight takes the list that change commits, which is newer.
		if (inflight.has(id) || dropped(id)) continue;
		cache.set(id, capped(newestFirst(list)));
	}
	for (const id of legacyIds) {
		if (dropped(id)) continue;
		const legacy = lsRead(id) ?? [];
		const merge = (list: Checkpoint[]) => [...list, ...legacy.filter((c) => !list.some((l) => l.id === c.id))];
		cache.set(id, capped(newestFirst(merge(cache.get(id) ?? []))));
		// Delete the legacy key only once its versions are committed to IndexedDB.
		track(
			tx('readwrite', (s, h) => editDeck(s, h, id, merge)).then(
				() => lsRemove(id),
				(error) => report({ deckId: id, error, kind: 'migrate' }),
			),
		);
	}
}

/** IndexedDB is unusable here: keep the legacy store, and carry over what this page put in the
 *  cache meanwhile. */
function fallBackToLocal(): Set<string> {
	const failed = new Set<string>();
	if (backend === 'local') return failed;
	backend = 'local';
	for (const [id, list] of cache) {
		const legacy = lsRead(id) ?? [];
		const err = lsWrite(id, capped(newestFirst([...list, ...legacy.filter((c) => !list.some((l) => l.id === c.id))])));
		if (err) {
			failed.add(id);
			report({ deckId: id, error: err, kind: 'save' });
		}
	}
	cache.clear();
	hydrated = true;
	notifyChanged();
	return failed;
}

/**
 * Legacy lists of decks this page never opens still move to IndexedDB, as the whole-store read
 * used to move them at boot: once, when the page is idle, one deck at a time.
 */
function scheduleLegacySweep(): void {
	if (legacySweepScheduled) return;
	legacySweepScheduled = true;
	const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
	const epoch = sweepEpoch;
	const run = async () => {
		for (const id of lsLegacyDeckIds()) {
			if (epoch !== sweepEpoch) return;
			// Quiet: a deck the author never opened must not raise a notice over the one they are on.
			await hydrateDeckCheckpoints(id, { quiet: true }).catch(() => undefined);
		}
	};
	if (idle) idle(() => void run(), { timeout: 5000 });
	else setTimeout(() => void run(), 2000);
}

/** Called after hydration and whenever another tab changes a list, so a view can re-read. */
export function onCheckpointsChanged(fn: () => void): () => void {
	if (hydrated || deckLoaded.size) queueMicrotask(fn);
	changeListeners.add(fn);
	return () => changeListeners.delete(fn);
}

/** Called whenever a checkpoint write fails. The Studio tells the author about `save` failures. */
export function onCheckpointWriteError(fn: (e: CheckpointWriteError) => void): () => void {
	errorListeners.add(fn);
	return () => errorListeners.delete(fn);
}

/** Test seam: start over as a fresh page would. */
export function __resetCheckpointStoreForTests(opts: { backend?: Backend } = {}): void {
	cache.clear();
	backend = opts.backend ?? (typeof indexedDB === 'undefined' ? 'local' : 'idb');
	hydrated = false;
	hydration = null;
	dbPromise?.then((db) => db.close()).catch(() => undefined);
	dbPromise = null;
	dbOpenFailed = false;
	generation = 0;
	inflight.clear();
	deckLoaded.clear();
	deckLoading.clear();
	legacySweepScheduled = false;
	sweepEpoch++;
	deckReadReported.clear();
	deckReadWanted.clear();
	deckGeneration.clear();
	pending = new Set();
	lastClear = Promise.resolve(true);
	channel?.close();
	channel = null;
	changeListeners.clear();
	errorListeners.clear();
}
