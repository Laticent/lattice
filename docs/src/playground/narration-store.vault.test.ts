// @vitest-environment node
// narration-store over the storage vault (vault slice 2b). The rows path keeps its own suite in narration-store.test.ts;
// this one pins what changes when a clip's bytes live in the vault: where they go, that every writer and remover keeps
// the file and its `meta` row in step, and that the boot move and the move-back drop nothing.
//
// Driven against `fake-indexeddb` (a real IndexedDB) and `openMemoryVault()` (the vault's own contract-tested memory
// backing), never a stub of either.

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { NARRATION_ATTEMPT_KEY, NARRATION_MOVE_BACK_LEFT_KEY, settleNarrationStorage } from '@/components/studio/narration-vault-move';
import type { Vault, VaultHandle } from '@/lib/vault';
import { openMemoryVault } from '@/lib/vault';
import {
	__evictionsSettled,
	__resetForTests,
	__setVaultSeamForTests,
	__touchesSettled,
	clearClips,
	clipSizes,
	clipStats,
	clipsToMove,
	deleteClip,
	getClip,
	listClips,
	moveClipsIntoVault,
	moveClipsOutOfVault,
	putClip,
	readyKeys,
	replaceClip,
	setBudgetBytes,
	touchClips,
} from './narration-store.js';
import { clipPath, NARRATION_DIR, NARRATION_DIRECTION_KEY, seamOver } from './narration-vault';

/** A blob-like in voice-model.js's duck-typed shape; `seed` fills it so two clips' bytes differ. */
function fakeBlob(bytes: number, type = 'audio/mpeg', seed = 7) {
	const buf = new ArrayBuffer(bytes);
	const view = new Uint8Array(buf);
	for (let i = 0; i < bytes; i++) view[i] = (seed + i * 31) & 255;
	return { size: bytes, type, arrayBuffer: async () => buf.slice(0) };
}

const bytesOf = async (b: { arrayBuffer(): Promise<ArrayBuffer> } | null) => (b ? new Uint8Array(await b.arrayBuffer()) : null);
const files = async (v: Vault) => (await v.list(NARRATION_DIR)).map((e) => e.path);

/** localStorage, for the direction switch and the boot guard (the node environment has none). */
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
	getItem: (k: string) => (store.has(k) ? (store.get(k) as string) : null),
	setItem: (k: string, v: string) => void store.set(k, String(v)),
	removeItem: (k: string) => void store.delete(k),
};

let vault: VaultHandle;
const vaultSeam = (v: Vault = vault, direction: () => 'vault' | 'rows' = () => 'vault') => seamOver(async () => v, direction);
const pinVault = (v: Vault = vault) => __setVaultSeamForTests(vaultSeam(v));
const pinRows = () => __setVaultSeamForTests(vaultSeam(vault, () => 'rows'));

beforeEach(async () => {
	__resetForTests();
	await clearClips();
	__resetForTests();
	store.clear();
	vault = await openMemoryVault();
	pinVault();
});

