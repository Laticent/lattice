import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { confirmPhotoFormat } from './photo-format';
import { CHROME, expect, gotoStudio, recordToasts, setEditorContent, shareExport, test } from './studio-fixture';

// A Library photo whose bytes cannot be read must reach an exported file as the drawn stand-in, and be NAMED on the
// Share sheet (#3692). Two ways the bytes go missing, each forced in the real browser storage and then read cold after
// a fresh load, so no cache in the tab holds the photo:
//   - the vault file is gone (storage evicted it): the vault read fails, `hydrate` gets an empty blob;
//   - a row that holds its own bytes holds none (a 0-byte save in the 'rows' direction).
// FALSIFIABLE: on `main` (773cd429) both cases fail. The file already draws the stand-in there (measured: the exported
// <img> src is the svg stand-in, and no empty `base64,` picture is written), but the toast says only "Webpage ready",
// so the stand-in in the file is a surprise. The file assertions guard against an export that ships a 0-byte picture.
test.describe.configure({ timeout: 300_000 });

const onEveryEngine = (title: string, body: (fixtures: { page: Page }) => Promise<void>) => {
	for (const tag of [' @gecko', ' @webkit-tablet']) test(`${title}${tag}`, body);
};

async function addPhoto(page: Page, fileName: string) {
	await page.evaluate(async (name) => {
		const c = document.createElement('canvas');
		c.width = 320;
		c.height = 180;
		const g = c.getContext('2d') as CanvasRenderingContext2D;
		g.fillStyle = 'rgb(16,160,90)';
		g.fillRect(0, 0, 320, 180);
		const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b as Blob), 'image/png'));
		const dt = new DataTransfer();
		dt.items.add(new File([blob], name, { type: 'image/png' }));
		const input = document.querySelector('[data-testid="library-import-input"]') as HTMLInputElement;
		input.files = dt.files;
		input.dispatchEvent(new Event('change', { bubbles: true }));
	}, fileName);
	await confirmPhotoFormat(page, 'Keep original');
}

/** Run `fn` over the stored asset row named `name` in the Workbench database, and write back what it returns. */
async function rewriteRow(page: Page, name: string, how: 'drop-vault-file' | 'empty-inline') {
	const outcome = await page.evaluate(
		async ({ name, how }) => {
			const open = (db: string) =>
				new Promise<IDBDatabase>((res, rej) => {
					const r = indexedDB.open(db);
					r.onsuccess = () => res(r.result);
					r.onerror = () => rej(r.error);
				});
			const req = <T,>(r: IDBRequest<T>) =>
				new Promise<T>((res, rej) => {
					r.onsuccess = () => res(r.result);
					r.onerror = () => rej(r.error);
				});
			const wb = await open('lattice-workbench');
			const rows = (await req(wb.transaction('assets').objectStore('assets').getAll())) as Array<Record<string, unknown>>;
			const row = rows.find((r) => r.name === name);
			if (!row || typeof row.vault !== 'string') return `no vault row named ${name}`;
			if (how === 'empty-inline') {
				const { vault: _v, vaultId: _i, blob: _b, ...rest } = row;
				await req(wb.transaction('assets', 'readwrite').objectStore('assets').put({ ...rest, data: new ArrayBuffer(0) }));
				wb.close();
				return 'emptied';
			}
			wb.close();
			// The vault's index names the blob by its sha256; remove that blob where the vault keeps blobs.
			const vdb = await open('lattice-vault');
			const entry = (await req(vdb.transaction('entries').objectStore('entries').get(row.vault))) as { sha256?: string } | undefined;
			vdb.close();
			const sha = entry?.sha256;
			if (!sha) return `no vault entry for ${row.vault}`;
			try {
				const top = await navigator.storage.getDirectory();
				const dir = await (await (await top.getDirectoryHandle('lattice-vault')).getDirectoryHandle('blobs')).getDirectoryHandle(sha.slice(0, 2));
				await dir.removeEntry(sha);
				return 'removed from OPFS';
			} catch {
				const bdb = await open('lattice-vault-blobs');
				await req(bdb.transaction('blobs', 'readwrite').objectStore('blobs').delete(sha));
				bdb.close();
				return 'removed from IndexedDB';
			}
		},
		{ name, how },
	);
	expect(outcome, 'the photo was broken in storage').toMatch(/^(emptied|removed from)/);
}

async function openLibraryImages(page: Page) {
	await page.getByRole('button', { name: CHROME.library }).click();
	await page.getByRole('tab', { name: 'Media', exact: true }).click();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'Images' }).click();
}

for (const [how, label] of [
	['drop-vault-file', 'whose vault file is gone'],
	['empty-inline', 'whose own bytes are empty'],
] as const) {
	onEveryEngine(`a photo ${label} exports as the stand-in and is named, never as a 0-byte picture`, async ({ page }) => {
		const name = how === 'drop-vault-file' ? 'lost-file' : 'empty-row';
		await gotoStudio(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await openLibraryImages(page);
		await addPhoto(page, `${name}.png`);
		await expect(page.locator(`[data-media-card="${name}"]`)).toBeVisible();
		await rewriteRow(page, name, how);

		// Cold: a fresh load, so the tab holds no copy of the photo and the export must read storage.
		await gotoStudio(page);
		const toasts = await recordToasts(page);
		await setEditorContent(page, `# Unreadable\n\n![A green probe](asset:${name})\n`);
		await expect(page.locator('[aria-label="Live deck preview"] iframe.live').contentFrame().locator('img[alt="A green probe"]').first()).toBeAttached({ timeout: 30_000 });
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		await expect(page.getByRole('dialog')).toBeVisible();
		const pending = page.waitForEvent('download', { timeout: 240_000 });
		await shareExport(page, 'webpage');
		const path = (await (await pending).path()) as string;

		await expect.poll(toasts, { message: 'a toast that names the photo', timeout: 30_000 }).toContainEqual(expect.stringMatching(new RegExp(`“${name}” could not be shown`)));
		const html = readFileSync(path, 'utf8');
		const tag = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).find((t) => /alt="A green probe"/.test(t));
		expect(tag, 'an <img> for the photo').toBeTruthy();
		const src = /\ssrc="([^"]*)"/.exec(tag as string)?.[1] ?? '';
		expect(src, 'the stand-in, drawn').toMatch(/^data:image\/svg\+xml/);
		expect(html, 'never a 0-byte picture').not.toContain('base64,"');
	});
}
