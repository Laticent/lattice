import { type BrowserContext, expect, type Locator, type Page } from '@playwright/test';
import { addPhoto, openLibraryImages } from './library-fixture';
import { CHROME, deckSwitcher, expectNotice, isPhone, livePreview, railButtons, setEditorContent } from './studio-fixture';
import { activeId, deckEditorText, newDeck, openVaultStudio, saved, showEditor, test } from './vault-profile';

// EVERY VIEW IS LIVE (#4264). Once a view is open in tab A, an edit made in tab B shows in it, with no reload and no
// blur in tab A. Each surface is opened in tab A FIRST, then tab B edits, then the open surface must show the edit: a
// view that only reads the deck when it opens would pass a check made after opening it, so that order is the test.
// The surfaces: Compose, Source, preview, slide rail, Present, Version history, the deck list and Library details.
//
// Compose is the one that used to hold back: while its editor had focus it parked another tab's edit until a blur
// (D2), which never came in a tab the person had left (the owner's iPhone, #4257). Tab A is a person AT the tab, with
// the caret in Compose: Playwright shows every page as visible and focused, and tab A says so too (the stub at the
// boundary), so the old hold-back would hold here. Tab A's caret must stay where the person left it, and its editor
// must keep its focus throughout.
//
// The shipped store: decks in the storage vault, each test in its own persistent profile (vault-profile.ts). Every
// wait is on a signal (#32). `webkit-phone` is Linux WebKit at an iPhone's size, NOT iOS: iOS Safari stays UNVERIFIED.

test.describe.configure({ timeout: 240_000 });

/** A line no deck holds by chance, unique to the run. */
const said = (what: string) => `Live ${what} from tab B: ${test.info().project.name} ${test.info().repeatEachIndex}.`;

/** The text of `el` and of every same-origin frame inside it: a slide paints in an iframe. */
const textIn = (el: Locator) =>
	el.evaluate((root) => {
		let out = (root as HTMLElement).innerText ?? '';
		for (const f of root.querySelectorAll('iframe')) {
			try {
				out += `\n${f.contentDocument?.body?.innerText ?? ''}`;
			} catch {
				// A cross-origin frame: not a slide.
			}
		}
		return out;
	});

/** One edit tab B makes in its Source editor. */
type Edit = { append: string } | { before: string; insert: string } | { replace: string; with: string } | { order: number[]; replace?: string; with?: string };

/**
 * TAB B EDITS AS ONE TRANSACTION against the text its editor holds AT THAT MOMENT, as typing does. Never a whole-document
 * replace built from an earlier read: tab A's words that reached tab B between the read and the write would be deleted
 * by it, as a person pasting an old copy over the deck deletes them (traced on #4300: tab A's composed に went that way).
 * Not typed keys either: the Source editor carries a list's indent onto the next line, so a typed `---` is not a slide
 * break. `order` reorders the slides (indices into the current `---` split).
 */
async function edit(page: Page, change: Edit): Promise<void> {
	await showEditor(page);
	await page.evaluate((c) => {
		// The editor's view, through the DOM handle CodeMirror leaves on its element (as studio-fixture.ts reaches it).
		// biome-ignore lint/suspicious/noExplicitAny: CodeMirror's DOM handle is untyped.
		const el: any = document.querySelector('[aria-label="Deck source"]');
		const root = el.cmTile ? el.cmTile.root : el.cmView.rootView;
		const view = root.view;
		const doc: string = view.state.doc.toString();
		const at = (needle: string) => {
			const i = doc.indexOf(needle);
			if (i < 0) throw new Error(`tab B's text has no ${JSON.stringify(needle)}`);
			return i;
		};
		let changes: { from: number; to?: number; insert: string };
		if ('append' in c) changes = { from: doc.length, insert: c.append };
		else if ('before' in c) changes = { from: at(c.before), insert: c.insert };
		else if (!('order' in c)) changes = { from: at(c.replace), to: at(c.replace) + c.replace.length, insert: c.with };
		else {
			const slides = doc.split('\n\n---\n\n');
			const next = c.order.map((i) => slides[i]).join('\n\n---\n\n');
			changes = { from: 0, to: doc.length, insert: c.replace ? next.replace(c.replace, c.with ?? '') : next };
		}
		view.dispatch({ changes, userEvent: 'input.type' });
	}, change);
}
/** Tab B adds `text` at the end of the deck. */
const write = (page: Page, text: string) => edit(page, { append: text });

