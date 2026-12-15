import type { BrowserContext, Page } from '@playwright/test';

/**
 * A REAL full disk on Chromium: set the page origin's quota to exactly what it already uses, so the browser refuses the
 * next storage write (DevTools `Storage.overrideQuotaForOrigin`). WebKit and Firefox give Playwright no quota control,
 * so specs inject the refusal there instead.
 */
export async function capQuotaAtUsage(profile: BrowserContext, page: Page): Promise<void> {
	const cdp = await profile.newCDPSession(page);
	const usage = await page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0);
	await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize: usage });
}
