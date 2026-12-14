// @vitest-environment node
/**
 * The vault contract, run over every backing slices 1 and 2 ship, then the crash window, the locks, the line
 * endings and a seeded model test. Node's Blob, File and WebCrypto stand in for the browser's; the
 * browser's real OPFS and worker run in docs/e2e/vault.spec.ts.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { type BlobStore, type IndexStore, memoryLocks } from './backing';
import { BLOB_BACKING_KEY, type BlobWriter, openBrowserVault, opfsBlobs, workerWriter } from './browser';
import { openVault } from './core';
import { fakeOpfs } from './fake-opfs.test-helper';
import { idbBlobs } from './idb-blobs';
import { idbIndex } from './idb-index';
import { memoryBlobs, memoryIndex, openMemoryVault } from './memory';
import { writeBlob } from './opfs-write';
import { normalizePath, sha256 } from './path';
import type { Change, Rec, VaultHandle } from './types';

const text = async (b: Blob) => new TextDecoder().decode(new Uint8Array(await b.arrayBuffer()));

/** mulberry32: a seeded generator, so a failing run reproduces from its printed seed (HARD RULE #32). */
function mulberry32(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Deterministic ids and clock, so records compare exactly. */
function determinism() {
	let id = 0;
	let t = 1_700_000_000_000;
	return { randomId: () => `id-${++id}`, now: () => ++t };
}

type Backing = { name: string; make: () => { blobs: BlobStore; index: IndexStore } };

function inThreadWriter(root: FileSystemDirectoryHandle): BlobWriter {
	return { put: (sha, bytes) => writeBlob(root, sha, bytes), probe: async () => 'sync-access-handle', close() {} };
}

let dbn = 0;
const BACKINGS: Backing[] = [
	{ name: 'memory', make: () => ({ blobs: memoryBlobs(), index: memoryIndex() }) },
	{ name: 'memory blobs + IndexedDB index', make: () => ({ blobs: memoryBlobs(), index: idbIndex(`vault-test-${++dbn}`, new IDBFactory()) }) },
	{
		name: 'IndexedDB blobs + IndexedDB index',
		make: () => {
			const idb = new IDBFactory();
			return { blobs: idbBlobs(`vault-blobs-${++dbn}`, idb), index: idbIndex(`vault-test-${++dbn}`, idb) };
		},
	},
	{
		name: 'OPFS blobs (sync access handle) + IndexedDB index',
		make: () => {
			const fs = fakeOpfs({ sync: true });
			return { blobs: opfsBlobs(async () => fs.root, inThreadWriter(fs.root)), index: idbIndex(`vault-test-${++dbn}`, new IDBFactory()) };
		},
	},
	{
		name: 'OPFS blobs (writable) + IndexedDB index',
		make: () => {
			const fs = fakeOpfs({ sync: false });
			return { blobs: opfsBlobs(async () => fs.root, inThreadWriter(fs.root)), index: idbIndex(`vault-test-${++dbn}`, new IDBFactory()) };
		},
	},
];

for (const backing of BACKINGS) {
	describe(`vault contract: ${backing.name}`, () => {
		const open = async () => openVault({ ...backing.make(), locks: memoryLocks(), ...determinism() });

		it('writes, reads and lists', async () => {
			const v = await open();
			const e = await v.write('Decks/Q3.md', '# Q3\n');
			expect(e).toMatchObject({ path: 'Decks/Q3.md', id: 'id-1', kind: 'markdown', bytes: 5, revision: 1 });
			expect(e.sha256).toBe(await sha256(new TextEncoder().encode('# Q3\n')));
			expect(await text(await v.read('Decks/Q3.md'))).toBe('# Q3\n');
			await v.write('Decks/Q3.assets/logo.png', new Uint8Array([137, 80, 78, 71]));
			await v.write('Library/Fonts/x.woff2', new Uint8Array([1]));
			expect((await v.list('Decks')).map((x) => x.path)).toEqual(['Decks/Q3.md']);
			expect((await v.list('Decks', { recursive: true })).map((x) => x.path)).toEqual(['Decks/Q3.assets/logo.png', 'Decks/Q3.md']);
			expect((await v.list('')).length).toBe(0);
			expect((await v.list('/', { recursive: true })).length).toBe(3);
			// A sibling whose name starts with the directory's is not inside it.
			await v.write('Decks2/a.md', 'x');
			expect((await v.list('Decks', { recursive: true })).length).toBe(2);
		});

		it('keeps the id across rewrites and moves, and counts revisions', async () => {
			const v = await open();
			const a = await v.write('a.md', 'one');
			const b = await v.write('a.md', 'two');
			expect(b.id).toBe(a.id);
			expect(b.revision).toBe(2);
			const unchanged = await v.write('a.md', 'two');
			expect(unchanged.revision).toBe(2);
			const m = await v.move('a.md', 'Decks/b.md');
			expect(m).toMatchObject({ id: a.id, path: 'Decks/b.md', revision: 1 });
			expect(await text(await v.read('Decks/b.md'))).toBe('two');
			await expect(v.read('a.md')).rejects.toMatchObject({ code: 'not-found' });
		});

		it('removes with a tombstone and journals every change', async () => {
			const v = await open();
			await v.write('a.md', 'one');
			await v.write('a.md', 'two');
			await v.move('a.md', 'b.md');
			await v.remove('b.md');
			await expect(v.read('b.md')).rejects.toMatchObject({ code: 'not-found' });
			expect(await v.list('')).toEqual([]);
			const tombs = await v.list('', { tombstones: true });
			expect(tombs.map((t) => [t.path, t.deleted])).toEqual([
				['a.md', true],
				['b.md', true],
			]);
			const j = await v.journal();
			const shaOne = await sha256(new TextEncoder().encode('one'));
			const shaTwo = await sha256(new TextEncoder().encode('two'));
			expect(j.map(({ seq: _s, ...r }) => r)).toEqual([
				{ path: 'a.md', id: 'id-1', op: 'write', baseRevision: 0, sha256: shaOne },
				{ path: 'a.md', id: 'id-1', op: 'write', baseRevision: 1, sha256: shaTwo },
				{ path: 'b.md', from: 'a.md', id: 'id-1', op: 'move', baseRevision: 2, sha256: shaTwo },
				{ path: 'b.md', id: 'id-1', op: 'remove', baseRevision: 1, sha256: null },
			]);
			await v.trimJournal(j[1].seq);
			expect((await v.journal()).map((r) => r.op)).toEqual(['move', 'remove']);
			expect(await v.journal(j[2].seq)).toHaveLength(1);
		});

		it('gives a path written after its remove a new id', async () => {
			const v = await open();
			const a = await v.write('a.md', 'one');
			await v.remove('a.md');
			const b = await v.write('a.md', 'one');
			expect(b.id).not.toBe(a.id);
			expect(b.revision).toBe(3);
			// The journal says what the change replaced: no live file, so 0, though the revision kept counting.
			expect((await v.journal()).map((j) => [j.op, j.baseRevision])).toEqual([
				['write', 0],
				['remove', 1],
				['write', 0],
			]);
		});

		it('a refused write frees the blob it stored', async () => {
			const { blobs, index } = backing.make();
			const v = await openVault({ blobs, index, locks: memoryLocks(), ...determinism() });
			await v.write('a.bin', new Uint8Array([1]));
			await expect(v.write('a.bin', new Uint8Array([2]), { baseRevision: 0 })).rejects.toMatchObject({ code: 'conflict' });
			await v.settled();
			expect(await blobs.names()).toEqual([await sha256(new Uint8Array([1]))]);
		});

		it('two writes of the same new bytes at once store one blob and both land', async () => {
			const { blobs, index } = backing.make();
			const v = await openVault({ blobs, index, locks: memoryLocks(), ...determinism() });
			const same = new Uint8Array([9, 9, 9]);
			const [a, b] = await Promise.all([v.write('a.bin', same), v.write('b.bin', same)]);
			expect(a.sha256).toBe(b.sha256);
			await v.remove('a.bin');
			await v.settled();
			expect(await blobs.names()).toEqual([a.sha256]);
			expect([...new Uint8Array(await (await v.read('b.bin')).arrayBuffer())]).toEqual([9, 9, 9]);
		});

		it('refuses a stale baseRevision, a move onto a file, and bad paths', async () => {
			const v = await open();
			await v.write('a.md', 'one');
			await expect(v.write('a.md', 'x', { baseRevision: 0 })).rejects.toMatchObject({ code: 'conflict' });
			await expect(v.write('n.md', 'x', { baseRevision: 1 })).rejects.toMatchObject({ code: 'conflict' });
			expect((await v.write('a.md', 'two', { baseRevision: 1 })).revision).toBe(2);
			expect((await v.write('n.md', 'x', { baseRevision: 0 })).revision).toBe(1);
			await expect(v.move('a.md', 'n.md')).rejects.toMatchObject({ code: 'exists' });
			await expect(v.move('zz.md', 'q.md')).rejects.toMatchObject({ code: 'not-found' });
			await expect(v.remove('zz.md')).rejects.toMatchObject({ code: 'not-found' });
			for (const bad of ['', '/', 'a/../b', './a', 'a//b', 'a\\b', 'a\u0000b', 'a:b.md', 'Decks/what?.md', 'NUL.md', 'com1', 'dir./a.md', 'a.md ']) {
				await expect(v.write(bad, 'x')).rejects.toMatchObject({ code: 'invalid-path' });
			}
			expect((await v.journal()).length).toBe(3);
		});

		it('frees a blob once no path names it, and shares one blob between two paths', async () => {
			const { blobs, index } = backing.make();
			const v = await openVault({ blobs, index, locks: memoryLocks(), ...determinism() });
			await v.write('a.bin', new Uint8Array([1, 2, 3]));
			await v.write('b.bin', new Uint8Array([1, 2, 3]));
			expect(await blobs.names()).toHaveLength(1);
			await v.remove('a.bin', { trash: false });
			await v.settled();
			expect(await blobs.names()).toHaveLength(1);
			await v.write('b.bin', new Uint8Array([4]));
			await v.settled();
			expect(await blobs.names()).toEqual([await sha256(new Uint8Array([4]))]);
			// A remove that trashes keeps its bytes until the Trash is purged (trash.test.ts).
			await v.remove('b.bin');
			await v.settled();
			expect(await blobs.names()).toEqual([await sha256(new Uint8Array([4]))]);
			await v.purge({ before: Number.POSITIVE_INFINITY });
			expect(await blobs.names()).toEqual([]);
		});

		it('normalizes text at the boundary and stores other bytes as given', async () => {
			const v = await open();
			await v.write('a.md', '﻿---\r\ntheme: cuoio\r\n---\r# x\r\n');
			expect(await text(await v.read('a.md'))).toBe('---\ntheme: cuoio\n---\n# x\n');
			const bomCrlf = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a, 0x62]);
			await v.write('b.md', bomCrlf);
			expect([...new Uint8Array(await (await v.read('b.md')).arrayBuffer())]).toEqual([0x61, 0x0a, 0x62]);
			await v.write('c.png', bomCrlf);
			expect([...new Uint8Array(await (await v.read('c.png')).arrayBuffer())]).toEqual([...bomCrlf]);
			// Not valid UTF-8: a text path keeps its bytes rather than gaining replacement characters.
			const bad = new Uint8Array([0xff, 0x0d, 0x0a]);
			await v.write('d.md', bad);
			expect([...new Uint8Array(await (await v.read('d.md')).arrayBuffer())]).toEqual([...bad]);
			// A Blob input crosses the same boundary.
			await v.write('e.md', new Blob(['x\r\ny']));
			expect(await text(await v.read('e.md'))).toBe('x\ny');
		});

		it('tells watchers about every change', async () => {
			const v = await open();
			const seen: Change[] = [];
			const off = v.watch((c) => seen.push(...c));
			await v.write('a.md', 'one');
			await v.move('a.md', 'b.md');
			await v.remove('b.md');
			off();
			await v.write('c.md', 'x');
			expect(seen.map((c) => [c.op, c.path, c.from, c.origin])).toEqual([
				['write', 'a.md', undefined, 'local'],
				['move', 'b.md', 'a.md', 'local'],
				['remove', 'b.md', undefined, 'local'],
			]);
		});

		it('keeps the device id and seq apart from every file', async () => {
			const { blobs, index } = backing.make();
			const v = await openVault({ blobs, index, locks: memoryLocks() });
			const id = await v.deviceId();
			expect(await v.deviceId()).toBe(id);
			expect(await v.nextSeq()).toBe(1);
			expect(await v.nextSeq()).toBe(2);
			await v.write('a.md', 'one');
			// A backup is built from list + read; the device id must not be reachable that way.
			for (const e of await v.list('', { recursive: true, tombstones: true })) {
				expect(JSON.stringify(e)).not.toContain(id);
				expect(await text(await v.read(e.path))).not.toContain(id);
			}
			const reopened = await openVault({ blobs, index, locks: memoryLocks() });
			expect(await reopened.deviceId()).toBe(id);
			expect(await reopened.nextSeq()).toBe(3);
		});
	});
}

