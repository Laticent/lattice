import { expect, type Page } from '@playwright/test';

/**
 * Open Compose and show its quick-scroll stack the way a reader does on a phone: a touch on the pane, then the pane
 * moving. The control counts a scroll only within moments of the reader's own input (lib/quick-scroll.ts `INTENT_MS`),
 * and iOS sends no scroll event mid-drag, so the touch comes first. Shared by quick-scroll.spec.ts and
 * toast-clearance.spec.ts.
 */
export async function revealComposeStack(page: Page): Promise<void> {
	await page.getByRole('button', { name: /^Compose/ }).first().click();
	const host = page.locator('.cs-host');
	await expect(host.locator('.ProseMirror')).toBeVisible();
	await host.evaluate((el) => {
		el.dispatchEvent(new Event('touchstart', { bubbles: true }));
		el.scrollTop = el.scrollHeight / 3;
	});
}
