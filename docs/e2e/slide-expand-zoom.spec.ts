import { expect, type Page, test } from '@playwright/test';

// ZOOM IN THE HOME PAGE'S EXPAND VIEW (#3765).
//
// On a portrait phone the expand dialog is no wider than the frame it opened from, so a slide's
// text stayed about 4px tall. The dialog now carries the Studio's own pinch zoom
// (lib/preview-zoom.ts). Two things make that real, and both are checked in a real browser:
//   1. The gesture reaches the zoom surface. The slide is an iframe, and touches over an iframe
//      go to ITS document, not the page; the dialog turns the iframe's pointer events off. A pinch
//      made over the slide must zoom it (the "Fit the slide" control appears) and Fit returns it.
//   2. A trackpad pinch (Ctrl + wheel) does the same at every width.
// Tagged @parity: desktop, and the touch projects at 1440, 820 and 390 (playwright.config.ts).
// The phone cue ("Expand" on the frame's button) is checked where the pointer is coarse.

// The venue scene's first frame: the home page's one live slide (home story, #3783). Its island loads
// its body when it nears the viewport, so the scene's headline is scrolled to first.
const FRAME_BUTTON = 'Expand the slide: Before · one slide';
const SCENE = 'Find out tonight, not in the room.';

async function openExpanded(page: Page) {
	await page.goto('/');
	// The expand listener is an island hydrated at idle; a click before it hydrates opens nothing.
	// Astro drops the island's `ssr` attribute once it has hydrated: that is the signal (#32).
	await expect(page.locator('astro-island[component-url*="SlideExpand"]')).not.toHaveAttribute('ssr', /.*/);
	await page.getByRole('heading', { name: SCENE }).scrollIntoViewIfNeeded();
	const button = page.getByRole('button', { name: FRAME_BUTTON });
	await button.scrollIntoViewIfNeeded();
	await button.click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toBeVisible();
	const view = dialog.locator('.slide-zoom');
	await expect(view).toBeVisible();
	const box = await view.boundingBox();
	expect(box).not.toBeNull();
	return { dialog, box: box as NonNullable<typeof box> };
}

test('@parity a pinch over the expanded slide zooms it; Fit returns it', async ({ page }) => {
	test.skip(!test.info().project.use.hasTouch, 'this project models a device with no touchscreen');
	const { dialog, box } = await openExpanded(page);
	const cdp = await page.context().newCDPSession(page);
	const cx = box.x + box.width / 2;
	const cy = box.y + box.height / 2;
	const pt = (x: number) => ({ x, y: cy, radiusX: 12, radiusY: 12, force: 1 });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(cx - 20), pt(cx + 20)] });
	for (let i = 1; i <= 6; i++) {
		const half = 20 + (70 * i) / 6;
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(cx - half), pt(cx + half)] });
	}
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

	const fit = dialog.getByRole('button', { name: 'Fit the slide' });
	await expect(fit).toBeVisible();
	await fit.click();
	await expect(fit).toHaveCount(0);
});

test('@parity a trackpad pinch (Ctrl + wheel) zooms the expanded slide', async ({ page }) => {
	const { dialog, box } = await openExpanded(page);
	const cdp = await page.context().newCDPSession(page);
	// modifiers bitmask: Alt=1, Ctrl=2, Meta=4, Shift=8.
	await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x + box.width / 2, y: box.y + box.height / 2, deltaX: 0, deltaY: -240, modifiers: 2 });
	await expect(dialog.getByRole('button', { name: 'Fit the slide' })).toBeVisible();
});

test('@parity on a phone, the frame button says "Expand"', async ({ page }) => {
	const { width } = page.viewportSize() ?? { width: 0 };
	test.skip(!test.info().project.use.hasTouch || width > 640, 'the worded cue is for a touch phone only');
	await page.goto('/');
	await page.getByRole('heading', { name: SCENE }).scrollIntoViewIfNeeded();
	const button = page.getByRole('button', { name: FRAME_BUTTON });
	await button.scrollIntoViewIfNeeded();
	const cue = await button.evaluate((el) => getComputedStyle(el, '::before').content);
	// The visible word sits inside the accessible name (WCAG 2.5.3, Label in Name).
	expect(cue).toBe('"Expand"');
	await expect(button).toHaveAccessibleName(/^Expand/);
});

// THE WHOLE SLIDE FITS. The dialog's width is computed from the window's height so nothing scrolls; the shared dialog's own
// height cap cut the slide's last 16px on a sideways phone (#4421).
for (const [width, height] of [[844, 390], [1440, 620]] as const)
	test(`the expanded slide fits whole at ${width}x${height}, with nothing to scroll`, async ({ page }) => {
		test.skip(test.info().project.name !== 'desktop', 'sets its own two sizes');
		await page.setViewportSize({ width, height });
		const { dialog } = await openExpanded(page);
		await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined))));
		const fit = await dialog.evaluate((el) => {
			const slide = (el.querySelector('.slide-zoom') as HTMLElement).getBoundingClientRect();
			const box = el.getBoundingClientRect();
			return { hidden: el.scrollHeight - el.clientHeight, slideBottom: slide.bottom, top: box.top, bottom: box.bottom, window: window.innerHeight };
		});
		expect(fit.hidden, 'nothing is cut off').toBeLessThanOrEqual(0);
		expect(fit.slideBottom).toBeLessThanOrEqual(fit.bottom);
		expect(fit.top).toBeGreaterThanOrEqual(0);
		expect(fit.bottom).toBeLessThanOrEqual(fit.window);
	});