describe('the crash window', () => {
	it('a crash between the blob write and the journal leaves the old file and an orphan the next start deletes', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const v = await openMemoryVault({ blobs, index });
		await v.write('a.md', 'old');
		// The crash: the blob lands, then the process dies before the index commit.
		const crashing: IndexStore = {
			...index,
			apply: async () => {
				throw new Error('power cut');
			},
		};
		const dying = await openMemoryVault({ blobs, index: crashing });
		await expect(dying.write('a.md', 'new')).rejects.toThrow('power cut');
		// The sweep the failed write queued never runs: the process is gone. Put the orphan back if it did.
		const newSha = await sha256(new TextEncoder().encode('new'));
		blobs.raw.set(newSha, new TextEncoder().encode('new'));
		expect(blobs.raw.size).toBe(2);
		expect(index.log.length).toBe(1);

		const restarted = await openMemoryVault({ blobs, index });
		expect(restarted.recovery).toEqual({ verified: 0, damaged: [], orphans: 1, unreadable: [] });
		expect(await text(await restarted.read('a.md'))).toBe('old');
		expect([...blobs.raw.keys()]).toEqual([await sha256(new TextEncoder().encode('old'))]);
	});

	it('the first start verifies every journaled file against its last journaled sha256', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const v = await openMemoryVault({ blobs, index });
		expect(v.recovery).toEqual({ verified: 0, damaged: [], orphans: 0, unreadable: [] });
		await v.write('a.md', 'one');
		await v.write('a.md', 'two');
		await v.write('b.md', 'b');
		await v.write('c.md', 'c');
		await v.remove('c.md');
		const again = await openMemoryVault({ blobs, index });
		// 'two', 'b' and 'c' (in the Trash, so still stored); 'one' was freed when 'two' replaced it.
		expect(again.recovery).toEqual({ verified: 3, damaged: [], orphans: 0, unreadable: [] });
		// The scan only rereads what was journaled since it last ran.
		const third = await openMemoryVault({ blobs, index });
		expect(third.recovery).toEqual({ verified: 0, damaged: [], orphans: 0, unreadable: [] });
	});

	it('a torn or missing blob marks its path damaged; reads refuse it; the next write heals it', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const v = await openMemoryVault({ blobs, index });
		await v.write('torn.md', 'abcdef');
		await v.write('gone.md', 'xyz');
		await v.write('fine.md', 'ok');
		const tornSha = await sha256(new TextEncoder().encode('abcdef'));
		blobs.raw.set(tornSha, new TextEncoder().encode('abc'));
		blobs.raw.delete(await sha256(new TextEncoder().encode('xyz')));

		const r = await openMemoryVault({ blobs, index });
		expect([...r.recovery.damaged].sort()).toEqual(['gone.md', 'torn.md']);
		expect(r.recovery.verified).toBe(1);
		await expect(r.read('torn.md')).rejects.toMatchObject({ code: 'damaged' });
		await expect(r.read('gone.md')).rejects.toMatchObject({ code: 'damaged' });
		expect(await text(await r.read('fine.md'))).toBe('ok');
		// Writing the same bytes again rewrites the torn blob and clears the mark.
		const healed = await r.write('torn.md', 'abcdef');
		expect(healed.revision).toBe(2);
		expect(await text(await r.read('torn.md'))).toBe('abcdef');
		expect((await openMemoryVault({ blobs, index })).recovery.damaged).toEqual(['gone.md']);
	});

	it('a torn OPFS write (both write paths) never tears a committed file', async () => {
		for (const sync of [true, false]) {
			const fs = fakeOpfs({ sync });
			const blobs = opfsBlobs(async () => fs.root, inThreadWriter(fs.root));
			const index = memoryIndex();
			const v = await openMemoryVault({ blobs, index });
			await v.write('a.md', 'committed');
			fs.tearOn = fs.writes + 1;
			await expect(v.write('a.md', 'replacement that tears')).rejects.toThrow('torn write');
			expect(await text(await v.read('a.md'))).toBe('committed');
			const r = await openMemoryVault({ blobs, index });
			expect(r.recovery).toMatchObject({ damaged: [], orphans: 1 });
			expect(await text(await r.read('a.md'))).toBe('committed');
			expect(fs.files().size).toBe(1);
		}
	});
});

