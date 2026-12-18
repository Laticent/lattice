// @vitest-environment node
// Every storage step that fails quietly says why (#3581): the photo records, the photos, a vault photo's read, and the
// photos in a workspace backup. Each arm forces the failure and checks the warning names the path and the cause; the
// arm beside it checks a run that works says nothing. The deck move's backup cause is in deck-vault.test.ts.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { openMemoryVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { causeOf, resetStorageWarnings, warnStorage } from './media-store';

const mem = installMemoryStorage();

const PHOTO = 'Library/Images/hero.png';
let warn: MockInstance<typeof console.warn>;
let vault: VaultHandle;
const said = () => warn.mock.calls.map(([m]) => String(m));
const failure = (name: string, message: string) => Object.assign(new Error(message), { name });
/** A row whose bytes are a vault file, as slice 2 stores a photo. */
const vaultRow = (name: string, path: string) => ({ id: `id-${name}`, kind: 'image' as const, name, scope: 'library', mime: 'image/png', bytes: 3, width: 1, height: 1, sourceName: `${name}.png`, original: true, addedAt: 1, vault: path, vaultId: 'v1' });

beforeEach(async () => {
	mem.clear();
	resetStorageWarnings();
	warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	vault = await openMemoryVault();
	const { pinStudioVault } = await import('./media-vault');
	pinStudioVault(vault as never);
	// IndexedDB outlives a test: each starts with no photo records.
	const { ASSET_STORE, openDB, reqAsPromise } = await import('./library/asset-db.js');
	await reqAsPromise((await openDB()).transaction(ASSET_STORE, 'readwrite').objectStore(ASSET_STORE).clear());
});
afterEach(async () => {
	warn.mockRestore();
	vi.restoreAllMocks();
	vi.doUnmock('./media-vault');
	vi.doUnmock('./workspace-media');
	vi.resetModules();
	const { pinStudioVault } = await import('./media-vault');
	pinStudioVault(undefined);
});

describe('warnStorage', () => {
	it('names the path and the cause, and says the same thing once', () => {
		warnStorage('here', 'it failed', failure('DataError', 'bad key'));
		warnStorage('here', 'it failed', failure('DataError', 'bad key'));
		warnStorage('here', 'it failed');
		expect(said()).toEqual(['lattice: here: it failed (DataError: bad key)', 'lattice: here: it failed']);
	});
	it('writes an error as one line', () => {
		expect(causeOf(new Error('out of memory'))).toBe('out of memory');
		expect(causeOf(failure('QuotaExceededError', 'full'))).toBe('QuotaExceededError: full');
		expect(causeOf(failure('TypeError', 'TypeError: x is null'))).toBe('TypeError: x is null');
		expect(causeOf('a string')).toBe('a string');
		expect(causeOf(failure('DataError', 'line one\n  line two'))).toBe('DataError: line one line two');
		// Linear in a long run of whitespace (CodeQL's polynomial-regex finding). The run with NO newline is the one that
		// catches a backtracking pattern: `/\s*\n\s*/g` took 33 s on it, past the 20 s test budget; with a newline it matches at once.
		expect(causeOf(failure('DataError', `a${'\t'.repeat(200_000)}b`))).toBe(`DataError: a${'\t'.repeat(200_000)}b`);
		expect(causeOf(failure('DataError', `a${'\t'.repeat(200_000)}\n${'\t'.repeat(200_000)}b`))).toBe('DataError: a b');
	});
	it('never throws, so a catch that warns still swallows its error', () => {
		const getter = Object.defineProperty({}, 'name', {
			get() {
				throw new Error('boom');
			},
		});
		const { proxy, revoke } = Proxy.revocable({}, {});
		revoke();
		for (const hostile of [Object.create(null), getter, proxy]) expect(causeOf(hostile)).toBe('an error that cannot be read');
		expect(() => warnStorage('here', 'it failed', Object.create(null))).not.toThrow();
		expect(said()).toEqual(['lattice: here: it failed (an error that cannot be read)']);
	});
});

