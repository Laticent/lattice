import { type BrowserContext, expect, type Page } from '@playwright/test';
import { deckSwitcher, setEditorContent } from './studio-fixture';
import { activeId, deckEditorText, newDeck, openVaultStudio, saved, storedDecks, test, type } from './vault-profile';

// EACH TAB HAS ITS OWN OPEN DECK. `lattice-studio-active` in localStorage is shared by every tab, and the last tab to
// switch decks writes it. The vault used it to decide which deck a tab has open, so after a switch in one tab the other
// tabs on a deck stopped taking each other's edits live, and the next save from a stale editor erased the other tab's
// save. Now the key means only "the deck last used" (a new tab opens it); a tab's own deck is its own, and survives a
// reload of that tab. On the shipped store (the vault), one project per engine.

test.describe.configure({ timeout: 240_000 });

const ENGINES = ['desktop', 'webkit-tablet', 'gecko'];
const TAGS = '@crosswidth @webkit-tablet @gecko';

const sha = (page: Page, text: string) =>
	page.evaluate(async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join(''), text);

/** One line appended in this tab's Source editor, as one transaction on its current text. */
async function append(page: Page, text: string): Promise<void> {
	await page.evaluate((t) => {
		// biome-ignore lint/suspicious/noExplicitAny: CodeMirror's DOM handle is untyped.
		const el: any = document.querySelector('[aria-label="Deck source"]');
		const view = (el.cmTile ? el.cmTile.root : el.cmView.rootView).view;
		view.dispatch({ changes: { from: view.state.doc.length, insert: t }, userEvent: 'input.type' });
	}, text);
}

/** Switch this tab to the deck titled `title` from the deck menu. */
async function switchTo(page: Page, title: string): Promise<void> {
	await deckSwitcher(page).click();
	await page.getByRole('menu').getByRole('menuitem').filter({ hasText: title }).first().click();
	await expect.poll(() => deckEditorText(page)).toContain(`# ${title}`);
}

/** Tab A with two decks, "Deck S" then "Deck O"; A ends on O. Then one more tab per name in `others`, each on O. */
async function tabsOnO(profile: BrowserContext, others: number): Promise<{ a: Page; more: Page[]; s: string; o: string }> {
	// Pin the Full tier. Under heavy load the Studio's speed test drops a tab to Lite mode, which slows its saves and live
	// sync past these waits (seen: all tabs and the vault held both lines, the waits ran out first). This spec is about
	// which deck a tab has open, not about Lite mode.
	await profile.addInitScript(() => {
		try {
			localStorage.setItem('lattice-device-tier-override', 'full');
		} catch {
			// about:blank has no localStorage.
		}
	});
	const a = await profile.newPage();
	await openVaultStudio(a);
	const s = await newDeck(a, 'Deck S');
	await setEditorContent(a, '# Deck S\n\n- the stored deck\n');
	await saved(a);
	const o = await newDeck(a, 'Deck O');
	await setEditorContent(a, '# Deck O\n\n- the open deck\n');
	await saved(a);
	const more: Page[] = [];
	for (let i = 0; i < others; i++) {
		const p = await profile.newPage();
		await openVaultStudio(p);
		expect(await activeId(p)).toBe(o);
		more.push(p);
	}
	return { a, more, s, o };
}

/** Deck `o` in the vault holds exactly what tab `p`'s editor shows NOW, read afresh on every poll: the save signal. */
async function savedIn(p: Page, o: string, message = 'the save lands'): Promise<void> {
	await expect.poll(async () => (await storedDecks(p))[`Decks/${o}.md`] === (await sha(p, (await deckEditorText(p)) ?? '')), { timeout: 30_000, message }).toBe(true);
}

/** Tab `p` appends `line` to deck O and its save lands in the vault. */
async function saveLine(p: Page, o: string, line: string): Promise<void> {
	await append(p, `\n- ${line}\n`);
	await savedIn(p, o);
}

test(`after a deck switch in another tab, an edit to this tab's deck shows live and the next save keeps it ${TAGS}`, async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	const {
		a,
		more: [b, c],
		s,
		o,
	} = await tabsOnO(profile, 2);
	await switchTo(c, 'Deck S');
	await expect.poll(() => activeId(a), { message: 'the shared key names the deck tab C switched to' }).toBe(s);

	await saveLine(b, o, 'saved in tab B');
	await expect.poll(() => deckEditorText(a), { timeout: 20_000, message: "tab A shows tab B's line live" }).toContain('saved in tab B');
	await type(a, '\n- typed in tab A next');
	// The signal that A's last keystroke is saved: deck O in the vault holds A's whole text. Only then is B asked to show
	// it (A saves as it types, so before this B can hold a save from mid-word).
	await expect.poll(() => deckEditorText(a)).toContain('typed in tab A next');
	// A saves as it types and B merges each save, so B shows the whole line only once A's last keystroke is saved and
	// heard. The vault index's hash (savedIn) can lag that under heavy load on WebKit, in this arm and with no deck
	// switch alike (all tabs and the vault already held both lines), so B's own editor is the signal, with room for load.
	await expect.poll(() => deckEditorText(b), { timeout: 60_000, message: "tab B shows tab A's line live" }).toContain('typed in tab A next');
	// What deck O holds: a fresh tab opens it from the vault, once tab A's save has landed.
	const d = await profile.newPage();
	await openVaultStudio(d);
	await switchTo(d, 'Deck O');
	await expect.poll(async () => (await deckEditorText(d)) ?? '', { timeout: 30_000 }).toContain('typed in tab A next');
	expect(await deckEditorText(d), "tab B's saved line is still in deck O").toContain('saved in tab B');
});

test(`control: with no deck switch, an edit from another tab shows live ${TAGS}`, async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	const {
		a,
		more: [b],
		o,
	} = await tabsOnO(profile, 1);
	await saveLine(b, o, 'saved in tab B');
	await expect.poll(() => deckEditorText(a), { timeout: 20_000 }).toContain('saved in tab B');
});

test(`a deck switch in tab B: tab A keeps typing in its own deck, and nothing lands in B ${TAGS}`, async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	const {
		a,
		more: [b],
		s,
		o,
	} = await tabsOnO(profile, 1);
	await switchTo(b, 'Deck S');
	const sBefore = (await storedDecks(a))[`Decks/${s}.md`];
	const bBefore = await deckEditorText(b);
	await type(a, '\n- typed in tab A after B switched');
	await expect.poll(() => deckEditorText(a)).toContain('typed in tab A after B switched');
	await savedIn(a, o);
	expect((await storedDecks(a))[`Decks/${s}.md`], "deck S is untouched").toBe(sBefore);
	expect(await deckEditorText(b), "tab B's editor is untouched").toBe(bBefore);
});

test(`a new tab opens the deck last used in any tab ${TAGS}`, async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	const {
		more: [b],
	} = await tabsOnO(profile, 1);
	await switchTo(b, 'Deck S');
	const n = await profile.newPage();
	await openVaultStudio(n);
	await expect.poll(() => deckEditorText(n)).toContain('# Deck S');
});

test(`reloading a tab keeps its own deck after another tab switched ${TAGS}`, async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	const {
		a,
		more: [b],
	} = await tabsOnO(profile, 1);
	await switchTo(b, 'Deck S');
	await a.reload();
	// The pre-paint shell agrees with the app: studio.astro's title seed, written before any script loads, names A's deck.
	expect(await a.evaluate(() => document.documentElement.getAttribute('data-ssr-title')), 'the shell titles A’s own deck').toBe('Deck O');
	await expect.poll(() => deckEditorText(a), { timeout: 30_000 }).toContain('# Deck O');
});
