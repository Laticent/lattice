import { expect, type Locator, type Page, test } from '@playwright/test';
import { drawnContrast } from './drawn-pixels';
import { controlReady, FIRST_PAINT_TIMEOUT } from './studio-fixture';

// ZOOM IN THE HOME PAGE'S EXPAND VIEW (#3765).
//
// On a portrait phone the expand dialog is no wider than the frame it opened from, so a slide's
// text stayed about 4px tall. The dialog now carries the Studio's own pinch zoom
// (lib/preview-zoom.ts). Two things make that real, and both are checked in a real browser:
//   1. The gesture reaches the zoom surface. The slide is an iframe, and touches over an iframe
//      go to ITS document, not the page; the dialog turns the iframe's pointer events off. A pinch
//      made over the slide must zoom it (the "Fit the slide" control appears) and Fit returns it.
//   2. A trackpad pinch (Ctrl + wheel) does the same at every width.
// And what stands in for a slide that could not be drawn: a card that says so, with a Retry button.
//   3. A reader can see the card. The loading placeholder is painted after it and once hid it whole, while a
//      press still reached the button, so the test reads the picture and not the page's own account of it.
//   4. The button takes its press. The layer that opens the view lies over it, and goes while the card is there.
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

test('@parity @gecko @webkit-tablet the keyboard zooms the expanded slide and moves it, and a mouse drag moves it', async ({ page }) => {
	const { dialog, box } = await openExpanded(page);
	const slide = dialog.locator('.slide-zoom > *').first();
	const at = () => slide.evaluate((el) => {
		const m = new DOMMatrix(getComputedStyle(el).transform);
		return { scale: m.a, x: Math.round(m.e), y: Math.round(m.f) };
	});
	const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];

	// At fit, a drag does nothing.
	await page.mouse.move(cx, cy);
	await page.mouse.down();
	await page.mouse.move(cx - 60, cy - 30);
	await page.mouse.up();
	expect(await at()).toEqual({ scale: 1, x: 0, y: 0 });

	await page.keyboard.press('+');
	await page.keyboard.press('+');
	await page.keyboard.press('+');
	const zoomed = await at();
	expect(zoomed.scale).toBeGreaterThan(1.5);
	await page.keyboard.press('-');
	expect((await at()).scale).toBeLessThan(zoomed.scale);
	await page.keyboard.press('+');

	await page.keyboard.press('ArrowRight');
	expect((await at()).x, 'the right arrow shows more of the right side').toBe(zoomed.x - 80);
	await page.keyboard.press('ArrowLeft');

	await page.mouse.move(cx, cy);
	await page.mouse.down();
	await page.mouse.move(cx - 60, cy - 30, { steps: 3 });
	await page.mouse.up();
	const dragged = await at();
	expect(Math.abs(dragged.x - (zoomed.x - 60))).toBeLessThanOrEqual(1);
	expect(Math.abs(dragged.y - (zoomed.y - 30))).toBeLessThanOrEqual(1);
	// Released: the pointer moves alone.
	await page.mouse.move(cx, cy);
	expect(await at()).toEqual(dragged);

	await page.keyboard.press('0');
	expect(await at()).toEqual({ scale: 1, x: 0, y: 0 });
	await expect(dialog.getByRole('button', { name: 'Fit the slide' })).toHaveCount(0);
});

test('@parity @gecko @webkit-phone on a phone held sideways, Fit the slide stays on screen and works', async ({ page }) => {
	await page.setViewportSize({ width: 852, height: 330 });
	const { dialog } = await openExpanded(page);
	await page.keyboard.press('+');
	const fit = dialog.getByRole('button', { name: 'Fit the slide' });
	await expect(fit).toBeInViewport({ ratio: 1 });
	const [button, close, title, slide] = await Promise.all([fit, dialog.getByRole('button', { name: 'Close' }), dialog.getByRole('heading'), dialog.locator('.slide-zoom')].map(async (l) => (await l.boundingBox()) as { x: number; y: number; width: number; height: number }));
	expect(title.x + title.width, 'the title ends before the button').toBeLessThanOrEqual(button.x);
	expect(button.x + button.width, 'the button ends before Close').toBeLessThanOrEqual(close.x);
	expect(button.y + button.height, 'the button ends above the slide').toBeLessThanOrEqual(slide.y);
	await fit.click();
	await expect(fit).toHaveCount(0);
});

test('@parity @gecko @webkit-tablet the Craft Lab’s enlarged slide takes the same drag and keys', async ({ page }) => {
	await page.goto('/craft/components/anatomy/');
	const open = page.getByRole('button', { name: /^Expand the slide:/ }).first();
	await open.scrollIntoViewIfNeeded();
	await controlReady(open);
	await open.click();
	const view = page.getByRole('dialog').locator('.slide-zoom');
	const slide = view.locator('iframe').first();
	await expect(slide).toBeVisible({ timeout: FIRST_PAINT_TIMEOUT });
	const scaleAndX = () => view.locator(':scope > *').first().evaluate((el) => {
		const m = new DOMMatrix(getComputedStyle(el).transform);
		return [m.a, Math.round(m.e)];
	});
	await page.keyboard.press('+');
	await page.keyboard.press('+');
	const [scale, x] = await scaleAndX();
	expect(scale).toBeGreaterThan(1.2);
	const box = (await view.boundingBox()) as NonNullable<Awaited<ReturnType<typeof view.boundingBox>>>;
	const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
	await page.mouse.move(cx, cy);
	await page.mouse.down();
	await page.mouse.move(cx - 40, cy, { steps: 3 });
	await page.mouse.up();
	expect(Math.abs((await scaleAndX())[1] - (x - 40)), 'the drag reached the slide').toBeLessThanOrEqual(1);
	// The press left the keys with the dialog.
	await page.keyboard.press('0');
	expect(await scaleAndX()).toEqual([1, 0]);
});

