// @critical: open the Studio
import { expect, type Page } from '@playwright/test';
import { connectMockModel, routeMockModel, say, toolCall } from './mock-model';
import { CHROME, checkpointLabels, closeSheets, countNotices, deckSwitcher, expectNotice, gotoStudio, isPhone, openChat, openDeckSettingsAt, openHistory, openInspectorTab, openLive, openSection, reloadAsNewTab, SHARE_EXPORTS, tapNewDeck } from './studio-fixture';
import { deckEditorText, heldOpen, onVault, release, reopenWithoutCopy, sha, storedDecks, test } from './vault-profile';

// A DECK WHOSE TEXT IS NOT HERE YET IS NEVER TYPED INTO, AND NEVER SAVED OVER (#4725; a data loss on main before it). A deck
// over 512 KB, or any deck whose start copy is missing (a full localStorage), waits for the vault at boot. The Studio showed
// a blank starter meanwhile and took keystrokes: once the vault's text arrived, the starter was saved over it.
//
// The wait is held open with the e2e build's shelf hold (deck-shelf-io.ts `shelfHold`), so nothing here depends on speed (#32).

test.describe.configure({ timeout: 180_000 });

const SMALL = '# Kept deck\n\n- keep me\n\n---\n\n## Second slide\n\n- keep me too\n';
/** Past studio-store `BOOT_CACHE_MAX` (512 KB): this deck never has a start copy. */
const BIG = `${SMALL}\n<!-- ${'filler '.repeat(90_000)}-->\n`;
const ID = 'kept-deck';

/** `text` saved in the vault as the open deck: its localStorage key is gone. */
async function keepInVault(page: Page, text: string): Promise<void> {
	await onVault(page);
	await gotoStudio(page);
	await page.evaluate(
		({ id, source }) => {
			localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id, title: 'Kept deck', builtin: false }, { id: 'other-deck', title: 'Other deck', builtin: false }]));
			localStorage.setItem('feybon-studio-src-other-deck', JSON.stringify('# Other deck\n'));
			localStorage.setItem(`feybon-studio-src-${id}`, JSON.stringify(source));
		},
		{ id: ID, source: text },
	);
	await reloadAsNewTab(page, ID);
	const want = await sha(page, text);
	const left = () => page.evaluate((id) => localStorage.getItem(`feybon-studio-src-${id}`) ?? localStorage.getItem('feybon-studio-src-other-deck'), ID);
	await expect.poll(left, { timeout: 60_000 }).toBeNull();
	expect((await storedDecks(page))[`Decks/${ID}.md`]).toBe(want);
}

/** A deck in the vault, and a visit whose vault read is held open. */
async function openHeld(page: Page, text: string): Promise<void> {
	await keepInVault(page, text);
	await reopenWithoutCopy(page, 'held');
	await heldOpen(page);
}

/** Try to type in `mode`, as a person would. True when the page offered an editor to type into. */
async function tryTyping(page: Page, mode: 'Compose — rich editor' | 'Markdown source'): Promise<boolean> {
	const door = page.getByRole('button', { name: mode, exact: true }).filter({ visible: true }).first();
	await door.click({ timeout: 45_000 });
	const field = page.locator('#studio-pane-editor [contenteditable="true"]').filter({ visible: true }).first();
	// Either the page says it is waiting for the text, or it offers an editor.
	await expect.poll(async () => (await page.locator('[data-deck-wait]').count()) + (await field.count()), { timeout: 45_000 }).toBeGreaterThan(0);
	const there = (await field.count()) > 0;
	if (there) await field.click();
	await page.keyboard.type('x');
	return there;
}

