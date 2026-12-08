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

// A WORD AFTER A BOX GETS ITS SPACE. An iPhone's keyboard read the box's last word as the one being typed and joined them
// ("AUDIENCEfor", owner, 2026-12-08); a letter or digit typed first outside a box that touches it gets a space, punctuation none.
for (const [typed, line] of [
	['for the board', '`Category · Date` for the board'],
	[', then', '`Category · Date`, then'],
] as const)
	test(`@crosswidth @webkit-phone @gecko typing "${typed}" after the box writes ${line}`, async ({ page }) => {
		await openDeckInCompose(page, DECK);
		const b = await box(page).boundingBox();
		if (!b) throw new Error('no code box');
		await pressAt(page, b.x + b.width + 24, b.y + b.height / 2);
		await expect(page.locator('#studio-pane-editor .cs-code-out-caret')).toBeVisible();
		await page.keyboard.type(typed);
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('`Category · Date`', line));
	});

test('@crosswidth @webkit-phone @gecko a tap past the box near the top of its line still lands outside', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	const b = await box(page).boundingBox();
	const line = await box(page).locator('xpath=..').boundingBox();
	if (!b || !line) throw new Error('no code box');
	// A finger is not precise: anywhere on the line past the box counts, not only the box's own (shorter) height.
	expect(line.y, 'the line is taller than the box').toBeLessThan(b.y - 2);
	await pressAt(page, b.x + b.width + 24, line.y + 2);
	await expect(page.locator('#studio-pane-editor .cs-code-out-caret')).toBeVisible();
});

test('@crosswidth @webkit-phone @gecko a tap on the box\'s own text, at its end, still types inside it', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	const b = await box(page).boundingBox();
	if (!b) throw new Error('no code box');
	// On the last letter, just inside the box's edge: the caret lands at the box's end, on its inside.
	await pressAt(page, b.x + b.width - 3, b.y + b.height / 2);
	await expect(page.locator('#studio-pane-editor .cs-code-out-caret')).toHaveCount(0);
	await page.keyboard.type('X');
	await expect.poll(async () => (await savedDeck(page)).split('\n')[4]).toMatch(/^`[^`]*X[^`]*`$/);
});

test('@crosswidth @webkit-phone @gecko the kicker keeps its look while the caret is outside it', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	const before = await box(page).evaluate((e) => ({ t: getComputedStyle(e).textTransform, w: e.getBoundingClientRect().width }));
	expect(before.t, 'the line is a kicker').toBe('uppercase');
	const b = await box(page).boundingBox();
	if (!b) throw new Error('no code box');
	await pressAt(page, b.x + b.width + 24, b.y + b.height / 2);
	await expect(page.locator('#studio-pane-editor .cs-code-out-caret')).toBeVisible();
	const after = await box(page).evaluate((e) => ({ t: getComputedStyle(e).textTransform, w: e.getBoundingClientRect().width }));
	expect(after.t, 'still a kicker').toBe('uppercase');
	expect(Math.abs(after.w - before.w), 'the box keeps its width').toBeLessThanOrEqual(1);
});

test('@gecko a double or triple click past a code box keeps the selection it makes', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	const b = await box(page).boundingBox();
	if (!b) throw new Error('no code box');
	await page.mouse.click(b.x + b.width + 24, b.y + b.height / 2, { clickCount: 3 });
	await expect.poll(() => page.evaluate(() => (getSelection()?.toString() ?? '').toLowerCase())).toContain('category');
	await expect(page.locator('#studio-pane-editor .cs-code-out-caret')).toHaveCount(0);
});

// DRAWN BLOCKS KEEP THEIR SHAPE. Compose's text is pre-wrap (ProseMirror's rule), and a drawn block's markup can end in a newline:
// display math showed it as a blank line under the formula until drawn blocks went back to normal white space.
test('@crosswidth @webkit-phone @gecko a display math block shows no blank line under its formula', async ({ page }) => {
	await openDeckInCompose(page, ['<!-- @meta{layout=content} -->', '', '## Area', '', '$$', 'x^2+1', '$$', '', 'After.'].join('\n'));
	const body = page.locator('#studio-pane-editor .cs-raw-body').first();
	await expect(body.locator('math, .katex').first()).toBeVisible();
	const slack = await body.evaluate((e) => {
		const last = e.lastElementChild as HTMLElement;
		return e.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom;
	});
	expect(slack, 'space under the formula').toBeLessThanOrEqual(2);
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
