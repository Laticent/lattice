/**
 * The vault's public shapes. Design: engineering/decisions/2026-11-22-local-first-drive-storage.md §6.2.
 *
 * A vault is shaped like a folder: paths, file bytes, and one small record per path. Studio code calls a
 * vault and never asks which host it is on. Slice 1 ships the interface and its browser and memory
 * backings; no caller uses it yet.
 */

/** What a file is, derived from its extension unless the writer names it. */
export type Kind = 'markdown' | 'image' | 'video' | 'audio' | 'font' | 'document' | 'stylesheet' | 'json' | 'yjs' | 'text' | 'file';

/** One live file. `id` is stable across moves; `revision` counts every change to this path. */
export interface Entry {
	readonly path: string;
	readonly id: string;
	readonly kind: Kind;
	/** Byte length of the stored file. */
	readonly bytes: number;
	/** Hex SHA-256 of the stored bytes (after text normalization). */
	readonly sha256: string;
	/** Milliseconds since the epoch, from the vault's clock. */
	readonly mtime: number;
	readonly revision: number;
	/** Only in a `list(…, { tombstones: true })` result: the path was removed or moved away. */
	readonly deleted?: true;
	/** The startup scan found this file's bytes missing or different from its record; a read refuses it. */
	readonly damaged?: true;
	/** Only on a tombstone a `remove` left in the Trash: when its bytes are purged (ms since the epoch). Until then the
	 *  tombstone holds its blob and `restore` brings the file back. A move's tombstone, and a purged one, have none. */
	readonly purgeAt?: number;
}

/** The index's record for a path: an entry, a tombstone, or an entry the startup scan found damaged. */
/** The index's record. `deleted` marks a tombstone, kept so sync can carry the delete; `damaged` is set by the scan. */
export type Rec = Entry;

export type Op = 'write' | 'move' | 'remove';

/**
 * One line of the sync journal (§6.4). `seq` is the store's own order. `sha256` is null for a remove.
 * A move carries `from`; its `path` is the destination.
 *
 * `baseRevision` is the revision of the live file the change replaced: for a write or a remove, the
 * file at `path` (0 when there was none, including a path whose last record is a tombstone); for a
 * move, the file at `from`. It is what `Meta.baseRevision` is checked against.
 */
export interface JournalRecord {
	readonly seq: number;
	readonly path: string;
	readonly id: string;
	readonly op: Op;
	readonly baseRevision: number;
	readonly sha256: string | null;
	readonly from?: string;
}

export interface Meta {
	/** Override the kind the extension implies. */
	readonly kind?: Kind;
	/** Refuse the write (code `conflict`) unless the path is at this revision; 0 means "must not exist". */
	readonly baseRevision?: number;
}

export interface RemoveOptions {
	/** `false` erases at once, as a cache eviction should: the tombstone holds nothing and nothing can restore it.
	 *  Default `true`: the file goes to the Trash for the grace period (`TRASH_GRACE_MS`). */
	readonly trash?: boolean;
}

export interface PurgeOptions {
	/** Purge tombstones whose `purgeAt` is at or before this time. Default: now. `Infinity` empties the Trash. */
	readonly before?: number;
	/** Purge exactly these paths, when each holds a tombstone in the Trash, whatever its date ("Delete now"). `before` is
	 *  then ignored. */
	readonly paths?: readonly string[];
}

export interface Change {
	readonly op: Op;
	readonly path: string;
	readonly from?: string;
	/** The entry after the change; absent for a remove. */
	readonly entry?: Entry;
	/** `local`: this vault object made it. `remote`: another tab did. */
	readonly origin: 'local' | 'remote';
	/** The desktop vault only: the change came from the folder on disk, made outside the app (a file manager, an
	 *  editor, a sync client). A remove marked so is a file that went away, which may come back (`desktop.ts`). */
	readonly outside?: true;
}

export interface ListOptions {
	/** Every file beneath `dir`, not only its direct children. */
	readonly recursive?: boolean;
	/** Include tombstones (records with `deleted`). For the sync engine. */
	readonly tombstones?: boolean;
}