describe("a later scan (scan: 'later', #3644)", () => {
	const enc = (t: string) => new TextEncoder().encode(t);
	/** A vault with three files written, then one torn and one dropped, as storage eviction leaves them. */
	async function damagedStore() {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const v = await openMemoryVault({ blobs, index });
		await v.write('torn.md', 'abcdef');
		await v.write('gone.md', 'xyz');
		await v.write('fine.md', 'ok');
		blobs.raw.set(await sha256(enc('abcdef')), enc('abc'));
		blobs.raw.delete(await sha256(enc('xyz')));
		return { blobs, index };
	}
	/** Count the blobs a vault reads, so a test can see the open read none. */
	function counting(blobs: BlobStore) {
		const seen: string[] = [];
		const get = (sha: string) => {
			seen.push(sha);
			return blobs.get(sha);
		};
		return { seen, store: { ...blobs, get } as BlobStore };
	}

	it('opens without reading a single blob, and reports nothing until the host scans', async () => {
		const { blobs, index } = await damagedStore();
		const { seen, store } = counting(blobs);
		const v = await openMemoryVault({ blobs: store, index, scan: 'later' });
		expect(seen).toEqual([]);
		expect(v.recovery).toEqual({ verified: 0, damaged: [], orphans: 0, unreadable: [] });
		const report = await v.recover();
		expect(report).toEqual({ verified: 1, damaged: ['gone.md', 'torn.md'], orphans: 0, unreadable: [] });
		expect(v.recovery).toEqual(report);
		// The default still scans before the open resolves.
		const now = counting(blobs);
		const eager = await openMemoryVault({ blobs: now.store, index: memoryIndex() });
		expect(eager.recovery.verified).toBe(0);
	});

	it('a read before the scan refuses a torn or missing file and marks it, and serves an intact one', async () => {
		const { blobs, index } = await damagedStore();
		const v = await openMemoryVault({ blobs, index, scan: 'later' });
		await expect(v.read('torn.md')).rejects.toMatchObject({ code: 'damaged' });
		await expect(v.read('gone.md')).rejects.toMatchObject({ code: 'damaged' });
		expect(await text(await v.read('fine.md'))).toBe('ok');
		// Each read marked its file, as the scan would: `list` and a second read agree.
		const listed = await v.list('', { recursive: true });
		expect(listed.filter((e) => e.damaged).map((e) => e.path)).toEqual(['gone.md', 'torn.md']);
		await expect(v.read('torn.md')).rejects.toMatchObject({ code: 'damaged' });
		expect((await v.recover()).damaged).toEqual(['gone.md', 'torn.md']);
	});

	it('a file another tab rewrote after this one opened reads as intact, not damaged', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const first = await openMemoryVault({ blobs, index });
		await first.write('a.md', 'one');
		const later = await openMemoryVault({ blobs, index, scan: 'later' });
		await first.write('a.md', 'two');
		expect(await text(await later.read('a.md'))).toBe('two');
		expect((await later.list('')).find((e) => e.path === 'a.md')?.damaged).toBeUndefined();
	});

	it('a move carries the check with the file, and a write of good bytes reads them back', async () => {
		const { blobs, index } = await damagedStore();
		const v = await openMemoryVault({ blobs, index, scan: 'later' });
		await v.move('torn.md', 'moved.md');
		await expect(v.read('moved.md')).rejects.toMatchObject({ code: 'damaged' });
		const w = await openMemoryVault({ blobs, index, scan: 'later' });
		await w.write('gone.md', 'xyz');
		expect(await text(await w.read('gone.md'))).toBe('xyz');
	});
});