describe('a clip in the vault', () => {
	it('writes its bytes to Library/Audio under its key hash, and no bytes to IndexedDB', async () => {
		const key = 'openrouter-tts|kokoro · af_heart|1|Hello there.';
		expect(await putClip(key, fakeBlob(1024))).toBe(true);
		expect(await files(vault)).toEqual([await clipPath(key, 'audio/mpeg')]);
		expect((await clipPath(key, 'audio/mpeg')).endsWith('.mp3')).toBe(true);
		expect(await clipsToMove(), 'nothing left in the clips store').toBe(0);
		expect(await bytesOf(await getClip(key))).toEqual(await bytesOf(fakeBlob(1024)));
	});

	it('hands back a fresh buffer per read, so a replay after decodeAudioData detaches still works', async () => {
		await putClip('k', fakeBlob(64));
		const got = await getClip('k');
		const a = await got?.arrayBuffer();
		structuredClone(a, { transfer: [a as ArrayBuffer] });
		expect((await got?.arrayBuffer())?.byteLength).toBe(64);
	});

	it('a read\'s recency bump keeps the row naming its file, so the clip plays again', async () => {
		await putClip('k', fakeBlob(90));
		expect((await getClip('k'))?.size).toBe(90);
		await __touchesSettled();
		expect((await getClip('k'))?.size, 'the second read, after the bump committed').toBe(90);
	});

	it('answers stats, readiness and sizes from meta, exactly as before', async () => {
		await putClip('a', fakeBlob(100));
		await putClip('b', fakeBlob(300, 'audio/wav'));
		expect(await clipStats()).toEqual({ count: 2, bytes: 400 });
		expect([...(await readyKeys(['a', 'b', 'c']))].sort()).toEqual(['a', 'b']);
		expect((await clipSizes(['b'])).get('b')).toEqual({ size: 300, type: 'audio/wav' });
	});

	it('a re-put under another type moves to the new file and removes the old one', async () => {
		await putClip('k', fakeBlob(500, 'audio/wav'));
		await putClip('k', fakeBlob(200, 'audio/mpeg', 9));
		expect(await files(vault)).toEqual([await clipPath('k', 'audio/mpeg')]);
		expect((await getClip('k'))?.size).toBe(200);
	});

	it('replaceClip swaps the WAV file for the Ogg file and removes the WAV', async () => {
		await putClip('k', fakeBlob(48_000, 'audio/wav'));
		expect(await replaceClip('k', fakeBlob(6_000, 'audio/ogg; codecs=opus', 3))).toBe(true);
		expect(await files(vault)).toEqual([await clipPath('k', 'audio/ogg')]);
		const got = await getClip('k');
		expect(got?.type).toBe('audio/ogg; codecs=opus');
		expect(await bytesOf(got)).toEqual(await bytesOf(fakeBlob(6_000, 'audio/ogg', 3)));
		expect((await clipStats()).bytes).toBe(6_000);
	});

	it('replaceClip after a clear writes nothing and leaves no file behind', async () => {
		await putClip('k', fakeBlob(48_000, 'audio/wav'));
		await clearClips();
		expect(await replaceClip('k', fakeBlob(6_000, 'audio/ogg'))).toBe(false);
		expect(await files(vault)).toEqual([]);
		expect(await getClip('k')).toBeNull();
	});

	it('eviction removes the files of the rows it drops, and keeps the newest', async () => {
		setBudgetBytes(20_000);
		for (let i = 0; i < 60; i++) await putClip(`k${i}`, fakeBlob(1000, 'audio/mpeg', i));
		await __evictionsSettled();
		const { count, bytes } = await clipStats();
		expect(bytes).toBeLessThanOrEqual(20_000);
		expect((await files(vault)).length, 'one file per row, no strays').toBe(count);
		expect(await getClip('k59')).not.toBeNull();
		expect(await getClip('k0')).toBeNull();
	});

	it('clearClips removes every file in the folder, even one no row names', async () => {
		await putClip('a', fakeBlob(10));
		await vault.write(`${NARRATION_DIR}/stray.mp3`, new Uint8Array([1, 2, 3]));
		await clearClips();
		expect(await files(vault)).toEqual([]);
		expect(await clipStats()).toEqual({ count: 0, bytes: 0 });
	});

	it('deleteClip removes one row and its file; listClips lists newest first', async () => {
		await putClip('old', fakeBlob(10));
		await putClip('new', fakeBlob(20));
		expect((await listClips()).map((c) => c.key)).toEqual(['new', 'old']);
		expect(await deleteClip('old')).toBe(true);
		expect(await deleteClip('old')).toBe(false);
		expect(await files(vault)).toEqual([await clipPath('new', 'audio/mpeg')]);
		expect((await listClips()).map((c) => c.key)).toEqual(['new']);
		expect((await clipStats()).bytes).toBe(20);
	});

	it('a row whose file is gone reads as a miss, and stops claiming the clip is ready', async () => {
		await putClip('k', fakeBlob(10));
		await vault.remove(await clipPath('k', 'audio/mpeg'));
		expect(await getClip('k')).toBeNull();
		await expect.poll(async () => [...(await readyKeys(['k']))]).toEqual([]);
	});

	it('a vault that refuses the write past its quota lowers the ceiling, and later clips still land', async () => {
		const ceiling = 24 * 1024 * 1024;
		const quota: Vault = {
			...vault,
			list: vault.list.bind(vault),
			read: vault.read.bind(vault),
			remove: vault.remove.bind(vault),
			move: vault.move.bind(vault),
			watch: vault.watch.bind(vault),
			async write(path, data, meta) {
				const held = (await vault.list(NARRATION_DIR)).reduce((n, e) => n + e.bytes, 0);
				if (held + (data as Uint8Array).byteLength > ceiling) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
				return vault.write(path, data, meta);
			},
		};
		pinVault(quota);
		let ok = 0;
		for (let i = 0; i < 40; i++) {
			if (await putClip(`q${i}`, fakeBlob(1024 * 1024, 'audio/mpeg', i))) ok++;
			await __evictionsSettled();
		}
		expect(ok, `${ok} of 40 writes landed`).toBeGreaterThan(30);
		expect(await getClip('q39')).not.toBeNull();
	});
});

