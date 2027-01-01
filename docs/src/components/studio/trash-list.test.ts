// @vitest-environment node
// The Deleted tab's data (trash-list.ts): what the vault's Trash lists, and Restore and Delete now. Photos run the real
// Library over fake IndexedDB (save, delete through asset-store.js, which writes the record to the Trash first:
// media-trash.ts); decks run a real DeckVault over a memory vault. Every clock is the test's own (HARD RULE #32).
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryVault } from '@/lib/vault/memory';
import type { VaultHandle } from '@/lib/vault/types';
import { bytes, photo } from '@/test/library-media';
import { DeckVault } from './deck-vault';
import { deleteAsset, listAssets } from './library/asset-store.js';
import { LIBRARY_SCOPE, listMedia, namesOf, putSyncedRow, saveMedia } from './media-store';
import { parseRecord } from './media-sync';
import { studioVault } from './media-vault';
import { titleFromSource } from './studio-store';
import { type DeletedItem, deletedLabel, deleteNow, listDeleted, pictureOf, RestoreRefused, restoreDeleted, type TrashDeps } from './trash-list';

const DAY = 24 * 60 * 60 * 1000;

describe('photos in the Trash', () => {
	const vault = async () => {
		const v = await studioVault();
		if (!v) throw new Error('no vault');
		return v;
	};
	let announced = 0;
	const onShelf = new Set<string>();
	const deps: TrashDeps = {
		vault,
		titleOf: (t) => titleFromSource(t, 'Untitled deck'),
		parseRecord,
		restoreDeck: async () => {},
		deckFiles: async () => [],
		putRow: putSyncedRow,
		announce: () => void announced++,
		deckOnShelf: (id) => onShelf.has(id),
		nameTaken: async (row) => (await listMedia()).some((m) => m.id !== row.id && namesOf(m).some((n) => namesOf(row).includes(n))),
		libraryScope: LIBRARY_SCOPE,
		staged: () => [],
		restoreStaged: () => false,
		freeStaged: async () => {},
		purgeStaged: () => false,
		settled: async () => {},
	};
	async function empty() {
		for (const a of await listAssets()) await deleteAsset(a.id);
		await (await vault()).purge({ before: Number.POSITIVE_INFINITY });
	}
	beforeEach(async () => {
		announced = 0;
		onShelf.clear();
		await empty();
	});
	afterEach(empty);

	it('a deleted photo is listed by name, restores to the Library with its file, and tells the Library', async () => {
		const saved = await saveMedia(photo('red-door', bytes(256, 1)), 7);
		await deleteAsset(saved.id);
		expect((await listMedia()).map((m) => m.name)).toEqual([]);
		const [item] = await listDeleted(deps);
		expect(item).toMatchObject({ key: `media:${saved.id}`, kind: 'image', id: saved.id, name: 'red-door' });
		expect(item.purgeAt - item.deletedAt).toBe(7 * DAY);
		await restoreDeleted(item, deps);
		expect((await listMedia()).map((m) => m.name)).toEqual(['red-door']);
		expect(announced).toBe(1);
		const file = await (await vault()).read(saved.vault as string);
		expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes(256, 1));
		expect(await listDeleted(deps)).toEqual([]);
	});

	it('Restore on a deck whose move to the Trash was refused brings it back from its stage', async () => {
		const item: DeletedItem = { key: 'deck:d1', kind: 'deck', id: 'd1', name: 'Stuck', deletedAt: 1, purgeAt: 2, staged: true };
		let moving = true;
		const stuck = { ...deps, freeStaged: async () => void (moving = false), restoreStaged: () => !moving, restoreDeck: async () => Promise.reject(new Error('not in the Trash')) };
		expect(await restoreDeleted(item, stuck)).toEqual({ message: 'Restored “Stuck”' });
	});

	it('Delete now on a deck the vault would not take says so, and nothing is purged', async () => {
		const item: DeletedItem = { key: 'deck:d1', kind: 'deck', id: 'd1', name: 'Stuck', deletedAt: 1, purgeAt: 2, staged: true };
		const still = { ...deps, staged: () => [{ id: 'd1', name: 'Stuck', at: 1 }], purgeStaged: () => true };
		await expect(deleteNow(item, still)).rejects.toThrow(/would not take the change/);
	});

	it('a deleted photo with no thumbnail in its record shows its own picture, read from the Trash', async () => {
		const saved = await saveMedia(photo('sketch', bytes(200, 9)), 7);
		await deleteAsset(saved.id);
		const [item] = await listDeleted(deps);
		expect(item.thumb).toBeUndefined();
		const pic = await pictureOf(item, deps);
		expect(new Uint8Array(await (pic as Blob).arrayBuffer())).toEqual(bytes(200, 9));
		expect(await pictureOf({ ...item, kind: 'video' }, deps)).toBeNull();
		await deleteNow(item, deps);
		expect(await pictureOf(item, deps)).toBeNull();
	});

	it('a photo whose name another photo took since refuses, says why, and stays in Deleted', async () => {
		const first = await saveMedia(photo('logo', bytes(64, 2)), 7);
		await deleteAsset(first.id);
		await saveMedia(photo('logo', bytes(64, 3)), 8);
		const [item] = await listDeleted(deps);
		await expect(restoreDeleted(item, deps)).rejects.toThrow(RestoreRefused);
		await expect(restoreDeleted(item, deps)).rejects.toThrow(/named “logo” is already in the Library/);
		expect((await listDeleted(deps)).map((i) => i.key)).toEqual([`media:${first.id}`]);
		expect((await listMedia()).length).toBe(1);
	});

	it('Delete now purges the photo and its record: it leaves the list and cannot come back', async () => {
		const saved = await saveMedia(photo('gone', bytes(128, 4)), 7);
		await deleteAsset(saved.id);
		const [item] = await listDeleted(deps);
		await deleteNow(item, deps);
		expect(await listDeleted(deps)).toEqual([]);
		await expect((await vault()).readDeleted(saved.vault as string)).rejects.toMatchObject({ code: 'not-found' });
		await expect(restoreDeleted(item, deps)).rejects.toThrow(/no longer in Deleted/);
		// And a second Delete now, from a list read before the first, says so rather than claim it deleted anything.
		await expect(deleteNow(item, deps)).rejects.toThrow(/no longer in Deleted/);
	});

	it('Delete now on one of two deleted photos that share a file keeps the file for the other, which still restores', async () => {
		const a = await saveMedia(photo('twin-a', bytes(80, 6)), 7);
		const b = await saveMedia(photo('twin-b', bytes(80, 6)), 8);
		expect(b.vault).toBe(a.vault);
		await deleteAsset(a.id);
		await deleteAsset(b.id);
		const items = await listDeleted(deps);
		await deleteNow(items.find((i) => i.id === a.id) as DeletedItem, deps);
		await restoreDeleted(items.find((i) => i.id === b.id) as DeletedItem, deps);
		expect((await listMedia()).map((m) => m.name)).toEqual(['twin-b']);
		const file = await (await vault()).read(b.vault as string);
		expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes(80, 6));
	});

	it('a deck brings back the photos kept to it; a photo whose deck is gone comes back to the whole Library', async () => {
		const own = await saveMedia({ ...photo('deck-own', bytes(64, 7)), scope: 'deck-1' }, 7);
		const lost = await saveMedia({ ...photo('deck-lost', bytes(64, 8)), scope: 'deck-9' }, 8);
		await deleteAsset(own.id);
		await deleteAsset(lost.id);
		onShelf.add('deck-1');
		const deck: DeletedItem = { key: 'deck:deck-1', kind: 'deck', id: 'deck-1', name: 'Q3 review', deletedAt: 0, purgeAt: 1 };
		expect((await restoreDeleted(deck, deps)).message).toBe('Restored “Q3 review” and its photo');
		expect((await listMedia()).map((m) => [m.name, m.scope])).toEqual([['deck-own', 'deck-1']]);
		// A photo kept to the deck but deleted on its own long before the deck went stays in Deleted.
		const early = await saveMedia({ ...photo('deck-early', bytes(64, 10)), scope: 'deck-1' }, 9);
		await deleteAsset(early.id);
		const later: DeletedItem = { ...deck, deletedAt: Date.now() + 10 * 60_000 };
		expect((await restoreDeleted(later, deps)).message).toBe('Restored “Q3 review”');
		expect((await listDeleted(deps)).map((i) => i.name).sort()).toEqual(['deck-early', 'deck-lost']);
		await deleteNow((await listDeleted(deps)).find((i) => i.name === 'deck-early') as DeletedItem, deps);
		const [orphan] = await listDeleted(deps);
		expect((await restoreDeleted(orphan, deps)).message).toBe('Restored “deck-lost” to the Library, as its deck is deleted');
		expect((await listMedia()).find((m) => m.name === 'deck-lost')?.scope).toBe(LIBRARY_SCOPE);
	});

	it('a photo sharing its bytes with a live one restores its record alone, and the shared file stays', async () => {
		const a = await saveMedia(photo('twin-a', bytes(96, 5)), 7);
		const b = await saveMedia(photo('twin-b', bytes(96, 5)), 8);
		expect(b.vault).toBe(a.vault);
		await deleteAsset(a.id);
		const [item] = await listDeleted(deps);
		await restoreDeleted(item, deps);
		expect((await listMedia()).map((m) => m.name).sort()).toEqual(['twin-a', 'twin-b']);
	});
});

