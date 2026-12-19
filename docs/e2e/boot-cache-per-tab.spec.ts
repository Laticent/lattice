import { expect, type Page } from '@playwright/test';
import { deckSwitcher, setEditorContent } from './studio-fixture';
import { deckEditorText, newDeck, openVaultStudio, saved, storedDecks, test } from './vault-profile';

// EACH TAB HAS ITS OWN BOOT TEXT. The boot cache (`lattice-studio-boot-src`) is one slot per origin and follows the deck
// last used in any tab. Since each tab keeps its own open deck (open-deck-per-tab.spec.ts), a reload of tab A onto its
// deck after tab C switched found no cached text: an edit whose save the reload cut off was never replayed, and a
// non-16:9 deck painted 16:9 until the app loaded. Now each tab caches its own deck's text in sessionStorage
// (`lattice-studio-tab-boot-src`). On the shipped store (the vault), one project per engine.

test.describe.configure({ timeout: 240_000 });

const ENGINES = ['desktop', 'webkit-tablet', 'gecko'];
const TAGS = '@crosswidth @webkit-tablet @gecko';
const DECK_O = '---\nsize: square\n---\n# Deck O\n\n- the open deck\n';
/** Past the slot's eager size (studio-store TAB_SLOT_EAGER_MAX, 64 KB): while it is the last used, only the shared slot holds
 *  it, so the tab keeps its own copy only by hearing another tab's switch. The filler is a comment, cheap to render. */
const DECK_O_BIG = `${DECK_O}<!-- ${'filler '.repeat(12_000)}-->\n`;

/** One line appended in this tab's Source editor, as one transaction, so the autosave saves it in one call. */
async function append(page: Page, text: string): Promise<void> {
	await page.evaluate((t) => {
		// biome-ignore lint/suspicious/noExplicitAny: CodeMirror's DOM handle is untyped.
		const el: any = document.querySelector('[aria-label="Deck source"]');
		const view = (el.cmTile ? el.cmTile.root : el.cmView.rootView).view;
		view.dispatch({ changes: { from: view.state.doc.length, insert: t }, userEvent: 'input.type' });
	}, text);
}

async function switchTo(page: Page, title: string): Promise<void> {
	await deckSwitcher(page).click();
	await page.getByRole('menu').getByRole('menuitem').filter({ hasText: title }).first().click();
	await expect.poll(() => deckEditorText(page)).toContain(`# ${title}`);
}

/** The length `saveSource` recorded for deck `id` (the list-title mirror), written in the same call as the boot cache. */
const recordedLength = (page: Page, id: string) => page.evaluate((d) => JSON.parse(localStorage.getItem('lattice-studio-list-titles') ?? '{}')[d]?.[0] as number | undefined, id);

const sha = (page: Page, text: string) =>
	page.evaluate(async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join(''), text);

