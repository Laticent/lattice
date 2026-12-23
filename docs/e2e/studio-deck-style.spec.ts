import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import JSZip from 'jszip';
import sharp from 'sharp';
import { CHROME, currentSlide, downloadShareExport, enterPresent, expect, gotoStudio, livePreview, railButtons, setEditorContent, test } from './studio-fixture';

// THE STUDIO APPLIES A DECK'S FRONT-MATTER `style:` (engineering/decisions/2026-12-22-positional-css.md §3b), as the CLI
// exports do, and never an HTML `<style>` written in a slide (owner, 2026-12-22). Slide 2 is hidden and still counts, so
// "Three" is the third slide as written and the second page of every export. The colors are pure so a pixel count reads
// them without a judgment call: red for the positional rule, blue for the last slide, and a green the in-slide `<style>`
// asks for, which must never show. That in-slide rule is positional on purpose: the place rewrite then changes the
// presented body too, and Present must still read the re-placed front matter (the #4485 trio).
test.describe.configure({ timeout: 300_000 });

const RED = 'rgb(220, 0, 0)';
const BLUE = 'rgb(0, 0, 220)';
const DECK = `---
palette: indaco
style: |
  /* A comment ahead of a rule: the scoped route once glued it into the selector (the #4485 red team). */
  section:nth-of-type(3) h2 { color: ${RED}; }
  section:last-of-type h2 { color: ${BLUE}; }
---

## One

<style>section:first-of-type h2, section h2 { color: rgb(0, 160, 0) !important; }</style>

---

<!-- @meta{hide} -->

## Two

---

## Three

---

## Four
`;

async function headingColor(page: Page, k: number, name: string): Promise<string> {
	await railButtons(page).nth(k).click();
	const h2 = currentSlide(page).locator('section h2').first();
	await expect(h2).toHaveText(name);
	return h2.evaluate((el) => getComputedStyle(el).color);
}

/** Pixels of one pure color (within a small tolerance) in a PNG. */
async function countColor(png: Buffer, [r, g, b]: [number, number, number]): Promise<number> {
	const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	let n = 0;
	for (let i = 0; i < data.length; i += info.channels) {
		if (Math.abs(data[i] - r) < 24 && Math.abs(data[i + 1] - g) < 24 && Math.abs(data[i + 2] - b) < 24) n++;
	}
	return n;
}

test.beforeEach(async ({ page }, testInfo) => {
	// Only the preview test reaches the phone: @crosswidth is what keeps a @webkit-tablet test on desktop. The phone
	// shows one pane with no slide navigator, so desktop, tablet and WebKit tablet cover the preview there.
	test.skip(testInfo.project.name === 'mobile', 'the phone has no slide navigator to pick a slide from');
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await expect.poll(() => railButtons(page).count(), { timeout: 30_000 }).toBe(4);
});

test('the preview shows the front-matter style on the slide each rule picks, and no in-slide <style> @gecko @webkit-tablet @crosswidth', async ({ page }) => {
	expect(await headingColor(page, 2, 'Three')).toBe(RED);
	expect(await headingColor(page, 3, 'Four')).toBe(BLUE);
	const one = await headingColor(page, 0, 'One');
	expect(one, 'an in-slide <style> reached the Studio').not.toBe('rgb(0, 160, 0)');
	expect([RED, BLUE]).not.toContain(one);
	// The sheet rides in the frame's author <style>, after the engine sheet (the CLI's order).
	const order = await currentSlide(page).evaluate((root) => {
			const ids = [...root.ownerDocument.querySelectorAll('style[id], link[id]')].map((e) => e.id);
			const theme = root.ownerDocument.getElementById('lattice-theme')?.textContent ?? '';
		return { ids, hasRule: theme.includes('lattice-pos-n0p3') && theme.includes('220, 0, 0') };
	});
	expect(order.hasRule).toBe(true);
	expect(order.ids.indexOf('lattice-sheet')).toBeLessThan(order.ids.indexOf('lattice-theme'));
});

