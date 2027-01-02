// The shared media library — photos and videos a person adds, either for every deck
// (`scope: 'library'`) or for one deck (`scope: <deckId>`). Decision note:
// engineering/decisions/2026-10-12-library-media-assets.md.
//
// Records live in the existing Workbench IndexedDB `assets` store as kind 'image' or 'video'.
// Their BYTES live in the storage vault (`media-vault.ts`, vault slice 2): a row holds `vault`, the
// file's path, and the reader hands back a `blob` read from there. Where the vault cannot open, and in a
// row written before slice 2 that the move has not reached yet, the row holds the bytes itself, as a
// `Blob` or an ArrayBuffer (`data`). Never a data URL: that is a 33% base64 inflation, and a video as a
// string would sit whole in memory.
//
// ONE NAME, ONE ASSET. A deck writes `asset:<name>`, so `<name>` has to mean exactly one
// thing. The generic store enforces `(kind, name)`; that is too weak here, because an image
// and a video would then share a name, and a deck-scoped asset would shadow a library one.
// `saveMedia` checks both kinds and both scopes inside the same transaction as the write
// (the reasoning in `asset-store.js` `putAsset` applies: a React snapshot goes stale, a
// transaction does not). A clash is REFUSED, never resolved by overwriting.

import { IMAGE_MIME, imageFormat } from '@laticent/lastra';
import { ASSET_STORE, openDB, reqAsPromise } from '@/components/studio/library/asset-db.js';
import { deleteAsset } from '@/components/studio/library/asset-store.js';
import { answerWithin } from '@/lib/answer-within';
// A DEFAULT import: a CommonJS leaf (docs/src/plugins/vite-cjs-lib-dev.mjs).
import limits from '../../../../lib/packages/limits.js';
import { cleanCaption } from './agent-assets';

// The vault's Studio module loads on first use: the Studio's eager bundle carries none of it (check:route-budget,
// studio eagerJsGz). A save, a read of a vault row and a refused save are the only paths that reach it.
const mediaVault = () => import('./media-vault');

export type MediaKind = 'image' | 'video';
/** `'library'` — every deck — or the id of the one deck that owns the asset. */
export type MediaScope = string;
export const LIBRARY_SCOPE: MediaScope = 'library';
/** The photos changed somewhere else: they arrived from another device through Drive sync (media-sync.ts), a window event
 *  in the tab that syncs and a BroadcastChannel of the same name for the others, or another tab of this browser saved,
 *  edited or deleted one (`tellMediaChanged`, the channel only). The shelf and the deck's photo map read the rows again. */
export const MEDIA_SYNCED_EVENT = 'feybon:media-synced';
/** This tab, on the media channel: a tab's own writes are already on its screen, so it does not re-read them. */
const MEDIA_TAB = Math.random().toString(36).slice(2);
/** Writes this close together go out as one message: an import or a restore saves photo after photo, and every message
 *  makes each open Library read all its rows again. */
const MEDIA_TELL_MS = 100;
let tellTimer: ReturnType<typeof setTimeout> | null = null;
/** Tell this browser's OTHER tabs that a photo was saved, edited or deleted here, so an open Library there shows it
 *  (#4264, "every view is live"). One message per burst of writes; this tab's own listeners skip it. */
export function tellMediaChanged(): void {
	if (tellTimer) return;
	tellTimer = setTimeout(() => {
		tellTimer = null;
		try {
			const ch = new BroadcastChannel(MEDIA_SYNCED_EVENT);
			ch.postMessage({ from: MEDIA_TAB });
			ch.close();
		} catch {
			// No BroadcastChannel: the other tabs read the rows again when they come back (focus).
		}
	}, MEDIA_TELL_MS);
}
/** Call `fn` whenever the photos change elsewhere: another device, or another tab. Returns the way to stop. */
export function onMediaSynced(fn: () => void): () => void {
	if (typeof window === 'undefined') return () => {};
	window.addEventListener(MEDIA_SYNCED_EVENT, fn);
	let ch: BroadcastChannel | null = null;
	try {
		ch = new BroadcastChannel(MEDIA_SYNCED_EVENT);
		// This tab's own writes are on its screen already (`tellMediaChanged`); Drive sync's message names no tab.
		ch.onmessage = (e: MessageEvent) => {
			if ((e.data as { from?: string } | null)?.from !== MEDIA_TAB) fn();
		};
	} catch {
		ch = null;
	}
	return () => {
		window.removeEventListener(MEDIA_SYNCED_EVENT, fn);
		ch?.close();
	};
}
/** The most one photo may be, on import and on restore. The two must agree, or a photo the Library
 *  accepted would be one a backup could never bring back (workspace-media.ts). Shared with the CLI (lib/packages/limits.js). */
