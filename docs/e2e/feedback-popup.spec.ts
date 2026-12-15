import { RECORD_VERSION } from '../src/lib/crash-sentinel';
import { connectMockModel, routeMockModel, say, text, toolCall } from './mock-model';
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

// "Attach the error log" on the real Studio (owner: "Attachable, with review"): off by default; ticked, the log the
// Settings panel would copy shows in full, and only then rides the GitHub link. The deck the record names stays out.
test('Attach the error log shows the log for review and only then adds it to the link @crosswidth', async ({ page }) => {
	const started = Date.now() - 120_000;
	const rec = { v: RECORD_VERSION, id: 'fb-attach', startedAt: started, lastBeat: started + 5_000, page: '/studio/', ua: 'e2e', nav: 'navigate', context: { Deck: 'The Seven Steps' }, crumbs: [], mem: [], errorCount: 2, errorGroups: [{ message: 'TypeError: caught for the feedback test', n: 2, firstT: 1_000, lastT: 4_000, source: 'console.error' }], stallCount: 0, longestStallMs: 0, closed: true };
	await page.addInitScript((r) => {
		if (!localStorage.getItem('lattice-studio-session-fb-attach')) localStorage.setItem('lattice-studio-session-fb-attach', JSON.stringify(r));
	}, rec);
	await gotoStudio(page);
	await openChat(page);
	const box = page.getByRole('textbox', { name: 'Message Mastro' });
	await box.fill('/feedback Export drops the last slide');
	await box.press('Enter');
	const sheet = popup(page);
	const link = () => sheet.getByRole('link', { name: 'Open on GitHub' }).getAttribute('href').then((h) => decodeURIComponent((h ?? '').replace(/\+/g, ' ')));
	const attach = sheet.getByRole('checkbox', { name: 'Attach the error log' });
	await expect(attach).not.toBeChecked();
	expect(await link()).not.toContain('caught for the feedback test');
	await attach.click();
	const shown = sheet.getByRole('textbox', { name: 'The error log that goes along' });
	await expect(shown).toHaveValue(/×2 TypeError: caught for the feedback test/);
	await expect.poll(link).toContain('×2 TypeError: caught for the feedback test');
	expect(await link()).not.toContain('The Seven Steps');
	await attach.click();
	await expect(shown).toHaveCount(0);
	expect(await link()).not.toContain('caught for the feedback test');
});

// THE CHAT TOOL'S WHOLE PATH on the real Studio (#4243 checker): a MOCKED model (HARD RULE #24: no key, no spend) calls
// `open_feedback`; the dispatcher runs the kernel; the chat host's guard reads the person's own words; only then does
// the popup open. The same tool call on deck feedback must leave the popup shut and tell the model to answer instead.
async function mockModelCallingOpenFeedback(page: import('@playwright/test').Page, summary: string) {
	await connectMockModel(page);
	const requests = await routeMockModel(page, (_m, n) => (n === 1 ? toolCall('open_feedback', { summary }) : say('Done.')));
	const toolResult = () => text(requests[1]?.find((x) => x.role === 'tool')?.content);
	return { requests, toolResult };
}

test('the chat tool opens the popup, prefilled, when the person writes to the Lattice team', async ({ page }) => {
	const { requests, toolResult } = await mockModelCallingOpenFeedback(page, 'PDF export crashes on the last slide');
	await gotoStudio(page);
	await openChat(page);
	await page.getByRole('textbox', { name: 'Message Mastro' }).fill('I want to report a bug to the Lattice team: the export crashes');
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(popup(page)).toBeVisible({ timeout: 30_000 });
	await expect(popup(page).getByRole('textbox', { name: 'Feedback for the Lattice team' })).toHaveValue('PDF export crashes on the last slide');
	await expect.poll(() => requests.length).toBeGreaterThanOrEqual(2);
	expect(toolResult()).toContain('The feedback popup is open');
});

test('the same tool call on deck feedback leaves the popup shut and tells the model to answer', async ({ page }) => {
	const { requests, toolResult } = await mockModelCallingOpenFeedback(page, 'feedback on the opening paragraph');
	await gotoStudio(page);
	await openChat(page);
	await page.getByRole('textbox', { name: 'Message Mastro' }).fill('send feedback on my opening paragraph');
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect.poll(() => requests.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
	expect(toolResult()).toContain('Not opened');
	await expect(popup(page)).toHaveCount(0);
});
