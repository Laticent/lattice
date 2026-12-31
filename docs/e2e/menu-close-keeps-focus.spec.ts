import type { Locator, Page } from '@playwright/test';
import { deckSwitcher, editorText, expect, gotoStudio, openChatAtWidth, pressAcrossPopoverClose, setEditorContent, test } from './studio-fixture';

// A CLICK MADE WHILE A MENU FADES OUT KEEPS ITS FOCUS. Radix hands focus back to a menu's trigger when the menu UNMOUNTS,
// after its exit animation (150 ms, and the fade stays under reduced motion). A click in the editor inside that window
// moved focus there, and the hand-back took it away again: the next keys went to the deck switcher, and the deck never
// got them (undo-switch-race.spec.ts, red under load: Escape on the deck menu, a click in the editor, Z lost). The kit's
// dropdown menu now hands back only while the person has not put focus elsewhere (ui/tap-away.tsx `withClaimedFocus`).
//
// An item's own action that moves focus (a menu item opening a sheet) still gets the hand-back: only a press outside,
// on what then holds focus, counts as the person's claim. A sheet opened from a fading menu returns focus to the menu's
// button, not to the item that left (ui/focus-return.ts `returnTarget`).
//
// The order is forced: the test holds the menu's exit animation for seconds, so the click always lands before the
// unmount, and the keys go only after it. Every wait is a signal (#32).

/** The deck menu's exit animation runs for `s` seconds instead of 150 ms: the window a click or tap must land in. */
const holdMenuExit = (page: Page, s: number) =>
	page.addStyleTag({ content: `[data-slot="dropdown-menu-content"][data-state="closed"] { animation-duration: ${s}s !important; }` });

/** The menu unmounts and Radix's hand-back runs (in the effect cleanup of that commit, which React may flush just after the
 *  node leaves the page; two frames later it has run). The editor still has focus, and a typed Z lands in the deck. */
async function keptThenTyped(page: Page, menu: Locator, editor: Locator, why: string) {
	await expect(menu).toHaveCount(0, { timeout: 15_000 });
	await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
	await expect(editor, why).toBeFocused();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type('Z');
	await expect.poll(() => editorText(page, 'Deck source')).toMatch(/Z$/);
}

test.describe('a menu closing while the person clicks elsewhere @gecko', () => {
	test('the click keeps its focus, and what is typed next lands in the editor', async ({ page }) => {
		await gotoStudio(page);
		const editor = page.getByLabel('Deck source');
		await expect(editor).toBeVisible();
		// The deck menu's exit animation runs for seconds instead of 150 ms: the window the click must land in.
		await holdMenuExit(page, 5);

		await deckSwitcher(page).click();
		const menu = page.getByRole('menu');
		await expect(menu).toBeVisible();
		await page.keyboard.press('Escape');
		// Closed and still fading: the hand-back has not run yet.
		await expect(menu).toHaveAttribute('data-state', 'closed');

		await editor.click();
		await expect(editor).toBeFocused();
		// The menu unmounts, and Radix's hand-back runs: in the effect cleanup of that commit, which React may flush just
		// after the node leaves the page. Two frames later it has run.
		await keptThenTyped(page, menu, editor, 'the hand-back left the focus where the click put it');
	});

	// iOS Safari: a tap outside a modal menu lands on its tap-away layer (ui/tap-away.tsx), which closes the menu and leaves
	// the page; Safari then focuses the editor under the finger and raises the keyboard. The press's target is the gone
	// layer, so the hand-back took focus back to the deck switcher and the keyboard dropped (the owner's iPhone, #4484). The
	// shape is forced here: the layer's own pointerdown at the editor's point, then the focus Safari gives. Desktop engines
	// never focus under a tap on that layer, so only this shape reaches the case.
	test('a tap on the tap-away layer over the editor, focused by the browser, keeps the focus', async ({ page }) => {
		await gotoStudio(page);
		const editor = page.getByLabel('Deck source');
		await expect(editor).toBeVisible();
		await holdMenuExit(page, 5);
		const box = await editor.boundingBox();
		if (!box) throw new Error('no box for the editor');
		const point = { clientX: Math.round(box.x + box.width / 2), clientY: Math.round(box.y + Math.min(box.height / 2, 200)) };

		await deckSwitcher(page).click();
		const menu = page.getByRole('menu');
		await expect(menu).toBeVisible();
		await page.locator('[data-slot="tap-away"]').dispatchEvent('pointerdown', { ...point, pointerType: 'touch', isPrimary: true, button: 0 });
		await expect(menu).toHaveAttribute('data-state', 'closed');
		await expect(page.locator('[data-slot="tap-away"]')).toHaveCount(0);
		await editor.focus();
		await expect(editor).toBeFocused();

		await keptThenTyped(page, menu, editor, 'the hand-back left the focus where the browser put it under the tap');
	});

	// The other side of the rule: focus an ITEM moved (Deleted opens its sheet) is not the person's claim, and the sheet's
	// close returns focus to the deck switcher. A first cut that kept any focus outside the menu left it on the page body
	// here (the checker's catch, A/B against main). And when the sheet opens before the menu has faded out (under load: 2 in
	// 4 on main with traces on), it took the vanished item as its place to return to, and its close left focus on the page
	// body. It takes the menu's button now (focus-return.ts `returnTarget`). The menu's exit is held here, so the sheet
	// always opens first.
	test('an item that opens a sheet: closing the sheet gives focus back to the menu button', async ({ page }) => {
		await gotoStudio(page);
		await holdMenuExit(page, 3);
		await deckSwitcher(page).focus();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('menu')).toBeVisible();
		await page.getByRole('menuitem', { name: 'Deleted', exact: true }).focus();
		await page.keyboard.press('Enter');
		const sheet = page.getByRole('dialog');
		await expect(sheet).toBeVisible();
		// The sheet is open while the menu is still fading: it recorded where to return to before the item went.
		const menuNode = page.locator('[data-slot="dropdown-menu-content"]');
		await expect(menuNode).toHaveAttribute('data-state', 'closed');
		// Then the menu leaves the page. Read by its node, not its role: the open sheet hides the rest of the page from the
		// accessibility tree, so `getByRole('menu')` reads 0 while the menu is still fading.
		await expect(menuNode).toHaveCount(0, { timeout: 15_000 });
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(deckSwitcher(page)).toBeFocused();
	});
});

// A POPOVER TOO (ui/popover.tsx). It hands focus back after its own fade, and Radix counts a press outside it only once the
// click has ended, so a press that began in the fade and ended after it lost its focus. The chat's model menu and cost panel
// have their own tests (model-spine.spec.ts).
test.describe('a popover closing while the person presses in the deck @gecko', () => {
	for (const [name, open] of [
		['Reshape', async (page: Page) => page.getByRole('button', { name: 'Reshape slide', exact: true }).click()],
		['the chat Library panel', async (page: Page) => {
			await openChatAtWidth(page, page.viewportSize()?.width ?? 1440);
			await page.getByRole('button', { name: 'Attach from your Library' }).click();
		}],
	] as const)
		test(`${name}: what is typed next lands in the deck`, async ({ page }) => {
			await gotoStudio(page);
			await setEditorContent(page, '<!-- @meta{layout=title} -->\n\n# One\n\nBody');
			await open(page);
			const panel = page.locator('[data-slot="popover-content"]');
			await expect(panel).toBeVisible();
			await pressAcrossPopoverClose(page, panel, () => page.keyboard.press('Escape'), page.getByLabel('Deck source'), 'Z');
			await expect.poll(() => editorText(page, 'Deck source')).toContain('Z');
		});
});
