import { expect, test } from '@playwright/test';

// A DOCS LAB'S CANVAS BUTTON OFFERS THE OTHER CANVAS, NOT THE ONE SHOWING.
//
// An unpinned lab follows the site's light/dark mode, but its button read only the lab's own
// pin, so on a dark page it said "Dark" while the slide was already dark (owner, from a real
// iPhone, on /guides/deck-settings/). The button now reads the site's mode when unpinned.

const LAB = 'A slide overriding the deck';

/** The lab hydrates on `client:visible`: scroll it in and wait for Astro to drop `ssr`. */
async function readyLab(page: import('@playwright/test').Page, label: string) {
	const lab = page.locator('figure.craft-lab').filter({ hasText: label });
	await lab.scrollIntoViewIfNeeded();
	await expect(page.locator('astro-island', { has: lab })).not.toHaveAttribute('ssr', /.*/);
	return lab;
}

for (const [scheme, offer] of [
	['dark', 'Light'],
	['light', 'Dark'],
] as const) {
	test.describe(() => {
		test.use({ colorScheme: scheme });
		test(`@smoke @crosswidth @webkit-phone @webkit-tablet @gecko on a ${scheme} page an unpinned lab offers ${offer}`, async ({ page }) => {
			await page.goto('/guides/deck-settings/', { waitUntil: 'load' });
			await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
			const toggle = page.locator('figure.craft-lab').filter({ hasText: LAB }).getByRole('button', { name: /canvas/ });
			// Before hydration too: the label is right from the first paint.
			await expect(toggle).toHaveText(offer, { useInnerText: true });
			await readyLab(page, LAB);
			await expect(toggle).toHaveText(offer, { useInnerText: true });
			await expect(toggle).toHaveAccessibleName(`Show the ${offer.toLowerCase()} canvas`);
			await toggle.click();
			await expect(toggle).toHaveText(offer === 'Light' ? 'Dark' : 'Light', { useInnerText: true });
		});
	});
}