/** Tab A is a person at the tab: visible, with the window focused, whatever the runner's own focus says. */
async function personAt(page: Page): Promise<void> {
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
		document.hasFocus = () => true;
		(window as unknown as { __notReloaded: boolean }).__notReloaded = true;
	});
}

/** Show the Compose pane, with its editor shown on a phone. */
async function showCompose(page: Page): Promise<void> {
	const compose = page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first();
	if (!(await compose.isVisible())) await showEditor(page);
	await compose.click();
	await expect(page.locator('.cs-host .ProseMirror')).toBeVisible();
}

/** The phone shows one pane at a time: show the preview (the slide and its rail). */
async function showPreview(page: Page): Promise<void> {
	if (isPhone(page)) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
}

/** Open the Version history panel, from the header or, on a phone, from its menu. */
async function openHistory(page: Page): Promise<Locator> {
	const direct = page.getByRole('button', { name: CHROME.versionHistory, exact: true }).filter({ visible: true });
	if (await direct.count()) await direct.first().click();
	else {
		await page.getByRole('button', { name: CHROME.moreControls, exact: true }).filter({ visible: true }).first().click();
		await page.getByRole('dialog', { name: CHROME.moreControls }).getByRole('button', { name: /^Version history/ }).click();
	}
	const save = page.getByRole('button', { name: 'Save a version' });
	await expect(save).toBeVisible();
	return save;
}

/** Close every open sheet and dialog (on a phone, History opens over the Menu sheet), each Escape waiting for its
 *  sheet to go. */
async function closeSheets(page: Page): Promise<void> {
	const open = page.getByRole('dialog').filter({ visible: true });
	for (let i = 0; i < 4 && (await open.count()); i++) {
		const n = await open.count();
		await page.keyboard.press('Escape');
		// WebKit's phone Menu sheet can keep Escape from reaching it: then a tap on the dimmed page above it closes it.
		const gone = await expect(open).toHaveCount(n - 1, { timeout: 3000 }).then(() => true, () => false);
		if (!gone) await (isPhone(page) ? page.touchscreen.tap(8, 8) : page.mouse.click(8, 8));
		await expect(open).toHaveCount(n - 1);
	}
	await expect(open).toHaveCount(0);
}

/** Tab A makes a deck titled `title` (its text set to `deck` in one edit when given, since a typed `---` would be indented
 *  as a list line), and tab B opens the same deck. */
async function twoTabs(profile: BrowserContext, title: string, deck?: string): Promise<{ a: Page; b: Page }> {
	const a = await profile.newPage();
	await openVaultStudio(a);
	const id = await newDeck(a, title);
	await setEditorContent(a, deck ?? `# ${title}\n\n- the first line\n\n---\n\n## Where A writes\n\n- the caret line\n`);
	await saved(a);
	const b = await profile.newPage();
	await openVaultStudio(b);
	expect(await activeId(b)).toBe(id);
	return { a, b };
}

/** A person at tab A, typing in Compose, with the caret at the end of "the caret line". */
async function caretAtLineEnd(a: Page): Promise<void> {
	await personAt(a);
	await showCompose(a);
	await a.locator('.cs-host .ProseMirror').getByText('the caret line').click();
	await a.keyboard.press('End');
}

/** THE EDITOR'S OWN CARET, from Compose's probe (`__latticeComposeProbe`): the slide, its line's text and the offset in it,
 *  as the editor's state holds them. The page's selection can trail the state while a change is drawn; this cannot. */
