import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { printToPdf, recordPrintedPdf } from './print-pdf';
import { CHROME, gotoStudio, livePreview, setEditorContent } from './studio-fixture';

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
palette: indaco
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

test('the Print PDF draws the function plot, not its source', async ({ page }, testInfo) => {
	test.setTimeout(180_000);
	// Print builds the designed PDF through the export capture frame and opens it (#4138, 6111bb2). A drawn plot puts its
	// axis labels on the page as text; a plot that settled as `error` leaves its JSON source, and `"fn"` lives only there.
	await recordPrintedPdf(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	const file = path.join(testInfo.outputDir, 'function-plot-print.pdf');
	await printToPdf(page, file);
	const slide = execFileSync('pdftotext', ['-f', '2', '-l', '2', file, '-'], { encoding: 'utf8' });
	expect(slide, 'the plot drew its superscript label').toContain('x²');
	expect(slide, 'no JSON source on the page').not.toContain('"fn"');
});
