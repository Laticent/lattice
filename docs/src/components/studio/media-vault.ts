// The vault's first caller: Library photos and videos keep their BYTES in the storage vault, and only their
// metadata in the Workbench `assets` store. engineering/decisions/2026-11-22-local-first-drive-storage.md
// §6.2 and §10 slice 2; as built: engineering/decisions/2026-11-27-vault-slice-2-as-built.md.
//
// WHY THE BYTES MOVE. A media row used to hold its photo as a Blob (or, where an engine refused a Blob, an
// ArrayBuffer). Every metadata edit (a caption, a rename, a scope flip) rewrote that row, and on WebKit a
// rewrite with the Blob read back from the same row broke the photo, so `detachedBlob` copied every photo
// into memory before every edit. With the bytes in the vault, an edit writes a few hundred bytes of
// metadata and never touches the photo. And the vault is the folder that sync carries to Drive (slice 6).
//
// THE PATH IS THE FIRST RECORD'S ID: `Library/Images/<id>.<ext>`, `Library/Videos/<id>.<ext>`. The same bytes saved
// again under another name reuse that file (media-store `saveMedia`), so one file can back two records, and a delete
// removes it only with the last record that names it (asset-store `deleteAsset`). NOT ONE REVERT: undoing the reuse must
// keep that check (`removeMediaFiles`, and the move-back's) for at least a release, or deleting one of two records that
// share a file takes the other's photo (lib/drive-sync/README.md, "Undoing the one-file piece"). A photo's name can
// change (a rename keeps the old one as an alias) and its scope can flip, and neither should move bytes. A
// vault move rewrites only the index (its blobs are content-addressed), so giving the files human names
// when sync makes the folder visible is a cheap move, not a second migration.
//
// NO VAULT, NO MOVE. Where the vault cannot open, a photo is stored the old way, in its row, and every
// reader below still reads that. A row is one or the other: `vault` (a path) or `blob` / `data` (the bytes).
// This module is itself loaded on first use (media-store, asset-store, governance import it dynamically), and the
// vault behind it is imported on first use again, so the Studio's eager bundle carries none of either
// (check:route-budget, studio eagerJsGz).
import { defaultLocks, VAULT_LOCK } from '@/lib/vault/backing';
import { pinSharedVault, sharedVault } from '@/lib/vault/shared';

const codeOf = (err: unknown): string | undefined => (err as { code?: string } | null)?.code;

/** The one vault this tab's Studio shares (docs/src/lib/vault/shared.ts, which owns it since vault slice 2b). Opened on
 *  first use; null where the browser cannot hold one. */
export const studioVault = sharedVault;
/** Tests only: pin what `studioVault()` resolves (null = a host with no vault), or `undefined` to open normally. */
export const pinStudioVault = pinSharedVault;

const EXT: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
	'image/gif': 'gif',
	'image/avif': 'avif',
	'image/heic': 'heic',
	'video/mp4': 'mp4',
	'video/webm': 'webm',
	'video/quicktime': 'mov',
};

export const MEDIA_DIRS = { image: 'Library/Images', video: 'Library/Videos' } as const;
/** Each photo or video's record, for Drive sync to carry to other devices (media-sync.ts): `<dir>/<id>.json`. */
export const MEDIA_RECORD_DIR = '.feybon/media';

/** Where a media record's bytes live in the vault. */
export function mediaPath(id: string, kind: 'image' | 'video', mime: string): string {
	return `${MEDIA_DIRS[kind]}/${id}.${EXT[mime] ?? 'bin'}`;
}

/**
 * The bytes at `path`, typed `mime`. The vault hands back the file as stored (OPFS's `getFile()`, or the
 * IndexedDB row's Blob), which carries no type; `slice` adds one without reading the bytes, so a file-backed
 * Blob stays file-backed. Null when the vault or the file is gone: the shelf shows that card as unreadable, and
 * `unreadable` hears why (media-store `hydrate` warns with it).
 *
 * A FILE-BACKED BLOB DIES WITH ITS FILE (vault README, "A file-backed read"). A media file is never rewritten
 * in place (replacing a photo makes a new record), so the only way to kill one is to delete the photo, and a
 * deleted photo is not on the shelf.
 */
export async function vaultBlob(path: string, mime: string, unreadable?: (why: { noVault: true } | { err: unknown }) => void): Promise<Blob | null> {
	const v = await studioVault();
	if (!v) {
		unreadable?.({ noVault: true });
		return null;
	}
	try {
		const b = await v.read(path);
		return b.slice(0, b.size, mime);
	} catch (err) {
		unreadable?.({ err });
		return null;
	}
}

/** Remove a media file. A missing file or vault is not an error: the record is going either way. It goes to the vault's
 *  Trash for 7 days, unless `trash: false` (a file no record ever named, such as a save that failed). */
export async function removeVaultFile(path: string, options: { trash?: boolean } = {}): Promise<void> {
	const v = await studioVault();
	if (!v) return;
	await v.remove(path, options).catch((err) => {
		if (codeOf(err) !== 'not-found') throw err;
	});
}

/** The lock that keeps two tabs' moves (media-vault-move.ts) apart. */
export const MEDIA_LOCK = 'feybon-media-move';

