import type { Page } from '@playwright/test';
import { expect, gotoStudio, openAddSlide, test } from './studio-fixture';

// DIALOGS, MENUS AND POPOVERS MOVE ON THE CONTRACT'S TIMING (engineering/motion.md §3, rules 1, 2 and 11).
//
// They enter on --ease-out (cubic-bezier(0.23, 1, 0.32, 1)) and leave faster than they came: a menu 200 ms in and 150 ms
// out, a dialog 250 ms in and 200 ms out. Under reduced motion `lx-fade-only` keeps the fade and zeroes tw-animate's
// zoom and slide. Read from computed styles on the real overlays, on desktop Chromium; a state's animation stays in
// the computed style for as long as the state lasts, so the read does not race the motion.

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

/** The computed animation and tw-animate movement variables of the last element matching `sel`. */
function motionOf(page: Page, sel: string) {
	return page.evaluate((s) => {
		const el = [...document.querySelectorAll(s)].pop();
		if (!el) return null;
		const cs = getComputedStyle(el);
		const v = (n: string) => cs.getPropertyValue(n).trim();
		return { name: cs.animationName, duration: cs.animationDuration, ease: cs.animationTimingFunction, scale: v('--tw-enter-scale'), exitScale: v('--tw-exit-scale'), slideY: v('--tw-enter-translate-y') };
	}, sel);
}

test.describe('overlay motion follows the contract', () => {
	test('a menu enters in 200 ms on ease-out and leaves in 150 ms', async ({ page }) => {
		await gotoStudio(page);
		await page.getByRole('button', { name: 'More controls', exact: true }).first().click();
		const menu = '[data-slot="dropdown-menu-content"]';
		await expect.poll(() => motionOf(page, menu)).toMatchObject({ name: 'enter', duration: '0.2s', ease: EASE_OUT });
		await page.keyboard.press('Escape');
		await expect.poll(() => motionOf(page, menu)).toMatchObject({ name: 'exit', duration: '0.15s', ease: EASE_OUT });
	});

	test('a dialog enters in 250 ms on ease-out and leaves in 200 ms', async ({ page }) => {
		await gotoStudio(page);
		await openAddSlide(page);
		const box = '[role="dialog"]';
		await expect.poll(() => motionOf(page, box)).toMatchObject({ name: 'enter', duration: '0.25s', ease: EASE_OUT });
		await page.keyboard.press('Escape');
		await expect.poll(() => motionOf(page, '[data-slot="persistent-surface-box"][data-state="closed"]')).toMatchObject({ name: 'exit', duration: '0.2s', ease: EASE_OUT });
	});

	test('with reduced motion, a menu and a dialog fade without zooming or sliding', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await gotoStudio(page);
		await page.getByRole('button', { name: 'More controls', exact: true }).first().click();
		await expect.poll(() => motionOf(page, '[data-slot="dropdown-menu-content"]')).toMatchObject({ name: 'enter', scale: '1', exitScale: '1', slideY: '0' });
		await page.keyboard.press('Escape');
		await openAddSlide(page);
		await expect.poll(() => motionOf(page, '[role="dialog"]')).toMatchObject({ name: 'enter', scale: '1', exitScale: '1' });
	});

	test('the first tooltip in a run fades in for 150 ms on ease-out', async ({ page }) => {
		await gotoStudio(page);
		// Radix marks a tip `delayed-open` after the hover delay; the enter keys on that state, never on `open`.
		await page.locator('[data-slot="tooltip-trigger"]:not([disabled]):visible').first().hover();
		await expect
			.poll(() => page.evaluate(() => document.querySelector('[data-slot="tooltip-content"]')?.getAttribute('data-state') ?? null))
			.toBe('delayed-open');
		await expect.poll(() => motionOf(page, '[data-slot="tooltip-content"]')).toMatchObject({ name: 'enter', duration: '0.15s', ease: EASE_OUT });
	});
});