describe('a later scan under races (the red team and inversion reviews, #3644)', () => {
	const enc = (t: string) => new TextEncoder().encode(t);
	const settle = async (p: Promise<Blob>) => p.then(text, (e: { code?: string }) => `THREW ${e.code}`);
	/** Park the next fetch of blob `sha` once it has the bytes (or before, with `before`), until `go()`. `parked` resolves
	 *  when it is parked: a signal, never a sleep (HARD RULE #32). */
	function parkOne(blobs: BlobStore, sha: string, before = false) {
		let go!: () => void;
		const gate = new Promise<void>((r) => (go = r));
		let parkedNow!: () => void;
		const parked = new Promise<void>((r) => (parkedNow = r));
		let armed = false;
		const store: BlobStore = {
			...blobs,
			get: async (s2) => {
				if (s2 !== sha || !armed) return blobs.get(s2);
				armed = false;
				if (before) {
					parkedNow();
					await gate;
					return blobs.get(s2);
				}
				const b = await blobs.get(s2);
				parkedNow();
				await gate;
				return b;
			},
		};
		return { store, parked, go, arm: () => (armed = true) };
	}
	/** p.md written as 'abcdef', then its blob torn to 'abc'; journaled after the last scan. */
	async function torn() {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		const w = await openMemoryVault({ blobs, index, locks });
		await w.write('p.md', 'abcdef');
		const X = await sha256(enc('abcdef'));
		blobs.raw.set(X, enc('abc'));
		return { blobs, index, locks, w, X };
	}

	it('a read that straddles the whole scan still refuses torn bytes (RT1)', async () => {
		const { blobs, index, locks, X } = await torn();
		const g = parkOne(blobs, X);
		const v = await openMemoryVault({ blobs: g.store, index, locks, scan: 'later' });
		g.arm();
		const r = v.read('p.md');
		await g.parked;
		expect((await v.recover()).damaged).toEqual(['p.md']);
		g.go();
		expect(await settle(r)).toBe('THREW damaged');
	});

	it('a read that straddles a write or a remove in its own tab never returns the torn bytes (RT2, RT3)', async () => {
		for (const change of ['write', 'remove'] as const) {
			const { blobs, index, locks, X } = await torn();
			const g = parkOne(blobs, X);
			const v = await openMemoryVault({ blobs: g.store, index, locks, scan: 'later' });
			g.arm();
			const r = v.read('p.md');
			await g.parked;
			if (change === 'write') await v.write('p.md', 'new text');
			else await v.remove('p.md');
			g.go();
			// The read settles on the file as it is now: the new text, or no file.
			expect(await settle(r), change).toBe(change === 'write' ? 'new text' : 'THREW not-found');
		}
	});

	it('a file another tab moved keeps its check, because the check follows the bytes (RT4)', async () => {
		const { blobs, index, locks } = await torn();
		const a = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		const b = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		await b.move('p.md', 'q.md');
		expect(await settle(a.read('q.md'))).toBe('THREW damaged');
		expect(await settle(b.read('q.md'))).toBe('THREW damaged');
	});

	it('a good file whose blob was freed and stored again while a read waited is not marked damaged (RT5)', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		const w = await openMemoryVault({ blobs, index, locks });
		await w.write('p.md', 'one');
		const X = await sha256(enc('one'));
		const g = parkOne(blobs, X, true);
		const a = await openMemoryVault({ blobs: g.store, index, locks, scan: 'later' });
		g.arm();
		const r = a.read('p.md');
		await g.parked;
		await w.write('p.md', 'two');
		await w.settled(); // the sweep frees blob X: the parked fetch finds nothing
		const fetched = r;
		g.go();
		await w.write('p.md', 'one'); // and X is stored again
		expect(await settle(fetched)).toMatch(/^(one|two)$/);
		expect((await index.get('p.md'))?.damaged).toBeUndefined();
		expect(await settle(w.read('p.md'))).toBe('one');
	});

	it('a torn file another tab repaired while a read held the torn copy is served repaired, not marked (RT6)', async () => {
		const { blobs, index, locks, X } = await torn();
		const g = parkOne(blobs, X);
		const v = await openMemoryVault({ blobs: g.store, index, locks, scan: 'later' });
		const w = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		g.arm();
		const r = v.read('p.md');
		await g.parked;
		await w.write('p.md', 'abcdef'); // `store` finds the torn blob and rewrites it
		g.go();
		expect(await settle(r)).toBe('abcdef');
		expect((await index.get('p.md'))?.damaged).toBeUndefined();
	});

	it('a move during the scan cannot dodge it: the scan goes by blob, so the moved file is marked (round 2, N1)', async () => {
		for (const tab of ['other', 'same'] as const) {
			const { blobs, index, locks, X } = await torn();
			const g = parkOne(blobs, X, true);
			const a = await openMemoryVault({ blobs: g.store, index, locks, scan: 'later' });
			const b = tab === 'other' ? await openMemoryVault({ blobs, index, locks, scan: 'later' }) : a;
			g.arm();
			const scanning = a.recover();
			await g.parked;
			await b.move('p.md', 'q.md');
			g.go();
			const report = await scanning;
			expect(report, tab).toMatchObject({ verified: 0, damaged: ['q.md'] });
			expect(await settle(a.read('q.md')), tab).toBe('THREW damaged');
			// And trimming the journal now cannot hide it from the next start.
			const j = await a.journal();
			await a.trimJournal(j[j.length - 1].seq);
			const next = await openMemoryVault({ blobs, index, locks });
			expect(await settle(next.read('q.md')), tab).toBe('THREW damaged');
		}
	});

	it('a file this tab wrote before the scan is hashed by the scan, not trusted (round 2, N2)', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		const v = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		await v.write('a.md', 'abcdef');
		blobs.raw.set(await sha256(enc('abcdef')), enc('abc'));
		expect((await v.recover()).damaged).toEqual(['a.md']);
		expect(await settle((await openMemoryVault({ blobs, index, locks })).read('a.md'))).toBe('THREW damaged');
	});

	it('a blob freed while the scan reads it does not fail the scan (round 2, N3)', async () => {
		const { blobs, index, locks, X } = await torn();
		let freed = false;
		const throwing: BlobStore = {
			...blobs,
			get: async (sha) => {
				const b = await blobs.get(sha);
				// As OPFS does: a File whose entry was removed throws when it is read. Only the scan's lock-free read can meet
				// that (under the lock nothing frees a blob), so only the first read of X throws.
				if (!(b && sha === X && freed)) return b;
				freed = false;
				return { size: b.size, arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotReadableError')) } as unknown as Blob;
			},
		};
		const v = await openMemoryVault({ blobs: throwing, index, locks, scan: 'later' });
		freed = true;
		const report = await v.recover();
		expect(report.damaged).toEqual(['p.md']);
		expect(await settle(v.read('p.md'))).toBe('THREW damaged');
	});

	it('two tabs scanning at once never move verifiedSeq backwards, and close() stops a scan before it marks (round 2, N4, N5)', async () => {
		const { blobs, index, locks, X } = await torn();
		const g = parkOne(blobs, X, true);
		const slow = await openMemoryVault({ blobs: g.store, index, locks, scan: 'later' });
		const fast = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		g.arm();
		const slowScan = slow.recover();
		await g.parked;
		await fast.write('n.md', 'new');
		await fast.recover();
		const after = await index.getMeta<number>('verifiedSeq');
		g.go();
		await slowScan;
		expect(await index.getMeta<number>('verifiedSeq')).toBe(after);
		// N5: a scan whose vault closes before it marks marks nothing.
		const w = await torn();
		const g2 = parkOne(w.blobs, w.X, true);
		const closing = await openMemoryVault({ blobs: g2.store, index: w.index, locks: w.locks, scan: 'later' });
		g2.arm();
		const scan2 = closing.recover();
		await g2.parked;
		closing.close();
		g2.go();
		await scan2;
		expect((await w.index.get('p.md'))?.damaged).toBeUndefined();
	});

	it('a read error is not damage: it marks nothing, and a later scan finds the file intact (the checker on a163dc8e)', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		const w = await openMemoryVault({ blobs, index, locks });
		await w.write('p.md', 'abcdef');
		let failing = true;
		// Every read of the blob throws while `failing`, as an I/O error or a failed allocation on a large file does.
		const flaky: BlobStore = {
			...blobs,
			get: async (sha) => {
				const b = await blobs.get(sha);
				return b && failing ? ({ size: b.size, arrayBuffer: () => Promise.reject(new DOMException('io', 'NotReadableError')) } as unknown as Blob) : b;
			},
		};
		const v = await openMemoryVault({ blobs: flaky, index, locks, scan: 'later' });
		const before = await index.getMeta<number>('verifiedSeq');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const report = await v.recover();
		expect(report.damaged).toEqual([]);
		// Named, not silent: the report and the console say which file could not be read.
		expect(report.unreadable).toEqual(['p.md']);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not be read'), ['p.md']);
		warn.mockRestore();
		// Unsettled, so the scan did not move past it: the next scan still checks p.md.
		expect(await index.getMeta<number>('verifiedSeq')).toBe(before);
		// And a trim cannot drop its record: the trim stops at what a scan has checked (the checker on 10785893).
		const j = await v.journal();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		await v.trimJournal(j[j.length - 1].seq);
		vi.restoreAllMocks();
		expect((await v.journal()).map((r) => r.path)).toContain('p.md');
		expect((await index.get('p.md'))?.damaged).toBeUndefined();
		expect(await settle(v.read('p.md'))).toMatch(/^THREW/);
		expect((await index.get('p.md'))?.damaged).toBeUndefined();
		failing = false;
		expect(await v.recover()).toMatchObject({ damaged: [], unreadable: [] });
		expect(await settle(v.read('p.md'))).toBe('abcdef');
		expect(await settle((await openMemoryVault({ blobs, index, locks })).read('p.md'))).toBe('abcdef');
	});

	it('a damaged mark is cleared once the blob is intact again (a write of the same bytes repaired it)', async () => {
		const { blobs, index, locks } = await torn();
		const first = await openMemoryVault({ blobs, index, locks });
		expect(first.recovery.damaged).toEqual(['p.md']);
		// Another file with the same bytes: `store` finds the torn blob and rewrites it whole.
		await first.write('c.md', 'abcdef');
		const v = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		expect((await v.recover()).damaged).toEqual([]);
		expect(await settle(v.read('p.md'))).toBe('abcdef');
	});

	it('trimming past what a scan checked scans first; trimming within it does not scan again', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		// A scan always reads the journal first, so a count of journal reads counts scans (the checker on 10785893: a
		// count of blob reads saw nothing, since the scan trusts bytes this handle read back).
		let scans = 0;
		const counted: IndexStore = {
			...index,
			journal: (after) => {
				scans++;
				return index.journal(after);
			},
		};
		const v = await openMemoryVault({ blobs, index: counted, locks, scan: 'later' });
		await v.write('a.md', 'one');
		await v.recover();
		const checked = await index.getMeta<number>('verifiedSeq');
		scans = 0;
		await v.trimJournal(checked ?? 0);
		expect(scans, 'no scan for records a scan already checked').toBe(0);
		// A write after the scan, torn before the trim: the trim must check it before the journal forgets it.
		await v.write('b.md', 'abcdef');
		blobs.raw.set(await sha256(enc('abcdef')), enc('abc'));
		const j = await v.journal();
		scans = 0;
		await v.trimJournal(j[j.length - 1].seq);
		expect(scans, 'the trim scanned first').toBe(1);
		expect((await index.get('b.md'))?.damaged).toBe(true);
	});

	it('a trim stops at what a scan checked: a record written during that scan stays (the checker on 10785893)', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		let during: (() => Promise<unknown>) | undefined;
		// The first journal read is the trim's scan; a write lands right after it, so that scan cannot have checked it.
		const racing: IndexStore = {
			...index,
			journal: async (after) => {
				const out = await index.journal(after);
				const fire = during;
				during = undefined;
				if (fire) await fire();
				return out;
			},
		};
		const v = await openMemoryVault({ blobs, index: racing, locks, scan: 'later' });
		await v.write('a.md', 'one');
		during = () => v.write('late.md', 'two');
		const before = await index.journal(0);
		await v.trimJournal(before[before.length - 1].seq + 1);
		expect((await index.journal(0)).map((r) => r.path)).toEqual(['late.md']);
	});

	it('bytes found torn are no longer trusted: every path naming them is checked when read (the checker on 10785893)', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		const v = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		await v.write('p.md', 'abcdef');
		await v.write('q.md', 'abcdef');
		// q.md carries an old damaged mark; the bytes were read back intact by the write, then storage tore them.
		const q = await index.get('q.md');
		await index.mark([{ ...(q as Rec), damaged: true }]);
		blobs.raw.set(await sha256(enc('abcdef')), enc('abc'));
		// The scan re-settles q.md (damaged, bytes trusted intact), finds them torn, and so settles p.md too.
		expect(await v.recover()).toMatchObject({ verified: 0, damaged: ['p.md', 'q.md'] });
		// So p.md, naming the same bytes, is checked when read, and never served torn.
		expect(await settle(v.read('p.md'))).toBe('THREW damaged');
		// And not only in this handle: the scan marked p.md too, before it moved verifiedSeq past it, so a fresh handle
		// (another tab, the next visit) refuses it as well (the checker on 91350582, M1). The torn bytes are not counted.
		expect((await index.get('p.md'))?.damaged).toBe(true);
		const fresh = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		expect(await settle(fresh.read('p.md'))).toBe('THREW damaged');
		expect(await fresh.recover()).toMatchObject({ damaged: ['p.md', 'q.md'] });
	});

	it('one file that never reads holds back only the records from it on, not the ones before (the checker on 91350582, M2)', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		const w = await openMemoryVault({ blobs, index, locks });
		await w.write('a.md', 'one');
		await w.write('big.mp4', 'video');
		const BIG = await sha256(enc('video'));
		// Every read of big.mp4's bytes throws, every time: memory for a large video.
		const failing: BlobStore = {
			...blobs,
			get: async (sha) => {
				const b = await blobs.get(sha);
				return b && sha === BIG ? ({ size: b.size, arrayBuffer: () => Promise.reject(new DOMException('io', 'NotReadableError')) } as unknown as Blob) : b;
			},
		};
		const v = await openMemoryVault({ blobs: failing, index, locks, scan: 'later' });
		await v.write('n0.md', 'after');
		const j = await v.journal();
		const bigSeq = j.find((r) => r.path === 'big.mp4')?.seq ?? -1;
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect((await v.recover()).unreadable).toEqual(['big.mp4']);
		expect(await index.getMeta<number>('verifiedSeq')).toBe(bigSeq - 1);
		await v.trimJournal(j[j.length - 1].seq);
		warn.mockRestore();
		// a.md, checked and before big.mp4, is trimmed; big.mp4 and everything after it stay for the next scan.
		expect((await v.journal()).map((r) => r.path)).toEqual(['big.mp4', 'n0.md']);
		expect((await index.get('big.mp4'))?.damaged).toBeUndefined();
	});

	it('an unreadable path holds the scan before ANOTHER path naming its bytes, so torn bytes never reach a fresh handle (the checker on 13a4ec61)', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		const w = await openMemoryVault({ blobs, index, locks });
		await w.write('a-old.md', 'abcdef');
		// A second open scans past a-old.md's record, so only z-new.md (the same bytes, written after) is in the journal tail.
		const w2 = await openMemoryVault({ blobs, index, locks });
		await w2.write('z-new.md', 'abcdef');
		const S = await sha256(enc('abcdef'));
		blobs.raw.set(S, enc('abc')); // storage tears the shared bytes
		let gets = 0;
		// The first read of S is the hash phase; the second, settling a-old.md, throws once (a passing I/O error).
		const failing: BlobStore = {
			...blobs,
			get: async (sha) => {
				const b = await blobs.get(sha);
				if (sha === S && ++gets === 2) return { size: 6, arrayBuffer: () => Promise.reject(new DOMException('io', 'NotReadableError')) } as unknown as Blob;
				return b;
			},
		};
		const v = await openMemoryVault({ blobs: failing, index, locks, scan: 'later' });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(await v.recover()).toMatchObject({ damaged: ['z-new.md'], unreadable: ['a-old.md'] });
		warn.mockRestore();
		// The next handle must still check S: a-old.md is refused, never served torn.
		const fresh = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		await expect(fresh.read('a-old.md')).rejects.toMatchObject({ code: 'damaged' });
	});

	it('the held bytes stay checked after the other path naming them is rewritten (the checker on 0ac7b504)', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		const w = await openMemoryVault({ blobs, index, locks });
		await w.write('a-old.md', 'abcdef');
		const w2 = await openMemoryVault({ blobs, index, locks });
		await w2.write('z-new.md', 'abcdef');
		const S = await sha256(enc('abcdef'));
		blobs.raw.set(S, enc('abc'));
		let gets = 0;
		const failing: BlobStore = {
			...blobs,
			get: async (sha) => {
				const b = await blobs.get(sha);
				if (sha === S && ++gets === 2) return { size: 6, arrayBuffer: () => Promise.reject(new DOMException('io', 'NotReadableError')) } as unknown as Blob;
				return b;
			},
		};
		const v = await openMemoryVault({ blobs: failing, index, locks, scan: 'later' });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		await v.recover();
		warn.mockRestore();
		// The user rewrites the damaged file: its last bytes are no longer S, but a-old.md still names them.
		await v.write('z-new.md', 'fresh words');
		const fresh = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		await expect(fresh.read('a-old.md')).rejects.toMatchObject({ code: 'damaged' });
		expect(await fresh.recover()).toMatchObject({ damaged: ['a-old.md'], unreadable: [] });
	});

	it('a failure to mark is not hidden as a read error: the scan rejects (the checker on 10785893)', async () => {
		const { blobs, index, locks } = await torn();
		const broken: IndexStore = { ...index, mark: () => Promise.reject(new Error('disk full')) };
		const v = await openMemoryVault({ blobs, index: broken, locks, scan: 'later' });
		await expect(v.recover()).rejects.toThrow('disk full');
	});

	it('a vault closed while its scan settles touches its index no more (the checker on 10785893)', async () => {
		const { blobs, index, locks, X } = await torn();
		// The scan fetches X twice: once to hash it, once to settle it. Park the second, close, then let it go.
		let fetches = 0;
		let go!: () => void;
		const gate = new Promise<void>((r) => (go = r));
		let parkedNow!: () => void;
		const parked = new Promise<void>((r) => (parkedNow = r));
		const store: BlobStore = {
			...blobs,
			get: async (sha) => {
				if (sha === X && ++fetches === 2) {
					parkedNow();
					await gate;
				}
				return blobs.get(sha);
			},
		};
		let closedAt = -1;
		const calls: string[] = [];
		const watched: IndexStore = {
			...index,
			under: (d) => {
				calls.push('under');
				return index.under(d);
			},
			getMeta: (k) => {
				calls.push(`getMeta ${k}`);
				return index.getMeta(k);
			},
			// The browser's index refuses every call once closed (idb-index.ts): a mark after close would reject the scan.
			mark: (recs) => {
				calls.push('mark');
				return closedAt >= 0 ? Promise.reject(new Error('index closed')) : index.mark(recs);
			},
		};
		const v = await openMemoryVault({ blobs: store, index: watched, locks, scan: 'later' });
		const scanning = v.recover();
		await parked;
		v.close();
		closedAt = calls.length;
		go();
		await expect(scanning, 'a close is not a failed scan (L1)').resolves.toBeDefined();
		expect(calls.slice(closedAt), 'no index call after close, a mark included').toEqual([]);
	});

	it('trimming the journal runs the pending scan first, so no record leaves unchecked (inversion review)', async () => {
		const { blobs, index, locks } = await torn();
		const v = await openMemoryVault({ blobs, index, locks, scan: 'later' });
		const j = await v.journal();
		await v.trimJournal(j[j.length - 1].seq);
		expect((await index.get('p.md'))?.damaged).toBe(true);
		expect(v.recovery.damaged).toEqual(['p.md']);
	});

	it('scanAfterMs runs the scan by itself; close() before it fires cancels it', async () => {
		vi.useFakeTimers();
		try {
			const { blobs, index, locks } = await torn();
			const v = await openMemoryVault({ blobs, index, locks, scan: 'later', scanAfterMs: 5_000 });
			await vi.advanceTimersByTimeAsync(4_999);
			expect(v.recovery.damaged).toEqual([]);
			await vi.advanceTimersByTimeAsync(1);
			await vi.waitFor(() => expect(v.recovery.damaged).toEqual(['p.md']));
			// A second vault, closed before its scan is due: its timer is gone, so no scan runs on a closed index.
			const other = await torn();
			vi.clearAllTimers();
			const closed = await openMemoryVault({ blobs: other.blobs, index: other.index, locks: other.locks, scan: 'later', scanAfterMs: 5_000 });
			expect(vi.getTimerCount()).toBe(1);
			closed.close();
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('locks', () => {
	it('the scan waits for a write that holds its blob uncommitted, so it never deletes that blob', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		let release!: () => void;
		const gate = new Promise<void>((r) => {
			release = r;
		});
		let parked!: () => void;
		const atGate = new Promise<void>((r) => {
			parked = r;
		});
		const slow: IndexStore = {
			...index,
			apply: async (paths, plan) => {
				parked();
				await gate;
				return index.apply(paths, plan);
			},
		};
		const v = await openVault({ blobs, index: slow, locks });
		const writing = v.write('a.md', 'x');
		await atGate;
		const scanning = v.recover();
		release();
		await writing;
		// The scan read the journal before the write committed, so the write is left for the next scan (verified 0); its
		// sweep waited for the write's lock, so the uncommitted blob was never taken for an orphan.
		expect(await scanning).toEqual({ verified: 0, damaged: [], orphans: 0, unreadable: [] });
		expect(await text(await v.read('a.md'))).toBe('x');
		expect((await v.recover()).verified).toBe(1);
	});

	it('two vaults over one store never hand out the same seq, even over a backing whose bump yields', async () => {
		// A desktop JSON index reads, yields to I/O, then writes: only the seq lock keeps two tabs apart there.
		const base = memoryIndex();
		const index: IndexStore = {
			...base,
			bump: async (key) => {
				const n = ((await base.getMeta<number>(key)) ?? 0) + 1;
				await Promise.resolve();
				await base.setMeta(key, n);
				return n;
			},
		};
		const locks = memoryLocks();
		const a = await openVault({ blobs: memoryBlobs(), index, locks });
		const b = await openVault({ blobs: memoryBlobs(), index, locks });
		const seqs = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).nextSeq()));
		expect(new Set(seqs).size).toBe(20);
	});
});

