// @vitest-environment node
// A browser that stops answering in the middle of adding a photo: the person is told and let go, and nothing arrives later.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openMemoryVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { importVideo, measureFormats } from './media-import';
import { importPhotoBatch } from './media-import-batch';
import { deleteMedia, listMedia, saveMedia } from './media-store';
import { pinStudioVault, withMediaFiles } from './media-vault';

// The browser's own locks, which Node does not have: the files' lock queues across tabs, every other lock is free here.
const filesLock = vi.hoisted(() => {
	let last: Promise<unknown> = Promise.resolve();
	const held: { name: string; clientId: string }[] = [];
	const pending: typeof held = [];
	const as = (clientId: string) => <T>(name: string, how: unknown, run?: () => Promise<T>): Promise<T> => {
		const fn = (run ?? how) as () => Promise<T>;
		const me = { name, clientId };
		const files = name === 'feybon-media-files';
		if (files) pending.push(me);
		const mine = (files ? last : Promise.resolve()).then(async () => {
			if (files) pending.splice(pending.indexOf(me), 1);
			held.push(me);
			try {
				return await fn();
			} finally {
				held.splice(held.indexOf(me), 1);
			}
		});
		if (files) last = mine.catch(() => {});
		return mine;
	};
	const query = async () => ({ held: [...held], pending: [...pending] });
	Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: { request: as('this tab'), query } });
	return <T>(fn: () => Promise<T>) => as('another tab')('feybon-media-files', {}, fn);
});
installMemoryStorage();
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0xff, 0xd9]);
const photo = (name: string) => new File([JPEG], name, { type: 'image/jpeg' });
const record = (name: string) => ({ kind: 'image' as const, name, scope: 'library', blob: new Blob([JPEG], { type: 'image/jpeg' }), mime: 'image/jpeg', bytes: JPEG.length, width: 1, height: 1, sourceName: `${name}.jpg`, original: true });
let vault: VaultHandle;
/** Every file of a photo, its record for sync too, and what the Trash holds. */
const filesKept = async () => [...(await vault.list('Library/Images')), ...(await vault.list('.feybon/media'))];

beforeEach(async () => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	vault = await openMemoryVault();
	pinStudioVault(vault as never);
	const { ASSET_STORE, openDB, reqAsPromise } = await import('./library/asset-db.js');
	await reqAsPromise((await openDB()).transaction(ASSET_STORE, 'readwrite').objectStore(ASSET_STORE).clear());
	// Only the clock that gives up is faked: fake-indexeddb runs on setImmediate.
	vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	pinStudioVault(undefined);
});

it('a photo the browser never opens is refused in words, and the batch stops there', async () => {
	const opened = vi.fn(() => new Promise(() => {}));
	vi.stubGlobal('createImageBitmap', opened);
	const adding = importPhotoBatch([photo('a.jpg'), photo('b.jpg'), photo('c.jpg')], 'library', 'original');
	await vi.waitFor(() => expect(opened).toHaveBeenCalled());
	await vi.advanceTimersByTimeAsync(120_000);
	expect((await adding).failed).toEqual(['a.jpg was not added: the browser stopped answering while it opened the photo. Try again. If it happens again, reload the page first. 2 more were not added either.']);
	expect(opened).toHaveBeenCalledTimes(1);
});

it('a save behind a stuck tab is given up in words, and does not land when that tab lets go', async () => {
	let letGo = () => {};
	const stuck = filesLock(() => new Promise<void>((r) => (letGo = r))); // as another tab takes it, not through this tab's own door
	const write = vi.spyOn(vault, 'write');
	const saving = saveMedia(record('hero'), 1).catch((e: Error) => e.message);
	await vi.advanceTimersByTimeAsync(181_000);
	expect(await saving).toBe("The file was not added: another Feybon tab is busy with the Library and has not finished. Close that tab, then try again.");
	letGo();
	await stuck;
	await withMediaFiles(async () => {}); // the given-up save has had its turn
	expect(write).not.toHaveBeenCalled();
	expect(await listMedia()).toEqual([]);
	await expect(saveMedia(record('hero'), 2)).resolves.toMatchObject({ name: 'hero' });
});

