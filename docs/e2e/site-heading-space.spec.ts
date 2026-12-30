import { expect, type Page, test } from '@playwright/test';
import { controlReady } from './studio-fixture';

// A HEADING KEEPS THE SPACE ITS CLASSES ASK FOR (#3771). The page styles set every heading's margin to 0 outside any
// cascade layer, which beats every utility class, so `mb-3` on a heading did nothing and it touched the text under it.
// The reset now sits in the base layer (src/styles/landing.css). The Studio keeps its own reset (src/pages/studio.astro).

/** The headings whose classes ask for a top or bottom margin and that have none. */
const flat = (page: Page) =>
	page.locator(':is(h1, h2, h3)').evaluateAll((els) =>
		els.flatMap((el) => {
			const style = getComputedStyle(el);
			const asks = (side: 'mt' | 'mb') => new RegExp(`(^|\\s)${side}-(?!0(\\s|$))`).test(el.className);
			const missing = [asks('mt') && Number.parseFloat(style.marginTop) <= 0 && 'top', asks('mb') && Number.parseFloat(style.marginBottom) <= 0 && 'bottom'].filter(Boolean);
			return missing.length ? [`${el.textContent?.trim()}: ${missing.join(' and ')}`] : [];
		}),
	);
/** A page with no such heading would pass without testing anything. */
const asking = (page: Page) => page.locator(':is(h1, h2, h3)[class*="mb-"]').first();

for (const path of ['/comparison/', '/features/', '/layouts/', '/layouts/anchor/title/'])
	test(`@parity @gecko @webkit-phone headings on ${path} keep their margins`, async ({ page }) => {
		await page.goto(path, { waitUntil: 'domcontentloaded' });
		await expect(asking(page)).toBeAttached();
		expect(await flat(page), 'headings that ask for space and have none').toEqual([]);
	});

test('@parity @gecko @webkit-phone headings in the Playground’s Galleries panel keep their margins', async ({ page }) => {
	await page.goto('/playground/', { waitUntil: 'domcontentloaded' });
	const panel = page.getByRole('dialog', { name: 'Load a deck' });
	const button = page.getByRole('button', { name: 'Galleries', exact: true }).first();
	await controlReady(button);
	await button.click();
	await expect(panel.locator('h3').first()).toBeVisible();
	expect(await flat(page)).toEqual([]);
});

test('the Studio still resets its headings', async ({ page }) => {
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('h1').first()).toHaveCSS('margin', '0px');
});
