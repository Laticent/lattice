// The Deleted tab's data: what the vault's Trash holds, in words a person reads, and the two things they can do with
// it, Restore and Delete now (lib/vault/README.md §The Trash; the owner's design pick, 2026-12-14: a Deleted tab beside
// History, reached from the deck switcher and the Library, with Restore and Delete now on each row and no Empty Trash).
//
// Two kinds of thing are in the Trash: decks (`Decks/<id>.md` and its `.lattice/decks/<id>/` doc files) and photos and
// videos (a Library file and its record, `.lattice/media/<id>.json`, which media-trash.ts writes on delete). Themes and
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
};

const DECK_RE = /^Decks\/([^/]+)\.md$/;
const RECORD_RE = /^\.lattice\/media\/([^/]+)\.json$/;
const DAY = 24 * 60 * 60 * 1000;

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
};

/** Everything in the Trash, newest deleted first. A row that cannot be read (bytes gone, a record that does not parse)
 *  is left out: there is nothing it could bring back. */
export async function listDeleted(deps: TrashDeps): Promise<DeletedItem[]> {
	const v = await deps.vault();
	if (!v) return [];
	const all = await v.list('', { recursive: true, tombstones: true });
	const out: DeletedItem[] = [];
	for (const e of all) {
		if (e.purgeAt === undefined) continue;
		const deck = DECK_RE.exec(e.path)?.[1];
		if (deck) {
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

/** Why a restore was refused, in words for a notice. */
export class RestoreRefused extends Error {}

/** Bring one item back. A deck comes back to the shelf; a photo comes back to the Library, under its own name. */
export async function restoreDeleted(item: DeletedItem, deps: TrashDeps): Promise<void> {
	const v = await deps.vault();
	if (!v) throw new RestoreRefused('This browser has no storage to restore from.');
	if (item.kind === 'deck') {
		try {
			await deps.restoreDeck(item.id);
		} catch (err) {
			throw refused(err, `A deck with this name is already on your shelf.`);
		}
		return;
	}
	const record = `.lattice/media/${item.id}.json`;
	const row = deps.parseRecord(await v.readDeleted(record).then(textOf), item.id);
	if (!row?.vault) throw new RestoreRefused('This item can no longer be read.');
	// The file first: it may be in the Trash too, or still live because another photo shares its bytes.
	const file = await fileState(v, row.vault);
	if (file === 'gone') throw new RestoreRefused('Its file is gone, so it cannot come back.');
	if (file === 'trash') await v.restore(row.vault);
	await v.restore(record);
	const put = await deps.putRow(row);
	if (put === 'clash') {
		// Another photo now holds its name: back to the Trash, as it was, and say why.
		await v.remove(record).catch(() => {});
		if (file === 'trash') await v.remove(row.vault).catch(() => {});
		throw new RestoreRefused(`A photo named “${row.name}” is already in the Library. Rename it, then restore again.`);
	}
	deps.announce();
}

/** Purge one item now, before its 7 days are up. Nothing can bring it back after. */
export async function deleteNow(item: DeletedItem, deps: TrashDeps): Promise<void> {
	const v = await deps.vault();
	if (!v) return;
	if (item.kind === 'deck') {
		await v.purge({ paths: await deps.deckFiles(item.id) });
		return;
	}
	const record = `.lattice/media/${item.id}.json`;
	const row = deps.parseRecord(await v.readDeleted(record).then(textOf, () => ''), item.id);
	await v.purge({ paths: row?.vault ? [record, row.vault] : [record] });
}

async function fileState(v: Pick<VaultHandle, 'read' | 'readDeleted'>, path: string): Promise<'live' | 'trash' | 'gone'> {
	if (await v.read(path).then(() => true, () => false)) return 'live';
	if (await v.readDeleted(path).then(() => true, () => false)) return 'trash';
	return 'gone';
}

function refused(err: unknown, exists: string): Error {
	const code = (err as { code?: string } | null)?.code;
	if (code === 'exists') return new RestoreRefused(exists);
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
	const [{ studioVault }, { shelfEngine, hydrate }, { titleFromSource }, { parseRecord, announce }, { putSyncedRow }] = await Promise.all([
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
	};
}