type EditorCaret = { slide: number; line: string; offset: number };
const editorCaret = (page: Page) => page.evaluate(() => (window as unknown as { __latticeComposeProbe: () => { selection: EditorCaret | null } }).__latticeComposeProbe().selection);
/** The text of the last outside change tab A's Compose applied: the named signal that ITS change is in the editor. */
const lastApplied = (page: Page) => page.evaluate(() => (window as unknown as { __latticeComposeProbe: () => { lastOutside: string } }).__latticeComposeProbe().lastOutside);
/** Wait for the signal: tab A's Compose has applied the outside change `isIt` recognizes (tab B's, not a straggler). */
async function landed(a: Page, isIt: (text: string) => boolean): Promise<void> {
	await expect
		.poll(async () => isIt(await lastApplied(a)), { timeout: 30_000, message: `tab A’s Compose never applied tab B’s change; its last: ${JSON.stringify((await lastApplied(a)).slice(0, 160))}` })
		.toBe(true);
}
/** Whether tab A's editor still has the focus. */
const focused = (page: Page) => page.evaluate(() => {
	const pm = document.querySelector('.cs-host .ProseMirror');
	return !!pm && !!document.activeElement && pm.contains(document.activeElement);
});

/** Where tab A's caret is on the page (before any outside change: the person's own click and keys): the editor has the
 *  focus, and the text just before the caret in its line. */
const caretIn = (page: Page) =>
	page.evaluate(() => {
		const sel = window.getSelection();
		const node = sel?.focusNode;
		const pm = document.querySelector('.cs-host .ProseMirror');
		return {
			focused: !!pm && !!document.activeElement && pm.contains(document.activeElement),
			before: node?.nodeType === Node.TEXT_NODE ? (node.textContent ?? '').slice(0, sel?.focusOffset ?? 0) : null,
		};
	});

