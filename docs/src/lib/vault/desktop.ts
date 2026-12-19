/**
 * The desktop vault: the vault interface over the real `Lattice/` folder on disk (design: engineering/decisions/
 * 2026-11-22-local-first-drive-storage.md §6.1, §6.2, slice 10). As built: `2026-12-19-vault-slice-10a-as-built.md`.
 *
 * THE FOLDER IS THE TRUTH. A deck is `Decks/<id>.md` under the folder, and a file a person edits, adds or deletes in
 * their file manager is a vault change that every watcher hears with `origin: 'remote'`, as an edit from another tab is.
 *
 * HOW. Every vault rule (ids, revisions, tombstones, the journal, the Trash, the startup scan) stays in the core
 * (`core.ts`), which this file opens over two stores that share one picture of the folder:
 *   - the INDEX keeps the core's records, journal and metadata in memory and saves them as one JSON file in the app's
 *     data folder (`vault_index_save`) after every change. Its `apply` also MATERIALIZES the change before it commits:
 *     a live record's bytes are written to its path (temporary sibling, renamed over), a move renames the file, a
 *     removed file moves to the stash (the Trash), a bookkeeping remove erases it;
 *   - the BLOBS are what the core asks for by SHA-256: bytes a write staged in memory until its commit, a live file
 *     whose bytes the index knows, or a stashed file. Deleting a blob never touches the folder: a stashed copy goes to
 *     the OS trash, and staged bytes are dropped.
 * So the folder holds exactly the live records, at their paths, and the core cannot tell it from the browser's blobs.
 *
 * OUTSIDE EDITS (`reconcile`). At open, and after every batch the folder watcher reports, the folder is listed. A file
 * whose size or mtime differs from what the index last saw is read and hashed; new bytes become a vault write (with
 * `baseRevision`, so a Studio write that landed meanwhile wins and the next pass reads again), a vanished file a remove.
 * The materialize step sees those bytes are already on disk and does not write them back.
 *
 * THE CRASH RULE. Files change first, the index after. A crash in between leaves a file the index does not know, which
 * the next open reads as an outside edit: the folder wins, as it should.
 */
import { type BlobStore, defaultLocks, dueInTrash, holds, type IndexStore, type Locks } from './backing';
import { openVault, VAULT_LOCK } from './core';
import { normalizePath, sha256 } from './path';
import { type Change, type JournalRecord, type Rec, VaultError, type VaultHandle } from './types';

/** One file in the folder: its vault path, length and modification time (ms since the epoch). */
export interface FileStat {
	readonly path: string;
	readonly bytes: number;
	readonly mtime: number;
}

/** The Tauri commands under the desktop vault (`desktop/src-tauri/src/vault.rs`), as `platform.js` `vaultHost()`
 *  supplies them. Paths are vault paths; Rust resolves them under the folder and refuses any that escape it. */
export interface DesktopCommands {
	open(): Promise<{ root: string }>;
	list(dir: string): Promise<FileStat[]>;
	read(path: string): Promise<Uint8Array>;
	/** Temporary sibling, flushed, renamed over the target. `mustBeNew`: refuse (`vault: exists:`) when a file is there. */
	write(path: string, bytes: Uint8Array, mustBeNew?: boolean): Promise<FileStat>;
	/** Refuses (`vault: exists:`) when `to` exists, unless it is `from` renamed in letter case on a case-blind disk. */
	move(from: string, to: string): Promise<FileStat>;
	/** Erase one of the Studio's own files, under `.lattice/` only (Rust refuses any other); a missing file is fine. */
	delete(path: string): Promise<void>;
	/** Send a person's file to the OS trash; a missing file is fine. */
	trash(path: string): Promise<void>;
	/** Move the file at `path` out of the folder into the stash, named `sha`. */
	stash(path: string, sha: string): Promise<void>;
	stashRead(sha: string): Promise<Uint8Array>;
	stashNames(): Promise<string[]>;
	/** Purge a stashed file: to the OS trash, as `name`. */
	stashDrop(sha: string, name: string): Promise<void>;
	/** Copy a stashed file back to `path`; refuses when a file is there. */
	unstash(sha: string, path: string): Promise<FileStat>;
	/** This folder's index (one per folder), or null on its first open. */
	indexLoad(): Promise<string | null>;
	indexSave(text: string): Promise<void>;
	/** Resolves with the vault paths that changed on disk since the last call; waits until there is one. */
	watchNext(): Promise<string[]>;
}

