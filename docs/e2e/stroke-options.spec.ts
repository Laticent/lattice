import { expect, test } from '@playwright/test';
import { CHROME, gotoStudio, openDeckSettingsAt, openSection, persistedSource, setEditorContent, waitForStudioPaint } from './studio-fixture';

// Renames Q2: `bar` split by meaning, so the eyebrow mark and the stamp shape are `stroke`. Studio → Accent writes
// the new word for each. The engine and lint side is test/unit/core/q2-key-renames.test.js.

const DECK = '---\nmarp: true\npalette: indaco\n---\n\n# Stroke options\n\n---\n\n<!-- @meta{class=draft} -->\n\n## A slide\n\nBody\n';

for (const [label, width, height] of [
	['desktop', 1440, 900],
	['tablet', 820, 1180],
	['mobile', 390, 844],
] as const) {
	test(`@crosswidth @webkit-tablet @gecko Eyebrow and stamp shape write stroke at ${label} (${width}px)`, async ({ page }, testInfo) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await gotoStudio(page);
		await waitForStudioPaint(page);
		await setEditorContent(page, DECK);
		await page.setViewportSize({ width, height });
		await openDeckSettingsAt(page, width);
		await openSection(page, CHROME.deckTab.accent);

		const source = async () => {
			const raw = await persistedSource(page);
			return raw ? (JSON.parse(raw) as string) : '';
		};
		await expect.poll(() => source()).toContain('# Stroke options');

		await page.getByRole('combobox', { name: 'Choose eyebrow' }).click();
		await expect(page.getByRole('option', { name: 'Bar', exact: true })).toHaveCount(0);
		await page.getByRole('option', { name: 'Stroke', exact: true }).click();
		await expect.poll(() => source()).toContain('eyebrow: stroke');

		await page.getByRole('combobox', { name: 'Choose stamp shape' }).click();
		await expect(page.getByRole('option', { name: 'Bar', exact: true })).toHaveCount(0);
		await page.getByRole('option', { name: 'Stroke', exact: true }).click();
		await expect.poll(() => source()).toContain('stamp-shape: stroke');
		await expect.poll(() => source()).not.toMatch(/: bar\b/);

		await page.screenshot({ path: testInfo.outputPath(`stroke-options-${label}.png`) });
	});
}
