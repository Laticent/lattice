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
// behavior this change must keep. Its close-and-reopen step fails (the Studio breaks on close) with the visibility
// effect placed after Present's closed early return.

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
		// Close and open again: the tip stays retired, and Present renders the same hooks closed and open (a hook placed
		// after its closed early return broke that, and nothing else here closes Present).
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await presentButton(page).click();
		await expect(dialog).toBeVisible();
		expect(await tip(page).count(), 'retired for good').toBe(0);
		expect(errors, 'no render error across close and reopen').toEqual([]);
	});
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko under the suite\'s notice switch the cue never draws', async ({ page }) => {
	await present(page);
	// The cue's effect runs in the commit that opens the dialog; thirty frames after it, counted not timed (#32).
	await page.evaluate(() => new Promise<void>((done) => { let n = 30; const f = () => (--n <= 0 ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
	// Read once: a retrying `toHaveCount(0)` would pass once a drawn cue's dwell ran out.
	expect(await tip(page).count(), 'the record pin keeps the cue off').toBe(0);
});

// IMMERSIVE: on a phone turned sideways the tip shows only while the floating chrome is away, and the chrome stays up
// for its first 2.8 s. The dwell starts when the tip is first on screen, so it gets its full 6 s there too (the card
// grader's finding, 2026-12-18: a clock started at open left it about 3 s). Failing arm (webkit-phone, against
// 4f8eee5's hook, whose clock started at open): the tip was already gone before the chrome hid.
test.describe('immersive, with notices drawn', () => {
	test.use({ storageState: RENDER_NOTICES });

	test('@webkit-phone on a phone turned sideways, the tip gets its whole dwell once the chrome hides', async ({ page }) => {
		await page.clock.install();
		// Sideways BEFORE Present opens, so it opens immersive with the chrome up and the tip never on screen yet. The
		// landscape Studio is the cinema view, with no Present button: the command palette opens it.
		await page.setViewportSize({ width: 852, height: 393 });
		await gotoStudio(page);
		await page.keyboard.press('ControlOrMeta+k');
		await page.keyboard.type('Present');
		const option = page.getByRole('option', { name: /^Present/ }).first();
		await expect(option).toBeVisible();
		// Stop the clock BEFORE Present opens: the chrome hides 2.8 s after open, and on a loaded runner more real time
		// than that passed between the open and a later pause (3 runs in 10 under 4 workers).
		await pauseFrames(page);
		await option.click();
		const dialog = page.getByRole('dialog', { name: 'Present' });
		// Present opens on timers the paused clock owns, so step frames until it is up.
		const opened = await stepFramesUntil(page, async () => (await dialog.count()) > 0, 600, 4);
		expect(opened, 'Present opened').toBeLessThan(600);
		const settled = await stepFramesUntil(page, async () => (await dialog.locator('[data-present-immersive]').count()) > 0 && (await dialog.getAttribute('data-settling')) == null && (await tip(page).count()) > 0, 600, 4);
		expect(settled, 'immersive, settled, with the tip mounted').toBeLessThan(600);
		const wrapper = page.locator('[data-present-hint]');
		// On screen: mounted, and neither hidden behind the chrome nor fading. Read once per step, never waited on.
		const shown = async () => (await wrapper.count()) > 0 && !/\binvisible\b|\bopacity-0\b/.test((await wrapper.getAttribute('class')) ?? 'invisible');
		expect(await wrapper.count(), 'the tip is mounted, waiting for the chrome to hide').toBe(1);
		expect(await shown(), 'hidden while the chrome is up').toBe(false);
		// The chrome hides 2.8 s after the last touch; step until it has, and the tip is on screen.
		const hid = await stepFramesUntil(page, shown, 400, 4);
		expect(hid, 'the tip appeared once the chrome hid').toBeLessThan(400);
		await page.screenshot({ path: test.info().outputPath('present-hint-immersive.png') });
		await page.clock.runFor(ACTION_DURATION - 500);
		expect(await shown(), 'still up 0.5 s short of a full dwell after it appeared').toBe(true);
		await page.clock.runFor(1000);
		const after = await stepFramesUntil(page, async () => (await tip(page).count()) === 0, 30);
		expect(after, 'gone after its dwell').toBeLessThan(30);
	});
});
