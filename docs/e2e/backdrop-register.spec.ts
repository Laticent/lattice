import { CHROME, expect, gotoStudio, openDeckSettingsAt, openInspector, persistedSource, setEditorContent, test } from './studio-fixture';

// The `finish:` line's strength and mask axes in their two Studio surfaces (engineering/decisions/2026-09-26-backdrop-register.md,
// once the old key's own register): the deck Strength and Mask rows under Finish, and the per-slide strength + mask rows
// in Slide settings.
// Asserted on the persisted source, which is what the engine reads.

const DECK = '---\ntitle: Finish axes\nfinish: atrium\n---\n\n# Finish axes\n\n## One\n\nBody.\n';

test.beforeEach(async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await setEditorContent(page, DECK);
});

// Each functional test runs twice: untagged for the Chromium desktop project, and as an
// @webkit-tablet twin for the WebKit project, which only runs tests carrying that tag (and the
// desktop project skips any title that names @webkit), per playwright.config.ts.
for (const tag of ['', ' @webkit-tablet']) {
	test(`deck settings: the Strength and Mask rows write their words onto the \`finish:\` line${tag}`, async ({ page }) => {
		await openInspector(page);
		await page.getByRole('combobox', { name: 'Finish strength' }).click();
		await page.getByRole('option', { name: '40%' }).click();
		await expect.poll(() => persistedSource(page)).toMatch(/\\nfinish: (\\"atrium 40\\"|atrium 40)\\n/);
		await page.getByRole('combobox', { name: 'Finish mask' }).click();
		await page.getByRole('option', { name: 'Clear behind' }).click();
		// The Studio writer may quote a value with a space (`finish: "atrium 40 clear"`); the engine unquotes it
		// (resolve-finish.js reads through frontMatterScalar), so either spelling is the same setting.
		await expect.poll(() => persistedSource(page)).toMatch(/\\nfinish: (\\"atrium 40 clear\\"|atrium 40 clear)\\n/);
		// Both axes back to Auto leaves the name alone on the line.
		await page.getByRole('combobox', { name: 'Finish strength' }).click();
		await page.getByRole('option', { name: "Auto — Finish's own" }).click();
		await page.getByRole('combobox', { name: 'Finish mask' }).click();
		await page.getByRole('option', { name: "Auto — Finish's own" }).click();
		await expect.poll(() => persistedSource(page)).toMatch(/\\nfinish: atrium\\n/);
	});

	// The keep-outs (2026-11-20): two more mask words, each one option in both mask menus.
	test(`the keep-outs: deck and slide mask menus write \`clear-hero\` and \`clear-footer\`${tag}`, async ({ page }) => {
		await openInspector(page);
		await page.getByRole('combobox', { name: 'Finish mask' }).click();
		await page.getByRole('option', { name: 'Clear footer and hero' }).click();
		await expect.poll(() => persistedSource(page)).toMatch(/\\nfinish: (\\"atrium clear-hero\\"|atrium clear-hero)\\n/);
		await page.getByRole('button', { name: CHROME.slideSettings }).first().click();
		await page.getByRole('combobox', { name: 'Finish mask' }).filter({ visible: true }).first().click();
		await page.getByRole('option', { name: 'Clear the footer' }).click();
		await expect.poll(() => persistedSource(page)).toContain('finish-clear-footer');
	});

	test(`deck settings: no Strength row without a finish${tag}`, async ({ page }) => {
		await setEditorContent(page, '---\ntitle: Plain\n---\n\n# Plain\n');
		await openInspector(page);
		await expect(page.getByRole('combobox', { name: 'Finish strength' })).toHaveCount(0);
	});

	test(`slide settings: strength and mask write \`finish-*\` axis tokens on the slide${tag}`, async ({ page }, info) => {
		await page.getByRole('button', { name: CHROME.slideSettings }).first().click();
		await page.getByRole('radio', { name: '60' }).click();
		await expect.poll(() => persistedSource(page)).toContain('finish-60');
		await page.getByRole('combobox', { name: 'Finish mask' }).filter({ visible: true }).first().click();
		await page.getByRole('option', { name: 'Window · top right' }).click();
		await expect.poll(() => persistedSource(page)).toContain('finish-spot-tr');
		await page.getByRole('radio', { name: '60' }).scrollIntoViewIfNeeded();
		await page.screenshot({ path: info.outputPath('finish-axes-slide-desktop.png') });
	});
}

// Screenshot evidence at the three shipped widths (QUALITY BAR). Not a golden diff: the shots
// land in test-results for a human to look at.
for (const [label, width, height] of [
	['desktop', 1440, 900],
	['tablet', 820, 1180],
	['mobile', 390, 844],
] as const) {
	test(`@crosswidth the deck finish Strength and Mask rows at ${label} (${width}px)`, async ({ page }, info) => {
		await setEditorContent(page, DECK.replace('finish: atrium', 'finish: atrium 40 clear'));
		await page.setViewportSize({ width, height });
		await openDeckSettingsAt(page, width);
		const strength = page.getByRole('combobox', { name: 'Finish strength' }).filter({ visible: true }).first();
		await strength.scrollIntoViewIfNeeded();
		await expect(strength).toContainText('40%');
		await expect(page.getByRole('combobox', { name: 'Finish mask' }).filter({ visible: true }).first()).toContainText('Clear behind');
		await page.screenshot({ path: info.outputPath(`finish-axes-deck-${label}.png`) });
	});
}
