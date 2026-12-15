// Opening the vault's IndexedDB databases (the index and the blob store), always at version 1 (vault README: the
// database never changes version, since a version bump breaks every tab still open on the old one).
//
// A database that exists with NO object stores holds nothing, and no version-1 open can ever give it stores: the
// upgrade that creates them runs only when the database is new. Something that opens the database by name without a
// version, before the vault first does, makes exactly that: `indexedDB.open('lattice-vault')` in a test helper or a
// probe (#4252: docs/e2e/typed-text-invariant.spec.ts `storedDecks`, the iPhone journey probe). The vault then failed
// to open in that browser for good, the Studio kept decks in localStorage, and no tab heard another's saves. So an
// empty database is deleted and made again, under a Web Lock and checked again inside it, so two tabs never delete one
// the other has just made and written to.
import { VaultError } from './types';

/** The Web Locks call this needs; `navigator.locks` in a browser. */
export type RepairLocks = { request<T>(name: string, fn: () => Promise<T>): Promise<T> };

function openV1(idb: IDBFactory, name: string, create: (db: IDBDatabase) => void, what: string): Promise<IDBDatabase> {
	return new Promise<IDBDatabase>((resolve, reject) => {
		const open = idb.open(name, 1);
		open.onupgradeneeded = () => create(open.result);
		open.onsuccess = () => resolve(open.result);
		open.onerror = () => reject(open.error);
		open.onblocked = () => reject(new VaultError('unavailable', `vault: the ${what} is blocked by another tab`));
	});
}

/** How long a delete may wait on another connection to the empty database before the repair gives up. */
export const BLOCKED_GRACE_MS = 3000;

function deleteDb(idb: IDBFactory, name: string, graceMs: number): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		const del = idb.deleteDatabase(name);
		let timer: ReturnType<typeof setTimeout> | undefined;
		del.onsuccess = () => {
			clearTimeout(timer);
			resolve();
		};
		del.onerror = () => {
			clearTimeout(timer);
			reject(del.error);
		};
		// Another connection to the empty database is still open. A well-behaved one (the vault's own, in another tab)
		// closes on `versionchange` and the delete goes on; one that never closes (a script that opened it by name and
		// kept it) would hold the delete, and this lock, for good. So the repair gives up after a grace period: the tab
		// goes on without its vault, as it did before the repair existed, and the delete, still queued, makes the
		// database new once that connection closes, so the next load repairs it.
		del.onblocked = () => {
			timer ??= setTimeout(() => {
				console.warn('lattice: the storage vault could not be repaired: another connection holds its empty database open');
				reject(new VaultError('unavailable', `vault: the empty ${name} database is held open by another connection`));
			}, graceMs);
		};
	});
}

function browserLocks(): RepairLocks | undefined {
	const locks = (globalThis.navigator as Navigator | undefined)?.locks;
	return locks?.request ? (locks as unknown as RepairLocks) : undefined;
}

/**
 * Open `name` at version 1, `create` making its stores when the database is new. An empty database (no stores) is
 * deleted and made again (this file's header). `what` names the database in an error.
 */
export async function openVaultDb(idb: IDBFactory, name: string, create: (db: IDBDatabase) => void, what: string, locks: RepairLocks | undefined = browserLocks(), graceMs = BLOCKED_GRACE_MS): Promise<IDBDatabase> {
	const first = await openV1(idb, name, create, what);
	if (first.objectStoreNames.length > 0) return first;
	first.close();
	const repair = async () => {
		// Again inside the lock: another tab may have repaired it, and written to it, since.
		const again = await openV1(idb, name, create, what);
		if (again.objectStoreNames.length > 0) return again;
		again.close();
		await deleteDb(idb, name, graceMs);
		return openV1(idb, name, create, what);
	};
	return locks ? locks.request(`lattice-vault-idb-repair:${name}`, repair) : repair();
}
