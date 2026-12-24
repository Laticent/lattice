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

/**
 * ENGAGE the control at `dir` the moment it shows: a `pointerover`, which React reads as the pointer entering the button
 * (`engage` in components/ui/quick-scroll.tsx), so its 1.5 s idle hide is cancelled. A reader moving to the button does
 * exactly this before the press. Waiting for `shown` and then calling `click()` or `hover()` in a separate step lost to
 * that idle hide on a loaded runner: the action waited on a control that had hidden itself ("element is not visible"),
 * 2 runs in 30 on webkit-tablet at 4 workers on main 36c07f527, and the 🧱 from #4328 at 7 projects. A poll for `shown`
 * also missed a control that showed and idled out between two polls on CI's runners (1 run in 50, webkit-tablet), so a
 * MutationObserver armed BEFORE `reveal` engages it in the same microtask it shows, and the wait is for that flag.
 * Returns what `reveal` returns. Use it before any press or hover on a control the test did not mean to let idle out.
 * Shared by quick-scroll.spec.ts and studio-scroll-sync.spec.ts.
 */
export async function engageWhenShown<T>(page: Page, dir: 'top' | 'bottom', reveal?: () => Promise<T>): Promise<T | undefined> {
	await page.evaluate((d) => {
		const w = window as unknown as { __qsEngaged?: Record<string, boolean> };
		w.__qsEngaged = { ...w.__qsEngaged, [d]: false };
		const tryEngage = () => {
			const el = document.querySelector(`[data-slot=quick-scroll][data-dir=${d}]`);
			if (el?.getAttribute('data-state') !== 'shown') return false;
			el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
			(w.__qsEngaged as Record<string, boolean>)[d] = true;
			return true;
		};
		if (tryEngage()) return;
		const mo = new MutationObserver(() => {
			if (tryEngage()) mo.disconnect();
		});
		mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
	}, dir);
	const out = await reveal?.();
	await expect
		.poll(() => page.evaluate((d) => !!(window as unknown as { __qsEngaged?: Record<string, boolean> }).__qsEngaged?.[d], dir), {
			message: `the ${dir} control never showed`,
		})
		.toBe(true);
	return out;
}