for (const tag of ['@gecko', '@webkit-phone']) {
	test(`every view in tab A shows what tab B wrote, with no reload or blur ${tag}`, async ({ profile }) => {
		const { a, b } = await twoTabs(profile, 'Live in every view');

		// 1. COMPOSE, focused, caret at the end of "the caret line". Tab B's line lands at once and the caret stays.
		await caretAtLineEnd(a);
		await a.evaluate(() => {
			const w = window as unknown as { __blurs: number };
			w.__blurs = 0;
			document.querySelector('.cs-host .ProseMirror')?.addEventListener('blur', () => w.__blurs++);
		});
		expect(await caretIn(a)).toEqual({ focused: true, before: 'the caret line' });
		const toCompose = said('Compose');
		await write(b, `\n- ${toCompose}`);
		await saved(b);
		await landed(a, (t) => t.includes(toCompose));
		await expect(a.locator('.cs-host'), 'Compose held back the other tab’s edit').toContainText(toCompose);
		expect(await editorCaret(a), 'the caret moved').toMatchObject({ line: 'the caret line', offset: 'the caret line'.length });
		expect(await focused(a), 'the editor lost its focus').toBe(true);
		expect(await a.evaluate(() => (window as unknown as { __blurs: number }).__blurs), 'Compose was blurred').toBe(0);
		await a.screenshot({ path: test.info().outputPath('tab-a-compose.png') });

		// 1b. A LINE ADDED ABOVE THE CARET, IN THE SAME SLIDE, while tab A types: tab A's next words land where the person
		// meant, after "the caret line", and neither tab's words are lost. (The list may be loose by now: a blank line apart.)
		const above = said('above the caret');
		await showEditor(b);
		await edit(b, { before: '- the caret line', insert: `- ${above}\n` });
		await saved(b);
		await landed(a, (t) => t.includes(above));
		expect(await editorCaret(a), 'a line added above moved the caret').toMatchObject({ line: 'the caret line', offset: 'the caret line'.length });
		// Typed at once, with no wait for the page to settle: the words must land where the editor's caret is.
		await a.keyboard.type(' and more');
		await expect(a.locator('.cs-host'), 'tab B’s line above').toContainText(above);
		await expect(a.locator('.cs-host .ProseMirror')).toContainText('the caret line and more');
		await expect.poll(() => deckEditorText(b), { timeout: 30_000, message: 'tab A’s words did not reach tab B where they were typed' }).toMatch(new RegExp(`- ${above.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\n\n?- the caret line and more\n`));
		expect(await deckEditorText(b)).toContain(toCompose);

		// 2. SOURCE.
		await showEditor(a);
		const toSource = said('Source');
		await write(b, `\n- ${toSource}`);
		await expect.poll(() => deckEditorText(a), { timeout: 30_000 }).toContain(toSource);

		// 3. PREVIEW: tab A's preview is on the slide B writes to (the last).
		await showPreview(a);
		const toPreview = said('preview');
		await write(b, `\n- ${toPreview}`);
		// The main slide's own frame, not the rail's thumbnails beside it.
		await expect(livePreview(a).locator('.lattice').first()).toBeVisible();
		await expect(livePreview(a).locator('body')).toContainText(toPreview, { timeout: 30_000 });

		// 4. SLIDE RAIL: tab B adds a slide.
		const rail = await railButtons(a).count();
		expect(rail, 'the rail is on screen').toBeGreaterThan(0);
		await write(b, `\n\n---\n\n## ${said('rail')}`);
		await expect(railButtons(a)).toHaveCount(rail + 1, { timeout: 30_000 });

		// 5. PRESENT, on the last slide: tab B writes on it.
		await a.getByRole('button', { name: 'Present', exact: true }).filter({ visible: true }).first().click();
		const present = a.getByRole('dialog', { name: 'Present' });
		await expect(present).toBeVisible();
		await a.keyboard.press('End');
		await expect.poll(() => textIn(present), { timeout: 30_000 }).toContain(said('rail'));
		const toPresent = said('Present');
		await write(b, `\n\n- ${toPresent}`);
		await expect.poll(() => textIn(present), { timeout: 30_000 }).toContain(toPresent);
		await a.keyboard.press('Escape');
		await expect(present).toBeHidden();

		// 6. VERSION HISTORY: tab B saves a version.
		await openHistory(a);
		const versions = a.getByText('Saved version', { exact: true });
		// The list has loaded (a new deck has no versions yet), so the count is not read early.
		await expect(a.getByText('No saved versions yet')).toBeVisible();
		const had = await versions.count();
		expect(had).toBe(0);
		// A save of the text the newest version already holds is skipped on purpose: tab B writes first.
		await write(b, `\n\n- ${said('version')}`);
		await openHistory(b);
		await b.getByRole('button', { name: 'Save a version' }).click();
		await expectNotice(b, 'Version saved');
		await closeSheets(b);
		await expect(versions).toHaveCount(had + 1, { timeout: 30_000 });
		await closeSheets(a);

		// 7. LIBRARY DETAILS: tab A has a photo's details open; tab B describes it.
		await openLibraryImages(a);
		await addPhoto(a, 'live-photo');
		const card = (p: Page) => p.locator('[data-media-card="live-photo"]').getByRole('button', { name: 'Details for live-photo' });
		await card(a).click();
		const detailsA = a.getByRole('dialog').filter({ has: a.getByLabel('Description', { exact: true }) });
		await expect(detailsA.getByLabel('Description', { exact: true })).toHaveValue('');
		await openLibraryImages(b);
		await card(b).click();
		const detailsB = b.getByRole('dialog').filter({ has: b.getByLabel('Description', { exact: true }) });
		const described = said('description');
		await detailsB.getByLabel('Description', { exact: true }).fill(described);
		await detailsB.getByRole('button', { name: 'Save' }).click();
		await expect(detailsB).toBeHidden();
		await expect(detailsA.getByLabel('Description', { exact: true })).toHaveValue(described, { timeout: 30_000 });
		await closeSheets(a);
		await closeSheets(b);

		// 8. THE DECK LIST, open in tab A: tab B makes a deck.
		await deckSwitcher(a).click();
		const listed = a.getByRole('menu').getByRole('menuitem').filter({ hasText: 'Made in tab B' });
		await expect(listed).toHaveCount(0);
		await newDeck(b, 'Made in tab B');
		await expect(listed).toHaveCount(1, { timeout: 30_000 });

		// No reload in tab A, start to end.
		expect(await a.evaluate(() => (window as unknown as { __notReloaded?: boolean }).__notReloaded), 'tab A reloaded').toBe(true);
	});
}

