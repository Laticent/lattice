import fs from 'node:fs';
import type { Page } from '@playwright/test';
import JSZip from 'jszip';
import { confirmPhotoFormat } from './photo-format';
import { CHROME, closeSettings, expect, expectNotice, gotoStudio, keepNotices, keptNotices, openSettings, pressNotice, setEditorContent, settingsSection, test, waitForStudioPaint } from './studio-fixture';

// A Library photo has to SURVIVE: a backup carries it, a restore puts it back where it was, the storage
// line counts it, and deleting a deck takes its private photos with it
// (engineering/decisions/2026-10-12-library-media-assets.md §5-§6).
//
// Driven on the real Studio because the parts that decide these are the browser's own: the storage vault
// holding a photo's bytes (OPFS on Chromium and Gecko; IndexedDB on WebKit, whose ephemeral test context
// refuses OPFS: vault slice 2), IndexedDB storing a Blob, the download, and a restore reading a file back through the real Workspace sheet.
// `@webkit-tablet` and `@gecko` put the Blob round trip on the engines whose IndexedDB differs most
// from Chromium's (Safari has a history of Blob-in-IndexedDB bugs); `@crosswidth` keeps it on `desktop`
// and adds the 390px `mobile` project, where the Workspace sheet opens its sections from a menu.
test.describe.configure({ timeout: 300_000 });

/** A WxH PNG of the given color, or of random noise (incompressible, so its size is real). */
async function addPhoto(page: Page, name: string, o: { w?: number; h?: number; noise?: boolean } = {}) {
	await page.evaluate(
		async ({ fileName, w, h, noise }) => {
			const c = document.createElement('canvas');
			c.width = w;
			c.height = h;
			const g = c.getContext('2d') as CanvasRenderingContext2D;
			g.fillStyle = 'rgb(16,160,90)';
			g.fillRect(0, 0, w, h);
			if (noise) {
				// Seeded noise (mulberry32, seed from the file name), so a failing run draws the same picture again (HARD RULE #32, F5).
				let a = [...fileName].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261) >>> 0;
				const rand = () => {
					a = (a + 0x6d2b79f5) >>> 0;
					let t = Math.imul(a ^ (a >>> 15), a | 1);
					t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
					return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
				};
				const img = g.getImageData(0, 0, w, h);
				for (let i = 0; i < img.data.length; i += 4) {
					img.data[i] = (rand() * 256) | 0;
					img.data[i + 1] = (rand() * 256) | 0;
					img.data[i + 2] = (rand() * 256) | 0;
				}
				g.putImageData(img, 0, 0);
			}
			const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b as Blob), 'image/png'));
			const dt = new DataTransfer();
			dt.items.add(new File([blob], fileName, { type: 'image/png' }));
			const input = document.querySelector('[data-testid="library-import-input"]') as HTMLInputElement;
			input.files = dt.files;
			input.dispatchEvent(new Event('change', { bubbles: true }));
		},
		{ fileName: name, w: o.w ?? 320, h: o.h ?? 180, noise: o.noise ?? false },
	);
	await confirmPhotoFormat(page, 'Keep original');
}

async function openLibraryImages(page: Page) {
	// Idempotent: the docked panel stays open, and clicking its launcher again would close it.
	const images = page.getByRole('tab', { name: 'Media', exact: true });
	if (await images.isVisible().catch(() => false)) return void (await images.click());
	const width = page.viewportSize()?.width ?? 1440;
	if (width >= 1100) {
		await page.getByRole('button', { name: CHROME.library }).click();
	} else if (width >= 700) {
		await page.getByRole('button', { name: CHROME.searchOverflow, exact: true }).click();
		await page.getByRole('menuitem', { name: /^Library/ }).click();
	} else {
		await page.getByRole('button', { name: CHROME.moreControls, exact: true }).click();
		await page.getByRole('button', { name: /^Library/ }).click();
	}
	await images.click();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'Images' }).click();
}

