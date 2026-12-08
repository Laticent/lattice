import { NOTIFY_ACTION_EVENT } from '../src/lib/notify';
import { expect, gotoStudio, noticeTexts, test } from './studio-fixture';

// TOASTS NEVER TAKE A SPEC'S CLICK (lib/notify.ts "Record mode", e2e/notices.ts). Every context the suite opens
// starts with `lattice-notices: record` (e2e/storage-pin.ts), so a notice raised mid-test is logged and nothing is
// drawn over the next control. This plants an Undo notice and checks that no toast reaches the page, thirty frames
// after the log has it (Sonner draws a toast a macrotask after its raise). With toasts drawn, the card is in the page
// by then: the failing arm, run by hand with `test.use({ storageState: RENDER_NOTICES })` and without the log poll (a
// page that draws its toasts keeps no log).

test('@smoke a notice raised in the Studio is logged and draws nothing', async ({ page }) => {
	await gotoStudio(page);
	await page.evaluate((type) => {
		window.dispatchEvent(new CustomEvent(type, { cancelable: true, detail: { message: 'A planted notice', opts: { label: 'Undo', onClick: () => {} } } }));
	}, NOTIFY_ACTION_EVENT);
	await expect.poll(() => noticeTexts(page)).toContain('A planted notice');
	// Thirty frames, counted, not timed (#32): a drawn card is in the page well inside them (the failing arm).
	await page.evaluate(() => new Promise<void>((done) => { let n = 30; const f = () => (--n <= 0 ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
	// Read once: a retrying `toHaveCount(0)` would pass when a drawn card's 6 s dwell ran out.
	expect(await page.locator('[data-sonner-toast]').count(), 'a logged notice draws no toast').toBe(0);
});