describe('the write worker client', () => {
	type Listener = (e: { data?: unknown; message?: string }) => void;
	function fakeWorker() {
		const on = new Map<string, Listener[]>();
		const posted: { id: number; op: string }[] = [];
		return {
			posted,
			terminated: false,
			postMessage(m: { id: number; op: string }) {
				posted.push(m);
			},
			addEventListener(type: string, fn: Listener) {
				on.set(type, [...(on.get(type) ?? []), fn]);
			},
			fire(type: string, e: { data?: unknown; message?: string }) {
				for (const fn of on.get(type) ?? []) fn(e);
			},
			terminate() {
				this.terminated = true;
			},
		};
	}

	it('answers by id and passes the worker error through', async () => {
		const w = fakeWorker();
		const c = workerWriter(w as never, 'root');
		const one = c.put('aa', new Uint8Array([1]));
		const two = c.probe();
		expect(w.posted.map((m) => [m.id, m.op])).toEqual([
			[1, 'put'],
			[2, 'probe'],
		]);
		w.fire('message', { data: { id: 2, ok: true, path: 'writable' } });
		w.fire('message', { data: { id: 1, ok: false, name: 'QuotaExceededError', message: 'full' } });
		expect(await two).toBe('writable');
		await expect(one).rejects.toMatchObject({ name: 'QuotaExceededError', message: 'full' });
	});

	it('a worker that failed or was closed fails every pending and later call instead of hanging', async () => {
		const w = fakeWorker();
		const c = workerWriter(w as never, 'root');
		const pending = c.put('aa', new Uint8Array([1]));
		w.fire('error', { message: 'module failed to load' });
		await expect(pending).rejects.toMatchObject({ code: 'unavailable' });
		await expect(c.put('bb', new Uint8Array([2]))).rejects.toMatchObject({ code: 'unavailable' });

		const w2 = fakeWorker();
		const c2 = workerWriter(w2 as never, 'root');
		const inflight = c2.put('cc', new Uint8Array([3]));
		c2.close();
		expect(w2.terminated).toBe(true);
		await expect(inflight).rejects.toMatchObject({ code: 'unavailable' });
	});

	it('a closed worker mid-write leaves the vault lock free for the next tab', async () => {
		const w = fakeWorker();
		const writer = workerWriter(w as never, 'root');
		const fs = fakeOpfs({ sync: true });
		const locks = memoryLocks();
		const index = memoryIndex();
		const v = await openVault({ blobs: opfsBlobs(async () => fs.root, writer), index, locks });
		const write = v.write('a.md', 'x');
		await expect.poll(() => w.posted.length).toBe(1);
		writer.close();
		await expect(write).rejects.toMatchObject({ code: 'unavailable' });
		// Another tab's startup scan takes the exclusive lock: it must not wait on the dead write.
		const other = await openVault({ blobs: memoryBlobs(), index, locks });
		expect(other.recovery.damaged).toEqual([]);
	});
});

