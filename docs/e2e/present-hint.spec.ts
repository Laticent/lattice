import { ACTION_DURATION } from '../src/lib/notify';
import { FRAME_MS, pauseFrames, stepFramesUntil } from './frame-clock';
import { RENDER_NOTICES } from './storage-pin';
import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// PRESENT'S FIRST-RUN GESTURE CUE leaves on its own and stays out of tests (owner, 2026-12-18: "this … swipe pill
// should disappear after a few seconds and like toast we should be able to disable it during testing").
//   · It fades after ACTION_DURATION (a toast with a button's dwell) and after the first navigation.
//   · It obeys the toast switch (lib/notify.ts `noticesRecorded`): under the suite's storage pin it never draws.
// The unit file (present-hint.test.tsx) pins the seen flag; this pins the real overlay in a real browser.
// Failing arm (desktop, run 2026-12-18 against main's PresentOverlay): the dwell test fails (the cue waits for its X)
// and the switch test fails (the cue draws under the record pin). The navigation test passes on main too: it pins a
// behavior this change must keep.

const deck = `---
marp: true
theme: indaco
---

# One

---

# Two
`;

const tip = (page: import('@playwright/test').Page) => page.locator('[data-smoke="tip"]');

/** A phone opens on Preview with no editor on screen, so it presents the sample deck; wider, the two-slide deck. */
const phone = (page: import('@playwright/test').Page) => (page.viewportSize()?.width ?? 1440) < 600;
const presentButton = (page: import('@playwright/test').Page) => page.locator('button:visible', { hasText: /^Present$/ }).first();

async function present(page: import('@playwright/test').Page) {
	await gotoStudio(page);
	if (!phone(page)) await setEditorContent(page, deck);
	await presentButton(page).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog).toBeVisible();
	return dialog;
}

test.describe('with notices drawn', () => {
	test.use({ storageState: RENDER_NOTICES });

	test('@crosswidth @webkit-phone @webkit-tablet @gecko the cue leaves on its own after a toast\'s dwell', async ({ page }, testInfo) => {
		await page.clock.install();
		await gotoStudio(page);
		if (!phone(page)) await setEditorContent(page, deck);
		// Stop the page clock BEFORE Present opens, so the dwell is virtual time from the cue's first frame: the same on
		// a loaded runner as on an idle one (#32). pauseFrames re-aims a pause the runner was too slow for.
		await pauseFrames(page);
		await presentButton(page).click();
		const frames = await stepFramesUntil(page, async () => (await tip(page).count()) > 0, 600, 4);
		expect(frames, 'the cue appeared').toBeLessThan(600);
		await expect(tip(page)).toBeVisible();
		await page.screenshot({ path: testInfo.outputPath('present-hint-shown.png') });
		const slide = page.locator('[aria-label="Presented slide"]').first();
		const before = await slide.boundingBox();
		// The cue's timers started on the commit that drew it, at most `frames` frames ago.
		await page.clock.runFor(ACTION_DURATION - 200 - frames * FRAME_MS);
		await expect(tip(page), 'still up short of the dwell').toBeVisible();
		// Past the dwell and its 300 ms fade. React commits the unmount on a task the fake clock does not own, so step
		// frames until it lands, a few at most.
		await page.clock.runFor(500);
		const after = await stepFramesUntil(page, async () => (await tip(page).count()) === 0, 30);
		expect(after, 'gone after the dwell and its 300 ms fade').toBeLessThan(30);
		// Its band stays for the rest of the open, so the slide does not jump when it leaves (it moved 24 px at 390).
		expect(await slide.boundingBox(), 'the slide holds still as the cue leaves').toEqual(before);
		// A timeout hides it; it does not mark it seen (only the X or a navigation does).
		expect(await page.evaluate(() => localStorage.getItem('lattice-present-hint'))).toBeNull();
	});

	test('@crosswidth @webkit-phone @webkit-tablet @gecko the first navigation retires the cue for good', async ({ page }) => {
		const dialog = await present(page);
		await expect(tip(page)).toBeVisible();
		// The arrow key, the gesture the cue names (the on-screen arrows fold away at rest).
		await page.keyboard.press('ArrowRight');
		await expect(dialog.getByText(/^2 \/ \d+$/).first()).toBeAttached();
		await expect(tip(page)).toHaveCount(0);
		expect(await page.evaluate(() => localStorage.getItem('lattice-present-hint'))).toBe('1');
	});
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko under the suite\'s notice switch the cue never draws', async ({ page }) => {
	await present(page);
	// The cue's effect runs in the commit that opens the dialog; thirty frames after it, counted not timed (#32).
	await page.evaluate(() => new Promise<void>((done) => { let n = 30; const f = () => (--n <= 0 ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
	// Read once: a retrying `toHaveCount(0)` would pass once a drawn cue's dwell ran out.
	expect(await tip(page).count(), 'the record pin keeps the cue off').toBe(0);
});
