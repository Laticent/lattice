// @critical: present: details and narration
import { pauseFrames } from './frame-clock';
import { GUIDE_DECK, marksOf, proportionMisses, readToEnd, recordMarks } from './guide-marks';
import { enterPresent, expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// THE GUIDE'S MARKS IN PROPORTION, on Present's Stage window: the surface the ROOM sees (owner, 2026-12-18: "Size of
// the slide and the resolution of the screen should not matter"; engineering/decisions/2026-12-18-guide-proportional-
// marks.md). The console's twin is present-guide-proportion.spec.ts, and the oracle is shared (`guide-marks.ts`).
//
// While a Stage is open the Guide draws there, not on the console: the slide is the Stage document's own section,
// fitted to the window by a transform, so the unit is that section's painted width over its layout width
// (`slideScale`). The console stays at 1440 x 900 and the Stage window is sized like a projector, a laptop and a
// phone. Each mark must keep its gesture, place and stroke as a share of the slide, no ring or box may cut a word,
// and the hand must be 28 x max(unit, 0.6) px. The context's clock is fake and stepped frame by frame (HARD RULE
// #32); the popup shares it, so the console's reader and the Stage's ink move on the same virtual time.

test.describe.configure({ timeout: 300_000 });

const STAGES: [number, number][] = [
	[1280, 720],
	[2560, 1440],
	[390, 844],
];

test('Stage: every Guide mark keeps its gesture, place, stroke and hand at any Stage window size', async ({ browser }) => {
	const runs: { size: string; marks: Awaited<ReturnType<typeof marksOf>> }[] = [];
	for (const [w, h] of STAGES) {
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		const page = await ctx.newPage();
		await page.clock.install();
		await gotoStudio(page);
		await setEditorContent(page, GUIDE_DECK);
		const dialog = await enterPresent(page);
		// A >= md affordance (a phone has no second screen to stage onto): a narrower project skips, as `openStage` does.
		const launcher = dialog.getByRole('button', { name: 'Stage' });
		test.skip((await launcher.count()) === 0, 'the Stage is not offered below the md breakpoint');
		const popup = ctx.waitForEvent('page');
		await launcher.click();
		const stage = await popup;
		await expect(stage.locator('html')).toHaveAttribute('data-stage-ready', '');
		await stage.setViewportSize({ width: w, height: h });
		// The Stage refits to its new size: the shown slide's painted width is the window's 16:9 fit.
		const fit = Math.min(w, (h * 16) / 9);
		await expect
			.poll(() =>
				stage.evaluate(() => {
					const sec = Array.from(document.querySelectorAll<HTMLElement>('#fey-film .feybon > section')).find((s) => s.style.visibility !== 'hidden');
					return sec ? Math.round(sec.getBoundingClientRect().width) : 0;
				}),
			)
			.toBeGreaterThan(fit - 2);
		await dialog.getByRole('button', { name: /^Highlight (on|off)/ }).click();
		await expect(stage.locator('.vetrina-cursor')).toHaveCount(1);
		// Present opens where the editor is, which `setEditorContent` leaves on the LAST slide. The rail's slide buttons
		// went to the Stage with the rail, so the console steps back.
		await dialog.getByRole('button', { name: 'Previous slide' }).click();
		await expect(dialog.getByText('1 / 2')).toBeVisible();
		await pauseFrames(page);
		await recordMarks(stage, 'stage');
		// Both slides are read in about 22 s of virtual time; step until the reader is done (`readToEnd`).
		await readToEnd(page, dialog);
		runs.push({ size: `Stage ${w}x${h}`, marks: await marksOf(stage) });
		await ctx.close();
	}
	expect(runs[0].marks.length, 'the Guide drew no ink on the Stage').toBeGreaterThanOrEqual(3);
	expect(new Set(runs[0].marks.map((m) => m.kind)).size, `one kind of mark only: ${runs[0].marks.map((m) => m.kind)}`).toBeGreaterThanOrEqual(2);
	const misses = proportionMisses(runs);
	expect(misses, `${misses.length} marks changed with the Stage's size:\n  ${misses.join('\n  ')}`).toEqual([]);
});