for (const [name, text, mode] of [
	['a small deck with no start copy, in Compose', SMALL, 'Compose — rich editor'],
	['a small deck with no start copy, in Source', SMALL, 'Markdown source'],
	['a deck over 512 KB, in Compose', BIG, 'Compose — rich editor'],
	['a deck over 512 KB, in Source', BIG, 'Markdown source'],
] as const) {
	test(`${name}: typing before its text arrives leaves the deck as it was @crosswidth @webkit-phone @gecko`, async ({ profile }) => {
		const page = await profile.newPage();
		await openHeld(page, text);
		const typed = await tryTyping(page, mode);
		await release(page);
		await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('keep me too');
		expect(typed, 'an editor took a keystroke before the deck had its text').toBe(false);
		// Whatever the page would save, it saves as it leaves: the stored deck and the next visit still hold the text.
		await page.reload();
		await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('keep me too');
		expect((await storedDecks(page))[`Decks/${ID}.md`]).toBe(await sha(page, text));
	});
}

test('while its text is on the way the deck shows as opening, then on the slide it was left on @crosswidth @webkit-phone @gecko', async ({ profile }) => {
	const page = await profile.newPage();
	await keepInVault(page, SMALL);
	if (isPhone(page)) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await page.getByRole('button', { name: 'Next slide' }).filter({ visible: true }).first().click();
	await expect(page.getByText('Slide 2 / 2')).toHaveCount(1);
	await reopenWithoutCopy(page, 'held');
	await heldOpen(page);
	await expect(page.getByText('Opening your deck…')).toBeVisible();
	await expect(page.getByText('No slides')).toHaveCount(0);
	await expect(page.getByRole('button', { name: /New slide/ }).filter({ visible: true })).toHaveCount(0);
	await release(page);
	await expect(page.locator('[data-deck-wait]')).toHaveCount(0);
	await expect(page.getByText('Slide 2 / 2')).toHaveCount(1);
	// Nothing has changed yet, so there is nothing to undo: no step leads back to an empty deck.
	await expect(page.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).first()).toBeDisabled();
	// And the deck is an ordinary one again: a line typed in Source is saved.
	await page.getByRole('button', { name: 'Markdown source', exact: true }).filter({ visible: true }).first().click();
	const field = page.getByLabel('Deck source');
	await expect(field).toBeVisible();
	await field.click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type('- typed after');
	await expect.poll(async () => (await storedDecks(page))[`Decks/${ID}.md`], { timeout: 30_000 }).toBe(await sha(page, (await deckEditorText(page)) ?? ''));
	expect(await deckEditorText(page)).toContain('- typed after');
	expect(await deckEditorText(page)).toContain('keep me too');
});

test('a deck this browser cannot read says so and is left alone @crosswidth @webkit-phone @gecko', async ({ profile }) => {
	const page = await profile.newPage();
	await keepInVault(page, SMALL);
	await reopenWithoutCopy(page, 'unreadable');
	if (isPhone(page)) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await expect(page.getByText("This deck didn't open")).toBeVisible({ timeout: 60_000 });
	await expect(page.getByText('Opening…')).toHaveCount(0);
	await expect(page.getByText('Not open', { exact: true })).toHaveCount(1);
	expect(await tryTyping(page, 'Markdown source')).toBe(false);
	// Another deck cannot be read either: the pick says so, and the page still answers.
	await deckSwitcher(page).click();
	await page.getByRole('menu').getByRole('menuitem').filter({ hasText: 'Other deck' }).first().click();
	await expectNotice(page, "Couldn't open that deck yet. Try again in a moment.");
	await expect(deckSwitcher(page)).toContainText('Kept deck');
	await page.evaluate(() => sessionStorage.removeItem('no-copy'));
	if (isPhone(page)) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await page.getByRole('button', { name: 'Reload to try again' }).click();
	await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('keep me too');
	expect((await storedDecks(page))[`Decks/${ID}.md`]).toBe(await sha(page, SMALL));
});

test('a version cannot be saved of a deck that has not opened yet @crosswidth @webkit-phone', async ({ profile }) => {
	const page = await profile.newPage();
	await openHeld(page, SMALL);
	await (await openHistory(page)).click();
	await expectNotice(page, 'This deck has not opened yet.');
	await release(page);
	if (isPhone(page)) await closeSheets(page); // the sheet covers the editor
	await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('keep me too');
	expect(await checkpointLabels(page)).toEqual([]);
});