/** The interface every host backs (§6.2). */
export interface Vault {
	list(dir: string, options?: ListOptions): Promise<Entry[]>;
	/**
	 * The bytes. In the browser this is a file-backed Blob read lazily: read it (or copy it) before the
	 * path is rewritten or removed, because the old bytes are freed then and a later read of the Blob
	 * fails with the engine's NotReadableError.
	 */
	read(path: string): Promise<Blob>;
	write(path: string, data: Blob | string | Uint8Array | ArrayBuffer, meta?: Meta): Promise<Entry>;
	move(from: string, to: string): Promise<Entry>;
	/** Leaves a tombstone, so sync can carry the delete. The tombstone keeps the bytes for the grace period (the Trash),
	 *  unless `{ trash: false }`. */
	remove(path: string, options?: RemoveOptions): Promise<void>;
	/** Bring a file in the Trash back at its path: a new revision with its old id and bytes, journaled and heard as a
	 *  `write`. `not-found` when the path holds no tombstone in the Trash (never removed, moved away, or purged),
	 *  `exists` when a live file is at the path, `damaged` when its bytes are gone or torn. */
	restore(path: string): Promise<Entry>;
	/** Hear every change, from this tab and from others. Returns the unsubscribe. */
	watch(fn: (changes: Change[]) => void): () => void;
}

/** What the startup scan found. */
export interface RecoveryReport {
	/** Blobs journaled since the last scan that were found intact (hashed, or already read back intact by this handle). */
	readonly verified: number;
	/** Every path whose bytes are missing or do not match the journaled sha256 (this scan's finds and earlier ones), sorted. Reads of them fail with `damaged`. */
	readonly damaged: readonly string[];
	/** Stored blobs no entry pointed at (a write that crashed before its journal line), now deleted. */
	readonly orphans: number;
	/** Paths whose bytes could not be READ this scan (the read threw: not damage, so nothing is marked), sorted. The scan
	 *  stops just before the first journal record that names one, or names its bytes under another path, so the next scan
	 *  checks it, and every record after it,
	 *  again. A file that never reads keeps that tail of the journal untrimmed and re-hashed until it reads or is removed. */
	readonly unreadable: readonly string[];
}

/** A vault as a host opens it: the interface plus what the sync engine and tests need. */
export interface VaultHandle extends Vault {
	/** The last scan's report: the one at open, or under `scan: 'later'` the latest `recover()` (all zero until one
	 *  has run). */
	readonly recovery: RecoveryReport;
	/** Run the scan. It hashes without a lock and takes the exclusive lock only to mark and to sweep orphans, so it
	 *  never marks a file a write is changing and never deletes a blob a write has not committed. One at a time: a
	 *  call while a scan runs gets that scan. */
	recover(): Promise<RecoveryReport>;
	/** Journal records after `seq`, oldest first. */
	journal(afterSeq?: number): Promise<JournalRecord[]>;
	/** Drop journal records up to and including `seq` (the sync engine calls this once they are pushed).
	 *  A trimmed record is no longer re-hashed by the next startup scan, so this runs the scan first when `seq` is past
	 *  what a scan has checked, and never trims past it: records a scan has not checked stay. */
	trimJournal(throughSeq: number): Promise<void>;
	/** This device's id. Stored apart from every file, so a backup built from `list` + `read` never holds it. */
	deviceId(): Promise<string>;
	/** The next per-device sequence number, assigned under a lock so two tabs never get the same one. */
	nextSeq(): Promise<number>;
	/** Purge the Trash: free the bytes of every tombstone whose `purgeAt` is due (`before`, default now), oldest first,
	 *  under the exclusive lock. Returns how many were purged. The vault runs it itself at open and when idle. */
	purge(options?: PurgeOptions): Promise<number>;
	/** The bytes a tombstone in the Trash still holds, to show what it was (a deleted deck's title, a photo's record).
	 *  `not-found` when `path` holds nothing in the Trash, `damaged` when its bytes are gone. Read them at once: a purge
	 *  frees them. */
	readDeleted(path: string): Promise<Blob>;
	/** Resolves when every queued blob sweep has finished. */
	settled(): Promise<void>;
	close(): void;
}

export type VaultErrorCode = 'not-found' | 'exists' | 'conflict' | 'invalid-path' | 'damaged' | 'unavailable';

export class VaultError extends Error {
	readonly code: VaultErrorCode;
	constructor(code: VaultErrorCode, message: string) {
		super(message);
		this.name = 'VaultError';
		this.code = code;
	}
}
