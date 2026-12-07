import { expect, test } from '@playwright/test';
import { DECKS } from '../src/components/studio/decks';

// THE HOME PAGE OPENS THE STUDIO, NOT A BLANK DECK (the owner, 2026-12-07). Every "Start a deck, free" used to open
// `/studio/?new=1`, so a newcomer from the home page never met the Welcome deck: it drew for a second, then a blank
// "Untitled deck" replaced it with a "New deck created" toast. `?new=1` itself stays (the installed app's "New deck"
// shortcut, and e2e/new-deck-ready.spec.ts); only the home page stops linking to it.

// Two titles, one body: the desktop project drops a title tagged `@webkit-phone`, so Chromium (with Firefox, via
// `@gecko`) runs one copy and the iPhone WebKit profile the other.
for (const tag of ['@gecko', '@webkit-phone'] as const) {
	test(`${tag} no Studio link on the home page mints a deck`, async ({ page }) => {
		await page.goto('/', { waitUntil: 'domcontentloaded' });
		const hrefs = await page.locator('a[href*="studio"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
		const studio = hrefs.filter((h) => new URL(h).pathname.endsWith('/studio/'));
		// The hero, the close and the screens strip each link to the Studio: a count that drops means a link moved out of sight.
		expect(studio.length, `Studio links found: ${studio.join(', ')}`).toBeGreaterThanOrEqual(3);
		for (const h of studio) expect(new URL(h).searchParams.has('new'), `${h} opens a blank deck`).toBe(false);
	});

	test(`${tag} a first visit through "Start a deck, free" lands on the Welcome deck`, async ({ page }) => {
		await page.addInitScript(() => {
			// Record the moment a "New deck created" toast ever appears, so a swap that comes and goes still fails.
			new MutationObserver(() => {
				if (document.body?.innerText.includes('New deck created')) (window as unknown as { __minted?: boolean }).__minted = true;
			}).observe(document, { childList: true, subtree: true, characterData: true });
		});
		await page.goto('/', { waitUntil: 'domcontentloaded' });
		await page.getByRole('link', { name: /Start a deck, free/ }).first().click();
		await page.waitForURL(/\/studio\//);
		await expect(page.locator('[data-demo="deck-switcher"]').first()).toContainText(DECKS[0].title.slice(0, 8), { timeout: 45_000 });
		await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-active') || '{}').deckId), { timeout: 45_000 }).toBe('welcome');
		expect(await page.evaluate(() => !!(window as unknown as { __minted?: boolean }).__minted), 'no "New deck created" toast, not even for a moment').toBe(false);
	});
}
