/**
 * THE STORAGE MOVE PROBE (PROBE=storage-move), run INSIDE a page by WebDriver (run.mjs) on Mobile Safari in the iOS
 * Simulator. It checks the one-time move of saved data to the Feybon names (src/lib/storage-move.js, #4223 question 7)
 * in the engine every iPhone uses, where Linux WebKit was the nearest surface before it.
 *
 * Two halves around a real page load, because the move runs in the <head> of every page the site builds:
 *   1. `feybonStorageMoveSeed(o)`, on robots.txt (a same-origin page with no <head> script): data under the old names in
 *      every store the Studio keeps. A localStorage key with a JSON value naming a vault path, a deck kept in
 *      localStorage with its version line under the old key, an IndexedDB database whose row holds a Blob and vault
 *      paths (as a key and as a value), a Cache Storage cache, and a file in the OPFS vault folder.
 *   2. run.mjs opens a site page (the move runs, holds the page and reloads it) and waits for the move's marker, then
 *      opens a clean page. `feybonStorageMoveCheck(o, seed)` reads every store: each new name holds the old bytes, the
 *      vault paths and the deck's version line are fixed, the Blob still reads (WebKit lost Blobs whose database was
 *      deleted, until the move copied their bytes), and no old name is left.
 * `o`: `{ oldName, newName, movedKey, pendingKey, triedKey, versionKey }`, which run.mjs reads from storage-move.js, the one file that spells
 * the old name. Each half resolves to `{ ok, error, steps, ua, width }`. Plain browser JS: WebDriver sends source text.
 * S8 deletes this probe with the move.
 */

/** The data each half agrees on, named for `o`. */
function storageMovePlan(o) {
	const dotOld = `.${o.oldName}`;
	const dotNew = `.${o.newName}`;
	return {
		note: { key: (n) => `${n}-probe-note`, value: (d) => JSON.stringify({ last: `${d}/settings.json`, keep: 'plain text' }) },
		deck: { key: (n) => `${n}-studio-src-iosprobe`, before: '---\nlfm: 1.0\ntitle: Q3\n---\n# Q3 board update\n', after: '---\ntitle: Q3\n---\n# Q3 board update\n' },
		db: (n) => `${n}-probe`,
		rowKey: (d) => `${d}/decks/iosprobe/base-1.yjs`,
		rowPath: (d) => `${d}/media/a.png`,
		blobText: 'blob bytes from before the move',
		// The service worker's own pages cache: its cleanup deletes any other cache under the new name (public/sw.js).
		cache: (n) => `${n}-v1-pages`,
		cacheText: 'cache bytes',
		opfsDir: (n) => `${n}-vault`,
		opfsText: 'opfs bytes',
		dotOld,
		dotNew,
	};
}

function storageMoveReq(r) {
	return new Promise((res, rej) => {
		r.onsuccess = () => res(r.result);
		r.onerror = () => rej(r.error);
	});
}

// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
async function feybonStorageMoveSeed(o) {
	const steps = [];
	const step = (name, pass, detail) => steps.push({ name, pass: !!pass, ...(detail ? { detail } : {}) });
	const p = storageMovePlan(o);
	try {
		for (const k of [o.movedKey, o.pendingKey]) localStorage.removeItem(k);
		sessionStorage.removeItem(o.triedKey);
		localStorage.setItem(p.note.key(o.oldName), p.note.value(p.dotOld));
		localStorage.setItem(p.deck.key(o.oldName), JSON.stringify(p.deck.before));
		const open = indexedDB.open(p.db(o.oldName), 1);
		open.onupgradeneeded = () => open.result.createObjectStore('rows');
		const db = await storageMoveReq(open);
		const t = db.transaction('rows', 'readwrite');
		t.objectStore('rows').put({ path: p.rowPath(p.dotOld), body: new Blob([p.blobText], { type: 'text/plain' }) }, p.rowKey(p.dotOld));
		await new Promise((res, rej) => {
			t.oncomplete = res;
			t.onerror = () => rej(t.error);
		});
		db.close();
		await (await caches.open(p.cache(o.oldName))).put('/probe-cache-entry', new Response(p.cacheText));
		const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle(p.opfsDir(o.oldName), { create: true })).getDirectoryHandle('probe', { create: true });
		const w = await (await dir.getFileHandle('f.txt', { create: true })).createWritable();
		await w.write(p.opfsText);
		await w.close();
		step('planted data under the old names in localStorage, IndexedDB, Cache Storage and OPFS', true);
	} catch (e) {
		step('planted data under the old names', false, String(e));
	}
	const ok = steps.every((s) => s.pass);
	return { ok, error: ok ? undefined : steps.filter((s) => !s.pass).map((s) => s.name).join('; '), steps, ua: navigator.userAgent, width: innerWidth, seed: { planted: ok } };
}

// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
async function feybonStorageMoveCheck(o) {
	const steps = [];
	const step = (name, pass, detail) => steps.push({ name, pass: !!pass, ...(detail ? { detail } : {}) });
	const p = storageMovePlan(o);
	const tryStep = async (name, fn) => {
		try {
			const r = await fn();
			step(name, r === true, r === true ? undefined : JSON.stringify(r));
		} catch (e) {
			step(name, false, String(e));
		}
	};
	await tryStep('the move is marked done', () => localStorage.getItem(o.movedKey) === '1' || localStorage.getItem(o.movedKey));
	await tryStep('a JSON value has its vault path renamed, and nothing else', () => localStorage.getItem(p.note.key(o.newName)) === p.note.value(p.dotNew) || localStorage.getItem(p.note.key(o.newName)));
	// The move fixes a deck's version line only once the engine reads the new key (`o.versionKey`); until then it keeps it.
	await tryStep(o.versionKey ? "a deck kept in localStorage has its version line fixed (the default's line deleted)" : 'a deck kept in localStorage keeps its version line (the engine still reads it)', () => {
		const v = localStorage.getItem(p.deck.key(o.newName));
		return (v !== null && JSON.parse(v) === (o.versionKey ? p.deck.after : p.deck.before)) || v;
	});
	await tryStep('the database row moved, its key and its path value renamed, and its Blob still reads', async () => {
		const db = await storageMoveReq(indexedDB.open(p.db(o.newName)));
		try {
			const row = await storageMoveReq(db.transaction('rows').objectStore('rows').get(p.rowKey(p.dotNew)));
			if (!row) return 'no row under the new key';
			const text = await row.body.text();
			return (row.path === p.rowPath(p.dotNew) && text === p.blobText) || { path: row.path, text };
		} finally {
			db.close();
		}
	});
	await tryStep('the cache moved with its entry', async () => {
		if (!(await caches.has(p.cache(o.newName)))) return 'no cache under the new name';
		const r = await (await caches.open(p.cache(o.newName))).match('/probe-cache-entry');
		const text = r ? await r.text() : null;
		return text === p.cacheText || text;
	});
	await tryStep('the OPFS vault folder moved with its file', async () => {
		const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle(p.opfsDir(o.newName))).getDirectoryHandle('probe');
		const text = await (await (await dir.getFileHandle('f.txt')).getFile()).text();
		return text === p.opfsText || text;
	});
	await tryStep('no old name is left in any store', async () => {
		const re = new RegExp(o.oldName, 'i');
		const left = Object.keys(localStorage).filter((k) => re.test(k));
		if (indexedDB.databases) left.push(...(await indexedDB.databases()).map((d) => d.name).filter((n) => re.test(n)));
		left.push(...(await caches.keys()).filter((n) => re.test(n)));
		for await (const name of (await navigator.storage.getDirectory()).keys()) if (re.test(name)) left.push(name);
		return left.length === 0 || left;
	});
	const ok = steps.every((s) => s.pass);
	return { ok, error: ok ? undefined : steps.filter((s) => !s.pass).map((s) => s.name).join('; '), steps, ua: navigator.userAgent, width: innerWidth };
}
