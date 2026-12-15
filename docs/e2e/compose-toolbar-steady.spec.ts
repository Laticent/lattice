import type { Page } from '@playwright/test';
import { expect, isPhone, setEditorContent, test, waitForStudioPaint } from './studio-fixture';

// COMPOSE'S SLIDE TOOLBAR HOLDS STILL (engineering/decisions/2026-11-10-compose-first.md §4).
//
// The owner recorded it on an iPhone: the Format group listed only the styles the block under the caret offered, so
// the centered pill grew and shrank, and jumped sideways, on every caret move. A per-slide reserve fixed that within a
// slide; on a narrow pane the pill is a two-row grid as wide as its wider row. A first fix held still by stretching the
// narrow pill between the end caps, which left wide empty margins; the second test pins that it hugs its contents.
//
// Since 2026-12-07 the pill is ONE width on every slide too (owner: "it gets wider and smaller which is jarring. it
// should have a stable width"): it shows all six styles in one order, dims the ones the block cannot take, and folds the
// least used into a More menu when the pane is too narrow. Before, the width followed each slide's styles and layout name:
// 175 to 315 px from slide to slide at 1440 px.

async function openCompose(page: Page): Promise<void> {
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	// A phone opens on the preview: the Compose cell brings the pane up (a first visit writes in Compose).
	if (isPhone(page)) await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	await expect(page.locator('#studio-pane-editor .cs-host .ProseMirror')).toBeVisible();
}

/** Put the caret in `selector` (inside the editor) and return the active slide's pill box, once it has settled. */
async function pillAt(page: Page, selector: string): Promise<{ x: number; width: number }> {
	const el = page.locator(`#studio-pane-editor .ProseMirror ${selector}`).first();
	await el.scrollIntoViewIfNeeded();
	await el.click();
	const pill = page.locator('#studio-pane-editor .cs-slide-active .cs-sb-pill').first();
	await expect(pill).toBeVisible();
	// The signal: two reads a frame apart agree, so the box is not mid-change.
	let last = '';
	await expect
		.poll(async () => {
			const b = await pill.boundingBox();
			const now = b ? `${Math.round(b.x)},${Math.round(b.width)}` : '';
			const settled = now !== '' && now === last;
			last = now;
			return settled;
		})
		.toBe(true);
	const box = await pill.boundingBox();
	return { x: Math.round(box?.x ?? Number.NaN), width: Math.round(box?.width ?? Number.NaN) };
}

// The welcome deck: slide 1 is a title (heading, eyebrow, paragraph); slide 3 has an eyebrow, a heading and a list.
const WITHIN = [
	['slide 1', ['> *:nth-child(1) h1', '> *:nth-child(1) p:not(:has(code))', '> *:nth-child(1) h1']],
	['slide 3', ['> *:nth-child(3) h2', '> *:nth-child(3) p code', '> *:nth-child(3) li', '> *:nth-child(3) h2']],
] as const;

test('@crosswidth @webkit-phone @gecko @webkit-tablet the slide toolbar keeps its place and width while the caret moves within a slide', async ({ page }) => {
	await openCompose(page);
	for (const [slide, spots] of WITHIN) {
		const boxes = [];
		for (const spot of spots) boxes.push(await pillAt(page, spot));
		const first = boxes[0];
		for (const [i, b] of boxes.entries()) expect(b, `${slide}: the toolbar moved at caret stop ${i + 1} (${spots[i]})`).toEqual(first);
	}
});