// AN IME COMPOSITION HOLDS ANOTHER TAB'S EDIT, THEN MERGES IT (#4264). Tab A composes with an input method (Japanese) in
// Compose while tab B writes a line above it, in the same slide. Compose cannot rebuild under an open composition, so it holds tab B's
// line; when the composition commits, tab A's composed text is merged onto it, and both tabs end with both. Then ⌘Z in tab A
// takes back tab A's own text, never tab B's line. Chromium only: the composition is driven through the Chrome DevTools
// Protocol (`Input.imeSetComposition`), which WebKit and Gecko do not offer.
test('an IME composition in tab A keeps tab B’s line, and tab A’s undo takes back only its own text @gecko', async ({ profile, browserName }) => {
	test.skip(browserName !== 'chromium', 'IME composition is driven through the Chrome DevTools Protocol');
	const { a, b } = await twoTabs(profile, 'IME across tabs');
	await caretAtLineEnd(a);
	// The preview follows the caret to its slide before the composition opens: it is the witness of the hold below.
	await expect(livePreview(a).locator('body')).toContainText('Where A writes', { timeout: 30_000 });
	const ime = await a.context().newCDPSession(a);
	await ime.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
	await expect(a.locator('.cs-host .ProseMirror'), 'the composition is on the page').toContainText('the caret lineに');

	// Tab B writes a line above the composition, in the same slide, while it is open.
	const fromB = said('during the composition');
	await showEditor(b);
	await edit(b, { before: '- the caret line', insert: `- ${fromB}\n` });
	await saved(b);
	// Tab A's preview has the line (it reads the deck text) while Compose holds it for the composition.
	await expect(livePreview(a).locator('body')).toContainText(fromB, { timeout: 30_000 });
	await expect(a.locator('.cs-host .ProseMirror'), 'Compose holds it while the composition is open').not.toContainText(fromB);

	await ime.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
	await ime.send('Input.insertText', { text: 'にほん' });
	const pm = a.locator('.cs-host .ProseMirror');
	await expect(pm, 'tab A keeps its composed text').toContainText('the caret lineにほん', { timeout: 30_000 });
	await expect(pm, 'tab A shows tab B’s line once the composition ends').toContainText(fromB, { timeout: 30_000 });
	await expect.poll(() => deckEditorText(b), { timeout: 30_000, message: 'tab B lost its line, or never got tab A’s text' }).toMatch(/the caret lineにほん/);
	expect(await deckEditorText(b)).toContain(fromB);

	// ⌘Z in tab A: its own composed text goes, tab B's line stays, in both tabs.
	await a.keyboard.press('Control+z');
	await expect(pm, 'the undo took back tab A’s own text').not.toContainText('にほん', { timeout: 30_000 });
	await expect(pm, 'the undo took tab B’s line').toContainText(fromB);
	await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).not.toContain('にほん');
	expect(await deckEditorText(b), 'tab A’s undo reverted tab B’s edit').toContain(fromB);
});

