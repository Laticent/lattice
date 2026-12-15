import type { Page } from '@playwright/test';

/** One record of the storage vault's index (`lattice-vault`, store `entries`, keyed by path). */
export type VaultRecord = { path: string; sha256?: string; deleted?: boolean; purgeAt?: number };

/**
 * Every record in the vault's index, read in the page. READ ONLY (#4252): a database the Studio has not made yet is
 * never made here (the open's upgrade is aborted), and the read always closes it. A spec that made the database empty
 * by opening it held the vault's stores out for good, and the tabs never shared a save. No database, or no stores yet,
 * reads as no records.
 */
export function vaultRecords(page: Page): Promise<VaultRecord[]> {
	return page.evaluate(async () => {
		const db: IDBDatabase | null = await new Promise((res, rej) => {
			const r = indexedDB.open('lattice-vault');
			r.onupgradeneeded = () => r.transaction?.abort();
			r.onsuccess = () => res(r.result);
			r.onerror = () => (r.error?.name === 'AbortError' ? res(null) : rej(r.error));
		});
		if (!db?.objectStoreNames.contains('entries')) {
			db?.close();
			return [];
		}
		const recs = await new Promise<VaultRecord[]>((res) => {
			const q = db.transaction('entries').objectStore('entries').getAll();
			q.onsuccess = () => res(q.result as VaultRecord[]);
			q.onerror = () => res([]);
		});
		db.close();
		return recs.map(({ path, sha256, deleted, purgeAt }) => ({ path, sha256, deleted, purgeAt }));
	});
}

/** The live record at `path`, or undefined when there is none or it is deleted. */
export async function liveVaultRecord(page: Page, path: string): Promise<VaultRecord | undefined> {
	return (await vaultRecords(page)).find((r) => r.path === path && !r.deleted);
}
