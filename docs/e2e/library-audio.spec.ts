import type { Page } from '@playwright/test';
import { CHROME, expect, gotoStudio, test } from './studio-fixture';

// NARRATION AUDIO LIVES IN THE STORAGE VAULT, AND THE LIBRARY SHOWS IT UNDER MEDIA → AUDIO (vault slice 2b, design §7
// and §10 slice 2 of engineering/decisions/2026-11-22-local-first-drive-storage.md; as built:
// engineering/decisions/2026-11-30-vault-slice-2b-as-built.md).
//
// Clips are seeded the way a device from before this slice holds them: bytes in IndexedDB `lattice-narration`'s `clips`
// store. The Studio's boot move must carry each into `Library/Audio/` in the vault, and the move-back must bring each
// home again, on a real engine's IndexedDB and vault (OPFS on Chromium and Gecko, IndexedDB blobs on Playwright's
// WebKit, which refuses OPFS in its default context).

const CLIPS = [
	{ key: 'openrouter-tts|kokoro · af_heart|1|Our revenue grew forty percent this quarter.', seconds: 0.4 },
	{ key: 'openrouter-tts|kokoro · af_heart|1|Three markets carried most of it.', seconds: 0.3 },
	{ key: 'gemini|gemini · Kore|1.25|Next, the plan for the year ahead.', seconds: 0.2 },
];

