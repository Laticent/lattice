// @critical: present: details and narration
import { expect, type Page, test } from '@playwright/test';
import { pauseFrames } from './frame-clock';

// `pauseFrames` UNDER A SLOW RUNNER. The page's clock runs in real time between the helper's read and its pause, and at a load
// average of 23 that gap passed the helper's fixed two seconds: present-beat.spec.ts:81 failed with "Cannot fast-forward to
// the past" (1 run in 60, 2026-12-07). Here the gap is made certain, not hoped for: the pause reaches the page 2.5 s late.

/** The same page, with every `clock.pauseAt` delivered `lateMs` late, as a loaded runner delivers it. */
function late(page: Page, lateMs: number): Page {
	const clock = new Proxy(page.clock, {
		get(target, key, receiver) {
			if (key !== 'pauseAt') return Reflect.get(target, key, receiver);
			return async (time: number | string | Date) => {
				await new Promise((r) => setTimeout(r, lateMs)); // flaky-ok: this wait IS the condition under test, a pause that arrives late
				return target.pauseAt(time);
			};
		},
	});
	return new Proxy(page, { get: (target, key, receiver) => (key === 'clock' ? clock : Reflect.get(target, key, receiver)) });
}

test('pauseFrames stops the clock even when the pause reaches the page after its first aim has passed', async ({ page }) => {
	await page.clock.install();
	await page.setContent('<p>clock</p>');
	await pauseFrames(late(page, 2_500));
	// Paused: the page's time moves only when the test moves it, and by exactly as much.
	const a = await page.evaluate(() => Date.now());
	await page.clock.runFor(16);
	expect(await page.evaluate(() => Date.now()) - a).toBe(16); // flaky-ok: a paused fake clock moves exactly as far as runFor moves it
});