/** What the index last saw on disk at a path. */
type Seen = { sha: string; bytes: number; mtime: number };

/** The saved index. `v` bumps when the shape changes. */
type Saved = { v: 1; seq: number; records: Rec[]; log: JournalRecord[]; meta: Record<string, unknown>; disk: Record<string, Seen> };

export interface DesktopVault extends VaultHandle {
	/** The folder, as the OS spells it: for the Studio to say where decks live. */
	readonly root: string;
	/** Read the folder now and adopt what changed outside the app. Runs at open and on every watcher batch. */
	reconcile(): Promise<ReconcileReport>;
	/** What the first-run copy from the browser's vault did (null when it had already run, or there was nothing). */
	readonly copied: CopyReport | null;
}

export interface ReconcileReport {
	/** Files written or changed outside the app, now vault writes. */
	readonly adopted: number;
	/** Files deleted outside the app, now vault removes. */
	readonly removed: number;
}

export interface CopyReport {
	/** True once every file of the browser vault is in the folder (or kept, below), checked by hash. Until then the
	 *  copy runs again at every open and resumes where it stopped. */
	readonly done: boolean;
	readonly copied: number;
	/** Paths the folder already held with other bytes: the folder's copy stays (the browser's stays in its vault). */
	readonly kept: readonly string[];
	readonly failed: number;
}

/** A vault to copy from on the first run: the browser vault this app used before the folder. */
export type CopySource = { list: VaultHandle['list']; read: VaultHandle['read']; close?: () => void };

export interface DesktopOpenOptions {
	readonly commands: DesktopCommands;
	readonly locks?: Locks;
	readonly now?: () => number;
	/** The browser vault to copy into the folder once (first run). Its files are copied, never moved: it stays as the
	 *  backup. Null: there is no browser vault to copy. A throw: it could not be opened, and the next open tries again. */
	readonly copyFrom?: () => Promise<CopySource | null>;
	/** Listen to the folder watcher. Default true; tests drive `reconcile()` themselves. */
	readonly watch?: boolean;
	readonly purgeEveryMs?: number;
}