/** The Library is a docked column at desktop widths (it stays open) and a modal sheet below that
 *  (it must be dismissed before another panel opens). Never `Escape` the docked one: it closes it
 *  and leaves the launcher out of step with the panel. */
async function closeLibrary(page: Page) {
	if ((page.viewportSize()?.width ?? 1440) >= 1100) return;
	// A phone reaches the Library through a menu sheet: dismiss the Library, then the menu behind it,
	// until the header's controls are reachable again.
	// The header's ☰ (the phone's "Menu", the tablet's "More controls"): the gear moved into it on 2026-12-12.
	const gear = page.getByRole('button', { name: /^(Menu|More controls)$/ }).filter({ visible: true }).first();
	for (let i = 0; i < 3 && !(await gear.isVisible().catch(() => false)); i++) {
		await page.keyboard.press('Escape');
		// Wait on the signal itself, bounded: the control behind the sheet becoming reachable.
		await gear.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});
	}
	await expect(gear).toBeVisible();
}

/** The header's deck switcher. At phone width it shows only the title, no slide count. */
function deckSwitcher(page: Page) {
	return page.locator('header').getByRole('button', { name: /slides?$|Untitled deck|You tell the story\. The room gets it\./ }).first();
}

async function closeWorkspace(page: Page) {
	await closeSettings(page);
}