describe('the photo records (listMediaRows)', () => {
	it('a failed read of the store says why, and still lists none', async () => {
		const { listMediaRows, putSyncedRow } = await import('./media-store');
		await putSyncedRow(vaultRow('hero', PHOTO));
		expect((await listMediaRows()).map((r) => r.name)).toEqual(['hero']);
		expect(said()).toEqual([]); // a read that works is quiet
		vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
			throw failure('InvalidStateError', 'The database connection is closing.');
		});
		expect(await listMediaRows()).toEqual([]);
		expect(said()).toEqual(['lattice: listMediaRows: the photo records could not be read, so the shelf and any backup list no photos (InvalidStateError: The database connection is closing.)']);
	});
	it('a host with no IndexedDB at all lists none and says nothing, as before', async () => {
		const idb = globalThis.indexedDB;
		vi.resetModules();
		(globalThis as { indexedDB?: unknown }).indexedDB = undefined;
		try {
			const { listMediaRows } = await import('./media-store');
			expect(await listMediaRows()).toEqual([]);
			expect(said()).toEqual([]);
		} finally {
			(globalThis as { indexedDB?: unknown }).indexedDB = idb;
		}
	});
});

describe('the photos (listMedia)', () => {
	it('a photo that cannot be hydrated says why, and the list is still empty', async () => {
		vi.doMock('./media-vault', async (orig) => ({ ...(await orig<typeof import('./media-vault')>()), vaultBlob: async () => Promise.reject(failure('NotReadableError', 'the file went away')) }));
		vi.resetModules();
		const { listMedia, putSyncedRow } = await import('./media-store');
		await putSyncedRow(vaultRow('hero', PHOTO));
		expect(await listMedia()).toEqual([]);
		expect(said()).toEqual(['lattice: listMedia: the photos could not be read, so the shelf and any backup list none (NotReadableError: the file went away)']);
	});
});

describe('a vault photo (vaultBlob through hydrate)', () => {
	it('a read the vault refuses says which file and why; the photo comes back empty, as before', async () => {
		const { hydrate } = await import('./media-store');
		await vault.write(PHOTO, new Blob([new Uint8Array([1, 2, 3])]));
		expect((await hydrate(vaultRow('hero', PHOTO))).blob.size).toBe(3);
		expect(said()).toEqual([]);
		vault.read = async () => Promise.reject(failure('VaultError', `vault: the bytes of ${PHOTO} are missing`));
		expect((await hydrate(vaultRow('hero', PHOTO))).blob.size).toBe(0);
		expect(said()).toEqual([`lattice: vaultBlob: ${PHOTO} could not be read, so it shows as unreadable and a backup leaves it out (VaultError: vault: the bytes of ${PHOTO} are missing)`]);
	});
	it('a vault photo with no vault open says so', async () => {
		const { pinStudioVault } = await import('./media-vault');
		pinStudioVault(null);
		const { hydrate } = await import('./media-store');
		expect((await hydrate(vaultRow('hero', PHOTO))).blob.size).toBe(0);
		await hydrate(vaultRow('hero-2', 'Library/Images/hero-2.png'));
		// Once for the shelf, not once per photo.
		expect(said()).toEqual(['lattice: vaultBlob: a photo is in the vault, but no vault opened, so every vault photo shows as unreadable and a backup leaves them out']);
	});
});

describe('the photos in a workspace backup (packWorkspace)', () => {
	it('a pack of the photos that fails says why, names it in the report, and the backup is still written', async () => {
		vi.doMock('./workspace-media', async (orig) => ({ ...(await orig<typeof import('./workspace-media')>()), packMedia: async () => Promise.reject(failure('RangeError', 'Array buffer allocation failed')) }));
		vi.resetModules();
		const { pinStudioVault } = await import('./media-vault');
		pinStudioVault(vault as never);
		const { packWorkspace } = await import('./workspace-backup');
		const report = { refdocsBytes: 0 } as { refdocsBytes: number; mediaError?: string };
		const zip = await packWorkspace(1, report);
		expect(zip.size).toBeGreaterThan(0);
		expect(report.mediaError).toBe('RangeError: Array buffer allocation failed');
		expect(said()).toEqual(['lattice: packWorkspace: the photos could not be packed, so this backup holds none (RangeError: Array buffer allocation failed)']);
	});
	it('a pack that works says nothing and reports no error', async () => {
		const { packWorkspace } = await import('./workspace-backup');
		const report = { refdocsBytes: 0 } as { refdocsBytes: number; mediaError?: string };
		await packWorkspace(1, report);
		expect(report.mediaError).toBeUndefined();
		expect(said()).toEqual([]);
	});
});
