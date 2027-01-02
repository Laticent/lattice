import type { Locator, Page } from '@playwright/test';
import { insertVia, openDeckInCompose } from './compose-insert';
import { CHROME, expect, gotoStudio, openAddSlide, openChat, openChatAtWidth, openSettings, openStudioMenu, test } from './studio-fixture';

// Typing right after a panel opens never closes it (#4919). Radix focuses a panel's first control, which in the shared
// header is Close (a phone's back chevron), so the first space pressed it and the panel was gone with the words.
// `skipHeader` (ui/panel.tsx) puts the focus on the panel, or leaves it in the field the panel focuses itself. Send feedback
// is opened in order to type, so a mouse or a keyboard starts in its text box; a finger does not (`firstField`).
// The icon grid and the slide picker already did that: their tests are guards, the others fail without `skipHeader`.

const DECK = ['<!-- @meta{layout=content} -->', '', '## Title', '', 'Some words here. `^{database, lg}`'].join('\n');

/** The panel is up, not its loading shell: the shell draws the same rows, and the swap hands the focus over again. */
async function loaded(page: Page, ready: Locator): Promise<void> {
	await expect(ready).toBeVisible();
	await expect(page.locator('[data-panel-shell]')).toHaveCount(0);
}

async function typingKeepsItOpen(page: Page, panel: Locator, ready: Locator): Promise<void> {
	await loaded(page, ready);
	// The focus has moved in: until then the keys belong to what opened the panel.
	await expect.poll(() => panel.evaluate((el) => el.contains(document.activeElement)), 'the focus moves into the panel').toBe(true);
	const first = await panel.evaluate((el) => ({ header: !!document.activeElement?.closest('[data-panel-header]'), field: document.activeElement !== el && !!document.activeElement?.matches('input, textarea, [contenteditable]') }));
	await page.keyboard.press('a');
	await page.keyboard.press('Space');
	// The state, not visibility: a panel on its way out is still drawn while it slides.
	await expect(panel, 'the space did not close the panel').toHaveAttribute('data-state', 'open');
	expect(first.header, 'no header button held the focus').toBe(false);
	// A finger: opening a panel does not raise the keyboard.
	if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) expect(first.field, 'no text field held the focus on a touch screen').toBe(false);
}

test('typing right after Send feedback opens keeps it open @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	await gotoStudio(page);
	await openChat(page);
	const box = page.getByRole('textbox', { name: 'Message Mastro' });
	await box.fill('/feedback');
	await box.press('Enter');
	const panel = page.getByRole('dialog', { name: 'Send feedback' });
	await typingKeepsItOpen(page, panel, panel.getByRole('textbox', { name: 'Feedback for the Feybon team' }));
});

test('typing right after Settings opens keeps it open @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	await gotoStudio(page);
	await openSettings(page);
	const panel = page.getByRole('dialog', { name: 'Settings', exact: true });
	await typingKeepsItOpen(page, panel, panel.getByRole('button', { name: /^Tours and help/ }));
});

test('typing right after the photo picker opens keeps it open', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	await page.locator('.cs-slide-active p').first().click();
	await insertVia(page, 'Image');
	const panel = page.getByRole('dialog', { name: 'Choose a photo' });
	await typingKeepsItOpen(page, panel, panel.getByText('Your Library has no photos yet'));
});

test('typing right after the icon grid opens keeps it open', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	await page.getByRole('button', { name: 'Edit icon database' }).click();
	await page.getByRole('button', { name: 'Change icon' }).click();
	const panel = page.getByRole('dialog', { name: 'Insert an icon' });
	await typingKeepsItOpen(page, panel, panel.getByRole('textbox', { name: 'Search icons' }));
});

test('typing right after the slide picker opens keeps it open', async ({ page }) => {
	await gotoStudio(page);
	await openAddSlide(page);
	const panel = page.getByRole('dialog', { name: CHROME.addSlideDialog }).filter({ visible: true });
	await typingKeepsItOpen(page, panel, panel.getByPlaceholder(/Search \d+ slides/));
});

