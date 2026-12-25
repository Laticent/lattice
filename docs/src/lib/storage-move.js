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
/** Set once the Studio has re-tagged this device's undo backup (components/studio/rename-move.ts). */
export const RENAME_PASS_KEY = 'feybon-rename-pass-done';

/**
 * A deck's text with its front matter's version line moved from the `lfm:` key to `key`, the key the engine reads now
 * (null while it still reads `lfm:`: the text comes back as it is, so this move never writes a key nothing reads).
 * - A line naming major version 1 (1.0, 1.1, 1.2.3; quoted or not) is DELETED: every reader reads any minor of the major
 *   it implements, and a missing line means 1.0, so the deck renders exactly as before. Deleting, not renaming, is what
 *   lets two devices fix one deck at once: two deletes of a line merge cleanly, two renames would merge as `fffm:`.
 * - Any other value (another major, or not a version: a deck every reader refuses) is renamed, so it stays refused. A
 *   key two devices both renamed (`fffm:`) is repaired to `key`.
 * - A block left empty goes, fences and the blank line after them, so the deck's first slide stays its first slide
 *   (an empty `---`/`---` pair would read the next slide as the front matter).
 * Only the leading front-matter block is read. Self-contained, as `moveSavedData` is: the head move ships it as source
 * and applies it to decks kept in localStorage, and the Studio's pass (rename-move.ts) to decks in the vault.
 * @param {string} text
 * @param {string | null} key
 * @returns {string}
 */
