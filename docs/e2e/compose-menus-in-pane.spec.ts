import type { Locator, Page } from '@playwright/test';
import { openDeckInCompose } from './compose-insert';
import { expect, test } from './studio-fixture';

// COMPOSE'S MENUS STAY IN THE COMPOSE PANE (docs/src/lib/compose/pane-boundary.ts). With the viewport as their boundary, on a
// phone the code-language picker flipped above its chip and covered the Studio's header and tab bar (Compose sweep, 2026-12-07).
// It now keeps inside the pane, with 8px of room at its sides. The Insert menu takes the same boundary, but no viewport here
// pushes it out of the pane without the fix, so no test claims it.

const DECK = ['## A plan', '', 'Lead of the project.', '', '```js', 'const greeting = "hello";', '```', ''].join('\n');

async function inside(page: Page, menu: Locator): Promise<{ top: number; left: number; right: number }> {
	const pane = await page.locator('#studio-pane-editor').boundingBox();
	const box = await menu.boundingBox();
	if (!pane || !box) throw new Error('the pane or the menu has no box');
	return { top: box.y - pane.y, left: box.x - pane.x, right: pane.x + pane.width - (box.x + box.width) };
}

test('@crosswidth @webkit-phone @webkit-tablet @gecko the code-language picker opens inside the Compose pane, never over the Studio\'s header', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	const chip = page.locator('.cs-code-chip').first();
	await chip.scrollIntoViewIfNeeded();
	await chip.click();
	const search = page.getByPlaceholder('Language…');
	await expect(search).toBeVisible();
	const picker = page.locator('[data-slot="popover-content"]').filter({ has: search });
	const gap = await inside(page, picker);
	expect(gap.top, 'the picker reaches above the pane, over the Studio\'s header').toBeGreaterThanOrEqual(0);
	expect(gap.left).toBeGreaterThanOrEqual(0);
	expect(gap.right).toBeGreaterThanOrEqual(0);
});

// ONE RING ON A PICKED BLOCK. A picture, a `$$` block and a block of HTML each draw their own rounded ring when selected; the
// generic selected-node outline drew a second, square one around the wrapper (Compose sweep, 2026-12-07).
const BLOCKS = [
	{ name: 'picture', md: ['![Tall portrait](sample:photo-tall.svg)'], btn: '.cs-img-btn', lefts: 2 },
	{ name: '$$ block', md: ['$$', '\\frac{a_1}{b_1}', '$$'], btn: '.cs-raw-btn', lefts: 1 },
	{ name: 'HTML block', md: ['<div class="note">', '  <b>Keep</b> this', '</div>'], btn: '.cs-raw-btn', lefts: 1 },
];
for (const b of BLOCKS)
	test(`@crosswidth @webkit-phone @gecko a selected ${b.name} shows one ring, its own`, async ({ page }) => {
		await openDeckInCompose(page, ['## Block', '', ...b.md, '', 'After.'].join('\n'));
		const btn = page.locator(`#studio-pane-editor ${b.btn}`).first();
		// Selected the way an author selects it from the keyboard: from the start of the next line, left (a tap opens its panel). A
		// block takes one step; a picture sits in its own paragraph, so it takes two.
		await page.locator('#studio-pane-editor .ProseMirror p', { hasText: 'After.' }).click();
		await page.keyboard.press('Home');
		for (let i = 0; i < b.lefts; i++) await page.keyboard.press('ArrowLeft');
		const node = page.locator('#studio-pane-editor .ProseMirror-selectednode').filter({ has: page.locator(b.btn) });
		await expect(node).toHaveCount(1);
		await expect.poll(() => node.evaluate((n) => getComputedStyle(n).outlineStyle)).toBe('none');
		await expect.poll(() => btn.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid');
	});