test('while the deck opens, Rename, a setting, Restore and Start live session each say so and change nothing @crosswidth @webkit-phone', async ({ profile }) => {
	const page = await profile.newPage();
	await keepInVault(page, SMALL);
	await (await openHistory(page)).click();
	await expect.poll(() => checkpointLabels(page)).toHaveLength(1);
	await reopenWithoutCopy(page, 'held');
	await expect(page.locator('[data-deck-wait="loading"]')).toBeVisible({ timeout: 60_000 });
	const refused = async (what: string, act: () => Promise<void>) => {
		const before = await countNotices(page, 'This deck has not opened yet.');
		await act();
		await expect.poll(() => countNotices(page, 'This deck has not opened yet.'), { message: `${what} was not refused` }).toBe(before + 1);
	};
	await refused('Rename', async () => {
		await deckSwitcher(page).click();
		await page.getByRole('menuitem', { name: /^Rename/ }).click();
		await page.getByRole('textbox', { name: 'Deck name' }).fill('Other name');
		await page.getByRole('textbox', { name: 'Deck name' }).press('Enter');
	});
	await refused('A setting', async () => {
		if (isPhone(page)) {
			await openDeckSettingsAt(page, page.viewportSize()?.width ?? 0);
			await openSection(page, CHROME.deckTab.chrome);
		} else await openInspectorTab(page, 'chrome');
		await expect(page.getByText(/^All 0 slides|all 0 slides/)).toHaveCount(0);
		await page.getByRole('switch', { name: 'Pagination' }).click();
		if (isPhone(page)) await closeSheets(page);
	});
	await refused('Restore', async () => {
		await openHistory(page);
		await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
		await closeSheets(page);
	});
	await refused('Start live session', async () => {
		await openLive(page);
		await page.locator('#live-start-name').fill('Host');
		await page.getByRole('button', { name: 'Start live session' }).click();
	});
	await release(page);
	if (isPhone(page)) await closeSheets(page); // the sheet covers the editor
	await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('keep me too');
	await expect(deckSwitcher(page)).toContainText('Kept deck');
	expect(await checkpointLabels(page)).toHaveLength(1);
	expect((await storedDecks(page))[`Decks/${ID}.md`]).toBe(await sha(page, SMALL));
});

test('an editor picked while the deck opens does not take the keyboard from the chat', async ({ profile }) => {
	const page = await profile.newPage();
	await openHeld(page, SMALL);
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).click();
	await openChat(page);
	const chat = page.getByRole('textbox', { name: 'Message Mastro' });
	await chat.click();
	await page.keyboard.type('hel');
	await release(page);
	await expect(page.locator('#studio-pane-editor [contenteditable="true"]')).toContainText('keep me');
	await page.keyboard.type('lo');
	await expect(chat).toBeFocused();
	expect((await storedDecks(page))[`Decks/${ID}.md`]).toBe(await sha(page, SMALL));
});

test('an editor picked from the command palette while the deck opens takes the keyboard', async ({ profile }) => {
	const page = await profile.newPage();
	await openHeld(page, SMALL);
	// The palette hands the focus back to the chat as it closes; the pick came after, so the editor still gets it.
	await openChat(page);
	const chat = page.getByRole('textbox', { name: 'Message Mastro' });
	await chat.click();
	await page.keyboard.press('ControlOrMeta+k');
	await page.getByRole('option', { name: 'Write in Compose', exact: true }).click();
	await expect(page.getByRole('option')).toHaveCount(0);
	await release(page);
	await expect(page.locator('#studio-pane-editor .ProseMirror')).toBeFocused();
});

