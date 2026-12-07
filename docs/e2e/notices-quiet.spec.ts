import { NOTIFY_ACTION_EVENT } from '../src/lib/notify';
import { expect, gotoStudio, noticeTexts, test } from './studio-fixture';

// TOASTS NEVER TAKE A SPEC'S CLICK (lib/notify.ts "Record mode", e2e/notices.ts). Every context the suite opens
// starts with `lattice-notices: record` (e2e/storage-pin.ts), so a notice raised mid-test is logged and nothing is
// drawn over the next control. This plants an Undo notice where the Studio's toaster draws it (bottom-center, above
// the slide strip) and clicks the editor right under it. With toasts drawn the pill takes that pointer: the failing
// arm, run by hand with `test.use({ storageState: RENDER_NOTICES })`.

test('@smoke a notice raised over the editor leaves its click to the editor', async ({ page }) => {
	await gotoStudio(page);
	const editor = page.getByLabel('Deck source');
	await expect(editor).toBeVisible();
	await page.evaluate((type) => {
		window.dispatchEvent(new CustomEvent(type, { cancelable: true, detail: { message: 'A planted notice', opts: { label: 'Undo', onClick: () => {} } } }));
	}, NOTIFY_ACTION_EVENT);
	await expect.poll(() => noticeTexts(page)).toContain('A planted notice');
	// Where the pill's middle would be: the Studio's toaster sits `24px + --studio-toast-lift` above the window's
	// bottom (StudioShell `<Toaster offset>`), and a one-line pill is 58 px tall (measured at 1440 x 900).
	const spot = await page.evaluate(() => {
		const lift = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--studio-toast-lift')) || 0;
		return { x: window.innerWidth / 2 - 120, y: window.innerHeight - 24 - lift - 29 };
	});
	const box = await editor.boundingBox();
	if (!box) throw new Error('the editor has no box');
	expect(spot.x > box.x && spot.x < box.x + box.width && spot.y > box.y && spot.y < box.y + box.height, `the pill's spot ${JSON.stringify(spot)} lies on the editor ${JSON.stringify(box)}`).toBe(true);
	// What a pointer at that spot reaches, read once: a click there would retry until the pill's 6 s dwell ran out,
	// which hides the cost this file exists to remove.
	expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[aria-label="Deck source"]') != null, spot), 'the editor, not a toast, takes a pointer at the spot').toBe(true);
	await editor.click({ position: { x: spot.x - box.x, y: spot.y - box.y } });
	await expect(editor).toBeFocused();
});
