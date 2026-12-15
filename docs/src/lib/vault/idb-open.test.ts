// @vitest-environment node
// The vault's databases when something opened them by name first (idb-open.ts, #4252): an empty database is made
// again with its stores, and two tabs repairing at once never delete what one of them wrote. A fresh fake IndexedDB
// per test, so no test sees another's databases.
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { idbBlobs } from './idb-blobs';
import { idbIndex } from './idb-index';
import { openVaultDb, type RepairLocks } from './idb-open';

/** What a test helper or a probe does: open the database by name, with no version, and close it. */
function openByName(idb: IDBFactory, name: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const r = idb.open(name);
		r.onsuccess = () => {
			r.result.close();
			resolve();
		};
		r.onerror = () => reject(r.error);
	});
}

/** One holder at a time per name, as Web Locks give. */
function serialLocks(): RepairLocks & { held: string[] } {
	const tails = new Map<string, Promise<unknown>>();
	const held: string[] = [];
	return {
		held,
		request<T>(name: string, fn: () => Promise<T>): Promise<T> {
			const run = (tails.get(name) ?? Promise.resolve()).then(async () => {
				held.push(name);
				return fn();
			});
			tails.set(
				name,
				run.catch(() => {}),
			);
			return run;
		},
	};
}

describe('a vault database something opened by name first', () => {
	it('is made again with its stores, so the index works', async () => {
		const idb = new IDBFactory();
		await openByName(idb, 'lattice-vault');
		const index = idbIndex('lattice-vault', idb);
		await index.setMeta('probe', 'kept');
		expect(await index.getMeta('probe')).toBe('kept');
		index.close();
	});

	it('is made again for the blob store too', async () => {
		const idb = new IDBFactory();
		await openByName(idb, 'lattice-vault-blobs');
		const blobs = idbBlobs('lattice-vault-blobs', idb);
		await blobs.put('a'.repeat(64), new Uint8Array([1, 2, 3]));
		expect(await blobs.names()).toEqual(['a'.repeat(64)]);
		blobs.close?.();
	});

	it('is never deleted once it has stores: a second repair finds them and keeps what was written', async () => {
		const idb = new IDBFactory();
		await openByName(idb, 'v');
		const locks = serialLocks();
		const create = (d: IDBDatabase) => d.createObjectStore('meta');
		// Two tabs find it empty at once; the lock makes the second check again after the first repaired it.
		const [a, b] = await Promise.all([openVaultDb(idb, 'v', create, 'index', locks), openVaultDb(idb, 'v', create, 'index', locks)]);
		expect(locks.held).toEqual(['lattice-vault-idb-repair:v', 'lattice-vault-idb-repair:v']);
		await new Promise<void>((resolve, reject) => {
			const tx = a.transaction('meta', 'readwrite');
			tx.objectStore('meta').put('written', 'k');
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		const read = await new Promise<unknown>((resolve, reject) => {
			const r = b.transaction('meta').objectStore('meta').get('k');
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
		expect(read).toBe('written');
		a.close();
		b.close();
		// A later open, with a lock or without, finds the stores and keeps the value.
		const c = await openVaultDb(idb, 'v', create, 'index', locks);
		expect(c.objectStoreNames.contains('meta')).toBe(true);
		c.close();
	});

	it('gives up, and lets the lock go, when another connection holds the empty database open; the next open repairs', async () => {
		const idb = new IDBFactory();
		// A script that opened it by name and never closed it (an e2e helper whose read threw first did exactly this).
		const leaked: IDBDatabase = await new Promise((resolve, reject) => {
			const r = idb.open('x');
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
		const locks = serialLocks();
		const create = (d: IDBDatabase) => d.createObjectStore('meta');
		await expect(openVaultDb(idb, 'x', create, 'index', locks, 50)).rejects.toMatchObject({ code: 'unavailable' });
		// The lock is free again, and once the connection closes the queued delete runs, so the next open repairs.
		leaked.close();
		const db = await openVaultDb(idb, 'x', create, 'index', locks, 50);
		expect(db.objectStoreNames.contains('meta')).toBe(true);
		db.close();
	});

	it("does not hang the next opener behind a repair that gave up: it fails for now and opens once the connection closes (the reviewer's re-check)", async () => {
		const idb = new IDBFactory();
		const leaked: IDBDatabase = await new Promise((resolve, reject) => {
			const r = idb.open('y');
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
		const create = (d: IDBDatabase) => d.createObjectStore('meta');
		// One tab's repair gives up; its delete stays queued behind the held connection.
		await expect(openVaultDb(idb, 'y', create, 'index', serialLocks(), 50, 200)).rejects.toMatchObject({ code: 'unavailable' });
		// Another tab's open queues behind that delete: it gives up too, as retryable, instead of waiting for good.
		await expect(openVaultDb(idb, 'y', create, 'index', serialLocks(), 50, 200)).rejects.toMatchObject({ code: 'damaged' });
		leaked.close();
		const db = await openVaultDb(idb, 'y', create, 'index', serialLocks(), 50, 200);
		expect(db.objectStoreNames.contains('meta')).toBe(true);
		db.close();
	});

	it('leaves a database with stores alone, without taking the lock', async () => {
		const idb = new IDBFactory();
		const locks = serialLocks();
		const create = (d: IDBDatabase) => d.createObjectStore('meta');
		(await openVaultDb(idb, 'w', create, 'index', locks)).close();
		(await openVaultDb(idb, 'w', create, 'index', locks)).close();
		expect(locks.held).toEqual([]);
	});
});
