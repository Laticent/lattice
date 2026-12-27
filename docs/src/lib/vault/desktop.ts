/**
 * The desktop vault: the vault interface over the real `Feybon/` folder on disk (design: engineering/decisions/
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
import { type BlobStore, defaultLocks, type Locks } from './backing';
import { openVault, VAULT_LOCK } from './core';
import { type MemoryIndexStore, memoryIndex } from './memory';
import { isTextPath, normalizePath, sha256, toBytes } from './path';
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
	/** Erase one of the Studio's own files, under `.feybon/` only (Rust refuses any other); a missing file is fine. */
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
	/** How long a file must stay missing before reconcile turns it into a vault remove. Default
	 *  `OUTSIDE_DELETE_GRACE_MS`. */
	readonly outsideDeleteGraceMs?: number;
}

/**
 * A file that vanishes from the folder becomes a vault remove only after it has stayed missing this long. A sync client
 * swapping a file, a folder still being copied in or a drive coming back can hide a file for a while, and a remove is
 * not free: the open Studio drops a removed deck's checkpoints, chat and comments (StudioShell, DECK_LIST_EVENT).
 */
export const OUTSIDE_DELETE_GRACE_MS = 5 * 60_000;

/** iCloud Drive's "Optimize Mac Storage" replaces an evicted `Decks/a.md` with `Decks/.a.md.icloud`. The file is still
 *  the person's, only not downloaded: the placeholder's real path, or null for any other name. */
export function evictedPath(path: string): string | null {
	const m = /^(.*\/)?\.(.+)\.icloud$/.exec(path);
	return m ? `${m[1] ?? ''}${m[2]}` : null;
}

