import { expect, gotoStudio, livePreview, setEditorContent, test } from './studio-fixture';

// THE PREVIEW DOES NOT WAIT ON A FRAME THAT NEVER COMES (frame-scheduler.ts `RAF_BACKSTOP_MS`). WebKit pauses
// requestAnimationFrame for a page it treats as hidden or occluded, and a loaded runner can starve it; the live preview
// used to queue an edit's render on the next frame and nothing else, so it kept the last slide it drew for good. Here the
// Studio page stops handing out frames after the first slide lands, and the next edit must still reach the preview.
// Before the backstop this failed on every engine: the render gate stayed at the previous render's 6 (done).
test('an edit reaches the preview when the page stops handing out animation frames @crosswidth @webkit-tablet @gecko', async ({ page }) => {
	// Type at desktop width, where the editor is on screen beside the preview, then look at the project's own box: on a
	// phone the preview is its own pane, and showing it again goes through the same scheduler (collage-lightbox.spec.ts).
	// Not on `webkit-phone`: with an iPhone user agent CodeMirror applies a typed replacement on a later frame, so with frames
	// stopped the editor itself drops the edit (one stray character, 41 against 40), a state a hidden iPhone page cannot reach
	// because it takes no typing. WebKit runs here on `webkit-tablet`, and the phone layout on `mobile`.
	const target = page.viewportSize() ?? { width: 1440, height: 900 };
	const desk = { width: 1440, height: 900 };
	await page.setViewportSize(desk);
	await gotoStudio(page);
	const preview = livePreview(page);
	await setEditorContent(page, '---\ntheme: indaco\n---\n\n## Before the stop\n');
	await page.setViewportSize(target);
	await expect(preview.locator('h2').first()).toHaveText('Before the stop');
	await page.evaluate(() => {
		window.requestAnimationFrame = () => 0;
	});
	await page.setViewportSize(desk);
	await setEditorContent(page, '---\ntheme: indaco\n---\n\n## After the stop\n');
	await page.setViewportSize(target);
	await expect(preview.locator('h2').first()).toHaveText('After the stop');
});
