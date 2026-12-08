import type { Page } from '@playwright/test';
import { openDeckInCompose, savedDeck } from './compose-insert';
import { expect, test } from './studio-fixture';

// THE EDGE OF A CODE SPAN (docs/src/lib/compose/code-edge.ts). A caret at the end of a code box typed into the box, and a phone had
// no way out: no arrow keys, and a tap past the box landed back inside it (owner, iPhone, 2026-12-08). A tap or click in the empty
// space after the box now puts the caret outside, drawn after the box; → and ← cross the edge from a keyboard. The oracle is the
// saved deck.

const DECK = ['<!-- @meta{layout=title} -->', '', '# Deck title', '', '`Category · Date`', '', 'Subtitle words here.'].join('\n');

const box = (page: Page) => page.locator('#studio-pane-editor .ProseMirror code', { hasText: 'Category · Date' });

async function pressAt(page: Page, x: number, y: number): Promise<void> {
	if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
	else await page.mouse.click(x, y);
}

test('@crosswidth @webkit-phone @gecko a tap past a code box writes after the box, not inside it', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	const b = await box(page).boundingBox();
	if (!b) throw new Error('no code box');
	const line = box(page).locator('xpath=..');
	const before = await line.evaluate((e) => e.getBoundingClientRect().height);
	await pressAt(page, b.x + b.width + 24, b.y + b.height / 2);
	await expect(page.locator('#studio-pane-editor .cs-code-out-caret'), 'the caret is drawn after the box').toBeVisible();
	// The drawn caret must not grow the line: a block ending in a widget gets ProseMirror's trailing break, a second line.
	expect(await line.evaluate((e) => e.getBoundingClientRect().height), 'the line keeps its height').toBeLessThanOrEqual(before + 1);
	await page.keyboard.type(' for the board');
	await expect.poll(() => savedDeck(page)).toBe(DECK.replace('`Category · Date`', '`Category · Date` for the board'));
	await expect(page.locator('#studio-pane-editor .cs-code-out-caret')).toHaveCount(0);
});

test('@crosswidth @webkit-phone @gecko a tap on the box\'s own text still types inside it', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	const b = await box(page).boundingBox();
	if (!b) throw new Error('no code box');
	await pressAt(page, b.x + b.width - 6, b.y + b.height / 2);
	await page.keyboard.press('End');
	await expect(page.locator('#studio-pane-editor .cs-code-out-caret')).toHaveCount(0);
	await page.keyboard.type(' 2026');
	await expect.poll(() => savedDeck(page)).toBe(DECK.replace('`Category · Date`', '`Category · Date 2026`'));
});

test('@gecko → at the end of a code box steps outside, ← steps back in', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	const b = await box(page).boundingBox();
	if (!b) throw new Error('no code box');
	await page.mouse.click(b.x + b.width - 6, b.y + b.height / 2);
	await page.keyboard.press('End');
	await page.keyboard.press('ArrowRight');
	await expect(page.locator('#studio-pane-editor .cs-code-out-caret')).toBeVisible();
	await page.keyboard.press('ArrowLeft');
	await expect(page.locator('#studio-pane-editor .cs-code-out-caret')).toHaveCount(0);
	await page.keyboard.type('!');
	await page.keyboard.press('ArrowRight');
	await page.keyboard.type(' next');
	await expect.poll(() => savedDeck(page)).toBe(DECK.replace('`Category · Date`', '`Category · Date!` next'));
});
