// The one-time move of the owner's saved data to the Feybon names (#4223, question 7: "Move my decks once").
//
// The product rename gave every storage name a new spelling: localStorage and sessionStorage keys, IndexedDB
// databases, Cache Storage caches and the OPFS vault folder with its deck files. Nothing in the app reads an old
// name, so data saved under one would be orphaned. This script moves it, once: every name that holds the old
// word takes the new one, with its bytes unchanged, and the old name is deleted.
//
// WHERE IT RUNS. plugins/storage-move.mjs puts it inline in the <head> of every page the site builds, ahead of
// the app's modules (a few earlier inline scripts only read defaults, and the move replaces whatever they write).
// Web Storage moves synchronously, there and then. The other three stores are async, so when the page holds old
// data the script stops the page (`window.stop()`, so the app's modules never run), moves everything under a Web
// Lock, and reloads. A profile with old data only in the async stores is found by a one-time background scan,
// which marks the move pending and reloads into the blocking path.
//
// RULES. Once: after a move, or a scan that finds nothing, a marker says so and the script does nothing again.
// Resumable: a move cut short leaves its pending marker, and a later boot finishes it; the old copy is deleted only
// after its new copy is whole. Old wins: an IndexedDB database or cache under the new name is replaced by the old
// one (any new one was written seconds before the move); the OPFS vault folder is merged, because its files are
// named by their hash and a resumed move must keep the files it already moved. Bounded: a tab stops its page for
// the move at most once per session, so a store that keeps failing can never hold the site in a reload loop; the
// next session tries again.
//
// THE OLD NAME. OLD_NAME below is the ONE place in the tree that spells it; the rename gate allowlists this file.
// S8 deletes this file, plugins/storage-move.mjs and e2e/storage-move.spec.ts once the owner confirms the move.

/** The old product name, as storage names spell it (any case). */
export const OLD_NAME = 'lattice';
/** The new product name. */
export const NEW_NAME = 'feybon';
/** Set once the move is done (or a scan found nothing to move): from then on the script does nothing. */
export const MOVED_KEY = 'feybon-storage-moved';
/** Set while a move is due and not yet done: the next boot holds the page for it. */
export const PENDING_KEY = 'feybon-storage-move-pending';
/** Per tab session (sessionStorage): set when this session has stopped its page for the move once. */
export const TRIED_KEY = 'feybon-storage-move-tried';

/**
 * The move. Self-contained, because the plugin ships it as source text: it closes over nothing and takes all it
 * needs as arguments. Returns a promise that settles when the move (or the scan) is done; the page reloads on its
 * own when it moved anything async.
 * @param {Window & typeof globalThis} win
 * @param {{ oldName: string, newName: string, movedKey: string, pendingKey: string, triedKey: string, reload?: boolean }} o
 */
