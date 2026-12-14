import { expect, test } from './studio-fixture';

// The ☰ "More controls" menu opens while the Studio is still loading (#4169).
//
// On the iPad Pro 13-inch simulator (1032 px, a first visit), a tap on ☰ during load showed nothing for 15 s or more: the
// menu's rows were a lazy chunk that queued behind the Studio's startup, and the menu waited for it before opening
// (harness #1 on #4169). The rows now ship with the shell, so the open needs nothing from the network.
//
// The test makes that wait unbounded: from the moment the live trigger exists, every script request is held and
// never answered. A menu that still needs a chunk then never opens, so this goes red on the lazy menu.
//
// @webkit-tablet twin for the WebKit project, which only runs tests carrying that tag (and the desktop project skips
// any title that names @webkit), per playwright.config.ts.
for (const tag of ['', ' @webkit-tablet']) {
	test(`the ☰ menu opened during load shows its rows with no script left to fetch${tag}`, async ({ page }) => {
		await page.addInitScript(() => {
			try {
				const k = 'lattice-studio-settings';
				const cur = JSON.parse(localStorage.getItem(k) || '{}');
				localStorage.setItem(k, JSON.stringify({ editMode: 'source', ...cur, posture: 'craft' }));
			} catch {
				/* storage unavailable: the Studio opens on its defaults, and ☰ is drawn at every stop */
			}
		});
		let hold = false;
		const held: Array<() => void> = [];
		await page.route(/\/_astro\/.*\.js(\?|$)/, (route) => {
			if (!hold) return route.continue();
			held.push(() => void route.abort().catch(() => {}));
		});
		await page.goto('/studio/', { waitUntil: 'commit' });

		// The live trigger, not the pre-paint skeleton's inert copy (#studio-ssr-shell carries `inert`).
		const trigger = page.locator('button[aria-label="More controls"]:not([inert] *)');
		await expect(trigger).toBeVisible({ timeout: 60_000 });
		hold = true;

		// A Radix trigger opens on pointerdown, never on a click().
		await trigger.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse', isPrimary: true });
		await expect(trigger).toHaveAttribute('aria-expanded', 'true');
		await expect(page.getByRole('menuitem', { name: /^Library/ })).toBeVisible();

		hold = false;
		for (const release of held) release();
	});
}
