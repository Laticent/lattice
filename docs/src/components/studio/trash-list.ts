// The Deleted tab's data: what the vault's Trash holds, in words a person reads, and the two things they can do with
// it, Restore and Delete now (lib/vault/README.md §The Trash; the owner's design pick, 2026-12-14: a Deleted tab beside
// History, reached from the deck switcher and the Library, with Restore and Delete now on each row and no Empty Trash).
//
// Two kinds of thing are in the Trash: decks (`Decks/<id>.md` and its `.feybon/decks/<id>/` doc files) and photos and
// videos (a Library file and its record, `.feybon/media/<id>.json`, which media-trash.ts writes on delete). Themes and
// components live in the Workbench assets store, not the vault, so they have no Trash: their delete has only its Undo
// window (#4210).
import type { VaultHandle } from '@/lib/vault/types';
import type { MediaKind, MediaRow } from './media-store';

/** One row of the Deleted tab. */
export type DeletedItem = {
	/** `deck:<id>` or `media:<id>`, unique in the list. */
	readonly key: string;
	readonly kind: 'deck' | MediaKind;
	readonly id: string;
	/** What it was called: a deck's title, a photo's name. */
	readonly name: string;
	/** When it was deleted (the tombstone's mtime, ms since the epoch). */
	readonly deletedAt: number;
	/** When its bytes are purged. */
	readonly purgeAt: number;
	/** A small picture to show (a photo's thumbnail or a video's poster, as a data URL), when the record carries one. */
	readonly thumb?: string;
	/** A photo's file in the vault: where `pictureOf` reads its picture when the record carries no thumbnail. */
	readonly file?: string;
	/** A deck still inside its delete's Undo window (studio-store `stageDeckDelete`): its files reach the Trash when the
	 *  window ends, and until then Restore and Delete now act on the stage. The row looks like any other. */
	readonly staged?: true;
};

const DECK_RE = /^Decks\/([^/]+)\.md$/;
const RECORD_RE = /^\.feybon\/media\/([^/]+)\.json$/;
const DAY = 24 * 60 * 60 * 1000;
/** How long the vault keeps a removed file (lib/vault/core.ts `TRASH_GRACE_MS`, copied so this chunk does not pull in the
 *  vault core for one number). */
const TRASH_DAYS_MS = 7 * DAY;
/** How long before a deck's delete a photo kept to it may have gone and still count as deleted with it: the deck's
 *  photos go in the same step as its files (StudioShell `purgeStagedDeck`), a moment apart. */
const WITH_DECK_MS = 60_000;

const textOf = async (b: Blob) => new TextDecoder().decode(new Uint8Array(await b.arrayBuffer()));

/** What the list needs from the Studio, so a test can hand in a memory vault and stand-ins. */
export type TrashDeps = {
	vault: () => Promise<Pick<VaultHandle, 'list' | 'readDeleted' | 'restore' | 'remove' | 'purge' | 'read'> | null>;
	/** A deck's title from its markdown (studio-store.ts `titleFromSource`). */
	titleOf: (source: string) => string;
	/** A media record's text, checked (media-sync.ts `parseRecord`). */
	parseRecord: (text: string, id: string) => MediaRow | null;
	/** Put the deck's files back and let the shelf hear it (deck-vault.ts `restore`). */
	restoreDeck: (id: string) => Promise<void>;
	/** The deck's files still in the Trash (deck-vault.ts `trashed`). */
	deckFiles: (id: string) => Promise<string[]>;
	/** List the photo again (media-store.ts `putSyncedRow`). */
	putRow: (row: MediaRow) => Promise<'added' | 'updated' | 'same' | 'clash'>;
	/** Tell every tab to read the Library again (media-sync.ts `announce`). */
	announce: () => void;
	/** Whether a deck is on the shelf now (its index entry): a photo kept to a deck that is not comes back to the Library. */
	deckOnShelf: (id: string) => boolean;
	/** Whether another photo already holds one of this photo's names (media-store.ts `namesOf`): checked before anything
	 *  moves, so a refused restore leaves the Trash exactly as it was. */
	nameTaken: (row: MediaRow) => Promise<boolean>;
	/** The scope that means "every deck" (media-store.ts `LIBRARY_SCOPE`). */
	libraryScope: string;
	/** The decks inside their Undo window (studio-store `stagedDecks`). */
	staged: () => { id: string; name: string; at: number }[];
	/** Put a staged deck back on the shelf (studio-store `restoreDeckDelete`). False when it is no longer staged. */
	restoreStaged: (id: string) => boolean;
	/** Wait for a staged deck's move to the Trash to be over, in any tab (studio-store `freeStagedDeck`). */
	freeStaged: (id: string) => Promise<void>;
	/** End a staged deck's Undo window now, its files to the Trash (StudioShell `purgeStagedDeck`). False when it is no
	 *  longer staged. */
	purgeStaged: (id: string) => boolean;
	/** Resolves when every queued deck write and delete has landed (studio-store `deckVaultSettled`). */
	settled: () => Promise<void>;
	/** Call `fn` when another tab moves a deck or a photo record in or out of the Trash; returns the stop. */
	watch?: (fn: () => void) => () => void;
};

