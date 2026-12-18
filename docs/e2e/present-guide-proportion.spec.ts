import { FRAME_MS, pauseFrames, stepFrame } from './frame-clock';
import { GUIDE_DECK, marksOf, proportionMisses, recordMarks } from './guide-marks';
import { expect, openPresentWithGuide, test } from './studio-fixture';

// THE GUIDE'S MARKS IN PROPORTION, on the Studio's own Present console (owner, 2026-12-18: "Size of the slide and the
// resolution of the screen should not matter"; engineering/decisions/2026-12-18-guide-proportional-marks.md).
//
// The console shows the slide as an iframe scaled into its card, so the Guide's unit is the frame's scale times the
// slide's (`guideCueFor`). The same deck is read at three window sizes on a fake clock stepped one frame at a time
// (HARD RULE #32). Each mark must be the same gesture, in the same place, with the same stroke, as a share of the slide
// card, at every size; no ring or box may cut a word; and the hand must be 28 x max(unit, 0.6) px. The oracle is
// shared with the Stage window's twin, stage-guide-proportion.spec.ts (`guide-marks.ts`).

test.describe.configure({ timeout: 240_000 });

test('Present: every Guide mark keeps its gesture, place, stroke and hand at any window size', async ({ browser }) => {
	const runs: { size: string; marks: Awaited<ReturnType<typeof marksOf>> }[] = [];
	for (const [w, h] of [
		[1440, 900],
		[960, 600],
		[2560, 1440],
	]) {
		const ctx = await browser.newContext();
		const page = await ctx.newPage();
		await page.setViewportSize({ width: w, height: h });
		await page.clock.install();
		const dialog = await openPresentWithGuide(page, GUIDE_DECK);
		// Present opens where the editor is, which `setEditorContent` leaves on the LAST slide.
		await dialog.getByRole('button', { name: 'Go to slide 1' }).click();
		await expect(dialog.getByText('1 / 2')).toBeVisible();
		await pauseFrames(page);
		await recordMarks(page, 'console');
		await dialog.getByRole('button', { name: 'Play the presentation' }).click();
		// Both slides are read well inside 45 s of virtual time; the chart is read last, so step it all.
		for (let i = 0; i < Math.ceil(45_000 / FRAME_MS); i++) await stepFrame(page);
		runs.push({ size: `${w}x${h}`, marks: await marksOf(page) });
		await ctx.close();
	}
	expect(runs[0].marks.length, 'the Guide drew no ink on Present').toBeGreaterThanOrEqual(3);
	expect(new Set(runs[0].marks.map((m) => m.kind)).size, `one kind of mark only: ${runs[0].marks.map((m) => m.kind)}`).toBeGreaterThanOrEqual(2);
	const misses = proportionMisses(runs);
	expect(misses, `${misses.length} marks changed with the window's size:\n  ${misses.join('\n  ')}`).toEqual([]);
});
