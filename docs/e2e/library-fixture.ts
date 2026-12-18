// The Library's Media shelf, driven the way a person drives it: add a generated test photo (never a personal one), open
// the Images filter, and close the Library at every width. Shared by the specs that keep photos (HARD RULE #15).
import type { Page } from '@playwright/test';
import { confirmPhotoFormat } from './photo-format';
import { CHROME, expect } from './studio-fixture';

export async function addPhoto(page: Page, name: string, o: { w?: number; h?: number; noise?: boolean } = {}) {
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

export async function openLibraryImages(page: Page) {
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
export async function closeLibrary(page: Page) {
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