test('a deck whose places the preview cannot trust takes no positional rule in the preview, rather than a wrong one', async ({ page }) => {
	// Two headings in one slide split it, so the caller's slide numbers are not the engine's and the preview renders each
	// slide alone, numbered 1 of 1 (positionIsTrustworthy answers for the whole deck). Its place classes would be the
	// first slide's (the red team), so the preview drops them on every slide: the cover loses its rule too. A known limit
	// (decision note §5); the exports and Present place every slide.
	await setEditorContent(page, `---\npalette: indaco\nstyle: |\n  h2 { font-style: italic; }\n  section:first-of-type h2 { color: ${RED}; }\n---\n\n## Cover\n\n---\n\n## Two\n\n---\n\n# Three\n\n# Three-b\n`);
	await expect.poll(() => railButtons(page).count(), { timeout: 30_000 }).toBeGreaterThan(2);
	// The deck's other rule shows first, so the color read below is of a frame that holds the deck's style.
	for (const [k, name] of [[1, 'Two'], [0, 'Cover']] as const) {
		await headingColor(page, k, name);
		const h2 = currentSlide(page).locator('section h2').first();
		await expect.poll(() => h2.evaluate((el) => getComputedStyle(el).fontStyle)).toBe('italic');
		expect(await h2.evaluate((el) => getComputedStyle(el).color)).not.toBe(RED);
	}
});

test('Present shows it on the same slide', async ({ page }) => {
	const present = await enterPresent(page);
	await page.keyboard.press('Home');
	const h2 = present.frameLocator('iframe').first().locator('.lattice h2').first();
	await expect(h2).toHaveText('One');
	await page.keyboard.press('ArrowRight');
	await expect(h2).toHaveText('Three');
	await expect.poll(() => h2.evaluate((el) => getComputedStyle(el).color)).toBe(RED);
	await page.keyboard.press('ArrowRight');
	await expect(h2).toHaveText('Four');
	await expect.poll(() => h2.evaluate((el) => getComputedStyle(el).color)).toBe(BLUE);
});

test('the PDF export paints it on the right pages, the hidden slide counted', async ({ page }) => {
	const pdf = await downloadShareExport(page, 'pdf', 'pdf');
	test.info().attach('pdf', { path: pdf, contentType: 'application/pdf' });
	execFileSync('pdftoppm', ['-r', '40', '-png', pdf, pdf.replace(/\.pdf$/, '')]);
	const pageN = (n: number) => readFileSync(pdf.replace(/\.pdf$/, `-${n}.png`));
	// Three pages: One, Three, Four.
	expect(await countColor(pageN(1), [220, 0, 0])).toBe(0);
	expect(await countColor(pageN(1), [0, 160, 0]), 'an in-slide <style> reached the Studio export').toBe(0);
	expect(await countColor(pageN(2), [220, 0, 0])).toBeGreaterThan(50);
	expect(await countColor(pageN(3), [0, 0, 220])).toBeGreaterThan(50);
	expect(await countColor(pageN(3), [220, 0, 0])).toBe(0);
});

test('the Images export paints it on the right images', async ({ page }) => {
	const zipFile = await downloadShareExport(page, 'images', 'zip');
	const zip = await JSZip.loadAsync(readFileSync(zipFile));
	const pngs = Object.keys(zip.files)
		.filter((n) => /\.png$/i.test(n) && !/thumb/i.test(n))
		.sort();
	expect(pngs.length).toBe(3);
	const img = async (k: number) => Buffer.from(await zip.file(pngs[k])!.async('uint8array'));
	expect(await countColor(await img(0), [220, 0, 0])).toBe(0);
	expect(await countColor(await img(1), [220, 0, 0])).toBeGreaterThan(50);
	expect(await countColor(await img(2), [0, 0, 220])).toBeGreaterThan(50);
});

