import { expect } from '@playwright/test';
import { MOVED_KEY, moveSavedData, NEW_NAME, OLD_NAME, PENDING_KEY } from '../src/lib/storage-move.js';
import { waitForStudioPaint } from './studio-fixture';
import { newDeck, openVaultStudio, storedDecks, test } from './vault-profile';

// The one-time move of the owner's saved data to the new names (#4223, question 7; plan §5, "S2 saved data").
// The test seeds data under the old names in every store the Studio keeps (localStorage, sessionStorage,
// IndexedDB with the vault's real schema, Cache Storage, and the OPFS vault folder with deck files), opens a
// page, and finds every byte under the new name with no old name left; then it boots the Studio on the result.
// The vault's own records live under a dot folder named for the product (`.<name>/decks/…`); those paths are keys
// and values in its index, so the test also requires every one of them renamed, and the Studio to read the deck
// history it finds there rather than rebuild it.
//
// CHROMIUM ONLY. Playwright's WebKit refuses OPFS in an ephemeral profile (src/lib/vault/idb-blobs.ts), and the
// move's whole point is the vault. The owner's own iPhone and browser stay UNVERIFIED until the owner checks them.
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

/** Every store, read back in full: names and bytes (blobs as text). `skip`: databases listed but not opened. */
async function dump(page: import('@playwright/test').Page, skip: string[] = []): Promise<Dump> {
	return page.evaluate(async (skip) => {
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
			if (skip.includes(name)) {
				out.dbs[name] = {};
				continue;
			}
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
	}, skip);
}

test.describe('the one-time move of saved data to the new names', () => {
	test.skip(({ browserName }) => browserName !== 'chromium', 'OPFS: Playwright WebKit refuses it in an ephemeral profile');

	test('moves every key, database, cache and the OPFS vault, bytes unchanged, and leaves no old name', async ({ profile }, testInfo) => {
		const page = await profile.newPage();
		test.skip(testInfo.project.name !== 'desktop', 'one Chromium project is enough: the move does not depend on the viewport');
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

	test('finds old data with no old key by its scan, replaces a database already under the new name, and moves in batches', async ({ profile }, testInfo) => {
		test.skip(testInfo.project.name !== 'desktop', 'one Chromium project is enough: the move does not depend on the viewport');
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

	test('a move that fails keeps every old byte, takes its copies away, runs no app, and finishes once the other tab lets go', async ({ profile }, testInfo) => {
		test.skip(testInfo.project.name !== 'desktop', 'one Chromium project is enough: the move does not depend on the viewport');
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await page.evaluate(
			async ({ OLD, NEW }) => {
				localStorage.setItem(`${OLD}-studio-settings`, '{"palette":"indaco"}');
				const open = (name: string) =>
					new Promise<IDBDatabase>((res, rej) => {
						const r = indexedDB.open(name, 1);
						r.onupgradeneeded = () => r.result.createObjectStore('rows', { autoIncrement: true });
						r.onsuccess = () => res(r.result);
						r.onerror = () => rej(r.error);
					});
				for (const name of [`${OLD}-a`, `${OLD}-b`, `${NEW}-b`]) {
					const db = await open(name);
					const t = db.transaction('rows', 'readwrite');
					t.objectStore('rows').put(`${name} row`);
					await new Promise((res) => {
						t.oncomplete = res;
					});
					db.close();
				}
				await (await caches.open(`${OLD}-v1-pages`)).put('/cached.txt', new Response('cached'));
			},
			{ OLD, NEW },
		);
		// Another tab holds the new-name database open and never lets go, so replacing it is blocked: the move fails.
		const holder = await profile.newPage();
		await holder.goto('/robots.txt');
		await holder.evaluate(
			(name) =>
				new Promise<void>((res) => {
					const r = indexedDB.open(name);
					r.onsuccess = () => {
						(window as unknown as { held: IDBDatabase }).held = r.result;
						res();
					};
				}),
			`${NEW}-b`,
		);
		const before = await dump(page);

		// A page the move stopped and did not reload never fires `load`: wait for the navigation to commit only.
		await page.goto('/getting-started/', { waitUntil: 'commit' });
		const alert = page.getByRole('alert');
		await expect(alert).toContainText('could not move your saved decks');
		await expect(page.getByRole('button', { name: 'Try again' })).toBeFocused();
		// The new-name database the other tab holds has a delete queued behind that tab, so opening it would wait.
		const failed = await dump(page, [`${NEW}-b`]);
		// Every old byte is where it was; the copy of the database that did copy is gone again; the app never ran.
		for (const name of [`${OLD}-a`, `${OLD}-b`]) expect(failed.dbs[name]).toEqual(before.dbs[name]);
		expect(failed.dbs[`${NEW}-a`]).toBeUndefined();
		expect(failed.caches[`${OLD}-v1-pages`]).toEqual(before.caches[`${OLD}-v1-pages`]);
		expect(failed.caches[`${NEW}-v1-pages`]).toBeUndefined();
		expect(failed.local[`${OLD}-studio-settings`]).toBe('{"palette":"indaco"}');
		expect(await page.evaluate(() => document.querySelector('main'))).toBeNull();

		// The owner tries again while the other tab still holds on: the page says it is moving, and no app runs.
		await page.getByRole('button', { name: 'Try again' }).click();
		await expect(page.getByRole('status')).toContainText('close Feybon in your other tabs');
		expect(await page.evaluate(() => document.querySelector('main'))).toBeNull();
		// The other tab lets go: the waiting move finishes on its own.
		await holder.close();
		await settled(page);
		const after = await dump(page);
		expect(after.dbs[`${NEW}-a`]).toEqual(before.dbs[`${OLD}-a`]);
		expect(after.dbs[`${NEW}-b`]).toEqual(before.dbs[`${OLD}-b`]);
		expect(after.caches[`${NEW}-v1-pages`]).toEqual(before.caches[`${OLD}-v1-pages`]);
		expect(after.local[`${NEW}-studio-settings`]).toBe('{"palette":"indaco"}');
		const names = [...Object.keys(after.local), ...Object.keys(after.dbs), ...Object.keys(after.caches), ...Object.keys(after.opfs)];
		expect(names.filter((k) => new RegExp(OLD, 'i').test(k))).toEqual([]);
	});

	test('Continue without them opens the site, keeps every old byte, and never tries the move again', async ({ profile }, testInfo) => {
		test.skip(testInfo.project.name !== 'desktop', 'one Chromium project is enough: the move does not depend on the viewport');
		const page = await profile.newPage();
		await page.goto('/robots.txt');
		await page.evaluate(
			async ({ OLD, NEW }) => {
				localStorage.setItem(`${OLD}-studio-settings`, '{"palette":"indaco"}');
				for (const name of [`${OLD}-a`, `${NEW}-a`]) {
					await new Promise<void>((res) => {
						const r = indexedDB.open(name, 1);
						r.onupgradeneeded = () => r.result.createObjectStore('rows');
						r.onsuccess = () => {
							r.result.close();
							res();
						};
					});
				}
			},
			{ OLD, NEW },
		);
		const holder = await profile.newPage();
		await holder.goto('/robots.txt');
		await holder.evaluate((name) => new Promise<void>((res) => (indexedDB.open(name).onsuccess = () => res())), `${NEW}-a`);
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
});
