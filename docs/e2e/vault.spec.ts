import { rm } from 'node:fs/promises';
import { type BrowserContext, test as base, expect, type Page } from '@playwright/test';

// The storage vault on real engines (slice 1, engineering/decisions/2026-11-22-local-first-drive-storage.md §10).
// The unit suite runs the vault over stand-ins; only a browser has a real OPFS, a real dedicated worker
// with `createSyncAccessHandle`, and a real IndexedDB that survives a reload (HARD RULE #23). Every wait is
// on a signal (the harness's ready flag, a resolved promise), never a duration (#32).
//
// A PERSISTENT PROFILE PER TEST. Playwright's default context is ephemeral, and WebKit refuses OPFS in an
// ephemeral session (`getDirectory()` throws UnknownError; IndexedDB still works). Measured 2026-11-22 on
// Playwright's Linux WebKit; a persistent profile has OPFS. So each test launches its own persistent
// context in its own output folder (fresh state per test), and the ephemeral `page` fixture is kept for
// the one assertion about it: there WebKit's vault keeps its bytes in IndexedDB (slice 2, D1 on #3442).
//
// `webkit-phone` is Linux WebKit at an iPhone's size, NOT iOS: iOS Safari stays UNVERIFIED until the iOS
// Simulator suite or a real device covers it.

const test = base.extend<{ profile: BrowserContext }>({
	profile: async ({ playwright, browserName, baseURL }, use, testInfo) => {
		const u = testInfo.project.use;
		const dir = testInfo.outputPath('profile');
		const ctx = await playwright[browserName].launchPersistentContext(dir, {
			baseURL,
			viewport: u.viewport,
			userAgent: u.userAgent,
			deviceScaleFactor: u.deviceScaleFactor,
			isMobile: u.isMobile,
			hasTouch: u.hasTouch,
		});
		await use(ctx);
		await ctx.close();
		// A profile is ~15 MB with lock symlinks; leaving it races any tool that walks the tree.
		await rm(dir, { recursive: true, force: true });
	},
});

const HARNESS = '/proto/vault/';

type Harness = {
	ready: Promise<unknown>;
	changes: { op: string; path: string; origin: string }[];
	write(path: string, data: string): Promise<{ id: string; revision: number; sha256: string }>;
	writeBytes(path: string, size: number, seed: number): Promise<{ sha256: string; bytes: number }>;
	readText(path: string): Promise<string>;
	readSize(path: string): Promise<number>;
	list(dir: string): Promise<{ path: string; id: string; sha256: string }[]>;
	remove(path: string): Promise<void>;
	restore(path: string): Promise<{ id: string; revision: number }>;
	/** `null`: what is due now; a number: `before` (Infinity empties the Trash, sent as 1e300 since JSON has no Infinity). */
	purge(before: number | null): Promise<number>;
	listAll(): Promise<{ path: string; deleted: boolean; purgeAt: number | null }[]>;
	move(from: string, to: string): Promise<unknown>;
	journal(): Promise<{ op: string; path: string }[]>;
	deviceId(): Promise<string>;
	recovery(): Promise<{ verified: number; damaged: string[]; orphans: number; unreadable: string[] }>;
	writePaths(): Promise<Record<string, number>>;
	probe(): Promise<string>;
	backing(): Promise<string>;
	settled(): Promise<void>;
	recover(): Promise<{ verified: number; damaged: string[]; orphans: number; unreadable: string[] }>;
	readCode(path: string): Promise<string>;
	tear(path: string, keep: number): Promise<void>;
};

declare global {
	interface Window {
		vaultHarness: Harness;
	}
}

async function open(page: Page): Promise<void> {
	await page.goto(HARNESS);
	await waitOpen(page);
}

/** Wait for the harness's vault to open, WITHOUT navigating. After a reload, call this and not `open`: a second
 *  navigation loads the page twice, and when the reload's load runs the startup scan before the `goto` replaces it
 *  (more likely under load), the scan the test asserts on has already run (`verified: 0`, seen once in a loaded
 *  run on `desktop`). */
async function waitOpen(page: Page): Promise<void> {
	await expect(page.locator('body')).toHaveAttribute('data-ready', /yes|failed/);
	await expect(page.locator('#status')).toHaveText('ready');
}