it('a file whose write came back too late is taken out again', async () => {
	let finish = () => {};
	const own = vault.write.bind(vault);
	vi.spyOn(vault, 'write').mockImplementation(async (...a) => {
		const done = await own(...a);
		await new Promise<void>((r) => (finish = r));
		return done;
	});
	const saving = saveMedia(record('hero'), 1).catch((e: Error) => e.message);
	await vi.waitFor(() => expect(vault.write).toHaveBeenCalled());
	await vi.advanceTimersByTimeAsync(61_000);
	expect(await saving).toMatch(/storage stopped answering/);
	const put = vi.spyOn(IDBObjectStore.prototype, 'put');
	finish();
	await withMediaFiles(async () => {});
	expect(put, 'its record was never written').not.toHaveBeenCalled();
	expect(await listMedia()).toEqual([]);
	expect(await filesKept()).toEqual([]);
});

/** Another writer keeps the photo records busy until the returned function is called. */
async function holdRecords(): Promise<() => void> {
	const { ASSET_STORE, openDB } = await import('./library/asset-db.js');
	let busy = true;
	const store = (await openDB()).transaction(ASSET_STORE, 'readwrite').objectStore(ASSET_STORE);
	const hold = () => {
		store.get('nobody').onsuccess = () => busy && hold();
	};
	hold();
	return () => (busy = false);
}

