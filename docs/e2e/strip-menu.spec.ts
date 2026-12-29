import { CHROME, expect, gotoStudio, railButtons, stripNote, test, typeDeck } from './studio-fixture';

// THE SLIDE MENU on both strips (2026-10-27-slide-structure-strip.md §5, components/studio/strip-actions). Four doors, one menu:
// the ⋯ beside the current slide, a right-click, Shift+F10, and a tap on the slide that is already current. Opening
// it makes its slide current, so the action's target is never in doubt.

const DECK = '# Alpha\n\na\n\n---\n\n# Bravo\n\nb\n\n---\n\n# Charlie\n\nc\n\n---\n\n# Delta\n\nd\n';
// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle.
const source = (page: import('@playwright/test').Page) => page.locator('.cm-content').first().evaluate((el) => (el as any).cmTile.root.view.state.doc.toString() as string);
const order = async (page: import('@playwright/test').Page) => [...(await source(page)).matchAll(/^# (\w+)/gm)].map((m) => m[1]).join(' ');
const menu = (page: import('@playwright/test').Page) => page.locator('[data-strip-menu-content]');
const item = (page: import('@playwright/test').Page, id: string) => menu(page).locator(`[data-strip-action="${id}"]`);
const counter = (page: import('@playwright/test').Page) => page.getByText(/^Slide \d+ \/ \d+$/).first();

test.beforeEach(async ({ page }) => {
	await gotoStudio(page);
	await typeDeck(page, DECK);
	await expect(railButtons(page)).toHaveCount(4);
});

test('a right-click opens the slide’s menu, makes it current, and its action takes that slide', async ({ page, isMobile }) => {
	test.skip(isMobile, 'no right-click on a phone; the tap-again arm covers touch');
	await railButtons(page).nth(0).click();
	await railButtons(page).nth(2).click({ button: 'right' });
	await expect(menu(page)).toBeVisible();
	await expect(counter(page)).toHaveText('Slide 3 / 4');
	await expect(menu(page).getByRole('menuitem')).toHaveText([/New Slide After/, /New Slide Before/, /Duplicate/, /Move Before/, /Move After/, /Hide Slide/, /Delete/]);
	await item(page, 'duplicate').click();
	await expect.poll(() => order(page)).toBe('Alpha Bravo Charlie Charlie Delta');
	await expect(stripNote(page)).toContainText('Slide duplicated');
	await expect(menu(page)).toBeHidden();
});

test('@crosswidth the ⋯ beside the current slide opens it; a disabled item stays, with its reason', async ({ page }) => {
	// The caret sits at the deck's end, so slide 4 is current already, and a tap on it would open its menu.
	await expect(counter(page)).toHaveText('Slide 4 / 4');
	await page.locator('nav[aria-label="Slide navigator"]').getByRole('button', { name: 'Slide actions' }).click();
	await expect(item(page, 'move-after')).toBeDisabled();
	await expect(item(page, 'move-after')).toContainText('Already last');
	await item(page, 'move-before').click();
	await expect.poll(() => order(page)).toBe('Alpha Bravo Delta Charlie');
	await expect(counter(page)).toHaveText('Slide 3 / 4');
});

test('@parity a tap on the current slide opens its menu; a tap on another slide still picks it', async ({ page }) => {
	await railButtons(page).nth(1).click();
	await expect(counter(page)).toHaveText('Slide 2 / 4');
	await expect(menu(page)).toHaveCount(0);
	await railButtons(page).nth(1).click();
	await expect(menu(page)).toBeVisible();
	await item(page, 'new-before').click();
	// The gallery opens with its target fixed at open: before Bravo.
	await expect(page.getByRole('dialog').filter({ visible: true }).first()).toBeVisible();
	await page.getByRole('button', { name: /^Insert Blank/i }).first().click();
	await expect.poll(() => source(page)).toMatch(/^# Alpha[\s\S]*^## New slide[\s\S]*^# Bravo/m);
	await expect(railButtons(page)).toHaveCount(5);
});

test('Shift+F10 opens the menu from the keyboard, and Escape hands focus back to the slide', async ({ page, isMobile }) => {
	test.skip(isMobile, 'a keyboard arm; the desktop project covers it');
	await railButtons(page).nth(1).focus();
	await page.keyboard.press('Shift+F10');
	await expect(menu(page)).toBeVisible();
	await expect(counter(page)).toHaveText('Slide 2 / 4');
	await page.keyboard.press('Escape');
	await expect(menu(page)).toBeHidden();
	await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-unit'))).toBe('1');
});

// THE FOCUS COMES BACK AFTER AN ACTION TOO, not only after Escape. Duplicate and Delete move the current slide, so the ⋯ the menu
// hangs from is unmounted before the menu lets go of the focus; it used to end on the page body, and the next key did nothing.
const focusedSlide = (page: import('@playwright/test').Page, strip: string) =>
	page.evaluate((s) => {
		const a = document.activeElement;
		return a?.closest('[data-strip]')?.getAttribute('data-strip') === s && a.getAttribute('aria-current') === 'true' ? a.getAttribute('data-unit') : `outside: ${a?.tagName}`;
	}, strip);
for (const [strip, by] of [['pills', 'Enter on the ⋯'], ['map', 'Shift+F10']] as const)
	test(`${strip}: an action chosen by keyboard (${by}) leaves the focus on the current slide @crosswidth @webkit-tablet @gecko`, async ({ page, isMobile }) => {
		test.skip(isMobile, 'a keyboard arm; the wide projects cover it');
		if (strip === 'map') await page.getByRole('button', { name: 'Slide map' }).first().click();
		const box = page.locator(`[data-strip="${strip}"]`);
		// Reach slide 2 with the arrows, which keep the focus in the strip. Enter on a slide would send it to the editor a moment
		// later, and under load that landed after the ⋯ had been focused (1 of 30 runs).
		await box.locator('button[data-unit="3"]').focus();
		for (const n of [3, 2]) {
			await page.keyboard.press('ArrowLeft');
			await expect(counter(page)).toHaveText(`Slide ${n} / 4`);
			await expect.poll(() => focusedSlide(page, strip)).toBe(String(n - 1));
		}
		const pick = async (from: number, id: string) => {
			if (by === 'Shift+F10') await page.keyboard.press('Shift+F10');
			else {
				await box.locator('li', { has: page.locator(`button[data-unit="${from}"]`) }).getByRole('button', { name: 'Slide actions' }).focus();
				await page.keyboard.press('Enter');
			}
			await expect(item(page, 'new-after')).toBeFocused();
			await item(page, id).focus();
			await page.keyboard.press('Enter');
			await expect(menu(page)).toBeHidden();
		};
		await pick(1, 'duplicate');
		await expect.poll(() => order(page)).toBe('Alpha Bravo Bravo Charlie Delta');
		await expect.poll(() => focusedSlide(page, strip)).toBe('2');
		await pick(2, 'move-after');
		await expect.poll(() => order(page)).toBe('Alpha Bravo Charlie Bravo Delta');
		await expect.poll(() => focusedSlide(page, strip)).toBe('3');
		await pick(3, 'delete');
		await expect.poll(() => order(page)).toBe('Alpha Bravo Charlie Delta');
		await expect.poll(() => focusedSlide(page, strip)).toBe('3');
		// The strip answers the next key: the focus is really there.
		await page.keyboard.press('ArrowLeft');
		await expect(counter(page)).toHaveText('Slide 3 / 4');
		// New slide opens the gallery, which takes the keyboard: typed over the hand-back's last try (400 ms), every letter lands there.
		await pick(2, 'new-after');
		const search = page.getByRole('dialog').getByPlaceholder(/Search/).filter({ visible: true });
		// A phone's width leaves the search alone until it is tapped (SlidePicker.tsx `compact`), so no keyboard covers the grid.
		if ((page.viewportSize()?.width ?? 0) < 640) {
			await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true);
			await search.click();
		}
		await expect(search).toBeFocused();
		await page.keyboard.type('compare', { delay: 100 });
		await expect(search).toHaveValue('compare');
	});

test('the slide map carries the same menu', async ({ page, isMobile }) => {
	test.skip(isMobile, 'the map toggle lives in the desktop preview bar');
	await page.getByRole('button', { name: 'Slide map' }).first().click();
	const map = page.locator('[data-strip="map"]');
	await expect(map.locator('button[data-unit]').first()).toBeVisible();
	await map.locator('button[data-unit="2"]').click({ button: 'right' });
	await expect(menu(page)).toBeVisible();
	await expect(counter(page)).toHaveText('Slide 3 / 4');
	await expect(map.getByRole('button', { name: 'Slide actions' })).toBeVisible();
	await item(page, 'delete').click();
	await expect.poll(() => order(page)).toBe('Alpha Bravo Delta');
	await expect(stripNote(page)).toContainText('Slide deleted');
});

test('the palette has every action of the menu (New slide after is its “New slide…” row)', async ({ page, isMobile }) => {
	test.skip(isMobile, 'the palette arm runs on the desktop project');
	await railButtons(page).nth(1).click();
	await page.keyboard.press('ControlOrMeta+k');
	const field = page.getByPlaceholder('Search or run a command…');
	for (const label of ['New slide…', 'New slide before this one…', 'Duplicate slide', 'Move slide before', 'Move slide after', 'Delete slide']) {
		await field.fill(label);
		await expect(page.getByRole('option', { name: label })).toBeVisible();
	}
	await page.getByRole('option', { name: 'Delete slide' }).click();
	await expect.poll(() => order(page)).toBe('Alpha Charlie Delta');
});

// The menu focuses its first item a frame after it opens. On a busy page that frame came after the first arrow and took the focus
// back, so Enter ran the first item. The frame is held here until the arrow has landed.
test('an arrow pressed before the menu has settled is not undone', async ({ page, isMobile }) => {
	test.skip(isMobile, 'a keyboard arm; the desktop project covers it');
	await railButtons(page).nth(1).focus();
	await page.evaluate(() => {
		const w = window as unknown as { __held: FrameRequestCallback[]; __raf: typeof requestAnimationFrame };
		w.__held = [];
		w.__raf = window.requestAnimationFrame;
		window.requestAnimationFrame = (cb) => (String(cb).includes('data-strip-menu-content') ? w.__held.push(cb) : w.__raf.call(window, cb));
	});
	await page.keyboard.press('Shift+F10');
	await expect(menu(page)).toBeVisible();
	await expect.poll(() => page.evaluate(() => (window as unknown as { __held: unknown[] }).__held.length)).toBe(1);
	// The focus starts on the first item or on the menu itself, so arrow down until Duplicate has it.
	const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-strip-action') ?? 'the menu');
	for (let was = await focused(); was !== 'duplicate'; was = await focused()) {
		expect(was).not.toBe('delete');
		await page.keyboard.press('ArrowDown');
		await expect.poll(focused).not.toBe(was);
	}
	await page.evaluate(() => (window as unknown as { __held: FrameRequestCallback[] }).__held[0](performance.now()));
	await expect(item(page, 'duplicate')).toBeFocused();
});

test('no menu at the Read stop', async ({ page, isMobile }) => {
	test.skip(isMobile, 'the phone has no posture dial');
	await expect(page.getByRole('button', { name: 'Slide actions' }).filter({ visible: true })).toHaveCount(1);
	await page.getByRole('button', { name: CHROME.postureStops[0] }).click();
	await expect(page.getByRole('button', { name: 'Slide actions' }).filter({ visible: true })).toHaveCount(0);
});

// THE MENU OWNS ITS ARROWS. React bubbles key events through the menu's portal into the pill list, whose arrows step
// the deck; the checker found ArrowDown inside the open menu closed it and moved to the next slide.
test('the arrows move inside the open menu, not along the strip; New slide after adds after', async ({ page, isMobile }) => {
	test.skip(isMobile, 'a keyboard arm; the desktop project covers it');
	await railButtons(page).nth(1).focus();
	await page.keyboard.press('Shift+F10');
	await expect(menu(page)).toBeVisible();
	await expect(item(page, 'new-after')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(menu(page)).toBeVisible();
	await expect(item(page, 'new-before')).toBeFocused();
	await expect(counter(page)).toHaveText('Slide 2 / 4');
	await page.keyboard.press('ArrowUp');
	// A key press is fire-and-forget: wait for the focus to land back on New slide after before Enter, or Enter can reach
	// New slide before. Measured in this sandbox before this wait: 2 of 4 runs failed on main, 3 of 4 on this branch.
	await expect(item(page, 'new-after')).toBeFocused();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: /^Insert Blank/i }).first().click();
	await expect.poll(() => source(page)).toMatch(/^# Bravo[\s\S]*^## New slide[\s\S]*^# Charlie/m);
});
