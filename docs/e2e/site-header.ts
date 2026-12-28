import type { Page } from '@playwright/test';

/**
 * The site header answers a press. Its controls (the palette and mode pickers, the search button, the menu) are one
 * island, NavActions, hydrated when the browser is idle. The server's HTML shows them first, so a press before that
 * lands on a button with no handler and is lost. Astro marks an island it has not hydrated with an `ssr` attribute and
 * drops it when the component is live: that is the signal, however long a loaded machine takes to get there (#32).
 */
export async function headerReady(page: Page, timeout = 40_000): Promise<void> {
	await page.waitForFunction(
		() => {
			const islands = [...document.querySelectorAll('astro-island[component-url*="NavActions"]')];
			return islands.length > 0 && islands.every((i) => !i.hasAttribute('ssr'));
		},
		undefined,
		{ timeout },
	);
}
