// The one-time move of the owner's saved data to the Feybon names (#4223, question 7: "Move my decks once").
//
// The product rename gave every storage name a new spelling: localStorage and sessionStorage keys, IndexedDB
// databases, Cache Storage caches and the OPFS vault folder with its deck files. Nothing in the app reads an old
// name, so data saved under one would be orphaned. This script moves it, once: every name that holds the old
// word takes the new one, and the old name is deleted. Inside the data one thing changes: the vault keeps its own
// records (deck history, media records, reviews, chats, backups, settings) in a dot folder named for the product,
// and those paths are keys and values in its index and in the Drive sync state. Every string that IS that folder or
// a path under it takes the new folder name, in IndexedDB rows and keys and in JSON Web Storage values. And a deck
// kept in localStorage gets its front matter's version key renamed (`fixVersionKey`); decks in the vault get that from
// the Studio, through their history (components/studio/rename-move.ts). Every other byte is unchanged.
//
// WHERE IT RUNS. plugins/storage-move.mjs puts it inline in the <head> of every page the site builds, ahead of
// the app's modules (a few earlier inline scripts only read defaults, and the move replaces whatever they write).
// Web Storage is copied synchronously, there and then. The other three stores are async, so when the page holds old
// data the script stops the page (`window.stop()`, so the app's modules never run), says it is moving, moves
// everything under a Web Lock, and reloads. A profile with old data only in the async stores is found by a one-time background scan,
// which marks the move pending and reloads into the blocking path.
//
// RULES. Copy, then commit: every key, database, cache and file is copied whole under its new name before any old
// name is deleted (never a file move: an engine that cannot copy a file on the page fails the move before it
// changes anything), so a failure never leaves the app half-moved data. Once: after a move, or a scan that finds
// nothing, a marker says so and the script does nothing again. Old wins: an IndexedDB database or cache under the new
// name is replaced by the old one (any new one was written moments before, by a boot that ran ahead of the move); the
// OPFS vault folder is merged, because its files are named by their hash. While old data is pending the app never
// runs: a move that fails takes its database and cache copies away and asks the owner to try again or to continue
// without it. A database another tab holds open is waited for, never a failure: the page says to close the other
// tabs, and the move goes on once they let go. Bounded: a failure never reloads on its own, every marker counts only once it reads back, and a tab
// holds its page for a move at most once a session before it asks, so a refused storage can never loop.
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
/** Set once the Studio has fixed this device's vault decks and backup (components/studio/rename-move.ts). */
export const RENAME_PASS_KEY = 'feybon-rename-pass-done';

/**
 * A deck's text with its front matter's version line moved from the `lfm:` key to `ffm:`: deleted when it holds the
 * default (1.0, which every reader assumes when the line is missing), renamed otherwise. Deleting rather than renaming
 * the default is what lets two devices fix one deck at once: two deletes of a line merge cleanly, two renames would merge
 * as `fffm:`. Only the leading front-matter block is read; a deck with no line comes back as it is. Self-contained, as
 * `moveSavedData` is: the head move ships it as source and applies it to decks kept in localStorage, and the Studio's
 * pass (rename-move.ts) applies it to decks in the vault.
 * @param {string} text
 * @returns {string}
 */
