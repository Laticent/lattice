import { expect, test } from '@playwright/test';
import { CHROME, gotoStudio, livePreview, SHARE_EXPORTS, setEditorContent } from './studio-fixture';

// A ```functionplot fence draws in the Studio, and its non-ASCII text survives.
//
// Until 2026-09-24 it drew NOWHERE on the docs site: the runtime inflates the placeholder only
// when `window.functionPlot` exists, and no docs host loaded the library, so the preview showed
// an empty stage and the Read pane had no figure. The runtime now loads function-plot.js on
// demand from beside itself (lib/runtime/index.js `ensureFunctionPlot`; staged by
// docs/scripts/sync-playground-assets.mjs). The label is `x²` because the same pass fixed the
// decoder that drew it as `xÂ²` (lib/core/base64-utf8.js), and the Read pane arm checks the
// viewBox that lets the re-hosted figure scale to the column instead of clipping
// (lib/core/function-plot-viewbox.js).
//
// Both arms below draw IN-PAGE, as the CLI's export page does (the Read pane bakes through the export capture frame), and
// function-plot compiles each formula with `new Function`. Under the Studio's policy, which never grants `'unsafe-eval'`,
// a srcdoc frame inherited the refusal and the plot settled as `error`; the frames now open in the capture shell
// (lib/export/capture-frame-shell.mjs, engineering/decisions/2026-12-11-studio-csp.md §3).
const DECK = `---
theme: indaco
---

# A plot with a superscript

The next slide draws a parabola and labels its axis with a superscript two.

---

## The square

\`\`\`functionplot
{
  "data": [{ "fn": "x^2" }],
  "xAxis": { "domain": [-3, 3], "label": "x" },
  "yAxis": { "domain": [0, 9], "label": "x²" },
  "grid": true
}
\`\`\`
`;

test('a function plot draws in the Studio preview and the Read pane, with x² intact', async ({ page }) => {
	await gotoStudio(page);
	await setEditorContent(page, DECK);

	const labels = livePreview(page).locator('.functionplot text.axis-label');
	await expect(labels).toHaveCount(2, { timeout: 30_000 });
	expect(await labels.allTextContents()).toContain('x²');

	// The article is a Read-stop verb: step the dial to Read, then use its bar button.
	await page.getByRole('button', { name: CHROME.postureStops[0] }).click();
	await page.getByRole('button', { name: CHROME.readArticle }).click();
	const article = page.locator('article.st-read-article');
	const readLabels = article.locator('text.axis-label');
	await expect(readLabels).toHaveCount(2, { timeout: 30_000 });
	expect(await readLabels.allTextContents()).toContain('x²');
	await expect(article.locator('svg.function-plot')).toHaveAttribute('viewBox', /^0 0 \d+(\.\d+)? \d+(\.\d+)?$/);
});

test('the vector Print draws the function plot, not its source', async ({ page }) => {
	test.setTimeout(120_000);
	// In the print frame, print() records the plot's settle state instead of opening the dialog.
	await page.addInitScript(() => {
		if (window.top === window) return;
		window.print = () => {
			const top = window.top as unknown as { __printLog?: unknown[] };
			top.__printLog ??= [];
			top.__printLog.push({
				settle: [...document.querySelectorAll('[data-lattice-settle]')].map((e) => e.getAttribute('data-lattice-settle')),
				curves: document.querySelectorAll('.functionplot path.line').length,
			});
		};
	});
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	const dialog = page.getByRole('dialog');
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	await dialog.getByRole('button', { name: SHARE_EXPORTS.print.row }).click();
	await expect(dialog.getByRole('img', { name: 'Print preview slide 1' })).toBeVisible({ timeout: 60_000 });
	await dialog.getByRole('radio', { name: '1-up', exact: true }).click();
	await dialog.getByRole('button', { name: 'Print', exact: true }).click();
	await expect.poll(() => page.evaluate(() => ((window as unknown as { __printLog?: unknown[] }).__printLog ?? []).length), { timeout: 60_000 }).toBeGreaterThan(0);
	const [printed] = await page.evaluate(() => (window as unknown as { __printLog: { settle: string[]; curves: number }[] }).__printLog);
	expect(printed.settle).toEqual(['rendered']);
	expect(printed.curves).toBe(1);
});