describe('touchClips, before a bake', () => {
	it('keeps a vault clip playable: the touch moves its recency and nothing else (the checker\'s blocker)', async () => {
		await putClip('k', fakeBlob(80));
		expect(await touchClips(['k', 'absent'])).toBe(1);
		expect((await getClip('k'))?.size).toBe(80);
		expect(await files(vault)).toEqual([await clipPath('k', 'audio/mpeg')]);
	});

	it('a touched clip is evicted LAST, and eviction still removes the others\' files', async () => {
		setBudgetBytes(250);
		await putClip('a', fakeBlob(100, 'audio/mpeg', 1));
		await putClip('b', fakeBlob(100, 'audio/mpeg', 2));
		await touchClips(['a']);
		await putClip('c', fakeBlob(100, 'audio/mpeg', 3));
		await __evictionsSettled();
		expect(await getClip('a'), 'the touched clip survives').not.toBeNull();
		expect(await getClip('b')).toBeNull();
		expect((await files(vault)).length, 'one file per row').toBe((await clipStats()).count);
	});
});

describe('the way back (rows)', () => {
	it('writes new clips to IndexedDB, and a clip still in the vault still plays', async () => {
		await putClip('in-vault', fakeBlob(40));
		pinRows();
		await putClip('in-rows', fakeBlob(50));
		expect(await clipsToMove(), 'the new clip holds its own bytes').toBe(1);
		expect(await files(vault)).toEqual([await clipPath('in-vault', 'audio/mpeg')]);
		expect((await getClip('in-vault'))?.size).toBe(40);
		expect((await getClip('in-rows'))?.size).toBe(50);
	});
});

/** Seed clips the old way (no vault), as a device from before this slice holds them. */
async function seedRows(n: number, seed: number) {
	__setVaultSeamForTests(null);
	const want = new Map<string, Uint8Array>();
	for (let i = 0; i < n; i++) {
		const size = 64 + ((seed * 7919 + i * 104729) % 4000);
		const type = i % 3 === 0 ? 'audio/wav' : 'audio/mpeg';
		const blob = fakeBlob(size, type, seed + i);
		await putClip(`s${seed}-${i}`, blob);
		want.set(`s${seed}-${i}`, (await bytesOf(blob)) as Uint8Array);
	}
	pinVault();
	return want;
}

describe('the move into the vault', () => {
	it('moves every clip, reads back the same bytes, and leaves nothing in IndexedDB', async () => {
		const want = await seedRows(12, 1);
		expect(await clipsToMove()).toBe(12);
		const r = await moveClipsIntoVault(vaultSeam());
		expect(r).toEqual({ moved: 12, failed: 0 });
		expect(await clipsToMove()).toBe(0);
		expect((await files(vault)).length).toBe(12);
		for (const [k, b] of want) expect(await bytesOf(await getClip(k)), k).toEqual(b);
		expect(await moveClipsIntoVault(vaultSeam()), 'a rerun has nothing to do').toEqual({ moved: 0, failed: 0 });
	});

	it('FAILING ARM: a vault that stores different bytes moves nothing, and every clip still plays from IndexedDB', async () => {
		const want = await seedRows(4, 2);
		const liar: Vault = {
			...vault,
			list: vault.list.bind(vault),
			write: vault.write.bind(vault),
			remove: vault.remove.bind(vault),
			move: vault.move.bind(vault),
			watch: vault.watch.bind(vault),
			async read(path) {
				const b = new Uint8Array(await (await vault.read(path)).arrayBuffer());
				b[0] ^= 1;
				return new Blob([b]);
			},
		};
		const r = await moveClipsIntoVault(vaultSeam(liar));
		expect(r).toEqual({ moved: 0, failed: 4 });
		expect(await clipsToMove()).toBe(4);
		expect(await files(vault), 'its files are removed again').toEqual([]);
		__setVaultSeamForTests(null);
		for (const [k, b] of want) expect(await bytesOf(await getClip(k)), k).toEqual(b);
	});

	it('a clip replaced during its move keeps the new bytes; the move leaves it alone', async () => {
		await seedRows(1, 3);
		const key = 's3-0';
		let raced = false;
		const racer: Vault = {
			...vault,
			list: vault.list.bind(vault),
			read: vault.read.bind(vault),
			remove: vault.remove.bind(vault),
			move: vault.move.bind(vault),
			watch: vault.watch.bind(vault),
			async write(path, data, meta) {
				const e = await vault.write(path, data, meta);
				if (!raced) {
					raced = true;
					__setVaultSeamForTests(null);
					await replaceClip(key, fakeBlob(33, 'audio/ogg', 99));
					pinVault();
				}
				return e;
			},
		};
		const r = await moveClipsIntoVault(vaultSeam(racer));
		expect(r).toEqual({ moved: 0, failed: 0 });
		expect(await files(vault)).toEqual([]);
		expect(await bytesOf(await getClip(key))).toEqual(await bytesOf(fakeBlob(33, 'audio/ogg', 99)));
	});
});

