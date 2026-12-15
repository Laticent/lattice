// @vitest-environment node
/**
 * The vault's Trash (owner, 2026-12-14: "7 days"): a remove keeps the file's bytes for the grace period, `restore` brings
 * it back, and a purge frees them, oldest first, on schedule or under quota pressure. The contract runs over the memory
 * and IndexedDB backings; then two tabs sweeping under one lock, a full disk, and a seeded reference model (a plain map
 * of live files and a plain map of the Trash) over write, move, remove, restore, purge, the clock and restarts. Every
 * clock is the test's own and every random choice is seeded, with the seed in the test's name (HARD RULE #32).
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { type BlobStore, type IndexStore, type Locks, memoryLocks } from './backing';
import { isQuotaError, openVault, TRASH_GRACE_MS } from './core';
import { idbBlobs } from './idb-blobs';
import { idbIndex } from './idb-index';
import { type MemoryBlobStore, memoryBlobs, memoryIndex } from './memory';
import { sha256 } from './path';
import { mulberry32, text } from './seeded.test-helper';
import type { Change, VaultHandle } from './types';

const enc = (s: string) => new TextEncoder().encode(s);
const DAY = 24 * 60 * 60 * 1000;

/** A clock that moves only when the test moves it, and seeded ids. */
function determinism() {
	let id = 0;
	let t = 1_700_000_000_000;
	return { randomId: () => `id-${++id}`, now: () => t, advance: (ms: number) => void (t += ms), at: () => t };
}

type Store = { blobs: BlobStore; index: IndexStore };
let dbn = 0;
const BACKINGS: { name: string; make: () => Store }[] = [
	{ name: 'memory', make: () => ({ blobs: memoryBlobs(), index: memoryIndex() }) },
	{ name: 'memory blobs + IndexedDB index', make: () => ({ blobs: memoryBlobs(), index: idbIndex(`trash-${++dbn}`, new IDBFactory()) }) },
	{
		name: 'IndexedDB blobs + IndexedDB index',
		make: () => {
			const idb = new IDBFactory();
			return { blobs: idbBlobs(`trash-blobs-${++dbn}`, idb), index: idbIndex(`trash-${++dbn}`, idb) };
		},
	},
];

