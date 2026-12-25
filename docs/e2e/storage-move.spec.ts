import { createHash } from 'node:crypto';
import { expect } from '@playwright/test';
import JSZip from 'jszip';
import { fixVersionKey, MOVED_KEY, moveSavedData, NEW_NAME, OLD_NAME, PENDING_KEY, RENAME_PASS_KEY, TRIED_KEY } from '../src/lib/storage-move.js';
import { VERSION_KEY } from '../src/plugins/storage-move.mjs';
import { gotoStudio, waitForStudioPaint } from './studio-fixture';
import { deckEditorText, edit, newDeck, openVaultStudio, saved, showEditor, storedDecks, test } from './vault-profile';

// The one-time move of the owner's saved data to the new names (#4223, question 7; plan §5, "S2 saved data").
// The test seeds data under the old names in every store the Studio keeps (localStorage, sessionStorage,
// IndexedDB with the vault's real schema, Cache Storage, and the OPFS vault folder with deck files), opens a
// page, and finds every byte under the new name with no old name left; then it boots the Studio on the result.
// The vault's own records live under a dot folder named for the product (`.<name>/decks/…`); those paths are keys
// and values in its index, so the test also requires every one of them renamed, and the Studio to read the deck
// history it finds there rather than rebuild it.
//
// TWO ENGINES: Chromium (`desktop`) and WebKit (`webkit-tablet`), each on a persistent profile, the one context
// in which WebKit grants OPFS (e2e/vault-profile.ts). The move does not depend on the viewport, so one project per
// engine. Linux WebKit is not iOS Safari: the iOS Simulator run is separate.
// Every wait is on a signal (the move's marker gone, the stores read back), never a duration (#32).
//
// The old name comes from storage-move.js, the one file allowed to spell it; S8 deletes this test with it.

const OLD = OLD_NAME;
const NEW = NEW_NAME;
const Old = OLD[0].toUpperCase() + OLD.slice(1);
const New = NEW[0].toUpperCase() + NEW.slice(1);

/**
 * Extras the seed adds beside the Studio's own data: a key in another case, a JSON value holding a vault path, a
 * tab's key, a cache, an OPFS file, and a sync state shaped like the Drive engine's (paths as out-of-line keys,
 * object keys and list items).
 */
const EXTRA = {
	local: { '{N}Mixed-key': 'a key spelled with a capital', '{n}-recent': '{"last":".{n}/decks/d1/head.json","n":2}' },
	session: { '{n}-studio-tab-deck': 'd1' },
	cache: { name: '{n}-v1-pages', url: '/studio/cached.txt', text: 'cached page bytes' },
	opfs: { dir: '{n}-extra', file: 'note.md', text: '# A deck file\n\nits bytes' },
	sync: { db: '{n}-drive-sync', key: 'acct-1', state: { folders: { '': 'root', '.{n}': 'f0', '.{n}/decks': 'f1' }, pending: ['.{n}/settings.json', 'Decks/a.md'], note: 'a .{n}/ mid-string stays' } },
};

/** The vault's dot folder, old and new. */
const DOT = `.${OLD}`;
const DOT_NEW = `.${NEW}`;
/** What the move does to stored data: every string that is the dot folder or a path under it gets the new folder. */
const pathSwap = <T>(v: T): T => JSON.parse(JSON.stringify(v).replaceAll(`"${DOT}/`, `"${DOT_NEW}/`).replaceAll(`"${DOT}"`, `"${DOT_NEW}"`));
/** The same for a Web Storage value: a whole path, or the paths inside a JSON value. */
const textSwap = (v: string) => (v === DOT || v.startsWith(`${DOT}/`) ? DOT_NEW + v.slice(DOT.length) : v.replaceAll(`"${DOT}/`, `"${DOT_NEW}/`).replaceAll(`"${DOT}"`, `"${DOT_NEW}"`));
/** Any vault path under the old dot folder, as dumped (JSON). */
const OLD_PATH = new RegExp(`"\\${DOT}[/"]`);

/** The move run backwards (new name to old), with markers of its own so it never reads the real ones. */
const REVERSE = { oldName: NEW, newName: OLD, movedKey: 'reverse-moved', pendingKey: 'reverse-pending', triedKey: 'reverse-tried', reload: false };

/**
 * Settled: the move is marked done, and the page showing is one that ran to its end. The page the move stopped
 * also reads `readyState === 'complete'`, and it can hold a body (the move draws its notices there), but its parser
 * stopped in the <head>, so it never reaches the page's <main>.
 */
async function settled(page: import('@playwright/test').Page): Promise<void> {
	await expect
		.poll(() => page.evaluate((k) => document.readyState === 'complete' && localStorage.getItem(k) === '1' && !!document.querySelector('main'), MOVED_KEY).catch(() => false), { timeout: 30_000 })
		.toBe(true);
}

type Dump = {
	local: Record<string, string>;
	session: Record<string, string>;
	dbs: Record<string, Record<string, [unknown, unknown][]>>;
	schema: Record<string, unknown>;
	caches: Record<string, Record<string, string>>;
	opfs: Record<string, string>;
};