export function moveSavedData(win, o) {
	// Anchored: every storage name the app wrote starts with the old name; a name that only contains it (a deck id
	// someone chose) is data, not ours to rename.
	const re = new RegExp(`^${o.oldName}`, 'i');
	const Cap = o.newName[0].toUpperCase() + o.newName.slice(1);
	/** The new spelling of a name: its first old word only (a runtime suffix is data), in the same case. */
	const rename = (n) => n.replace(re, (m) => (m === m.toUpperCase() ? o.newName.toUpperCase() : m[0] === m[0].toUpperCase() ? Cap : o.newName));
	const reload = o.reload !== false;
	const get = (store, k) => {
		try {
			return win[store].getItem(k);
		} catch {
			return null;
		}
	};
	const set = (store, k, v) => {
		try {
			if (v === null) win[store].removeItem(k);
			else win[store].setItem(k, v);
		} catch {}
	};
	if (get('localStorage', o.movedKey) !== null) return Promise.resolve();

	// 1. Web Storage, synchronously. Old wins; a full quota frees the old entry first and puts it back on failure.
	let found = false;
	for (const kind of ['localStorage', 'sessionStorage']) {
		let s;
		try {
			s = win[kind];
			const keys = [];
			for (let i = 0; i < s.length; i++) keys.push(s.key(i));
			for (const k of keys) {
				if (k === null || !re.test(k)) continue;
				found = true;
				const v = s.getItem(k);
				try {
					s.setItem(rename(k), v);
				} catch {
					s.removeItem(k);
					try {
						s.setItem(rename(k), v);
					} catch {
						s.setItem(k, v);
						continue;
					}
				}
				s.removeItem(k);
			}
		} catch {}
	}

	// 2. The async stores.
	const idb = win.indexedDB;
	const req = (r) =>
		new Promise((res, rej) => {
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
	const dbNames = async () => {
		if (!idb?.databases) return [];
		return (await idb.databases()).map((d) => d.name).filter((n) => n && re.test(n));
	};
	const cacheNames = async () => (win.caches ? (await win.caches.keys()).filter((n) => re.test(n)) : []);
	const opfsRoot = async () => {
		try {
			return await win.navigator.storage.getDirectory();
		} catch {
			return null;
		}
	};
	const opfsNames = async (root) => {
		const out = [];
		if (root) for await (const name of root.keys()) if (re.test(name)) out.push(name);
		return out;
	};
	const open = (name, version, upgrade) =>
		new Promise((res, rej) => {
			const r = version ? idb.open(name, version) : idb.open(name);
			r.onupgradeneeded = () => upgrade?.(r.result, r.transaction);
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
			r.onblocked = () => rej(new Error(`${name} is open in another tab`));
		});
	const shape = (db) => {
		const names = Array.from(db.objectStoreNames);
		if (!names.length) return [];
		const t = db.transaction(names, 'readonly');
		return names.map((n) => {
			const s = t.objectStore(n);
			return { name: n, keyPath: s.keyPath, autoIncrement: s.autoIncrement, indexes: Array.from(s.indexNames).map((i) => s.index(i)).map((i) => ({ name: i.name, keyPath: i.keyPath, unique: i.unique, multiEntry: i.multiEntry })) };
		});
	};
	const drop = (name) =>
		new Promise((res, rej) => {
			const d = idb.deleteDatabase(name);
			d.onsuccess = res;
			d.onerror = () => rej(d.error);
			d.onblocked = () => rej(new Error(`${name} is open in another tab`));
		});
	const moveDb = async (from, existing) => {
		const src = await open(from);
		const stores = shape(src);
		const to = rename(from);
		// Old wins: a database under the new name is replaced, never merged (its rows would interleave with the old).
		if (existing.includes(to)) await drop(to);
		const dst = await open(to, src.version, (db) => {
			for (const s of stores) {
				const store = db.createObjectStore(s.name, { keyPath: s.keyPath, autoIncrement: s.autoIncrement });
				for (const i of s.indexes) store.createIndex(i.name, i.keyPath, { unique: i.unique, multiEntry: i.multiEntry });
			}
		});
		// Copy in batches, so a large blob store never sits in memory whole.
		for (const s of stores) {
			let after;
			for (;;) {
				const range = after === undefined ? undefined : win.IDBKeyRange.lowerBound(after, true);
				const rt = src.transaction(s.name, 'readonly').objectStore(s.name);
				const [keys, values] = await Promise.all([req(rt.getAllKeys(range, 64)), req(rt.getAll(range, 64))]);
				if (!keys.length) break;
				const wt = dst.transaction(s.name, 'readwrite');
				const ws = wt.objectStore(s.name);
				for (let i = 0; i < keys.length; i++) {
					if (s.keyPath === null) ws.put(values[i], keys[i]);
					else ws.put(values[i]);
				}
				await new Promise((res, rej) => {
					wt.oncomplete = res;
					wt.onerror = () => rej(wt.error);
					wt.onabort = () => rej(wt.error);
				});
				after = keys[keys.length - 1];
			}
		}
		src.close();
		dst.close();
		// The old copy goes once the new one is whole. A delete another tab blocks completes when that tab lets go.
		await new Promise((res, rej) => {
			const d = idb.deleteDatabase(from);
			d.onsuccess = res;
			d.onblocked = res;
			d.onerror = () => rej(d.error);
		});
	};
	const moveCache = async (from) => {
		const src = await win.caches.open(from);
		await win.caches.delete(rename(from)); // old wins: replaced, not merged
		const dst = await win.caches.open(rename(from));
		for (const r of await src.keys()) {
			const res = await src.match(r);
			if (res) await dst.put(r, res);
		}
		await win.caches.delete(from);
	};
	/** Puts file `h` into `dst` as `name`: a move where the engine has one, else a copy. Old wins, file by file. */
	const putFile = async (h, dst, name) => {
		try {
			await dst.removeEntry(name);
		} catch {}
		if (typeof h.move === 'function') {
			try {
				await h.move(dst, name);
				return;
			} catch {}
		}
		const w = await (await dst.getFileHandle(name, { create: true })).createWritable();
		await w.write(await h.getFile());
		await w.close();
	};
	const moveEntries = async (src, dst) => {
		// Listed first: moving entries out of a folder while iterating it can skip some.
		const list = [];
		for await (const e of src.entries()) list.push(e);
		for (const [name, h] of list) {
			if (h.kind === 'directory') await moveEntries(h, await dst.getDirectoryHandle(name, { create: true }));
			else await putFile(h, dst, name);
		}
	};
	const moveOpfs = async (root, from) => {
		const dir = await root.getDirectoryHandle(from).catch(() => null);
		if (dir) await moveEntries(dir, await root.getDirectoryHandle(rename(from), { create: true }));
		else await putFile(await root.getFileHandle(from), root, rename(from));
		await root.removeEntry(from, { recursive: true }).catch(() => {});
	};
	const moveAll = async () => {
		const all = idb?.databases ? (await idb.databases()).map((d) => d.name) : [];
		for (const n of await dbNames()) await moveDb(n, all);
		for (const n of await cacheNames()) await moveCache(n);
		const root = await opfsRoot();
		for (const n of await opfsNames(root)) await moveOpfs(root, n);
	};
	const locked = (fn) => (win.navigator.locks ? win.navigator.locks.request(o.movedKey, fn) : fn());

	const pending = found || get('localStorage', o.pendingKey) !== null;
	if (pending && get('sessionStorage', o.triedKey) === null) {
		// Old data is here: hold the app back until it has moved. Once per tab session, whatever happens.
		set('localStorage', o.pendingKey, '1');
		set('sessionStorage', o.triedKey, '1');
		try {
			win.stop();
		} catch {}
		return locked(moveAll).then(
			() => {
				set('localStorage', o.movedKey, '1');
				set('localStorage', o.pendingKey, null);
				if (reload) win.location.reload();
			},
			(e) => {
				// The reload runs the app (this session has had its try); the next session tries again.
				win.console?.error?.('Feybon: the one-time move of saved data failed; the next session tries again.', e);
				if (reload) win.location.reload();
			},
		);
	}
	if (pending) return Promise.resolve();
	// No old Web Storage: look once for old data in the async stores, without holding the page up.
	return (async () => {
		try {
			const root = await opfsRoot();
			if ((await dbNames()).length || (await cacheNames()).length || (await opfsNames(root)).length) {
				set('localStorage', o.pendingKey, '1');
				if (reload) win.location.reload();
			} else set('localStorage', o.movedKey, '1');
		} catch {}
	})();
}
