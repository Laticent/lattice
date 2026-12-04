import { expect, test } from '@playwright/test';

// A CODE BLOCK'S COPY GLYPH IS 16PX, LIKE EVERY OTHER ICON ON THE SITE.
//
// Expressive Code insets its glyph by a fixed 0.475rem, so on a touch screen, where the button is
// 2.5rem, the glyph was 25px: a gold block over the code (owner, from a real iPhone). lattice.css
// insets it by a share of the button, and swaps in the site's own copy icon (Lucide `copy`).

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko a code block copy glyph is 16px and the site copy icon', async ({ page }) => {
	await page.goto('/guides/authoring/', { waitUntil: 'load' });
	const glyph = await page.locator('.expressive-code .copy button').first().evaluate((b) => {
		const a = getComputedStyle(b, '::after');
		return { w: Number.parseFloat(a.width), h: Number.parseFloat(a.height), button: b.getBoundingClientRect().width, icon: a.getPropertyValue('mask-image') || a.getPropertyValue('-webkit-mask-image') };
	});
	expect(glyph.w).toBeCloseTo(16, 0);
	expect(glyph.h).toBeCloseTo(16, 0);
	expect(glyph.button, 'the tap target keeps its size').toBeGreaterThanOrEqual(32);
	// The Lucide copy icon's back sheet: a path ending in the top edge of the front one.
	expect(decodeURIComponent(glyph.icon)).toContain('M4 16c-1.1 0-2-.9-2-2V4');
});
