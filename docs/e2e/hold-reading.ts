import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Hold Present's full reading (src/components/studio/present-play-wait.ts), so a Play is an early one on any machine. Call it
 * before Present opens. The returned function lets the file in, and resolves once Present has it: with the page's clock
 * stopped, that work takes none of the 6 s a Play waits.
 */
export async function holdReading(page: Page) {
	let open = () => {};
	const gate = new Promise<void>((r) => {
		open = r;
	});
	await page.route(/\/narration-projection\.[^/]*\.js/, async (route) => {
		await gate;
		await route.continue();
	});
	return async (dialog: Locator) => {
		await expect(dialog).toHaveAttribute('data-narration', 'flatten');
		open();
		await expect(dialog).toHaveAttribute('data-narration', /^(projected|landed)$/, { timeout: 60_000 });
	};
}