/** What a restore did, in words for its notice. */
export type Restored = { readonly message: string };

/** Everything deleted, newest first: the decks inside their Undo window (Pentimento §5: the list undoes a delete you
 *  only notice later, from the moment it happened), then the Trash. One row per deck: a staged deck's is the stage's.
 *  A row that cannot be read (bytes gone, a record that does not parse) is left out: there is nothing it could bring
 *  back. */
export async function listDeleted(deps: TrashDeps): Promise<DeletedItem[]> {
	const v = await deps.vault();
	if (!v) return [];
	const staged = deps.staged();
	const stagedIds = new Set(staged.map((s) => s.id));
	const out: DeletedItem[] = staged.map((s) => ({ key: `deck:${s.id}`, kind: 'deck', id: s.id, name: s.name, deletedAt: s.at, purgeAt: s.at + TRASH_DAYS_MS, staged: true }));
	const all = await v.list('', { recursive: true, tombstones: true });
	for (const e of all) {
		if (e.purgeAt === undefined) continue;
		const deck = DECK_RE.exec(e.path)?.[1];
		if (deck) {
			if (stagedIds.has(deck)) continue;
			const text = await v.readDeleted(e.path).then(textOf, () => null);
			if (text === null) continue;
			out.push({ key: `deck:${deck}`, kind: 'deck', id: deck, name: deps.titleOf(text), deletedAt: e.mtime, purgeAt: e.purgeAt });
			continue;
		}
		const media = RECORD_RE.exec(e.path)?.[1];
		if (media) {
			const text = await v.readDeleted(e.path).then(textOf, () => null);
			const row = text === null ? null : deps.parseRecord(text, media);
			if (!row) continue;
			const thumb = row.kind === 'image' ? row.thumb : row.poster;
			out.push({ key: `media:${media}`, kind: row.kind, id: media, name: row.name, deletedAt: e.mtime, purgeAt: e.purgeAt, ...(thumb ? { thumb } : {}), ...(row.vault ? { file: row.vault } : {}) });
		}
	}
	return out.sort((a, b) => b.deletedAt - a.deletedAt || (a.key < b.key ? -1 : 1));
}

/** The most a picture may weigh for the list to read it whole, as a thumbnail (a big photo shows its icon instead). */
export const PICTURE_MAX_BYTES = 5 * 1024 * 1024;

/** A deleted photo's own picture, for a row whose record has no thumbnail: its file, from the Trash or still live
 *  (another photo shares its bytes). Null for a deck, a video, a big file, or bytes that are gone. */
export async function pictureOf(item: DeletedItem, deps: Pick<TrashDeps, 'vault'>): Promise<Blob | null> {
	if (item.kind !== 'image' || !item.file) return null;
	const v = await deps.vault();
	if (!v) return null;
	const blob = await v.readDeleted(item.file).catch(() => v.read(item.file as string).catch(() => null));
	return blob && blob.size <= PICTURE_MAX_BYTES ? blob : null;
}

const NO_ROOM = "This browser's storage would not take the change. It stays in Deleted.";
const stillStaged = (deps: TrashDeps, id: string): boolean => deps.staged().some((s) => s.id === id);