/** Every store, read back in full: names and bytes (blobs as text). */
async function dump(page: import('@playwright/test').Page): Promise<Dump> {
	return page.evaluate(async () => {
		const out: Dump = { local: {}, session: {}, dbs: {}, schema: {}, caches: {}, opfs: {} };
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i) as string;
			out.local[k] = localStorage.getItem(k) as string;
		}
		for (let i = 0; i < sessionStorage.length; i++) {
			const k = sessionStorage.key(i) as string;
			out.session[k] = sessionStorage.getItem(k) as string;
		}
		const asText = async (v: unknown): Promise<unknown> => {
			if (v instanceof Blob) return `blob:${await v.text()}`;
			if (v && typeof v === 'object') {
				const o: Record<string, unknown> = {};
				for (const [k, x] of Object.entries(v)) o[k] = await asText(x);
				return o;
			}
			return v;
		};
		for (const { name } of await indexedDB.databases()) {
			if (!name) continue;
			const db = await new Promise<IDBDatabase>((res, rej) => {
				const r = indexedDB.open(name);
				r.onsuccess = () => res(r.result);
				r.onerror = () => rej(r.error);
			});
			out.dbs[name] = {};
			const shape: Record<string, unknown> = { version: db.version };
			for (const s of Array.from(db.objectStoreNames)) {
				const t = db.transaction(s).objectStore(s);
				shape[s] = { keyPath: t.keyPath, autoIncrement: t.autoIncrement, indexes: Array.from(t.indexNames).map((i) => [i, t.index(i).keyPath, t.index(i).unique, t.index(i).multiEntry]) };
				const [keys, values] = await Promise.all(
					[t.getAllKeys(), t.getAll()].map(
						(r) =>
							new Promise<unknown[]>((res, rej) => {
								r.onsuccess = () => res(r.result);
								r.onerror = () => rej(r.error);
							}),
					),
				);
				out.dbs[name][s] = await Promise.all(keys.map(async (k, i) => [k, await asText(values[i])] as [unknown, unknown]));
			}
			out.schema[name] = shape;
			db.close();
		}
		for (const name of await caches.keys()) {
			const c = await caches.open(name);
			out.caches[name] = {};
			for (const r of await c.keys()) out.caches[name][new URL(r.url).pathname] = await ((await c.match(r)) as Response).text();
		}
		const walk = async (dir: FileSystemDirectoryHandle, at: string) => {
			for await (const [name, h] of dir.entries()) {
				if (h.kind === 'directory') await walk(h, `${at}${name}/`);
				else out.opfs[`${at}${name}`] = await (await h.getFile()).text();
			}
		};
		await walk(await navigator.storage.getDirectory(), '');
		return out;
	});
}

/** A small seed under the old names: a key, two databases (one with a stale copy under the new name), a cache, a file. */
async function seedSmall(page: import('@playwright/test').Page): Promise<void> {
	await page.evaluate(
		async ({ OLD, NEW }) => {
			localStorage.setItem(`${OLD}-studio-settings`, '{"palette":"indaco"}');
			for (const name of [`${OLD}-a`, `${OLD}-b`, `${NEW}-b`]) {
				const db = await new Promise<IDBDatabase>((res, rej) => {
					const r = indexedDB.open(name, 1);
					r.onupgradeneeded = () => r.result.createObjectStore('rows', { autoIncrement: true });
					r.onsuccess = () => res(r.result);
					r.onerror = () => rej(r.error);
				});
				const t = db.transaction('rows', 'readwrite');
				t.objectStore('rows').put(`${name} row`);
				await new Promise((res) => {
					t.oncomplete = res;
				});
				db.close();
			}
			await (await caches.open(`${OLD}-v1-pages`)).put('/cached.txt', new Response('cached'));
			const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(`${OLD}-x`, { create: true });
			const w = await (await dir.getFileHandle('f.txt', { create: true })).createWritable();
			await w.write('old file bytes');
			await w.close();
		},
		{ OLD, NEW },
	);
}

/**
 * Another tab locks a file the move must write: a worker there holds a sync access handle on it, which is exclusive
 * on every engine, so the move's copy of that file fails, the same way each time, until the tab closes.
 */
async function lockFile(holder: import('@playwright/test').Page, dir: string, file: string): Promise<void> {
	await holder.goto('/robots.txt');
	await holder.evaluate(
		([dir, file]) =>
			new Promise<void>((res, rej) => {
				const src = `onmessage = async (e) => { try { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle(e.data[0], { create: true }); self.h = await (await d.getFileHandle(e.data[1], { create: true })).createSyncAccessHandle(); postMessage('held'); } catch (err) { postMessage(String(err)); } };`;
				const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
				(window as unknown as { locker: Worker }).locker = w;
				w.onmessage = (e) => (e.data === 'held' ? res() : rej(new Error(e.data)));
				w.postMessage([dir, file]);
			}),
		[dir, file],
	);
}

