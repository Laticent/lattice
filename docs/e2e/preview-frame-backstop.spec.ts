import { expect, gotoStudio, livePreview, setEditorContent, test } from './studio-fixture';

// THE PREVIEW DOES NOT WAIT ON A FRAME THAT NEVER COMES (frame-scheduler.ts `RAF_BACKSTOP_MS`). WebKit pauses
// requestAnimationFrame for a page it treats as hidden or occluded, and a loaded runner can starve it; the live preview
// used to queue an edit's render on the next frame and nothing else, so it kept the last slide it drew for good. Here the
// Studio page stops handing out frames after the first slide lands, and the next edit must still reach the preview.
// Before the backstop this failed on every engine: the render gate stayed at the previous render's 6 (done).
for (const tag of ['', ' @webkit-tablet @gecko']) {
	test(`an edit reaches the preview when the page stops handing out animation frames${tag}`, async ({ page }) => {
		await gotoStudio(page);
		const preview = livePreview(page);
		await setEditorContent(page, '---\ntheme: indaco\n---\n\n## Before the stop\n');
		await expect(preview.locator('h2').first()).toHaveText('Before the stop');
		await page.evaluate(() => {
			window.requestAnimationFrame = () => 0;
		});
		await setEditorContent(page, '---\ntheme: indaco\n---\n\n## After the stop\n');
		await expect(preview.locator('h2').first()).toHaveText('After the stop');
	});
}
