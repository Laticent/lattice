/**
 * The MEASURED split in the Studio's live preview (`fit: pack`,
 * engineering/decisions/2026-10-28-fit-everywhere-model.md §16), on the real Studio, against the
 * same deck without it. The CLI's side is test/integration/parity/measured-split.test.js; this pins
 * that the preview packs the way the export does, and that a small edit keeps the split (§11).
 *
 *  - a slide past its layout's item count that FITS stays one page under `fit: pack`, while the
 *    structural split cuts it;
 *  - a slide that overflows packs several items a page: fewer pages than one a page;
 *  - typing a few words into a packed slide does not change its page count (the memory).
 */
import { readFileSync } from 'node:fs';
import { deckEditorText, deckSwitcher, expect, expectNotice, gotoStudio, livePreview, setEditorContent, shareExport, test } from './studio-fixture';

const items = (n: number) => Array.from({ length: n }, (_, i) => `- Item ${i + 1} on the agenda`).join('\n');
// The count-based control writes `fit: heal`: measuring is the default (lib/core/resolve-fit.js fitPacks).
const deck = (fit: string, size: string, n: number) => `---\nmarp: true\npalette: indaco\nsize: ${size}\n${fit ? `fit: ${fit}\n` : ''}---\n\n<!-- @meta{class=agenda} -->\n\n## The agenda\n\n${items(n)}\n`;

type Measured = { plan: Record<string, unknown>; remembered: string[]; facts: { slide: string; over: boolean }[]; rounds: number; fellBack: number; reused?: boolean } | null;
/** What the Studio's hidden frame last measured and planned (docs/src/lib/measured-split.ts). */
function lastMeasured(page: import('@playwright/test').Page): Promise<Measured> {
	return page.evaluate(() => ((window as unknown as { __latticeLastMeasuredSplit?: Measured }).__latticeLastMeasuredSplit ?? null));
}

// The measured split warns when it cannot measure and keeps the structural split: surface that in the
// test log, so a failure here says why.
test.beforeEach(({ page }) => {
	page.on('console', (m) => {
		if (/lattice: the measured split/.test(m.text())) console.log(`[${test.info().project.name}] ${m.text()}`);
	});
});

/** The split pill's page count for the shown slide ("Page 2, 1 of 4 in this slide"), or 1 when it shows none. */
async function pagesInSlide(page: import('@playwright/test').Page): Promise<number> {
	const pill = page.getByRole('status', { name: /of \d+ in this slide/ });
	if (!(await pill.count())) return 1;
	const name = (await pill.first().getAttribute('aria-label')) ?? (await pill.first().innerText());
	return Number(/of (\d+) in this slide/.exec(name)?.[1] ?? '1');
}

