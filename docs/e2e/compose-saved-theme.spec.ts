import { CHROME, editorText, expect, expectNotice, gotoStudio, livePreview, setCodeEditorContent, setEditorContent, test } from './studio-fixture';

// A SAVED THEME'S OWN PILL STYLE REACHES COMPOSE.
//
// Compose takes the pill rules from the build and does not read the preview's engine sheet
// (engineering/decisions/2026-12-27-studio-phone-ready-freeze.md). A saved theme's rules live only in that sheet, so the
// Studio hands Compose the theme's CSS and Compose reads the sheet when it names a pill. Without that, the pill on the
// slide and the pill in Compose would differ and nothing would say so.

test('a pill styled by a saved theme looks the same in Compose as on the slide', async ({ page }) => {
	test.slow();
	await gotoStudio(page);
	await page.getByRole('button', { name: CHROME.workspaceLauncher }).click();
	await page.getByRole('menuitem', { name: /Foundry/ }).click();
	await page.getByRole('textbox', { name: 'Palette name' }).fill('pilltide');
	await page.getByRole('button', { name: 'CSS', exact: true }).click();
	const css = page.locator('.cm-content[aria-label="Palette CSS"]');
	await expect(css).toBeVisible();
	await css.click();
	const own = 'section .fey-pill { border-radius: 3px !important; background: rgb(12, 34, 56) !important; }';
	await setCodeEditorContent(page, 'Palette CSS', `${await editorText(page, 'Palette CSS')}\n${own}\n`);
	await expect(page.getByText('Hand-edited')).toBeVisible();
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expectNotice(page, /Saved .*palette library/);
	await page.getByRole('button', { name: 'Back to Compose' }).click();
	await setEditorContent(page, '---\npalette: pilltide\n---\n\n## Status `{SHIPPED}` today\n\nBody.\n');

	const look = (el: Element) => {
		const s = getComputedStyle(el);
		return [s.backgroundColor, s.borderTopLeftRadius];
	};
	const slide = livePreview(page).locator('section .fey-pill').first();
	await expect(slide).toHaveCSS('background-color', 'rgb(12, 34, 56)');
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	const pill = page.locator('.cs-slide .fey-pill').first();
	await expect(pill).toBeVisible();
	await expect(pill).toHaveCSS('background-color', 'rgb(12, 34, 56)');
	expect(await pill.evaluate(look)).toEqual(await slide.evaluate(look));
});