test.describe('storage vault @crosswidth @webkit-phone @gecko', () => {
	test('write, reload, read: bytes through the worker, index in IndexedDB', async ({ profile, browserName }) => {
		const page = await profile.newPage();
		await open(page);
		// Every engine this suite runs must take the sync-access-handle path: it is the one WebKit offers.
		expect(await page.evaluate(() => window.vaultHarness.probe())).toBe('sync-access-handle');

		const deck = '﻿---\r\ntheme: cuoio\r\n---\r\n# Q3 review\r\n';
		const written = await page.evaluate((d) => window.vaultHarness.write('Decks/Q3 review.md', d), deck);
		const big = await page.evaluate(() => window.vaultHarness.writeBytes('Library/Images/big.png', 1024 * 1024, 7));
		const smalls = await page.evaluate(async () => {
			for (let i = 0; i < 100; i++) await window.vaultHarness.write(`Library/Documents/n${String(i).padStart(3, '0')}.txt`, `note ${i}`);
			return window.vaultHarness.writePaths();
		});
		// 1 deck + 1 MB image + 100 notes, each blob written once, each by the worker's sync handle.
		expect(smalls).toEqual({ 'sync-access-handle': 102, writable: 0 });
		const deviceId = await page.evaluate(() => window.vaultHarness.deviceId());

		await page.reload();
		await waitOpen(page);
		const after = await page.evaluate(async () => {
			const h = window.vaultHarness;
			return {
				deck: await h.readText('Decks/Q3 review.md'),
				bigSize: await h.readSize('Library/Images/big.png'),
				note42: await h.readText('Library/Documents/n042.txt'),
				count: (await h.list('')).length,
				entry: (await h.list('Decks'))[0],
				journal: (await h.journal()).length,
				deviceId: await h.deviceId(),
				recovery: await h.recovery(),
				// Nothing was written this load: the reads came from OPFS, not from a worker round trip.
				writes: await h.writePaths(),
			};
		});
		expect(after.deck, browserName).toBe('---\ntheme: cuoio\n---\n# Q3 review\n');
		expect(after.bigSize).toBe(1024 * 1024);
		expect(after.note42).toBe('note 42');
		expect(after.count).toBe(102);
		expect(after.entry).toMatchObject({ path: 'Decks/Q3 review.md', id: written.id, sha256: written.sha256 });
		expect(after.journal).toBe(102);
		expect(after.deviceId).toBe(deviceId);
		// The first load after the writes hashes every journaled blob against its last journaled sha256.
		expect(after.recovery).toEqual({ verified: 102, damaged: [], orphans: 0, unreadable: [] });
		expect(after.writes).toEqual({ 'sync-access-handle': 0, writable: 0 });
		expect(big.bytes).toBe(1024 * 1024);
	});

	test('move and remove survive a reload; nothing is left orphaned', async ({ profile }) => {
		const page = await profile.newPage();
		await open(page);
		await page.evaluate(async () => {
			const h = window.vaultHarness;
			await h.write('a.md', 'alpha');
			await h.write('b.md', 'beta');
			await h.move('a.md', 'Decks/a.md');
			await h.remove('b.md');
			await h.settled();
		});
		await page.reload();
		await waitOpen(page);
		const state = await page.evaluate(async () => ({
			paths: (await window.vaultHarness.list('')).map((e) => e.path),
			a: await window.vaultHarness.readText('Decks/a.md'),
			ops: (await window.vaultHarness.journal()).map((j) => j.op),
			recovery: await window.vaultHarness.recovery(),
		}));
		expect(state.paths).toEqual(['Decks/a.md']);
		expect(state.a).toBe('alpha');
		expect(state.ops).toEqual(['write', 'write', 'move', 'remove']);
		// No orphan: beta's blob is held by its tombstone in the Trash, not left behind.
		expect(state.recovery.orphans).toBe(0);
	});

	test('the Trash: a removed file keeps its bytes across a reload, restores, and is gone once purged', async ({ profile }) => {
		const page = await profile.newPage();
		await open(page);
		const sent = await page.evaluate(async () => {
			const h = window.vaultHarness;
			const big = await h.writeBytes('Library/Images/photo.png', 256 * 1024, 11);
			const deck = await h.write('Decks/gone.md', 'deleted by mistake\n');
			await h.remove('Library/Images/photo.png');
			await h.remove('Decks/gone.md');
			await h.settled();
			return { big, deck };
		});
		await page.reload();
		await waitOpen(page);
		const after = await page.evaluate(async () => {
			const h = window.vaultHarness;
			const trash = (await h.listAll()).filter((e) => e.purgeAt !== null);
			const restored = await h.restore('Decks/gone.md');
			return { trash, restored, text: await h.readText('Decks/gone.md'), orphans: (await h.recovery()).orphans };
		});
		// Both sit in the Trash for 7 days, the scan kept their bytes (no orphan), and the deck came back with its id.
		expect(after.trash.map((e) => e.path).sort()).toEqual(['Decks/gone.md', 'Library/Images/photo.png']);
		for (const e of after.trash) expect(e.purgeAt).toBeGreaterThan(Date.now() + 6 * 24 * 3600_000);
		expect(after.orphans).toBe(0);
		expect(after.restored.id).toBe(sent.deck.id);
		expect(after.text).toBe('deleted by mistake\n');
		// Nothing is due yet; emptying the Trash purges the photo, and its restore then refuses.
		const purged = await page.evaluate(async () => {
			const h = window.vaultHarness;
			const due = await h.purge(null);
			const all = await h.purge(1e300);
			await h.settled();
			let code = 'restored';
			try {
				await h.restore('Library/Images/photo.png');
			} catch (err) {
				code = (err as { code?: string }).code ?? 'error';
			}
			return { due, all, code };
		});
		expect(purged).toEqual({ due: 0, all: 1, code: 'not-found' });
		// After a reload the photo's bytes are gone from storage: a startup scan finds no orphan to sweep, so the purge freed them.
		await page.reload();
		await waitOpen(page);
		expect(await page.evaluate(() => window.vaultHarness.recovery())).toMatchObject({ orphans: 0, damaged: [] });
		expect(await page.evaluate(() => window.vaultHarness.readText('Decks/gone.md'))).toBe('deleted by mistake\n');
	});

	test('a full disk: a write makes room by purging the oldest deleted file, keeps the newer one, and lands', async ({ profile, browserName }) => {
		const page = await profile.newPage();
		await open(page);
		// Three photos in the Trash, deleted oldest first. Paths sort the same way, so even a tie in deletion time purges
		// in that order (oldest `purgeAt`, then path). A refused write frees at least 1 MiB (core.ts ROOM_FLOOR_BYTES: a
		// Chromium OPFS write needs about that much headroom), so the two oldest go and the newest stays.
		await page.evaluate(async () => {
			const h = window.vaultHarness;
			for (const [name, seed] of [['a-old', 21], ['b-mid', 22], ['c-new', 23]] as const) await h.writeBytes(`Library/Images/${name}.png`, 768 * 1024, seed);
			for (const name of ['a-old', 'b-mid', 'c-new']) await h.remove(`Library/Images/${name}.png`);
			await h.settled();
		});
		if (browserName === 'chromium') {
			// REAL: the origin's quota is set to exactly what it already uses, so the next write is refused by the browser.
			const cdp = await profile.newCDPSession(page);
			const usage = await page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0);
			await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize: usage });
		} else {
			// INJECTED on WebKit and Firefox, which give Playwright no quota control (deck-vault.spec.ts, the same reason):
			// the write's journal line is refused once, as a full disk refuses it. A purge appends no journal line, so the
			// refusal reaches the vault's quota path and nothing else.
			await page.evaluate(() => {
				const add = IDBObjectStore.prototype.add;
				let refuse = 1;
				IDBObjectStore.prototype.add = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['add']>) {
					if (refuse > 0 && this.transaction.db.name === 'lattice-vault' && this.name === 'journal') {
						refuse--;
						throw new DOMException('injected full disk', 'QuotaExceededError');
					}
					return add.apply(this, args);
				};
			});
		}
		const out = await page.evaluate(async () => {
			const h = window.vaultHarness;
			const wrote = await h.writeBytes('Library/Images/new.png', 64 * 1024, 24).then(
				() => 'ok',
				(err) => `refused: ${(err as Error).name}`,
			);
			const trash = (await h.listAll()).filter((e) => e.purgeAt !== null).map((e) => e.path);
			return { wrote, trash, size: wrote === 'ok' ? await h.readSize('Library/Images/new.png') : 0 };
		});
		expect(out.wrote).toBe('ok');
		expect(out.size).toBe(64 * 1024);
		// The two oldest deleted photos made the room; the newest is still in the Trash and restores.
		expect(out.trash).toEqual(['Library/Images/c-new.png']);
		expect(await page.evaluate(async () => (await window.vaultHarness.restore('Library/Images/c-new.png')).revision)).toBeGreaterThan(0);
	});

	test('a write in one tab reaches the other tab', async ({ profile }) => {
		const page = await profile.newPage();
		await open(page);
		const other = await profile.newPage();
		await open(other);
		await page.evaluate(() => window.vaultHarness.write('Decks/shared.md', 'from tab one'));
		await expect.poll(() => other.evaluate(() => window.vaultHarness.changes.map((c) => `${c.op} ${c.path} ${c.origin}`))).toEqual(['write Decks/shared.md remote']);
		expect(await other.evaluate(() => window.vaultHarness.readText('Decks/shared.md'))).toBe('from tab one');
	});

	test('a later scan: a torn photo reads as damaged before the scan and after it, never as the wrong bytes (#3644)', async ({ profile }) => {
		const page = await profile.newPage();
		await open(page);
		await page.evaluate(async () => {
			await window.vaultHarness.writeBytes('Library/Images/torn.png', 64 * 1024, 11);
			await window.vaultHarness.writeBytes('Library/Images/fine.png', 64 * 1024, 12);
		});
		// Open as the Studio does: the vault resolves at once, and the scan waits for the host.
		await page.goto(`${HARNESS}?scan=later`);
		await waitOpen(page);
		await page.evaluate(() => window.vaultHarness.tear('Library/Images/torn.png', 100));
		const before = await page.evaluate(async () => ({
			report: await window.vaultHarness.recovery(),
			torn: await window.vaultHarness.readCode('Library/Images/torn.png'),
			fine: await window.vaultHarness.readCode('Library/Images/fine.png'),
		}));
		// No scan has run, so the read itself hashed the file and refused it.
		expect(before).toEqual({ report: { verified: 0, damaged: [], orphans: 0, unreadable: [] }, torn: 'damaged', fine: `ok ${64 * 1024}` });
		const scan = await page.evaluate(() => window.vaultHarness.recover());
		expect(scan).toEqual({ verified: 1, damaged: ['Library/Images/torn.png'], orphans: 0, unreadable: [] });
		expect(await page.evaluate(() => window.vaultHarness.readCode('Library/Images/torn.png'))).toBe('damaged');
		// The mark is stored: the next open refuses the photo without hashing it again.
		await page.reload();
		await waitOpen(page);
		expect(await page.evaluate(() => window.vaultHarness.readCode('Library/Images/torn.png'))).toBe('damaged');
		expect(await page.evaluate(() => window.vaultHarness.readCode('Library/Images/fine.png'))).toBe(`ok ${64 * 1024}`);
	});

	test('an ephemeral session: WebKit refuses OPFS and the vault keeps its bytes in IndexedDB; the others keep OPFS', async ({ page, browserName }) => {
		// D1 on #3442, option B. Before slice 2 this session refused with `unavailable`.
		await open(page);
		expect(await page.evaluate(() => window.vaultHarness.backing())).toBe(browserName === 'webkit' ? 'indexeddb' : 'opfs');
		const big = await page.evaluate(() => window.vaultHarness.writeBytes('Library/Videos/clip.mp4', 1024 * 1024, 3));
		await page.evaluate(() => window.vaultHarness.write('Decks/Q3.md', '# Q3'));
		await page.reload();
		await waitOpen(page);
		expect(await page.evaluate(() => window.vaultHarness.readText('Decks/Q3.md'))).toBe('# Q3');
		expect(await page.evaluate(() => window.vaultHarness.readSize('Library/Videos/clip.mp4'))).toBe(big.bytes);
		expect(await page.evaluate(() => window.vaultHarness.recovery())).toMatchObject({ damaged: [], orphans: 0 });
	});
});
