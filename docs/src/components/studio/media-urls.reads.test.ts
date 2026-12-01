// @vitest-environment node
// #3644: the asset map is built from the rows alone, and a photo's bytes are read only when something shows it. Real
// IndexedDB (fake-indexeddb) and the real vault over it; the one spy counts the vault reads, which is the cost the
// phone paid (40 photos, 38.9 MB, 1.7–1.9 s before a deck that names one could draw its first slide).
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteAsset, listAssets, openDB, reqAsPromise } from './library/asset-store.js';
import { deleteMedia, LIBRARY_SCOPE, type NewMedia, saveMedia, setMediaScope } from './media-store';
import { assetChoices, assetStamp, dataUrlsFor, ensureAssetAlts, ensureAssetImageSize, ensureAssetUrls, ensureAssetUrlsFor, hasAssetName, missingAssetNames, refreshAssetUrls, resetAssetUrlsForTests, setActiveAssetDeck } from './media-urls';
import * as vault from './media-vault';
import { photoUrl } from './photo-ink-read';

const reads: string[] = [];
let counting = false;
/** Runs before each vault read: a test sets it to hold a read open or make it fail. */
let beforeRead: ((path: string) => Promise<void>) | null = null;

const make = (name: string, over: Partial<NewMedia> = {}): NewMedia => ({
	kind: 'image', name, scope: LIBRARY_SCOPE, blob: new Blob([name], { type: 'image/png' }), mime: 'image/png',
	bytes: name.length, width: 640, height: 480, sourceName: `${name}.png`, original: true, caption: `${name} alt`, ...over,
});

async function shelf(names: string[], over: Partial<NewMedia> = {}) {
	let t = 1;
	for (const n of names) await saveMedia(make(n, over), t++);
}

beforeEach(async () => {
	resetAssetUrlsForTests();
	for (const a of await listAssets()) await deleteAsset(a.id);
	const v = await vault.studioVault();
	for (const e of await v!.list('', { recursive: true })) await v!.remove(e.path);
	// Count every read of a file's bytes through the vault the Studio uses (one instance per page), wrapped once.
	if (!counting) {
		counting = true;
		const read = v!.read.bind(v);
		v!.read = (async (path: string, ...rest: unknown[]) => {
			reads.push(path);
			if (beforeRead) await beforeRead(path);
			return (read as (...a: unknown[]) => ReturnType<typeof read>)(path, ...rest);
		}) as NonNullable<typeof v>["read"];
	}
	reads.length = 0;
	beforeRead = null;
});

describe('the first render reads only its own photos', () => {
	it('stores these photos in the vault, so the reads below are real reads', async () => {
		await shelf(['a', 'b']);
		await ensureAssetUrls();
		expect(reads).toHaveLength(2);
	});

	it('builds the map from the rows: opening a deck reads no photo bytes', async () => {
		await shelf(['a', 'b', 'c', 'd']);
		await setActiveAssetDeck('deck-1');
		expect(reads).toEqual([]);
		// The names, sizes and descriptions are there before any byte is read, so frames hold their size.
		expect(['a', 'b', 'c', 'd'].every(hasAssetName)).toBe(true);
		expect((await ensureAssetImageSize())('blob:x', 'asset:c')).toEqual({ w: 640, h: 480 });
		expect((await ensureAssetAlts()).c).toBe('c alt');
		expect(reads).toEqual([]);
	});

	it('reads the bytes of the photos the source names, and no others', async () => {
		await shelf(['a', 'b', 'c', 'd']);
		const map = await ensureAssetUrlsFor('# Slide\n\n![](asset:b)');
		expect(Object.keys(map)).toEqual(['b']);
		expect(map.b).toMatch(/^blob:/);
		expect(reads).toHaveLength(1);
	});

	it('reads a photo once, however many renders ask for it at the same time', async () => {
		await shelf(['a', 'b']);
		await Promise.all([ensureAssetUrlsFor('![](asset:a)'), ensureAssetUrlsFor('![](asset:A)'), ensureAssetUrlsFor(['a'])]);
		await ensureAssetUrlsFor('![](asset:a)');
		expect(reads).toHaveLength(1);
	});

	it('does not bump the stamp when bytes arrive: loading one slide’s photo re-renders nothing', async () => {
		await shelf(['a', 'b']);
		await setActiveAssetDeck(null);
		const stamp = assetStamp();
		await ensureAssetUrlsFor('![](asset:a)');
		await ensureAssetUrls();
		expect(assetStamp()).toBe(stamp);
	});
});

