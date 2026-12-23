// @vitest-environment node
// Unit: the v2 → v3 upgrade of the `lattice-workbench` database, which renames the saved-palette kind.
//
// Before the vocabulary rename a saved palette was stored as `kind: 'theme'`, and so was every history
// snapshot of one. v3 rewrites both once, inside the upgrade (asset-db.js), so the Library lists the
// palette, its versions restore as a palette, and nothing else in the store changes.
//
// It lives in its own FILE for the reason asset-store-upgrade.test.ts does: `asset-db.js` memoizes its
// open at module scope, so the old database has to exist before that module is imported.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';

const DB_NAME = 'lattice-workbench';
const OLD_KIND = 'theme'; // rename-vocabulary: keep

/** Create the database as v2 shipped it, holding a palette, a component and one palette snapshot. */
function seedV2(): Promise<void> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 2);
		req.onupgradeneeded = () => {
			const db = req.result;
			db.createObjectStore('assets', { keyPath: 'id' }).createIndex('kind', 'kind', { unique: false });
			db.createObjectStore('assetHistory', { keyPath: 'id' }).createIndex('assetId', 'assetId', { unique: false });
		};
		req.onsuccess = () => {
			const db = req.result;
			const t = db.transaction(['assets', 'assetHistory'], 'readwrite');
			t.objectStore('assets').put({ id: 't1', kind: OLD_KIND, name: 'midnight', label: 'Midnight', text: 'b{}', addedAt: 2 });
			t.objectStore('assets').put({ id: 'c1', kind: 'component', name: 'card', css: '', skeleton: '', addedAt: 1 });
			t.objectStore('assetHistory').put({ id: 'v1', assetId: 't1', ts: 1, label: 'Before edit', snapshot: { id: 't1', kind: OLD_KIND, name: 'midnight', label: 'Midnight', text: 'a{}', addedAt: 1 } });
			t.oncomplete = () => {
				db.close();
				resolve();
			};
			t.onerror = () => reject(t.error);
		};
		req.onerror = () => reject(req.error);
	});
}

describe('lattice-workbench v2 → v3', () => {
	it('reads a saved `theme` as a palette, in the store and in its history, and saves it back as `palette`', async () => {
		await seedV2();
		const { listAssets, putAsset, restoreAssetVersion } = await import('./asset-store.js');
		const { listAssetVersions } = await import('./asset-history.js');

		expect(await listAssets(OLD_KIND)).toEqual([]);
		const palettes = await listAssets('palette');
		expect(palettes).toHaveLength(1);
		expect(palettes[0]).toMatchObject({ id: 't1', kind: 'palette', name: 'midnight', text: 'b{}' });
		// The component is untouched.
		expect(await listAssets('component')).toMatchObject([{ id: 'c1', kind: 'component', name: 'card' }]);

		const [v] = await listAssetVersions('t1');
		expect(v.snapshot.kind).toBe('palette');
		// Restoring the old snapshot lands on the same record, still a palette.
		await restoreAssetVersion(v);
		expect(await listAssets('palette')).toMatchObject([{ id: 't1', kind: 'palette', text: 'a{}' }]);

		// A record that still says `theme` (an old backup) is saved as `palette`, on the record it names.
		const saved = await putAsset({ kind: OLD_KIND, name: 'midnight', label: 'Midnight', text: 'c{}' });
		expect(saved).toMatchObject({ id: 't1', kind: 'palette', text: 'c{}' });
		expect(await listAssets(OLD_KIND)).toEqual([]);
	});
});