describe('a seeded model test', () => {
	it('random write / move / remove sequences match a plain map, across a restart', async () => {
		for (const seed of [1, 7, 42, 2026]) {
			const rnd = mulberry32(seed);
			const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
			const names = ['a.md', 'b.md', 'Decks/c.md', 'Decks/d.png', 'Library/Images/e.png'];
			const model = new Map<string, string>();
			const blobs = memoryBlobs();
			const index = idbIndex(`vault-model-${seed}`, new IDBFactory());
			let v: VaultHandle = await openVault({ blobs, index, locks: memoryLocks() });
			for (let step = 0; step < 120; step++) {
				const r = rnd();
				const p = pick(names);
				const ctx = `seed ${seed} step ${step}`;
				if (r < 0.5) {
					const body = `v${Math.floor(rnd() * 4)}`;
					await v.write(p, body);
					model.set(p, body);
				} else if (r < 0.7) {
					const q = pick(names);
					if (!model.has(p)) await expect(v.move(p, q), ctx).rejects.toMatchObject({ code: p === q ? 'invalid-path' : 'not-found' });
					else if (p === q) await expect(v.move(p, q), ctx).rejects.toMatchObject({ code: 'invalid-path' });
					else if (model.has(q)) await expect(v.move(p, q), ctx).rejects.toMatchObject({ code: 'exists' });
					else {
						await v.move(p, q);
						model.set(q, model.get(p) as string);
						model.delete(p);
					}
				} else if (r < 0.85) {
					if (model.has(p)) {
						await v.remove(p);
						model.delete(p);
					} else await expect(v.remove(p), ctx).rejects.toMatchObject({ code: 'not-found' });
				} else {
					await v.settled();
					v = await openVault({ blobs, index, locks: memoryLocks() });
					expect(v.recovery.damaged, ctx).toEqual([]);
				}
				const listed = await v.list('', { recursive: true });
				expect(Object.fromEntries(await Promise.all(listed.map(async (e) => [e.path, await text(await v.read(e.path))]))), ctx).toEqual(
					Object.fromEntries([...model].sort()),
				);
			}
			await v.settled();
			// The Trash keeps removed files' bytes (trash.test.ts holds its own model); emptied, only live bytes remain.
			await v.purge({ before: Number.POSITIVE_INFINITY });
			const live = new Set((await v.list('', { recursive: true })).map((e) => e.sha256));
			expect(new Set(await blobs.names()), `seed ${seed}: no orphan blobs`).toEqual(live);
		}
	});
});