// A SLIDE ANOTHER TAB MOVES KEEPS TAB A'S CARET AND FOLDS (#4264). Tab A types in slide 3 with slide 2 folded. Tab B moves
// slide 3 above slide 2: tab A's caret stays in its own slide, at the same place in its line, with the editor still focused,
// and the fold stays on the slide it was on. Then tab B moves that slide to the top and rewrites its heading in one save, so
// no slide has its old text: the caret follows the slide the hub follows. Tab A's next words land in its own slide.
for (const tag of ['@gecko', '@webkit-phone']) {
	test(`a slide another tab moves keeps tab A's caret, and a fold stays on its slide ${tag}`, async ({ profile }) => {
		const { a, b } = await twoTabs(profile, 'Moves across tabs', '# Moves across tabs\n\n- the first line\n\n---\n\n## Folded\n\n- folded body\n\n---\n\n## Moving\n\n- where A is typing\n');

		await personAt(a);
		await showCompose(a);
		const slides = a.locator('.cs-host .cs-slide');
		await slides.nth(1).getByRole('button', { name: 'Collapse slide' }).click();
		await expect(slides.nth(1)).toHaveClass(/cs-collapsed/);
		await a.locator('.cs-host .ProseMirror').getByText('where A is typing').click();
		await a.keyboard.press('End');
		for (let i = 0; i < 'typing'.length; i++) await a.keyboard.press('ArrowLeft');
		/** The slide tab A's caret is in, and the text before the caret in its line. */
		const where = () =>
			a.evaluate(() => {
				const sel = window.getSelection();
				const node = sel?.focusNode;
				const el = node instanceof Element ? node : node?.parentElement;
				const pm = document.querySelector('.cs-host .ProseMirror');
				return {
					focused: !!pm && !!document.activeElement && pm.contains(document.activeElement),
					slide: (el?.closest('.cs-slide')?.textContent ?? '').includes('where A is typing') ? 'own' : 'other',
					before: node?.nodeType === Node.TEXT_NODE ? (node.textContent ?? '').slice(0, sel?.focusOffset ?? 0) : null,
				};
			});
		expect(await where()).toEqual({ focused: true, slide: 'own', before: 'where A is ' });

		// Tab B moves slide 3 above slide 2.
		await showEditor(b);
		expect(((await deckEditorText(b)) ?? '').split('\n\n---\n\n')[2]).toContain('## Moving');
		await edit(b, { order: [0, 2, 1] });
		await saved(b);
		await landed(a, (t) => t.indexOf('## Moving') >= 0 && t.indexOf('## Moving') < t.indexOf('## Folded'));
		await expect(slides.nth(1), 'tab A shows the move').toContainText('Moving');
		expect(await editorCaret(a), 'the caret left its slide or moved in its line').toMatchObject({ slide: 1, line: 'where A is typing', offset: 'where A is '.length });
		expect(await focused(a), 'the editor lost its focus').toBe(true);
		await expect(a.locator('.cs-host .cs-slide.cs-collapsed'), 'the fold left its slide').toHaveCount(1);
		await expect(slides.nth(2), 'the fold stays on the slide it was on').toHaveClass(/cs-collapsed/);
		await expect(slides.nth(2)).toContainText('Folded');

		// Tab B moves it to the top and rewrites its heading, in one save: no slide has its old text now.
		await edit(b, { order: [1, 0, 2], replace: '## Moving', with: '## Moving, rewritten in tab B' });
		await saved(b);
		await landed(a, (t) => t.startsWith('## Moving, rewritten in tab B'));
		expect(await editorCaret(a), 'the caret did not follow its rewritten slide').toMatchObject({ slide: 0, line: 'where A is typing', offset: 'where A is '.length });

		// Tab A's next words, typed at once with no wait for the page to settle, land in its own slide, where the person was.
		await a.keyboard.type('still ');
		await expect(slides.first(), 'tab A shows the move and the rewrite').toContainText('rewritten in tab B');
		await expect(slides.first()).toContainText('where A is still typing');
		await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain('## Moving, rewritten in tab B\n\n- where A is still typing');
	});
}
