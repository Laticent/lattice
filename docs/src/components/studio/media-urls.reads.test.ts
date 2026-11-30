// @vitest-environment node
// #3644: the asset map is built from the rows alone, and a photo's bytes are read only when something shows it. Real
// IndexedDB (fake-indexeddb) and the real vault over it; the one spy counts the vault reads, which is the cost the
// phone paid (40 photos, 38.9 MB, 1.7–1.9 s before a deck that names one could draw its first slide).
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { deleteAsset, listAssets } from './library/asset-store.js';
import { LIBRARY_SCOPE, type NewMedia, saveMedia } from './media-store';
import { assetChoices, assetStamp, dataUrlsFor, ensureAssetAlts, ensureAssetImageSize, ensureAssetUrls, ensureAssetUrlsFor, hasAssetName, missingAssetNames, resetAssetUrlsForTests, setActiveAssetDeck } from './media-urls';
import * as vault from './media-vault';

const reads: string[] = [];
let counting = false;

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
		v!.read = ((path: string, ...rest: unknown[]) => {
			reads.push(path);
			return (read as (...a: unknown[]) => ReturnType<typeof read>)(path, ...rest);
		}) as NonNullable<typeof v>["read"];
	}
	reads.length = 0;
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
