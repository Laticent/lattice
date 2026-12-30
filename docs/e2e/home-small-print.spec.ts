import { expect, test } from '@playwright/test';

// THE HOME PAGE'S SMALL PRINT, WORD FOR WORD (#4224). The owner picked these lines by looking at the page with and
// without each one (2026-12-30), so a change to one is a decision, not a copy edit. The last line under the close is
// also the page's only way to the agent instructions and the command line: the footer row that held them is gone.

const FIRST_SCREEN =
	'Free and open source. Nothing to install. Your decks are kept in your browser, and export to PowerPoint and PDF. No AI needed: Feybon does the design, and the assistant helps only when you ask.';
const CLOSE = ['Free and open source. Nothing to install.', 'Building with code? Use the command line, or hand your AI agent our instructions.'];

test('@parity @gecko @webkit-phone the small print says what the owner picked, and shows once the close has played', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByText('Free and open source.').first()).toHaveText(FIRST_SCREEN);
	const lines = page.locator('.cl-fine p');
	await expect(lines).toHaveText(CLOSE);
	await lines.last().scrollIntoViewIfNeeded();
	await expect(page.locator('#cl')).toHaveClass(/cl-on/);
	await expect(page.locator('.cl-fine')).toHaveCSS('opacity', '1');
});

test('@parity @gecko @webkit-phone the close shows after a jump to the foot of the page', async ({ page }) => {
	await page.goto('/');
	// The End key, or a reload near the foot: only the close's last lines are on screen.
	// 100px stays under the third both before and after the close's screens load and make it taller.
	const seen = await page.evaluate(() => {
		const close = document.getElementById('cl') as HTMLElement;
		const box = close.getBoundingClientRect();
		scrollTo({ top: box.bottom + scrollY - 100, behavior: 'instant' });
		return 100 / box.height;
	});
	expect(seen, 'less than the third that starts it on the way down').toBeLessThan(0.35);
	await expect(page.locator('.cl-fine')).toHaveCSS('opacity', '1');
	await expect(page.locator('.cl-fine p').last()).toBeInViewport();
});

test('@parity @gecko @webkit-phone every link in the small print lands where it says', async ({ page, request }) => {
	await page.goto('/', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('[data-agent-entry]')).toHaveCount(1);
	const agent = await request.get(await page.locator('.cl-fine [data-agent-entry]').evaluate((a) => (a as HTMLAnchorElement).href));
	expect(agent.ok()).toBe(true);
	expect(await agent.text()).toContain('Write a Feybon deck');
	await page.getByRole('link', { name: 'Use the command line' }).click();
	await expect(page).toHaveURL(/\/getting-started\/#for-developers-and-ci$/);
	await expect(page.locator('#for-developers-and-ci')).toBeInViewport();
});

for (const [name, use] of [
	['with JavaScript off', { javaScriptEnabled: false }],
	['with reduced motion', { reducedMotion: 'reduce' }],
] as const)
	test.describe(name, () => {
		test.use('javaScriptEnabled' in use ? { javaScriptEnabled: false } : { contextOptions: { reducedMotion: 'reduce' } });
		test(`@parity the close’s small print shows ${name}`, async ({ page }) => {
			await page.goto('/');
			await page.locator('.cl-fine').scrollIntoViewIfNeeded();
			await expect(page.locator('.cl-fine')).toHaveCSS('opacity', '1');
			await expect(page.locator('.cl-fine p').last()).toBeInViewport();
		});
	});