test.describe('@crosswidth @webkit-tablet @gecko the measured split in the Studio preview', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('a slide that fits stays one page under fit: pack; the structural split cuts it', async ({ page }, info) => {
		await gotoStudio(page);
		await setEditorContent(page, deck('heal', 'portrait', 8));
		await expect(livePreview(page).locator('section').first()).toBeVisible();
		await expect.poll(() => pagesInSlide(page), { timeout: 20000 }).toBeGreaterThan(1);

		await setEditorContent(page, deck('pack', 'portrait', 8));
		// The measured split ran, and planned this slide whole.
		await expect.poll(async () => Object.values((await lastMeasured(page))?.plan ?? {}), { timeout: 20000 }).toEqual(['whole']);
		await expect.poll(() => pagesInSlide(page), { timeout: 20000 }).toBe(1);
		const shown = livePreview(page).locator('section').first();
		await expect(shown).toContainText('Item 1 on the agenda');
		await expect(shown).toContainText('Item 8 on the agenda');
		await page.screenshot({ path: info.outputPath('fits-whole.png') });
	});

	test('an overflowing slide packs several items a page, and a small edit keeps its pages', async ({ page }, info) => {
		await gotoStudio(page);
		await setEditorContent(page, deck('heal', 'square', 18));
		await expect.poll(() => pagesInSlide(page), { timeout: 20000 }).toBeGreaterThan(18);
		const structural = await pagesInSlide(page);

		await setEditorContent(page, deck('pack', 'square', 18));
		// The measured split ran, and packed this slide's items onto pages of several.
		await expect.poll(async () => Object.values((await lastMeasured(page))?.plan ?? {}).some((v) => Array.isArray(v) && v.some((n) => n > 1)), { timeout: 20000 }).toBe(true);
		await expect.poll(() => pagesInSlide(page), { timeout: 20000 }).toBeLessThan(structural);
		// The CLI packs this deck as 6 + 6 + 6 at a square deck's default venue, phone (test/integration/parity/measured-split.test.js
		// pins it): the same pages here.
		expect(Object.values((await lastMeasured(page))?.plan ?? {}).find((v) => Array.isArray(v))).toEqual([6, 6, 6]);
		const packed = await pagesInSlide(page);
		expect(packed).toBeGreaterThan(1);
		await page.screenshot({ path: info.outputPath('packed.png') });

		// One item grows by a whole line: the memory is consulted, and the run keeps its pages (§11).
		const packedPlan = Object.values((await lastMeasured(page))?.plan ?? {}).find((v) => Array.isArray(v));
		await page.locator('.cm-line', { hasText: 'Item 3 on the agenda' }).first().click();
		await page.keyboard.press('End');
		await page.keyboard.insertText(' and a longer note that wraps this item onto a second line');
		await expect(livePreview(page).locator('section').first()).toContainText('wraps this item onto a second line', { timeout: 20000 });
		await expect.poll(async () => (await lastMeasured(page))?.remembered ?? [], { timeout: 20000 }).toContain('1');
		expect(await pagesInSlide(page)).toBe(packed);
		await page.screenshot({ path: info.outputPath('edited.png') });

		// Undo puts the text back, and the slide's split for that text with it (fix B).
		await page.keyboard.press('ControlOrMeta+z');
		await expect(livePreview(page).locator('section').first()).not.toContainText('wraps this item onto a second line', { timeout: 20000 });
		await expect.poll(async () => Object.values((await lastMeasured(page))?.plan ?? {}).find((v) => Array.isArray(v)), { timeout: 20000 }).toEqual(packedPlan);
		expect(await pagesInSlide(page)).toBe(packed);
	});
});