async function shelf(page: Page): Promise<{ name: string; scope: string; bytes: number; caption: string | null }[]> {
	return page.evaluate(async () => {
		const db: IDBDatabase = await new Promise((res, rej) => {
			const r = indexedDB.open('lattice-workbench');
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
		const rows: Record<string, unknown>[] = await new Promise((res) => {
			const r = db.transaction('assets').objectStore('assets').getAll();
			r.onsuccess = () => res(r.result as Record<string, unknown>[]);
		});
		db.close();
		return rows
			.filter((x) => x.kind === 'image')
			// A row holds its bytes as a Blob, or as an ArrayBuffer where the engine refuses to store a Blob.
			.map((x) => ({ name: x.name as string, scope: x.scope as string, bytes: typeof x.vault === 'string' ? (x.bytes as number) : ((x.blob as Blob | undefined)?.size ?? (x.data as ArrayBuffer).byteLength), caption: (x.caption as string | undefined) ?? null }))
			.sort((a, b) => a.name.localeCompare(b.name));
	});
}

/** Put a caption on a stored photo the way the chat's `caption_asset` does (media-store `setMediaCaption`):
 *  one readwrite put on the same row. The chat's own path is proven against a real model elsewhere. */
async function captionPhoto(page: Page, name: string, caption: string) {
	await page.evaluate(
		async ([n, c]) => {
			const db: IDBDatabase = await new Promise((res, rej) => {
				const r = indexedDB.open('lattice-workbench');
				r.onsuccess = () => res(r.result);
				r.onerror = () => rej(r.error);
			});
			await new Promise<void>((res, rej) => {
				const t = db.transaction('assets', 'readwrite');
				const store = t.objectStore('assets');
				const all = store.getAll();
				all.onsuccess = () => {
					const row = (all.result as Record<string, unknown>[]).find((x) => x.kind === 'image' && x.name === n);
					if (row) store.put({ ...row, caption: c });
				};
				t.oncomplete = () => res();
				t.onerror = () => rej(t.error);
			});
			db.close();
		},
		[name, caption],
	);
}


async function openWorkspaceData(page: Page) {
	await openSettings(page);
	await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
	await settingsSection(page, 'Storage and backup');
}

test('a backup carries the photos and a restore puts them back where they were @crosswidth @webkit-tablet @gecko', async ({ page }) => {
	await keepNotices(page);
	await gotoStudio(page);
	await openLibraryImages(page);
	await addPhoto(page, 'Keep Shared.png');
	await expect(page.locator('[data-media-card="keep-shared"]')).toBeVisible();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'This deck' }).click();
	await addPhoto(page, 'Keep Deck.png');
	await expect(page.locator('[data-media-card="keep-deck"]')).toBeVisible();
	// One photo has been looked at by the chat and captioned; the other has not.
	await captionPhoto(page, 'keep-shared', 'Two flat colored squares side by side');
	const before = await shelf(page);
	expect(before.map((r) => r.name)).toEqual(['keep-deck', 'keep-shared']);
	expect(before.find((r) => r.name === 'keep-shared')?.caption).toBe('Two flat colored squares side by side');
	const deckScope = before.find((r) => r.name === 'keep-deck')?.scope as string;
	expect(deckScope, 'a deck-only photo is scoped to a deck id').not.toBe('library');
	await closeLibrary(page);
	// The deck NAMES both photos, so the restore is judged on the slide, not only on the shelf.
	// The editor is behind a tab on a phone; the slide-level check runs where it is on screen (the engines are the point).
	const wide = (page.viewportSize()?.width ?? 0) >= 1100;
	if (wide) await setEditorContent(page, '# Restored\n\n![shared pic](asset:keep-shared)\n\n![deck pic](asset:keep-deck)\n');
	const slidePic = (alt: string) => page.locator('[aria-label="Live deck preview"] iframe.live').contentFrame().locator(`img[alt="${alt}"]`).first();
	if (wide) {
		await expect(slidePic('shared pic')).toHaveAttribute('src', /^blob:/, { timeout: 30_000 });
		await expect(slidePic('deck pic')).toHaveAttribute('src', /^blob:/, { timeout: 30_000 });
	}

	// Back up. The file itself is the oracle, not the notice.
	await openWorkspaceData(page);
	const pending = page.waitForEvent('download', { timeout: 120_000 });
	await page.getByRole('button', { name: 'Download backup' }).click();
	const backupPath = (await (await pending).path()) as string;
	const zip = await JSZip.loadAsync(fs.readFileSync(backupPath));
	const index = JSON.parse(await (zip.file('media.json') as JSZip.JSZipObject).async('string')) as { name: string; scope: string; file: string; caption?: string }[];
	expect(index.map((r) => r.name).sort(), 'both photos are in the index').toEqual(['keep-deck', 'keep-shared']);
	expect(index.find((r) => r.name === 'keep-shared')?.caption, 'the caption is in the backup file').toBe('Two flat colored squares side by side');
	expect(index.find((r) => r.name === 'keep-deck')?.caption, 'an uncaptioned photo carries no caption key').toBeUndefined();
	for (const r of index) expect(zip.file(`media/${r.file}`), `media/${r.file} holds the bytes`).toBeTruthy();
	const manifest = JSON.parse(await (zip.file('manifest.json') as JSZip.JSZipObject).async('string'));
	expect(manifest.counts.media).toBe(2);
	await closeWorkspace(page);

	// Lose them: delete both through the Library's own one-tap delete, and let the Undo window end.
	await openLibraryImages(page);
	for (const name of ['keep-deck', 'keep-shared']) {
		const card = page.locator(`[data-media-card="${name}"]`);
		await card.getByRole('button', { name: `Delete ${name}` }).click();
		await expect(card).toHaveCount(0);
	}
	await expect.poll(() => shelf(page), { timeout: 20_000 }).toEqual([]);
	await closeLibrary(page);

	// Restore from the file we just downloaded.
	// A successful restore reloads the page: wait for the new document, armed before the restore starts. `gotoStudio`'s
	// own DOMContentLoaded has fired, so the only one left to arrive is the reload's.
	await openWorkspaceData(page);
	const reloaded = page.waitForEvent('domcontentloaded', { timeout: 60_000 });
	await page.getByLabel('Restore a workspace backup').setInputFiles(backupPath);
	await reloaded;
	expect((await keptNotices(page)).find((t) => t.includes('Workspace restored'))).toContain('2 photos');

	await expect.poll(async () => (await shelf(page)).map((r) => r.name), { timeout: 30_000 }).toEqual(['keep-deck', 'keep-shared']);
	const after = await shelf(page);
	expect(after.find((r) => r.name === 'keep-shared')?.scope).toBe('library');
	expect(after.find((r) => r.name === 'keep-deck')?.scope, 'the deck-only photo came back to the same deck').toBe(deckScope);
	expect(after.map((r) => r.bytes)).toEqual(before.map((r) => r.bytes));
	expect(after.find((r) => r.name === 'keep-shared')?.caption, 'the caption came back with the photo').toBe('Two flat colored squares side by side');
	expect(after.find((r) => r.name === 'keep-deck')?.caption, 'the uncaptioned photo is still uncaptioned').toBeNull();
	// And on the slide: the same deck, after the reload, paints the shared photo instead of the stand-in.
	if (wide) {
		await expect(slidePic('shared pic')).toHaveAttribute('src', /^blob:/, { timeout: 60_000 });
		await expect(slidePic('deck pic'), 'the deck-only photo is visible to its own deck after the restore').toHaveAttribute('src', /^blob:/, { timeout: 60_000 });
		await expect.poll(async () => slidePic('shared pic').evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : -1)), { timeout: 30_000 }).toBeGreaterThan(0);
	}
});

