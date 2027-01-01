// A PANEL'S TITLE SHOWS WHOLE LETTERS. A title too long for its row ends in "…", so its box hides what sticks out; the
// heading's line is lower than its font, and the tails of g, p and y were cut ("Version history", found in the iPhone
// Simulator, 2027-01-01). One rule in landing.css mends every `.truncate` heading. Measured here: the panel header every
// panel shares (ui/panel.tsx), the phone menu's own (StudioDrawer.tsx), and the rule itself at each size in use, which is
// how the live lobby and an image's details get it.
import type { Locator } from '@playwright/test';
import { CHROME, expect, gotoStudio, test } from './studio-fixture';

/** How far the tails of these letters reach past the title's box, in CSS pixels; 0 or less is whole. */
function tailsCut(title: Locator): Promise<number> {
	return title.evaluate(async (el) => {
		await document.fonts.ready;
		const style = getComputedStyle(el);
		const pen = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
		pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
		const font = pen.measureText('gjpqy');
		const text = document.createRange();
		text.selectNodeContents(el);
		// The text's rectangle is the font's own box, so the baseline stands at its ascent.
		const box = text.getBoundingClientRect();
		const baseline = box.top + (box.height * font.fontBoundingBoxAscent) / (font.fontBoundingBoxAscent + font.fontBoundingBoxDescent);
		return baseline + font.actualBoundingBoxDescent - el.getBoundingClientRect().bottom;
	});
}

test('@crosswidth @webkit-phone @gecko a panel title shows the whole of its g, p and y', async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: CHROME.chat, exact: true }).first().click();
	const title = page.locator('[data-panel-header] .truncate').first();
	await expect(title).toBeVisible();
	expect(await tailsCut(title)).toBeLessThanOrEqual(0);
});

test('@mobile @webkit-phone the phone menu’s title shows the whole of its g, p and y', async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Menu', exact: true }).first().click();
	const title = page.getByRole('dialog').getByRole('heading', { name: 'Menu' });
	await expect(title).toBeVisible();
	expect(await tailsCut(title)).toBeLessThanOrEqual(0);
});

test('@crosswidth @webkit-phone @gecko a heading that ends in “…” holds its tails and takes no more room', async ({ page }) => {
	await gotoStudio(page);
	for (const size of [14, 15, 17, 18]) {
		await page.evaluate((px) => {
			document.querySelector('#tails')?.remove();
			const host = document.createElement('div');
			host.id = 'tails';
			host.style.cssText = 'position:fixed;inset:0 auto auto 0;width:160px;display:grid';
			for (const name of ['plain', 'truncate']) {
				const row = host.appendChild(document.createElement('div'));
				row.style.display = 'flow-root';
				const h = row.appendChild(document.createElement('h2'));
				h.className = name;
				h.style.cssText = `font-size:${px}px;font-weight:600;white-space:nowrap`;
				h.textContent = 'Strategy, page by page, in a long title';
			}
			document.body.append(host);
		}, size);
		const title = page.locator('#tails .truncate');
		expect(await tailsCut(title), `${size}px`).toBeLessThanOrEqual(0);
		const rows = await page.locator('#tails > div').evaluateAll((all) => all.map((row) => row.getBoundingClientRect().height));
		expect(rows[1], `${size}px: the row is as high as with a plain heading`).toBeCloseTo(rows[0], 1);
	}
});
