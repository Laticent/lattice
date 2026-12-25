import { expect } from '@playwright/test';
import { ATTEMPTS_KEY, moveSavedData, NEW_NAME, OLD_NAME } from '../src/lib/storage-move.js';
import { waitForStudioPaint } from './studio-fixture';
import { newDeck, openVaultStudio, storedDecks, test } from './vault-profile';

// The one-time move of the owner's saved data to the new names (#4223, question 7; plan §5, "S2 saved data").
// The test seeds data under the old names in every store the Studio keeps (localStorage, sessionStorage,
// IndexedDB with the vault's real schema, Cache Storage, and the OPFS vault folder with deck files), opens a
// page, and finds every byte under the new name with no old name left; then it boots the Studio on the result.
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

/** Extras the seed adds beside the Studio's own data: a key in another case, a tab's key, a cache, an OPFS file. */
const EXTRA = {
	local: { '{N}Mixed-key': 'a key spelled with a capital' },
	session: { '{n}-studio-tab-deck': 'd1' },
	cache: { name: '{n}-v1-pages', url: '/studio/cached.txt', text: 'cached page bytes' },
	opfs: { dir: '{n}-extra', file: 'note.md', text: '# A deck file\n\nits bytes' },
};

type Dump = {
	local: Record<string, string>;
	session: Record<string, string>;
	dbs: Record<string, Record<string, [unknown, unknown][]>>;
	caches: Record<string, Record<string, string>>;
	opfs: Record<string, string>;
};

/** Every store, read back in full: names and bytes (blobs as text). */
async function dump(page: import('@playwright/test').Page): Promise<Dump> {
	return page.evaluate(async () => {
		const out: Dump = { local: {}, session: {}, dbs: {}, caches: {}, opfs: {} };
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
			for (const s of Array.from(db.objectStoreNames)) {
				const t = db.transaction(s).objectStore(s);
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
			db.close();
		}
		for (const name of await caches.keys()) {
			const c = await caches.open(name);
			out.caches[name] = {};
			for (const r of await c.keys()) out.caches[name][new URL(r.url).pathname] = await ((await c.match(r)) as Response).text();
		}
		const walk = async (dir: FileSystemDirectoryHandle, at: string) => {
			// @ts-expect-error: entries() is not in every lib.dom yet
			for await (const [name, h] of dir.entries()) {
				if (h.kind === 'directory') await walk(h, `${at}${name}/`);
				else out.opfs[`${at}${name}`] = await (await h.getFile()).text();
			}
		};
		await walk(await navigator.storage.getDirectory(), '');
		return out;
	});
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
		await page.evaluate(`(${moveSavedData})(window, ${JSON.stringify({ oldName: NEW, newName: OLD, attemptsKey: ATTEMPTS_KEY, maxAttempts: 1, reload: false })})`);
		await page.evaluate(
			async ({ OLD, Old, extra }) => {
				const n = (s: string) => s.replace('{n}', OLD).replace('{N}', Old);
				for (const [k, v] of Object.entries(extra.local)) localStorage.setItem(n(k), v);
				for (const [k, v] of Object.entries(extra.session)) sessionStorage.setItem(n(k), v);
				await (await caches.open(n(extra.cache.name))).put(extra.cache.url, new Response(extra.cache.text));
				const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(n(extra.opfs.dir), { create: true });
				const w = await (await dir.getFileHandle(extra.opfs.file, { create: true })).createWritable();
				await w.write(extra.opfs.text);
				await w.close();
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

		// Open a page. The move stops the first load, moves and reloads; its marker goes when it is done. A docs page,
		// so that what is read back is what the move wrote (the Studio rewrites some of its own keys as it boots).
		await page.goto('/getting-started/');
		await expect.poll(() => page.evaluate((k) => document.readyState === 'complete' && localStorage.getItem(k) === null, ATTEMPTS_KEY).catch(() => false), { timeout: 30_000 }).toBe(true);
		const after = await dump(page);
		// Every byte under the new name.
		const swap = (s: string) => s.replace(OLD, NEW).replace(Old, New);
		const moved = (from: Record<string, string>, to: Record<string, string>) => {
			for (const [k, v] of Object.entries(from)) if (old.test(k)) expect(to[swap(k)], `${swap(k)}`).toBe(v);
		};
		moved(before.local, after.local);
		moved(before.session, after.session);
		moved(before.opfs, after.opfs);
		for (const [name, stores] of Object.entries(before.dbs)) {
			if (!old.test(name)) continue;
			for (const [store, rows] of Object.entries(stores)) {
				// The app may add its own rows once it boots; every seeded row must be there, unchanged.
				for (const row of rows) expect(after.dbs[swap(name)]?.[store], `${swap(name)}/${store}`).toContainEqual(row);
			}
		}
		for (const [name, entries] of Object.entries(before.caches)) if (old.test(name)) expect(after.caches[swap(name)]).toEqual(entries);
		// And no old name anywhere: not a key, a database, a cache or a file.
		const names = [...Object.keys(after.local), ...Object.keys(after.session), ...Object.keys(after.dbs), ...Object.keys(after.caches), ...Object.keys(after.opfs)];
		expect(names.filter((k) => old.test(k))).toEqual([]);

		// Then boot the Studio on the moved data: it brings no old name back, and it reads the same decks.
		await page.goto('/studio/');
		await waitForStudioPaint(page);
		await expect.poll(() => storedDecks(page)).toMatchObject(decks);
		const studio = await dump(page);
		expect([...Object.keys(studio.local), ...Object.keys(studio.dbs), ...Object.keys(studio.caches), ...Object.keys(studio.opfs)].filter((k) => old.test(k))).toEqual([]);
		// The Studio compacts its own journal as it boots, so rows may change; each deck's file must still be there.
		for (const sha of Object.values(decks)) expect(studio.opfs[`${NEW}-vault/blobs/${sha.slice(0, 2)}/${sha}`], sha).toBeDefined();
	});
});