test('@mobile @webkit-phone on a phone the two-row toolbar hugs its buttons rather than spanning the bar', async ({ page }) => {
	await openCompose(page);
	await pillAt(page, '> *:nth-child(3) h2');
	const geometry = await page.locator('#studio-pane-editor .cs-slide-active .cs-slide-bar').first().evaluate((bar) => {
		const pill = bar.querySelector('.cs-sb-pill')?.getBoundingClientRect();
		const collapse = bar.querySelector('.cs-sc-cap')?.getBoundingClientRect();
		const del = bar.querySelector('.cs-sc-delete')?.getBoundingClientRect();
		return pill && collapse && del ? { gapLeft: pill.left - collapse.right, gapRight: del.left - pill.right, rows: Math.round(pill.height) } : null;
	});
	expect(geometry, 'the slide bar, its pill and its end caps are on the page').not.toBeNull();
	// The pill clears both end caps, and it is as wide as its wider row, with no stretched empty margin inside it.
	expect(geometry?.gapLeft ?? 0).toBeGreaterThan(4);
	expect(geometry?.gapRight ?? 0).toBeGreaterThan(4);
	const slack = await page.locator('#studio-pane-editor .cs-slide-active .cs-sb-pill').first().evaluate((pill) => {
		const rows = [...pill.children].map((c) => c.getBoundingClientRect().width);
		const cs = getComputedStyle(pill);
		const inner = pill.getBoundingClientRect().width - Number.parseFloat(cs.paddingLeft) - Number.parseFloat(cs.paddingRight) - Number.parseFloat(cs.borderLeftWidth) - Number.parseFloat(cs.borderRightWidth);
		return inner - Math.max(...rows);
	});
	expect(slack, 'the pill is wider than its widest row').toBeLessThan(2);
});

/** Replace the deck through Source, then open Compose on it. */
async function composeDeck(page: Page, deck: string, last: string): Promise<void> {
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	// The fixture's helper, because WebKit's select-all is Meta+a: a plain ControlOrMeta+a appended the deck there.
	await setEditorContent(page, deck);
	await expect(page.getByLabel('Deck source')).toContainText(last);
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	await expect(page.locator('#studio-pane-editor .cs-host .ProseMirror')).toContainText(last);
}

/** The top of `selector`'s first match once it has held still for two reads. */
async function settledTop(page: Page, selector: string): Promise<number> {
	const el = page.locator(selector).first();
	let last = Number.NaN;
	await expect
		.poll(async () => {
			const now = Math.round((await el.boundingBox())?.y ?? Number.NaN);
			const settled = now === last;
			last = now;
			return settled;
		})
		.toBe(true);
	return last;
}

// A slide whose blocks offer no style (lists, a table) holds row two of a narrow toolbar empty. The checker found
// row two collapsing there, so the first tap on a slide and every move into the table pushed the content down.
const PLAIN = ['<!-- @meta{layout=content} -->', '', '- alpha item', '- beta item', '', '| A | B |', '|---|---|', '| one | two |', '', '- gamma item', ''].join('\n');

test('@crosswidth @webkit-phone @gecko @webkit-tablet the page holds still on a slide\'s first tap and as the caret enters a table', async ({ page }) => {
	await composeDeck(page, PLAIN, 'gamma item');
	const cell = '#studio-pane-editor .ProseMirror td';
	const item = '#studio-pane-editor .ProseMirror li';
	await page.locator('#studio-pane-editor .ProseMirror').evaluate((pm) => (pm as HTMLElement).blur());
	const before = await settledTop(page, cell);
	await page.locator(item).first().click();
	await expect(page.locator('#studio-pane-editor .cs-slide-active')).toHaveCount(1);
	expect(await settledTop(page, cell), 'activating the slide moved its content').toBe(before);
	await page.locator(cell).first().click();
	await expect(page.locator('#studio-pane-editor .cs-slide-active .cs-tblc-slot')).toHaveCount(1);
	expect(await settledTop(page, cell), 'entering the table moved the content').toBe(before);
	await page.locator(item).nth(2).click();
	await expect(page.locator('#studio-pane-editor .cs-slide-active .cs-tblc-slot')).toHaveCount(0);
	expect(await settledTop(page, cell), 'leaving the table moved the content').toBe(before);
});