/** A save whose file is written and whose record waits behind `holdRecords`, given up. */
async function giveUpAtRecord() {
	const write = vi.spyOn(vault, 'write');
	const saving = saveMedia(record('hero'), 1).catch((e: Error) => e.message);
	await vi.waitFor(() => expect(write).toHaveBeenCalled());
	await write.mock.results[0].value;
	await vi.advanceTimersByTimeAsync(61_000);
	expect(await saving).toMatch(/this browser's storage stopped answering/);
}

it('a save given up at its record leaves nothing, in the Trash either, and the second try keeps the name', async () => {
	const free = await holdRecords();
	await giveUpAtRecord();
	vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
	const again = importPhotoBatch([photo('hero.jpg')], 'library', 'original');
	free();
	expect(await again).toMatchObject({ saved: ['hero'], renamed: [], failed: [] });
	expect(await filesKept()).toHaveLength(1);
});

it('a record past the point of undoing is taken out again', async () => {
	const free = await holdRecords();
	vi.spyOn(IDBTransaction.prototype, 'abort').mockImplementation(() => {
		throw new DOMException('too late', 'InvalidStateError');
	});
	await giveUpAtRecord();
	free();
	await withMediaFiles(async () => {});
	expect(await listMedia()).toEqual([]);
	expect(await filesKept()).toEqual([]);
});

it('photo records that never answer are said in words too, before the first photo is opened', async () => {
	const free = await holdRecords();
	const adding = importPhotoBatch([photo('a.jpg'), photo('b.jpg')], 'library', 'original');
	await vi.advanceTimersByTimeAsync(61_000);
	expect((await adding).failed).toEqual(["a.jpg was not added: this browser's storage stopped answering. Try again. If it happens again, reload the page first. 1 more was not added either."]);
	free();
});

it('a photo behind large clips of this tab waits for them, however long they take', async () => {
	const own = vault.write.bind(vault);
	const finish: (() => void)[] = [];
	const slow: typeof vault.write = async (...a) => {
		await new Promise<void>((r) => finish.push(r));
		return own(...a);
	};
	vi.spyOn(vault, 'write').mockImplementationOnce(slow).mockImplementationOnce(slow);
	// Two sizes: the same bytes twice would be stored once.
	const clip = (name: string, mb: number) => ({ ...record(name), kind: 'video' as const, mime: 'video/mp4', blob: new Blob([new Uint8Array(mb * 1_048_576)], { type: 'video/mp4' }) });
	const clips = [saveMedia(clip('one', 50), 1), saveMedia(clip('two', 49), 1)];
	const photo = saveMedia(record('hero'), 2);
	for (const i of [0, 1]) {
		await vi.waitFor(() => expect(finish).toHaveLength(i + 1));
		await vi.advanceTimersByTimeAsync(105_000); // past the minute, within a second more for each megabyte
		finish[i]();
		await clips[i];
	}
	await expect(photo).resolves.toMatchObject({ name: 'hero' }); // 210 s, more than one turn
});

it('a save behind a stuck save of this tab does not blame another tab', async () => {
	let fail = (_: Error) => {};
	vi.spyOn(vault, 'write').mockImplementation(() => new Promise((_, no) => (fail = no)));
	const first = saveMedia(record('a'), 1).catch(() => {});
	await vi.waitFor(() => expect(vault.write).toHaveBeenCalled());
	const second = saveMedia(record('b'), 2).catch((e: Error) => e.message);
	await vi.advanceTimersByTimeAsync(181_000);
	expect(await second).toMatch(/this browser's storage stopped answering/);
	fail(new Error('gone'));
	await first;
});

it('a clip whose second read never answers is let go', async () => {
	const head = Uint8Array.from([0, 0, 0, 16, ...new TextEncoder().encode('ftypisom'), 0, 0, 0, 0]);
	const clip = new File([head], 'clip.mp4', { type: 'video/mp4' });
	const slice = clip.slice.bind(clip);
	const reads = vi.fn(() => new Promise<ArrayBuffer>(() => {}));
	vi.spyOn(clip, 'slice').mockImplementationOnce(slice).mockImplementation((...a) => Object.assign(slice(...a), { arrayBuffer: reads }));
	const adding = importVideo(clip, 'library').catch((e: Error) => e.message);
	await vi.waitFor(() => expect(reads).toHaveBeenCalled());
	await vi.advanceTimersByTimeAsync(120_000);
	expect(await adding).toMatch(/stopped answering while it read the file/);
});

it('the silence is said first, so a list cut to two still shows it', async () => {
	let n = 0;
	vi.stubGlobal('createImageBitmap', () => (++n < 3 ? Promise.reject(new Error('no')) : new Promise(() => {})));
	const adding = importPhotoBatch(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map(photo), 'library', 'original');
	await vi.waitFor(() => expect(n).toBe(3));
	await vi.advanceTimersByTimeAsync(120_000);
	expect((await adding).failed).toEqual([expect.stringMatching(/^c\.jpg was not added: .* 1 more was not added either\.$/), expect.stringMatching(/^a\.jpg/), expect.stringMatching(/^b\.jpg/)]);
});

it('measuring the picked photos stops at the first the browser never opens', async () => {
	const opened = vi.fn(() => new Promise(() => {}));
	vi.stubGlobal('createImageBitmap', opened);
	const sizes = measureFormats([photo('a.jpg'), photo('b.jpg')]);
	await vi.waitFor(() => expect(opened).toHaveBeenCalled());
	await vi.advanceTimersByTimeAsync(120_000);
	expect((await sizes).sampled).toBe(0);
	expect(opened).toHaveBeenCalledTimes(1);
});

it('a slow save that keeps moving is never cut short', async () => {
	const own = vault.write.bind(vault);
	let letGo = () => {};
	let finish = () => {};
	vi.spyOn(vault, 'write').mockImplementation(async (...a) => {
		await new Promise<void>((r) => (finish = r));
		return own(...a);
	});
	const before = filesLock(() => new Promise<void>((r) => (letGo = r)));
	const saving = saveMedia(record('hero'), 1);
	await vi.advanceTimersByTimeAsync(55_000);
	letGo();
	await before;
	await vi.waitFor(() => expect(vault.write).toHaveBeenCalled());
	await vi.advanceTimersByTimeAsync(55_000); // 110 s in all, and no step took a minute
	finish();
	await expect(saving).resolves.toMatchObject({ name: 'hero' });
});

it('restoring a backup gives up the rest at once when the storage goes silent', async () => {
	const { default: JSZip } = await import('jszip');
	const { packMedia, restoreMedia } = await import('./workspace-media');
	const { png } = await import('./test-images');
	const kept = (name: string, seed: number) => ({ ...record(name), blob: new Blob([png(seed) as BlobPart], { type: 'image/png' }), mime: 'image/png', bytes: png(seed).length });
	for (const [i, name] of ['a', 'b', 'c'].entries()) await saveMedia(kept(name, i + 1), 1);
	const zip = new JSZip();
	await packMedia(zip as never);
	for (const m of await listMedia()) await deleteMedia(m.id);
	let fail = (_: Error) => {};
	vi.spyOn(vault, 'write').mockImplementation(() => new Promise((_, no) => (fail = no)));
	const restoring = restoreMedia(zip as never, 2, { backupDeckIds: new Set(), copies: {} });
	await vi.waitFor(() => expect(vault.write).toHaveBeenCalled());
	await vi.advanceTimersByTimeAsync(62_000);
	const { restored, refused } = await restoring;
	expect(restored).toBe(0);
	expect(refused.map((r) => r.why)).toEqual([expect.stringMatching(/storage stopped answering/), expect.stringMatching(/storage stopped answering/), expect.stringMatching(/storage stopped answering/)]);
	expect(vault.write).toHaveBeenCalledTimes(1);
	fail(new Error('gone'));
});
