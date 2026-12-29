import { type Page, test } from '@playwright/test';

/** A finger where the project has touch, a mouse elsewhere, at a point: for a press on whatever is there. */
export async function pressAt(page: Page, x: number, y: number) {
	if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
	else await page.mouse.click(x, y);
}
