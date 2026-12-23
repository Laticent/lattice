// @vitest-environment node
// Unit: the v3 upgrade of `lattice-workbench` while another tab still holds v2 open (asset-db.js `onblocked`).
//
// A tab from before the upgrade has no `onversionchange` handler, so it never lets go and the upgrade cannot run.
// The open must fail with a reason instead of hanging every Library call, and the next call must try again. Its own
// FILE because asset-db.js memoizes its open at module scope.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';

const DB_NAME = 'lattice-workbench';

/** A v2 connection that stays open and ignores version changes, as an old tab's does. */
function holdV2(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 2);
		req.onupgradeneeded = () => {
			const db = req.result;
			db.createObjectStore('assets', { keyPath: 'id' }).createIndex('kind', 'kind', { unique: false });
			db.createObjectStore('assetHistory', { keyPath: 'id' }).createIndex('assetId', 'assetId', { unique: false });
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

describe('lattice-workbench v3 open, blocked by an old tab', () => {
	it('fails with a reason while the old tab holds v2, and opens once it lets go', async () => {
		const old = await holdV2();
		const { openDB } = await import('./asset-db.js');
		await expect(openDB()).rejects.toThrow(/blocked: another Lattice tab/);
		old.close();
		const db = await openDB();
		expect(db.version).toBe(3);
		db.close();
	});
});
