import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// THE CHART CARD IN PRESENT, on the real Present surface (HARD RULE #23). Present mounts the same
// `ChartDetailLayer` as the Playground and the Studio preview (PINNED mode), and routes Escape
// through the layer's `handleKey` first: an Escape that closes an OPEN card is consumed, and an
// Escape with no card open falls through to leave Present. #2811 added outside-press dismissal to
// the layer; this spec pins that it did not disturb Present's Escape contract.

test.describe.configure({ timeout: 120_000 });

const DECK = [
	'---', 'marp: true', 'palette: indaco', '---', '',
	'<!-- @meta{layout=bar} -->', '', '## EMEA is where the quarter was won.', '',
	'- North America `$4.1M`', '  - Flat on last year.',
	'- LATAM `$1.2M`', '  - Two new logos.',
	'- EMEA `$6.8M`', '  - Three renewals landed.', '',
].join('\n');

test('the chart card in Present closes on a press outside, and Escape closes the card before it leaves Present', async ({ page }) => {
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog).toBeVisible();
	const frame = dialog.frameLocator('[aria-label="Presented slide"] iframe.live');
	const card = page.locator('[data-slot="popover-content"][data-state="open"]').filter({ hasText: 'EMEA' });
	const openCard = async () => {
		await page.mouse.move(5, 5);
		const bar = await frame.locator('rect.bar-mark[data-mark="2"]').boundingBox();
		if (!bar) throw new Error('no EMEA bar');
		await page.mouse.move(bar.x + bar.width / 2 - 30, bar.y + bar.height / 2 - 30);
		await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2, { steps: 10 });
		await expect(card).toBeVisible({ timeout: 15_000 });
	};

	// A press outside the slide closes the card and leaves Present open.
	await openCard();
	await page.mouse.click(2, 2);
	await expect(card).toBeHidden({ timeout: 5_000 });
	await expect(dialog).toBeVisible();

	// ONE Escape closes the card and nothing else: the dialog stays.
	await openCard();
	await page.keyboard.press('Escape');
	await expect(card).toBeHidden({ timeout: 5_000 });
	await expect(dialog).toBeVisible();

	// With no card open, ONE Escape leaves Present: the test never enters fullscreen (`document.fullscreenElement` stays
	// null here), so no press is spent leaving it. A lost Escape fails here instead of being pressed again (F9).
	expect(await page.evaluate(() => !!document.fullscreenElement), 'witness: Present holds no fullscreen in this test').toBe(false);
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

// The card passes the pointer through, so nobody can scroll it: a long note after a short one must move the card, not cut it.
test('stepping from a short note to a long one shows the whole card', async ({ page }) => {
	await gotoStudio(page);
	const long = Array.from({ length: 6 }, (_, i) => `  - Note ${i} with a good deal of explanation about what moved the number this quarter and why it matters.`).join('\n');
	await setEditorContent(page, DECK.replace('LATAM `$1.2M`\n  - Two new logos.', `LATAM \`$4.3M\`\n${long}`).replace('$6.8M', '$20M'));
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const frame = page.getByRole('dialog', { name: 'Present' }).frameLocator('[aria-label="Presented slide"] iframe.live');
	// The layer that hears the keys goes over the chart after its bars are drawn; a key pressed before that is lost.
	await expect
		.poll(async () => {
			const b = await frame.locator('rect.bar-mark[data-mark="0"]').boundingBox();
			return !!b && page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('db-pp-charthit') ?? false, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
		}, { timeout: 20_000 })
		.toBe(true);
	const card = page.locator('[data-slot="popover-content"][data-state="open"]');
	await page.keyboard.press('1');
	await expect(card).toContainText('North America');
	await page.keyboard.press('2');
	await expect(card).toContainText('Note 5');
	await expect.poll(() => card.evaluate((e) => ({ cut: e.scrollHeight > e.clientHeight + 1, onScreen: e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().bottom <= window.innerHeight }))).toEqual({ cut: false, onScreen: true });
});