test.describe('@crosswidth @webkit-tablet @gecko a chart slide\'s key insight in the Studio preview', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	// On a phone page the measured split gives a chart's key insight the run's closing page, as the PDF does
	// (test/integration/parity/coda-move-pages.test.js). The structural split never cuts a chart slide, so the preview
	// measured only after a structural cut and kept the insight on the slide (checker, 2026-11-22): the Studio showed one
	// page where the export had two. A deck with nothing else to split measures it now (split-gate.js `codaMayMove`).
	test('a square chart slide with a key insight shows two pages, the insight on the second', async ({ page }) => {
		await gotoStudio(page);
		await setEditorContent(page, '---\nmarp: true\npalette: indaco\nsize: square\n---\n\n<!-- @meta{class=bar} -->\n\n## Support load sits with two teams.\n\n- Platform `412`\n- Billing `388`\n- Mobile `96`\n- Web `71`\n\n> Two teams take four tickets in five.\n');
		await expect.poll(async () => Object.values((await lastMeasured(page))?.plan ?? {}).some((v) => v && typeof v === 'object' && 'insightOwn' in (v as object)), { timeout: 20000 }).toBe(true);
		await expect.poll(() => pagesInSlide(page), { timeout: 20000 }).toBe(2);
	});

	// The deck's count follows what the preview drew (owner, 2026-12-22, event bad7dac7; studio-store `deckPages`): Lente
	// counts the chart slide as one page, the measured split gives its insight a second, and the deck chip, the status
	// strip and the stored count say two. Before, the chip said "1 page or more" and the strip "1 slide".
	test('the deck chip and the status strip count the page the measured split adds', async ({ page }) => {
		await gotoStudio(page);
		await setEditorContent(page, '---\nmarp: true\npalette: indaco\nsize: square\n---\n\n<!-- @meta{class=bar} -->\n\n## Support load sits with two teams.\n\n- Platform `412`\n- Billing `388`\n- Mobile `96`\n- Web `71`\n\n> Two teams take four tickets in five.\n');
		await expect.poll(() => pagesInSlide(page), { timeout: 20000 }).toBe(2);
		await expect(deckSwitcher(page)).toContainText(/(^|\D)2 pages$/);
		await expect(page.getByText(/ · 2 pages$/).filter({ visible: true }).first()).toBeVisible();
		await expect.poll(() => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('lattice-studio-pages') ?? '{}')))).toContain(2);
	});

	// An export writes the deck's full total (P3): the PDF's own page count is stored under the deck text's fingerprint
	// (studio-store `fnv`), and the chip names it.
	test('a PDF export stores the page total of the PDF it wrote, and the chip names it', async ({ page }) => {
		await gotoStudio(page);
		await setEditorContent(page, '---\nmarp: true\npalette: indaco\nsize: square\n---\n\n# Support review\n\n---\n\n<!-- @meta{class=bar} -->\n\n## Support load sits with two teams.\n\n- Platform `412`\n- Billing `388`\n- Mobile `96`\n- Web `71`\n\n> Two teams take four tickets in five.\n');
		await expect(livePreview(page).locator('section').first()).toBeVisible();
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		const download = page.waitForEvent('download', { timeout: 60_000 });
		await shareExport(page, 'pdf');
		const d = await download;
		await expectNotice(page, /PDF ready( \([^)]+\))?\./);
		const { PDFDocument } = await import('pdf-lib');
		const fs = await import('node:fs');
		const pdfPages = (await PDFDocument.load(fs.readFileSync((await d.path()) as string))).getPageCount();
		expect(pdfPages).toBeGreaterThan(1);
		const text = (await deckEditorText(page)) ?? '';
		let h = 0x811c9dc5;
		for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
		const key = `${text.length}:${(h >>> 0).toString(36)}`;
		await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem('lattice-studio-pages') ?? '{}')[k], key)).toBe(pdfPages);
		await expect(deckSwitcher(page)).toContainText(new RegExp(`(^|\\D)${pdfPages} pages$`));
	});
});

test.describe('@crosswidth @webkit-tablet @gecko typing in a fit: pack slide', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('does not measure while the author types, and measures once after the pause (§17)', async ({ page }) => {
		await gotoStudio(page);
		await setEditorContent(page, deck('pack', 'square', 18));
		await expect.poll(async () => Object.values((await lastMeasured(page))?.plan ?? {}).find((v) => Array.isArray(v)), { timeout: 20000 }).toEqual([6, 6, 6]);
		const count = () => page.evaluate(() => (window as unknown as { __latticeMeasureCount?: number }).__latticeMeasureCount ?? 0);
		// Settled: the count holds across two reads half a second apart, so no measurement is in flight.
		let last = -1;
		await expect
			.poll(async () => {
				const c = await count();
				const steady = c === last;
				last = c;
				return steady;
			}, { intervals: [500], timeout: 15000 })
			.toBe(true);
		const before = await count();
		await page.locator('.cm-line', { hasText: 'Item 3 on the agenda' }).first().click();
		await page.keyboard.press('End');
		// Twelve keystrokes, faster than the pause: the preview redraws each one with the slide's last plan.
		await page.keyboard.type(' and more!!', { delay: 60 });
		expect(await count(), 'no measurement while typing').toBe(before);
		await expect(livePreview(page).locator('section').first()).toBeVisible();
		// The pause measures once, and the pages settle on the plan for the new text.
		await expect.poll(count, { timeout: 15000 }).toBe(before + 1);
		await expect.poll(async () => Object.values((await lastMeasured(page))?.plan ?? {}).find((v) => Array.isArray(v)), { timeout: 15000 }).toEqual([6, 6, 6]);
		// The preview RE-RENDERED with that plan: a measurement writes its record without `reused`, and
		// only the render the `lattice:measured-split-ready` event triggers reads the cached plan and
		// marks it `reused`. Without the event the record would stay as the measurement left it.
		await expect.poll(async () => (await lastMeasured(page))?.reused === true, { timeout: 15000 }).toBe(true);
	});
});