describe('the move-back', () => {
	it('puts every clip back in IndexedDB with the same bytes and removes the files', async () => {
		const want = await seedRows(9, 4);
		await moveClipsIntoVault(vaultSeam());
		const r = await moveClipsOutOfVault(vaultSeam());
		expect(r).toEqual({ movedBack: 9, failed: 0, dropped: 0 });
		expect(await files(vault)).toEqual([]);
		expect(await clipsToMove()).toBe(9);
		__setVaultSeamForTests(null);
		for (const [k, b] of want) expect(await bytesOf(await getClip(k)), k).toEqual(b);
	});

	it('FAILING ARM: a file that does not match its record stays in the vault, and its row keeps naming it', async () => {
		await seedRows(2, 5);
		await moveClipsIntoVault(vaultSeam());
		const liar: Vault = {
			...vault,
			list: vault.list.bind(vault),
			write: vault.write.bind(vault),
			remove: vault.remove.bind(vault),
			move: vault.move.bind(vault),
			watch: vault.watch.bind(vault),
			async read(path) {
				const b = new Uint8Array(await (await vault.read(path)).arrayBuffer());
				b[b.length - 1] ^= 1;
				return new Blob([b]);
			},
		};
		expect(await moveClipsOutOfVault(vaultSeam(liar))).toEqual({ movedBack: 0, failed: 2, dropped: 0 });
		expect((await files(vault)).length).toBe(2);
		expect(await clipsToMove()).toBe(0);
		expect(await moveClipsOutOfVault(vaultSeam()), 'the next start brings them back').toEqual({ movedBack: 2, failed: 0, dropped: 0 });
	});

	it('a row whose file is gone is dropped, not left behind forever (the checker\'s finding)', async () => {
		await seedRows(2, 8);
		await moveClipsIntoVault(vaultSeam());
		await vault.remove(await clipPath('s8-0', 'audio/wav'));
		expect(await moveClipsOutOfVault(vaultSeam())).toEqual({ movedBack: 1, failed: 0, dropped: 1 });
		expect([...(await readyKeys(['s8-0', 's8-1']))]).toEqual(['s8-1']);
		expect(await moveClipsOutOfVault(vaultSeam()), 'a rerun has nothing left').toEqual({ movedBack: 0, failed: 0, dropped: 0 });
	});

	it('a seeded round trip, in and back, returns every byte (the seed is printed)', async () => {
		const seed = Number(process.env.NARRATION_SEED) || 20261130;
		console.log(`narration round-trip seed: ${seed}`);
		const want = await seedRows(30, seed);
		expect((await moveClipsIntoVault(vaultSeam())).moved).toBe(30);
		expect((await moveClipsOutOfVault(vaultSeam())).movedBack).toBe(30);
		expect((await moveClipsIntoVault(vaultSeam())).moved).toBe(30);
		for (const [k, b] of want) expect(await bytesOf(await getClip(k)), `${k} (seed ${seed})`).toEqual(b);
	});
});

describe('the boot call', () => {
	it('moves in on the shipped direction, and back out when the switch says rows', async () => {
		await seedRows(3, 6);
		expect(await settleNarrationStorage(vaultSeam())).toEqual({ direction: 'vault', moved: 3, failed: 0 });
		store.set(NARRATION_DIRECTION_KEY, 'rows');
		expect(await settleNarrationStorage(seamOver(async () => vault))).toEqual({ direction: 'rows', movedBack: 3, failed: 0, dropped: 0 });
		expect(store.get(NARRATION_MOVE_BACK_LEFT_KEY)).toBe('0');
	});

	it('stops trying after three attempts that never finished, and clears the count when one does', async () => {
		await seedRows(1, 7);
		store.set(NARRATION_ATTEMPT_KEY, '3');
		expect(await settleNarrationStorage(vaultSeam())).toEqual({ direction: 'vault', stopped: 'gave-up', moved: 0, failed: 0 });
		store.set(NARRATION_ATTEMPT_KEY, '2');
		expect((await settleNarrationStorage(vaultSeam())).direction).toBe('vault');
		expect(store.has(NARRATION_ATTEMPT_KEY)).toBe(false);
	});
});