test('the storage line counts a photo by its bytes, not as nothing @crosswidth @webkit-tablet @gecko', async ({ page }) => {
	await gotoStudio(page);
	await openLibraryImages(page);
	// ~1.5 MB of incompressible pixels: a size no rounding can hide.
	await addPhoto(page, 'Heavy.png', { w: 700, h: 700, noise: true });
	await expect(page.locator('[data-media-card="heavy"]')).toBeVisible();
	const [heavy] = await shelf(page);
	expect(heavy.bytes, 'the photo really is big').toBeGreaterThan(1_000_000);
	await closeLibrary(page);

	await openWorkspaceData(page);
	// The Library row of the Data list reads "1 asset · 1.4 MB": a photo counted by its bytes.
	await expect(page.getByRole('dialog', { name: 'Settings' })).toContainText(/1 asset · ~\d(\.\d+)? MB/, { timeout: 15_000 });
});

test('deleting a deck takes the photos kept to that deck, and only those @crosswidth', async ({ page }) => {
	await gotoStudio(page);
	// A second deck, so there is one to delete that is not the boot deck.
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expectNotice(page, 'New deck created');
	// At desktop a new deck opens in the calm Read stop, which has no Library; step back up to Craft.
	const craft = page.locator('header').getByText('Craft', { exact: true });
	if (await craft.isVisible().catch(() => false)) await craft.click();

	await openLibraryImages(page);
	await addPhoto(page, 'Shared Stays.png');
	await expect(page.locator('[data-media-card="shared-stays"]')).toBeVisible();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'This deck' }).click();
	await addPhoto(page, 'Goes With Deck.png');
	await expect(page.locator('[data-media-card="goes-with-deck"]')).toBeVisible();
	expect((await shelf(page)).map((r) => r.name)).toEqual(['goes-with-deck', 'shared-stays']);
	await closeLibrary(page);

	await deckSwitcher(page).click();
	const row = page.getByRole('menuitem').filter({ hasText: /Untitled deck/ }).first();
	await row.hover();
	// One tap, no question, though the deck owns a photo: the toast's Undo brings back the deck and keeps the photo
	// (design/editorial.md §Studio buttons that commit).
	await row.getByRole('button', { name: /^Delete Untitled deck/ }).click();
	await pressNotice(page, /^Deleted/);
	// The menu may still be open from the delete; open it only if it closed.
	if (!(await row.isVisible().catch(() => false))) await deckSwitcher(page).click();
	await expect(row, 'Undo put the deck back').toBeVisible();
	expect((await shelf(page)).map((r) => r.name)).toEqual(['goes-with-deck', 'shared-stays']);
	// Delete again and let the window end: the deck's own photo goes with it.
	await row.hover();
	await row.getByRole('button', { name: /^Delete Untitled deck/ }).click();
	expect((await expectNotice(page, 'belonged only to that deck', { timeout: 15_000 })).message).toMatch(/photo/);
	await expect.poll(async () => (await shelf(page)).map((r) => r.name), { timeout: 15_000 }).toEqual(['shared-stays']);
});

