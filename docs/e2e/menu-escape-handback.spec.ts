import type { Page } from '@playwright/test';
import { CHROME, expect, gotoStudio, test } from './studio-fixture';

/**
 * THE MENU TAKES ESCAPE THE MOMENT IT COMES BACK. On a phone the Library hands back to the Menu it was opened from: the
 * Menu opens as the Library closes. Radix's DismissableLayer gave Escape to the highest layer it had RENDERED, and a layer
 * learns it is the highest only on the render after its own mount, so for 0 to 150 ms the closing Library still took the
 * key and the Menu stayed open (library-deck-import.spec.ts `closeLibrary`, 2 in 100 runs on webkit-phone). And a Menu
 * that came back before its own exit had finished kept its old place in the stack, under the Library, until the Library
 * unmounted (about 0.5 s, 1.7 s on WebKit). docs/patches/@radix-ui+react-dismissable-layer+1.2.4.patch reads the highest
 * layer when the key arrives and moves a reopened modal layer to the top.
 *
 * The Escape is sent from the page in the same task the Menu's dialog appears in, the earliest moment there is, so the
 * window the bug lived in is hit on every run, not 2 in 100. A keyboard press from the test cannot be timed that close.
 * Failing arms (2026-12-20): unpatched, both cases leave the Menu open; with only the first half of the patch, `early`
 * still does.
 */

/** Send Escape as soon as the Menu is open again, once; `window.__menuEscapes` counts it (0 if the Menu never came). */
async function escapeTheMomentTheMenuOpens(page: Page): Promise<void> {
	await page.evaluate(() => {
		const w = window as unknown as { __menuEscapes: number };
		w.__menuEscapes = 0;
		const isMenuOpen = (d: Element) =>
			d.getAttribute('role') === 'dialog' && d.getAttribute('data-state') === 'open' && document.getElementById(d.getAttribute('aria-labelledby') ?? '')?.textContent === 'Menu';
		const mo = new MutationObserver(() => {
			if (![...document.querySelectorAll('[role="dialog"]')].some(isMenuOpen)) return;
			mo.disconnect();
			w.__menuEscapes++;
			(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
		});
		mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
	});
}

for (const when of ['settled', 'early'] as const) {
	test(`an Escape the moment the Menu comes back from the Library closes it (${when}) @mobile @webkit-phone`, async ({ page }) => {
		await gotoStudio(page);
		// `early` holds the Menu's exit open, so it is still leaving when the Library hands back, however loaded the
		// machine is: its exit is about 0.4 s, and a loaded runner can spend that before the next step. 8 s leaves the 15 s
		// expect timeout room for the closing dialogs to finish.
		if (when === 'early') await page.addStyleTag({ content: '[role="dialog"][data-state="closed"] { animation-duration: 8s !important; }' });
		await page.getByRole('button', { name: CHROME.moreControls, exact: true }).click();
		await page.getByRole('button', { name: /^Library/ }).click();
		const library = page.getByRole('dialog', { name: 'Library' });
		await expect(library).toBeVisible();
		// `settled`: the Menu's exit has finished, so only the Library is in the stack. `early`: the Menu is still leaving,
		// so it comes back on its own node.
		if (when === 'settled') await expect(page.locator('[role="dialog"]')).toHaveCount(1);
		else await expect(page.locator('[role="dialog"][data-state="closed"]')).toHaveCount(1);
		await escapeTheMomentTheMenuOpens(page);
		await page.keyboard.press('Escape');
		await expect(library).toHaveCount(0);
		await expect.poll(() => page.evaluate(() => (window as unknown as { __menuEscapes: number }).__menuEscapes), { message: 'the Menu came back and took one Escape' }).toBe(1);
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});
}
