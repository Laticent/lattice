import type { Page } from '@playwright/test';
import { layoutSettled } from './barriers';
import { expect, gotoStudio, test } from './studio-fixture';

// A PHONE TURNED WHILE READING. Since #4818 the preview keeps its one place in the page through a turn, so nothing that
// used to come right because it was built anew comes right by itself: the slide strip's scroll place, and the zoom.

test.use({ hasTouch: true });

const UP = { width: 390, height: 844 };
const SIDE = { width: 844, height: 390 };
const strip = (page: Page) => page.locator('nav[aria-label="Slide navigator"]');
const slide = (page: Page) => page.locator('[aria-label="Live deck preview"]').first();
const cinema = (page: Page) => page.locator('[data-cinema-stage]');

/** Whether the current slide's button is inside the strip. */
const place = (page: Page) => strip(page).evaluate((nav) => {
	const on = nav.querySelector('button[aria-current="true"]');
	if (!on || !nav.clientWidth) return 'not drawn';
	const a = nav.getBoundingClientRect();
	const b = on.getBoundingClientRect();
	return b.left >= a.left - 1 && b.right <= a.right + 1 ? 'in view' : `out: button ${Math.round(b.left)}-${Math.round(b.right)}, strip ${Math.round(a.left)}-${Math.round(a.right)}`;
});
/** The last slide, whose button starts far outside the strip. */
async function toLastSlide(page: Page) {
	await page.keyboard.press('End');
	await expect(strip(page).locator('button[data-unit]').last()).toHaveAttribute('aria-current', 'true');
	await expect.poll(() => place(page)).toBe('in view');
}
/** Ctrl and wheel over the slide, which is what a trackpad pinch sends. */
const zoomIn = (page: Page) => slide(page).evaluate((el) => {
	const r = el.getBoundingClientRect();
	for (let i = 0; i < 6; i++) el.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, ctrlKey: true, bubbles: true, cancelable: true, clientX: r.right - 2, clientY: r.bottom - 2 }));
});
const zoomOf = (page: Page) => slide(page).evaluate((el) => (el as HTMLElement).style.transform || 'fit');

test.beforeEach(async ({ page }) => {
	await page.setViewportSize(UP);
	await gotoStudio(page);
});

test('turned sideways and back, the strip shows the slide that is on show @mobile @webkit-phone @phone-smoke @gecko', async ({ page }) => {
	await toLastSlide(page);
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await page.setViewportSize(UP);
	await expect(strip(page)).toBeVisible();
	await expect.poll(() => place(page)).toBe('in view');
});

test('back from the editor on a phone, the strip shows the slide that is on show @mobile @webkit-phone @gecko', async ({ page }) => {
	await toLastSlide(page);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await expect(strip(page)).toBeHidden();
	await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await expect(strip(page)).toBeVisible();
	await expect.poll(() => place(page)).toBe('in view');
});

test('a zoomed slide is at fit again after a turn, each way @mobile @webkit-phone @phone-smoke @gecko', async ({ page }) => {
	await zoomIn(page);
	await expect.poll(() => zoomOf(page)).toContain('scale(4)');
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await expect.poll(() => zoomOf(page)).toBe('fit');
	await zoomIn(page);
	await expect.poll(() => zoomOf(page)).toContain('scale(4)');
	await page.setViewportSize(UP);
	await expect(cinema(page)).toHaveCount(0);
	await expect.poll(() => zoomOf(page)).toBe('fit');
	await expect(page.getByRole('button', { name: /Reset zoom to fit/ })).toHaveCount(0);
});

test('a pinch held while the phone turns leaves the slide at fit @mobile', async ({ page }) => {
	const cdp = await page.context().newCDPSession(page);
	const fingers = (apart: number, side = false) => [-1, 1].map((d, id) => ({ x: (side ? 422 : 195) + d * apart, y: side ? 195 : 420, id }));
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(30) });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(60) });
	await expect.poll(() => zoomOf(page)).toContain('scale(');
	await page.setViewportSize(SIDE);
	await expect(cinema(page)).toBeVisible();
	await expect.poll(() => zoomOf(page)).toBe('fit');
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(100, true) });
	await layoutSettled(page);
	expect(await zoomOf(page)).toBe('fit');
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

const scrolledTo = (page: Page) => strip(page).evaluate((nav) => Math.round(nav.scrollLeft));

test('a strip scrolled by hand stays where it was put when its width changes @mobile @webkit-phone @gecko', async ({ page }) => {
	await strip(page).evaluate((nav) => void (nav.scrollLeft = 120));
	await page.setViewportSize({ width: 430, height: 844 });
	await expect.poll(() => strip(page).evaluate((nav) => nav.clientWidth)).toBeGreaterThan(380);
	await layoutSettled(page);
	expect(await scrolledTo(page)).toBe(120);
});

test('on a tablet, a strip scrolled by hand is there again after the preview was collapsed @mobile @webkit-phone @gecko', async ({ page }) => {
	await page.setViewportSize({ width: 820, height: 1180 });
	await page.getByRole('button', { name: 'Collapse preview' }).waitFor();
	await strip(page).evaluate((nav) => void (nav.scrollLeft = 150));
	await page.getByRole('button', { name: 'Collapse preview' }).click();
	await expect(page.locator('[data-split-collapsed="b"]')).toHaveCount(1);
	await layoutSettled(page);
	await page.getByRole('button', { name: 'Expand preview' }).first().click();
	await expect(page.locator('[data-split-collapsed="b"]')).toHaveCount(0);
	await layoutSettled(page);
	expect(await scrolledTo(page)).toBe(150);
});
