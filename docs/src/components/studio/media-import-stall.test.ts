// @vitest-environment node
// A browser that stops answering in the middle of adding a photo: the person is told and let go, and nothing arrives later.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openMemoryVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { importPhotoBatch } from './media-import-batch';
import { listMedia, saveMedia } from './media-store';
import { pinStudioVault, withMediaFiles } from './media-vault';

// The browser's own locks, which Node does not have: the files' lock queues across tabs, every other lock is free here.
const filesLock = vi.hoisted(() => {
	let last: Promise<unknown> = Promise.resolve();
	const request = <T>(name: string, _how: unknown, fn: () => Promise<T>): Promise<T> => {
		if (name !== 'feybon-media-files') return fn();
		const mine = last.then(fn);
		last = mine.catch(() => {});
		return mine;
	};
	Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: { request } });
	return <T>(fn: () => Promise<T>) => request('feybon-media-files', {}, fn);
});
installMemoryStorage();
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0xff, 0xd9]);
const photo = (name: string) => new File([JPEG], name, { type: 'image/jpeg' });
const record = (name: string) => ({ kind: 'image' as const, name, scope: 'library', blob: new Blob([JPEG], { type: 'image/jpeg' }), mime: 'image/jpeg', bytes: JPEG.length, width: 1, height: 1, sourceName: `${name}.jpg`, original: true });
let vault: VaultHandle;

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
	await vi.advanceTimersByTimeAsync(61_000);
	expect(await saving).toBe("Can't add — another Feybon tab is busy with the Library and has not finished. Close that tab, then try again.");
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
	finish();
	await withMediaFiles(async () => {});
	expect(await listMedia()).toEqual([]);
	expect((await vault.list('Library/Images')).filter((e) => !e.deleted)).toEqual([]);
});

it('a record that was being written when the save was given up is taken out again', async () => {
	const { ASSET_STORE, openDB } = await import('./library/asset-db.js');
	// Another writer keeps the records busy, so this save's own write waits behind it.
	let busy = true;
	const store = (await openDB()).transaction(ASSET_STORE, 'readwrite').objectStore(ASSET_STORE);
	const hold = () => {
		store.get('nobody').onsuccess = () => busy && hold();
	};
	hold();
	const write = vi.spyOn(vault, 'write');
	// A file of its own, so the save does not read the records before it writes.
	const saving = saveMedia(record('hero'), 1).catch((e: Error) => e.message);
	await vi.waitFor(() => expect(write).toHaveBeenCalled());
	await write.mock.results[0].value;
	await vi.advanceTimersByTimeAsync(61_000);
	expect(await saving).toMatch(/so nothing was saved/);
	busy = false;
	await vi.waitFor(async () => {
		expect(await listMedia()).toEqual([]);
		expect((await vault.list('Library/Images')).filter((e) => !e.deleted)).toEqual([]);
	});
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
