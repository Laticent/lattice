import type { BrowserContext, Page } from '@playwright/test';

/** Set the page origin's quota (DevTools `Storage.overrideQuotaForOrigin`), so Chromium refuses writes past it. */
async function setQuota(profile: BrowserContext, page: Page, quotaSize: number): Promise<void> {
	const cdp = await profile.newCDPSession(page);
	await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize });
}

/**
 * A REAL full disk on Chromium: the origin's quota drops to 0 bytes, so the browser refuses every write that grows
 * storage, however much it already holds. Reads still work. A quota of exactly what the origin used was not certain to
 * refuse the next write: on Edge on Windows a small deck save landed under it (platform-suites run 49535554041), while
 * Linux Chromium refused it. WebKit and Firefox give Playwright no quota control, so specs inject the refusal there.
 */
export async function refuseStorageWrites(profile: BrowserContext, page: Page): Promise<void> {
	await setQuota(profile, page, 0);
}

/**
 * The origin's quota set to exactly what it already uses: the next write that grows storage is refused, and a write
 * that first frees space can land. For a spec whose point is the room a purge makes (vault.spec.ts); a spec that only
 * needs a refusal uses `refuseStorageWrites`, which does not depend on how the browser counts usage.
 */
export async function capQuotaAtUsage(profile: BrowserContext, page: Page): Promise<void> {
	const usage = await page.evaluate(async () => (await navigator.storage.estimate()).usage ?? 0);
	await setQuota(profile, page, usage);
}