test('by keyboard: Enter opens Settings, Tab reaches its first control, Escape closes it and gives the focus back', async ({ page }) => {
	await gotoStudio(page);
	const rail = page.getByRole('button', { name: CHROME.workspaceSettings, exact: true }).filter({ visible: true }).first();
	await rail.focus();
	await page.keyboard.press('Enter');
	const panel = page.getByRole('dialog', { name: 'Settings', exact: true });
	await loaded(page, panel.getByRole('button', { name: /^Tours and help/ }));
	await expect(panel).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(panel.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(panel).toHaveCount(0);
	await expect(rail).toBeFocused();
});

const feedback = (page: Page) => page.getByRole('dialog', { name: 'Send feedback' });
const words = (page: Page) => feedback(page).getByRole('textbox', { name: 'Feedback for the Feybon team' });
const menuButton = (page: Page) => page.getByRole('button', { name: /^(Menu|More controls)$/ }).filter({ visible: true }).first();
const menuItem = (page: Page) => page.getByRole('menuitem', { name: /^Send feedback/ });

// Two titles, because a test named for WebKit does not run in desktop Chromium.
for (const where of ['@gecko', '@webkit-tablet']) {
	test(`by mouse: Send feedback starts in its text box, and Escape gives the focus back to the menu button ${where}`, async ({ page }) => {
		await gotoStudio(page);
		await openStudioMenu(page);
		await menuItem(page).click();
		await expect(words(page)).toBeFocused();
		await page.keyboard.type('It works ');
		await expect(words(page)).toHaveValue('It works ');
		await page.keyboard.press('Escape');
		await expect(feedback(page)).toHaveCount(0);
		await expect(menuButton(page)).toBeFocused();
		// The draft is kept, and the caret comes back after it.
		await openStudioMenu(page);
		await menuItem(page).click();
		await expect(words(page)).toBeFocused();
		await page.keyboard.type('well');
		await expect(words(page)).toHaveValue('It works well');
	});
}

test('by keyboard: Send feedback starts in its text box, and Escape gives the focus back to the menu button', async ({ page }) => {
	await gotoStudio(page);
	await menuButton(page).focus();
	await page.keyboard.press('Enter');
	await menuItem(page).focus();
	await page.keyboard.press('Enter');
	await expect(words(page)).toBeFocused();
	await page.keyboard.type('It works ');
	await expect(words(page)).toHaveValue('It works ');
	await page.keyboard.press('Escape');
	await expect(feedback(page)).toHaveCount(0);
	await expect(menuButton(page)).toBeFocused();
});

test.describe('by touch', () => {
	test.use({ hasTouch: true });
	for (const { name, viewport } of [{ name: 'phone', viewport: { width: 390, height: 844 } }, { name: 'tablet', viewport: { width: 820, height: 1180 } }]) {
		const start = async (page: Page) => {
			await page.setViewportSize(viewport);
			await gotoStudio(page);
			expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'this run is a touch screen').toBe(true);
		};
		test(`Send feedback on a ${name} keeps the keyboard down until a tap`, async ({ page }) => {
			await start(page);
			await menuButton(page).tap();
			await (name === 'phone' ? page.getByRole('dialog', { name: CHROME.moreControls }).getByRole('button', { name: /^Send feedback/ }) : menuItem(page)).tap();
			await expect(words(page)).toBeVisible();
			await expect(feedback(page)).toBeFocused();
			await words(page).tap();
			await expect(words(page)).toBeFocused();
		});
		test(`/feedback on a ${name}: Return on the screen keyboard does not start in the text box`, async ({ page }) => {
			await start(page);
			await openChatAtWidth(page, viewport.width);
			const box = page.getByRole('textbox', { name: 'Message Mastro' });
			await box.fill('/feedback');
			await box.press('Enter');
			await expect(words(page)).toBeVisible();
			await expect(feedback(page)).toBeFocused();
		});
		test(`Settings on a ${name} keeps the keyboard down`, async ({ page }) => {
			await start(page);
			await openSettings(page);
			const panel = page.getByRole('dialog', { name: 'Settings', exact: true });
			await loaded(page, panel.getByRole('button', { name: /^Tours and help/ }));
			await expect(panel).toBeFocused();
		});
	}
});