/** Clicks Try again and waits for the reload it starts to commit. */
async function tryAgain(page: import('@playwright/test').Page): Promise<void> {
	const reloaded = page.waitForEvent('framenavigated', (f) => f === page.mainFrame());
	await page.getByRole('button', { name: 'Try again' }).click();
	await reloaded;
}

/** Every key, database, cache and file still under an old name. */
const oldNames = (d: Dump) => [...Object.keys(d.local), ...Object.keys(d.dbs), ...Object.keys(d.caches), ...Object.keys(d.opfs)].filter((k) => new RegExp(OLD, 'i').test(k));

/** A deck whose front matter carries the version under the old key, saved where its tab keeps decks. Returns its id and text. */
async function oldKeyDeck(page: import('@playwright/test').Page, title: string, line: string): Promise<{ id: string; text: string }> {
	const id = await newDeck(page, title, '- revenue up 12%');
	const t = (await deckEditorText(page)) ?? '';
	// Into the deck's own front matter when it has one, else a new block at the top.
	if (t.startsWith('---\n')) await edit(page, { before: `${t.split('\n')[1]}\n`, insert: `${line}\n` });
	else await edit(page, { before: t.split('\n')[0], insert: `---\n${line}\n---\n\n` });
	await saved(page);
	const text = (await deckEditorText(page)) ?? '';
	expect(text).toMatch(new RegExp(`^${line}$`, 'm'));
	return { id, text };
}
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

/** A project file as the last build before the rename wrote it (lib/core/reopenable.js on main, the zip builder before the rename). */
async function oldProjectBytes(): Promise<number[]> {
	const zip = new JSZip();
	zip.file('deck.md', '---\nlfm: 1.0\n---\n# Q3 board update\n');
	zip.file('manifest.json', `${JSON.stringify({ format: OLD, version: 1, title: 'Q3 board update', engine: OLD, generatedAt: 1767225600000, comments: [] }, null, 2)}\n`);
	return [...(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }))];
}

/** The Studio's data turned back into the old names (test 1's seed). The rename pass's marker stays: its deck pass runs
 *  at every start, so a deck that arrives after the first one (a Drive pull) is fixed too. */
async function reverseMove(page: import('@playwright/test').Page): Promise<void> {
	await page.goto('/robots.txt');
	await page.evaluate((keys) => {
		for (const k of keys) localStorage.removeItem(k);
	}, [MOVED_KEY, PENDING_KEY]);
	await page.evaluate(`(${moveSavedData})(window, ${JSON.stringify(REVERSE)})`);
}

