import { connectMockModel, routeMockModel, say, text } from './mock-model';
import { expect, gotoStudio, openChatAtWidth, test } from './studio-fixture';

// THE CHAT'S `/` MENU (owner, 2026-12-15: "Go, as designed"). Anything typed that starts with `/` is an action, not a
// message: a menu lists every action; the Studio's verbs run at once, the prompt actions fill the box and never send.
// The `/` button opens the same menu at every width. `//` and Esc are the escape hatches. Matching is unit-tested in
// src/components/studio/slash-actions.test.ts; this spec drives the real Studio.

const box = (page: import('@playwright/test').Page) => page.getByRole('textbox', { name: 'Message Mastro' });
/** The person's words in a request: the turn's text up to the deck context the chat appends after them. */
const asked = (messages: { content: unknown }[] | undefined) => text(messages?.at(-1)?.content).split('\n')[0];
const menu = (page: import('@playwright/test').Page) => page.getByRole('listbox', { name: 'Actions' });

/** The Studio with its chat open on a MOCKED model (HARD RULE #24) that answers "ok"; returns every request. */
async function chatWithMockModel(page: import('@playwright/test').Page) {
	await connectMockModel(page);
	const requests = await routeMockModel(page, () => say('ok'));
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	return requests;
}

test('/ opens the menu, typing filters it, and Enter runs a Studio verb at once @crosswidth', async ({ page }) => {
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	await box(page).fill('/');
	await expect(menu(page)).toBeVisible();
	await expect(menu(page).getByRole('option', { name: /\/tighten/ })).toBeVisible();
	await expect(menu(page).getByRole('option', { name: /\/present/ })).toBeVisible();
	await box(page).fill('/feedb');
	await expect(menu(page).getByRole('option')).toHaveCount(1);
	await expect(box(page)).toHaveAttribute('aria-activedescendant', /feedback$/);
	await box(page).press('Enter');
	await expect(page.getByRole('dialog', { name: 'Send feedback' })).toBeVisible();
	await page.getByRole('dialog', { name: 'Send feedback' }).getByRole('button', { name: 'Cancel' }).click();
	await expect(box(page)).toHaveValue('');
	await expect(menu(page)).toHaveCount(0);
});

test('a prompt action fills the box and never sends; arrow keys move the pick @crosswidth @gecko', async ({ page }) => {
	const requests = await chatWithMockModel(page);
	await box(page).fill('/');
	await box(page).press('ArrowDown');
	await expect(box(page)).toHaveAttribute('aria-activedescendant', /critique$/);
	await expect(menu(page).getByRole('option', { name: /\/critique/ })).toHaveAttribute('aria-selected', 'true');
	await box(page).press('Enter');
	await expect(box(page)).toHaveValue(/^Critique this deck/);
	await expect(menu(page)).toHaveCount(0);
	// The person reads the instruction and presses Send: ONE request, so the pick itself sent nothing.
	await box(page).press('Enter');
	await expect(page.getByText('ok', { exact: true })).toBeVisible();
	expect(requests.length).toBe(1);
	expect(text(requests[0]?.at(-1)?.content)).toMatch(/^Critique this deck/);
});

test('// sends a literal slash, and Esc lets Enter send the text as typed @crosswidth', async ({ page }) => {
	const requests = await chatWithMockModel(page);
	await box(page).fill('//pdf is the export folder');
	await expect(menu(page)).toHaveCount(0);
	await box(page).press('Enter');
	await expect.poll(() => requests.length).toBe(1);
	expect(asked(requests[0])).toBe('/pdf is the export folder');
	await expect(page.getByText('ok', { exact: true })).toBeVisible();

	await box(page).fill('/xyz');
	await expect(menu(page)).toContainText('No action matches /xyz.');
	await box(page).press('Escape');
	await expect(menu(page)).toHaveCount(0);
	await box(page).press('Enter');
	await expect.poll(() => requests.length).toBe(2);
	expect(asked(requests[1])).toBe('/xyz');
	// Esc closed the menu, not the chat: the chat sheet (Radix, on tablet and phone) did not hear it.
	await expect(box(page)).toBeVisible();

	// Esc holds only for the name it closed on: change the name and the menu is back, and Enter runs it.
	await box(page).fill('/xy');
	await box(page).press('Escape');
	await box(page).fill('/feedback');
	await expect(menu(page)).toBeVisible();
	await box(page).press('Enter');
	await expect(page.getByRole('dialog', { name: 'Send feedback' })).toBeVisible();
	expect(requests.length).toBe(2);
});

test('a slash that names no action is never sent: the menu says so @crosswidth', async ({ page }) => {
	const requests = await chatWithMockModel(page);
	await box(page).fill('/xyz and more words');
	await box(page).press('Enter');
	await expect(menu(page)).toContainText('No action called /xyz is available here.');
	await expect(box(page)).toHaveValue('/xyz and more words');
	// The next real message is the FIRST request: the slash before it never left.
	await box(page).fill('hello');
	await box(page).press('Enter');
	await expect(page.getByText('ok', { exact: true })).toBeVisible();
	expect(requests.map(asked)).toEqual(['hello']);
});

test('the / button opens the same menu; a tap on a row runs it @crosswidth @webkit-phone @parity', async ({ page }) => {
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
	const button = page.getByRole('button', { name: 'Actions', exact: true });
	await expect(button).toHaveAttribute('aria-expanded', 'false');
	await button.click();
	await expect(menu(page)).toBeVisible();
	await expect(button).toHaveAttribute('aria-expanded', 'true');
	await expect(box(page)).toHaveValue('/');
	await menu(page).getByRole('option', { name: /\/tighten/ }).click();
	await expect(box(page)).toHaveValue(/^Tighten the wording on this slide/);
	await expect(menu(page)).toHaveCount(0);

	// Over a draft, the button keeps the draft: a prompt action puts its instruction in front of it.
	await box(page).fill('keep the title');
	await button.click();
	await expect(menu(page)).toBeVisible();
	await menu(page).getByRole('option', { name: /\/notes/ }).click();
	await expect(box(page)).toHaveValue(/^Write speaker notes for this slide: .* keep the title$/);

	// A Studio verb picked over a draft runs and leaves the draft in the box.
	await box(page).fill('keep this draft');
	await button.click();
	await menu(page).getByRole('option', { name: /\/dark-mode/ }).click();
	await expect(menu(page)).toHaveCount(0);
	await expect(box(page)).toHaveValue('keep this draft');

	// A second press closes it.
	await box(page).fill('');
	await button.click();
	await expect(menu(page)).toBeVisible();
	await button.click();
	await expect(menu(page)).toHaveCount(0);
	await expect(box(page)).toHaveValue('');
});
