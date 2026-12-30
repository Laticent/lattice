import type { Page } from '@playwright/test';

/** One record of the storage vault's index (`feybon-vault`, store `entries`, keyed by path). */
export type VaultRecord = { path: string; sha256?: string; deleted?: boolean; purgeAt?: number };

/**
 * Every value in one store of a database the Studio keeps, read in the page. READ ONLY (#4252): a database the Studio has
 * not made yet is never made here (the open's upgrade is aborted), and the read always closes it. A spec that made the
 * database empty by opening it held the vault's stores out for good, and the tabs never shared a save. No database, or no
 * such store yet, reads as nothing.
 */
export function storeValues<T>(page: Page, name: string, store: string): Promise<T[]> {
	return page.evaluate(
		async ([name, store]) => {
			const db: IDBDatabase | null = await new Promise((res, rej) => {
				const r = indexedDB.open(name);
				r.onupgradeneeded = () => r.transaction?.abort();
				r.onsuccess = () => res(r.result);
				r.onerror = () => (r.error?.name === 'AbortError' ? res(null) : rej(r.error));
			});
			if (!db?.objectStoreNames.contains(store)) {
				db?.close();
				return [];
			}
			const all = await new Promise<T[]>((res) => {
				const q = db.transaction(store).objectStore(store).getAll();
				q.onsuccess = () => res(q.result as T[]);
				q.onerror = () => res([]);
			});
			db.close();
			return all;
		},
		[name, store] as const,
	);
}

/** Every record in the vault's index. */
export async function vaultRecords(page: Page): Promise<VaultRecord[]> {
	return (await storeValues<VaultRecord>(page, 'feybon-vault', 'entries')).map(({ path, sha256, deleted, purgeAt }) => ({ path, sha256, deleted, purgeAt }));
}

/** The live record at `path`, or undefined when there is none or it is deleted. */
export async function liveVaultRecord(page: Page, path: string): Promise<VaultRecord | undefined> {
	return (await vaultRecords(page)).find((r) => r.path === path && !r.deleted);
}
