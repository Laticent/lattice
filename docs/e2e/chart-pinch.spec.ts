// ── A pinch with one finger on a chart (#pinch-zoom) ──────────────────────────
// A chart with authored detail pins a `pointer-events:auto` hit-surface over itself
// (docs/src/playground/chart-interact.js), so a finger on the chart is the target
// of its OWN touch events. The zoom controller counted `targetTouches`, the
// contacts on the event's own target element, so it saw one finger at a time: on
// the Studio preview the pinch never zoomed, and in Present (where the hit-surface
// rides the slide card, outside the gesture layer) a horizontal pinch read as a
// one-finger swipe and TURNED THE DECK. Measured on the real build with CDP touch
// at 1440 and 820 before the fix.
// Contract: engineering/decisions/2026-08-10-preview-pinch-zoom.md §The rule.
//
// Both cells start MID-DECK, so a misfired `prev` or `next` is visible rather than
// clamped, and both first assert that finger A really lands on the hit-surface and
// finger B really does not: a layout change that moved the chart out from under
// the finger would otherwise turn this into a plain pinch test, green for nothing.
import type { Locator, Page } from '@playwright/test';
import { enterPresent, expect, gotoStudio, railButtons, test, typeDeck } from './studio-fixture';

const DECK = `---
theme: lattice
---

# Opening

---

<!-- @meta{bar} -->

## Which category is biggest.

- First \`120\`
  - Led by the north region.
- Second \`86\`
  - Flat on last year.
- Third \`54\`
- Fourth \`31\`

---

## After

The end.
`;

const zoomBadge = (page: Page) => page.getByRole('button', { name: /Reset zoom to fit/ });

/**
 * A real two-finger pinch out, CDP touch points: finger A lands on the chart's
 * hit-surface, finger B beside it on the slide, and they spread horizontally, the
 * direction in which a miscounted pinch is also the strongest possible swipe.
 */
async function pinchFromChart(page: Page, hit: Locator) {
	const box = await hit.boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;
	const y = box.y + box.height / 2;
	const a = box.x + box.width / 2;
	const b = Math.max(6, box.x - 24);
	const spread = Math.min(90, b - 2);
	const landed = await page.evaluate(
		([ax, bx, py]) => [ax, bx].map((x) => document.elementFromPoint(x, py)?.classList.contains('db-pp-charthit') ?? false),
		[a, b, y],
	);
	expect(landed, 'finger A on the chart hit-surface, finger B off it').toEqual([true, false]);
	const cdp = await page.context().newCDPSession(page);
	const pt = (x: number) => ({ x, y, radiusX: 12, radiusY: 12, force: 1 });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(a)] });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(a), pt(b)] });
	for (let i = 1; i <= 6; i++) {
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(a + (90 * i) / 6), pt(b - (spread * i) / 6)] });
	}
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('@parity a pinch with one finger on a chart zooms the Studio preview', async ({ page }) => {
	test.skip(!test.info().project.use.hasTouch, 'this project models a device with no touchscreen');
	await gotoStudio(page);
	await typeDeck(page, DECK);
	await railButtons(page).nth(1).click();
	await expect(page.getByText('Slide 2 / 3', { exact: true })).toBeVisible();
	await expect(page.locator('[aria-label="Live deck preview"][data-chart-detail="ready"]')).toBeAttached();
	await pinchFromChart(page, page.locator('.db-pp-charthit').filter({ visible: true }).first());
	await expect(zoomBadge(page)).toBeVisible();
	await expect(page.getByText('Slide 2 / 3', { exact: true })).toBeVisible();
});

test('@parity a pinch with one finger on a chart zooms in Present and never turns the slide', async ({ page }) => {
	test.skip(!test.info().project.use.hasTouch, 'this project models a device with no touchscreen');
	await gotoStudio(page);
	await typeDeck(page, DECK);
	const dialog = await enterPresent(page);
	await page.keyboard.press('Home');
	await page.keyboard.press('ArrowRight');
	await expect(dialog.getByText('2 / 3', { exact: true })).toBeVisible();
	await expect(dialog.locator('[data-chart-detail="ready"]')).toBeAttached();
	await pinchFromChart(page, page.locator('.db-pp-charthit').filter({ visible: true }).first());
	await expect(zoomBadge(page)).toBeVisible();
	await expect(dialog.getByText('2 / 3', { exact: true })).toBeVisible();
});

/** Open Present on the chart slide, mid-deck, with the chart's detail bound. */
async function presentChartSlide(page: Page) {
	await gotoStudio(page);
	await typeDeck(page, DECK);
	const dialog = await enterPresent(page);
	await page.keyboard.press('Home');
	await page.keyboard.press('ArrowRight');
	await expect(dialog.getByText('2 / 3', { exact: true })).toBeVisible();
	await expect(dialog.locator('[data-chart-detail="ready"]')).toBeAttached();
	return { dialog, hit: page.locator('.db-pp-charthit').filter({ visible: true }).first() };
}

// Present's gesture layer sits UNDER the slide card, which carries the chart's hit-surface, so
// a gesture that started on a chart never reached it: a swipe did not turn the slide, and a
// ctrl+wheel (a trackpad pinch) over the chart did not zoom. The card now takes every verb.
test('@parity in Present, a one-finger swipe that starts on a chart turns the slide', async ({ page }) => {
	test.skip(!test.info().project.use.hasTouch, 'this project models a device with no touchscreen');
	const { dialog, hit } = await presentChartSlide(page);
	const box = await hit.boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;
	const y = box.y + box.height / 2;
	const x = box.x + box.width * 0.7;
	const cdp = await page.context().newCDPSession(page);
	const pt = (px: number) => ({ x: px, y, radiusX: 12, radiusY: 12, force: 1 });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(x)] });
	for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(x - 30 * i)] });
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await expect(dialog.getByText('3 / 3', { exact: true })).toBeVisible();
});

test('@parity in Present, a trackpad pinch (ctrl+wheel) over a chart zooms', async ({ page }) => {
	const { dialog, hit } = await presentChartSlide(page);
	const box = await hit.boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.keyboard.down('Control');
	await page.mouse.wheel(0, -240);
	await page.keyboard.up('Control');
	await expect(zoomBadge(page)).toBeVisible();
	await expect(dialog.getByText('2 / 3', { exact: true })).toBeVisible();
});