test('Apply on a chat card while the deck opens says so and changes nothing, then works once it is open @crosswidth @webkit-phone @gecko', async ({ profile }) => {
	const page = await profile.newPage();
	await connectMockModel(page);
	const edits = [{ action: 'replace', slide: 2, body: '## Second slide\n\n- changed by the chat' }, { action: 'insert', slide: 0, body: '## Added by the chat\n\n- new' }];
	await routeMockModel(page, (_messages, n) => (n === 1 ? toolCall('edit_slides', { edits, summary: 'Two changes.' }) : say('Two changes.')));
	await keepInVault(page, SMALL);
	await openChat(page);
	await page.getByRole('textbox', { name: 'Message Mastro' }).fill('change slide 2 and add one');
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	const card = page.locator('[data-proposal-card]');
	const applyAll = card.getByRole('button', { name: 'Apply all' });
	await expect(applyAll).toBeVisible({ timeout: 30_000 });
	await reopenWithoutCopy(page, 'held');
	await heldOpen(page);
	await openChat(page);
	// A slide for the start needs none of the deck's text to land, so its Apply is offered while the deck has none.
	await card.getByRole('button', { name: /^Apply/ }).last().click();
	await expectNotice(page, 'This deck has not opened yet.');
	await release(page);
	await expect(page.locator('[data-deck-wait]')).toHaveCount(0);
	expect((await storedDecks(page))[`Decks/${ID}.md`]).toBe(await sha(page, SMALL));
	// Once the deck is here, both changes are offered again and land in its text.
	await applyAll.click();
	await expect(card.getByRole('button', { name: /^Undo/ }).first()).toBeVisible();
	const want = await sha(page, SMALL);
	await expect.poll(async () => (await storedDecks(page))[`Decks/${ID}.md`], { timeout: 30_000 }).not.toBe(want);
	await page.reload();
	await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('Added by the chat');
	const text = await deckEditorText(page);
	expect(text).toContain('changed by the chat');
	expect(text).toContain('- keep me\n');
});

test('Export as PDF asked for while the deck opens leaves the next Share on its menu @crosswidth @webkit-phone', async ({ profile }) => {
	const page = await profile.newPage();
	await openHeld(page, SMALL);
	await page.keyboard.press('ControlOrMeta+k');
	await page.getByRole('option', { name: 'Export as PDF…', exact: true }).click();
	await expectNotice(page, 'This deck has not opened yet.');
	await release(page);
	await expect(page.locator('[data-deck-wait]')).toHaveCount(0);
	await page.getByRole('button', { name: 'Share', exact: true }).filter({ visible: true }).first().click();
	// Clicked, not only seen: the sheet draws the same menu while it loads, and then moves to the step it was asked for.
	await page.getByRole('dialog').getByRole('button', { name: SHARE_EXPORTS.markdown.row }).click({ trial: true });
});

// On a phone the tap must land the focus in Compose's own line, or no keyboard rises (new-deck-ready.spec.ts).
for (const how of ['held', 'unreadable'] as const) {
	test(`@webkit-phone New deck tapped while a deck is ${how === 'held' ? 'opening' : 'not readable'} is ready to type into`, async ({ profile }) => {
		const page = await profile.newPage();
		await keepInVault(page, SMALL);
		await page.evaluate(() => localStorage.setItem('feybon-studio-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}'), editMode: 'compose' })));
		let compose = '';
		page.on('request', (r) => {
			if (/\/ComposeView\.[^/]*\.js$/.test(r.url())) compose = r.url();
		});
		await reopenWithoutCopy(page, how);
		await expect(page.locator(`[data-deck-wait="${how === 'held' ? 'loading' : 'failed'}"]`)).toHaveCount(1, { timeout: 60_000 });
		// Compose's code is here before the tap: importing it again settles once it has run.
		await expect.poll(() => compose, { message: "Compose's code was never asked for", timeout: 30_000 }).not.toBe('');
		await page.evaluate(async (url) => void (await import(url)), compose);
		await tapNewDeck(page);
		await page.keyboard.type('typed at once');
		await expect.poll(() => deckEditorText(page)).toContain('typed at once');
		if (how === 'unreadable') return;
		await release(page);
		await expect.poll(async () => (await storedDecks(page))[`Decks/${ID}.md`], { timeout: 30_000 }).toBe(await sha(page, SMALL));
		expect(await deckEditorText(page)).toContain('typed at once');
	});
}