describe('what must still hold', () => {
	it('an export reads every photo the deck uses, in full, before it renders', async () => {
		await shelf(['a', 'b', 'c']);
		await ensureAssetUrlsFor('![](asset:a)');
		const out = await dataUrlsFor('![](asset:a)\n\n---\n\n![](asset:c)');
		expect(Object.keys(out).sort()).toEqual(['a', 'c']);
		expect(atob(out.c.split(',')[1])).toBe('c');
		expect(atob(out.a.split(',')[1])).toBe('a');
		expect(reads).toHaveLength(2);
	});

	it('the picker and completion still list every visible photo', async () => {
		await shelf(['a', 'b', 'c']);
		await setActiveAssetDeck('deck-1');
		expect(assetChoices().map((c) => c.name).sort()).toEqual(['a', 'b', 'c']);
		expect(Object.keys(await ensureAssetUrls()).sort()).toEqual(['a', 'b', 'c']);
	});

	it('another deck’s photo still resolves to the stand-in, and its bytes are never read', async () => {
		await saveMedia(make('mine', { scope: 'deck-1' }), 1);
		const theirs = await saveMedia(make('theirs', { scope: 'deck-2' }), 2);
		await setActiveAssetDeck('deck-1');
		const map = await ensureAssetUrlsFor('![](asset:mine) ![](asset:theirs)');
		expect(Object.keys(map)).toEqual(['mine']);
		expect(hasAssetName('theirs')).toBe(false);
		expect(await missingAssetNames('![](asset:theirs)')).toEqual(['theirs']);
		expect(reads).not.toContain(theirs.vault);
		expect(reads).toHaveLength(1);
	});
});

describe('when a read fails or races an edit (the checker on #3692)', () => {
	it('an export names a photo whose bytes cannot be read, and leaves it out', async () => {
		await shelf(['a']);
		await setActiveAssetDeck(null);
		beforeRead = async () => {
			throw new Error('the vault cannot read it');
		};
		expect(await dataUrlsFor('![](asset:a)')).toEqual({});
		expect(await missingAssetNames('![](asset:a)')).toEqual(['a']);
	});

	it('one failed read in the preview does not cost a later export its photo', async () => {
		await shelf(['a']);
		await setActiveAssetDeck(null);
		beforeRead = async () => {
			throw new Error('a moment the vault cannot read');
		};
		expect((await ensureAssetUrlsFor(['a'])).a).toBeUndefined();
		beforeRead = null;
		const out = await dataUrlsFor('![](asset:a)');
		expect(out.a).toBe(`data:image/png;base64,${btoa('a')}`);
		expect(await missingAssetNames('![](asset:a)')).toEqual([]);
	});

	it('a photo renamed while its bytes load is drawn under its new name', async () => {
		const rec = await saveMedia(make('a'), 1);
		await setActiveAssetDeck(null);
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		// Hold the preview's read open; any read after it goes through.
		let n = 0;
		beforeRead = () => (n++ === 0 ? held : Promise.resolve());
		const first = ensureAssetUrlsFor(['a']);
		const { renameMedia } = await import('./media-edit');
		await renameMedia(rec.id, 'b');
		await refreshAssetUrls();
		const second = ensureAssetUrlsFor(['b']);
		release();
		await first;
		expect((await second).b).toMatch(/^blob:/);
		// And the old name, kept as an alias, still draws the same photo.
		expect((await ensureAssetUrlsFor(['a'])).a).toBe((await ensureAssetUrlsFor(['b'])).b);
	});

	it('a photo deleted while its bytes load gets no URL', async () => {
		const rec = await saveMedia(make('a'), 1);
		await setActiveAssetDeck(null);
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		beforeRead = () => held;
		const created = vi.spyOn(URL, 'createObjectURL');
		const first = ensureAssetUrlsFor(['a']);
		await deleteMedia(rec.id);
		await refreshAssetUrls();
		release();
		expect((await first).a).toBeUndefined();
		expect(created).not.toHaveBeenCalled();
		created.mockRestore();
	});
});