// EVERY SLIDE, ONE WIDTH. A title, a list, a chart, a video, a slide ending in a comment and a table: the caret in each,
// then into the table and a fence (their controls draw over the styles), and the pill's box is the same every time.
const MIXED = [
	'<!-- @meta{title} -->\n\n# Quarterly review\n\nA short paragraph.',
	'- alpha item\n- beta item\n\n<!-- a note -->',
	'<!-- @meta{bar} -->\n\n## Which region is biggest.\n\n- North `120`\n- South `86`',
	'<!-- @meta{video, class=companion} -->\n\n## The clip.\n\nNinety seconds.\n\n`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ"}`',
	'`EYEBROW`\n\n## A table and some code\n\n| A | B |\n|---|---|\n| one | two |\n\n```js\nconst x = 1;\n```',
].join('\n\n---\n\n');

test('@crosswidth @webkit-phone @gecko @webkit-tablet the slide toolbar is one width on every slide, and in a table or a fence', async ({ page }) => {
	await composeDeck(page, MIXED, 'const x = 1;');
	const spots = ['> *:nth-child(1) h1', '> *:nth-child(2) li', '> *:nth-child(3) li', '> *:nth-child(4) h2', '> *:nth-child(5) h2', '> *:nth-child(5) td', '> *:nth-child(5) pre', '> *:nth-child(1) p'];
	const boxes = [];
	for (const spot of spots) boxes.push(await pillAt(page, spot));
	for (const [i, b] of boxes.entries()) expect(b, `the toolbar changed at ${spots[i]}`).toEqual(boxes[0]);
});

test('@mobile on a 320px phone the least-used styles fold into a More menu that applies them', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 700 });
	await composeDeck(page, '## A heading\n\nA paragraph.\n\n> A closing thought.', 'A closing thought.');
	await pillAt(page, '> *:nth-child(1) blockquote p');
	const bar = page.locator('#studio-pane-editor .cs-slide-active .cs-sb-pill').first();
	// The pill fits the pane: nothing in it is cut off.
	expect(await bar.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
	await expect(bar.getByRole('button', { name: 'Key insight' })).toBeHidden();
	await expect(bar.getByRole('button', { name: 'H2 title' })).toBeVisible();
	// The caret's style (the key insight) is in the menu, so the More button wears the accent; in the heading, whose H2 shows, it does not.
	const more = bar.getByRole('button', { name: 'More styles' });
	const fill = () => more.evaluate((b) => getComputedStyle(b).backgroundColor);
	await expect.poll(fill).not.toBe('rgba(0, 0, 0, 0)');
	await pillAt(page, '> *:nth-child(1) h2');
	await expect.poll(fill).toBe('rgba(0, 0, 0, 0)');
	await pillAt(page, '> *:nth-child(1) blockquote p');
	await bar.getByRole('button', { name: 'More styles' }).click();
	// Each item is named as its button is, glyph first, so a speech user can say what they see (WCAG 2.5.3).
	await expect(page.getByRole('menuitem', { name: 'H1 big title', exact: true })).toHaveCount(1);
	const insight = page.getByRole('menuitem', { name: /Key insight/ });
	await expect(page.getByRole('menuitem')).toHaveText([/Big title/, /Subtitle/, /Key insight/, /Below-note/]);
	// The quote is the slide's key insight already: the menu says so, and picking it turns it back into a paragraph.
	await expect(insight.locator('svg')).toBeVisible();
	await insight.click();
	await expect(page.locator('#studio-pane-editor .ProseMirror blockquote')).toHaveCount(0);
	await expect(page.locator('#studio-pane-editor .ProseMirror p', { hasText: 'A closing thought.' })).toHaveCount(1);
});

// Between 340 and 355 px the More button makes row two the wider row; under a table's controls it keeps its box, so the
// pill does not narrow (checker on #3962: 194 px in text, 176 px in a table, before the fix).
test('@mobile at a 345px pane the folded toolbar keeps its width in a table', async ({ page }) => {
	await page.setViewportSize({ width: 345, height: 700 });
	await composeDeck(page, '## A table\n\n| A | B |\n|---|---|\n| one | two |\n\nAfter the table.', 'After the table.');
	const inText = await pillAt(page, '> *:nth-child(1) h2');
	expect(await pillAt(page, '> *:nth-child(1) td'), 'the toolbar changed width in the table').toEqual(inText);
});