const COPIED_KEY = 'desktop:copiedFromBrowser';
const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));
const isLive = (r: Rec | undefined): r is Rec => !!r && !r.deleted;
const blobOf = (b: Uint8Array) => new Blob([b as Uint8Array<ArrayBuffer>]);
const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;
/** Rust's refusal to replace a file the index does not know: a person's file, which the next reconcile adopts. */
const asConflict = (path: string) => (err: unknown): never => {
	if (String((err as Error)?.message ?? err).includes('vault: exists:')) throw new VaultError('conflict', `vault: a file the vault does not know is at ${path}`);
	throw err;
};
const isInternal = (path: string) => path.startsWith('.lattice/');
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Open the desktop vault over `commands`. */
export async function openDesktopVault(opts: DesktopOpenOptions): Promise<DesktopVault> {
	const cmd = opts.commands;
	const locks = opts.locks ?? defaultLocks();
	const { root } = await cmd.open();

	// ── The index's state, in memory, saved whole after every change ────────────────────────────────────────────
	const saved = parseSaved(await cmd.indexLoad());
	const records = new Map<string, Rec>(saved.records.map((r) => [r.path, r]));
	const log: JournalRecord[] = saved.log;
	const meta = new Map<string, unknown>(Object.entries(saved.meta));
	const disk = new Map<string, Seen>(Object.entries(saved.disk));
	let seq = saved.seq;
	let saving: Promise<void> = Promise.resolve();
	const save = (): Promise<void> => {
		const text = JSON.stringify({ v: 1, seq, records: [...records.values()], log, meta: Object.fromEntries(meta), disk: Object.fromEntries(disk) } satisfies Saved);
		saving = saving.catch(() => {}).then(() => cmd.indexSave(text));
		return saving;
	};

	/** Bytes a write handed the blob store, until its commit puts them on disk. */
	const staged = new Map<string, Uint8Array>();
	/** Paths whose new bytes `reconcile` read from disk: the commit records them without writing them back. */
	const adopting = new Map<string, Seen>();
	let stashed: Set<string> | null = null;
	const stash = async () => (stashed ??= new Set(await cmd.stashNames()));

	/** A live path whose file on disk holds `sha`, if the index knows of one. */
	const liveWith = (sha: string): string | undefined => {
		for (const r of records.values()) if (isLive(r) && r.sha256 === sha && disk.get(r.path)?.sha === sha) return r.path;
		return undefined;
	};

	/** Make the folder match `puts` (the records one atomic change is about to commit). Live records first, so a move
	 *  renames the file its own tombstone is vacating before that tombstone erases anything. A file the index does not
	 *  know is never written over: that is a person's, and the change is refused (`conflict`) until reconcile adopts it. */
	const materialize = async (puts: readonly Rec[]) => {
		const moved = new Set<string>();
		for (const r of puts) {
			if (r.deleted) continue;
			const sha = r.sha256;
			const took = adopting.get(r.path);
			if (took?.sha === sha) {
				disk.set(r.path, took);
				continue;
			}
			if (disk.get(r.path)?.sha === sha) continue;
			const fresh = !disk.has(r.path);
			const bytes = staged.get(sha);
			let st: FileStat;
			if (bytes) st = await cmd.write(r.path, bytes, fresh).catch(asConflict(r.path));
			else {
				const vacated = puts.find((t) => t.deleted && t.purgeAt === undefined && t.sha256 === sha && !moved.has(t.path) && disk.get(t.path)?.sha === sha);
				if (vacated) {
					st = await cmd.move(vacated.path, r.path).catch(asConflict(r.path));
					moved.add(vacated.path);
					disk.delete(vacated.path);
				} else if ((await stash()).has(sha)) st = await cmd.unstash(sha, r.path).catch(asConflict(r.path));
				else {
					const from = liveWith(sha);
					if (!from) throw new VaultError('damaged', `vault: no bytes for ${r.path}`);
					st = await cmd.write(r.path, await cmd.read(from), fresh).catch(asConflict(r.path));
				}
			}
			disk.set(r.path, { sha, bytes: st.bytes, mtime: st.mtime });
		}
		for (const r of puts) {
			if (!r.deleted || moved.has(r.path)) continue;
			const was = disk.get(r.path);
			if (!was) continue;
			if (r.purgeAt !== undefined) {
				// The stash is named by the bytes; a file edited outside since the index last saw it holds others, so the
				// remove waits for reconcile to adopt the edit.
				const now = (await cmd.list(r.path.slice(0, Math.max(0, r.path.lastIndexOf('/'))))).find((f) => f.path === r.path);
				if (now && (now.bytes !== was.bytes || now.mtime !== was.mtime)) throw new VaultError('conflict', `vault: ${r.path} changed outside the app`);
				await cmd.stash(r.path, was.sha);
				(await stash()).add(was.sha);
			} else if (isInternal(r.path)) await cmd.delete(r.path);
			// A person's file is never erased: dropped for good, it still goes to the OS trash.
			else await cmd.trash(r.path);
			disk.delete(r.path);
		}
		for (const r of puts) if (!r.deleted) staged.delete(r.sha256);
	};

	/** Two live paths one letter-case apart are one file on macOS and Windows: refuse the second (vault README, Paths). */
	const caseClash = (puts: readonly Rec[]) => {
		for (const r of puts) {
			if (r.deleted) continue;
			const low = r.path.toLowerCase();
			for (const o of records.values()) {
				if (isLive(o) && o.path !== r.path && o.path.toLowerCase() === low && !puts.some((p) => p.path === o.path && p.deleted)) {
					throw new VaultError('exists', `vault: ${o.path} differs from ${r.path} only in letter case`);
				}
			}
		}
	};

	const index: IndexStore = {
		async get(path) {
			return clone(records.get(path));
		},
		async under(dir) {
			return [...records.values()].filter((r) => dir === '' || r.path.startsWith(`${dir}/`)).map(clone);
		},
		async apply(paths, plan) {
			const { puts, journal, result } = plan(paths.map((p) => clone(records.get(p))));
			caseClash(puts);
			const seenBefore = puts.map((r) => disk.get(r.path));
			await materialize(puts);
			const before = puts.map((r) => records.get(r.path));
			const [logLength, seqBefore] = [log.length, seq];
			for (const r of puts) records.set(r.path, clone(r));
			for (const j of journal) log.push({ ...j, seq: ++seq });
			try {
				await save();
			} catch (err) {
				// All or nothing (backing.ts): the change is undone in memory. The folder already holds it, and the next
				// reconcile adopts it from there, as after a crash.
				puts.forEach((r, i) => {
					const was = before[i];
					if (was) records.set(r.path, was);
					else records.delete(r.path);
				});
				// What the index last saw goes back too, so the next reconcile finds the file changed and adopts it.
				puts.forEach((r, i) => {
					const seen = seenBefore[i];
					if (seen) disk.set(r.path, seen);
					else disk.delete(r.path);
				});
				log.length = logLength;
				seq = seqBefore;
				throw err;
			}
			return result;
		},
		async mark(recs) {
			for (const r of recs) records.set(r.path, clone(r));
			await save();
		},
		async refs(sha) {
			let n = 0;
			for (const r of records.values()) if (holds(r) && r.sha256 === sha) n++;
			return n;
		},
		async purgeable(before, limit) {
			return dueInTrash([...records.values()], before, limit).map(clone);
		},
		async journal(after) {
			return log.filter((j) => j.seq > after).map(clone);
		},
		async trimJournal(through) {
			let i = 0;
			while (i < log.length && log[i].seq <= through) i++;
			log.splice(0, i);
			await save();
		},
		async getMeta<T>(key: string) {
			return clone(meta.get(key)) as T | undefined;
		},
		async setMeta(key, value) {
			meta.set(key, clone(value));
			await save();
		},
		async metaOnce<T>(key: string, make: () => T) {
			if (!meta.has(key)) {
				meta.set(key, make());
				await save();
			}
			return clone(meta.get(key)) as T;
		},
		async bump(key) {
			const n = ((meta.get(key) as number | undefined) ?? 0) + 1;
			meta.set(key, n);
			await save();
			return n;
		},
		close() {},
	};

	const blobs: BlobStore = {
		async put(sha, bytes) {
			staged.set(sha, new Uint8Array(bytes));
		},
		async get(sha) {
			const s = staged.get(sha);
			if (s) return blobOf(s);
			const at = liveWith(sha);
			if (at) {
				try {
					return blobOf(await cmd.read(at));
				} catch {
					/* gone from disk since: try the stash */
				}
			}
			if ((await stash()).has(sha)) return blobOf(await cmd.stashRead(sha));
			return null;
		},
		async delete(sha) {
			staged.delete(sha);
			const s = await stash();
			if (s.has(sha)) {
				const t = [...records.values()].find((r) => r.sha256 === sha);
				await cmd.stashDrop(sha, t ? nameOf(t.path) : sha);
				s.delete(sha);
			}
		},
		async names() {
			return [...new Set([...staged.keys(), ...(await stash())])];
		},
	};

	// The startup scan runs after the first reconcile (below), so a file edited outside while the app was closed is
	// adopted, not reported damaged.
	const core = await openVault({ blobs, index, locks, channel: null, now: opts.now, scan: 'later', purgeEveryMs: opts.purgeEveryMs });

	// ── Outside edits ────────────────────────────────────────────────────────────────────────────────────────────
	/** Paths a reconcile is writing or removing: their changes reach watchers as `remote`. */
	const outside = new Set<string>();
	const reconcileOnce = async (): Promise<ReconcileReport> => {
		// Read under the exclusive lock, so no Studio write is between its blob and its commit while the folder is
		// compared with the index; adopt after it, through the core, as ordinary writes.
		const plan = await locks.request(VAULT_LOCK, 'exclusive', async () => {
			const listed = await cmd.list('');
			const present = new Set<string>();
			const writes: { path: string; bytes: Uint8Array; base: number; seen: Seen }[] = [];
			for (const f of listed) {
				let path: string;
				try {
					path = normalizePath(f.path);
				} catch {
					continue; // a name no vault path can hold (a stray `:` or `?`): left alone, not adopted
				}
				present.add(path);
				// Spelled another way on disk (NFD, as HFS+ and some synced folders store names): the file is there, so its
				// record stays, but the vault reads and writes only its own spelling, so it is not adopted.
				if (path !== f.path) continue;
				const was = disk.get(path);
				if (was && was.bytes === f.bytes && was.mtime === f.mtime) continue;
				const bytes = await cmd.read(path).catch(() => null);
				if (!bytes) continue;
				const sha = await sha256(bytes);
				const rec = records.get(path);
				const seen = { sha, bytes: f.bytes, mtime: f.mtime };
				if (isLive(rec) && rec.sha256 === sha && !rec.damaged) disk.set(path, seen);
				else writes.push({ path, bytes, base: isLive(rec) ? rec.revision : 0, seen });
			}
			let gone = [...records.values()].filter((r) => isLive(r) && !present.has(r.path)).map((r) => ({ path: r.path, base: r.revision }));
			// An empty folder where the index knows files is a drive not mounted yet, or a folder emptied by a sync client
			// starting up, far more often than a person deleting everything: remove nothing, and say so.
			if (listed.length === 0 && gone.length > 0) {
				console.warn(`[vault] the folder ${root} is empty but the vault knows ${gone.length} file(s); nothing is removed`);
				gone = [];
			}
			for (const g of gone) disk.delete(g.path);
			return { writes, gone };
		});
		let adopted = 0;
		let removed = 0;
		for (const w of plan.writes) {
			adopting.set(w.path, w.seen);
			outside.add(w.path);
			try {
				await core.write(w.path, w.bytes, { baseRevision: w.base });
				adopted++;
			} catch (err) {
				// `conflict`: the Studio wrote this path meanwhile, and its write stands; the next pass reads the file again.
				if (codeOf(err) !== 'conflict' && codeOf(err) !== 'exists') console.warn('[vault] could not adopt', w.path, err);
			} finally {
				adopting.delete(w.path);
				outside.delete(w.path);
			}
		}
		for (const g of plan.gone) {
			const rec = records.get(g.path);
			if (!isLive(rec) || rec.revision !== g.base) continue;
			outside.add(g.path);
			try {
				// Its bytes are gone already (the person deleted it): nothing to keep in the Trash.
				await core.remove(g.path, { trash: false });
				removed++;
			} catch (err) {
				if (codeOf(err) !== 'not-found') console.warn('[vault] could not remove', g.path, err);
			} finally {
				outside.delete(g.path);
			}
		}
		if (plan.writes.length || plan.gone.length) await save();
		return { adopted, removed };
	};
	let reconciling: Promise<ReconcileReport> | null = null;
	let again = false;
	const reconcile = (): Promise<ReconcileReport> => {
		if (reconciling) {
			again = true;
			return reconciling;
		}
		reconciling = (async () => {
			let total = { adopted: 0, removed: 0 };
			do {
				again = false;
				const r = await reconcileOnce();
				total = { adopted: total.adopted + r.adopted, removed: total.removed + r.removed };
			} while (again && !closed);
			return total;
		})().finally(() => {
			reconciling = null;
		});
		return reconciling;
	};

	let closed = false;
	await reconcile();
	await core.recover();

	// ── The first run: copy the browser vault in ─────────────────────────────────────────────────────────────────
	let copied: CopyReport | null = null;
	if (opts.copyFrom && !meta.get(COPIED_KEY)) {
		let from: CopySource | null = null;
		try {
			from = await opts.copyFrom();
		} catch (err) {
			console.warn('[vault] the browser vault could not be opened to copy from; the next start tries again', err);
			copied = { done: false, copied: 0, kept: [], failed: 1 };
		}
		if (from) {
			copied = await copyIn(from, core, records);
			from.close?.();
		} else if (!copied) copied = { done: true, copied: 0, kept: [], failed: 0 };
		// Marked only once every file is in the folder, checked by hash; until then each open resumes the copy.
		if (copied.done) await index.setMeta(COPIED_KEY, Date.now());
	}

	// ── The watcher ──────────────────────────────────────────────────────────────────────────────────────────────
	if (opts.watch !== false) {
		void (async () => {
			while (!closed) {
				try {
					await cmd.watchNext();
				} catch (err) {
					// Superseded: another page took the watcher, so this one stops. Any other failure: wait, then listen again.
					if (String((err as Error)?.message ?? err).includes('superseded')) return;
					console.warn('[vault] the folder watcher failed; listening again shortly', err);
					await new Promise((r) => setTimeout(r, 5_000));
				}
				if (!closed) await reconcile().catch((err) => console.warn('[vault] reconcile failed', err));
			}
		})();
	}

	const vault: DesktopVault = {
		root,
		copied,
		reconcile,
		get recovery() {
			return core.recovery;
		},
		recover: () => core.recover(),
		journal: (s) => core.journal(s),
		trimJournal: (s) => core.trimJournal(s),
		deviceId: () => core.deviceId(),
		nextSeq: () => core.nextSeq(),
		purge: (o) => core.purge(o),
		readDeleted: (p) => core.readDeleted(p),
		settled: async () => {
			await core.settled();
			await saving.catch(() => {});
		},
		close() {
			closed = true;
			core.close();
		},
		list: (d, o) => core.list(d, o),
		read: (p) => core.read(p),
		write: (p, d, m) => core.write(p, d, m),
		move: (f, t) => core.move(f, t),
		remove: (p, o) => core.remove(p, o),
		restore: (p) => core.restore(p),
		watch(fn) {
			return core.watch((changes: Change[]) => fn(changes.map((c) => (c.origin === 'local' && outside.has(c.path) ? { ...c, origin: 'remote' } : c))));
		},
	};
	return vault;
}

