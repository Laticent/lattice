import { createHash } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { deckEditorText } from './studio-fixture';
import { activeId, appendLine, edit, newDeck, openVaultStudio, storedDecks, switchDeck, test } from './vault-profile';

// TYPED TEXT STAYS WHEN OTHER TEXT ARRIVES, in Source (editor-typed-text.ts). Two tabs on one deck: what the second saves
// reaches the first while its author is in the middle of a word. Two moments could cost them that word, and each test makes
// its moment happen rather than waiting for a busy phone to meet it.

test.describe.configure({ timeout: 180_000 });

/** The deck editor's CodeMirror view, through the handle its content node carries. */
const VIEW = `(() => { const e = document.querySelector('[aria-label="Deck source"]'); return e.cmTile?.root?.view ?? e.cmView?.rootView?.view; })()`;

/** Two tabs on one saved deck, the caret of the first at the end of its last line. */
async function twoTabs(newPage: () => Promise<Page>): Promise<[Page, Page]> {
	const a = await newPage();
	await openVaultStudio(a);
	await appendLine(a, '\n\nMine: ');
	const b = await newPage();
	await openVaultStudio(b);
	await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain('Mine: ');
	await a.bringToFront();
	await a.evaluate(`(() => { const v = ${VIEW}; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.length } }); })()`);
	return [a, b];
}

/** One step of a composed word, as iOS makes it: the browser puts the text in the page and says so. */
const COMPOSE = `(data, was) => {
	const content = ${VIEW}.contentDOM;
	if (!was) content.dispatchEvent(new CompositionEvent('compositionstart', { data: '', bubbles: true }));
	content.dispatchEvent(new CompositionEvent('compositionupdate', { data, bubbles: true }));
	const words = document.createTreeWalker(content.lastElementChild, NodeFilter.SHOW_TEXT); // inside a lint mark too
	const text = words.lastChild();
	text.data = text.data.slice(0, text.data.length - was.length) + data;
	getSelection().collapse(text, text.data.length);
	content.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data, bubbles: true }));
}`;

// The end-to-end build calls `__feybonLanded` when the Studio has the other tab's text and its editor does not show it yet.
// That text is drawn in the same turn, so `act` runs just after it is drawn. With `undrawn` it runs before: the assistant's
// write or a settings row is drawn a moment later, and a letter can fall in between.
const whenItArrives = (page: Page, act: string, undrawn = false) =>
	page.evaluate(`window.__feybonLanded = () => {
		window.__feybonLanded = undefined;
		const typed = () => {
			window.__typed = true;
			${act};
		};
		${undrawn ? 'typed()' : 'queueMicrotask(typed)'};
	}`);

/** Both tabs end with both texts. */
async function bothHold(a: Page, b: Page, mine: string) {
	await edit(b, { before: 'Mine: ', insert: 'Theirs.\n\n' });
	await expect.poll(() => a.evaluate('window.__typed'), { message: 'typed as the Studio took the other text in', timeout: 30_000 }).toBe(true);
	for (const tab of [a, b]) {
		await expect.poll(async () => ((await deckEditorText(tab)) ?? '').split('\n').slice(-3), { timeout: 30_000 }).toEqual(['Theirs.', '', `Mine: ${mine}`]);
	}
}

/** Two tabs, a word being composed in the first. The second has it too: two saves that cross are merged by line, and a blank line can change places. */
async function composing(newPage: Parameters<typeof twoTabs>[0]) {
	const [a, b] = await twoTabs(newPage);
	await a.evaluate(`(${COMPOSE})('にほん', '')`);
	await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain('Mine: にほん');
	return [a, b] as const;
}

test('a letter typed while the other tab\'s text is on its way to the editor keeps both @webkit-phone @gecko', async ({ profile }) => {
	const [a, b] = await twoTabs(() => profile.newPage());
	await whenItArrives(a, `const v = ${VIEW}; v.dispatch({ ...v.state.replaceSelection('x'), userEvent: 'input.type' })`);
	await bothHold(a, b, 'x');
	// Undo takes back this tab's letter and leaves the other tab's line.
	await a.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).first().click();
	await expect.poll(async () => ((await deckEditorText(a)) ?? '').split('\n').slice(-3)).toEqual(['Theirs.', '', 'Mine: ']);
});

test('a composed word keeps the step that comes as the other text lands @webkit-phone @gecko', async ({ profile }) => {
	const [a, b] = await composing(() => profile.newPage());
	await whenItArrives(a, `(${COMPOSE})('日本', 'にほん')`);
	await bothHold(a, b, '日本');
});

// The same step, made before the other tab's text lands: the editor has put it off to the next frame, and that frame does not come.
test('a composed word keeps a step still put off when the other text lands @webkit-phone @gecko', async ({ profile }, info) => {
	const [a, b] = await composing(() => profile.newPage());
	const putOff = await a.evaluate(`(async () => {
		const frame = window.requestAnimationFrame;
		window.requestAnimationFrame = () => 1e9;
		(${COMPOSE})('日本', 'にほん');
		await null;
		window.requestAnimationFrame = frame;
		return ${VIEW}.observer.delayedFlush === 1e9;
	})()`);
	expect(putOff, 'WebKit on a phone puts it off').toBe(info.project.name === 'webkit-phone');
	await whenItArrives(a, '');
	await bothHold(a, b, '日本');
});

// Where both changed the same words, the typing stays and Undo brings the other tab's text back. Without the fix no Undo reached it.
test("typed inside the words the other tab just replaced, the typing stays and Undo brings theirs back @webkit-phone @gecko", async ({ profile }) => {
	const [a, b] = await twoTabs(() => profile.newPage());
	const last = async () => ((await deckEditorText(a)) ?? '').split('\n').at(-1);
	await a.evaluate(`(() => { const v = ${VIEW}; v.dispatch({ selection: { anchor: v.state.doc.length - 4 } }); })()`);
	await whenItArrives(a, `const v = ${VIEW}; v.dispatch({ ...v.state.replaceSelection('x'), userEvent: 'input.type' })`, true);
	await edit(b, { replace: 'Mine: ', with: 'Theirs, whole.' });
	await expect.poll(() => a.evaluate('window.__typed'), { timeout: 30_000 }).toBe(true);
	await expect.poll(last).toBe('Mixne: ');
	await a.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).first().click();
	await expect.poll(last).toBe('Theirs, whole.');
});

// They were typed on the deck that was open before. Taken, even the second alone put that whole deck's text in the one just opened.
test('letters typed as another deck opens leave that deck as it was @webkit-phone @gecko', async ({ profile }) => {
	const a = await profile.newPage();
	await openVaultStudio(a);
	const text = '# Harvest\n\n- its own line';
	const first = await newDeck(a, 'Harvest', '- its own line');
	await newDeck(a, 'Orchard', '- another line');
	await a.evaluate(`window.__feybonLanded = () => {
		window.__feybonLanded = undefined;
		window.__typed = true;
		const v = ${VIEW};
		for (const letter of 'xy') v.dispatch({ ...v.state.replaceSelection(letter), userEvent: 'input.type' });
	}`);
	await switchDeck(a, 'Harvest');
	await expect.poll(() => a.evaluate('window.__typed')).toBe(true);
	await expect.poll(() => activeId(a)).toBe(first);
	await expect.poll(() => deckEditorText(a)).toBe(text);
	// What is stored under it, after one more line, is that deck and no other.
	await appendLine(a, '\nafter');
	const whole = createHash('sha256').update(`${text}\nafter`).digest('hex');
	await expect.poll(async () => Object.values(await storedDecks(a))).toContain(whole);
});