/** The Studio's deps over a real DeckVault and a memory vault, with the staged set as studio-store holds it: a purge
 *  sends the files to the Trash on the vault's own time, as the shelf's queue does, and `settled` waits for it. */
function deckDeps(v: VaultHandle, dv: DeckVault) {
	const stage = new Map<string, { name: string; at: number }>();
	const pending: Promise<unknown>[] = [];
	const deps: TrashDeps = {
		vault: async () => v,
		titleOf: (s) => titleFromSource(s, 'Untitled deck'),
		parseRecord,
		restoreDeck: (id) => dv.restore(id),
		deckFiles: (id) => dv.trashed(id),
		putRow: async () => 'added',
		announce: () => {},
		deckOnShelf: () => true,
		nameTaken: async () => false,
		libraryScope: 'library',
		freeStaged: async () => {},
		staged: () => [...stage].map(([id, s]) => ({ id, ...s })),
		restoreStaged: (id) => stage.delete(id),
		purgeStaged: (id) => {
			if (!stage.delete(id)) return false;
			pending.push(dv.remove(id));
			return true;
		},
		settled: async () => {
			await Promise.all(pending);
		},
	};
	return { deps, stage };
}

describe('decks in the Trash', () => {
	let t = Date.UTC(2026, 11, 14);
	let v: VaultHandle;
	let dv: DeckVault;
	let deps: TrashDeps;
	beforeEach(async () => {
		let n = 0;
		v = await openMemoryVault({ now: () => t, randomId: () => `id-${++n}` });
		dv = new DeckVault({ vault: v, slot: 0, now: () => t });
		({ deps } = deckDeps(v, dv));
	});

	it('a deleted deck is listed by its title, newest deleted first, and restores with its text', async () => {
		await dv.save('q3', '', '# Q3 review\n\n- revenue up\n');
		await dv.promoteAll();
		await dv.save('old', '', '# Old plan\n');
		await dv.promoteAll();
		await dv.remove('old');
		t += DAY;
		await dv.remove('q3');
		const items = await listDeleted(deps);
		expect(items.map((i) => [i.kind, i.id, i.name])).toEqual([
			['deck', 'q3', 'Q3 review'],
			['deck', 'old', 'Old plan'],
		]);
		const heard: string[] = [];
		dv.watch((id) => heard.push(id));
		await restoreDeleted(items[0], deps);
		expect(await dv.fullText('q3')).toBe('# Q3 review\n\n- revenue up\n');
		expect(heard).toEqual(['q3']);
		expect((await listDeleted(deps)).map((i) => i.id)).toEqual(['old']);
	});

	it('a deck made again at its id since the list was read refuses the restore; no old doc file comes back', async () => {
		await dv.save('d', '', '# First\n');
		await dv.promoteAll();
		await dv.remove('d');
		// The tab read Deleted, then the deck was made again at that id (sync, or another tab).
		const item = (await listDeleted(deps)).find((i) => i.id === 'd') as DeletedItem;
		await dv.save('d', '', '# Second\n');
		await dv.promoteAll();
		const before = await dv.trashed('d');
		await expect(restoreDeleted(item, deps)).rejects.toThrow(/newer deck now holds its place/);
		expect(await dv.fullText('d')).toBe('# Second\n');
		expect(await dv.trashed('d')).toEqual(before);
		// And a fresh read no longer lists it: its deck.md is live.
		expect((await listDeleted(deps)).map((i) => i.id)).toEqual([]);
	});

	it('Delete now purges every file of the deck: it leaves the list and its restore refuses', async () => {
		await dv.save('d', '', '# Doomed\n');
		await dv.promoteAll();
		await dv.remove('d');
		expect((await dv.trashed('d')).length).toBeGreaterThan(1);
		const [item] = await listDeleted(deps);
		await deleteNow(item, deps);
		expect(await dv.trashed('d')).toEqual([]);
		expect(await listDeleted(deps)).toEqual([]);
		await expect(restoreDeleted(item, deps)).rejects.toThrow(/no longer in Deleted/);
	});
});