/** Run `fn` under `MEDIA_LOCK`: across every tab where the browser has Web Locks, and within this tab otherwise
 *  (the vault's own fallback, `defaultLocks`), so a delete still waits for a move in the same tab. */
const mediaLocks = defaultLocks();
export function withMediaLock<T>(mode: 'shared' | 'exclusive', fn: () => Promise<T>): Promise<T> {
	return mediaLocks.request(MEDIA_LOCK, mode, fn);
}

/** The lock that keeps a save that reuses a file (the same bytes under a second name, media-store `saveMedia`) and a
 *  delete that removes one (`deleteAsset`) apart, so a delete never takes a file a new record is about to name. */
const mediaFileLocks = defaultLocks();
export function withMediaFiles<T>(fn: () => Promise<T>): Promise<T> {
	return mediaFileLocks.request(MEDIA_FILES_LOCK, 'exclusive', fn);
}
const MEDIA_FILES_LOCK = 'feybon-media-files';

/** Is this tab waiting for a lock of the photo files or of the vault that ANOTHER tab holds? Asked when a save was given
 *  up, to name that tab. False where the browser has no Web Locks or does not say. */
export async function anotherTabHolds(): Promise<boolean> {
	const locks = globalThis.navigator?.locks;
	if (!locks?.query) return false;
	// A lock nobody else asks for, held while we look: its holder's id is this tab's own.
	const mine = `feybon-who-am-i:${Math.random()}`;
	const look = async () => {
		const { held = [], pending = [] } = await locks.request(mine, () => locks.query());
		const me = held.find((l) => l.name === mine)?.clientId;
		const ours = (name = '') => name === MEDIA_FILES_LOCK || name === VAULT_LOCK || name.startsWith(`${VAULT_LOCK}:`);
		return pending.some((p) => p.clientId === me && ours(p.name) && held.some((h) => h.name === p.name && h.clientId !== me));
	};
	return Promise.race([look().catch(() => false), new Promise<boolean>((r) => setTimeout(r, 2000, false))]);
}

/**
 * A deleted photo's files (asset-store `deleteAsset`, after its row is gone). Its bytes go unless another record still
 * names them: one file can hold two records' bytes (the same photo added under two names, media-store `saveMedia`).
 * Checked under the lock a reusing save takes; a failed read of the records keeps the file (a leak, never a broken
 * photo). `rows` lists the records of its kind. Its record for Drive sync (media-sync.ts) goes too, so the engine moves
 * Drive's copy to the trash.
 */
export async function removeMediaFiles(row: { id: string; vault: string }, rows: () => Promise<readonly { vault?: unknown }[]>): Promise<void> {
	await withMediaFiles(async () => {
		const others = await rows().catch(() => null);
		if (others && !others.some((a) => a.vault === row.vault)) await removeVaultFile(row.vault);
	});
	await removeVaultFile(`${MEDIA_RECORD_DIR}/${row.id}.json`);
}

/** Empty the vault's Trash: every deleted deck and photo still held for its 7 days goes now (lib/vault/README.md, The
 *  Trash). A Workspace clear frees storage and Delete everything keeps its privacy promise, so each ends with this. */
export async function emptyVaultTrash(): Promise<void> {
	const v = await studioVault();
	if (!v) return;
	await v.purge({ before: Number.POSITIVE_INFINITY });
}

/** Remove every file in the media folders, whether or not a row names it: Clear Library and Delete everything. */
export async function clearMediaFolders(): Promise<void> {
	const v = await studioVault();
	if (!v) return;
	for (const dir of [...Object.values(MEDIA_DIRS), MEDIA_RECORD_DIR]) {
		for (const e of await v.list(dir).catch(() => [])) await v.remove(e.path).catch(() => {});
	}
}

/**
 * WHICH WAY LIBRARY PHOTOS GO: the undo path for vault slice 2 (owner's answer, 2026-11-27, on #3582).
 *
 * `'vault'` is the shipped direction: new photos are saved into the vault, and photos in rows move in at boot.
 * `'rows'` is the way back: new photos are saved in their rows as before slice 2, and photos in the vault move
 * BACK into their rows at boot (`media-vault-move.ts` `moveMediaOutOfVault`). Undoing slice 2 is two releases,
 * never one revert: first a release with `MEDIA_DIRECTION = 'rows'`, which puts every photo back as people open
 * the Studio; then the code revert. A revert alone would strand every moved photo at a vault path the old code
 * cannot read. And the revert keeps THIS READER (`vaultBlob`, `studioVault`, and media-store `hydrate`'s vault branch)
 * for one more release: a device that never opened the Studio during the `'rows'` release still has vault rows, and on
 * the pre-slice-2 code one such row breaks every deck's `asset:` photos (`refreshAssetUrls` throws on a row with no
 * blob). The checker's finding, 2026-11-27.
 *
 * `feybon-media-storage: rows` in localStorage turns the way back on for one browser: for support, and for the
 * e2e that proves the move-back on real engines.
 */
export const MEDIA_DIRECTION: 'vault' | 'rows' = 'vault';
export const MEDIA_DIRECTION_KEY = 'feybon-media-storage';

export function mediaDirection(): 'vault' | 'rows' {
	try {
		if (localStorage.getItem(MEDIA_DIRECTION_KEY) === 'rows') return 'rows';
	} catch {
		/* no localStorage: the shipped direction */
	}
	return MEDIA_DIRECTION;
}