describe('paths', () => {
	it('has one spelling', () => {
		expect(normalizePath('/Decks/Q3.md/')).toBe('Decks/Q3.md');
		expect(normalizePath('Café.md')).toBe('Café.md');
		expect(normalizePath('', { dir: true })).toBe('');
	});
});

describe('the IndexedDB blob store (D1: where OPFS is refused)', () => {
	it('falls back to an ArrayBuffer when the engine refuses to store a Blob, and reads back the same bytes', async () => {
		// Safari in a private window refuses a Blob in an object store and stores an ArrayBuffer fine.
		const real = globalThis.structuredClone;
		let refused = 0;
		globalThis.structuredClone = ((v: unknown, o?: StructuredSerializeOptions) => {
			if (v && typeof v === 'object' && (v as { blob?: unknown }).blob instanceof Blob) {
				refused++;
				throw new DOMException('Error preparing Blob/File data to be stored in object store', 'DataCloneError');
			}
			return real(v, o);
		}) as typeof structuredClone;
		try {
			const blobs = idbBlobs(`refuse-${++dbn}`, new IDBFactory());
			const v = await openVault({ blobs, index: memoryIndex(), locks: memoryLocks(), ...determinism() });
			await v.write('Library/Images/a.png', new Blob([new Uint8Array([1, 2, 3])]));
			await v.write('Library/Images/b.png', new Blob([new Uint8Array([4, 5])]));
			expect([...new Uint8Array(await (await v.read('Library/Images/a.png')).arrayBuffer())]).toEqual([1, 2, 3]);
			expect([...new Uint8Array(await (await v.read('Library/Images/b.png')).arrayBuffer())]).toEqual([4, 5]);
			// One refusal, then buffers only: the second write does not try a Blob again.
			expect(refused).toBe(1);
			expect(blobs.stored).toEqual({ blob: 0, buffer: 2 });
			v.close();
		} finally {
			globalThis.structuredClone = real;
		}
	});

	it('stores a Blob where the engine allows one', async () => {
		const blobs = idbBlobs(`allow-${++dbn}`, new IDBFactory());
		await blobs.put('ab'.repeat(32), new Uint8Array([9]));
		expect(blobs.stored).toEqual({ blob: 1, buffer: 0 });
		expect(await blobs.names()).toEqual(['ab'.repeat(32)]);
		await blobs.delete('ab'.repeat(32));
		expect(await blobs.get('ab'.repeat(32))).toBeNull();
	});
});

