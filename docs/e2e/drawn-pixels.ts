import type { Locator, Page } from '@playwright/test';
import { ratio } from './color-contrast';

/**
 * What a reader sees, read from a picture of the page.
 *
 * `toBeVisible` and a click cannot answer that. An element under a decorative layer that takes no pointer events is
 * "visible" to Playwright and takes the click, while a reader sees only the layer: the home page's Retry button sat
 * under a loading placeholder that way, and its test passed.
 */

type Rgb = [number, number, number];

/** The pixels drawn in `clip` (CSS pixels, from the window's corner), one list for each row of device pixels. The
 *  page decodes the picture itself, so no image library is needed. */
export async function drawnPixels(page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<Rgb[][]> {
	const png = await page.screenshot({ clip });
	const { width, data } = await page.evaluate(async (b64) => {
		const image = new Image();
		image.src = `data:image/png;base64,${b64}`;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const g = canvas.getContext('2d') as CanvasRenderingContext2D;
		g.drawImage(image, 0, 0);
		return { width: image.width, data: [...g.getImageData(0, 0, image.width, image.height).data] };
	}, png.toString('base64'));
	return Array.from({ length: data.length / 4 / width }, (_, y) =>
		Array.from({ length: width }, (_, x) => data.slice(4 * (y * width + x), 4 * (y * width + x) + 3) as Rgb),
	);
}

/** The contrast between the lightest and the darkest pixel drawn in an element's box: about 1 where its words are
 *  covered, and near their own contrast where a reader can read them. 0 while the element has no box. */
export async function drawnContrast(page: Page, element: Locator): Promise<number> {
	const box = await element.boundingBox();
	if (!box) return 0;
	const onBlack = (await drawnPixels(page, box)).flat().map((color) => ratio(color, [0, 0, 0]));
	// Both ends are measured against black, so black cancels out.
	return onBlack.reduce((a, b) => Math.max(a, b)) / onBlack.reduce((a, b) => Math.min(a, b));
}
