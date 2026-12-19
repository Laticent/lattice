/**
 * The vault core: every rule of §6.2 and §6.4 that does not depend on the host. A backing supplies a
 * `BlobStore` and an `IndexStore`; this file supplies ids, revisions, tombstones, the journal, the
 * cross-tab change feed and the startup scan.
 *
 * THE CRASH RULE. A write stores its bytes first, as a content-addressed blob, and then commits the index
 * record and the journal line in one atomic step. So after a crash at any point:
 *   - before the commit: the old record still stands and still names its own, untouched blob; the new
 *     blob is an orphan, and the startup scan deletes it;
 *   - after the commit: the record, the journal line and the blob all agree.
 * The startup scan hashes the blob of every path journaled since the last scan and compares it with the
 * last journaled sha256. A blob that is missing or different (storage evicted or corrupted it) marks the
 * path damaged: a read fails with `damaged` rather than returning wrong bytes, and the next write clears it.
 *
 * A LATER SCAN (`scan: 'later'`). Hashing every photo imported since the last scan took about 1.3 s on a phone
 * before the Studio could read its first slide (#3644). So a host may open the vault at once; the scan then runs
 * after `scanAfterMs` (when the browser is idle), or when the host calls `recover()`. Until it has run:
 *   - a read of bytes journaled since the last scan hashes them first. Which bytes is decided by blob (sha256), not by
 *     path, so a move in any tab keeps the check; it is decided before the blob is fetched, and a blob leaves the set
 *     only once it has been hashed intact, so a scan or a write that finishes mid-read cannot skip it;
 *   - a mismatch is never marked on what one read saw: the blob the record names NOW is fetched and hashed again under
 *     the exclusive lock (`confirm`), so a write that repaired the bytes, or a record that changed and changed back, is
 *     never marked damaged;
 *   - `trimJournal` runs the scan first when it would trim past what a scan has checked, and never trims past what a
 *     scan has checked (`verifiedSeq`), so no record leaves the journal unchecked.
 * The scan itself hashes each journaled blob once, without the lock (writes go on meanwhile), trusting only bytes this
 * handle read back, and takes the exclusive lock only to mark, through the same `confirm`, and to sweep orphans.
 *
 * THE TRASH (owner, 2026-12-14: "7 days"). A `remove` leaves a tombstone that HOLDS its blob until `purgeAt`, `graceMs`
 * after the delete, so `restore` can bring the file back. `refs` counts such a tombstone, so the blob sweep and the scan's
 * orphan sweep never free its bytes. A purge (the sweep, `purge()`) drops `purgeAt` from due tombstones, oldest first, and
 * frees each blob nothing else holds, under the exclusive lock. The tombstone itself stays, as before the Trash, so sync
 * can still carry the delete. A write that storage refuses for quota purges the oldest tombstones and tries again, until
 * it lands or the Trash is empty: no vault write fails while the Trash holds bytes it could give back.
 *
 * THE LOCK RULE. Writers hold the `lattice-vault` lock SHARED from their blob `put` to their commit. The
 * scan and the blob sweep hold it EXCLUSIVE, so neither can see a blob between its put and its commit and
 * mistake it for an orphan. Two writers storing the same new blob take a per-blob exclusive lock.
 */
import { type BlobStore, defaultLocks, holds, type IndexStore, type Locks, type Plan } from './backing';
import { kindOf, normalizePath, sha256, toBytes } from './path';
import { type Change, type Entry, type JournalRecord, type ListOptions, type Meta, type PurgeOptions, type Rec, type RecoveryReport, type RemoveOptions, VaultError, type VaultHandle } from './types';

/** How long a removed file stays in the Trash before its bytes are purged (owner, 2026-12-14). */
export const TRASH_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * The least a quota purge frees before it tries the write again. Chromium's OPFS writes reserve quota in chunks: a 1 KB
 * write through a sync access handle was refused with 600 KB free and accepted with 1.1 MB free (measured 2026-12-14,
 * Playwright Chromium, `Storage.overrideQuotaForOrigin`), so freeing only the write's own bytes leaves it refused.
 */
export const ROOM_FLOOR_BYTES = 1024 * 1024;
/** How many tombstones one purge pass reads at a time. */
const PURGE_BATCH = 64;