export const MAX_MEDIA_FILE_BYTES: number = limits.MAX_MEDIA_FILE_BYTES;

export type MediaRecord = {
	id: string;
	kind: MediaKind;
	/** The `asset:<name>` a deck writes. Unique across both kinds and both scopes. */
	name: string;
	scope: MediaScope;
	blob: Blob;
	mime: string;
	bytes: number;
	width: number;
	height: number;
	/** The file name the person picked, before it was turned into `name`. */
	sourceName: string;
	/** False once the importer downscaled a photo; the stored pixels are not the camera's. A video is stored as given. */
	original: boolean;
	/** Video only: the length in milliseconds. */
	durationMs?: number;
	/** Video only: a small JPEG data URL of an early frame. A string, not a Blob, because it is a few KB and
	 *  a string stores in every engine, including a Safari private window that refuses a Blob. */
	poster?: string;
	/** Image only, and only on a record another device sent (`media-sync.ts`): a small JPEG data URL of a photo too big to
	 *  download until it is opened (§6.3, big media on open), so the shelf can show it while its bytes stay in Drive. */
	thumb?: string;
	/** A one-line description of what the picture shows, written by the chat the first time it
	 *  looked at the photo (agent-assets.ts). Tied to this record's bytes: replacing a photo is
	 *  delete-and-add, which makes a new record and so drops the caption. Optional and never
	 *  required by anything but the chat. */
	caption?: string;
	/** Earlier names, kept after a rename so `asset:<old>` in a deck still resolves here (the Avro
	 *  `aliases` idea). Names and aliases share one namespace. Absent on a record that was never renamed. */
	aliases?: string[];
	/** Who to credit. Read from the file's artist or copyright when the photo is added, or typed in the detail view. */
	credit?: string;
	/** When the picture was taken (`YYYY-MM-DD`). Read from the file when the photo is added, or typed. */
	taken?: string;
	/** A description the file itself carried (XMP, IPTC or EXIF), kept as a SUGGESTION: it is never used as alt
	 *  text until the person takes it as the description, because a file's own text can be a private note.
	 *  Absent when the file had none, or only a camera default. */
	fileCaption?: string;
	/** The file carried a GPS location when it was added. Only the fact is kept; the location was removed from the
	 *  stored bytes and is not stored anywhere. */
	hadLocation?: true;
	/** The web address the picture was imported from (web-image-import.ts): it came from ANOTHER SITE, through the
	 *  sealed picture frame, re-encoded. Kept so the Library can say so and credit the site. Absent on a photo the
	 *  person added from their own device. */
	webSource?: string;
	addedAt: number;
	/** Where the bytes live in the storage vault. Set on every photo saved where the vault opens; `blob` is
	 *  then read from that file. Absent on a row that holds its own bytes. */
	vault?: string;
	/** The vault entry's stable id (design §6.1: identity lives in ids, not paths). Kept beside `vault` so a later
	 *  slice that renames or moves the file (human names, deck folders, a rename from Drive) can resolve the row
	 *  by id and never has to rewrite every row: the inversion review's "second migration". */
	vaultId?: string;
};

/** A stored row: the record, minus `blob` when the bytes are elsewhere (`vault`) or a buffer (`data`). */
export type MediaRow = Omit<MediaRecord, 'blob'> & { blob?: Blob; data?: ArrayBuffer };

/** The most old names one photo keeps. A rename that would pass it is refused: dropping one would turn the decks
 *  that still write it into placeholders without a word. Shared with the `.feybon` reader (lib/packages/limits.js). */
export const MAX_ALIASES: number = limits.MAX_PHOTO_ALIASES;

/** Every name a deck may write for this record: its own and its aliases. */
export const namesOf = (m: Pick<MediaRecord, 'name' | 'aliases'>): string[] => [m.name, ...(m.aliases ?? [])];

export type NewMedia = Omit<MediaRecord, 'id' | 'addedAt' | 'vault' | 'vaultId'>;

export const KINDS: MediaKind[] = ['image', 'video'];

/** How long one step of a save may take (a file's write above all): a minute, and a second more for each megabyte. */
const saveStepSeconds = (bytes: number) => 60 + Math.ceil(bytes / 1_048_576);
/** How long a save waits for its turn at the files. Longer than one step of the largest file, which may be the one ahead of it. */
const TURN_SECONDS = 180;

