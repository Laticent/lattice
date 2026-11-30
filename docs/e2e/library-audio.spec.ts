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
async function seedOldClips(page: Page) {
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
	}, CLIPS);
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

test('old narration moves into the vault at boot, and Media → Audio lists, plays and deletes it @crosswidth @webkit-phone @gecko', async ({ page }) => {
	await recordPlays(page);
	await gotoStudio(page);
	await seedOldClips(page);
	expect(Object.values(await whereClips(page))).toEqual(['rows', 'rows', 'rows']);
	await page.reload();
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

test('the move-back brings every clip home from the vault, and it still plays @crosswidth @webkit-phone @gecko', async ({ page }) => {
	// The undo path (docs/src/playground/narration-vault.ts NARRATION_DIRECTION): `lattice-narration-storage: rows` turns it on for this browser.
	await recordPlays(page);
	await gotoStudio(page);
	await seedOldClips(page);
	await page.reload();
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