/** Why a restore was refused, in words for a notice. */
export class RestoreRefused extends Error {}

type Vault = NonNullable<Awaited<ReturnType<TrashDeps['vault']>>>;

/** Bring one item back. A deck comes back to the shelf, with the photos kept to it that went with it; a photo comes back
 *  to the Library under its own name, and to the whole Library when the deck it was kept to is not on the shelf. */
export async function restoreDeleted(item: DeletedItem, deps: TrashDeps): Promise<Restored> {
	const v = await deps.vault();
	if (!v) throw new RestoreRefused('This browser has no storage to restore from.');
	return item.kind === 'deck' ? restoreDeckItem(v, item, deps) : restorePhotoItem(v, item, deps);
}

async function restoreDeckItem(v: Vault, item: DeletedItem, deps: TrashDeps): Promise<Restored> {
	// Still inside its Undo window: back from the stage, its files and photos never moved. Purged since (the window ended
	// while the list was open, or another tab ended it): its files are on their way to the Trash, and come back from there.
	// A move the vault refused, or whose tab closed, leaves it staged, so it is asked again once that move is over.
	if (item.staged) {
		if (deps.restoreStaged(item.id)) return { message: `Restored “${item.name}”` };
		await deps.freeStaged(item.id);
		if (deps.restoreStaged(item.id)) return { message: `Restored “${item.name}”` };
		if (stillStaged(deps, item.id)) throw new RestoreRefused(NO_ROOM);
		await untilTrashed(deps, item.id);
	}
	try {
		await deps.restoreDeck(item.id);
	} catch (err) {
		throw refused(err, 'A newer deck now holds its place, so it stays in Deleted.');
	}
	// Its own photos went to the Trash with it (StudioShell `purgeStagedDeck`): they come back with it. One that cannot
	// (its name taken since) stays in Deleted with its own row.
	let photos = 0;
	for (const r of await trashedRecords(v, deps)) {
		// Kept to this deck, and deleted with it (the deck's delete takes its photos within moments): a photo deleted on
		// its own before the deck went stays in Deleted, to restore by itself if wanted.
		if (r.row.scope !== item.id || r.deletedAt < item.deletedAt - WITH_DECK_MS) continue;
		if (await restorePhoto(v, r.id, r.row, deps).then(() => true, () => false)) photos++;
	}
	if (photos) deps.announce();
	const its = photos === 1 ? ' and its photo' : photos ? ` and its ${photos} photos` : '';
	return { message: `Restored “${item.name}”${its}` };
}

async function restorePhotoItem(v: Vault, item: DeletedItem, deps: TrashDeps): Promise<Restored> {
	const record = `.feybon/media/${item.id}.json`;
	const row = deps.parseRecord(await v.readDeleted(record).then(textOf, (err) => Promise.reject(refused(err, ''))), item.id);
	if (!row?.vault) throw new RestoreRefused('This item can no longer be read.');
	// Kept to a deck that is not on the shelf (still deleted, or gone): to the whole Library, or no deck would show it.
	const orphan = row.scope !== deps.libraryScope && !deps.deckOnShelf(row.scope);
	const put = orphan ? { ...row, scope: deps.libraryScope } : row;
	await restorePhoto(v, item.id, put, deps);
	deps.announce();
	return { message: orphan ? `Restored “${item.name}” to the Library, as its deck is deleted` : `Restored “${item.name}”` };
}

/** A photo back: its file (in the Trash, or still live because another photo shares its bytes), its record, its row. A
 *  name another photo holds refuses before anything moves; a step that fails after one moved puts it back in the Trash. */