/** Seed the clips the pre-vault way: bytes in `clips`, a row in `meta`. A real WAV of silence, so `play()` resolves. */
async function seedOldClips(page: Page, clips: Array<{ key: string; seconds: number }> = CLIPS) {
	await page.evaluate(async (clips) => {
		const wav = (seconds: number) => {
			const rate = 8000;
			const n = Math.round(rate * seconds);
			const buf = new ArrayBuffer(44 + n * 2);
			const v = new DataView(buf);
			const str = (o: number, s: string) => {
				for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
			};
			str(0, 'RIFF');
			v.setUint32(4, 36 + n * 2, true);
			str(8, 'WAVEfmt ');
			v.setUint32(16, 16, true);
			v.setUint16(20, 1, true);
			v.setUint16(22, 1, true);
			v.setUint32(24, rate, true);
			v.setUint32(28, rate * 2, true);
			v.setUint16(32, 2, true);
			v.setUint16(34, 16, true);
			str(36, 'data');
			v.setUint32(40, n * 2, true);
			return buf;
		};
		const db: IDBDatabase = await new Promise((res, rej) => {
			const r = indexedDB.open('lattice-narration', 1);
			r.onupgradeneeded = () => {
				r.result.createObjectStore('clips', { keyPath: 'key' });
				r.result.createObjectStore('meta', { keyPath: 'key' }).createIndex('at', 'at', { unique: false });
			};
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
		await new Promise<void>((res, rej) => {
			const t = db.transaction(['clips', 'meta'], 'readwrite');
			clips.forEach((c, i) => {
				const bytes = wav(c.seconds);
				t.objectStore('clips').put({ key: c.key, bytes, type: 'audio/wav' });
				t.objectStore('meta').put({ key: c.key, size: bytes.byteLength, at: 1_000 + i, type: 'audio/wav' });
			});
			t.oncomplete = () => res();
			t.onerror = () => rej(t.error);
		});
		db.close();
	}, clips);
}

/** Where each clip's bytes are: `vault` (a path, and no `clips` row), `rows` (a `clips` row), or `missing`. */
async function whereClips(page: Page): Promise<Record<string, string>> {
	return page.evaluate(async () => {
		const db: IDBDatabase = await new Promise((res, rej) => {
			const r = indexedDB.open('lattice-narration');
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
		const all = (store: string) =>
			new Promise<Array<{ key: string; vault?: string; bytes?: ArrayBuffer }>>((res) => {
				const q = db.transaction(store).objectStore(store).getAll();
				q.onsuccess = () => res(q.result);
			});
		const meta = await all('meta');
		const clips = new Set((await all('clips')).filter((c) => c.bytes?.byteLength).map((c) => c.key));
		db.close();
		return Object.fromEntries(meta.map((m) => [m.key, clips.has(m.key) ? 'rows' : m.vault ? 'vault' : 'missing']));
	});
}

/** Live files under `Library/Audio/` in the vault's index. */
async function vaultAudioFiles(page: Page): Promise<string[]> {
	return page.evaluate(async () => {
		const db: IDBDatabase = await new Promise((res, rej) => {
			const r = indexedDB.open('lattice-vault');
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
		const recs = await new Promise<Array<{ path: string; deleted?: boolean }>>((res) => {
			const q = db.transaction('entries').objectStore('entries').getAll();
			q.onsuccess = () => res(q.result);
		});
		db.close();
		return recs.filter((r) => r.path.startsWith('Library/Audio/') && !r.deleted).map((r) => r.path);
	});
}

/** Record every `play()` on a media element and how it settled, so a test asserts that a clip PLAYED (work done), never
 *  that the Stop button is showing: a 0.3 s clip ends, and resets that button, before a loaded machine looks (#32). */
async function recordPlays(page: Page) {
	await page.addInitScript(() => {
		const w = window as unknown as { __plays: Array<{ src: string; ok: true | string | null }> };
		w.__plays = [];
		const real = HTMLMediaElement.prototype.play;
		HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
			const rec: { src: string; ok: true | string | null } = { src: this.currentSrc || this.src, ok: null };
			w.__plays.push(rec);
			const p = real.call(this);
			p.then(
				() => void (rec.ok = true),
				(e: unknown) => void (rec.ok = String((e as { name?: string })?.name ?? e)),
			);
			return p;
		};
	});
}

/** How each `play()` of a blob URL (a clip read out of storage) settled: `true` when it started playing. */
const plays = (page: Page) => page.evaluate(() => (window as unknown as { __plays: Array<{ src: string; ok: true | string | null }> }).__plays.filter((p) => p.src.startsWith('blob:')).map((p) => p.ok));

/** Many clips, so the boot move runs long enough for a second tab, or a close, to land inside it. */
const MANY = Array.from({ length: 40 }, (_, i) => ({ key: `openrouter-tts|kokoro · af_heart|1|Sentence number ${i + 1} of the long rehearsal.`, seconds: 1.5 }));

/** Every clip is in exactly one place, and a vault clip's file is live with the row's size: nothing lost, nothing doubled. */
async function everyClipWhole(page: Page) {
	return page.evaluate(async () => {
		const open = (name: string) =>
			new Promise<IDBDatabase>((res, rej) => {
				const r = indexedDB.open(name);
				r.onsuccess = () => res(r.result);
				r.onerror = () => rej(r.error);
			});
		const all = <T,>(db: IDBDatabase, store: string) =>
			new Promise<T[]>((res) => {
				const q = db.transaction(store).objectStore(store).getAll();
				q.onsuccess = () => res(q.result as T[]);
			});
		const n = await open('lattice-narration');
		const meta = await all<{ key: string; size: number; vault?: string }>(n, 'meta');
		const clips = new Map((await all<{ key: string; bytes?: ArrayBuffer }>(n, 'clips')).map((c) => [c.key, c.bytes?.byteLength ?? 0]));
		n.close();
		// Never OPEN a vault that does not exist yet: that would create an empty database at version 1, and the vault's own
		// upgrade (which makes its stores) would then never run.
		const files = new Map<string, number>();
		if ((await indexedDB.databases()).some((d) => d.name === 'lattice-vault')) {
			const v = await open('lattice-vault');
			if (v.objectStoreNames.contains('entries')) {
				for (const e of await all<{ path: string; bytes: number; deleted?: boolean }>(v, 'entries')) if (!e.deleted && e.path.startsWith('Library/Audio/')) files.set(e.path, e.bytes);
			}
			v.close();
		}
		const bad: string[] = [];
		let inVault = 0;
		for (const m of meta) {
			const inRows = clips.get(m.key) === m.size;
			const vaultOk = !!m.vault && files.get(m.vault) === m.size;
			if (inRows === vaultOk) bad.push(`${m.key}: rows=${inRows} vault=${vaultOk}`);
			if (vaultOk) inVault++;
		}
		// A file no row names yet: the move has written a clip and not yet swapped its row to it.
		const named = new Set(meta.map((m) => m.vault).filter(Boolean));
		const unswapped = [...files.keys()].filter((f) => !named.has(f)).length;
		return { rows: meta.length, inVault, files: files.size, unswapped, bad };
	});
}

/** Seed the clips from a plain page on the Studio's origin, BEFORE any Studio opens, and say where each is. A Studio open
 *  while seeding runs its own boot move at its first idle moment, which under load can land after the seed and move a
 *  clip before the test looks (a load run caught it, #32). Returns `whereClips` as the seed left it. */
async function seedBeforeStudio(page: Page, baseURL: string | undefined, clips: Array<{ key: string; seconds: number }> = CLIPS) {
	const plain = await page.context().newPage();
	await plain.goto(new URL('/', baseURL).href);
	await seedOldClips(plain, clips);
	const where = await whereClips(plain);
	await plain.close();
	return where;
}

async function openAudio(page: Page) {
	const media = page.getByRole('tab', { name: 'Media', exact: true });
	if (!(await media.isVisible().catch(() => false))) {
		const width = page.viewportSize()?.width ?? 1440;
		if (width >= 1100) await page.getByRole('button', { name: CHROME.library }).click();
		else if (width >= 700) {
			await page.getByRole('button', { name: CHROME.searchOverflow, exact: true }).click();
			await page.getByRole('menuitem', { name: /^Library/ }).click();
		} else {
			await page.getByRole('button', { name: CHROME.moreControls, exact: true }).click();
			await page.getByRole('button', { name: /^Library/ }).click();
		}
	}
	await media.click();
	await page.getByRole('button', { name: 'Filter' }).click();
	// "All media" counts the clips beside the photos; Audio counts only them.
	await expect(page.getByRole('menuitemradio', { name: /^All media, 3$/ })).toBeVisible();
	await page.getByRole('menuitemradio', { name: /^Audio, 3$/ }).click();
}

test('old narration moves into the vault at boot, and Media → Audio lists, plays and deletes it @crosswidth @webkit-phone @gecko', async ({ page, baseURL }) => {
	await recordPlays(page);
	expect(Object.values(await seedBeforeStudio(page, baseURL))).toEqual(['rows', 'rows', 'rows']);
	await gotoStudio(page);
	// The move runs at the first idle moment after boot: wait for its result, not for a duration (#32).
	await expect.poll(async () => Object.values(await whereClips(page)).sort(), { timeout: 30_000 }).toEqual(['vault', 'vault', 'vault']);
	expect((await vaultAudioFiles(page)).length, 'one vault file per clip').toBe(3);

	await openAudio(page);
	const rows = page.locator('[data-library-clip]');
	await expect(rows).toHaveCount(3);
	// Newest first, the sentence as a person reads it, and the voice.
	await expect(rows.first()).toContainText('Next, the plan for the year ahead.');
	await expect(rows.first()).toContainText('gemini · Kore · 1.25×');

	// Play reads the clip back out of the vault and plays it.
	await page.getByRole('button', { name: 'Play: Three markets carried most of it.' }).click();
	await expect.poll(() => plays(page), { timeout: 15_000 }).toEqual([true]);
	await expect(page.getByText('This clip is gone from this device')).toHaveCount(0);

	// Delete one: its row, its index row and its vault file all go.
	const target = rows.filter({ hasText: 'Our revenue grew forty percent this quarter.' });
	await target.getByRole('button', { name: /^Delete / }).click();
	await target.getByRole('button', { name: /^Confirm delete / }).click();
	await expect(rows).toHaveCount(2);
	await expect.poll(async () => Object.keys(await whereClips(page)).length).toBe(2);
	await expect.poll(async () => (await vaultAudioFiles(page)).length).toBe(2);
});

test('the move-back brings every clip home from the vault, and it still plays @crosswidth @webkit-phone @gecko', async ({ page, baseURL }) => {
	// The undo path (docs/src/playground/narration-vault.ts NARRATION_DIRECTION): `lattice-narration-storage: rows` turns it on for this browser.
	await recordPlays(page);
	await seedBeforeStudio(page, baseURL);
	await gotoStudio(page);
	await expect.poll(async () => Object.values(await whereClips(page)).sort(), { timeout: 30_000 }).toEqual(['vault', 'vault', 'vault']);
	await page.evaluate(() => localStorage.setItem('lattice-narration-storage', 'rows'));
	await page.reload();
	await expect.poll(async () => Object.values(await whereClips(page)).sort(), { timeout: 30_000 }).toEqual(['rows', 'rows', 'rows']);
	expect(await vaultAudioFiles(page), 'every vault file is removed').toEqual([]);
	expect(await page.evaluate(() => localStorage.getItem('lattice-narration-move-back-left'))).toBe('0');
	await openAudio(page);
	await page.getByRole('button', { name: 'Play: Our revenue grew forty percent this quarter.' }).click();
	await expect.poll(() => plays(page), { timeout: 15_000 }).toEqual([true]);
});

test('two tabs opening at once move every clip exactly once @crosswidth @webkit-phone @gecko', async ({ page, baseURL }) => {
	await seedBeforeStudio(page, baseURL, MANY);
	const second = await page.context().newPage();
	// Both tabs boot together, so both reach the move at their first idle moment. The media lock must let one run it.
	await Promise.all([gotoStudio(page), gotoStudio(second)]);
	await expect.poll(async () => (await everyClipWhole(page)).inVault, { timeout: 60_000 }).toBe(MANY.length);
	const whole = await everyClipWhole(second);
	expect(whole.bad, 'every clip in exactly one place').toEqual([]);
	expect(whole.files, 'one vault file per clip, none doubled').toBe(MANY.length);
	await second.close();
});

test('a tab closed in the middle of the move loses no clip, and the next start finishes it @crosswidth @webkit-phone @gecko', async ({ page, baseURL }) => {
	// Seed from a plain page on the same origin: a Studio opened before the seed would run its own move, at full speed,
	// once its idle callback fires (on WebKit, with no requestIdleCallback, that can be after the seed).
	const watcher = await page.context().newPage();
	await watcher.goto(new URL('/', baseURL).href);
	await seedOldClips(watcher, MANY);
	// Slow THIS tab's hashing (the move hashes every clip it reads back), so the close always lands with clips left to
	// move, whatever the machine's speed: a close timed by polling alone sometimes came after the last clip (#32).
	await page.addInitScript(() => {
		const real = crypto.subtle.digest.bind(crypto.subtle);
		crypto.subtle.digest = ((alg: AlgorithmIdentifier, data: BufferSource) => new Promise((r) => setTimeout(r, 150)).then(() => real(alg, data))) as typeof crypto.subtle.digest; // flaky-ok: not a wait; it widens this tab's write-to-swap window, and the test waits on a signal (a file no row names yet)
	});
	await gotoStudio(page);
	// Close the moving tab between a clip's vault write and the swap of its row: a file has landed that no row names yet.
	await expect.poll(async () => (await everyClipWhole(watcher)).unswapped, { timeout: 60_000, intervals: [25] }).toBeGreaterThan(0);
	await page.close();
	const atClose = await everyClipWhole(watcher);
	expect(atClose.bad, 'nothing lost or doubled at the moment of the close').toEqual([]);
	expect(atClose.inVault, 'the close landed in the middle of the move').toBeLessThan(MANY.length);
	const next = await watcher.context().newPage();
	await gotoStudio(next);
	await expect.poll(async () => (await everyClipWhole(next)).inVault, { timeout: 60_000 }).toBe(MANY.length);
	const done = await everyClipWhole(next);
	expect(done.bad).toEqual([]);
	expect(done.files).toBe(MANY.length);
	await watcher.close();
});