test('the PowerPoint export carries it', async ({ page }) => {
	const pptx = await downloadShareExport(page, 'pptx', 'pptx');
	const zip = await JSZip.loadAsync(readFileSync(pptx));
	const slideXml = async (n: number) => (await zip.file(`ppt/slides/slide${n}.xml`)?.async('string')) ?? '';
	// Editable text carries the color as a run's fill; a raster slide carries it in its picture. Either way the second
	// slide is red and the first is not.
	const media = Object.keys(zip.files).filter((n) => n.startsWith('ppt/media/') && /\.png$/i.test(n));
	const red = async (n: number) => {
		if (/srgbClr val="DC0000"/i.test(await slideXml(n))) return true;
		const rels = (await zip.file(`ppt/slides/_rels/slide${n}.xml.rels`)?.async('string')) ?? '';
		for (const m of media) if (rels.includes(m.replace('ppt/', '../')) && (await countColor(Buffer.from(await zip.file(m)!.async('uint8array')), [220, 0, 0])) > 50) return true;
		return false;
	};
	expect(await red(2)).toBe(true);
	expect(await red(1)).toBe(false);
});

test('the Stage window shows it on the same slide', async ({ page, context }) => {
	const dialog = await enterPresent(page);
	await page.keyboard.press('Home');
	const popup = context.waitForEvent('page');
	await dialog.getByRole('button', { name: 'Stage', exact: true }).click();
	const stage = await popup;
	await expect(page.locator('html')).toHaveAttribute('data-stage-build', 'built');
	// The Stage document holds the presented set (hidden slide out); the rule follows "Three" into it.
	const three = stage.locator('section', { has: stage.locator('h2', { hasText: 'Three' }) }).locator('h2').first();
	await expect.poll(() => three.evaluate((el) => getComputedStyle(el).color), { timeout: 30_000 }).toBe(RED);
	const four = stage.locator('section', { has: stage.locator('h2', { hasText: 'Four' }) }).locator('h2').first();
	await expect.poll(() => four.evaluate((el) => getComputedStyle(el).color)).toBe(BLUE);
});

test('in Read · Article, a figure the deck fixes over the page stays inside the article', async ({ page }) => {
	// The article is the Studio's own document, and the deck's `style:` now reaches it (the #4485 red team): a figure
	// fixed to the viewport at the top z-index would cover the whole Studio. `contain: paint` holds it to the article.
	await page.setViewportSize({ width: 1440, height: 900 });
	const deck = [
		'---',
		'palette: indaco',
		'style: |',
		'  figure.lp-figure { position: fixed; inset: 0; z-index: 2147483647; }',
		'---',
		'',
		'<!-- @meta{layout=image} -->',
		'',
		'## The lake at dawn',
		'',
		'`@image{sample:photo-wide.jpg, title="The lake"}`',
	].join('\n');
	await setEditorContent(page, deck);
	await expect(livePreview(page).locator('section.image .lattice-bg[data-lattice-media="image"]')).toHaveCount(1, { timeout: 60_000 });
	await page.getByRole('button', { name: CHROME.postureStops[0] }).click();
	await page.getByRole('button', { name: CHROME.readArticle }).click();
	const article = page.locator('article.st-read-article');
	const figure = article.locator('figure.lp-figure').first();
	await expect(figure).toBeVisible({ timeout: 60_000 });
	// The rule reached the figure, so the test is about containment and not a dropped rule.
	await expect.poll(() => figure.evaluate((el) => getComputedStyle(el).position)).toBe('fixed');
	const [fig, art] = await Promise.all([figure.boundingBox(), article.boundingBox()]);
	expect(fig && art).toBeTruthy();
	if (!fig || !art) return;
	// Fixed inside a paint-contained article, the figure fills the article, never the viewport: the Studio's banner
	// above it is still what a press at the top of the window reaches.
	expect(fig.y).toBeGreaterThanOrEqual(art.y - 1);
	expect(fig.x).toBeGreaterThanOrEqual(art.x - 1);
	const top = await page.evaluate(() => document.elementFromPoint(720, 10)?.closest('article.st-read-article') !== null);
	expect(top, 'the deck figure covers the Studio banner').toBe(false);
});