for (const backing of BACKINGS) {
	describe(`the Trash: ${backing.name}`, () => {
		const open = async (store = backing.make(), clock = determinism(), locks: Locks = memoryLocks()) => ({
			v: await openVault({ ...store, locks, ...clock }),
			store,
			clock,
		});

		it('a remove keeps the bytes for 7 days; restore brings the file back as a new revision, journaled and heard', async () => {
			const { v, store, clock } = await open();
			const first = await v.write('Decks/q3.md', 'Q3\n');
			const t = clock.at();
			await v.remove('Decks/q3.md');
			await v.settled();
			expect(await store.blobs.names()).toEqual([first.sha256]);
			const [tomb] = await v.list('Decks', { tombstones: true });
			expect(tomb).toMatchObject({ path: 'Decks/q3.md', deleted: true, purgeAt: t + TRASH_GRACE_MS, revision: 2 });
			await expect(v.read('Decks/q3.md')).rejects.toMatchObject({ code: 'not-found' });

			const heard: Change[] = [];
			v.watch((c) => heard.push(...c));
			const seqBefore = (await v.journal()).at(-1)?.seq ?? 0;
			clock.advance(TRASH_GRACE_MS - 1);
			const back = await v.restore('Decks/q3.md');
			expect(back).toEqual({ path: 'Decks/q3.md', id: first.id, kind: 'markdown', bytes: 3, sha256: first.sha256, mtime: clock.at(), revision: 3 });
			expect(await text(await v.read('Decks/q3.md'))).toBe('Q3\n');
			expect(await v.journal(seqBefore)).toEqual([{ seq: seqBefore + 1, path: 'Decks/q3.md', id: first.id, op: 'write', baseRevision: 0, sha256: first.sha256 }]);
			expect(heard).toEqual([{ op: 'write', path: 'Decks/q3.md', entry: back, origin: 'local' }]);
			// Live again, it carries no Trash mark, and a later remove starts a fresh 7 days.
			expect((await v.list('Decks'))[0].purgeAt).toBeUndefined();
			await v.remove('Decks/q3.md');
			expect((await v.list('Decks', { tombstones: true }))[0].purgeAt).toBe(clock.at() + TRASH_GRACE_MS);
		});

		it('restore refuses a live path, a path never removed, a moved-away path, an erased one, a purged one and torn bytes', async () => {
			const { v, store, clock } = await open();
			await v.write('a.md', 'a');
			await expect(v.restore('a.md')).rejects.toMatchObject({ code: 'exists' });
			await expect(v.restore('never.md')).rejects.toMatchObject({ code: 'not-found' });
			await v.move('a.md', 'b.md');
			await expect(v.restore('a.md')).rejects.toMatchObject({ code: 'not-found' });
			// A remove that does not trash (a cache eviction) erases at once: nothing to restore, the bytes go.
			await v.write('c.md', 'cache');
			await v.remove('c.md', { trash: false });
			await v.settled();
			await expect(v.restore('c.md')).rejects.toMatchObject({ code: 'not-found' });
			expect(await store.blobs.names()).toEqual([await sha256(enc('a'))]);
			// Purged: the tombstone stays (sync still carries the delete), but holds nothing.
			await v.remove('b.md');
			clock.advance(TRASH_GRACE_MS);
			expect(await v.purge()).toBe(1);
			await expect(v.restore('b.md')).rejects.toMatchObject({ code: 'not-found' });
			expect(await store.blobs.names()).toEqual([]);
			expect(await v.list('', { tombstones: true })).toHaveLength(3);
			// Torn bytes: a restore never brings back a file it cannot read, and the tombstone keeps waiting.
			const e = await v.write('d.md', 'dee');
			await v.remove('d.md');
			await store.blobs.put(e.sha256, enc('torn'));
			await expect(v.restore('d.md')).rejects.toMatchObject({ code: 'damaged' });
			expect((await v.list('', { tombstones: true })).find((x) => x.path === 'd.md')?.purgeAt).toBeDefined();
		});

		it('purges only what is due, oldest first, and never bytes a live file or another tombstone still holds', async () => {
			const { v, store, clock } = await open();
			await v.write('old.md', 'shared');
			await v.write('keep.md', 'shared');
			await v.write('mid.md', 'mid');
			await v.remove('old.md');
			clock.advance(DAY);
			await v.remove('mid.md');
			clock.advance(TRASH_GRACE_MS - DAY - 1);
			expect(await v.purge()).toBe(0);
			clock.advance(1);
			// old.md is due; its bytes stay because keep.md names them.
			expect(await v.purge()).toBe(1);
			expect((await store.blobs.names()).sort()).toEqual([await sha256(enc('mid')), await sha256(enc('shared'))].sort());
			await expect(v.restore('old.md')).rejects.toMatchObject({ code: 'not-found' });
			await v.restore('mid.md');
			// Two tombstones over one blob: the blob goes only with the second.
			await v.write('x.md', 'twin');
			await v.write('y.md', 'twin');
			await v.remove('x.md');
			clock.advance(DAY);
			await v.remove('y.md');
			clock.advance(TRASH_GRACE_MS - DAY);
			expect(await v.purge()).toBe(1);
			expect(await store.blobs.names()).toContain(await sha256(enc('twin')));
			expect(await text(await v.restore('y.md').then(() => v.read('y.md')))).toBe('twin');
			// `before: Infinity` empties the Trash whatever its dates.
			await v.remove('y.md');
			await v.remove('mid.md');
			expect(await v.purge({ before: Number.POSITIVE_INFINITY })).toBe(2);
			await v.settled();
			expect(await store.blobs.names()).toEqual([await sha256(enc('shared'))]);
		});

		it('readDeleted shows what a Trash tombstone holds; it refuses a live path, a purged one and a move', async () => {
			const { v } = await open();
			await v.write('Decks/gone.md', '# Q3 review\n');
			await v.remove('Decks/gone.md');
			expect(await text(await v.readDeleted('Decks/gone.md'))).toBe('# Q3 review\n');
			await v.write('live.md', 'live');
			await expect(v.readDeleted('live.md')).rejects.toMatchObject({ code: 'not-found' });
			await v.move('live.md', 'moved.md');
			await expect(v.readDeleted('live.md')).rejects.toMatchObject({ code: 'not-found' });
			await v.purge({ before: Number.POSITIVE_INFINITY });
			await expect(v.readDeleted('Decks/gone.md')).rejects.toMatchObject({ code: 'not-found' });
		});

		it('purge by paths frees exactly the named Trash tombstones, whatever their date, and nothing live', async () => {
			const { v, store } = await open();
			await v.write('a.md', 'a');
			await v.write('b.md', 'b');
			await v.write('keep.md', 'keep');
			await v.remove('a.md');
			await v.remove('b.md');
			// Not due for 7 days, a live path, a path never written: only a.md goes.
			expect(await v.purge({ paths: ['a.md', 'keep.md', 'never.md'] })).toBe(1);
			await v.settled();
			expect((await store.blobs.names()).sort()).toEqual([await sha256(enc('b')), await sha256(enc('keep'))].sort());
			await expect(v.restore('a.md')).rejects.toMatchObject({ code: 'not-found' });
			expect(await text(await v.restore('b.md').then(() => v.read('b.md')))).toBe('b');
			expect(await text(await v.read('keep.md'))).toBe('keep');
		});

		it('a write or a move onto a deleted path ends its grace and frees the bytes it held', async () => {
			const { v, store } = await open();
			await v.write('a.md', 'old a');
			await v.remove('a.md');
			await v.write('a.md', 'new a');
			await v.settled();
			expect(await store.blobs.names()).toEqual([await sha256(enc('new a'))]);
			await v.write('b.md', 'old b');
			await v.remove('b.md');
			await v.write('c.md', 'c');
			await v.move('c.md', 'b.md');
			await v.settled();
			expect((await store.blobs.names()).sort()).toEqual([await sha256(enc('c')), await sha256(enc('new a'))].sort());
			await expect(v.restore('c.md')).rejects.toMatchObject({ code: 'not-found' });
		});

		it("the startup scan's orphan sweep keeps the Trash's bytes, and the open purges what came due while closed", async () => {
			const store = backing.make();
			const clock = determinism();
			const { v } = await open(store, clock);
			await v.write('a.md', 'a');
			await v.write('b.md', 'b');
			await v.remove('a.md');
			clock.advance(DAY);
			await v.remove('b.md');
			await v.settled();
			clock.advance(TRASH_GRACE_MS - DAY);
			const again = await openVault({ ...store, locks: memoryLocks(), ...clock });
			expect(again.recovery.orphans).toBe(0);
			// a.md came due while closed and went at the open; b.md has a day left and restores.
			expect(await store.blobs.names()).toEqual([await sha256(enc('b'))]);
			expect(await text(await again.restore('b.md').then(() => again.read('b.md')))).toBe('b');
			await expect(again.restore('a.md')).rejects.toMatchObject({ code: 'not-found' });
		});

		it("under scan: 'later' the Trash sweep waits for the later scan; purgeEveryMs sweeps while open", async () => {
			const store = backing.make();
			const clock = determinism();
			const { v } = await open(store, clock);
			await v.write('a.md', 'a');
			await v.remove('a.md');
			await v.settled();
			clock.advance(TRASH_GRACE_MS);
			const later = await openVault({ ...store, locks: memoryLocks(), ...clock, scan: 'later' });
			expect(await store.blobs.names()).toHaveLength(1);
			await later.recover();
			expect(await later.purge()).toBe(1);

			const swept = await openVault({ ...store, locks: memoryLocks(), ...clock, purgeEveryMs: 5 });
			await swept.write('b.md', 'b');
			await swept.remove('b.md');
			clock.advance(TRASH_GRACE_MS);
			// The signal is the blob leaving storage, not a count of ticks (HARD RULE #32).
			await vi.waitFor(async () => expect(await store.blobs.names()).toEqual([]), { timeout: 5_000, interval: 5 });
			swept.close();
			// Closed, it sweeps no more: its timer is gone (a pending interval would keep a Node process alive).
		});

	});
}

