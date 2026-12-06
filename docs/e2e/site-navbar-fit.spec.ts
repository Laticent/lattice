import { expect, type Page, test } from '@playwright/test';

// The site's top bar on a phone: the menu button sits INSIDE the bar, on the same row as the
// brand. 2026-12-06: the Starlight 0.41 → 0.43 bump (#3787) renamed the docs menu toggle and
// dropped Starlight's `scopedStyleStrategy: 'where'`, so our host overrides stopped matching.
// The docs hamburger turned back into Starlight's floating white circle, clipped by the bar's
// top edge, and the bar's own row slid 12px down. Nothing measured the geometry, so it shipped.
//
// `@crosswidth` keeps it on the per-PR `desktop` run (the viewport below pins 390px);
// `@webkit-phone` runs it on an iPhone 15 Pro in WebKit, the engine the owner saw it on.

test.use({ viewport: { width: 390, height: 844 } });

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(page: Page, selector: string): Promise<Box> {
	const el = page.locator(selector).first();
	await expect(el).toBeVisible();
	const box = await el.boundingBox();
	if (!box) throw new Error(`no box for ${selector}`);
	return box;
}

const centerY = (b: Box) => b.y + b.height / 2;

async function expectMenuInBar(page: Page, menu: string, square = false) {
	const bar = await boxOf(page, 'header');
	const button = await boxOf(page, menu);
	const brand = await boxOf(page, 'header a.sh-brand');
	// Inside the bar's box, all four edges.
	expect(button.x).toBeGreaterThanOrEqual(bar.x);
	expect(button.y).toBeGreaterThanOrEqual(bar.y);
	expect(button.x + button.width).toBeLessThanOrEqual(bar.x + bar.width);
	expect(button.y + button.height).toBeLessThanOrEqual(bar.y + bar.height);
	// On the brand's row, and that row centered in the bar.
	expect(Math.abs(centerY(button) - centerY(brand))).toBeLessThanOrEqual(2);
	expect(Math.abs(centerY(brand) - centerY(bar))).toBeLessThanOrEqual(2);
	if (!square) return;
	// The bordered square the rest of the bar uses, not Starlight's floating circle.
	const look = await page.locator(menu).first().evaluate((el) => {
		const cs = getComputedStyle(el);
		return { radius: cs.borderRadius, shadow: cs.boxShadow };
	});
	expect(look.radius).not.toBe('50%');
	expect(look.shadow).toBe('none');
}

test.describe('@crosswidth @webkit-phone the top bar holds its menu button at 390px', () => {
	test('docs: the sidebar toggle sits in the bar, on the brand row', async ({ page }) => {
		await page.goto('/overview/');
		await expectMenuInBar(page, 'button.sl-menu-button', true);
	});

	test('home: the menu button sits in the bar, on the brand row', async ({ page }) => {
		await page.goto('/');
		await expectMenuInBar(page, 'header button[aria-label="Menu"]');
	});
});