const COPIED_KEY = 'desktop:copiedFromBrowser';
const isLive = (r: Rec | undefined): r is Rec => !!r && !r.deleted;
const blobOf = (b: Uint8Array) => new Blob([b as Uint8Array<ArrayBuffer>]);
const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;
/** Rust's refusal to replace a file the index does not know: a person's file, which the next reconcile adopts. */
const asConflict = (path: string) => (err: unknown): never => {
	if (String((err as Error)?.message ?? err).includes('vault: exists:')) throw new VaultError('conflict', `vault: a file the vault does not know is at ${path}`);
	throw err;
};
const isInternal = (path: string) => path.startsWith('.feybon/');
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Open the desktop vault over `commands`. */
export async function openDesktopVault(opts: DesktopOpenOptions): Promise<DesktopVault> {
	const cmd = opts.commands;
	const locks = opts.locks ?? defaultLocks();
	const { root } = await cmd.open();

	// ── The index: a memory index, saved whole after every change ───────────────────────────────────────────────
	const saved = parseSaved(await cmd.indexLoad());
	const disk = new Map<string, Seen>(Object.entries(saved.disk));
	let saving: Promise<void> = Promise.resolve();
	let index: MemoryIndexStore;
	const save = (): Promise<void> => {
		const text = JSON.stringify({ v: 1, seq: index.seq, records: [...index.records.values()], log: index.log, meta: Object.fromEntries(index.meta), disk: Object.fromEntries(disk) } satisfies Saved);
		saving = saving.catch(() => {}).then(() => cmd.indexSave(text));
		return saving;
	};
	/** Bytes a write handed the blob store, until its commit puts them on disk. */
	const staged = new Map<string, Uint8Array>();
	/** Paths whose new bytes `reconcile` read from disk: the commit records them without writing them back. */
	const adopting = new Map<string, Seen>();
	/** For an adopting path whose bytes store as other bytes (CRLF or a BOM, stored LF): the sha they store as. Only a
	 *  record with that sha may replace the person's file, never another write that reaches the path meanwhile. */
	const adoptingAs = new Map<string, string>();
	let stashed: Set<string> | null = null;
	const stash = async () => (stashed ??= new Set(await cmd.stashNames()));

	/** Every live path whose file on disk holds `sha`, as the index last saw the folder. One may be gone since: a file
	 *  moved inside the folder keeps its old path live through the delete grace (followups.d/4566-p2), so a reader tries
	 *  each in turn. */
	const livePaths = (sha: string): string[] => {
		const out: string[] = [];
		for (const r of live.values()) if (isLive(r) && r.sha256 === sha && disk.get(r.path)?.sha === sha) out.push(r.path);
		return out;
	};
	/** The bytes of the first of `livePaths(sha)` that still reads, or null. */
	const readLive = async (sha: string): Promise<Uint8Array | null> => {
		for (const at of livePaths(sha)) {
			try {
				return await cmd.read(at);
			} catch {
				/* gone from disk since: try the next */
			}
		}
		return null;
	};
	/** True while the file at `path` still has the size and mtime reconcile read it at. */
	const unchanged = async (path: string, seen: Seen): Promise<boolean> => {
		const now = (await cmd.list(path.slice(0, Math.max(0, path.lastIndexOf('/'))))).find((f) => f.path === path);
		return !!now && now.bytes === seen.bytes && now.mtime === seen.mtime;
	};

	/** An adopted file whose bytes store as other bytes (a text file with CRLF or a BOM, stored LF: path.ts `toBytes`):
	 *  the person's file is known now, so its stored copy replaces it, unless it changed again since reconcile read it:
	 *  then the next pass reads it again. False when `r` is not that record. */
	const rewriteStored = async (r: Rec, took: Seen | undefined): Promise<boolean> => {
		const bytes = staged.get(r.sha256);
		if (!took || !bytes || adoptingAs.get(r.path) !== r.sha256) return false;
		if (!(await unchanged(r.path, took))) throw new VaultError('conflict', `vault: ${r.path} changed outside the app`);
		const st = await cmd.write(r.path, bytes, false).catch(asConflict(r.path));
		disk.set(r.path, { sha: r.sha256, bytes: st.bytes, mtime: st.mtime });
		return true;
	};

	/** The bytes for live record `r` that are not on disk at its path yet, put there: staged bytes, a file its own
	 *  move is vacating, the stash (a restore), or another live file with the same bytes. */
	const place = async (r: Rec, puts: readonly Rec[], moved: Set<string>): Promise<FileStat> => {
		const sha = r.sha256;
		const fresh = !disk.has(r.path);
		const bytes = staged.get(sha);
		if (bytes) return cmd.write(r.path, bytes, fresh).catch(asConflict(r.path));
		const vacated = puts.find((t) => t.deleted && t.purgeAt === undefined && t.sha256 === sha && !moved.has(t.path) && disk.get(t.path)?.sha === sha);
		if (vacated) {
			const st = await cmd.move(vacated.path, r.path).catch(asConflict(r.path));
			moved.add(vacated.path);
			disk.delete(vacated.path);
			return st;
		}
		if ((await stash()).has(sha)) return cmd.unstash(sha, r.path).catch(asConflict(r.path));
		const from = await readLive(sha);
		if (!from) throw new VaultError('damaged', `vault: no bytes for ${r.path}`);
		return cmd.write(r.path, from, fresh).catch(asConflict(r.path));
	};

	/** Take tombstone `r`'s file out of the folder: to the stash (the Trash), erased (the Studio's own bookkeeping), or
	 *  to the OS trash (a person's file dropped for good, never erased). */
	const drop = async (r: Rec, was: Seen) => {
		if (r.purgeAt !== undefined) {
			// The stash is named by the bytes; a file edited outside since the index last saw it holds others, so the
			// remove waits for reconcile to adopt the edit.
			const now = (await cmd.list(r.path.slice(0, Math.max(0, r.path.lastIndexOf('/'))))).find((f) => f.path === r.path);
			if (now && (now.bytes !== was.bytes || now.mtime !== was.mtime)) throw new VaultError('conflict', `vault: ${r.path} changed outside the app`);
			await cmd.stash(r.path, was.sha);
			(await stash()).add(was.sha);
		} else if (isInternal(r.path)) await cmd.delete(r.path);
		else await cmd.trash(r.path);
	};

	/** Make the folder match `puts` (the records one atomic change is about to commit). Live records first, so a move
	 *  renames the file its own tombstone is vacating before that tombstone erases anything. A file the index does not
	 *  know is never written over: that is a person's, and the change is refused (`conflict`) until reconcile adopts it. */
	const materialize = async (puts: readonly Rec[]) => {
		const moved = new Set<string>();
		for (const r of puts) {
			if (r.deleted) continue;
			const took = adopting.get(r.path);
			if (took?.sha === r.sha256) disk.set(r.path, took);
			else if (await rewriteStored(r, took)) continue;
			else if (disk.get(r.path)?.sha !== r.sha256) {
				const st = await place(r, puts, moved);
				disk.set(r.path, { sha: r.sha256, bytes: st.bytes, mtime: st.mtime });
			}
		}
		for (const r of puts) {
			const was = disk.get(r.path);
			if (!r.deleted || moved.has(r.path) || !was) continue;
			await drop(r, was);
			disk.delete(r.path);
		}
		for (const r of puts) if (!r.deleted) staged.delete(r.sha256);
	};

	/** Two live paths one letter-case apart are one file on macOS and Windows: refuse the second (vault README, Paths). */
	const caseClash = (puts: readonly Rec[]) => {
		for (const r of puts) {
			if (r.deleted) continue;
			const low = r.path.toLowerCase();
			for (const o of live.values()) {
				if (isLive(o) && o.path !== r.path && o.path.toLowerCase() === low && !puts.some((p) => p.path === o.path && p.deleted)) {
					throw new VaultError('exists', `vault: ${o.path} differs from ${r.path} only in letter case`);
				}
			}
		}
	};

	index = memoryIndex(saved, {
		async beforeCommit(puts) {
			caseClash(puts);
			await materialize(puts);
		},
		async persist(puts) {
			try {
				await save();
			} catch (err) {
				// The change is undone in memory (memory.ts). The folder holds it already: mark what the index saw there as
				// stale, so the next reconcile reads those files again and adopts them, as after a crash.
				for (const r of puts ?? []) {
					const seen = disk.get(r.path);
					if (seen) disk.set(r.path, { ...seen, bytes: -1, mtime: -1 });
				}
				throw err;
			}
		},
	});
	const live = index.records;

	const blobs: BlobStore = {
		async put(sha, bytes) {
			staged.set(sha, new Uint8Array(bytes));
		},
		async get(sha) {
			const s = staged.get(sha);
			if (s) return blobOf(s);
			const at = await readLive(sha);
			if (at) return blobOf(at);
			if ((await stash()).has(sha)) return blobOf(await cmd.stashRead(sha));
			return null;
		},
		async delete(sha) {
			staged.delete(sha);
			const s = await stash();
			if (s.has(sha)) {
				const t = [...live.values()].find((r) => r.sha256 === sha);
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
	/** Make one file read from disk a vault change. A file that went away and came back with its bytes is a restore, so
	 *  it keeps its id and the Studio its history; anything else is a write. */
	const adoptOne = async (w: { path: string; bytes: Uint8Array; base: number; seen: Seen }) => {
		const was = live.get(w.path);
		if (was?.deleted && was.purgeAt !== undefined && was.sha256 === w.seen.sha) {
			staged.set(w.seen.sha, w.bytes);
			await core.restore(w.path);
		} else await core.write(w.path, w.bytes, { baseRevision: w.base });
	};
	const reconcileOnce = async (): Promise<ReconcileReport> => {
		// Read under the exclusive lock, so no Studio write is between its blob and its commit while the folder is
		// compared with the index; adopt after it, through the core, as ordinary writes.
		const plan = await locks.request(VAULT_LOCK, 'exclusive', async () => {
			const listed = await cmd.list('');
			const present = new Set<string>();
			const writes: { path: string; bytes: Uint8Array; base: number; seen: Seen }[] = [];
			for (const f of listed) {
				// An evicted file's placeholder: the file counts as present (never a remove), and the placeholder itself is not
				// adopted. A read fails until the person downloads it; then the next pass reads it again.
				const evicted = evictedPath(f.path);
				if (evicted !== null) {
					present.add(evicted);
					// What the index saw there is gone: the download, even with the same size and mtime, reads as a change.
					const seen = disk.get(evicted);
					if (seen) disk.set(evicted, { ...seen, bytes: -1, mtime: -1 });
					continue;
				}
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
				// A damaged record is read again whatever its stat says: its bytes were away (an evicted file) and are back.
				if (was && was.bytes === f.bytes && was.mtime === f.mtime && !live.get(path)?.damaged) continue;
				const bytes = await cmd.read(path).catch(() => null);
				if (!bytes) continue;
				const sha = await sha256(bytes);
				const rec = live.get(path);
				const seen = { sha, bytes: f.bytes, mtime: f.mtime };
				if (isLive(rec) && rec.sha256 === sha && !rec.damaged) disk.set(path, seen);
				else writes.push({ path, bytes, base: isLive(rec) ? rec.revision : 0, seen });
			}
			let gone = [...live.values()].filter((r) => isLive(r) && !present.has(r.path)).map((r) => ({ path: r.path, base: r.revision }));
			gone = guardMassRemoval(heldForGrace(gone, present), listed, root);
			for (const g of gone) disk.delete(g.path);
			return { writes, gone };
		});
		let adopted = 0;
		let removed = 0;
		for (const w of plan.writes) {
			adopting.set(w.path, w.seen);
			if (isTextPath(w.path)) {
				const stored = await sha256(await toBytes(w.path, w.bytes));
				if (stored !== w.seen.sha) adoptingAs.set(w.path, stored);
			}
			outside.add(w.path);
			try {
				await adoptOne(w);
				adopted++;
			} catch (err) {
				// `conflict`: the Studio wrote this path meanwhile, and its write stands; the next pass reads the file again.
				if (codeOf(err) !== 'conflict' && codeOf(err) !== 'exists') console.warn('[vault] could not adopt', w.path, err);
			} finally {
				adopting.delete(w.path);
				adoptingAs.delete(w.path);
				outside.delete(w.path);
			}
		}
		for (const g of plan.gone) {
			const rec = live.get(g.path);
			if (!isLive(rec) || rec.revision !== g.base) continue;
			outside.add(g.path);
			try {
				// A tombstone in the Trash, kept 7 days like any delete: the file may only be away (a sync client, a drive), and
				// if it comes back with its bytes it is restored under its id. Its bytes left with it: the stash holds nothing.
				await core.remove(g.path);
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

	// ── The grace before an outside delete becomes a remove ──────────────────────────────────────────────────────
	const graceMs = opts.outsideDeleteGraceMs ?? OUTSIDE_DELETE_GRACE_MS;
	const clock = opts.now ?? Date.now;
	/** When each missing path was first seen missing (this session: a restart starts its grace again). */
	const missingSince = new Map<string, number>();
	let graceTimer: ReturnType<typeof setTimeout> | undefined;
	function heldForGrace<G extends { path: string }>(gone: G[], present: ReadonlySet<string>): G[] {
		for (const p of [...missingSince.keys()]) if (present.has(p)) missingSince.delete(p);
		const t = clock();
		const due = gone.filter((g) => {
			const since = missingSince.get(g.path) ?? t;
			missingSince.set(g.path, since);
			return t - since >= graceMs;
		});
		for (const g of due) missingSince.delete(g.path);
		if (due.length < gone.length && graceTimer === undefined && !closed) {
			// Look again once the grace has run, even if the watcher hears nothing more.
			graceTimer = setTimeout(() => {
				graceTimer = undefined;
				if (!closed) void reconcile().catch(() => {});
			}, graceMs);
			(graceTimer as { unref?: () => void }).unref?.();
		}
		return due;
	}

	let closed = false;
	await reconcile();
	await core.recover();

	// ── The first run: copy the browser vault in ─────────────────────────────────────────────────────────────────
	let copied: CopyReport | null = null;
	if (opts.copyFrom && !index.meta.get(COPIED_KEY)) {
		let from: CopySource | null = null;
		try {
			from = await opts.copyFrom();
		} catch (err) {
			console.warn('[vault] the browser vault could not be opened to copy from; the next start tries again', err);
			copied = { done: false, copied: 0, kept: [], failed: 1 };
		}
		if (from) {
			copied = await copyIn(from, core, live);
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
			if (graceTimer !== undefined) clearTimeout(graceTimer);
			core.close();
		},
		list: (d, o) => core.list(d, o),
		read: (p) => core.read(p),
		write: (p, d, m) => core.write(p, d, m),
		move: (f, t) => core.move(f, t),
		remove: (p, o) => core.remove(p, o),
		restore: (p) => core.restore(p),
		watch(fn) {
			return core.watch((changes: Change[]) => fn(changes.map((c) => (c.origin === 'local' && outside.has(c.path) ? { ...c, origin: 'remote', outside: true } : c))));
		},
	};
	return vault;
}

/**
 * A folder partly present (a drive not mounted yet, a sync client part way through filling it) looks like a person
 * deleting many files at once, and the removes would reach every device through sync. So reconcile removes nothing
 * when the whole folder lists empty, and holds the removes of a top-level folder (the root's own files count as one)
 * that lists empty while two or more of its files vanished. Every other remove goes ahead, and a person deleting the
 * last file of a folder is heard. Held removes run once the folder lists files again, or when the Studio removes them.
 */
export function guardMassRemoval<G extends { path: string }>(gone: G[], listed: readonly FileStat[], root: string): G[] {
	if (!gone.length) return gone;
	if (!listed.length) {
		console.warn(`[vault] the folder ${root} lists empty; nothing is removed until it lists files again`);
		return [];
	}
	const top = (p: string) => (p.includes('/') ? p.slice(0, p.indexOf('/')) : '');
	const present = new Set(listed.map((f) => top(f.path)));
	const goneIn = new Map<string, number>();
	for (const g of gone) goneIn.set(top(g.path), (goneIn.get(top(g.path)) ?? 0) + 1);
	const kept = gone.filter((g) => present.has(top(g.path)) || goneIn.get(top(g.path)) === 1);
	if (kept.length < gone.length) console.warn(`[vault] ${gone.length - kept.length} remove(s) held in ${root}: their folder lists empty`);
	return kept;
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