/** Two tabs: two vaults over one memory blob store and one IndexedDB index, under one lock and one clock. */
async function twoTabs(name: string, blobs: BlobStore = memoryBlobs()) {
	const index = idbIndex(`trash-${name}-${++dbn}`, new IDBFactory());
	const locks = memoryLocks();
	const clock = determinism();
	const a = await openVault({ blobs, index, locks, ...clock });
	const b = await openVault({ blobs, index, locks, ...clock });
	return { blobs, clock, a, b };
}

describe('the Trash across tabs: two vaults, one store, one lock', () => {
	for (const seed of [3, 11, 2026]) {
		it(`two tabs sweeping, restoring and rewriting at once never free bytes a file holds, and purge each tombstone once (seed ${seed})`, async () => {
			const rnd = mulberry32(seed);
			const { blobs, clock, a, b } = await twoTabs(`tabs-${seed}`);
			const N = 40;
			for (let i = 0; i < N; i++) await a.write(`f${i}.md`, `body ${i % 7}`);
			for (let i = 0; i < N; i++) {
				await (rnd() < 0.5 ? a : b).remove(`f${i}.md`);
				clock.advance(1);
			}
			clock.advance(TRASH_GRACE_MS);
			// While both sweep: tab b restores some (it may lose the race to a purge), and writes bytes some tombstone holds.
			const restoring = [...Array(N).keys()].filter(() => rnd() < 0.3);
			const results = await Promise.all([
				a.purge(),
				b.purge(),
				...restoring.map((i) => b.restore(`f${i}.md`).then(
					() => 'restored' as const,
					(err) => (err.code === 'not-found' ? ('purged' as const) : Promise.reject(err)),
				)),
				b.write('fresh.md', 'body 3'),
			]);
			const pa = results[0] as number;
			const pb = results[1] as number;
			const restored = restoring.filter((_, k) => results[2 + k] === 'restored');
			await a.settled();
			await b.settled();
			expect(pa + pb, 'each tombstone purged by exactly one tab').toBe(N - restored.length);
			const live = await a.list('', { recursive: true });
			expect(live.map((e) => e.path).sort()).toEqual(['fresh.md', ...restored.map((i) => `f${i}.md`)].sort());
			for (const e of live) expect(await text(await b.read(e.path)), e.path).toBe(e.path === 'fresh.md' ? 'body 3' : `body ${Number(e.path.slice(1, -3)) % 7}`);
			expect(new Set(await blobs.names()), 'no orphan, nothing a live file needs missing').toEqual(new Set(live.map((e) => e.sha256)));
		});
	}
});

