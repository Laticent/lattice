/**
 * The Studio's "Show callout grid" (engineering/decisions/2026-12-09-image-callouts.md § 4.6), in the real Studio.
 *
 * Authors cannot guess which cell is `C3`, so Workspace → General carries a switch that lays the A1–H8 grid over every
 * picture in the live preview. This drives the real switch and reads the real preview frame: off by default; on, a
 * grid of 8 named columns and 8 named rows over the picture, whose cells agree with the address the callout used (the
 * mark for `for=B2` sits at the center of the grid's B2 cell); the choice persists; off, the grid is gone.
 *
 * FALSIFIABLE: the cell check reads the grid's own lines, so a grid cut from the panel's outer box instead of the
 * picture (the mat is the panel's border) takes the B2 mark off its cell's center and fails (the CLI twin,
 * test/integration/export/picture-callouts-grid.test.js, was run against that mutant).
 */
import { expect, gotoStudio, livePreview, readStorage, setEditorContent, test } from './studio-fixture';

test.describe.configure({ timeout: 120_000 });

const EVIDENCE = process.env.LATTICE_EVIDENCE_DIR || '';

const DECK =
	'---\ntheme: indaco\n---\n\n<!-- @meta{image, class=gallery} -->\n\n## The shore\n\n![A figure on a green shore](sample:photo-square.jpg)\n\n`@callout{[{Facilities, for=B2}, {First aid, for=G7}]}`\n';

/** Evidence only: wait until every live preview has finished re-rendering for the screen size (its `pending` flag). */
async function previewSettled(page: import('@playwright/test').Page) {
	await page.waitForFunction(() =>
		[...document.querySelectorAll('[aria-label="Live deck preview"], [aria-label="Live deck preview"] *')].every((el) => {
			const sc = (el as HTMLElement & { __latticeScreenCanvas?: { pending?: boolean } }).__latticeScreenCanvas;
			return !sc?.pending;
		}),
	);
	// The re-render cross-fades the old still over the new frame: wait for every finite animation to end.
	await page.waitForFunction(() =>
		document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY),
	);
	await page.evaluate(() => new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(d))));
}

/** Open Workspace → General and flip the callout grid switch. */
async function flipGrid(page: import('@playwright/test').Page) {
	await page.getByRole('button', { name: 'Workspace settings' }).click();
	const sheet = page.getByRole('dialog', { name: /Workspace/ });
	await expect(sheet).toBeVisible();
	await page.getByRole('tab', { name: 'General' }).click();
	await page.getByRole('switch', { name: 'Show callout grid' }).click();
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();
}

test('the callout grid switch lays A1–H8 over the picture, agrees with for=, persists, and clears @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
	await gotoStudio(page);
	// A phone shows one pane at a time and opens on the preview: write the deck at desktop width, as the cross-width specs
	// do, then go back to the project's own size, where the switch and the preview are driven.
	const own = page.viewportSize();
	await page.setViewportSize({ width: 1440, height: 900 });
	await setEditorContent(page, DECK);
	if (own) await page.setViewportSize(own);
	const frame = livePreview(page);
	await expect(frame.locator('ol.picture-callouts[data-placed]')).toHaveCount(1, { timeout: 45_000 });
	await expect(frame.locator('.picture-callouts-grid')).toHaveCount(0);
	// Evidence control: the phone width with the grid off, so a shot with it on can be read against it.
	if (EVIDENCE) {
		await page.setViewportSize({ width: 390, height: 844 });
		await previewSettled(page);
		await page.screenshot({ path: `${EVIDENCE}/studio-nogrid-390.png` });
		await page.setViewportSize({ width: 1440, height: 900 });
	}

	await flipGrid(page);
	const grid = frame.locator('.picture-callouts-grid svg');
	await expect(grid).toHaveCount(1, { timeout: 20_000 });
	await expect.poll(() => readStorage(page, 'lattice-studio-settings')).toContain('"calloutGrid":true');
	const names = await grid.locator('text').allTextContents();
	expect(names.filter((n) => /^[A-H]$/.test(n))).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
	expect(names.filter((n) => /^[1-8]$/.test(n)).sort()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);

	// The mark for `for=B2` and the grid's B2 cell, both read off the frame as drawn.
	const cell = await frame.locator('section').first().evaluate((sec) => {
		const d = sec.querySelector('.picture-callouts-grid path.cartiglio-grid-line')?.getAttribute('d') || '';
		const xs = [...d.matchAll(/M([\d.]+) [\d.]+V/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
		const ys = [...d.matchAll(/M[\d.]+ ([\d.]+)H/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
		const ring = sec.querySelector('.picture-callouts-art circle.cartiglio-ink');
		return { xs, ys, cx: Number(ring?.getAttribute('cx')), cy: Number(ring?.getAttribute('cy')) };
	});
	expect(cell.xs).toHaveLength(7);
	expect(cell.ys).toHaveLength(7);
	// A cell's mark sits at its center (§ 3): within 1.5px of the middle of the grid's B2 cell, as drawn.
	expect(Math.abs(cell.cx - (cell.xs[0] + cell.xs[1]) / 2)).toBeLessThan(1.5);
	expect(Math.abs(cell.cy - (cell.ys[0] + cell.ys[1]) / 2)).toBeLessThan(1.5);

	// Evidence for review (LATTICE_EVIDENCE_DIR): the Studio with the grid on at desktop, tablet and phone widths, and the
	// switch where it lives. Nothing is asserted here that the lines above did not.
	if (EVIDENCE) {
		for (const [width, height] of [[1440, 900], [820, 1180], [390, 844]]) {
			await page.setViewportSize({ width, height });
			await expect(frame.locator('.picture-callouts-grid svg')).toHaveCount(1);
			await previewSettled(page);
			await expect(frame.locator('.picture-callouts-grid svg')).toHaveCount(1);
			await page.screenshot({ path: `${EVIDENCE}/studio-grid-${width}.png` });
		}
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.getByRole('button', { name: 'Workspace settings' }).click();
		await page.getByRole('tab', { name: 'General' }).click();
		const sw = page.getByRole('switch', { name: 'Show callout grid' });
		await sw.scrollIntoViewIfNeeded();
		await page.screenshot({ path: `${EVIDENCE}/studio-grid-switch.png` });
		await page.keyboard.press('Escape');
	}

	// The runtime's own pass, run again over the placed slide, writes no node: a pass that replaced its overlays fed the
	// runtime's mutation observer, which re-ran it, about six times a second, forever (the checker's finding on P4).
	const writes = await frame.locator('section').first().evaluate(async () => {
		// Records reach the callback at the next microtask, and the await below yields: keep what it delivers.
		const records: MutationRecord[] = [];
		const mo = new MutationObserver((rs) => records.push(...rs));
		mo.observe(document.body, { subtree: true, childList: true });
		await (window as Window & { __latticeCalloutGrid?: (on: boolean) => Promise<unknown> }).__latticeCalloutGrid?.(true);
		records.push(...mo.takeRecords());
		mo.disconnect();
		return records.filter((r) => [...r.addedNodes, ...r.removedNodes].some((x) => /picture-callouts-(art|grid)/.test((x as Element).className || ''))).length;
	});
	expect(writes).toBe(0);

	await flipGrid(page);
	await expect(frame.locator('.picture-callouts-grid')).toHaveCount(0, { timeout: 20_000 });
	await expect.poll(() => readStorage(page, 'lattice-studio-settings')).toContain('"calloutGrid":false');
});
