import { expect, test } from '@playwright/test';

// A DOCS LAB'S SLIDE OPENS LARGE, IN THE SITE'S OWN DIALOG, AND FITS THE WINDOW.
//
// At 390px a lab's slide is about 330px across and its body text a few pixels tall (owner,
// from a real iPhone). The expand button opens it in the home page's expand dialog
// (landing/SlideExpandDialog.tsx): not the browser's full screen, and sized to the window by
// width AND height, so a phone held sideways shows the whole slide with its close button.
// Escape closes it and focus returns to the button.

const LAB = 'A slide overriding the deck';

/** The lab hydrates on `client:visible`: scroll it in and wait for Astro to drop `ssr`. */
async function readyLab(page: import('@playwright/test').Page, label: string) {
	const lab = page.locator('figure.craft-lab').filter({ hasText: label });
	await lab.scrollIntoViewIfNeeded();
	await expect(page.locator('astro-island', { has: lab })).not.toHaveAttribute('ssr', /.*/);
	return lab;
}

for (const [name, size] of [
	['portrait phone', { width: 390, height: 664 }],
	['sideways phone', { width: 750, height: 342 }],
	['desktop', { width: 1440, height: 900 }],
] as const) {
	test(`@smoke @crosswidth @webkit-phone @webkit-tablet @gecko a lab's slide expands to fit a ${name}`, async ({ page }) => {
		await page.setViewportSize(size);
		await page.goto('/guides/deck-settings/', { waitUntil: 'load' });
		const lab = await readyLab(page, LAB);
		const button = lab.getByRole('button', { name: `Expand the slide: ${LAB}` });
		await button.click();
		const dialog = page.getByRole('dialog', { name: LAB });
		await expect(dialog).toBeVisible();
		await expect(dialog.locator('iframe')).toBeVisible();
		const box = await dialog.boundingBox();
		if (!box) throw new Error('the dialog has no box');
		expect(box.y, 'the dialog starts below the top of the window').toBeGreaterThanOrEqual(0);
		expect(box.y + box.height, 'the dialog ends above the bottom of the window').toBeLessThanOrEqual(size.height);
		const slide = await dialog.locator('.slide-zoom').boundingBox();
		if (!slide) throw new Error('the slide has no box');
		expect(slide.y + slide.height, 'the whole slide is on screen').toBeLessThanOrEqual(size.height);
		// Larger than the lab's own slide where the window is tall enough to hold that one whole.
		// On a sideways phone the lab's slide is wider but runs off the bottom of the window; the
		// expanded one is the largest that fits whole.
		const inline = await lab.locator('.aspect-video').first().boundingBox();
		if (inline && size.width > 400 && inline.height <= size.height) expect(slide.width).toBeGreaterThan(inline.width);
		expect(await page.evaluate(() => document.fullscreenElement), 'not the browser full screen').toBeNull();
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(button).toBeFocused();
	});
}