function parseSaved(text: string | null): Saved {
	const empty: Saved = { v: 1, seq: 0, records: [], log: [], meta: {}, disk: {} };
	if (!text) return empty;
	try {
		const s = JSON.parse(text) as Partial<Saved>;
		if (s.v !== 1) return empty;
		return { v: 1, seq: s.seq ?? 0, records: s.records ?? [], log: s.log ?? [], meta: s.meta ?? {}, disk: s.disk ?? {} };
	} catch {
		// A torn or foreign index: start a new one. The folder is the truth, so every file is adopted again; ids are new.
		console.warn('[vault] the index could not be read; it is rebuilt from the folder');
		return empty;
	}
}

/**
 * Copy every live file of `from` into the folder. A path the folder's index has any record of, live or deleted, is
 * skipped: a live one with other bytes is the folder's (`kept`), and a deleted one is a deck the person removed since an
 * earlier, partial run, which must not come back. `done` only when every source file is in the folder with its bytes
 * (checked by sha256) or kept.
 */
async function copyIn(from: CopySource, to: VaultHandle, records: Map<string, Rec>): Promise<CopyReport> {
	let n = 0;
	let failed = 0;
	const kept: string[] = [];
	let entries: Awaited<ReturnType<CopySource['list']>>;
	try {
		entries = await from.list('', { recursive: true });
	} catch (err) {
		console.warn('[vault] the browser vault could not be listed; the next start tries again', err);
		return { done: false, copied: 0, kept, failed: 1 };
	}
	for (const e of entries) {
		const have = records.get(e.path);
		if (have) {
			if (isLive(have) && have.sha256 !== e.sha256) kept.push(e.path);
			continue;
		}
		try {
			const bytes = new Uint8Array(await (await from.read(e.path)).arrayBuffer());
			await to.write(e.path, bytes, { kind: e.kind, baseRevision: 0 });
			n++;
		} catch (err) {
			failed++;
			console.warn('[vault] could not copy', e.path, 'into the folder', err);
		}
	}
	// The check: every source file is now recorded in the folder, with the same bytes or kept on purpose.
	const unverified = entries.filter((e) => {
		const r = records.get(e.path);
		return !r || (isLive(r) && r.sha256 !== e.sha256 && !kept.includes(e.path));
	}).length;
	if (kept.length) console.warn(`[vault] ${kept.length} file(s) were already in the folder with other bytes; the folder's copy stays`, kept);
	return { done: failed === 0 && unverified === 0, copied: n, kept, failed: Math.max(failed, unverified) };
}
