// @vitest-environment node
// Library photos on other devices (the follow-on to Drive sync slice 6): the record file a photo writes, and what a
// device does with a record that arrives. One `assets` store per process, so "another device" is this store wiped
// and the files left in the vault, as a pull leaves them. The two-device run on real engines is docs/e2e/drive-sync.spec.ts.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDB } from './library/asset-db.js';
import { deleteAsset, listAssets } from './library/asset-store.js';
import { LIBRARY_SCOPE, listMedia, type NewMedia, saveMedia, setMediaCaption } from './media-store';
import { mediaSyncHooks, parseRecord, recordPath, toRecord } from './media-sync';
import { MEDIA_RECORD_DIR, studioVault } from './media-vault';

if (typeof localStorage === 'undefined') {
	const m = new Map<string, string>();
	(globalThis as { localStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> }).localStorage = {
		getItem: (k) => m.get(k) ?? null,
		setItem: (k, v) => void m.set(k, String(v)),
		removeItem: (k) => void m.delete(k),
	};
}

const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255);
const photo = (name: string, b: Uint8Array): NewMedia => ({
	kind: 'image', name, scope: LIBRARY_SCOPE, blob: new Blob([b as BlobPart], { type: 'image/png' }), mime: 'image/png',
	bytes: b.length, width: 4, height: 4, sourceName: `${name}.png`, original: true,
});
const vault = async () => {
	const v = await studioVault();
	if (!v) throw new Error('no vault');
	return v;
};
const text = async (path: string) => (await (await vault()).read(path)).text();
/** Wipe the rows but keep the vault's files: what another device holds after a pull, before it lists anything. */
async function wipeRows() {
	const t = (await openDB()).transaction('assets', 'readwrite');
	t.objectStore('assets').clear();
	await new Promise<void>((ok, no) => {
		t.oncomplete = () => ok();
		t.onerror = () => no(t.error);
	});
}
async function empty() {
	for (const a of await listAssets()) await deleteAsset(a.id);
	const v = await vault();
	for (const e of await v.list('', { recursive: true })) await v.remove(e.path);
}
beforeEach(empty);
afterEach(empty);

describe('a photo on another device', () => {
	it('writes a record file once, lists the photo on a device that pulls it, and writes nothing back', async () => {
		const saved = await saveMedia(photo('hero', bytes(256, 1)), 7);
		await setMediaCaption(saved.id, 'a red door');
		const hooks = mediaSyncHooks(await vault(), () => {});
		await hooks.publish();
		const rec = JSON.parse(await text(recordPath(saved.id)));
		expect(rec).toMatchObject({ v: 1, id: saved.id, name: 'hero', caption: 'a red door', vault: saved.vault });
		expect(rec.blob).toBeUndefined();
		expect(rec.vaultId).toBeUndefined();
		const rev = (await (await vault()).list(MEDIA_RECORD_DIR))[0].revision;
		await hooks.publish();
		expect((await (await vault()).list(MEDIA_RECORD_DIR))[0].revision, 'an unchanged shelf writes nothing').toBe(rev);

		// Another device: the record and the bytes arrived, the shelf is empty.
		await wipeRows();
		let heard = 0;
		const other = mediaSyncHooks(await vault(), () => heard++);
		await other.arrived([recordPath(saved.id), saved.vault as string]);
		const [m] = await listMedia();
		expect(m).toMatchObject({ id: saved.id, name: 'hero', caption: 'a red door' });
		expect(new Uint8Array(await m.blob.arrayBuffer())).toEqual(bytes(256, 1));
		expect(heard).toBe(1);
		const rev2 = (await (await vault()).list(MEDIA_RECORD_DIR))[0].revision;
		await other.publish();
		expect((await (await vault()).list(MEDIA_RECORD_DIR))[0].revision, 'the arrived record is not sent back').toBe(rev2);
	});

	it('takes new details for a photo it already lists, and keeps its own bytes', async () => {
		const saved = await saveMedia(photo('hero', bytes(64, 2)), 7);
		const hooks = mediaSyncHooks(await vault(), () => {});
		const rec = { ...toRecord({ ...saved, blob: undefined }), caption: 'from the laptop' };
		await (await vault()).write(recordPath(saved.id), JSON.stringify(rec));
		await hooks.arrived([recordPath(saved.id)]);
		const [m] = await listMedia();
		expect(m.caption).toBe('from the laptop');
		expect(new Uint8Array(await m.blob.arrayBuffer())).toEqual(bytes(64, 2));
	});

	it('does not list a record whose name another photo here holds (ONE NAME, ONE ASSET)', async () => {
		const mine = await saveMedia(photo('logo', bytes(32, 3)), 7);
		const theirs = { ...toRecord({ ...mine, blob: undefined }), id: 'other-device-1', vault: 'Library/Images/other-device-1.png' };
		await (await vault()).write(recordPath('other-device-1'), JSON.stringify(theirs));
		let heard = 0;
		await mediaSyncHooks(await vault(), () => heard++).arrived([recordPath('other-device-1')]);
		expect((await listMedia()).map((m) => m.id)).toEqual([mine.id]);
		expect(heard).toBe(0);
	});
});

describe('a record from Drive is untrusted', () => {
	const good = () => ({ v: 1, id: 'p1', kind: 'image', name: 'hero', scope: 'library', mime: 'image/png', bytes: 10, width: 4, height: 4, sourceName: 'hero.png', original: true, addedAt: 1, vault: 'Library/Images/p1.png' });
	it('reads a well-formed record', () => {
		expect(parseRecord(JSON.stringify(good()), 'p1')).toMatchObject({ id: 'p1', name: 'hero', vault: 'Library/Images/p1.png' });
	});
	it.each([
		['a vault path outside the media folders', { vault: 'Decks/q3.md' }],
		['a vault path that climbs out', { vault: 'Library/Images/../../Decks/q3.md' }],
		['a photo in the videos folder', { vault: 'Library/Videos/p1.mp4' }],
		['a type the Library does not store', { mime: 'image/svg+xml' }],
		['a name a deck cannot write', { name: 'Hero Shot' }],
		['an id that is not the file name', { id: 'p2' }],
		['a thumbnail that is not a JPEG data URL', { thumb: 'javascript:alert(1)' }],
		['a size that is not a whole number', { bytes: -1 }],
		['another format', { v: 2 }],
	])('refuses %s', (_why, patch) => {
		expect(parseRecord(JSON.stringify({ ...good(), ...patch }), 'p1')).toBeNull();
	});
	it('cleans the free-text details as a backup restore does', () => {
		const r = parseRecord(JSON.stringify({ ...good(), caption: 'line\u0000one‮', webSource: 'javascript:alert(1)', taken: '2026-02-31' }), 'p1');
		expect(r?.caption).toBe('line one');
		expect(r?.webSource).toBeUndefined();
		expect(r?.taken).toBeUndefined();
	});
	it('refuses text that is not JSON, or not an object', () => {
		expect(parseRecord('nope', 'p1')).toBeNull();
		expect(parseRecord('[1]', 'p1')).toBeNull();
	});
});
