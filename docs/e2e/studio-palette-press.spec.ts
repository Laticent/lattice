import type { Page } from '@playwright/test';
import { layoutSettled } from './barriers';
import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// A CLICK IN THE ⌘K SEARCH IS NEVER LOST (#4753). A row that joins the list makes cmdk take every row out of the page and
// put it back. Chromium and WebKit send no `click` to a row that left the page between press and release, so the command never ran and
// the search stayed open. `useRowPress` (CommandPaletteBody.tsx) keeps the list still while a row is pressed.
//
// NO RACE (HARD RULE #32): the test holds what makes the late row arrive, and lets it go between press and release. A row
// that waits is then seen to show, which proves it did arrive.

type Held = { __hits: { hold: boolean; held: (() => void)[] } };

/** Hold the deck index's answers (`deck-search-client.ts`, a worker's `hits` messages) until the test lets them go. */
async function holdDeckAnswers(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const w = window as unknown as Held;
		w.__hits = { hold: true, held: [] };
		const wrap = (fn: (e: MessageEvent) => void) =>
			function (this: Worker, e: MessageEvent) {
				if (e.data?.type === 'hits' && w.__hits.hold) w.__hits.held.push(() => fn.call(this, e));
				else fn.call(this, e);
			};
		const set = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage')?.set;
		Object.defineProperty(Worker.prototype, 'onmessage', { configurable: true, set(fn) { set?.call(this, wrap(fn)); } });
		const add = Worker.prototype.addEventListener;
		Worker.prototype.addEventListener = function (this: Worker, type: string, fn: never, o: never) { add.call(this, type, (type === 'message' ? wrap(fn) : fn) as never, o); } as typeof add;
	});
}
const heldAnswers = (page: Page) => page.evaluate(() => (window as unknown as Held).__hits.held.length);
const letAnswersGo = (page: Page) =>
	page.evaluate(() => {
		const h = (window as unknown as Held).__hits;
		h.hold = false;
		for (const go of h.held.splice(0)) go();
	});

const searchField = (page: Page) => page.getByPlaceholder('Search or run a command…');
const hit = (page: Page) => page.locator('[data-deck-hit]');

/** The search, open on "keyboard shortcuts", with a deck whose content matches still to come. */
async function searchWithMatchToCome(page: Page) {
	await holdDeckAnswers(page);
	await gotoStudio(page);
	const width = page.viewportSize()?.width;
	if (width !== undefined && width <= 699) {
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await expect(page.getByLabel('Deck source')).toBeVisible();
	}
	await setEditorContent(page, '---\npalette: indaco\n---\n\n# Plan\n\nKeyboard shortcuts for the whole team.\n');
	await page.keyboard.press('ControlOrMeta+k');
	await searchField(page).fill('Keyboard shortcuts');
	await expect.poll(() => heldAnswers(page), { message: 'the deck index answered' }).toBeGreaterThan(0);
	await expect(hit(page)).toHaveCount(0);
	const row = page.getByRole('option', { name: /^Keyboard shortcuts/ });
	await row.hover();
	return row;
}

const TAGS = '@crosswidth @webkit-phone @webkit-tablet @gecko';

test(`${TAGS} a click runs its command when a deck match arrives between press and release`, async ({ page }) => {
	await searchWithMatchToCome(page);
	await page.mouse.down();
	await letAnswersGo(page);
	await layoutSettled(page); // long enough for the match to have joined the list
	await page.mouse.up();
	await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
	await expect(searchField(page)).toHaveCount(0);
});

test(`${TAGS} a deck match that waited for a press shows when the press ends somewhere else`, async ({ page }) => {
	await searchWithMatchToCome(page);
	await page.mouse.down();
	await letAnswersGo(page);
	await layoutSettled(page);
	await expect(hit(page), 'the list stands still under a press').toHaveCount(0);
	const field = await searchField(page).boundingBox();
	if (!field) throw new Error('the search field has no box');
	await page.mouse.move(field.x + 20, field.y + field.height / 2);
	await page.mouse.up();
	await expect(hit(page).first()).toBeVisible();
});

test(`${TAGS} a click runs its command when another command starts to apply between press and release`, async ({ page }) => {
	let release!: () => void;
	const released = new Promise<void>((r) => { release = r; });
	await page.route('**/esm/lint.js', async (route) => { await released; await route.continue(); });
	await gotoStudio(page);
	const width = page.viewportSize()?.width;
	if (width !== undefined && width <= 699) {
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await expect(page.getByLabel('Deck source')).toBeVisible();
	}
	// An inline card title has a fix, so "Fix all issues" applies once lint has counted it (studio-palette-late-row.spec.ts).
	await setEditorContent(page, '---\npalette: indaco\n---\n\n# Title\n\n---\n\n<!-- @meta{layout=cards-grid} -->\n\n## Bets\n\n- **Bet one.** body\n- **Bet two.** body\n');
	await page.keyboard.press('ControlOrMeta+k');
	await searchField(page).fill('Fix all');
	const lesson = page.getByRole('option', { name: 'How do I fix every issue at once?' });
	await lesson.hover();
	await page.mouse.down();
	const late = page.getByRole('option', { name: 'Fix all issues' });
	const linted = page.locator('.cm-lintRange').first();
	release();
	await expect(linted, 'lint has counted the issue').toBeAttached({ timeout: 30_000 });
	await layoutSettled(page);
	await expect(late, 'the list stands still under a press').toHaveCount(0);
	await page.mouse.up();
	await expect(searchField(page), 'the lesson started').toHaveCount(0);
});

test.describe('by touch', () => {
	test.use({ hasTouch: true });
	// Chromium only: Playwright can hold a finger down there (CDP), and in no other engine. How WebKit's later click is
	// waited for is command-palette-press.test.tsx.
	test('@crosswidth a tap runs its command when a deck match arrives while the finger is down', async ({ page }) => {
		const row = await searchWithMatchToCome(page);
		const box = await row.boundingBox();
		if (!box) throw new Error('the row has no box');
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
		await letAnswersGo(page);
		await layoutSettled(page);
		await expect(hit(page), 'the list stands still under a finger').toHaveCount(0);
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
	});
});