describe('the IndexedDB index: no version change', () => {
	it('a vault made before the Trash opens as it is, stays at database version 1, and trashes from then on', async () => {
		const idb = new IDBFactory();
		const name = `trash-v1-${++dbn}`;
		// Version 1 exactly as slice 1 made it, holding one live file. A version bump would fail every tab still open on
		// the release before (VersionError) and could never be undone, so the Trash needs none.
		const blobs = memoryBlobs();
		const body = enc('from v1');
		const sha = await sha256(body);
		await blobs.put(sha, body);
		await new Promise<void>((resolve, reject) => {
			const open = idb.open(name, 1);
			open.onupgradeneeded = () => {
				const d = open.result;
				d.createObjectStore('entries', { keyPath: 'path' }).createIndex('sha256', 'sha256', { unique: false });
				d.createObjectStore('journal', { keyPath: 'seq', autoIncrement: true });
				d.createObjectStore('meta');
				const tx = open.transaction as IDBTransaction;
				tx.objectStore('entries').put({ path: 'old.md', id: 'v1-id', kind: 'markdown', bytes: body.byteLength, sha256: sha, mtime: 1, revision: 1 });
				tx.objectStore('journal').add({ path: 'old.md', id: 'v1-id', op: 'write', baseRevision: 0, sha256: sha });
			};
			open.onsuccess = () => {
				open.result.close();
				resolve();
			};
			open.onerror = () => reject(open.error);
		});
		const clock = determinism();
		const v = await openVault({ blobs, index: idbIndex(name, idb), locks: memoryLocks(), ...clock });
		expect(v.recovery).toMatchObject({ verified: 1, damaged: [] });
		await v.remove('old.md');
		expect(await blobs.names()).toEqual([sha]);
		clock.advance(TRASH_GRACE_MS);
		expect(await v.purge()).toBe(1);
		expect(await blobs.names()).toEqual([]);
		const version = await new Promise<number>((resolve) => {
			const open = idb.open(name);
			open.onsuccess = () => {
				resolve(open.result.version);
				open.result.close();
			};
		});
		expect(version).toBe(1);
	});
});