const THURSDAY = 'Slide two. They get it in seconds.';
/** Neither the file of baked slides nor the engine loads, so no slide on the page can be drawn. */
const BAKES = /\/home-bake\/bake\.json$/;
const ENGINE = /\/esm\/engine\.js(\?|$)/;

test('@parity a slide that cannot be drawn: a reader can see the card that says so, and its button', async ({ page }) => {
	// Still, so that a placeholder lying over the card is not half see-through at the moment of the picture.
	await page.emulateMedia({ reducedMotion: 'reduce' });
	for (const url of [BAKES, ENGINE]) await page.route(url, (route) => route.abort());
	await page.goto('/');
	/** The words and the button are drawn, whole, inside the box a slide would fill. */
	const readable = async (box: Locator) => {
		const [words, retry] = [box.getByRole('status'), box.getByRole('button', { name: 'Retry' })];
		await retry.scrollIntoViewIfNeeded();
		await expect(words).toContainText('This preview couldn’t render');
		// A box too short for the words shows the button alone, and keeps the words for a screen reader.
		const wordsShown = await words.evaluate((el) => el.clientWidth > 1);
		for (const part of wordsShown ? [words, retry] : [retry]) {
			await expect.poll(() => drawnContrast(page, part), 'the contrast of what is drawn there').toBeGreaterThan(3);
			const overflow = await part.evaluate((el) => {
				const [outer, inner] = [el.closest('.live-host')?.getBoundingClientRect(), el.getBoundingClientRect()];
				return outer ? Math.max(outer.top - inner.top, inner.bottom - outer.bottom, outer.left - inner.left, inner.right - outer.right) : 'no box';
			});
			expect(overflow, 'how far it reaches past the box, in pixels').toBeLessThanOrEqual(0);
		}
		return wordsShown;
	};
	const slot = (id: string) => page.locator(`[data-bake-id="${id}"] .live-host`);

	await page.getByRole('heading', { name: SCENE }).scrollIntoViewIfNeeded();
	expect(await readable(slot('venue-one'))).toBe(true);
	for (const id of ['venue-split-0', 'venue-split-1']) await readable(slot(id));
	await page.getByRole('heading', { name: THURSDAY }).scrollIntoViewIfNeeded();
	// The Thursday scene has a drawing of its slide in the page itself, so it keeps that and shows no card
	// (home-design-switch.spec.ts reads the drawing).
	await expect(slot('design-waterfall').locator('.nacre-failed')).toHaveCount(1);
	await expect(slot('design-waterfall').locator('.nacre-failed')).toBeHidden();

	// The close's screens are decoration, out of the reading order: no card, and no button to stop at.
	const decoration = page.locator('.cl-glass .nacre-failed');
	await page.locator('.cl-glass').first().scrollIntoViewIfNeeded();
	await expect(decoration.first()).toBeAttached();
	await expect(decoration.filter({ visible: true })).toHaveCount(0);

	// The expand view cannot draw the slide either, and says so.
	await expect(page.locator('astro-island[component-url*="SlideExpand"]')).not.toHaveAttribute('ssr', /.*/);
	await page.getByRole('button', { name: FRAME_BUTTON }).click();
	expect(await readable(page.getByRole('dialog').locator('.live-host'))).toBe(true);
});

// The venue scene's frame: the expand layer lies over the card's box (LiveFrame.tsx).
for (const [scene, id, slide] of [
	[SCENE, 'venue-one', 'The year in five numbers.'],
] as const) {
	test(`@parity a slide that cannot be drawn: its Retry button takes the press and draws it (${id})`, async ({ page, hasTouch }) => {
		// Neither the baked file nor the engine loads. The engine is let through once a Retry button has been
		// pressed, and not before: a render can ask for it again by itself (preview-engine-load-failure.spec.ts).
		await page.addInitScript(() => {
			addEventListener('click', (e) => ((e.target as Element).closest?.('.nacre-failed__retry') ? Object.assign(window, { retryPressed: true }) : 0), true);
		});
		await page.route(BAKES, (route) => route.abort());
		await page.route(ENGINE, async (route) => {
			const pressed = await page.evaluate(() => (window as { retryPressed?: boolean }).retryPressed === true).catch(() => false);
			return pressed ? route.continue() : route.abort();
		});
		await page.goto('/');
		await page.getByRole('heading', { name: scene }).scrollIntoViewIfNeeded();
		const box = page.locator(`[data-bake-id="${id}"]`);
		const retry = box.getByRole('button', { name: 'Retry' });
		await retry.scrollIntoViewIfNeeded();
		await (hasTouch ? retry.tap() : retry.click());
		// The press loads the engine and draws: a first paint, so it gets that budget.
		await expect(box.locator('iframe.live').contentFrame().getByRole('heading', { name: slide })).toBeVisible({ timeout: FIRST_PAINT_TIMEOUT });
		await expect(retry).toHaveCount(0);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		// With the slide drawn, the layer is back and a press on the slide opens the view.
		const layer = page.locator('.live-frame', { has: box }).locator('.live-frame-zoom').first();
		await expect(page.locator('astro-island[component-url*="SlideExpand"]')).not.toHaveAttribute('ssr', /.*/);
		await (hasTouch ? layer.tap() : layer.click());
		await expect(page.getByRole('dialog')).toBeVisible();
	});
}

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