test.describe('@crosswidth @webkit-tablet @gecko the measured split in the Playground', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('a fit: pack deck packs its overflowing slide in the filmstrip, as the CLI does', async ({ page }) => {
		await page.addInitScript((s) => {
			try {
				localStorage.setItem('lattice-docs-pg-source', s);
			} catch {
				/* the assertions below then fail loudly */
			}
		}, deck('pack', 'square', 18));
		await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
		await expect(page.frameLocator('#preview').locator('section[data-lattice-slide]').first()).toBeVisible({ timeout: 30_000 });
		// The Playground's hidden frame measured the deck and packed the slide: every item placed,
		// several to a page. The CLI packs this deck as 6 + 6 + 6 at the phone default (test/integration/parity/measured-split.test.js).
		await expect
			.poll(async () => {
				const sizes = Object.values((await lastMeasured(page))?.plan ?? {}).find((v) => Array.isArray(v)) as number[] | undefined;
				return sizes ?? null;
			}, { timeout: 30_000 })
			.toEqual([6, 6, 6]);
	});
});

// A 16:9 deck never splits, so the Playground has nothing to measure. Its first gate was `html !== out.html`, which the
// split's slide-number stamp made true on every render: every 16:9 deck was measured in a hidden frame at each keystroke
// and tab switch, and a phone's Edit tab waited out the 9 s reveal backstop (docs e2e, 2026-11-23). The test above is the
// positive control: the same counter rises for a square deck.
test.describe('@mobile @webkit-phone @crosswidth @gecko a 16:9 deck in the Playground', () => {
	test('is never measured, on load or while typing', async ({ page }) => {
		await page.addInitScript((s) => {
			try {
				localStorage.setItem('lattice-docs-pg-source', s);
			} catch {
				/* the assertions below then fail loudly */
			}
		}, deck('', '16:9', 18));
		await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
		// Attached, not visible: on a phone the Edit tab hides the preview, and the render still runs behind it.
		await expect(page.frameLocator('#preview').locator('section[data-lattice-slide]').first()).toBeAttached({ timeout: 30_000 });
		// An edit renders again; wait for the preview to show it, so the render that might have measured has run.
		const line = page.locator('.cm-line', { hasText: 'Item 3 on the agenda' }).first();
		await line.click();
		await page.keyboard.press('End');
		await page.keyboard.insertText(' today');
		await expect(page.frameLocator('#preview').getByText('Item 3 on the agenda today').first()).toBeAttached({ timeout: 30_000 });
		const measured = await page.evaluate(() => (window as unknown as { __latticeMeasureCount?: number }).__latticeMeasureCount ?? 0);
		expect(measured, 'a 16:9 render has nothing to measure').toBe(0);
	});
});

// The engine draws a phone chart for the room its key insight frees when the insight moves to the closing page
// (`data-coda-moves`, lib/plugins/chart-family/shared/chart-phone.js). The insight moves only when the measured split
// runs, so a Playground render whose measure does not load draws the deck again unmeasured: the chart is drawn for the
// room the insight takes on its slide (code checker, 2026-11-23: it had kept the measured drawing).
test.describe('@crosswidth @gecko the Playground when its measured split does not load', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('draws a phone chart for the insight that stays on its slide', async ({ page }) => {
		await page.route(/measured-split[^/]*\.js(\?|$)/, (route) => route.abort());
		const chart = '---\nmarp: true\npalette: indaco\nsize: portrait\n---\n\n<!-- @meta{class=bar} -->\n\n## Support load sits with two teams.\n\n- Platform `412`\n- Billing `388`\n- Mobile `96`\n- Web `71`\n\n> Two teams take four tickets in five, and the other two together take well under a fifth of the volume.\n';
		await page.addInitScript((s) => {
			try {
				localStorage.setItem('lattice-docs-pg-source', s);
			} catch {
				/* the assertions below then fail loudly */
			}
		}, chart);
		await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
		const bar = page.frameLocator('#preview').locator('section.bar.chart-frame').first();
		await expect(bar).toBeAttached({ timeout: 30_000 });
		// The insight is still on the slide, and the chart was drawn for the room it takes: no coda-moves stamp.
		await expect(page.frameLocator('#preview').getByText('Two teams take four tickets in five').first()).toBeAttached();
		await expect(bar).not.toHaveAttribute('data-coda-moves', 'true');
	});
});