describe('the Trash across tabs: racing restores', () => {
	it('two tabs restoring one file at once: exactly one brings it back, the other is told it exists', async () => {
		const { a, b } = await twoTabs('race');
		for (let i = 0; i < 20; i++) {
			await a.write('d.md', `round ${i}`);
			await a.remove('d.md');
			const got = await Promise.allSettled([a.restore('d.md'), b.restore('d.md')]);
			expect(got.filter((g) => g.status === 'fulfilled'), `round ${i}`).toHaveLength(1);
			expect((got.find((g) => g.status === 'rejected') as PromiseRejectedResult).reason, `round ${i}`).toMatchObject({ code: 'exists' });
			expect(await text(await b.read('d.md'))).toBe(`round ${i}`);
			expect((await a.journal()).filter((j) => j.op === 'write' && j.baseRevision === 0 && j.path === 'd.md')).toHaveLength(i + 2);
		}
	});

	it('a restore whose file another tab made anew and deleted again while it checked the bytes refuses, and brings back neither', async () => {
		const inner = memoryBlobs();
		let gate: (() => void) | null = null;
		let reached: () => void = () => {};
		const atGate = new Promise<void>((r) => {
			reached = r;
		});
		const gated: BlobStore = {
			...inner,
			async get(sha) {
				if (gate === null && armed === sha) {
					const wait = new Promise<void>((r) => {
						gate = r;
					});
					reached();
					await wait;
				}
				return inner.get(sha);
			},
		};
		let armed: string | null = null;
		const index = memoryIndex();
		const locks = memoryLocks();
		const clock = determinism();
		const a = await openVault({ blobs: gated, index, locks, ...clock });
		const b = await openVault({ blobs: gated, index, locks, ...clock });
		const first = await a.write('d.md', 'first');
		await a.remove('d.md');
		armed = first.sha256;
		// a's restore stops while it hashes 'first'; meanwhile b makes a NEW file there (the same bytes, so no blob sweep
		// queues behind a's shared lock) and deletes it: same sha, a newer tombstone with another id and revision.
		const restoring = a.restore('d.md');
		await atGate;
		const other = await b.write('d.md', 'first');
		await b.remove('d.md');
		(gate as unknown as () => void)();
		await expect(restoring).rejects.toMatchObject({ code: 'not-found' });
		// Nothing came back: the path is still b's tombstone in the Trash, which a fresh restore returns with b's id.
		await expect(a.read('d.md')).rejects.toMatchObject({ code: 'not-found' });
		armed = null;
		expect((await a.restore('d.md')).id).toBe(other.id);
		expect(other.id).not.toBe(first.id);
	});
});

/** A blob store with a capacity: a put that would pass it throws QuotaExceededError, as a browser's storage does. */
function cappedBlobs(capacity: number): MemoryBlobStore & { used(): number } {
	const inner = memoryBlobs();
	const used = () => [...inner.raw.values()].reduce((n, b) => n + b.byteLength, 0);
	return {
		...inner,
		used,
		async put(sha, bytes) {
			const have = inner.raw.get(sha)?.byteLength ?? 0;
			if (used() - have + bytes.byteLength > capacity) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
			await inner.put(sha, bytes);
		},
	};
}
const sized = (n: number, fill: number) => new Uint8Array(n).fill(fill);