/** The raw stored row of one photo: what a reader sees before `media-store` turns it into a record. */
async function rawRow(page: Page, name: string): Promise<{ vault?: string; hasBlob: boolean; hasData: boolean } | null> {
	return page.evaluate(async (n) => {
		const db: IDBDatabase = await new Promise((res, rej) => {
			const r = indexedDB.open('lattice-workbench');
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
		const rows: Record<string, unknown>[] = await new Promise((res) => {
			const r = db.transaction('assets').objectStore('assets').getAll();
			r.onsuccess = () => res(r.result as Record<string, unknown>[]);
		});
		db.close();
		const x = rows.find((r) => r.kind === 'image' && r.name === n);
		return x ? { vault: x.vault as string | undefined, hasBlob: x.blob instanceof Blob, hasData: x.data instanceof ArrayBuffer } : null;
	}, name);
}

/** The card's picture really decoded: a broken file shows WebKit's broken-image mark with a zero natural width. */
async function cardDecoded(page: Page, name: string): Promise<number> {
	const img = page.locator(`[data-media-card="${name}"] img`).first();
	await expect(img).toBeVisible();
	return img.evaluate(async (el: HTMLImageElement) => {
		await el.decode().catch(() => {});
		return el.naturalWidth;
	});
}

// A reload inside the Undo window: the new page's boot skips the young entry (another tab may still offer its Undo), so
// its second pass, once the window ends, must finish the delete, or the photo stays hidden but never deleted.
test('a photo deleted just before a reload is still deleted once its Undo window ends @crosswidth', async ({ page }) => {
	await gotoStudio(page);
	await openLibraryImages(page);
	await addPhoto(page, 'Brief.png');
	const card = page.locator('[data-media-card="brief"]');
	await expect(card).toBeVisible();
	await card.getByRole('button', { name: 'Delete brief' }).click();
	await expect(card).toHaveCount(0);
	await page.reload();
	await waitForStudioPaint(page);
	await expect.poll(async () => (await shelf(page)).map((r) => r.name), { timeout: 20_000 }).toEqual([]);
});

test('a new photo keeps its bytes in the storage vault, and shows after a reload @crosswidth @webkit-tablet @gecko', async ({ page }) => {
	await gotoStudio(page);
	await openLibraryImages(page);
	await addPhoto(page, 'Door.png', { w: 240, h: 120 });
	await expect(page.locator('[data-media-card="door"]')).toBeVisible();
	const row = await rawRow(page, 'door');
	expect(row?.vault, 'the row names its vault file').toMatch(/^Library\/Images\/m_[a-z0-9_]+\.png$/);
	expect(row, 'and holds no bytes of its own').toMatchObject({ hasBlob: false, hasData: false });
	await page.reload();
	await waitForStudioPaint(page); // `reload` returns at the load event, before the Studio hydrates (F3)
	await openLibraryImages(page);
	expect(await cardDecoded(page, 'door')).toBe(240);
});

test('a photo saved before the vault moves into it on the next start, behind one backup @crosswidth @webkit-tablet @gecko', async ({ page }) => {
	await gotoStudio(page);
	// A row the way every Studio before slice 2 wrote it: the photo's bytes in the row itself.
	await page.evaluate(async () => {
		const c = document.createElement('canvas');
		c.width = 200;
		c.height = 100;
		(c.getContext('2d') as CanvasRenderingContext2D).fillRect(0, 0, 200, 100);
		const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b as Blob), 'image/png'));
		const db: IDBDatabase = await new Promise((res, rej) => {
			const r = indexedDB.open('lattice-workbench');
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
		const row = { id: 'm_before_slice_2', kind: 'image', name: 'older', scope: 'library', mime: 'image/png', bytes: blob.size, width: 200, height: 100, sourceName: 'Older.png', original: true, addedAt: 1 };
		const put = (value: Record<string, unknown>) =>
			new Promise<void>((res, rej) => {
				const t = db.transaction('assets', 'readwrite');
				t.oncomplete = () => res();
				t.onerror = t.onabort = () => rej(t.error ?? new Error('refused'));
				try {
					t.objectStore('assets').put(value);
				} catch (e) {
					rej(e);
				}
			});
		// What the old `saveMedia` did: a Blob, or an ArrayBuffer where the engine refuses one. WebKit's ephemeral
		// context refuses a Blob, as a Safari private window does, so this engine seeds the buffer row.
		await put({ ...row, blob }).catch(async () => put({ ...row, data: await blob.arrayBuffer() }));
		db.close();
	});
	const seeded = await rawRow(page, 'older');
	expect(seeded?.hasBlob || seeded?.hasData, 'the row holds its own bytes').toBe(true);
	await page.reload();
	// The move runs at the first idle moment after boot: wait for its result, not for a duration (#32).
	await expect.poll(async () => (await rawRow(page, 'older'))?.vault, { timeout: 30_000 }).toBe('Library/Images/m_before_slice_2.png');
	expect(await rawRow(page, 'older')).toMatchObject({ hasBlob: false, hasData: false });
	await openLibraryImages(page);
	expect(await cardDecoded(page, 'older')).toBe(200);
	await closeLibrary(page);
	await openWorkspaceData(page);
	const dialog = page.getByRole('dialog', { name: 'Settings' });
	await expect(dialog.getByText('Backup from the storage move')).toBeVisible({ timeout: 15_000 });
	const download = page.waitForEvent('download');
	await dialog.getByRole('button', { name: 'Download the backup from the storage move' }).click();
	const zip = await JSZip.loadAsync(fs.readFileSync(await (await download).path()));
	expect(zip.file('workspace.json'), 'the backup is a workspace zip Restore reads').not.toBeNull();
	expect(Object.keys(zip.files).some((f) => f.startsWith('media/')), 'and it carries the photo').toBe(true);
});

test('the move-back puts a vault photo back in its row, and it still draws @crosswidth @webkit-tablet @gecko', async ({ page }) => {
	// The undo path for vault slice 2 (media-vault.ts MEDIA_DIRECTION): a release that runs the move-back, then the
	// code revert. `lattice-media-storage: rows` turns the way back on for this browser.
	await gotoStudio(page);
	await openLibraryImages(page);
	await addPhoto(page, 'Window.png', { w: 180, h: 90 });
	await expect(page.locator('[data-media-card="window"]')).toBeVisible();
	const path = (await rawRow(page, 'window'))?.vault;
	expect(path, 'saved into the vault first').toMatch(/^Library\/Images\//);
	await page.evaluate(() => localStorage.setItem('lattice-media-storage', 'rows'));
	await page.reload();
	// The move-back runs at the first idle moment after boot: wait for its result, not for a duration (#32).
	await expect.poll(async () => (await rawRow(page, 'window'))?.vault ?? 'moved back', { timeout: 30_000 }).toBe('moved back');
	const back = await rawRow(page, 'window');
	expect(back?.hasBlob || back?.hasData, 'the row holds its bytes again').toBe(true);
	const fileLeft = await page.evaluate(async (p) => {
		const db: IDBDatabase = await new Promise((res, rej) => {
			const r = indexedDB.open('lattice-vault');
			r.onsuccess = () => res(r.result);
			r.onerror = () => rej(r.error);
		});
		const rec = await new Promise<{ deleted?: boolean } | undefined>((res) => {
			const q = db.transaction('entries').objectStore('entries').get(p as string);
			q.onsuccess = () => res(q.result);
		});
		db.close();
		return !!rec && !rec.deleted;
	}, path);
	expect(fileLeft, 'the vault file is removed').toBe(false);
	await openLibraryImages(page);
	expect(await cardDecoded(page, 'window')).toBe(180);
});