// The same failure path in the Studio's preview and its webpage export (checker, 2026-11-27: both kept the measured
// drawing, so a chart was sized for room its insight never left; the Playground alone drew it again).
const insightChart = '---\nmarp: true\npalette: indaco\nsize: portrait\n---\n\n<!-- @meta{class=bar} -->\n\n## Support load sits with two teams.\n\n- Platform `412`\n- Billing `388`\n- Mobile `96`\n- Web `71`\n\n> Two teams take four tickets in five, and the other two together take well under a fifth of the volume.\n';

test.describe('@crosswidth @gecko the Studio when its measured split does not load', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('the preview draws a phone chart for the insight that stays on its slide', async ({ page }) => {
		await page.route(/measured-split[^/]*\.js(\?|$)/, (route) => route.abort());
		await gotoStudio(page);
		await setEditorContent(page, insightChart);
		const bar = livePreview(page).locator('section.bar.chart-frame').first();
		await expect(livePreview(page).getByText('Two teams take four tickets in five').first()).toBeAttached({ timeout: 30_000 });
		await expect(bar).toBeAttached();
		await expect(bar).not.toHaveAttribute('data-coda-moves', 'true');
	});

	test('Share → Webpage draws it the same way', async ({ page }) => {
		await page.route(/measured-split[^/]*\.js(\?|$)/, (route) => route.abort());
		await gotoStudio(page);
		await setEditorContent(page, insightChart);
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('button', { name: /Webpage/ }).click();
		const download = page.waitForEvent('download', { timeout: 240_000 });
		await dialog.getByRole('button', { name: /Download webpage/ }).click();
		const html = readFileSync((await (await download).path()) as string, 'utf8');
		const bars = html.split(/(?=<section\b)/).filter((p) => /class="[^"]*\bbar\b[^"]*\bchart-frame\b/.test(p.slice(0, 1200)));
		expect(bars.length).toBeGreaterThan(0);
		for (const p of bars) expect(p.slice(0, p.indexOf('>'))).not.toMatch(/data-coda-moves="true"/);
		expect(html).toContain('Two teams take four tickets in five');
	});
});

test.describe('@crosswidth @webkit-tablet @gecko the measured split in the Studio\'s webpage export', () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test('Share → Webpage packs a fit: pack deck as the CLI does', async ({ page }) => {
		await gotoStudio(page);
		await setEditorContent(page, deck('pack', 'square', 18));
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('button', { name: /Webpage/ }).click();
		const download = page.waitForEvent('download', { timeout: 240_000 });
		await dialog.getByRole('button', { name: /Download webpage/ }).click();
		const html = readFileSync((await (await download).path()) as string, 'utf8');
		// The downloaded file's own pages: a cover and three pages of six list items, the CLI's 6 + 6 + 6 for
		// this deck at the phone default. Items, not text: a page's carousel signal quotes the next page's first item.
		const bodies = html.split(/(?=<section\b)/).filter((p) => /data-split-role="body"/.test(p.slice(0, 1200)));
		expect(bodies.map((p) => (p.slice(0, p.indexOf('</section>')).match(/<li\b/g) || []).length)).toEqual([6, 6, 6]);
	});
});