describe('openBrowserVault: which blob store, and keeping it', () => {
	// Node has IndexedDB (fake-indexeddb/auto) and no OPFS, which is the WebKit ephemeral case.
	it('opens on IndexedDB blobs where OPFS is missing, records the choice, and survives a reopen', async () => {
		const dbName = `browser-${++dbn}`;
		const opts = { dbName, blobDbName: `${dbName}-blobs`, channel: null, locks: memoryLocks() };
		const v = await openBrowserVault(opts);
		expect(v.blobBacking).toBe('indexeddb');
		expect(await v.probeWritePath()).toBe('indexeddb');
		await v.write('Decks/Q3.md', '# Q3\r\n');
		v.close();
		const again = await openBrowserVault(opts);
		expect(again.blobBacking).toBe('indexeddb');
		expect(await text(await again.read('Decks/Q3.md'))).toBe('# Q3\n');
		expect((await again.recover()).damaged).toEqual([]);
		again.close();
		const index = idbIndex(dbName);
		expect(await index.getMeta(BLOB_BACKING_KEY)).toBe('indexeddb');
		index.close();
	});

	it('refuses with unavailable, and marks nothing damaged, when a vault that chose OPFS finds it refused', async () => {
		const dbName = `browser-${++dbn}`;
		const index = idbIndex(dbName);
		await index.setMeta(BLOB_BACKING_KEY, 'opfs');
		index.close();
		await expect(openBrowserVault({ dbName, blobDbName: `${dbName}-blobs`, channel: null })).rejects.toMatchObject({ code: 'unavailable' });
	});

	it('treats a slice-1 vault (no recorded choice, a journal) as OPFS, so a refusal never opens it on empty blobs', async () => {
		const dbName = `browser-${++dbn}`;
		const index = idbIndex(dbName);
		await index.apply([], () => ({ puts: [], journal: [{ path: 'Decks/a.md', id: 'x', op: 'write', baseRevision: 0, sha256: 'ab'.repeat(32) }], result: null }));
		index.close();
		await expect(openBrowserVault({ dbName, blobDbName: `${dbName}-blobs`, channel: null })).rejects.toMatchObject({ code: 'unavailable' });
	});
});