/** Storage refused a write for space: IndexedDB, OPFS and the worker all name it so (Firefox's legacy name too). */
export function isQuotaError(err: unknown): boolean {
	const name = (err as { name?: string } | null)?.name;
	return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/** A blob read that threw (an I/O error, memory for a large video): not damage, so `settle` marks nothing on it. */
class ReadFailed extends Error {
	constructor(readonly cause: unknown) {
		super('vault: a blob could not be read');
	}
}

export const VAULT_LOCK = 'lattice-vault';
const SEQ_LOCK = 'lattice-vault:seq';

export interface ChannelLike {
	postMessage(data: unknown): void;
	addEventListener(type: 'message', fn: (e: MessageEvent) => void): void;
	close(): void;
}

export interface OpenOptions {
	readonly blobs: BlobStore;
	readonly index: IndexStore;
	readonly locks?: Locks;
	/** Carries changes to the vault objects in other tabs (a BroadcastChannel). */
	readonly channel?: ChannelLike | null;
	readonly now?: () => number;
	readonly randomId?: () => string;
	/** Extra cleanup on close (a worker, a database). */
	readonly onClose?: () => void;
	/** When the startup scan runs: before `openVault` resolves (`'now'`, the default), or later (`'later'`): after
	 *  `scanAfterMs`, or when the host calls `recover()`. Until a later scan finishes, a read checks its own bytes. */
	readonly scan?: 'now' | 'later';
	/** Under `scan: 'later'`, start the scan this long after the open, when the browser is next idle. Omitted: only an
	 *  explicit `recover()` (or a `trimJournal`) runs it. */
	readonly scanAfterMs?: number;
	/** How long a removed file stays in the Trash. Default `TRASH_GRACE_MS` (7 days). */
	readonly graceMs?: number;
	/** Sweep the Trash this often, when the browser is idle, while the vault is open. Omitted: only at open (after the
	 *  startup scan) and on an explicit `purge()`. */
	readonly purgeEveryMs?: number;
}

function toEntry(r: Rec): Entry {
	const e: Entry = { path: r.path, id: r.id, kind: r.kind, bytes: r.bytes, sha256: r.sha256, mtime: r.mtime, revision: r.revision };
	const d = r.damaged ? { ...e, damaged: true as const } : e;
	return r.purgeAt !== undefined ? { ...d, purgeAt: r.purgeAt } : d;
}

/** A tombstone in the Trash: it still holds its blob, and `restore` can bring it back. */
const inTrash = (r: Rec | undefined): r is Rec & { deleted: true; purgeAt: number } => !!r && !!r.deleted && r.purgeAt !== undefined;

/** The record without its Trash mark: what a purge leaves, and what a restore starts from. */
function untrashed(r: Rec): Rec {
	const { purgeAt: _p, ...rest } = r;
	return rest;
}

const isLive = (r: Rec | undefined): r is Rec & { deleted?: undefined } => !!r && !r.deleted;

function childOf(dir: string, path: string, recursive: boolean): boolean {
	if (dir !== '' && !path.startsWith(`${dir}/`)) return false;
	return recursive || !path.slice(dir === '' ? 0 : dir.length + 1).includes('/');
}

/** Open a vault over a backing. The startup scan runs before it resolves, or later under `scan: 'later'`. */
export async function openVault(opts: OpenOptions): Promise<VaultHandle> {
	const { blobs, index } = opts;
	const locks = opts.locks ?? defaultLocks();
	const now = opts.now ?? Date.now;
	const randomId = opts.randomId ?? (() => crypto.randomUUID());
	const channel = opts.channel ?? null;
	const graceMs = opts.graceMs ?? TRASH_GRACE_MS;
	const listeners = new Set<(changes: Change[]) => void>();
	const doomed = new Set<string>();
	let sweeping: Promise<void> = Promise.resolve();
	let closed = false;

	const emit = (changes: Change[]) => {
		for (const fn of [...listeners]) {
			try {
				fn(changes);
			} catch (err) {
				console.error('[vault] a watch listener threw', err);
			}
		}
	};
	const publish = (changes: Change[]) => {
		emit(changes);
		if (channel && !closed) channel.postMessage({ type: 'lattice-vault', changes: changes.map((c) => ({ ...c, origin: 'remote' })) });
	};
	channel?.addEventListener('message', (e) => {
		const d = e.data as { type?: string; changes?: Change[] } | null;
		if (d?.type === 'lattice-vault' && Array.isArray(d.changes)) emit(d.changes);
	});

	/** Queue blobs for deletion once nothing names them; the sweep runs under the exclusive lock. */
	const release = (shas: Iterable<string | null | undefined>) => {
		let any = false;
		for (const s of shas) {
			if (s) {
				doomed.add(s);
				any = true;
			}
		}
		if (!any) return;
		sweeping = sweeping
			.then(() =>
				locks.request(VAULT_LOCK, 'exclusive', async () => {
					for (const s of [...doomed]) {
						doomed.delete(s);
						if ((await index.refs(s)) === 0) await blobs.delete(s);
					}
				}),
			)
			.catch((err) => console.error('[vault] blob sweep failed', err));
	};

	/** Store a blob, unless an intact copy is already there. True when it read the stored copy back and found it intact:
	 *  only then does this handle know the bytes in storage are good (a fresh put is trusted for this session, as the
	 *  open-time scan trusts writes made after it, but the next scan still hashes it). */
	const store = (sha: string, bytes: Uint8Array) =>
		locks.request(`${VAULT_LOCK}:blob:${sha}`, 'exclusive', async () => {
			const have = await blobs.get(sha);
			if (have && have.size === bytes.byteLength && (await sha256(new Uint8Array(await have.arrayBuffer()))) === sha) return true;
			await blobs.put(sha, bytes);
			return false;
		});

	/** The blobs to check for the journal after `since`: every sha256 ANY record there names, not only each path's last.
	 *  A scan held back by an unreadable path keeps that path's record in the tail, and its bytes may be shared with a path
	 *  rewritten since; checking only last bytes would drop them, and the unreadable path would be served torn (the checker
	 *  on 0ac7b504). A version no longer stored hashes to nothing and marks nothing: no live path names it. */
	const journaledSince = async (since: number) => {
		const records = await index.journal(since);
		const shas = new Set<string>();
		for (const r of records) if (r.sha256 !== null) shas.add(r.sha256);
		return { records, shas };
	};

	/** Blobs journaled since the last scan that nothing in this handle has found intact yet. Filled only under
	 *  `scan: 'later'`. A blob leaves it only once it has been hashed intact; a torn one stays, so a read that decided to
	 *  check it always does. */
	const pending = new Set<string>();
	/** Blobs this handle has READ from storage and hashed intact since it opened: the scan does not hash them again. */
	const intact = new Set<string>();
	/** The sha256 of the stored blob `sha`; null when it is missing or cannot be read (a blob freed mid-read throws). */
	const hashStored = async (sha: string, have?: Blob | null) => {
		try {
			const blob = have === undefined ? await blobs.get(sha) : have;
			return blob ? await sha256(new Uint8Array(await blob.arrayBuffer())) : null;
		} catch {
			return null;
		}
	};

	/**
	 * Settle one record; the caller holds the EXCLUSIVE lock, so nothing can free or rewrite its blob meanwhile. Fetch the
	 * blob the record names and hash it. Intact: the record and its bytes (a damaged mark is cleared). Missing, or bytes
	 * that hash to something else: the path is marked damaged and null comes back. A read that THROWS is not damage (an
	 * I/O error, memory for a large video): it rejects and marks nothing, so a passing error never condemns a good file.
	 */
	const settle = async (cur: Rec & { deleted?: undefined }): Promise<{ rec: Rec; blob: Blob } | null> => {
		let blob: Blob | null;
		let ok: boolean;
		try {
			blob = await blobs.get(cur.sha256);
			ok = !!blob && (await sha256(new Uint8Array(await blob.arrayBuffer()))) === cur.sha256;
		} catch (cause) {
			throw new ReadFailed(cause);
		}
		// Closed while the read was in flight: the index is the host's to close, so mark nothing (the checker on 91350582, L1).
		if (closed) throw new VaultError('unavailable', 'vault: closed');
		if (blob && ok) {
			intact.add(cur.sha256);
			pending.delete(cur.sha256);
			if (!cur.damaged) return { rec: cur, blob };
			const { damaged: _d, ...clean } = cur;
			await index.mark([clean]);
			return { rec: clean, blob };
		}
		// Torn or gone: no longer trusted, and every other path naming these bytes is checked when it is read.
		intact.delete(cur.sha256);
		pending.add(cur.sha256);
		if (!cur.damaged) await index.mark([{ ...cur, damaged: true }]);
		return null;
	};
	/** Settle one path as it stands now, under the exclusive lock. What a read saw outside the lock can be stale, so only
	 *  this (and the scan's own pass) marks. 'gone': the path has no live file now. */
	const confirm = (path: string) =>
		locks.request(VAULT_LOCK, 'exclusive', async (): Promise<{ rec: Rec; blob: Blob } | null | 'gone'> => {
			const cur = await index.get(path);
			if (!isLive(cur)) return 'gone';
			try {
				return await settle(cur);
			} catch (err) {
				// The reader gets the storage error itself, not the wrapper.
				throw err instanceof ReadFailed ? err.cause : err;
			}
		});

	let scanning: Promise<RecoveryReport> | null = null;
	/** Whether a scan has finished since this handle opened (true at once under `scan: 'now'`). */
	let scannedOnce = false;
	let scanTimer: ReturnType<typeof setTimeout> | undefined;
	let purgeTimer: ReturnType<typeof setInterval> | undefined;
	const recover = (): Promise<RecoveryReport> => {
		if (scanTimer !== undefined) {
			clearTimeout(scanTimer);
			scanTimer = undefined;
		}
		scanning ??= scan().finally(() => {
			scanning = null;
		});
		return scanning;
	};
	const scan = async (): Promise<RecoveryReport> => {
		const since = (await index.getMeta<number>('verifiedSeq')) ?? 0;
		const { records, shas } = await journaledSince(since);
		// By blob, not by path, as the read check is: a move during the scan keeps the bytes, so it cannot dodge the hash.
		// Hashed without the lock, so writes go on meanwhile; only `confirm` marks, under the lock.
		let verified = 0;
		const bad = new Set<string>();
		const unreadable: string[] = [];
		// The bytes each unreadable path names: the journal may hold them under ANOTHER path (the same file written twice), and
		// the scan must stop before that record too, or a later scan never checks them (the checker on 13a4ec61, finding 1).
		const unreadableShas = new Set<string>();
		for (const sha of shas) {
			if (closed) return vault.recovery;
			if (intact.has(sha) || (await hashStored(sha)) === sha) {
				intact.add(sha);
				// Only bytes found intact leave the read check: a torn blob stays pending, so a read never skips it.
				pending.delete(sha);
				verified++;
			} else bad.add(sha);
		}
		if (closed) return vault.recovery;
		// One exclusive span: settle every live path that names a bad blob, and every damaged path whose blob is intact
		// now, as the records stand under the lock (a move during the hashing above is seen here), then sweep orphans.
		const orphans = await locks.request(VAULT_LOCK, 'exclusive', async () => {
			const live = (await index.under('')).filter(isLive);
			const done = new Set<string>();
			// To a fixed point: settling a damaged path can find bytes this scan counted intact now torn (storage tore them
			// after this handle read them back). Then every other path naming them is settled too, in this span, so no
			// path is left unmarked behind a verifiedSeq that moved past it (the checker on 91350582, M1).
			for (let again = true; again; ) {
				again = false;
				for (const r of live) {
					if (closed) return 0;
					if (done.has(r.path) || (!bad.has(r.sha256) && !(r.damaged && intact.has(r.sha256)))) continue;
					done.add(r.path);
					try {
						if ((await settle(r)) === null && !bad.has(r.sha256)) {
							bad.add(r.sha256);
							if (shas.has(r.sha256)) verified--;
							again = true;
						}
					} catch (err) {
						// Closed mid-settle: the index may refuse us now, and nothing here is worth reporting (L1).
						if (closed) return 0;
						// A read error is not damage: leave the path for the next scan, which this one must not skip past.
						// A failure to MARK is a real fault, and the scan reports it.
						if (!(err instanceof ReadFailed)) throw err;
						unreadable.push(r.path);
						if (r.sha256) unreadableShas.add(r.sha256);
					}
				}
			}
			if (closed) return 0;
			// Orphans: blobs no live record and no tombstone in the Trash names. A write that crashed before its commit leaves
			// exactly one.
			const named = new Set((await index.under('')).filter(holds).map((r) => r.sha256));
			let n = 0;
			for (const name of await blobs.names()) {
				// Closed mid-sweep: stop before the index refuses us (the checker on 13a4ec61, finding 2).
				if (closed) return 0;
				if (!named.has(name)) {
					await blobs.delete(name);
					n++;
				}
			}
			if (closed) return 0;
			// Never backwards (another tab's scan may have checked further), and never past a path left unsettled: up to just
			// before the first record that names one, by path OR by its bytes, so one file that never reads does not hold back
			// the rest (M2), and bytes it shares with a later record stay in the next scan's tail.
			let last = records.length ? records[records.length - 1].seq : since;
			if (unreadable.length) {
				const held = new Set(unreadable);
				const first = records.find((r) => held.has(r.path) || (r.sha256 !== null && unreadableShas.has(r.sha256)));
				if (first) last = first.seq - 1;
			}
			const atNow = (await index.getMeta<number>('verifiedSeq')) ?? 0;
			if (closed) return 0;
			if (last > atNow) await index.setMeta('verifiedSeq', last);
			return n;
		});
		if (closed) return vault.recovery;
		if (unreadable.length) {
			unreadable.sort();
			console.warn(`[vault] ${unreadable.length} file(s) could not be read; the next scan checks them again`, unreadable);
		}
		// The report names every path still damaged, including ones an earlier scan marked.
		const damaged = (await index.under(''))
			.filter((r) => isLive(r) && r.damaged)
			.map((r) => r.path)
			.sort();
		const report = { verified, damaged, orphans, unreadable };
		vault.recovery = report;
		scannedOnce = true;
		return report;
	};

	/**
	 * Purge tombstones due by `before`, oldest first; with `need`, only until that many bytes have been freed (quota
	 * pressure). All under the exclusive lock, which every write, move, remove and restore excludes (they hold it shared),
	 * so what `purgeable` reads is what is there: a tombstone another tab restored, rewrote or purged first is simply not
	 * in it. A blob is freed only when nothing else holds it (`refs`). Returns how many it purged and the bytes it freed.
	 */
	/** Purge one Trash tombstone; the caller holds the exclusive lock. Returns the bytes it freed. */
	const purgeOne = async (t: Rec): Promise<number> => {
		let freed = 0;
		// The bytes go BEFORE the record changes: on a full disk the index may refuse even a put that shrinks a record, and
		// freeing the space first is what lets it land. `refs` still counts this tombstone, so 1 means nothing else holds
		// the bytes. A crash in between leaves a tombstone in the Trash naming missing bytes, which `restore` refuses as
		// `damaged` and the next sweep purges.
		if ((await index.refs(t.sha256)) <= 1 && (await blobs.get(t.sha256).catch(() => null))) {
			await blobs.delete(t.sha256);
			freed = t.bytes;
			intact.delete(t.sha256);
		}
		await index.mark([untrashed(t)]);
		return freed;
	};
	/** Purge the named paths that hold a tombstone in the Trash, whatever their date (a person's "Delete now"). */
	const purgePaths = (paths: readonly string[]) =>
		locks.request(VAULT_LOCK, 'exclusive', async () => {
			let purged = 0;
			for (const p of paths) {
				if (closed) break;
				const t = await index.get(normalizePath(p));
				if (!inTrash(t)) continue;
				await purgeOne(t);
				purged++;
			}
			return purged;
		});
	const purgeDue = (before: number, need = Number.POSITIVE_INFINITY) =>
		locks.request(VAULT_LOCK, 'exclusive', async () => {
			let purged = 0;
			let freed = 0;
			for (;;) {
				if (closed) break;
				const due = await index.purgeable(before, PURGE_BATCH);
				if (!due.length) break;
				for (const t of due) {
					if (closed || freed >= need) break;
					freed += await purgeOne(t);
					purged++;
				}
				if (freed >= need || due.length < PURGE_BATCH) break;
			}
			return { purged, freed };
		});
	let purging: Promise<number> | null = null;
	/** The Trash sweep: one at a time per handle; another tab's runs under the same exclusive lock. */
	const sweepTrash = (before?: number): Promise<number> => {
		if (before !== undefined) return purgeDue(before).then((r) => r.purged);
		purging ??= purgeDue(now())
			.then((r) => r.purged)
			.finally(() => {
				purging = null;
			});
		return purging;
	};
	/**
	 * Run a storage step; when storage refuses it for space, purge the oldest tombstones (the write's bytes, at least
	 * `ROOM_FLOOR_BYTES`, twice that each round) and run it again, until it lands or the Trash holds nothing more to give back. The step must hold no vault
	 * lock when it throws, since a purge takes the exclusive one.
	 */
	const withRoom = async <T>(bytes: number, step: () => Promise<T>): Promise<T> => {
		let need = Math.max(ROOM_FLOOR_BYTES, bytes);
		for (;;) {
			try {
				return await step();
			} catch (err) {
				if (!isQuotaError(err) || closed) throw err;
				const { purged } = await purgeDue(Number.POSITIVE_INFINITY, need);
				if (!purged) throw err;
				need *= 2;
			}
		}
	};

	const vault: VaultHandle & { recovery: RecoveryReport } = {
		recovery: { verified: 0, damaged: [], orphans: 0, unreadable: [] },

		async list(dir, options: ListOptions = {}) {
			const d = normalizePath(dir, { dir: true });
			const recs = await index.under(d);
			return recs
				.filter((r) => (options.tombstones ? true : !r.deleted) && childOf(d, r.path, !!options.recursive))
				.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
				.map((r) => (r.deleted ? { ...toEntry(r), deleted: true as const } : toEntry(r)));
		},

		async read(path) {
			const p = normalizePath(path);
			const unverified = pending;
			const rec = await index.get(p);
			if (!isLive(rec)) throw new VaultError('not-found', `vault: no file at ${p}`);
			if (rec.damaged) throw new VaultError('damaged', `vault: the bytes of ${p} are missing or do not match its record`);
			// Decided before the fetch: a write that stores these bytes in between has repaired them before the fetch runs.
			const check = unverified.has(rec.sha256);
			const blob = check ? await blobs.get(rec.sha256).catch(() => null) : await blobs.get(rec.sha256);
			if (check) {
				if (blob && (await hashStored(rec.sha256, blob)) === rec.sha256) {
					intact.add(rec.sha256);
					unverified.delete(rec.sha256);
					return blob;
				}
				// What this read saw may be stale: settle it on the bytes the record names now.
				const now = await confirm(p);
				if (now === 'gone') throw new VaultError('not-found', `vault: no file at ${p}`);
				if (!now) throw new VaultError('damaged', `vault: the bytes of ${p} are missing or do not match its record`);
				return now.blob;
			}
			if (!blob) throw new VaultError('damaged', `vault: the bytes of ${p} are missing`);
			return blob;
		},

		async write(path, data, meta: Meta = {}) {
			const p = normalizePath(path);
			const bytes = await toBytes(p, data);
			const sha = await sha256(bytes);
			const kind = meta.kind ?? kindOf(p);
			let readBack = false;
			const out = await withRoom(bytes.byteLength, () => locks.request(VAULT_LOCK, 'shared', async () => {
				readBack = await store(sha, bytes);
				try {
					return await index.apply([p], ([cur]): Plan<{ rec: Rec; old: Rec | undefined; changed: boolean }> => {
						// `revision` keeps counting through a tombstone; `liveBase` is what the change replaced (0: no live file).
						const base = cur?.revision ?? 0;
						const liveBase = isLive(cur) ? base : 0;
						if (meta.baseRevision !== undefined && liveBase !== meta.baseRevision) {
							throw new VaultError('conflict', `vault: ${p} is at revision ${liveBase}, not ${meta.baseRevision}`);
						}
						if (isLive(cur) && !cur.damaged && cur.sha256 === sha && cur.kind === kind) return { puts: [], journal: [], result: { rec: cur, old: cur, changed: false } };
						const rec: Rec = { path: p, id: isLive(cur) ? cur.id : randomId(), kind, bytes: bytes.byteLength, sha256: sha, mtime: now(), revision: base + 1 };
						return { puts: [rec], journal: [{ path: p, id: rec.id, op: 'write', baseRevision: liveBase, sha256: sha }], result: { rec, old: cur, changed: true } };
					});
				} catch (err) {
					release([sha]);
					throw err;
				}
			}));
			// `store` found these bytes intact in storage, or wrote them: either way this session's reads may trust them. Only
			// a read-back counts as intact for the scan; a fresh put is hashed by the next scan, as before.
			if (readBack) intact.add(sha);
			pending.delete(sha);
			if (!out.changed) return toEntry(out.rec);
			// The bytes it replaced: a live file's, or a Trash tombstone's (a write over a deleted path ends its grace).
			if ((isLive(out.old) || inTrash(out.old)) && out.old.sha256 !== sha) release([out.old.sha256]);
			const entry = toEntry(out.rec);
			publish([{ op: 'write', path: p, entry, origin: 'local' }]);
			return entry;
		},

		async move(from, to) {
			const a = normalizePath(from);
			const b = normalizePath(to);
			if (a === b) throw new VaultError('invalid-path', 'vault: a move needs two different paths');
			const out = await locks.request(VAULT_LOCK, 'shared', () =>
				index.apply([a, b], ([src, dst]) => {
					if (!isLive(src)) throw new VaultError('not-found', `vault: no file at ${a}`);
					if (isLive(dst)) throw new VaultError('exists', `vault: ${b} already exists`);
					const t = now();
					// A move is not a delete: its tombstone goes to no Trash (the moved file holds the bytes).
					const tomb: Rec = { ...src, mtime: t, revision: src.revision + 1, deleted: true };
					const { damaged: _d, ...moved } = { ...src, path: b, mtime: t, revision: (dst?.revision ?? 0) + 1 };
					const rec: Rec = src.damaged ? { ...moved, damaged: true } : moved;
					return {
						puts: [tomb, rec],
						journal: [{ path: b, from: a, id: src.id, op: 'move', baseRevision: src.revision, sha256: src.sha256 }],
						result: { rec, over: dst },
					};
				}),
			);
			// A move onto a deleted path ends that tombstone's grace: its bytes go unless something else holds them.
			if (inTrash(out.over) && out.over.sha256 !== out.rec.sha256) release([out.over.sha256]);
			const entry = toEntry(out.rec);
			publish([{ op: 'move', path: b, from: a, entry, origin: 'local' }]);
			return entry;
		},

		async remove(path, options: RemoveOptions = {}) {
			const p = normalizePath(path);
			const keep = options.trash !== false;
			// A tombstone is a small record, but on a full disk even it can be refused: room is made as for a write.
			const old = await withRoom(0, () => locks.request(VAULT_LOCK, 'shared', () =>
				index.apply([p], ([cur]) => {
					if (!isLive(cur)) throw new VaultError('not-found', `vault: no file at ${p}`);
					const t = now();
					const tomb: Rec = keep ? { ...cur, mtime: t, revision: cur.revision + 1, deleted: true, purgeAt: t + graceMs } : { ...cur, mtime: t, revision: cur.revision + 1, deleted: true };
					return { puts: [tomb], journal: [{ path: p, id: cur.id, op: 'remove', baseRevision: cur.revision, sha256: null }], result: cur };
				}),
			));
			// In the Trash the tombstone holds the bytes (`refs` counts it); erased, they go once nothing else names them.
			if (!keep) release([old.sha256]);
			publish([{ op: 'remove', path: p, origin: 'local' }]);
		},

		async restore(path) {
			const p = normalizePath(path);
			// Shared, as a write: no purge (exclusive) can free the bytes while they are checked and the record commits.
			const rec = await locks.request(VAULT_LOCK, 'shared', async () => {
				const cur = await index.get(p);
				if (isLive(cur)) throw new VaultError('exists', `vault: ${p} already exists`);
				if (!inTrash(cur)) throw new VaultError('not-found', `vault: nothing at ${p} to restore`);
				// The bytes, checked before the file comes back: a restore never brings back a file it cannot read.
				if (cur.damaged || (await hashStored(cur.sha256)) !== cur.sha256) throw new VaultError('damaged', `vault: the bytes of ${p} are missing or do not match its record`);
				return index.apply([p], ([again]) => {
					// Changed between the check and the commit (another tab restored, wrote or purged it): refuse, never guess.
					if (isLive(again)) throw new VaultError('exists', `vault: ${p} already exists`);
					if (!inTrash(again) || again.sha256 !== cur.sha256 || again.revision !== cur.revision) throw new VaultError('not-found', `vault: nothing at ${p} to restore`);
					const { deleted: _d, ...live } = untrashed(again);
					const back: Rec = { ...live, mtime: now(), revision: again.revision + 1 };
					return { puts: [back], journal: [{ path: p, id: back.id, op: 'write', baseRevision: 0, sha256: back.sha256 }], result: back };
				});
			});
			intact.add(rec.sha256);
			pending.delete(rec.sha256);
			const entry = toEntry(rec);
			publish([{ op: 'write', path: p, entry, origin: 'local' }]);
			return entry;
		},

		purge: (options: PurgeOptions = {}) => (options.paths ? purgePaths(options.paths) : sweepTrash(options.before)),

		async readDeleted(path) {
			const p = normalizePath(path);
			// Shared, as a read that must not race a purge: the bytes it hands back are the ones the tombstone holds.
			return locks.request(VAULT_LOCK, 'shared', async () => {
				const cur = await index.get(p);
				if (!inTrash(cur)) throw new VaultError('not-found', `vault: nothing at ${p} in the Trash`);
				const blob = await blobs.get(cur.sha256);
				if (!blob) throw new VaultError('damaged', `vault: the bytes of ${p} are missing`);
				return blob;
			});
		},

		watch(fn) {
			listeners.add(fn);
			return () => {
				listeners.delete(fn);
			};
		},

		recover,
		journal: (afterSeq = 0) => index.journal(afterSeq),
		// A record trimmed past what a scan has checked would leave the journal unchecked, so the scan runs first, and the
		// trim stops at what a scan has checked: a record written during that scan, or one it could not read, stays.
		trimJournal: async (throughSeq) => {
			if (!scannedOnce || throughSeq > ((await index.getMeta<number>('verifiedSeq')) ?? 0)) await recover();
			const checked = (await index.getMeta<number>('verifiedSeq')) ?? 0;
			const upTo = Math.min(throughSeq, checked);
			if (upTo > 0) await index.trimJournal(upTo);
		},
		deviceId: () => index.metaOnce('deviceId', randomId),
		nextSeq: () => locks.request(SEQ_LOCK, 'exclusive', () => index.bump('seq')),
		settled: async () => {
			let seen: Promise<void>;
			do {
				seen = sweeping;
				await seen;
			} while (seen !== sweeping);
		},
		close() {
			if (closed) return;
			closed = true;
			if (scanTimer !== undefined) clearTimeout(scanTimer);
			scanTimer = undefined;
			if (purgeTimer !== undefined) clearInterval(purgeTimer);
			purgeTimer = undefined;
			listeners.clear();
			channel?.close();
			index.close();
			opts.onClose?.();
		},
	};
	const idle = (globalThis as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
	const sweepQuietly = () => {
		if (!closed) void sweepTrash().catch((err) => console.error('[vault] the Trash sweep failed', err));
	};
	if (opts.purgeEveryMs !== undefined) {
		purgeTimer = setInterval(() => (idle ? idle(sweepQuietly, { timeout: 10_000 }) : sweepQuietly()), opts.purgeEveryMs);
		(purgeTimer as { unref?: () => void }).unref?.();
	}
	if (opts.scan === 'later') {
		// Read the journal only (no blob): which bytes a read must check until the scan runs.
		const since = (await index.getMeta<number>('verifiedSeq')) ?? 0;
		for (const sha of (await journaledSince(since)).shas) pending.add(sha);
		// User Timing, for the iOS present-memory probe (browser.ts says why): the open's last await is done.
		globalThis.performance?.mark?.('vault:journal');
		if (opts.scanAfterMs !== undefined) {
			// The startup Trash sweep rides with the later scan, so neither competes with the first slide's reads.
			const run = () => {
				if (!closed) void recover().then(sweepQuietly, (err) => console.error('[vault] the startup scan failed', err));
			};
			scanTimer = setTimeout(() => (idle ? idle(run, { timeout: 10_000 }) : run()), opts.scanAfterMs);
			// A Node test process need not wait for it.
			(scanTimer as { unref?: () => void }).unref?.();
		}
	} else {
		await recover();
		await sweepTrash();
	}
	return vault;
}

export type { JournalRecord };
