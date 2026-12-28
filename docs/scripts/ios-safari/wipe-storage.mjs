/**
 * Empty the site's storage, so the next Studio page opens as it does for a new visitor. Decks live in IndexedDB (`feybon-vault`)
 * as well as localStorage: clearing localStorage alone brings an earlier probe's deck back (#4726).
 *
 * Page-side code: the runners send its source text (`WIPE_STORAGE`). Run it on a page of the site that is NOT the Studio,
 * whose open pages would write their deck back. It resolves once every database is gone, and throws, naming the database, when
 * a connection somewhere keeps one open.
 */
export async function wipeStorage(waitMs = 15000) {
	localStorage.clear();
	sessionStorage.clear();
	const drop = (name) =>
		new Promise((resolve, reject) => {
			const late = setTimeout(() => reject(new Error(`the ${name} database is still open somewhere, so it was not deleted`)), waitMs);
			const del = indexedDB.deleteDatabase(name);
			del.onsuccess = () => {
				clearTimeout(late);
				resolve();
			};
			del.onerror = () => {
				clearTimeout(late);
				reject(new Error(`the ${name} database was not deleted: ${del.error}`));
			};
		});
	const names = (await indexedDB.databases()).map((d) => d.name).filter(Boolean);
	await Promise.all(names.map(drop));
	try {
		const root = await navigator.storage.getDirectory();
		for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true });
	} catch {
		// No private file system here, or nothing in it.
	}
	return { databases: names };
}

/** `wipeStorage` as an expression a runner can send to a page and call. */
export const WIPE_STORAGE = `(${wipeStorage})`;
