import { expect, test } from '@playwright/test';

// The home page's slides are drawn at build time, and each carries its own content policy. Firefox does not
// read `'self'` in such a frame as the site, so it refused every font in all nine slides and showed a stand-in
// serif, while the page around them looked right (engineering/gotchas/docs-site.md). The page now names the site
// in each slide's policy (`nameOrigin`, src/components/landing/bake-defs.mjs).

/** The three scenes that show slides, by how the build names theirs: the bigger room, the three layouts, the close. */
const SCENES = ['venue-', 'design-', 'close-'];

test('@gecko @webkit-phone every slide on the home page is set in its own fonts', async ({ page }) => {
	await page.goto('/');
	// Each scene's slides arrive as it comes near.
	for (const name of ['Find out tonight, not in the room.', /You know what to say\./]) await page.getByRole('heading', { name }).scrollIntoViewIfNeeded();
	for (const scene of SCENES) {
		const slides = page.locator(`iframe[data-baked^="${scene}"]`);
		await expect(slides).toHaveCount(3);
		await slides.first().scrollIntoViewIfNeeded();
		for (let i = 0; i < 3; i++) {
			const slide = slides.nth(i);
			const id = await slide.getAttribute('data-baked');
			const faces = () =>
				slide.evaluate((f: HTMLIFrameElement) => {
					const all = [...(f.contentDocument?.fonts ?? [])];
					const count = (status: string) => all.filter((x) => x.status === status).length;
					return { loaded: count('loaded') > 0, loading: count('loading'), refused: count('error') };
				});
			await expect.poll(faces, { message: `${id}: fonts` }).toEqual({ loaded: true, loading: 0, refused: 0 });
		}
	}
});