describe('the Trash under quota pressure', () => {
	it('names a quota refusal by its DOMException name, and nothing else', () => {
		expect(isQuotaError(new DOMException('x', 'QuotaExceededError'))).toBe(true);
		expect(isQuotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
		expect(isQuotaError(new DOMException('x', 'NotFoundError'))).toBe(false);
		expect(isQuotaError(null)).toBe(false);
	});

	for (const [name, makeIndex] of [
		['memory index', () => memoryIndex()],
		['IndexedDB index', () => idbIndex(`trash-quota-${++dbn}`, new IDBFactory())],
	] as const) {
	it(`a write that storage refuses purges the oldest tombstones first, only as many as it needs, then lands (${name})`, async () => {
		const K = 1024;
		const blobs = cappedBlobs(2048 * K + 100 * K);
		const clock = determinism();
		const v = await openVault({ blobs, index: makeIndex(), locks: memoryLocks(), ...clock });
		for (let i = 0; i < 4; i++) {
			await v.write(`Library/Images/p${i}.png`, sized(512 * K, i + 1));
			await v.remove(`Library/Images/p${i}.png`);
			clock.advance(DAY);
		}
		await v.write('Decks/live.md', 'kept\n');
		// 2 MiB of 2.1 MiB used; a 300 KiB write frees at least ROOM_FLOOR_BYTES (1 MiB), so the two oldest go (p0, then
		// p1) and p2, p3 stay restorable.
		await v.write('Library/Images/new.png', sized(300 * K, 9));
		await v.settled();
		await expect(v.restore('Library/Images/p0.png')).rejects.toMatchObject({ code: 'not-found' });
		await expect(v.restore('Library/Images/p1.png')).rejects.toMatchObject({ code: 'not-found' });
		await v.restore('Library/Images/p3.png');
		expect((await v.read('Library/Images/p3.png')).size).toBe(512 * K);
		expect(await text(await v.read('Decks/live.md'))).toBe('kept\n');
		expect((await v.list('', { recursive: true, tombstones: true })).find((e) => e.path === 'Library/Images/p2.png')?.purgeAt).toBeDefined();
	});
	}

	it('with the Trash empty, the write fails with the storage error and leaves every file as it was', async () => {
		const blobs = cappedBlobs(500);
		const v = await openVault({ blobs, index: memoryIndex(), locks: memoryLocks(), ...determinism() });
		await v.write('a.bin', sized(200, 1));
		await v.write('t.bin', sized(200, 2));
		await v.remove('t.bin');
		const err = await v.write('big.bin', sized(400, 3)).catch((e) => e);
		expect(isQuotaError(err)).toBe(true);
		await v.settled();
		// It still gave back what it could first: the Trash is empty now, and the live file is whole.
		expect(await blobs.names()).toEqual([await sha256(sized(200, 1))]);
		await expect(v.read('big.bin')).rejects.toMatchObject({ code: 'not-found' });
		expect((await v.read('a.bin')).size).toBe(200);
	});

	it('on a disk so full the index refuses even the purge mark, the bytes go first, so the mark and the write land', async () => {
		const blobs = cappedBlobs(500);
		const index = memoryIndex();
		const mark = index.mark.bind(index);
		// The index shares the disk: while the blobs fill it, a record put is refused too.
		const full: IndexStore = { ...index, mark: (recs) => (blobs.used() >= 400 ? Promise.reject(new DOMException('full', 'QuotaExceededError')) : mark(recs)) };
		const v = await openVault({ blobs, index: full, locks: memoryLocks(), ...determinism() });
		await v.write('t.bin', sized(400, 1));
		await v.remove('t.bin');
		await v.write('new.bin', sized(300, 2));
		expect((await v.read('new.bin')).size).toBe(300);
		await expect(v.restore('t.bin')).rejects.toMatchObject({ code: 'not-found' });
	});

	it('an index that refuses a commit for quota gets room the same way (a remove included)', async () => {
		const index = memoryIndex();
		let refuse = 0;
		const apply = index.apply.bind(index);
		const flaky: IndexStore = {
			...index,
			apply: (paths, plan) => {
				if (refuse > 0) {
					refuse--;
					return Promise.reject(new DOMException('The quota has been exceeded.', 'QuotaExceededError'));
				}
				return apply(paths, plan);
			},
		};
		const blobs = memoryBlobs();
		const clock = determinism();
		const v = await openVault({ blobs, index: flaky, locks: memoryLocks(), ...clock });
		await v.write('old.md', 'old');
		await v.remove('old.md');
		clock.advance(DAY);
		await v.write('a.md', 'a');
		refuse = 1;
		await v.write('b.md', 'b');
		await expect(v.restore('old.md')).rejects.toMatchObject({ code: 'not-found' });
		await v.write('c.md', 'c');
		await v.remove('c.md');
		refuse = 1;
		// A remove refused once: c.md's tombstone gives its room back, and the remove lands in the Trash.
		await v.remove('a.md');
		await expect(v.restore('c.md')).rejects.toMatchObject({ code: 'not-found' });
		expect((await v.list('', { tombstones: true })).find((e) => e.path === 'a.md')?.purgeAt).toBeDefined();
		// With the Trash empty there is nothing to give back: the refusal reaches the caller and the file stays.
		await v.restore('a.md');
		await v.purge({ before: Number.POSITIVE_INFINITY });
		refuse = 1;
		await expect(v.remove('a.md')).rejects.toSatisfy(isQuotaError);
		expect(await text(await v.read('a.md'))).toBe('a');
	});
});

/**
 * THE REFERENCE MODEL. `live` maps a path to its body and id; `trash` maps a path to the body, id and purgeAt of its
 * tombstone. Each step does one thing to the vault and the same thing to the model, then checks every listed file's
 * bytes, every tombstone's Trash mark, and that storage holds exactly the bytes of live files and the Trash.
 */
describe('the Trash: a seeded reference model', () => {
	const backings: { name: string; index: () => IndexStore }[] = [
		{ name: 'memory index', index: () => memoryIndex() },
		{ name: 'IndexedDB index', index: () => idbIndex(`trash-model-${++dbn}`, new IDBFactory()) },
	];
	for (const b of backings) {
		for (const seed of [1, 7, 42, 2026]) {
			it(`random write / move / remove / restore / purge / clock / restart match the model, ${b.name} (seed ${seed})`, async () => {
				const rnd = mulberry32(seed);
				const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
				const names = ['a.md', 'b.md', 'Decks/c.md', 'Library/Images/d.png', 'Library/Images/e.png'];
				const live = new Map<string, { body: string; id: string }>();
				const trash = new Map<string, { body: string; id: string; purgeAt: number }>();
				const blobs = memoryBlobs();
				const index = b.index();
				const clock = determinism();
				const opener = () => openVault({ blobs, index, locks: memoryLocks(), ...clock });
				let v: VaultHandle = await opener();
				const due = () => {
					for (const [p, t] of trash) if (t.purgeAt <= clock.at()) trash.delete(p);
				};
				for (let step = 0; step < 160; step++) {
					const r = rnd();
					const p = pick(names);
					const ctx = `seed ${seed} step ${step}`;
					if (r < 0.35) {
						const body = `v${Math.floor(rnd() * 4)}`;
						const e = await v.write(p, body);
						live.set(p, { body, id: live.get(p)?.id ?? e.id });
						trash.delete(p);
					} else if (r < 0.45) {
						const q = pick(names);
						if (live.has(p) && p !== q && !live.has(q)) {
							await v.move(p, q);
							live.set(q, live.get(p) as { body: string; id: string });
							live.delete(p);
							trash.delete(q);
						} else await expect(v.move(p, q), ctx).rejects.toMatchObject({ code: expect.any(String) });
					} else if (r < 0.6) {
						const keep = rnd() < 0.8;
						if (live.has(p)) {
							await v.remove(p, { trash: keep });
							const f = live.get(p) as { body: string; id: string };
							live.delete(p);
							if (keep) trash.set(p, { ...f, purgeAt: clock.at() + TRASH_GRACE_MS });
						} else await expect(v.remove(p), ctx).rejects.toMatchObject({ code: 'not-found' });
					} else if (r < 0.75) {
						if (live.has(p)) await expect(v.restore(p), ctx).rejects.toMatchObject({ code: 'exists' });
						else if (!trash.has(p)) await expect(v.restore(p), ctx).rejects.toMatchObject({ code: 'not-found' });
						else {
							const e = await v.restore(p);
							const t = trash.get(p) as { body: string; id: string };
							expect(e.id, `${ctx}: restore keeps the id`).toBe(t.id);
							live.set(p, { body: t.body, id: t.id });
							trash.delete(p);
						}
					} else if (r < 0.87) {
						clock.advance(Math.floor(rnd() * 3 * DAY));
					} else if (r < 0.95) {
						const n = await v.purge();
						const before = trash.size;
						due();
						expect(n, `${ctx}: purged count`).toBe(before - trash.size);
					} else {
						await v.settled();
						v = await opener();
						due();
						expect(v.recovery.damaged, ctx).toEqual([]);
					}
					const listed = await v.list('', { recursive: true });
					expect(Object.fromEntries(await Promise.all(listed.map(async (e) => [e.path, { body: await text(await v.read(e.path)), id: e.id }]))), ctx).toEqual(
						Object.fromEntries([...live].sort()),
					);
					const marks = (await v.list('', { recursive: true, tombstones: true })).filter((e) => e.purgeAt !== undefined);
					expect(Object.fromEntries(marks.map((e) => [e.path, e.purgeAt])), ctx).toEqual(Object.fromEntries([...trash].map(([k, t]) => [k, t.purgeAt])));
					await v.settled();
					const want = new Set(await Promise.all([...live.values(), ...trash.values()].map((f) => sha256(enc(f.body)))));
					expect(new Set(await blobs.names()), `${ctx}: storage holds exactly the live files and the Trash`).toEqual(want);
				}
			});
		}
	}
});