describe('a deck inside its Undo window (Pentimento §5: the list undoes a delete at once)', () => {
	let t = Date.UTC(2026, 11, 14);
	let v: VaultHandle;
	let dv: DeckVault;
	let deps: TrashDeps;
	let stage: Map<string, { name: string; at: number }>;
	beforeEach(async () => {
		v = await openMemoryVault({ now: () => t });
		dv = new DeckVault({ vault: v, slot: 0, now: () => t });
		({ deps, stage } = deckDeps(v, dv));
		await dv.save('q3', '', '# Q3 review\n');
		await dv.promoteAll();
	});

	it('is listed at once as a normal row, newest first beside the Trash, with the 7 days it will keep', async () => {
		await dv.save('old', '', '# Old plan\n');
		await dv.promoteAll();
		await dv.remove('old');
		t += 60_000;
		stage.set('q3', { name: 'Q3 review', at: t });
		const items = await listDeleted(deps);
		expect(items.map((i) => [i.id, i.name, i.staged ?? false])).toEqual([
			['q3', 'Q3 review', true],
			['old', 'Old plan', false],
		]);
		expect(deletedLabel(items[0], t)).toBe('Deleted just now · 7 days left');
	});

	it('has one row when its files are already in the Trash too: the stage is the one that acts', async () => {
		stage.set('q3', { name: 'Q3 review', at: t });
		await dv.remove('q3'); // its purge landed before the staged set was written back
		expect((await listDeleted(deps)).map((i) => [i.key, i.staged ?? false])).toEqual([['deck:q3', true]]);
	});

	it('Restore takes it off the stage, and its files never moved', async () => {
		stage.set('q3', { name: 'Q3 review', at: t });
		const [item] = await listDeleted(deps);
		expect((await restoreDeleted(item, deps)).message).toBe('Restored “Q3 review”');
		expect(stage.size).toBe(0);
		expect(await dv.fullText('q3')).toBe('# Q3 review\n');
		expect(await listDeleted(deps)).toEqual([]);
	});

	it('Restore after its window ended (another tab, or the timer) brings it back from the Trash', async () => {
		stage.set('q3', { name: 'Q3 review', at: t });
		const [item] = await listDeleted(deps);
		deps.purgeStaged('q3'); // the window ends while the list is open
		await restoreDeleted(item, deps);
		expect(await dv.fullText('q3')).toBe('# Q3 review\n');
		expect(await dv.trashed('q3')).toEqual([]);
	});

	it('Delete now ends the window and purges every file: nothing is left in the Trash, and Restore refuses', async () => {
		stage.set('q3', { name: 'Q3 review', at: t });
		const [item] = await listDeleted(deps);
		await deleteNow(item, deps);
		expect(stage.size).toBe(0);
		expect(await dv.trashed('q3')).toEqual([]);
		expect(await dv.readDeck('q3')).toBeNull();
		expect(await listDeleted(deps)).toEqual([]);
		await expect(restoreDeleted(item, deps)).rejects.toThrow(/no longer in Deleted/);
	});

	it('Restore finds the files that reached the Trash just before it began to listen, without waiting out its 10 s', async () => {
		stage.set('q3', { name: 'Q3 review', at: t });
		const [item] = await listDeleted(deps);
		stage.delete('q3'); // another tab ended the window; its purge is still on the way
		let first = true;
		deps.deckOnShelf = () => false;
		deps.deckFiles = async (id) => {
			const files = await dv.trashed(id);
			if (first) {
				first = false;
				await dv.remove(id); // lands after the first look and before the watch starts: no event comes
			}
			return files;
		};
		deps.watch = () => () => {};
		// flaky-ok: 2 s is a ceiling, 5x under the 10 s fallback it tells apart and far over in-memory work; no wait on it.
		const late = new Promise((done) => setTimeout(() => done('waited'), 2000));
		expect(await Promise.race([restoreDeleted(item, deps).then(() => 'restored'), late])).toBe('restored');
		expect(await dv.fullText('q3')).toBe('# Q3 review\n');
	});

	it('Delete now after the toast\'s Undo brought it back refuses and leaves the deck alone', async () => {
		stage.set('q3', { name: 'Q3 review', at: t });
		const [item] = await listDeleted(deps);
		stage.delete('q3'); // the toast's Undo
		await expect(deleteNow(item, deps)).rejects.toThrow(/no longer in Deleted/);
		expect(await dv.fullText('q3')).toBe('# Q3 review\n');
	});
});