/** The browser went silent while a file was added. The caller stops the batch here: what held this one holds the next one
 *  too. `about` says it with the file's name, which the step that stalled does not always know. */
export class MediaStalledError extends Error {
	constructor(readonly why: string) {
		super(`The file was not added: ${why}`);
	}
	about(fileName: string): string {
		return `${fileName} was not added: ${this.why}`;
	}
}
export const TRY_AGAIN = 'Try again. If it happens again, reload the page first.';
const storageSilent = () => new MediaStalledError(`this browser's storage stopped answering. ${TRY_AGAIN}`);

/** Every name the saved photos and videos answer to, for naming a new one. Read from the records alone, never the photos. */
export async function takenNames(): Promise<Set<string>> {
	return new Set((await answerWithin(listMediaRows(), 60, storageSilent)).flatMap(namesOf));
}

/** The opening words of a refusal this module raised — the UI shows it as is. */
export const MEDIA_REFUSAL_PREFIX = "Can't add —";

// Same shape as the `sample:` grammar in lib/core/remote-ref.js, minus the dot: one path
// segment of plain characters, so a name can never carry `..` or a scheme.
const NAME_OK = /^[a-z0-9][a-z0-9_-]*$/;

/** Is this a name a deck can write as `asset:<name>`? */
export function isMediaName(name: string): boolean {
	return NAME_OK.test(name);
}

/** A file name turned into a legal asset name: `Team Offsite (2).JPG` → `team-offsite-2`.
 *  Never empty — an unusable name falls back to the kind. */
export function mediaNameFromFile(fileName: string, kind: MediaKind): string {
	const stem = fileName.replace(/\.[^.]*$/, '');
	const slug = stem
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48)
		.replace(/-+$/g, '');
	return NAME_OK.test(slug) ? slug : kind;
}

/** What the leading bytes say a file is, for the five types the Library stores (the image library's one
 *  magic-number read, `@laticent/lastra` `imageFormat`). Null for anything else (HEIC and SVG included: the
 *  importer handles those by the type the browser reports). A file's own `type` comes from its extension, so a
 *  JPEG renamed `.png` claims to be a PNG; the bytes do not lie. */
export function sniffImageMime(b: Uint8Array): string | null {
	const format = imageFormat(b);
	return format && format !== 'svg' ? IMAGE_MIME[format] : null;
}

/** Does this MIME type name an ISO box file (MP4 or QuickTime), the kind `video-scrub.ts` can clean? WebM is not one. */
export const isIsoVideo = (mime: string): boolean => mime === 'video/mp4' || mime === 'video/quicktime';

/** The most a stored poster may be, in characters: a 160 px JPEG is a few KB. */
export const MAX_POSTER_CHARS = 120_000;
/** Is this a poster Feybon may put in an `<img src>`: a plain JPEG data URL of a sane size, and nothing else (no
 *  `https:` address that would fetch from a stranger's server, no SVG, no `javascript:`)? A poster in a backup or a
 *  saved chat thread is text from a file, so this is asked at every place it is read. */
export function isPosterDataUrl(v: unknown): v is string {
	return typeof v === 'string' && v.length <= MAX_POSTER_CHARS && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v);
}

/** What the leading bytes say a video is: MP4 or QuickTime (`ftyp`) and WebM (EBML header). Null for anything
 *  else. A video file's own `type` comes from its extension or the recorder, so the bytes decide, as for photos. */
