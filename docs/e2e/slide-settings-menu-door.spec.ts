// @critical: deck and slide settings
import { layoutSettled } from './barriers';
import { CHROME, expect, gotoStudio, test } from './studio-fixture';

// THE ⋯ MENU'S "SLIDE SETTINGS", the door the editor bar moves Slide settings to once it cannot hold the button
// (StudioShell `moreFit >= 2 && compact`; the bar's fit is `useRowFit`). At 820px the editor pane is about 375px wide, so
// this is the tablet's door. `openSlideSettings` used to press it and now goes through the command palette, so this
// test keeps the door itself covered (#4115).

test('at 820px the editor bar\'s ⋯ menu opens Slide settings in the slide scope', async ({ page }) => {
	await gotoStudio(page);
	await page.setViewportSize({ width: 820, height: 1180 });
	await layoutSettled(page);
	const bar = page.locator('#studio-pane-editor [data-slot="edit-bar"]');
	// The precondition, read rather than assumed: the bar has moved Slide settings into its ⋯ menu at this width.
	await expect.poll(async () => Number(await bar.getAttribute('data-fit')), { message: 'the bar keeps Slide settings in its ⋯ menu at 820px' }).toBeGreaterThanOrEqual(2);
	await bar.getByRole('button', { name: CHROME.editorMore, exact: true }).click();
	await page.getByRole('menuitem', { name: CHROME.slideSettings, exact: true }).click();
	await expect(page.getByRole('tablist', { name: 'Slide settings sections' }).filter({ visible: true })).toHaveCount(1);
});
