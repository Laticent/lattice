import { expect, gotoStudio, openChat, test } from './studio-fixture';

// Feedback for the Lattice team (studio-watch PR6, owner 2026-12-15): `/feedback` in the Studio chat opens the feedback
// popup on this device, with the words after it, and never reaches the model or the thread. The popup is one text box,
// Cancel and Open on GitHub (design/editorial.md §Studio buttons that commit). No model is connected here: the command
// works without one.

const popup = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Send feedback' });

test('/feedback in the chat opens the popup with its words, and nothing enters the thread @crosswidth', async ({ page }) => {
	await gotoStudio(page);
	await openChat(page);
	const box = page.getByRole('textbox', { name: 'Message Mastro' });
	await box.fill('/feedback The PDF export skips the last slide');
	await box.press('Enter');
	await expect(popup(page)).toBeVisible();
	await expect(popup(page).getByRole('textbox', { name: 'Feedback for the Lattice team' })).toHaveValue('The PDF export skips the last slide');
	// The act is named; there is no OK. Open on GitHub is a real link to a prefilled issue, and nothing has been sent.
	const go = popup(page).getByRole('link', { name: 'Open on GitHub' });
	await expect(go).toHaveAttribute('href', /github\.com\/Laticent\/lattice\/issues\/new\?.*The\+PDF\+export\+skips/);
	await popup(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(popup(page)).toHaveCount(0);
	// The chat box was cleared, and the thread holds no bubble with the command or its words: it never reached the model.
	await expect(box).toHaveValue('');
	await expect(page.getByText('/feedback The PDF export')).toHaveCount(0);
});

test('Cancel closes the popup and keeps the draft; a bare /feedback reopens it as it was @crosswidth', async ({ page }) => {
	await gotoStudio(page);
	await openChat(page);
	const box = page.getByRole('textbox', { name: 'Message Mastro' });
	await box.fill('/feedback');
	await box.press('Enter');
	const text = popup(page).getByRole('textbox', { name: 'Feedback for the Lattice team' });
	await expect(text).toHaveValue('');
	await expect(popup(page).getByRole('button', { name: 'Open on GitHub' })).toBeDisabled();
	await text.fill('Dark mode is too dim on my laptop');
	await popup(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(popup(page)).toHaveCount(0);
	await box.fill('/feedback');
	await box.press('Enter');
	await expect(popup(page).getByRole('textbox', { name: 'Feedback for the Lattice team' })).toHaveValue('Dark mode is too dim on my laptop');
});