test(`a reload cut off mid-save, on a deck that is not the last used, paints its own text and ratio and replays the edit ${TAGS}`, async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	// The Full tier: under load the speed test drops a tab to Lite mode, which slows saves past these waits.
	await profile.addInitScript(() => {
		try {
			localStorage.setItem('lattice-device-tier-override', 'full');
		} catch {
			// about:blank has no localStorage.
		}
	});
	const a = await profile.newPage();
	await openVaultStudio(a);
	await newDeck(a, 'Deck S');
	await setEditorContent(a, '# Deck S\n\n- the stored deck\n');
	await saved(a);
	const o = await newDeck(a, 'Deck O');
	await setEditorContent(a, DECK_O);
	await saved(a);

	// Tab C opens the deck last used (O), then switches to S: S is now the deck last used, and A stays on O.
	const c = await profile.newPage();
	await openVaultStudio(c);
	await switchTo(c, 'Deck S');

	// Tab C holds the vault's lock, so A's next save cannot land: the reload below cuts it off, on every engine alike.
	const release = await holdVault(c);
	try {
		const line = '\n- typed in tab A, cut off by the reload\n';
		await append(a, line);
		const typed = (await deckEditorText(a)) ?? '';
		expect(typed).toContain('cut off by the reload');
		// The signal that A's autosave handed this text to the store (it records the length in the same call).
		await expect.poll(() => recordedLength(a, o), { timeout: 30_000, message: 'tab A saved the line' }).toBe(JSON.stringify(typed).length);
		expect((await storedDecks(a))[`Decks/${o}.md`], 'the save has not landed').not.toBe(await sha(a, typed));

		// The first ratio the pre-paint shell sets, read at the microtask after studio.astro's inline script.
		await a.addInitScript(() => {
			const w = window as unknown as { __firstRatio?: string };
			new MutationObserver(() => {
				const v = document.documentElement?.style.getPropertyValue('--sb-ratio').trim();
				if (v && w.__firstRatio === undefined) w.__firstRatio = v;
			}).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
		});
		await a.reload();
		expect.soft(await a.evaluate(() => (window as unknown as { __firstRatio?: string }).__firstRatio), 'the shell paints deck O square at once').toBe('1 / 1');
		// The cut-off edit is in A's editor from its own boot text, while the vault still cannot hold it.
		await expect.poll(() => deckEditorText(a), { timeout: 30_000, message: "tab A's cut-off edit is back after the reload" }).toContain('cut off by the reload');
	} finally {
		await release();
	}
	// Once the vault is free, the replayed save lands: deck O holds A's edit.
	await expect
		.poll(async () => (await storedDecks(a))[`Decks/${o}.md`] === (await sha(a, (await deckEditorText(a)) ?? '')), { timeout: 30_000, message: 'the replayed save lands' })
		.toBe(true);
	expect(await deckEditorText(a)).toContain('cut off by the reload');
});

/** Tab `c` takes the vault's lock, so no tab's save can land until `release`: a reload cuts a save off on every engine. */
async function holdVault(c: Page): Promise<() => Promise<void>> {
	await c.evaluate(
		() =>
			new Promise<void>((granted) => {
				void navigator.locks.request('lattice-vault', { mode: 'exclusive' }, () => {
					granted();
					return new Promise<void>((release) => {
						(window as unknown as { __releaseVault: () => void }).__releaseVault = release;
					});
				});
			}),
	);
	return () => c.evaluate(() => (window as unknown as { __releaseVault?: () => void }).__releaseVault?.());
}

test(`a big deck's edit typed while it was the last used, cut off, survives another tab's switch and a reload ${TAGS}`, async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	await profile.addInitScript(() => {
		try {
			localStorage.setItem('lattice-device-tier-override', 'full');
		} catch {
			// about:blank has no localStorage.
		}
	});
	const a = await profile.newPage();
	await openVaultStudio(a);
	await newDeck(a, 'Deck S');
	await setEditorContent(a, '# Deck S\n\n- the stored deck\n');
	await saved(a);
	const o = await newDeck(a, 'Deck O');
	await setEditorContent(a, DECK_O_BIG);
	await saved(a);
	const c = await profile.newPage();
	await openVaultStudio(c); // on deck O, the deck last used: A's deck is still the last used

	const release = await holdVault(c);
	try {
		await append(a, '\n- typed before tab C switched\n');
		const typed = (await deckEditorText(a)) ?? '';
		await expect.poll(() => recordedLength(a, o), { timeout: 30_000, message: 'tab A saved the line' }).toBe(JSON.stringify(typed).length);
		expect(await a.evaluate(() => sessionStorage.getItem('lattice-studio-tab-boot-src')), 'a big deck in both roles is in the shared slot alone').toBeNull();
		// Tab C switches: the shared slot now holds deck S. Tab A hears the switch and keeps its own text for its reload.
		await switchTo(c, 'Deck S');
		await expect
			.poll(() => a.evaluate(() => sessionStorage.getItem('lattice-studio-tab-boot-src') ?? ''), { timeout: 30_000, message: 'tab A keeps its own text on hearing the switch' })
			.toContain('typed before tab C switched');
		await a.reload();
		await expect.poll(() => deckEditorText(a), { timeout: 30_000, message: "tab A's cut-off edit is back after the reload" }).toContain('typed before tab C switched');
	} finally {
		await release();
	}
	await expect
		.poll(async () => (await storedDecks(a))[`Decks/${o}.md`] === (await sha(a, (await deckEditorText(a)) ?? '')), { timeout: 30_000, message: 'the replayed save lands' })
		.toBe(true);
});

