import { expect, type Page } from '@playwright/test';
import { deckEditorText } from './studio-fixture';
import { appendLine, edit, openVaultStudio, test } from './vault-profile';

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
	const text = [...content.lastElementChild.childNodes].reverse().find((n) => n.nodeType === 3);
	text.data = text.data.slice(0, text.data.length - was.length) + data;
	getSelection().collapse(text, text.data.length);
	content.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data, bubbles: true }));
}`;

// The Studio holds the other tab's text a moment before its editor shows it. The end-to-end build calls `__feybonLanded` then,
// so `act` runs before anything is drawn.
const whenItArrives = (page: Page, act: string) =>
	page.evaluate(`window.__feybonLanded = () => {
		window.__feybonLanded = undefined;
		queueMicrotask(() => {
			window.__typed = true;
			${act};
		});
	}`);

/** Both tabs end with both texts. */
async function bothHold(a: Page, b: Page, mine: string) {
	await edit(b, { before: 'Mine: ', insert: 'Theirs.\n\n' });
	await expect.poll(() => a.evaluate('window.__typed'), { message: 'typed as the Studio took the other text in', timeout: 30_000 }).toBe(true);
	for (const tab of [a, b]) {
		await expect.poll(async () => ((await deckEditorText(tab)) ?? '').split('\n').slice(-3), { timeout: 30_000 }).toEqual(['Theirs.', '', `Mine: ${mine}`]);
	}
}

test('a letter typed while the other tab\'s text is on its way to the editor keeps both @webkit-phone @gecko', async ({ profile }) => {
	const [a, b] = await twoTabs(() => profile.newPage());
	await whenItArrives(a, `const v = ${VIEW}; v.dispatch({ ...v.state.replaceSelection('x'), userEvent: 'input.type' })`);
	await bothHold(a, b, 'x');
	// Undo takes back this tab's letter and leaves the other tab's line.
	await a.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).first().click();
	await expect.poll(async () => ((await deckEditorText(a)) ?? '').split('\n').slice(-3)).toEqual(['Theirs.', '', 'Mine: ']);
});

// On iOS CodeMirror reads a step that makes the word shorter one frame late.
test('a composed word keeps the step the editor had not read yet @webkit-phone @gecko', async ({ profile }) => {
	const [a, b] = await twoTabs(() => profile.newPage());
	await a.evaluate(`(${COMPOSE})('にほん', '')`);
	// In the other tab too: two saves that cross are merged by line, and a blank line can change places.
	await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain('Mine: にほん');
	await whenItArrives(a, `(${COMPOSE})('日本', 'にほん')`);
	await bothHold(a, b, '日本');
});