export function fixVersionKey(text, key) {
	if (!key || key === 'lfm') return text;
	const lines = text.split('\n');
	const open = /^(\uFEFF?)---[ \t]*\r?$/.exec(lines[0] ?? '');
	if (!open) return text;
	const end = lines.findIndex((l, i) => i > 0 && /^---[ \t]*\r?$/.test(l));
	if (end < 0) return text;
	const twice = new RegExp(`^${key[0]}{2,}${key.slice(1)}([ \\t]*:.*)$`);
	let changed = false;
	const head = [];
	for (const line of lines.slice(1, end)) {
		const m = /^lfm([ \t]*:)(.*?)(\r?)$/.exec(line);
		const again = m ? null : twice.exec(line);
		if (again) {
			changed = true;
			head.push(`${key}${again[1]}`);
			continue;
		}
		if (!m) {
			head.push(line);
			continue;
		}
		changed = true;
		if (!/^\s*(["']?)1(\.\d+){0,2}\1\s*$/.test(m[2])) head.push(`${key}${m[1]}${m[2]}${m[3]}`);
	}
	if (!changed) return text;
	if (head.every((l) => /^[ \t]*\r?$/.test(l))) {
		const rest = lines.slice(end + 1);
		// A body that opens with a slide break would read its first slide as front matter once the block goes: keep a
		// block, with the line renamed (major 1 reads the same under either key).
		if (/^---[ \t]*\r?$/.test(rest.find((l) => !/^[ \t]*\r?$/.test(l)) ?? '')) {
			return [lines[0], ...lines.slice(1, end).map((l) => l.replace(/^lfm([ \t]*:)/, `${key}$1`).replace(twice, `${key}$1`)), ...lines.slice(end)].join('\n');
		}
		if (rest.length && /^[ \t]*\r?$/.test(rest[0])) rest.shift();
		return open[1] + rest.join('\n');
	}
	return [lines[0], ...head, ...lines.slice(end)].join('\n');
}

/**
 * The move. Self-contained, because the plugin ships it as source text: it closes over nothing and takes all it
 * needs as arguments. Returns a promise that settles when the move (or the scan) is done; the page reloads on its
 * own when it moved anything async.
 * @param {Window & typeof globalThis} win
 * `o.fixDeck` (the plugin passes `fixVersionKey`) and `o.versionKey` (the key the engine reads, or null): applied to
 * each deck text kept in localStorage as it is copied.
 * @param {{ oldName: string, newName: string, movedKey: string, pendingKey: string, triedKey: string, reload?: boolean, fixDeck?: (text: string, key: string | null) => string, versionKey?: string | null }} o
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
	/** The Blobs inside a stored value (or a list of them). */
	const blobsIn = (values) => {
		const found = [];
		const scan = (v) => {
			if (v instanceof win.Blob) found.push(v);
			else if (Array.isArray(v) || v instanceof win.Set) for (const x of v) scan(x);
			else if (v instanceof win.Map) for (const x of v.values()) scan(x);
			else if (plain(v)) for (const x of Object.values(v)) scan(x);
		};
		scan(values);
		return found;
	};
	const ownBlobs = async (values) => {
		const fresh = new win.Map();
		for (const b of blobsIn(values)) {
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
	/** A deck's text kept in localStorage (a JSON string under the Studio's source key) with its version line fixed. */
	const srcKey = `${o.newName}-studio-src-`;
	const fixDeck = (k, v) => {
		if (typeof o.fixDeck !== 'function' || v === null || !rename(k).startsWith(srcKey)) return v;
		try {
			const t = JSON.parse(v);
			if (typeof t === 'string') {
				const f = o.fixDeck(t, o.versionKey ?? null);
				if (f !== t) return JSON.stringify(f);
			}
		} catch {}
		return v;
	};

	// Decks already under the new name get the version fix once per key the engine reads: a browser that moved before the
	// engine read the new key (versionKey null then) still has decks in localStorage to fix, before the app runs.
	const keyDone = `${o.newName}-deck-key-done`;
	if (o.versionKey && typeof o.fixDeck === 'function' && get('localStorage', keyDone) !== o.versionKey) {
		try {
			for (let i = 0; i < win.localStorage.length; i++) {
				const k = win.localStorage.key(i);
				if (!k?.startsWith(srcKey)) continue;
				const v = get('localStorage', k);
				const f = fixDeck(k, v);
				if (f !== v) set('localStorage', k, f);
			}
			set('localStorage', keyDone, o.versionKey);
		} catch {}
	}
	if (get('localStorage', o.movedKey) !== null) return Promise.resolve();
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
						try {
							s.setItem(k, raw);
						} catch {
							// Neither fits: this one key is lost, never the keys after it.
						}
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
					// Written in parts of at most 16 MB of Blob bytes (at least one row each), so a store of photos or videos
					// never holds a whole batch's bytes in memory at once (an iPhone kills a tab that does).
					const bytes = values.map((v) => blobsIn(v).reduce((n, b) => n + b.size, 0));
					for (let i = 0; i < keys.length; ) {
						let j = i + 1;
						for (let sum = bytes[i]; j < keys.length && sum + bytes[j] <= 16 * 1024 * 1024; j++) sum += bytes[j];
						const fresh = await ownBlobs(values.slice(i, j));
						const wt = dst.transaction(s.name, 'readwrite');
						const ws = wt.objectStore(s.name);
						for (let k = i; k < j; k++) {
							if (s.keyPath === null) ws.put(fixPaths(values[k], fresh), fixPaths(keys[k]));
							else ws.put(fixPaths(values[k], fresh));
						}
						await new Promise((res, rej) => {
							wt.oncomplete = res;
							wt.onerror = () => rej(wt.error);
							wt.onabort = () => rej(wt.error);
						});
						i = j;
					}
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
	// A file is copied whole: through `createWritable` on the page, or, where the page has none (Safari before 26 has
	// none; the vault itself writes through a worker there, lib/vault/opfs-write.ts), through a sync access handle in a
	// worker, in chunks. The worker is made from a Blob (the site's CSP allows blob: workers) and addressed by path.
	let worker = null;
	let workerUrl = '';
	const stopWorker = () => {
		worker?.terminate();
		if (workerUrl) win.URL.revokeObjectURL(workerUrl);
	};
	let calls = 0;
	const inWorker = (path, name, file) => {
		if (typeof win.Worker !== 'function' || typeof win.Blob !== 'function') throw new Error('this browser cannot copy files on the page');
		if (!worker) {
			const src = `onmessage = async ({ data: { id, path, name, file } }) => {
	try {
		let dir = await navigator.storage.getDirectory();
		for (const p of path) dir = await dir.getDirectoryHandle(p, { create: true });
		const h = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle();
		try {
			h.truncate(0);
			const step = 8 * 1024 * 1024;
			for (let at = 0; at < file.size; at += step) h.write(new Uint8Array(await file.slice(at, at + step).arrayBuffer()), { at });
			h.flush();
			postMessage({ id, size: h.getSize() });
		} finally {
			h.close();
		}
	} catch (e) {
		postMessage({ id, error: String(e) });
	}
};`;
			workerUrl = win.URL.createObjectURL(new win.Blob([src], { type: 'text/javascript' }));
			worker = new win.Worker(workerUrl);
		}
		const id = ++calls;
		const w = worker;
		return new Promise((res, rej) => {
			// A worker the browser refuses or kills says so only through `error` (lib/preview-image-scale.ts): fail the
			// copy then, so the owner gets the notice instead of a page that stays on "Moving…".
			const done = () => {
				w.removeEventListener('message', on);
				w.removeEventListener('error', dead);
				w.removeEventListener('messageerror', dead);
			};
			const dead = () => {
				done();
				rej(new Error('the file-copy worker stopped'));
			};
			const on = ({ data }) => {
				if (data?.id !== id) return;
				done();
				if (data.error) rej(new Error(data.error));
				else if (data.size !== file.size) rej(new Error(`copied ${data.size} of ${file.size} bytes of ${name}`));
				else res();
			};
			w.addEventListener('message', on);
			w.addEventListener('error', dead);
			w.addEventListener('messageerror', dead);
			w.postMessage({ id, path, name, file });
		});
	};
	const putFile = async (h, path, name) => {
		const file = await h.getFile();
		if (typeof win.FileSystemFileHandle?.prototype?.createWritable !== 'function') return inWorker(path, name, file);
		let dst = await win.navigator.storage.getDirectory();
		for (const p of path) dst = await dst.getDirectoryHandle(p, { create: true });
		try {
			await dst.removeEntry(name);
		} catch {}
		const w = await (await dst.getFileHandle(name, { create: true })).createWritable();
		await w.write(file);
		await w.close();
		// Phase 2 deletes the original: a short copy must fail here, never reach it.
		const size = (await (await dst.getFileHandle(name)).getFile()).size;
		if (size !== file.size) throw new Error(`copied ${size} of ${file.size} bytes of ${name}`);
	};
	const copyEntries = async (src, path) => {
		// Listed first: changing a folder while iterating it can skip entries.
		const list = [];
		for await (const e of src.entries()) list.push(e);
		for (const [name, h] of list) {
			if (h.kind === 'directory') {
				// Made here too, so an empty folder moves as well (a file's own write makes the folders on its path).
				let d = await win.navigator.storage.getDirectory();
				for (const p of [...path, name]) d = await d.getDirectoryHandle(p, { create: true });
				await copyEntries(h, [...path, name]);
			}
			else await putFile(h, path, name);
		}
	};
	const copyOpfs = async (root, from) => {
		const dir = await root.getDirectoryHandle(from).catch(() => null);
		if (dir) {
			await root.getDirectoryHandle(rename(from), { create: true });
			await copyEntries(dir, [rename(from)]);
		} else await putFile(await root.getFileHandle(from), [], rename(from));
	};
	const moveAll = async () => {
		// Another tab finished (or continued without the move) while this one waited for the lock: its new data stays.
		if (get('localStorage', o.movedKey) !== null) return;
		const all = idb?.databases ? (await idb.databases()).map((d) => d.name) : [];
		const dbs = await dbNames();
		const cs = await cacheNames();
		const root = await opfsRoot();
		const files = await opfsNames(root);
		try {
			for (const n of dbs) await copyDb(n, all);
			for (const n of cs) await copyCache(n);
			for (const n of files) await copyOpfs(root, n);
			stopWorker();
		} catch (e) {
			stopWorker();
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
				[
					'Try again',
					() => {
						// A deliberate retry may hold the page again, even after a reload cut a move off in this tab.
						set('sessionStorage', o.triedKey, null);
						win.location.reload();
					},
				],
				[
					'Continue without them',
					async () => {
						// A move a reload cut off can leave new-named copies half made. While their old names are still here,
						// nothing under the new name is whole (old wins), so they go before the app ever opens them. Under the
						// move's lock, and only while nothing has marked it done: a stale tab's Continue, after another tab
						// moved or continued and the app saved under the new names, must delete none of that.
						moving();
						await locked(async () => {
							if (get('localStorage', o.movedKey) !== null) return;
							try {
								for (const n of await dbNames()) await drop(rename(n)).catch(() => {});
								for (const n of await cacheNames()) await win.caches.delete(rename(n)).catch(() => {});
							} catch {}
							set('localStorage', o.movedKey, '1');
							set('localStorage', o.pendingKey, null);
						}).catch(() => {});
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