export function fixVersionKey(text) {
	const lines = text.split('\n');
	if (!/^\uFEFF?---[ \t]*\r?$/.test(lines[0] ?? '')) return text;
	const end = lines.findIndex((l, i) => i > 0 && /^---[ \t]*\r?$/.test(l));
	if (end < 0) return text;
	let changed = false;
	const head = [];
	for (const line of lines.slice(1, end)) {
		const m = /^lfm([ \t]*:)(.*?)(\r?)$/.exec(line);
		if (!m) {
			head.push(line);
			continue;
		}
		changed = true;
		if (!/^\s*(["']?)1(\.0)?\1\s*$/.test(m[2])) head.push(`ffm${m[1]}${m[2]}${m[3]}`);
	}
	return changed ? [lines[0], ...head, ...lines.slice(end)].join('\n') : text;
}

/**
 * The move. Self-contained, because the plugin ships it as source text: it closes over nothing and takes all it
 * needs as arguments. Returns a promise that settles when the move (or the scan) is done; the page reloads on its
 * own when it moved anything async.
 * @param {Window & typeof globalThis} win
 * `o.fixDeck` (the plugin passes `fixVersionKey`): applied to each deck text kept in localStorage as it is copied.
 * @param {{ oldName: string, newName: string, movedKey: string, pendingKey: string, triedKey: string, reload?: boolean, fixDeck?: (text: string) => string }} o
 */
export function moveSavedData(win, o) {
	// Anchored: every storage name the app wrote starts with the old name; a name that only contains it (a deck id
	// someone chose) is data, not ours to rename.
	const re = new RegExp(`^${o.oldName}`, 'i');
	const Cap = o.newName[0].toUpperCase() + o.newName.slice(1);
	/** The new spelling of a name: its first old word only (a runtime suffix is data), in the same case. */
	const rename = (n) => n.replace(re, (m) => (m === m.toUpperCase() ? o.newName.toUpperCase() : m[0] === m[0].toUpperCase() ? Cap : o.newName));
	const reload = o.reload !== false;
	// The vault's own dot folder: exactly `.<old>`, lowercase, as the app wrote it.
	const dot = `.${o.oldName}`;
	const fixPath = (s) => (s === dot || s.startsWith(`${dot}/`) ? `.${o.newName}${s.slice(dot.length)}` : s);
	const plain = (v) => v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));
	/**
	 * A stored value with each vault path renamed: strings, and the keys and items of plain objects, arrays, maps and
	 * sets. `fresh` maps each Blob to the copy that holds its own bytes (see `ownBlobs`).
	 */
	const fixPaths = (v, fresh) => {
		if (typeof v === 'string') return fixPath(v);
		if (v instanceof win.Blob) return fresh?.get(v) ?? v;
		if (Array.isArray(v)) return v.map((x) => fixPaths(x, fresh));
		if (v instanceof win.Map) return new win.Map(Array.from(v, ([k, x]) => [fixPaths(k, fresh), fixPaths(x, fresh)]));
		if (v instanceof win.Set) return new win.Set(Array.from(v, (x) => fixPaths(x, fresh)));
		if (plain(v)) {
			const out = {};
			for (const k of Object.keys(v)) out[fixPath(k)] = fixPaths(v[k], fresh);
			return out;
		}
		return v; // a buffer, a date: bytes, not paths
	};
	/**
	 * Each Blob in some stored values, read into a Blob of its own. WebKit can store a Blob copied from one database as
	 * a reference to the first database's file, so deleting the old database would take the copy's bytes with it.
	 */
	const ownBlobs = async (values) => {
		const found = [];
		const scan = (v) => {
			if (v instanceof win.Blob) found.push(v);
			else if (Array.isArray(v) || v instanceof win.Set) for (const x of v) scan(x);
			else if (v instanceof win.Map) for (const x of v.values()) scan(x);
			else if (plain(v)) for (const x of Object.values(v)) scan(x);
		};
		scan(values);
		const fresh = new win.Map();
		for (const b of found) {
			const bytes = await b.arrayBuffer();
			fresh.set(b, b instanceof win.File ? new win.File([bytes], b.name, { type: b.type, lastModified: b.lastModified }) : new win.Blob([bytes], { type: b.type }));
		}
		return fresh;
	};
	/** A Web Storage value: a JSON one with its vault paths renamed (kept byte for byte when it holds none), else the whole string. */
	const fixText = (v) => {
		if (v === null || !v.includes(dot)) return v;
		try {
			const p = JSON.parse(v);
			const t = JSON.stringify(fixPaths(p));
			if (t !== JSON.stringify(p)) return t;
		} catch {}
		return fixPath(v);
	};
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
	/** A deck's text kept in localStorage (a JSON string under the Studio's source key) with its version line fixed. */
	const srcKey = `${o.newName}-studio-src-`;
	const fixDeck = (k, v) => {
		if (typeof o.fixDeck !== 'function' || v === null || !rename(k).startsWith(srcKey)) return v;
		try {
			const t = JSON.parse(v);
			if (typeof t === 'string') {
				const f = o.fixDeck(t);
				if (f !== t) return JSON.stringify(f);
			}
		} catch {}
		return v;
	};

	// 1. Web Storage, synchronously: each old key is copied to its new name (old wins) and kept until phase 2. A full
	// quota moves the key instead (the old entry freed first, and put back if the new one still does not fit).
	let found = false;
	/** The old keys phase 2 deletes: [storage, key]. */
	const oldKeys = [];
	for (const kind of ['localStorage', 'sessionStorage']) {
		try {
			const s = win[kind];
			const keys = [];
			for (let i = 0; i < s.length; i++) keys.push(s.key(i));
			for (const k of keys) {
				if (k === null || !re.test(k)) continue;
				found = true;
				const raw = s.getItem(k);
				const v = fixDeck(k, fixText(raw));
				try {
					s.setItem(rename(k), v);
					oldKeys.push([kind, k]);
				} catch {
					s.removeItem(k);
					try {
						s.setItem(rename(k), v);
					} catch {
						s.setItem(k, raw);
					}
				}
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
			// Blocked: another tab holds the database. Wait, as the status on the page says; it goes on once that tab lets go.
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
			// Blocked: wait for the other tab, as for an open.
		});
	// PHASE 1 copies; nothing old is touched until every copy is whole (phase 2). So a failure never leaves the app
	// half-moved data: the old names still hold everything, and the new copies are taken away again.
	/** The new databases this move made, so a failure takes away exactly those. */
	const made = [];
	const copyDb = async (from, existing) => {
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
		made.push(to);
		try {
			// In batches, so a large blob store never sits in memory whole.
			for (const s of stores) {
				let after;
				for (;;) {
					const range = after === undefined ? undefined : win.IDBKeyRange.lowerBound(after, true);
					const rt = src.transaction(s.name, 'readonly').objectStore(s.name);
					const [keys, values] = await Promise.all([req(rt.getAllKeys(range, 64)), req(rt.getAll(range, 64))]);
					if (!keys.length) break;
					const fresh = await ownBlobs(values);
					const wt = dst.transaction(s.name, 'readwrite');
					const ws = wt.objectStore(s.name);
					for (let i = 0; i < keys.length; i++) {
						if (s.keyPath === null) ws.put(fixPaths(values[i], fresh), fixPaths(keys[i]));
						else ws.put(fixPaths(values[i], fresh));
					}
					await new Promise((res, rej) => {
						wt.oncomplete = res;
						wt.onerror = () => rej(wt.error);
						wt.onabort = () => rej(wt.error);
					});
					after = keys[keys.length - 1];
				}
			}
		} finally {
			src.close();
			dst.close();
		}
	};
	const copyCache = async (from) => {
		const src = await win.caches.open(from);
		await win.caches.delete(rename(from)); // old wins: replaced, not merged
		const dst = await win.caches.open(rename(from));
		for (const r of await src.keys()) {
			const res = await src.match(r);
			if (res) await dst.put(r, res);
		}
	};
	/**
	 * Copies file `h` into `dst` as `name`, old winning file by file. Never a move: until phase 2 the old folder keeps
	 * every file. An engine that cannot write a file on the main thread fails the move here, before it changes anything.
	 */
	const putFile = async (h, dst, name) => {
		if (typeof win.FileSystemFileHandle?.prototype?.createWritable !== 'function') throw new Error('this browser cannot copy files on the page');
		try {
			await dst.removeEntry(name);
		} catch {}
		const w = await (await dst.getFileHandle(name, { create: true })).createWritable();
		await w.write(await h.getFile());
		await w.close();
	};
	const copyEntries = async (src, dst) => {
		// Listed first: changing a folder while iterating it can skip entries.
		const list = [];
		for await (const e of src.entries()) list.push(e);
		for (const [name, h] of list) {
			if (h.kind === 'directory') await copyEntries(h, await dst.getDirectoryHandle(name, { create: true }));
			else await putFile(h, dst, name);
		}
	};
	const copyOpfs = async (root, from) => {
		const dir = await root.getDirectoryHandle(from).catch(() => null);
		if (dir) await copyEntries(dir, await root.getDirectoryHandle(rename(from), { create: true }));
		else await putFile(await root.getFileHandle(from), root, rename(from));
	};
	const moveAll = async () => {
		const all = idb?.databases ? (await idb.databases()).map((d) => d.name) : [];
		const dbs = await dbNames();
		const cs = await cacheNames();
		const root = await opfsRoot();
		const files = await opfsNames(root);
		try {
			for (const n of dbs) await copyDb(n, all);
			for (const n of cs) await copyCache(n);
			for (const n of files) await copyOpfs(root, n);
		} catch (e) {
			// Take the new copies away (the OPFS folder stays: hash-named files a retry keeps), then report. Only what this
			// move made: it closed those itself, so no other tab can hold their delete up.
			for (const n of made) await drop(n).catch(() => {});
			for (const n of cs) await win.caches.delete(rename(n)).catch(() => {});
			throw e;
		}
		// PHASE 2: everything is whole under the new names. Mark it done, then delete the old names, and only then
		// reload, so the next page never meets an old database half deleted. A delete another tab blocks waits for it,
		// under the same "close your other tabs" status; one that fails leaves an orphan no code reads, never a loss.
		set('localStorage', o.movedKey, '1');
		set('localStorage', o.pendingKey, null);
		for (const [kind, k] of oldKeys) set(kind, k, null);
		for (const n of dbs) await drop(n).catch(() => {});
		for (const n of cs) await win.caches.delete(n).catch(() => {});
		for (const n of files) await root.removeEntry(n, { recursive: true }).catch(() => {});
	};
	const locked = (fn) => (win.navigator.locks ? win.navigator.locks.request(o.movedKey, fn) : fn());
	/** A marker counts only once it reads back: a full or refused storage must never feed a reload loop. */
	const mark = (store, k) => {
		set(store, k, '1');
		return get(store, k) === '1';
	};

	/** Draws a message into the stopped page (its parser stopped in the <head>, so there may be no body yet). */
	let shown = null;
	const show = (lines, buttons = []) => {
		const doc = win.document;
		const body = doc.body ?? doc.documentElement.appendChild(doc.createElement('body'));
		shown?.remove();
		const box = doc.createElement('div');
		box.setAttribute('role', buttons.length ? 'alert' : 'status');
		box.style.cssText = 'display:flex;flex-direction:column;gap:1rem;max-width:34rem;margin:15vh auto;padding:0 1.5rem;font:1rem/1.5 system-ui,sans-serif';
		for (const text of lines) box.appendChild(doc.createElement('p')).textContent = text;
		const row = box.appendChild(doc.createElement('div'));
		row.style.cssText = 'display:flex;flex-wrap:wrap;gap:0.75rem';
		const made = buttons.map(([text, act]) => {
			const b = row.appendChild(doc.createElement('button'));
			b.type = 'button';
			b.textContent = text;
			b.style.cssText = 'font:inherit;padding:0.5rem 1rem';
			b.addEventListener('click', act);
			return b;
		});
		body.appendChild(box);
		shown = box;
		made[0]?.focus();
	};
	const moving = () => show(['Moving your saved decks and settings to Feybon\'s new name.', 'If this page stays here, close Feybon in your other tabs.']);
	/** The move failed: the app does not run on data that has not moved. The owner chooses. */
	const notice = (e) => {
		if (e) win.console?.error?.('Feybon: the one-time move of saved data failed.', e);
		show(
			['Feybon could not move your saved decks and settings to its new name.', 'Nothing is lost: they are still in this browser. Try again, or continue without them. If you continue, the Studio opens without what it could not move and will not try again.'],
			[
				['Try again', () => win.location.reload()],
				[
					'Continue without them',
					() => {
						set('localStorage', o.movedKey, '1');
						set('localStorage', o.pendingKey, null);
						win.location.reload();
					},
				],
			],
		);
	};

	const pending = found || get('localStorage', o.pendingKey) !== null;
	if (pending) {
		// Old data is here: the app does not run until it has moved.
		try {
			win.stop();
		} catch {}
		// A boot that already held its page this session and still finds the move pending (its "moved" marker did not
		// stick) asks the owner rather than reload again.
		if (get('sessionStorage', o.triedKey) !== null || !mark('localStorage', o.pendingKey) || !mark('sessionStorage', o.triedKey)) {
			notice(null);
			return Promise.resolve();
		}
		moving();
		return locked(moveAll).then(
			() => {
				if (reload) win.location.reload();
			},
			(e) => {
				set('sessionStorage', o.triedKey, null); // a failure never reloads, so Try again may hold the page again
				notice(e);
			},
		);
	}
	// No old Web Storage: look once for old data in the async stores, without holding the page up.
	return (async () => {
		try {
			const root = await opfsRoot();
			if ((await dbNames()).length || (await cacheNames()).length || (await opfsNames(root)).length) {
				if (mark('localStorage', o.pendingKey) && reload) win.location.reload();
			} else set('localStorage', o.movedKey, '1');
		} catch {}
	})();
}