/** The suite, run once per engine on that engine's one project (the move does not depend on the viewport). */
const suite = (project: string) => () => {
	test.beforeEach(() => {
		test.skip(test.info().project.name !== project, `runs on ${project} only: one project per engine`);
	});


	test('moves every key, database, cache and the OPFS vault, bytes unchanged, and leaves no old name', async ({ profile }) => {
		const page = await profile.newPage();
		// Real data first: the Studio boots on a fresh profile on the shipped vault, and a new deck is saved there (its
		// file in the vault's OPFS folder, its record in the vault's IndexedDB), beside the settings and caches it keeps.
		await openVaultStudio(page);
		await newDeck(page, 'Q3 board update', '- revenue up 12%');
		const decks = await storedDecks(page);
		expect(Object.keys(decks).length).toBeGreaterThan(0);
		// Then, on a same-origin page the site builds without the <head> script, every new name is turned back into
		// the old one: the move itself, run in reverse, so the seed is exactly the Studio's data under the old names.
		await page.goto('/robots.txt');
		// The Studio's own boot already ran the move's scan, which marked the profile moved: clear that first.
		await page.evaluate((keys) => {
			for (const k of keys) localStorage.removeItem(k);
		}, [MOVED_KEY, PENDING_KEY]);
		await page.evaluate(`(${moveSavedData})(window, ${JSON.stringify(REVERSE)})`);
		await page.evaluate(
			async ({ OLD, Old, extra }) => {
				const n = (s: string) => s.replaceAll('{n}', OLD).replace('{N}', Old);
				for (const [k, v] of Object.entries(extra.local)) localStorage.setItem(n(k), n(v));
				for (const [k, v] of Object.entries(extra.session)) sessionStorage.setItem(n(k), v);
				await (await caches.open(n(extra.cache.name))).put(extra.cache.url, new Response(extra.cache.text));
				const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(n(extra.opfs.dir), { create: true });
				const w = await (await dir.getFileHandle(extra.opfs.file, { create: true })).createWritable();
				await w.write(extra.opfs.text);
				await w.close();
				const db = await new Promise<IDBDatabase>((res, rej) => {
					const r = indexedDB.open(n(extra.sync.db), 1);
					r.onupgradeneeded = () => r.result.createObjectStore('state');
					r.onsuccess = () => res(r.result);
					r.onerror = () => rej(r.error);
				});
				const t = db.transaction('state', 'readwrite');
				t.objectStore('state').put(JSON.parse(n(JSON.stringify(extra.sync.state))), n(`.{n}/${extra.sync.key}`));
				await new Promise((res) => {
					t.oncomplete = res;
				});
				db.close();
			},
			{ OLD, Old, extra: EXTRA },
		);
		const before = await dump(page);
		const old = new RegExp(OLD, 'i');
		// The seed took: every kind of store holds old names, and no new name is left.
		for (const kind of ['local', 'session', 'dbs', 'caches', 'opfs'] as const) expect(Object.keys(before[kind]).filter((k) => old.test(k)).length, kind).toBeGreaterThan(0);
		expect(JSON.stringify(Object.values(before).map(Object.keys))).not.toMatch(new RegExp(NEW, 'i'));
		expect(Object.keys(before.dbs)).toContain(`${OLD}-vault`);
		expect(Object.keys(before.opfs).some((k) => k.startsWith(`${OLD}-vault/`))).toBe(true);
		// The seed is the vault as main writes it: its records sit under the old dot folder, deck history included.
		const bases = (rows: [unknown, unknown][]) =>
			rows.filter(([k, v]) => typeof k === 'string' && /^\.[^/]+\/decks\/[^/]+\/base-[0-9a-f]+\.yjs$/.test(k) && !(v as { deleted?: boolean }).deleted) as [string, { id: string }][];
		const oldBases = bases(before.dbs[`${OLD}-vault`].entries);
		expect(oldBases.length).toBeGreaterThan(0);
		expect(oldBases.every(([k]) => k.startsWith(`${DOT}/`))).toBe(true);
		expect(JSON.stringify(before.dbs)).toMatch(OLD_PATH);

		// Open a page. The move stops the first load, moves and reloads; its marker goes when it is done. A docs page,
		// so that what is read back is what the move wrote (the Studio rewrites some of its own keys as it boots).
		await page.goto('/getting-started/');
		await settled(page);
		const after = await dump(page);
		// Every byte under the new name.
		const swap = (s: string) => s.replace(OLD, NEW).replace(Old, New);
		const moved = (from: Record<string, string>, to: Record<string, string>) => {
			for (const [k, v] of Object.entries(from)) if (old.test(k)) expect(to[swap(k)], `${swap(k)}`).toBe(textSwap(v));
		};
		moved(before.local, after.local);
		moved(before.session, after.session);
		moved(before.opfs, after.opfs);
		for (const [name, stores] of Object.entries(before.dbs)) {
			if (!old.test(name)) continue;
			for (const [store, rows] of Object.entries(stores)) {
				expect(after.dbs[swap(name)]?.[store], `${swap(name)}/${store}`).toEqual(pathSwap(rows));
			}
		}
		for (const [name, shape] of Object.entries(before.schema)) if (old.test(name)) expect(after.schema[swap(name)], `${swap(name)} schema`).toEqual(shape);
		for (const [name, entries] of Object.entries(before.caches)) if (old.test(name)) expect(after.caches[swap(name)]).toEqual(entries);
		// And no old name anywhere: not a key, a database, a cache or a file.
		const names = [...Object.keys(after.local), ...Object.keys(after.session), ...Object.keys(after.dbs), ...Object.keys(after.caches), ...Object.keys(after.opfs)];
		expect(names.filter((k) => old.test(k))).toEqual([]);
		// No vault path under the old dot folder in any row or key; a string that only contains it is data and stays.
		expect(JSON.stringify(after.dbs)).not.toMatch(OLD_PATH);
		expect(after.local[`${NEW}-recent`]).toBe(`{"last":"${DOT_NEW}/decks/d1/head.json","n":2}`);
		expect(after.dbs[`${NEW}-drive-sync`].state).toEqual([[`${DOT_NEW}/acct-1`, { folders: { '': 'root', [DOT_NEW]: 'f0', [`${DOT_NEW}/decks`]: 'f1' }, pending: { 0: `${DOT_NEW}/settings.json`, 1: 'Decks/a.md' }, note: `a ${DOT}/ mid-string stays` }]]);

		// Then boot the Studio on the moved data: it brings no old name back, and it reads the same decks.
		await page.goto('/studio/');
		await waitForStudioPaint(page);
		await expect.poll(() => storedDecks(page)).toMatchObject(decks);
		const studio = await dump(page);
		expect([...Object.keys(studio.local), ...Object.keys(studio.dbs), ...Object.keys(studio.caches), ...Object.keys(studio.opfs)].filter((k) => old.test(k))).toEqual([]);
		// The Studio compacts its own journal as it boots, so rows may change; each deck's file must still be there.
		for (const sha of Object.values(decks)) expect(studio.opfs[`${NEW}-vault/blobs/${sha.slice(0, 2)}/${sha}`], sha).toBeDefined();
		// And it read the deck history it found: each deck's base doc is the one the seed held (same record id), not
		// one the Studio rebuilt because it found no history under the new dot folder.
		const newBases = new Map(bases(studio.dbs[`${NEW}-vault`].entries).map(([k, v]) => [k, v.id]));
		for (const [k, v] of oldBases) expect(newBases.get(DOT_NEW + k.slice(DOT.length)), k).toBe(v.id);
		expect(JSON.stringify(studio.dbs)).not.toMatch(OLD_PATH);
	});

	test('finds old data with no old key by its scan, replaces a database already under the new name, and moves in batches', async ({ profile }) => {
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await page.evaluate(
			async ({ OLD, NEW }) => {
				const open = (name: string, version: number, upgrade: (d: IDBDatabase) => void) =>
					new Promise<IDBDatabase>((res, rej) => {
						const r = indexedDB.open(name, version);
						r.onupgradeneeded = () => upgrade(r.result);
						r.onsuccess = () => res(r.result);
						r.onerror = () => rej(r.error);
					});
				const fill = async (db: IDBDatabase, rows: unknown[]) => {
					const t = db.transaction('rows', 'readwrite');
					for (const r of rows) t.objectStore('rows').put(r);
					await new Promise((res, rej) => {
						t.oncomplete = res;
						t.onerror = () => rej(t.error);
					});
					db.close();
				};
				// The old database: version 3, an auto-numbered store with an index, 150 rows (three batches), a Blob.
				const rows = Array.from({ length: 150 }, (_, i) => ({ n: i, tag: i % 7, body: i === 42 ? new Blob(['blob bytes']) : `row ${i}` }));
				await fill(await open(`${OLD}-probe`, 3, (d) => d.createObjectStore('rows', { autoIncrement: true }).createIndex('tag', 'tag', { multiEntry: false })), rows);
				// A database already under the new name, with rows of its own that must not survive.
				await fill(await open(`${NEW}-probe`, 1, (d) => d.createObjectStore('rows', { autoIncrement: true })), [{ stray: 1 }, { stray: 2 }]);
				const root = await navigator.storage.getDirectory();
				const dir = await (await root.getDirectoryHandle(`${OLD.toUpperCase()}-SCAN`, { create: true })).getDirectoryHandle('a', { create: true });
				const w = await (await dir.getFileHandle('b.txt', { create: true })).createWritable();
				await w.write('nested file bytes');
				await w.close();
			},
			{ OLD, NEW },
		);
		const before = await dump(page);
		expect(Object.keys(before.local).filter((k) => new RegExp(OLD, 'i').test(k))).toEqual([]);

		await page.goto('/getting-started/');
		await settled(page);
		const after = await dump(page);
		expect(after.dbs[`${NEW}-probe`]).toEqual(before.dbs[`${OLD}-probe`]);
		expect(after.schema[`${NEW}-probe`]).toEqual(before.schema[`${OLD}-probe`]);
		expect(after.opfs[`${NEW.toUpperCase()}-SCAN/a/b.txt`]).toBe('nested file bytes');
		const names = [...Object.keys(after.local), ...Object.keys(after.dbs), ...Object.keys(after.caches), ...Object.keys(after.opfs)];
		expect(names.filter((k) => new RegExp(OLD, 'i').test(k))).toEqual([]);
	});

	test('a database another tab holds is waited for: the page says so, runs no app, and finishes once that tab lets go', async ({ profile }) => {
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await seedSmall(page);
		// Another tab holds the new-name database open and never lets go, so replacing it waits.
		const holder = await profile.newPage();
		await holder.goto('/robots.txt');
		await holder.evaluate((name) => new Promise<void>((res) => (indexedDB.open(name).onsuccess = function () {
			(window as unknown as { held: unknown }).held = this.result;
			res();
		})), `${NEW}-b`);
		const before = await dump(page);

		// A page the move stopped never fires `load`: wait for the navigation to commit only.
		await page.goto('/getting-started/', { waitUntil: 'commit' });
		await expect(page.getByRole('status')).toContainText('close Feybon in your other tabs');
		expect(await page.evaluate(() => document.querySelector('main'))).toBeNull();
		// The other tab lets go: the waiting move finishes on its own, with no click (a failure would wait on one).
		await holder.close();
		await settled(page);
		const after = await dump(page);
		for (const n of ['a', 'b']) expect(after.dbs[`${NEW}-${n}`]).toEqual(before.dbs[`${OLD}-${n}`]);
		expect(after.caches[`${NEW}-v1-pages`]).toEqual(before.caches[`${OLD}-v1-pages`]);
		expect(after.local[`${NEW}-studio-settings`]).toBe('{"palette":"indaco"}');
		expect(oldNames(after)).toEqual([]);
	});

	test('a move that fails keeps every old byte, takes its copies away, runs no app, and finishes on Try again once the file is free', async ({ profile }) => {
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await seedSmall(page);
		const holder = await profile.newPage();
		await lockFile(holder, `${NEW}-x`, 'f.txt');
		const before = await dump(page);

		await page.goto('/getting-started/', { waitUntil: 'commit' });
		await expect(page.getByRole('alert')).toContainText('could not move your saved decks');
		await expect(page.getByRole('button', { name: 'Try again' })).toBeFocused();
		// Every old byte is where it was; the database and cache copies are gone again; the app never ran.
		const failed = await dump(page);
		for (const n of ['a', 'b']) {
			expect(failed.dbs[`${OLD}-${n}`]).toEqual(before.dbs[`${OLD}-${n}`]);
			expect(failed.dbs[`${NEW}-${n}`]).toBeUndefined();
		}
		expect(failed.caches[`${OLD}-v1-pages`]).toEqual(before.caches[`${OLD}-v1-pages`]);
		expect(failed.caches[`${NEW}-v1-pages`]).toBeUndefined();
		expect(failed.local[`${OLD}-studio-settings`]).toBe('{"palette":"indaco"}');
		expect(failed.opfs[`${OLD}-x/f.txt`]).toBe('old file bytes');
		expect(await page.evaluate(() => document.querySelector('main'))).toBeNull();

		// Try again while the file is still locked: the move fails the same way, and still no app runs.
		await tryAgain(page);
		await expect(page.getByRole('alert')).toContainText('could not move your saved decks');
		expect(await page.evaluate(() => document.querySelector('main'))).toBeNull();
		// The other tab lets go, and Try again moves everything.
		await holder.close();
		await tryAgain(page);
		await settled(page);
		const after = await dump(page);
		for (const n of ['a', 'b']) expect(after.dbs[`${NEW}-${n}`]).toEqual(before.dbs[`${OLD}-${n}`]);
		expect(after.caches[`${NEW}-v1-pages`]).toEqual(before.caches[`${OLD}-v1-pages`]);
		expect(after.local[`${NEW}-studio-settings`]).toBe('{"palette":"indaco"}');
		expect(after.opfs[`${NEW}-x/f.txt`]).toBe('old file bytes');
		expect(oldNames(after)).toEqual([]);
	});

	test('Continue without them opens the site, keeps every old byte, and never tries the move again', async ({ profile }) => {
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await seedSmall(page);
		const holder = await profile.newPage();
		await lockFile(holder, `${NEW}-x`, 'f.txt');
		await page.goto('/getting-started/', { waitUntil: 'commit' });
		await page.getByRole('button', { name: 'Continue without them' }).click();
		await expect(page.locator('main')).toBeVisible();
		expect(await page.evaluate((k) => localStorage.getItem(k), MOVED_KEY)).toBe('1');
		// The old data stays where it was, and the next page load does not hold the page for it.
		expect(await page.evaluate(async (n) => (await indexedDB.databases()).some((d) => d.name === n), `${OLD}-a`)).toBe(true);
		await page.goto('/getting-started/');
		await expect(page.locator('main')).toBeVisible();
		await holder.close();
	});

	/** As a reload in the middle of a move leaves a tab: it held its page once, the move is still pending, and a copy
	 *  under the new name is half made (an empty `<new>-a`). */
	const cutOff = (page: import('@playwright/test').Page) =>
		page.evaluate(
			async ({ NEW, tried, pending }) => {
				sessionStorage.setItem(tried, '1');
				localStorage.setItem(pending, '1');
				const db = await new Promise<IDBDatabase>((res, rej) => {
					const r = indexedDB.open(`${NEW}-a`, 1);
					r.onupgradeneeded = () => r.result.createObjectStore('rows', { autoIncrement: true });
					r.onsuccess = () => res(r.result);
					r.onerror = () => rej(r.error);
				});
				db.close();
			},
			{ NEW, tried: TRIED_KEY, pending: PENDING_KEY },
		);
	const dbRows = (page: import('@playwright/test').Page, name: string) =>
		page.evaluate(
			(n) =>
				new Promise<unknown[] | null>((res) => {
					indexedDB.databases().then((all) => {
						if (!all.some((d) => d.name === n)) return res(null);
						const r = indexedDB.open(n);
						r.onsuccess = () => {
							const g = r.result.transaction('rows').objectStore('rows').getAll();
							g.onsuccess = () => {
								r.result.close();
								res(g.result);
							};
						};
					});
				}),
			name,
		);

	test('after a reload cut a move off, Try again still moves everything', async ({ profile }) => {
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await seedSmall(page);
		await cutOff(page);
		await page.goto('/getting-started/', { waitUntil: 'commit' });
		await page.getByRole('button', { name: 'Try again' }).click();
		await settled(page);
		expect(await dbRows(page, `${NEW}-a`)).toEqual([`${OLD}-a row`]);
		expect(await dbRows(page, `${OLD}-a`)).toBeNull();
	});

	test('after a reload cut a move off, Continue drops the half-made copies and keeps every old byte', async ({ profile }) => {
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await seedSmall(page);
		await cutOff(page);
		await page.goto('/getting-started/', { waitUntil: 'commit' });
		await page.getByRole('button', { name: 'Continue without them' }).click();
		await expect(page.locator('main')).toBeVisible();
		expect(await page.evaluate((k) => localStorage.getItem(k), MOVED_KEY)).toBe('1');
		// No half copy is left for the app to open as if it were whole; the old databases are untouched.
		expect(await dbRows(page, `${NEW}-a`)).toBeNull();
		expect(await dbRows(page, `${NEW}-b`)).toBeNull();
		expect(await dbRows(page, `${OLD}-a`)).toEqual([`${OLD}-a row`]);
		expect(await page.evaluate((n) => caches.has(n), `${NEW}-v1-pages`)).toBe(false);
	});

	test('where the page has no createWritable (Safari before 26), files move through a worker, bytes unchanged', async ({ profile }) => {
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await seedSmall(page);
		// From the next page on, the page has no createWritable; a worker's sync access handle is what is left.
		await page.addInitScript(() => {
			// biome-ignore lint/suspicious/noExplicitAny: removing a method the DOM types declare.
			delete (FileSystemFileHandle.prototype as any).createWritable;
		});
		await page.goto('/getting-started/');
		await settled(page);
		expect(await page.evaluate(() => typeof (FileSystemFileHandle.prototype as { createWritable?: unknown }).createWritable)).toBe('undefined');
		const read = (dir: string) =>
			page.evaluate(async (d) => {
				try {
					return await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle(d)).getFileHandle('f.txt')).getFile().then((f) => f.text());
				} catch {
					return null;
				}
			}, dir);
		expect(await read(`${NEW}-x`)).toBe('old file bytes');
		expect(await read(`${OLD}-x`)).toBeNull();
	});

	test("Continue in a second, stale tab deletes nothing saved after the first tab's Continue", async ({ profile }) => {
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await seedSmall(page);
		const holder = await profile.newPage();
		await lockFile(holder, `${NEW}-x`, 'f.txt');
		await page.goto('/getting-started/', { waitUntil: 'commit' });
		const stale = await profile.newPage();
		await stale.goto('/getting-started/', { waitUntil: 'commit' });
		await expect(stale.getByRole('button', { name: 'Continue without them' })).toBeVisible();
		await page.getByRole('button', { name: 'Continue without them' }).click();
		await expect(page.locator('main')).toBeVisible();
		// The app saves under the new name after the first Continue.
		await page.evaluate(async (n) => {
			const db = await new Promise<IDBDatabase>((res, rej) => {
				const r = indexedDB.open(n, 1);
				r.onupgradeneeded = () => r.result.createObjectStore('rows', { autoIncrement: true });
				r.onsuccess = () => res(r.result);
				r.onerror = () => rej(r.error);
			});
			const t = db.transaction('rows', 'readwrite');
			t.objectStore('rows').put('saved after Continue');
			await new Promise((res) => {
				t.oncomplete = res;
			});
			db.close();
		}, `${NEW}-a`);
		await stale.getByRole('button', { name: 'Continue without them' }).click();
		await expect(stale.locator('main')).toBeVisible();
		expect(await dbRows(page, `${NEW}-a`)).toEqual(['saved after Continue']);
		await holder.close();
	});

	test('a file-copy worker the browser kills ends in the notice, not a page stuck on Moving', async ({ profile }) => {
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await seedSmall(page);
		await page.addInitScript(() => {
			// biome-ignore lint/suspicious/noExplicitAny: removing a method the DOM types declare.
			delete (FileSystemFileHandle.prototype as any).createWritable;
			// A worker that dies on its first message, as a killed one does: only an `error` event says so.
			window.Worker = class extends EventTarget {
				postMessage() {
					setTimeout(() => this.dispatchEvent(new Event('error')), 0);
				}
				terminate() {}
			} as unknown as typeof Worker;
		});
		await page.goto('/getting-started/', { waitUntil: 'commit' });
		await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 15_000 });
		// Nothing was lost: the old file is still there, and the move is not marked done.
		expect(await page.evaluate((k) => localStorage.getItem(k), MOVED_KEY)).toBeNull();
		expect(await page.evaluate(async (d) => (await (await (await navigator.storage.getDirectory()).getDirectoryHandle(d)).getFileHandle('f.txt')).getFile().then((f) => f.text()), `${OLD}-x`)).toBe('old file bytes');
	});

	test('decks in the vault get the new version key through their own history, an open editor shows it, and an old Library file opens again', async ({ profile }) => {
		const page = await profile.newPage();
		await openVaultStudio(page);
		const a = await oldKeyDeck(page, 'Default version', 'lfm: 1.0');
		const b = await oldKeyDeck(page, 'Pinned version', 'lfm: 2.0');
		// The first start already ran the pass (it found nothing): these decks came after it, as a Drive pull's would.
		expect(await page.evaluate((k) => localStorage.getItem(k), RENAME_PASS_KEY)).toBe('1');
		await reverseMove(page);
		// A project file the Library kept before the rename, in the Library's database under its old name.
		await page.evaluate(
			async ({ db, name, bytes }) => {
				const d = await new Promise<IDBDatabase>((res, rej) => {
					const r = indexedDB.open(db, 3);
					r.onupgradeneeded = () => {
						if (!r.result.objectStoreNames.contains('assets')) r.result.createObjectStore('assets', { keyPath: 'id' }).createIndex('kind', 'kind', { unique: false });
						if (!r.result.objectStoreNames.contains('assetHistory')) r.result.createObjectStore('assetHistory', { keyPath: 'id' }).createIndex('assetId', 'assetId', { unique: false });
					};
					r.onsuccess = () => res(r.result);
					r.onerror = () => rej(r.error);
				});
				const deck = new Blob([new Uint8Array(bytes)], { type: 'application/zip' });
				const t = d.transaction('assets', 'readwrite');
				t.objectStore('assets').put({ id: 'r_old', kind: 'refdoc', name, docKind: 'text', text: 'Q3 board update', bytes: deck.size, addedAt: 5, deck });
				await new Promise((res, rej) => {
					t.oncomplete = res;
					t.onerror = () => rej(t.error);
				});
				d.close();
			},
			{ db: `${OLD}-workbench`, name: `q3.${OLD}`, bytes: await oldProjectBytes() },
		);
		const want = { a: fixVersionKey(a.text, VERSION_KEY), b: fixVersionKey(b.text, VERSION_KEY) };
		// The move writes the key the engine reads (VERSION_KEY, from lib/core/deck-settings.js): once it reads `ffm:`, the
		// default line goes and another major is renamed; while it still reads `lfm:`, every deck is left as it is.
		if (VERSION_KEY) {
			expect(want.a).not.toMatch(/^lfm:/m);
			expect(want.b).toMatch(new RegExp(`^${VERSION_KEY}: 2\\.0$`, 'm'));
		} else expect(want).toEqual({ a: a.text, b: b.text });

		await page.goto('/studio/');
		await waitForStudioPaint(page);
		// Each vault deck's file is its fixed text, saved by the deck engine (a new hash in the vault's index).
		await expect.poll(() => storedDecks(page), { timeout: 30_000 }).toMatchObject({ [`Decks/${a.id}.md`]: sha(want.a), [`Decks/${b.id}.md`]: sha(want.b) });
		// The open deck's editor took the change as another tab's would: it shows the fixed text, with nothing typed.
		await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toBe(want.b);
		await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), RENAME_PASS_KEY)).toBe('1');

		// The Library converts its old file when it opens: the new name, and a manifest and deck the reader accepts.
		const docked = page.getByRole('button', { name: 'Open Library' });
		await ((await docked.count()) ? docked : page.getByRole('button', { name: 'Library', exact: true })).click();
		const row = () =>
			page.evaluate(
				(db) =>
					new Promise<{ name: string; bytes: number[] } | null>((res) => {
						const r = indexedDB.open(db);
						r.onsuccess = () => {
							const g = r.result.transaction('assets').objectStore('assets').get('r_old');
							g.onsuccess = async () => {
								const v = g.result;
								r.result.close();
								res(v ? { name: v.name, bytes: [...new Uint8Array(await (v.deck as Blob).arrayBuffer())] } : null);
							};
						};
					}),
				`${NEW}-workbench`,
			);
		await expect.poll(async () => (await row())?.name, { timeout: 30_000 }).toBe(`q3.${NEW}`);
		const zip = await JSZip.loadAsync(new Uint8Array((await row())?.bytes ?? []));
		expect(JSON.parse(await zip.file('manifest.json')!.async('string'))).toMatchObject({ format: NEW, engine: NEW, title: 'Q3 board update' });
		expect(await zip.file('deck.md')!.async('string')).toBe(fixVersionKey('---\nlfm: 1.0\n---\n# Q3 board update\n', VERSION_KEY));
	});

	test('decks kept in localStorage get the new version key in the head move, before the app runs', async ({ profile }) => {
		const page = await profile.newPage();
		// The shipped fixture's default for a spec: decks in localStorage (`feybon-deck-storage: local`).
		await gotoStudio(page);
		await showEditor(page);
		const a = await oldKeyDeck(page, 'Default version', 'lfm: 1.0');
		const b = await oldKeyDeck(page, 'Pinned version', 'lfm: 2.0');
		const src = (id: string) => page.evaluate((k) => localStorage.getItem(k), `${NEW}-studio-src-${id}`);
		expect(JSON.parse((await src(a.id)) ?? 'null')).toBe(a.text);
		await reverseMove(page);
		// The head move runs on any page: the deck keys are fixed before a Studio is ever loaded.
		await page.goto('/getting-started/');
		await settled(page);
		expect(JSON.parse((await src(a.id)) ?? 'null')).toBe(fixVersionKey(a.text, VERSION_KEY));
		expect(JSON.parse((await src(b.id)) ?? 'null')).toBe(fixVersionKey(b.text, VERSION_KEY));
		await page.goto('/studio/');
		await waitForStudioPaint(page);
		await expect.poll(() => deckEditorText(page)).toBe(fixVersionKey(b.text, VERSION_KEY));
	});
};

test.describe('the one-time move of saved data to the new names', suite('desktop'));
test.describe('the one-time move of saved data to the new names, on WebKit @webkit-tablet', suite('webkit-tablet'));
