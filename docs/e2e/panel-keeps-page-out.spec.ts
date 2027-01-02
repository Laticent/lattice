import { NOTIFY_ACTION_EVENT } from '../src/lib/notify';
import { RENDER_NOTICES } from './storage-pin';
import { expect, gotoStudio, test } from './studio-fixture';

test.use({ storageState: RENDER_NOTICES });

// With a panel open, a notice's button is for use and the page behind is not, also after the screen turns
// (ui/persistent-surface.tsx). Turning mounts controls behind the panel that were not there when it opened.
for (const { tag, from, to, late } of [
	{ tag: '@crosswidth @webkit-phone', from: { width: 402, height: 714 }, to: { width: 874, height: 402 }, late: 'Next slide' },
	{ tag: '@crosswidth @webkit-tablet', from: { width: 820, height: 1106 }, to: { width: 1180, height: 746 }, late: 'Open Library' },
]) {
	test(`${tag} ${from.width}px: the page behind Share stays out when the screen turns, and a notice does not`, async ({ page }) => {
		await page.setViewportSize(from);
		await gotoStudio(page);
		await page.getByRole('button', { name: 'Share', exact: true }).filter({ visible: true }).first().click();
		const panel = page.locator('[data-slot="persistent-surface-box"][role="dialog"]');
		await expect(panel.getByText('Present link')).toBeVisible();
		await page.setViewportSize(to);
		// Drawn behind the panel by the turn.
		await expect(page.locator(`button[aria-label="${late}"]`).filter({ visible: true }).first()).toBeAttached();
		const reachable = () =>
			page.evaluate(() =>
				[...document.querySelectorAll('button, a[href], input, textarea, select')]
					.filter((el) => el.getClientRects().length && !el.closest('[inert], [aria-hidden="true"], [data-slot="persistent-surface"], [data-sonner-toaster]'))
					.map((el) => el.getAttribute('aria-label') ?? el.textContent),
			);
		await expect.poll(reachable, { message: 'controls behind the panel that a keyboard or VoiceOver can reach' }).toEqual([]);

		await page.evaluate((type) => {
			const onClick = () => document.body.setAttribute('data-undone', '');
			window.dispatchEvent(new CustomEvent(type, { cancelable: true, detail: { message: 'Words discarded', opts: { label: 'Undo', onClick, duration: Number.POSITIVE_INFINITY } } }));
		}, NOTIFY_ACTION_EVENT);
		// Safari hides what is outside an `aria-modal` box from VoiceOver, so no box here may claim it.
		await expect(page.locator('[aria-modal="true"]')).toHaveCount(0);
		await page.locator('[data-sonner-toaster]').getByRole('button', { name: 'Undo' }).click();
		await expect(page.locator('body')).toHaveAttribute('data-undone', '');
		await page.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);
		// The editor too where it shows. On a phone held sideways the page itself keeps it out, because only the deck shows.
		if (to.width > 1000) await expect(page.locator('[inert]').filter({ has: page.locator('.cm-content') })).toHaveCount(0);
		await expect.poll(reachable, { message: 'controls behind the panel, once it is closed' }).toContain(late);
	});
}

// A live session can start Present for someone who has a panel open. Pressed by script here: the panel covers the button.
test('@crosswidth @webkit-phone Present opened over a panel answers the first tap', async ({ page }) => {
	await page.setViewportSize({ width: 402, height: 714 });
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Share', exact: true }).filter({ visible: true }).first().click();
	const panel = page.locator('[data-slot="persistent-surface-box"][role="dialog"]');
	await expect(panel.getByText('Present link')).toBeVisible();
	const present = page.getByRole('dialog', { name: 'Present', exact: true });
	// Nothing opens while the Studio is still opening the deck.
	await expect(async () => {
		await page.locator('button[aria-label="Present"]').filter({ visible: true }).first().evaluate((el: HTMLElement) => el.click());
		await expect(present).toBeVisible({ timeout: 1000 });
	}).toPass();
	// A touch on the slide is Present's: sideways it is what brings the controls back. It once went to the panel underneath.
	const hit = () => page.evaluate(() => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('[data-slot="persistent-surface"]'));
	expect(await hit()).toBe(false);
	await page.setViewportSize({ width: 874, height: 402 });
	await page.mouse.click(437, 200);
	await page.mouse.click(437, 200);
	await expect(panel).toHaveCount(1);
	await page.setViewportSize({ width: 402, height: 714 });
	await present.getByRole('button', { name: 'Exit present' }).click();
	await expect(present).toHaveCount(0);
	await expect(panel).toBeVisible();
});