async function restorePhoto(v: Vault, id: string, row: MediaRow & { vault?: string }, deps: TrashDeps): Promise<void> {
	if (!row.vault) throw new RestoreRefused('This item can no longer be read.');
	if (await deps.nameTaken(row)) throw new RestoreRefused(`A photo named “${row.name}” is already in the Library. Rename it, then restore again.`);
	const record = `.feybon/media/${id}.json`;
	const file = await fileState(v, row.vault);
	if (file === 'gone') throw new RestoreRefused('Its file is gone, so it cannot come back.');
	const moved: string[] = [];
	try {
		if (file === 'trash') {
			await v.restore(row.vault);
			moved.push(row.vault);
		}
		await v.restore(record);
		moved.push(record);
		// Another tab took the name between the check and here: the same refusal.
		if ((await deps.putRow(row)) === 'clash') throw new RestoreRefused(`A photo named “${row.name}” is already in the Library. Rename it, then restore again.`);
	} catch (err) {
		for (const p of moved.reverse()) await v.remove(p).catch(() => {});
		throw err instanceof RestoreRefused ? err : refused(err, '');
	}
}

/** Every photo record in the Trash, read and checked. */
async function trashedRecords(v: Vault, deps: TrashDeps): Promise<{ id: string; row: MediaRow; deletedAt: number }[]> {
	const out: { id: string; row: MediaRow; deletedAt: number }[] = [];
	for (const e of await v.list('.feybon/media', { tombstones: true })) {
		const id = RECORD_RE.exec(e.path)?.[1];
		if (!id || e.purgeAt === undefined) continue;
		const text = await v.readDeleted(e.path).then(textOf, () => null);
		const row = text === null ? null : deps.parseRecord(text, id);
		if (row) out.push({ id, row, deletedAt: e.mtime });
	}
	return out;
}

/** A staged deck's window ended, here or in another tab: wait until its files are in the Trash. This tab's own purge is
 *  done when its deck work settles; another tab's lands when the vault says so, heard through `watch` (up to 10 s, then
 *  the caller reads whatever is there). */
async function untilTrashed(deps: TrashDeps, id: string): Promise<void> {
	await deps.settled();
	// Back on the shelf (the notice's Undo): nothing is coming to the Trash.
	if (!deps.watch || deps.deckOnShelf(id) || (await deps.deckFiles(id)).length) return;
	await new Promise<void>((done) => {
		let stop = () => {};
		const timer = setTimeout(() => finish(), 10_000);
		const finish = () => {
			clearTimeout(timer);
			stop();
			done();
		};
		const look = () => {
			void deps.deckFiles(id).then((files) => {
				if (files.length) finish();
			}, finish);
		};
		stop = deps.watch?.(look) ?? (() => {});
		// The files may have reached the Trash between the first look and the watch starting: that event is gone.
		look();
	});
}

/** Purge one item now, before its 7 days are up. Nothing can bring it back after. A photo's file goes only when no other
 *  photo in the Trash names it (the same picture saved twice shares one file); a live one is never touched. Refuses when
 *  nothing was left to purge (another tab restored or purged it since the list was read). */
export async function deleteNow(item: DeletedItem, deps: TrashDeps): Promise<void> {
	const v = await deps.vault();
	if (!v) return;
	let paths: string[];
	// A staged deck ends its Undo window first, the way the window's end does (its photos go to the Trash as their own
	// rows), then its files leave the Trash like any deck's. Not staged any more: the files are there or on their way.
	if (item.staged) {
		await deps.settled(); // its window may have just ended, its files on their way
		if (deps.purgeStaged(item.id)) await deps.settled();
		else await untilTrashed(deps, item.id);
		if (stillStaged(deps, item.id)) throw new RestoreRefused(NO_ROOM);
	}
	if (item.kind === 'deck') paths = await deps.deckFiles(item.id);
	else {
		const record = `.feybon/media/${item.id}.json`;
		const row = deps.parseRecord(await v.readDeleted(record).then(textOf, () => ''), item.id);
		const shared = row?.vault ? (await trashedRecords(v, deps)).some((r) => r.id !== item.id && r.row.vault === row.vault) : false;
		paths = row?.vault && !shared ? [record, row.vault] : [record];
	}
	if (!(await v.purge({ paths }))) throw new RestoreRefused('It is no longer in Deleted.');
}

async function fileState(v: Pick<VaultHandle, 'read' | 'readDeleted'>, path: string): Promise<'live' | 'trash' | 'gone'> {
	if (await v.read(path).then(() => true, () => false)) return 'live';
	if (await v.readDeleted(path).then(() => true, () => false)) return 'trash';
	return 'gone';
}

