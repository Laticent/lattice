import type { Page, Route } from '@playwright/test';
import { expect, gotoStudio, test, waitForStudioPaint } from './studio-fixture';

// THE LOADING COVER TAKES NO TAP AS A CANCEL. Present's first open loads its chunk, and a cover shows until it lands. On a
// slow phone an impatient second tap on Present lands on that cover, and it used to cancel the open it had started: the
// whole cover was one button (engineering/decisions/2026-08-23-studio-shell-decomposition.md §2). Cancel is now its own
// button, in the middle, away from the Present button, plus Escape. The chunk is held here until the test lets it go, so
// the cover is up for as long as the test needs: the wait is for that state, never a duration (HARD RULE #32).
test.use({ viewport: { width: 402, height: 874 } });

/** Hold every request for Present's chunk until `release()`; the idle warm-up and the click share it. */
async function holdPresentChunk(page: Page) {
	const held: Route[] = [];
	let released = false;
	await page.route(/\/_astro\/PresentOverlay\.[^/]*\.js/, (route) => (released ? route.continue() : held.push(route)));
	return {
		release: async () => {
			released = true;
			for (const r of held.splice(0)) await r.continue();
		},
	};
}

const cover = (page: Page) => page.getByText('Loading Present…', { exact: true });

test('@webkit-phone a second tap on Present while it loads keeps the open, and Present opens', async ({ page }) => {
	const chunk = await holdPresentChunk(page);
	await gotoStudio(page);
	await waitForStudioPaint(page);
	const present = page.getByRole('button', { name: 'Present', exact: true });
	const box = await present.boundingBox();
	expect(box).not.toBeNull();
	const at = { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
	await page.touchscreen.tap(at.x, at.y);
	await expect(cover(page)).toBeVisible();
	// The impatient second tap, on the same spot: it lands on the cover.
	await page.touchscreen.tap(at.x, at.y);
	await expect(cover(page)).toBeVisible();
	await chunk.release();
	await expect(page.getByRole('dialog', { name: 'Present' })).toBeVisible({ timeout: 30000 });
});

test('@webkit-phone the cover offers Cancel away from the Present button, and Cancel closes it', async ({ page }) => {
	await holdPresentChunk(page);
	await gotoStudio(page);
	await waitForStudioPaint(page);
	const present = page.getByRole('button', { name: 'Present', exact: true });
	const p = await present.boundingBox();
	await present.tap();
	await expect(cover(page)).toBeVisible();
	const cancel = page.getByRole('button', { name: 'Cancel opening Present' });
	const c = await cancel.boundingBox();
	expect(p && c).toBeTruthy();
	// No overlap: a tap aimed at Present can never be a tap on Cancel.
	const apart = !p || !c || c.x >= p.x + p.width || c.x + c.width <= p.x || c.y >= p.y + p.height || c.y + c.height <= p.y;
	expect(apart).toBe(true);
	await cancel.tap();
	await expect(cover(page)).toBeHidden();
	await expect(page.getByRole('dialog', { name: 'Present' })).toHaveCount(0);
});

test('@webkit-phone Escape closes the cover', async ({ page }) => {
	await holdPresentChunk(page);
	await gotoStudio(page);
	await waitForStudioPaint(page);
	await page.getByRole('button', { name: 'Present', exact: true }).tap();
	await expect(cover(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(cover(page)).toBeHidden();
});