describe('a photo that leaves the shelf while its bytes load (the checker on 45279d56)', () => {
	/** Hold the first vault read open until `release()`; reads after it go through. */
	function holdFirstRead() {
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		let n = 0;
		beforeRead = () => (n++ === 0 ? held : Promise.resolve());
		return () => release();
	}

	it('a deck switch and back draws the photo again', async () => {
		await saveMedia(make('p', { scope: 'deck-A' }), 1);
		await setActiveAssetDeck('deck-A');
		const release = holdFirstRead();
		const first = ensureAssetUrlsFor(['p']);
		await setActiveAssetDeck('deck-B');
		release();
		await first;
		await setActiveAssetDeck('deck-A');
		expect((await ensureAssetUrlsFor('![](asset:p)')).p).toMatch(/^blob:/);
	});

	it('a scope flip and back draws the photo again', async () => {
		const rec = await saveMedia(make('q'), 1);
		await setActiveAssetDeck('deck-A');
		const release = holdFirstRead();
		const first = ensureAssetUrlsFor(['q']);
		await setMediaScope(rec.id, 'deck-B');
		await refreshAssetUrls();
		release();
		await first;
		await setMediaScope(rec.id, LIBRARY_SCOPE);
		await refreshAssetUrls();
		expect((await ensureAssetUrlsFor(['q'])).q).toMatch(/^blob:/);
	});

	it('a photo that left view while its bytes loaded gets no URL until it is back in view', async () => {
		await saveMedia(make('r', { scope: 'deck-A' }), 1);
		await setActiveAssetDeck('deck-A');
		const release = holdFirstRead();
		const created = vi.spyOn(URL, 'createObjectURL');
		const first = ensureAssetUrlsFor(['r']);
		// Out of view while the read is held; the read still returns the photo's bytes.
		await setActiveAssetDeck('deck-B');
		release();
		expect((await first).r).toBeUndefined();
		expect(created).not.toHaveBeenCalled();
		created.mockRestore();
	});
});

describe('a row that holds its own bytes, and they are empty (the grader on 90edd72c)', () => {
	it('gets no URL and is named in an export, like an empty vault read', async () => {
		const rec = await saveMedia(make('e'), 1);
		// Rewrite the stored row as an inline row whose bytes are empty, as a 'rows'-direction save of a 0-byte file is.
		const db = await openDB();
		const store = db.transaction('assets', 'readwrite').objectStore('assets');
		const row = (await reqAsPromise(store.get(rec.id))) as Record<string, unknown>;
		const { vault: _v, ...inline } = row;
		await reqAsPromise(db.transaction('assets', 'readwrite').objectStore('assets').put({ ...inline, blob: new Blob([], { type: 'image/png' }) }));
		await setActiveAssetDeck(null);
		expect((await ensureAssetUrlsFor(['e'])).e).toBeUndefined();
		expect(await dataUrlsFor('![](asset:e)')).toEqual({});
		expect(await missingAssetNames('![](asset:e)')).toEqual(['e']);
	});
});

describe('the ink read of a Library photo (photoUrl)', () => {
	it('returns that photo’s URL, reads only its bytes, and matches its name in any case', async () => {
		await shelf(['a', 'b', 'c', 'd']);
		const url = await photoUrl('asset:B');
		expect(url).toMatch(/^blob:/);
		// The ink pick of one card reads one photo, not the shelf (the grader on 75d3330d).
		expect(reads).toHaveLength(1);
		expect(await photoUrl(' asset:b ')).toBe(url);
		expect(reads).toHaveLength(1);
		expect(await photoUrl('asset:nope')).toBeNull();
		expect(reads).toHaveLength(1);
	});
});
