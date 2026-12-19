// @vitest-environment node
// #4314: `metaOnce` on a value already set opens no readwrite on `meta`. A page's first vault save asks for the device
// id through it, and a readwrite started as an iOS page hid, never finished, hung the next page's vault open.
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { idbIndex } from './idb-index';

/** Count the readwrite transactions opened on `meta`, by wrapping the factory's databases as they open. */
function counting(): { idb: IDBFactory; readwrites: () => number } {
	const idb = new IDBFactory();
	let n = 0;
	const open = idb.open.bind(idb);
	(idb as unknown as { open: typeof idb.open }).open = ((name: string, version?: number) => {
		const req = open(name, version);
		req.addEventListener('success', () => {
			const db = req.result;
			const tx = db.transaction.bind(db);
			db.transaction = ((stores: string | string[], mode?: IDBTransactionMode) => {
				if (mode === 'readwrite' && [stores].flat().includes('meta')) n++;
				return tx(stores, mode);
			}) as typeof db.transaction;
		});
		return req;
	}) as typeof idb.open;
	return { idb, readwrites: () => n };
}

describe('metaOnce (#4314)', () => {
	it('sets a missing value once, with one readwrite', async () => {
		const { idb, readwrites } = counting();
		const index = idbIndex('mo-a', idb);
		expect(await index.metaOnce('deviceId', () => 'dev-1')).toBe('dev-1');
		expect(readwrites()).toBe(1);
		index.close();
	});

	it('reads a value already set with no readwrite at all, in a later page', async () => {
		const { idb, readwrites } = counting();
		const first = idbIndex('mo-b', idb);
		await first.metaOnce('deviceId', () => 'dev-1');
		first.close();
		const before = readwrites();
		const later = idbIndex('mo-b', idb);
		expect(await later.metaOnce('deviceId', () => 'dev-2')).toBe('dev-1');
		expect(readwrites() - before).toBe(0);
		later.close();
	});

	it('two first calls at once agree on one value', async () => {
		const { idb } = counting();
		const a = idbIndex('mo-c', idb);
		const b = idbIndex('mo-c', idb);
		const [x, y] = await Promise.all([a.metaOnce('deviceId', () => 'from-a'), b.metaOnce('deviceId', () => 'from-b')]);
		expect(x).toBe(y);
		a.close();
		b.close();
	});
});