describe('the words on a row', () => {
	const at = Date.UTC(2026, 11, 14, 12);
	it.each([
		[at - 30_000, at + 7 * DAY, 'Deleted just now · 7 days left'],
		[at - 5 * 60_000, at + 7 * DAY - 5 * 60_000, 'Deleted 5 min ago · 7 days left'],
		[at - 3 * 3_600_000, at + 7 * DAY - 3 * 3_600_000, 'Deleted 3 h ago · 7 days left'],
		[at - DAY - 60_000, at + 6 * DAY - 60_000, 'Deleted yesterday · 6 days left'],
		[at - 2 * DAY, at + 5 * DAY, 'Deleted 2 days ago · 5 days left'],
		[at - 6 * DAY - 2 * 3_600_000, at + DAY - 2 * 3_600_000, 'Deleted 6 days ago · 22 h left'],
		[at - 7 * DAY + 20 * 60_000, at + 20 * 60_000, 'Deleted 6 days ago · less than an hour left'],
	])('deleted %i, purged %i: %s', (deletedAt, purgeAt, want) => {
		expect(deletedLabel({ deletedAt, purgeAt }, at)).toBe(want);
	});
});

describe('a deck whose file left the desktop folder', () => {
	// The desktop vault turns a file that went away into a Trash tombstone with no bytes (lib/vault/desktop.ts): the bytes
	// left with the file. Restore would refuse it (`damaged`), so the Deleted tab must not offer it; the deck comes back
	// when its file does (studio-store `awayDeck`).
	it('is not listed, so no Restore is offered that would fail; a deck deleted in the Studio still is', async () => {
		const { memoryBlobs } = await import('@/lib/vault/memory');
		const blobs = memoryBlobs();
		const v = await openMemoryVault({ blobs });
		const away = await v.write('Decks/away.md', '# Away\n');
		await v.write('Decks/kept.md', '# Kept\n');
		await v.remove('Decks/away.md');
		await v.remove('Decks/kept.md');
		blobs.raw.delete(away.sha256); // what an outside remove leaves: a tombstone in the Trash, its bytes gone
		const deps = { vault: async () => v, titleOf: (t: string) => titleFromSource(t, 'Untitled deck'), staged: () => [] } as unknown as TrashDeps;
		expect((await listDeleted(deps)).map((d) => d.id)).toEqual(['kept']);
	});
});