function refused(err: unknown, exists: string): Error {
	const code = (err as { code?: string } | null)?.code;
	if (code === 'exists') return new RestoreRefused(exists || 'Something else is already in its place.');
	if (code === 'not-found') return new RestoreRefused('It is no longer in Deleted.');
	if (code === 'damaged') return new RestoreRefused('Its saved bytes are damaged, so it cannot come back.');
	return err instanceof Error ? err : new Error(String(err));
}

/** "Deleted 2 days ago · 5 days left": when it went and how long it stays. */
export function deletedLabel(item: Pick<DeletedItem, 'deletedAt' | 'purgeAt'>, now: number): string {
	const ago = Math.max(0, now - item.deletedAt);
	const left = Math.max(0, item.purgeAt - now);
	return `Deleted ${agoWords(ago)} · ${leftWords(left)}`;
}

function agoWords(ms: number): string {
	const min = Math.floor(ms / 60_000);
	if (min < 1) return 'just now';
	if (min < 60) return `${min} min ago`;
	const h = Math.floor(min / 60);
	if (h < 24) return `${h} h ago`;
	const d = Math.floor(ms / DAY);
	return d === 1 ? 'yesterday' : `${d} days ago`;
}

function leftWords(ms: number): string {
	if (ms < DAY) {
		const h = Math.max(1, Math.ceil(ms / 3_600_000));
		return h === 1 ? 'less than an hour left' : `${h} h left`;
	}
	const d = Math.ceil(ms / DAY);
	return d === 1 ? '1 day left' : `${d} days left`;
}

/** The Studio's own deps: its shared vault, its deck engine and its Library. Loaded on first use, off the boot path. */
export async function studioTrashDeps(): Promise<TrashDeps> {
	const [{ studioVault }, { shelfEngine, hydrate }, { titleFromSource, loadDeckList, stagedDecks, restoreDeckDelete, purgeDeckDelete, deckVaultSettled, freeStagedDeck }, { parseRecord, announce }, { putSyncedRow, listMedia, namesOf, LIBRARY_SCOPE }] = await Promise.all([
		import('./media-vault'),
		import('./deck-shelf-io'),
		import('./studio-store'),
		import('./media-sync'),
		import('./media-store'),
	]);
	const engine = async () => {
		const dv = await shelfEngine();
		if (!dv) throw new RestoreRefused('This browser has no storage to restore from.');
		return dv;
	};
	return {
		vault: () => studioVault(),
		titleOf: (text) => titleFromSource(text, 'Untitled deck'),
		parseRecord,
		// The shelf reads the vault again before the restore returns, so the deck has its index entry when the switcher
		// next reads the list (deck-shelf-io.ts `hydrate`, as for a deck sync brings).
		restoreDeck: async (id) => {
			await (await engine()).restore(id);
			await hydrate();
		},
		deckFiles: async (id) => (await engine()).trashed(id),
		putRow: putSyncedRow,
		announce,
		deckOnShelf: (id) => loadDeckList().some((d) => d.id === id),
		nameTaken: async (row) => {
			const mine = new Set(namesOf(row));
			return (await listMedia()).some((m) => m.id !== row.id && namesOf(m).some((n) => mine.has(n)));
		},
		libraryScope: LIBRARY_SCOPE,
		staged: stagedDecks,
		freeStaged: freeStagedDeck,
		restoreStaged: restoreDeckDelete,
		// The shell hands in its own `purgeStagedDeck` (DeletedList `onPurgeStagedDeck`), which also drops the deck's undo
		// history and photos; this store-only purge is the fallback with no shell.
		purgeStaged: purgeDeckDelete,
		settled: deckVaultSettled,
		watch: (fn) => {
			let off = () => {};
			let stopped = false;
			void studioVault()
				.then((v) => {
					if (!v || stopped) return;
					off = v.watch((changes) => {
						if (changes.some((c) => c.origin === 'remote' && (DECK_RE.test(c.path) || RECORD_RE.test(c.path)))) fn();
					});
				})
				.catch(() => {}); // no vault: nothing to watch
			return () => {
				stopped = true;
				off();
			};
		},
	};
}