export function sniffVideoMime(b: Uint8Array): string | null {
	const at = (i: number, s: string) => s.split('').every((ch, k) => b[i + k] === ch.charCodeAt(0));
	if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
	if (at(4, 'ftyp')) {
		// AVIF and HEIC pictures share the `ftyp` box; they are images, never clips.
		if (['avif', 'avis', 'heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].some((brand) => at(8, brand))) return null;
		return at(8, 'qt') ? 'video/quicktime' : 'video/mp4';
	}
	return null;
}

function newId(): string {
	return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Save a new asset. Refuses (rejects with a `MEDIA_REFUSAL_PREFIX` message, writing nothing)
 * when the name is illegal or when any image or video — in any scope — already holds it.
 * The check and the write share one readwrite transaction.
 */
export async function saveMedia(input: NewMedia, addedAt: number): Promise<MediaRecord> {
	const save: SaveRun = { gaveUp: false, moved: () => {}, undo: () => {} };
	const step = saveStepSeconds(input.blob.size);
	const work = (moved: (next?: number) => void) => {
		let next = step;
		save.moved = (waiting) => {
			next = waiting ? TURN_SECONDS : step;
			moved(next);
			// A save behind this one is not stuck while this one moves.
			for (const other of saves) if (other !== save) other.ahead?.();
		};
		save.ahead = () => moved(next);
		saves.add(save);
		return storeMedia(input, addedAt, save).finally(() => saves.delete(save));
	};
	const saved = await answerWithin(work, step, async () => {
		// Given up, it must not land later: the person is told it did not, and adds the file again.
		save.gaveUp = true;
		save.undo();
		const { anotherTabHolds } = await mediaVault();
		return (await anotherTabHolds()) ? new MediaStalledError('another Feybon tab is busy with the Library and has not finished. Close that tab, then try again.') : storageSilent();
	});
	tellMediaChanged();
	return saved;
}

/** One save as it runs. `gaveUp`: the person was told it failed, so it asks before each step and stops. `undo`: takes back
 *  the record being written. `moved`: a step is done; `ahead`: a save before it in this tab did one. */
type SaveRun = { gaveUp: boolean; moved: (waiting?: boolean) => void; ahead?: () => void; undo: () => void };
const saves = new Set<SaveRun>();
const giveUp = (save: SaveRun) => {
	if (save.gaveUp) throw new Error('saveMedia: given up');
};

async function storeMedia(input: NewMedia, addedAt: number, save: SaveRun): Promise<MediaRecord> {
	if (!isMediaName(input.name)) {
		throw new Error(`${MEDIA_REFUSAL_PREFIX} “${input.name}” isn't a usable asset name. Use lowercase letters, digits, - and _.`);
	}
	const id = newId();
	const roomless = () => new Error(`${MEDIA_REFUSAL_PREFIX} this browser has no room left to store photos or videos. Delete some photos, videos or other saved items and try again.`);
	const { mediaDirection, mediaPath, removeVaultFile, studioVault, withMediaFiles } = await mediaVault();
	// On the way back (`mediaDirection() === 'rows'`, the undo path) a new photo is saved in its row as before slice 2.
	const vault = mediaDirection() === 'vault' ? await studioVault() : null;
	if (vault) {
		// Bytes first, then the row. A tab that dies between the two leaks one file no row names (nothing sweeps
		// such files: media-vault-move.ts says why); a refused row (a name clash) deletes its file here.
		// ONE FILE, MANY NAMES: the same bytes already in the Library (the same photo added twice, under two names) are
		// not stored again; the new record names the file that holds them, so sync uploads them once. Under the media
		// files lock, so a delete never removes that file between this check and the row (`deleteAsset`).
		save.moved(true);
		return withMediaFiles(async () => {
			save.moved();
			giveUp(save);
			const twin = await sameBytes(vault, input.kind, input.mime, input.blob);
			save.moved();
			const path = twin?.path ?? mediaPath(id, input.kind, input.mime);
			let entryId: string;
			try {
				entryId = twin?.id ?? (await vault.write(path, input.blob)).id;
			} catch (err) {
				if (isQuota(err)) throw roomless();
				throw new Error(`${MEDIA_REFUSAL_PREFIX} this browser would not store that file. Try again, or open Feybon in a normal window.`);
			}
			try {
				save.moved();
				return await putMedia(input, id, addedAt, { vault: path, vaultId: entryId }, save);
			} catch (err) {
				// No record ever named it, and a quota refusal is often why: erased at once, never held in the Trash.
				if (!twin) await removeVaultFile(path, { trash: false }).catch(() => {});
				if (isRefusal(err)) throw err;
				if (isQuota(err)) throw roomless();
				throw new Error(`${MEDIA_REFUSAL_PREFIX} this browser would not store that file. Try again, or open Feybon in a normal window.`);
			}
		});
	}
	try {
		return await putMedia(input, id, addedAt, 'blob', save);
	} catch (first) {
		// A refusal of ours (a name clash) is the author's to fix: never retried, never reworded.
		if (isRefusal(first)) throw first;
		// A full disk is not a Blob problem, and a second attempt would only copy the bytes into memory
		// and fail the same way. Say what is true.
		if (isQuota(first)) throw roomless();
		// Some engines refuse to store a Blob at all: Safari in a private window answers
		// "UnknownError: Error preparing Blob/File data to be stored in object store" (reproduced on real
		// WebKit), while an ArrayBuffer stores fine. So the bytes go in as an ArrayBuffer and are rebuilt
		// into a Blob on the way out. A Blob stays the first choice: IndexedDB hands it back file-backed, so
		// a shelf of photos is not held in memory, and an ArrayBuffer is.
		try {
			giveUp(save);
			return await putMedia(input, id, addedAt, 'buffer', save);
		} catch (second) {
			if (isRefusal(second)) throw second;
			if (isQuota(second)) throw roomless();
			throw new Error(`${MEDIA_REFUSAL_PREFIX} this browser would not store that file. A private window often cannot; open Feybon in a normal window and try again.`);
		}
	}
}

/** A vault file in this kind's media folder, of this type, that a record names and that holds exactly these bytes. */
async function sameBytes(vault: { list(dir: string): Promise<readonly { path: string; id: string; sha256: string; bytes: number; deleted?: true; damaged?: true }[]> }, kind: MediaKind, mime: string, blob: Blob): Promise<{ path: string; id: string } | null> {
	const { MEDIA_DIRS, mediaPath } = await mediaVault();
	const ext = mediaPath('x', kind, mime).slice(mediaPath('x', kind, mime).lastIndexOf('.'));
	const files = (await vault.list(MEDIA_DIRS[kind]).catch(() => [])).filter((e) => !e.deleted && !e.damaged && e.bytes === blob.size && e.path.endsWith(ext));
	if (!files.length) return null;
	const named = new Set((await listMediaRows()).map((r) => r.vault).filter(Boolean));
	const live = files.filter((e) => named.has(e.path));
	if (!live.length) return null;
	const sha = await sha256Hex(new Uint8Array(await blob.arrayBuffer()));
	const hit = live.find((e) => e.sha256 === sha);
	return hit ? { path: hit.path, id: hit.id } : null;
}

async function sha256Hex(b: Uint8Array): Promise<string> {
	const d = await crypto.subtle.digest('SHA-256', b as BufferSource);
	return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const isRefusal = (e: unknown): boolean => e instanceof Error && e.message.startsWith(MEDIA_REFUSAL_PREFIX);
const isQuota = (e: unknown): boolean => (e as { name?: string } | null)?.name === 'QuotaExceededError';

/** One attempt: the name check and the write share one readwrite transaction. The bytes go in as a Blob, as
 *  an ArrayBuffer (`data`), or not at all when they are already in the vault (`{ vault }` names the file). */
async function putMedia(input: NewMedia, id: string, addedAt: number, bytes: 'blob' | 'buffer' | { vault: string; vaultId: string }, save: SaveRun): Promise<MediaRecord> {
	const asBuffer = bytes === 'buffer';
	const data = asBuffer ? await input.blob.arrayBuffer() : null;
	const db = await openDB();
	giveUp(save);
	const put = await new Promise<MediaRecord>((resolve, reject) => {
		const t = db.transaction(ASSET_STORE, 'readwrite');
		save.undo = () => {
			try {
				t.abort();
			} catch {
				/* past the point of undoing: the record is taken out below */
			}
		};
		const store = t.objectStore(ASSET_STORE);
		let refusal: Error | null = null;
		let stored: MediaRecord | null = null;
		t.oncomplete = () => resolve(stored as MediaRecord);
		t.onabort = () => reject(refusal || t.error || new Error('saveMedia: the save was rolled back'));
		t.onerror = () => reject(t.error || new Error('saveMedia: the save failed'));
		// Chained from each request's `onsuccess`, never awaited: an IndexedDB transaction
		// deactivates when control returns to the event loop (asset-store.js `putAsset`).
		const found: MediaRecord[] = [];
		const read = (i: number) => {
			const req = store.index('kind').getAll(KINDS[i]);
			req.onsuccess = () => {
				found.push(...(req.result as MediaRecord[]));
				if (i + 1 < KINDS.length) {
					read(i + 1);
					return;
				}
				const clash = found.find((a) => namesOf(a).some((n) => namesOf(input).includes(n)));
				if (clash) {
					refusal = new Error(`${MEDIA_REFUSAL_PREFIX} “${input.name}” is already another saved ${clash.kind}. Delete it first to reuse the name.`);
					t.abort();
					return;
				}
				stored = { ...input, id, addedAt };
				if (typeof bytes === 'object') {
					const { blob: _blob, ...rest } = stored;
					stored = { ...stored, vault: bytes.vault, vaultId: bytes.vaultId };
					store.put({ ...rest, vault: bytes.vault, vaultId: bytes.vaultId });
				} else if (asBuffer) {
					const { blob: _blob, ...rest } = stored;
					store.put({ ...rest, data });
				} else {
					store.put(stored);
				}
			};
		};
		read(0);
	});
	if (save.gaveUp) {
		await reqAsPromise(db.transaction(ASSET_STORE, 'readwrite').objectStore(ASSET_STORE).delete(id));
		giveUp(save);
	}
	return put;
}

/** A stored photo's bytes copied into a Blob that lives in MEMORY, or null when the row holds its bytes as a buffer (nothing to detach).
 *
 *  WHY. A Blob read from IndexedDB is a handle to a file the browser keeps for that ONE record. Writing the record back with that same
 *  handle (a caption, a rename, a scope flip) asks WebKit to store a file it is about to delete, because the old record is replaced:
 *  on an iPhone the photo's card showed WebKit's broken-image mark after every edit, with its size and name intact. A fresh in-memory
 *  Blob is what the first import writes, so a rewrite writes the same kind. Read OUTSIDE the write transaction: awaiting inside one
 *  lets it commit early. */
export async function detachedBlob(id: string): Promise<Blob | null> {
	// A vault row holds no Blob, so there is nothing to detach: an edit rewrites metadata only.
	try {
		const db = await openDB();
		const row = (await reqAsPromise(db.transaction(ASSET_STORE, 'readonly').objectStore(ASSET_STORE).get(id))) as (MediaRecord & { data?: ArrayBuffer }) | undefined;
		if (!row?.blob) return null;
		return new Blob([await row.blob.arrayBuffer()], { type: row.mime });
	} catch {
		return null;
	}
}

/** A record as the app uses it: a `blob`, from a row that holds its own bytes. A vault row needs `hydrate`. */
export function readable(row: MediaRow): MediaRecord {
	if (row.blob || !row.data) return row as MediaRecord;
	const { data, ...rest } = row;
	return { ...rest, blob: new Blob([data], { type: row.mime }) } as MediaRecord;
}

/** A record as the app uses it, whichever way the bytes were stored: in the vault, a Blob or a buffer. A vault
 *  file that cannot be read comes back as an EMPTY blob, so the shelf shows the card as unreadable rather than
 *  hiding a photo the person still has a record of. */
export async function hydrate(row: MediaRow): Promise<MediaRecord> {
	if (!row.vault || row.blob || row.data) return readable(row);
	const vault = row.vault;
	const blob =
		(await (await mediaVault()).vaultBlob(vault, row.mime, (why) =>
			'noVault' in why
				? // Said once for the whole shelf, not once per photo: the vault's own open failure is already in the console.
					warnStorage('vaultBlob', 'a photo is in the vault, but no vault opened, so every vault photo shows as unreadable and a backup leaves them out')
				: warnStorage('vaultBlob', `${vault} could not be read, so it shows as unreadable and a backup leaves it out`, why.err),
		)) ?? new Blob([], { type: row.mime });
	return { ...row, blob } as MediaRecord;
}

/** Every saved image and video's row, newest first, WITHOUT reading a vault file's bytes (`hydrate` does that, per
 *  row). A row that holds its own bytes keeps its `blob` handle or `data` buffer. What the Studio's asset map is built
 *  from, so a deck's first slide never waits on reading the whole Library (#3644: 38.9 MB, 1.7–1.9 s on a phone). */
export async function listMediaRows(): Promise<MediaRow[]> {
	try {
		const db = await openDB();
		const store = db.transaction(ASSET_STORE, 'readonly').objectStore(ASSET_STORE);
		const rows = await Promise.all(KINDS.map((k) => reqAsPromise(store.index('kind').getAll(k)) as Promise<MediaRow[]>));
		return rows.flat().sort((a, b) => b.addedAt - a.addedAt);
	} catch (err) {
		// No IndexedDB at all (a private window, a test host) is a shelf with nothing on it, said nowhere. A failed read
		// of a store that exists is not: the shelf and any backup then list no photos, so say why.
		if (typeof indexedDB !== 'undefined') warnStorage('listMediaRows', 'the photo records could not be read, so the shelf and any backup list no photos', err);
		return [];
	}
}

/**
 * A record another device sent (`media-sync.ts`, already checked there), put on this shelf. ONE NAME, ONE ASSET holds
 * here too: a record whose name or alias another record already holds is refused ('clash') and this shelf is left as
 * it was, because a deck here already means that name. A record already here keeps whatever bytes it has and takes
 * the sent details. The check and the write share one readwrite transaction (`putMedia`).
 */
export async function putSyncedRow(row: MediaRow): Promise<'added' | 'updated' | 'same' | 'clash'> {
	const db = await openDB();
	return new Promise((resolve, reject) => {
		const t = db.transaction(ASSET_STORE, 'readwrite');
		const store = t.objectStore(ASSET_STORE);
		let out: 'added' | 'updated' | 'same' | 'clash' = 'same';
		t.oncomplete = () => resolve(out);
		t.onabort = () => (out === 'clash' ? resolve(out) : reject(t.error || new Error('putSyncedRow: rolled back')));
		t.onerror = () => reject(t.error || new Error('putSyncedRow: failed'));
		const found: MediaRow[] = [];
		const read = (i: number) => {
			const req = store.index('kind').getAll(KINDS[i]);
			req.onsuccess = () => {
				found.push(...(req.result as MediaRow[]));
				if (i + 1 < KINDS.length) return read(i + 1);
				const mine = found.find((r) => r.id === row.id);
				if (found.some((r) => r.id !== row.id && namesOf(r).some((n) => namesOf(row).includes(n)))) {
					out = 'clash';
					t.abort();
					return;
				}
				if (!mine) {
					out = 'added';
					store.put(row);
					return;
				}
				// The bytes stay as this device holds them (a row, or a vault file with its own entry id).
				const { blob, data, vault, vaultId } = mine;
				const next: MediaRow = { ...row, ...(blob ? { blob } : {}), ...(data ? { data } : {}), ...(vault ? { vault } : {}), ...(vaultId ? { vaultId } : {}) };
				if (!blob && !data && !vault && row.vault) next.vault = row.vault;
				out = 'updated';
				store.put(next);
			};
		};
		read(0);
	});
}

/** Every saved image and video, newest first. IndexedDB unavailable → an empty shelf. */
export async function listMedia(): Promise<MediaRecord[]> {
	try {
		return await Promise.all((await listMediaRows()).map(hydrate));
	} catch (err) {
		warnStorage('listMedia', 'the photos could not be read, so the shelf and any backup list none', err);
		return [];
	}
}

/** What the shelf shows while a deck is open: the shared assets plus that deck's own.
 *  Another deck's assets are never listed. */
export function visibleMedia<T extends Pick<MediaRecord, 'scope'>>(all: T[], activeDeckId: string | null): T[] {
	return all.filter((m) => m.scope === LIBRARY_SCOPE || (activeDeckId !== null && m.scope === activeDeckId));
}

/** Flip an asset between shared and one deck's. The NAME does not change, so no deck's
 *  markdown is rewritten. Resolves the updated record, or null when it no longer exists. */
export async function setMediaScope(id: string, scope: MediaScope): Promise<MediaRecord | null> {
	const fresh = await detachedBlob(id);
	const db = await openDB();
	const out = await new Promise<MediaRow | null>((resolve, reject) => {
		const t = db.transaction(ASSET_STORE, 'readwrite');
		const store = t.objectStore(ASSET_STORE);
		let out: MediaRow | null = null;
		t.oncomplete = () => resolve(out);
		t.onabort = t.onerror = () => reject(t.error || new Error('setMediaScope: the change failed'));
		const get = store.get(id);
		get.onsuccess = () => {
			const row = get.result as MediaRow | undefined;
			if (!row || !KINDS.includes(row.kind)) return;
			// The raw row keeps whichever of `vault`, `blob` or `data` it was stored with; only the copy handed back is made readable.
			const next = { ...row, scope, ...(fresh && row.blob ? { blob: fresh } : {}) };
			store.put(next);
			out = next;
		};
	});
	if (out) tellMediaChanged();
	return out && hydrate(out);
}

/** Store a caption on one image. Resolves the updated record, or null when it no longer exists
 *  or is not an image. An empty caption clears it. */
export async function setMediaCaption(id: string, caption: string): Promise<MediaRecord | null> {
	const fresh = await detachedBlob(id);
	const db = await openDB();
	const clean = cleanCaption(caption);
	const out = await new Promise<MediaRow | null>((resolve, reject) => {
		const t = db.transaction(ASSET_STORE, 'readwrite');
		const store = t.objectStore(ASSET_STORE);
		let out: MediaRow | null = null;
		t.oncomplete = () => resolve(out);
		t.onabort = t.onerror = () => reject(t.error || new Error('setMediaCaption: the change failed'));
		const get = store.get(id);
		get.onsuccess = () => {
			const row = get.result as MediaRow | undefined;
			if (row?.kind !== 'image') return;
			const { caption: _old, ...rest } = row;
			const kept = clean ? { ...rest, caption: clean } : rest;
			const next = fresh && row.blob ? { ...kept, blob: fresh } : kept;
			store.put(next);
			out = next;
		};
	});
	if (out) tellMediaChanged();
	return out && hydrate(out);
}

/** Remove one asset. */
export async function deleteMedia(id: string): Promise<void> {
	await deleteAsset(id);
	tellMediaChanged();
}

/** `hero` → `hero-2`, `hero-3`… the first name not in `taken`. For a batch whose file names would
 *  otherwise refuse each other, and for a restore that must not overwrite a different photo. */
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
	if (!taken.has(name)) return name;
	for (let n = 2; n < 1000; n++) {
		const candidate = `${name.slice(0, 44)}-${n}`;
		if (!taken.has(candidate) && isMediaName(candidate)) return candidate;
	}
	return `${name.slice(0, 40)}-${Date.now().toString(36)}`;
}

/** Delete every photo kept to ONE deck, whichever deck: "Clear decks" removes the decks, and a photo
 *  kept to a deck that no longer exists is invisible and unreachable but still holds the quota.
 *  Shared photos stay. Resolves how many went. */
export async function deleteDeckScopedMedia(): Promise<number> {
	const mine = (await listMedia()).filter((m) => m.scope !== LIBRARY_SCOPE);
	for (const m of mine) await deleteMedia(m.id);
	return mine.length;
}

/** Delete every asset a deck owns (the deck is being deleted). Resolves how many went. */
export async function deleteDeckMedia(deckId: string): Promise<number> {
	const mine = (await listMedia()).filter((m) => m.scope === deckId);
	for (const m of mine) await deleteMedia(m.id);
	return mine.length;
}

/** How many decks' sources reference `asset:<name>`. Pure, so the delete warning and the
 *  tests share it. `sources` is every deck's markdown. */
export function decksUsing(name: string, sources: string[]): number {
	const ref = new RegExp(`\\basset:${name.replace(/[-_]/g, (c) => `\\${c}`)}(?![A-Za-z0-9_-]|\\.[A-Za-z0-9])`, 'i');
	return sources.filter((s) => ref.test(s)).length;
}

// ONE WARNING FOR A STORAGE STEP THAT FAILS QUIETLY: a photo read, the photo records, the backup. Each of these paths
// keeps going on purpose (an empty shelf, a photo marked unreadable, a move that tries again next start), so the
// warning is the only trace of why a backup left a photo out (#3581). Every warning starts with `feybon: <where>:`, so
// a console filter or a test finds it by path; the same warning is said once per tab, since the shelf lists its photos
// often and one damaged file must not flood the console. Here, not in a module of its own: every caller already loads
// this one, and a new shared chunk would add its name to the Studio's eager preload list (check:route-budget).
const said = new Set<string>();

/** An error as one line: its name and its message ("DataError: …"), or the value as text. Never throws: it runs inside
 *  catch blocks that must still swallow the error, so a value it cannot read (a throwing getter, a revoked Proxy, an
 *  object with no prototype) comes back as a fixed phrase. */
export function causeOf(err: unknown): string {
	try {
		const e = err as { name?: unknown; message?: unknown } | null;
		const name = typeof e?.name === 'string' ? e.name : '';
		const message = typeof e?.message === 'string' ? e.message : String(err);
		const line = name && name !== 'Error' && !message.startsWith(name) ? `${name}: ${message}` : message;
		// Split and trim, not one `\s*\n\s*` pattern: that pattern backtracks on a long run of whitespace (CodeQL).
		return line
			.split('\n')
			.map((part) => part.trim())
			.filter(Boolean)
			.join(' ');
	} catch {
		return 'an error that cannot be read';
	}
}

/** Warn `feybon: <where>: <what> (<cause>)`, once per tab for the same text. */
export function warnStorage(where: string, what: string, err?: unknown): void {
	const text = `feybon: ${where}: ${what}${err === undefined ? '' : ` (${causeOf(err)})`}`;
	if (said.has(text)) return;
	said.add(text);
	console.warn(text);
}

/** Tests only: say every warning again. */
export function resetStorageWarnings(): void {
	said.clear();
}
