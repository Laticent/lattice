import { expect, gotoStudio, openChatAtWidth, test } from './studio-fixture';

// THE CHAT BOX'S BUTTON BAR, ON THE REAL SURFACE (owner, 2026-12-18: the icons "are bare and too spaced out. they should
// have similar look to the icon buttons we have in the studio"). Every control is the Studio's ghost `Button` at
// `icon-sm` with the shared `Tip`, and the whole bar fits inside the composer at every width: in the docked column on a
// wide screen, Send used to run past the box's right edge. The model is MOCKED, not spent (HARD RULE #24).

const MODELS = [{ id: 'test/model', name: 'Test Model', context_length: 100000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text'] }, top_provider: { max_completion_tokens: 8000 } }];
const sse = (frames: unknown[]) => `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`;
const REPLY = 'Slide 2 leads with the number now.';

for (const [w, h] of [
	[1440, 900],
	[820, 1180],
	[390, 844],
] as const) {
	test(`the bar fits the composer and every control is a Studio icon button with a hint, at ${w} @crosswidth`, async ({ page }) => {
		test.setTimeout(60_000);
		await page.setViewportSize({ width: w, height: h });
		await page.addInitScript(() => {
			localStorage.setItem('lattice-db-or-key', 'sk-e2e-mock-not-a-real-key');
			localStorage.setItem('lattice-db-or-model', 'test/model');
		});
		await page.route('https://openrouter.ai/**', async (route) => {
			const url = route.request().url();
			if (!url.includes('/chat/completions')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(url.includes('/models') ? { data: MODELS } : { data: [] }) });
			return route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse([{ id: 'g', choices: [{ index: 0, delta: { content: REPLY } }] }, { id: 'g', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: 0 } }]) });
		});
		await gotoStudio(page);
		await openChatAtWidth(page, w);
		const box = page.getByRole('textbox', { name: 'Message Mastro' });
		await box.fill('Tighten slide two');
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		// The reply is in, so Regenerate is on the bar too: the bar at its widest.
		await expect(page.getByText(REPLY)).toBeVisible();
		await expect(page.getByRole('button', { name: 'Regenerate last reply' })).toBeVisible();
		await box.fill('Make the title shorter');

		const composer = box.locator('xpath=ancestor::div[contains(@class,"rounded-xl")][1]');
		const bar = await composer.evaluate((el) => {
			const r = el.getBoundingClientRect();
			const controls = [...el.querySelectorAll('button, input[type="file"]')].map((c) => {
				const b = (c.closest('[data-slot="button"]') ?? c).getBoundingClientRect();
				return { name: c.getAttribute('aria-label') ?? '', left: b.left, right: b.right, height: b.height };
			});
			return { left: r.left, right: r.right, controls };
		});
		expect(bar.controls.map((c) => c.name)).toEqual(expect.arrayContaining(['Attach from this device', 'Attach from your Library', 'Actions', 'Preserve facts — ask the model not to change numbers or names', 'Regenerate last reply', 'Send']));
		for (const c of bar.controls) {
			expect(c.left, `${c.name} starts inside the composer`).toBeGreaterThanOrEqual(bar.left);
			expect(c.right, `${c.name} ends inside the composer`).toBeLessThanOrEqual(bar.right);
			expect(c.height, `${c.name} is the Studio's 32px icon button`).toBe(32);
		}

		// The hint is the Studio's tooltip, not the browser's `title`.
		await page.mouse.move(0, 0);
		await page.getByRole('button', { name: 'Actions', exact: true }).hover();
		await expect(page.getByRole('tooltip')).toContainText('Actions: or type / in the box');
		expect(await composer.locator('[title]').count(), 'no control falls back to a native title').toBe(0);
	});
}
