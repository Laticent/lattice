import { type BrowserContext, expect, type Page } from '@playwright/test';
import { gotoStudio, setEditorContent } from './studio-fixture';
import { appendLine, deckEditorText, newDeck, onVault, openVaultStudio, pinFullTier, saved, storedDecks, switchDeck, test } from './vault-profile';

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

/** Once the vault is free, the replayed save lands: deck `o` in the vault holds exactly what tab `a` shows. */
async function replayedSaveLands(a: Page, o: string): Promise<void> {
	await expect
		.poll(async () => (await storedDecks(a))[`Decks/${o}.md`] === (await sha(a, (await deckEditorText(a)) ?? '')), { timeout: 30_000, message: 'the replayed save lands' })
		.toBe(true);
}

/** The length `saveSource` recorded for deck `id` (the list-title mirror), written in the same call as the boot cache. */
const recordedLength = (page: Page, id: string) => page.evaluate((d) => JSON.parse(localStorage.getItem('lattice-studio-list-titles') ?? '{}')[d]?.[0] as number | undefined, id);

/** Tab A with two saved decks, "Deck S" then "Deck O" (`deckO`); A ends on O, the deck last used. */
async function tabWithTwoDecks(profile: BrowserContext, deckO: string): Promise<{ a: Page; o: string }> {
	await pinFullTier(profile);
	const a = await profile.newPage();
	await openVaultStudio(a);
	await newDeck(a, 'Deck S');
	await setEditorContent(a, '# Deck S\n\n- the stored deck\n');
	await saved(a);
	const o = await newDeck(a, 'Deck O');
	await setEditorContent(a, deckO);
	await saved(a);
	return { a, o };
}

const sha = (page: Page, text: string) =>
	page.evaluate(async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join(''), text);

test(`a reload cut off mid-save, on a deck that is not the last used, paints its own text and ratio and replays the edit ${TAGS}`, async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	const { a, o } = await tabWithTwoDecks(profile, DECK_O);

	// Tab C opens the deck last used (O), then switches to S: S is now the deck last used, and A stays on O.
	const c = await profile.newPage();
	await openVaultStudio(c);
	await switchDeck(c, 'Deck S');

	// Tab C holds the vault's lock, so A's next save cannot land: the reload below cuts it off, on every engine alike.
	const release = await holdVault(c);
	try {
		const line = '\n- typed in tab A, cut off by the reload\n';
		await appendLine(a, line);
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
	await replayedSaveLands(a, o);
	expect(await deckEditorText(a)).toContain('cut off by the reload');
});

/** Record the first ratio the pre-paint shell sets on `page`'s next load (the microtask after studio.astro's inline script). */
async function recordFirstRatio(page: Page): Promise<() => Promise<string | undefined>> {
	await page.addInitScript(() => {
		const w = window as unknown as { __firstRatio?: string };
		new MutationObserver(() => {
			const v = document.documentElement?.style.getPropertyValue('--sb-ratio').trim();
			if (v && w.__firstRatio === undefined) w.__firstRatio = v;
		}).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
	});
	return () => page.evaluate(() => (window as unknown as { __firstRatio?: string }).__firstRatio);
}

// iOS Safari restores a killed tab's URL but not its sessionStorage (the owner's iPhone, 2026-12-20): every tab then opened
// the deck last used in any tab. The tab's deck rides in its address, `?deck=<id>`, so a restored tab reopens its own.
test(`a tab restored from its address without its sessionStorage reopens its own deck, square at once, with its saved edit ${TAGS}`, async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	const { a, o } = await tabWithTwoDecks(profile, DECK_O);
	expect(new URL(a.url()).searchParams.get('deck'), "tab A's address names its deck").toBe(o);

	// Tab C opens the deck last used (O), then switches to S: S is now the deck last used, and A stays on O.
	const c = await profile.newPage();
	await openVaultStudio(c);
	await switchDeck(c, 'Deck S');
	await appendLine(a, '\n- typed in tab A before Safari was killed\n');
	await replayedSaveLands(a, o);

	// Safari is killed and restores tab A: the same address in a page with empty sessionStorage. localStorage and the
	// vault are the origin's, so they stay.
	const url = new URL(a.url());
	await a.close();
	const back = await profile.newPage();
	const firstRatio = await recordFirstRatio(back);
	await onVault(back);
	// A new page starts with empty sessionStorage, as Safari's restored tab does.
	await gotoStudio(back, { query: url.search });
	expect.soft(await firstRatio(), 'the shell paints deck O square at once').toBe('1 / 1');
	await expect.poll(() => deckEditorText(back), { timeout: 30_000, message: 'the restored tab opens deck O, not the deck last used' }).toContain('# Deck O');
	expect(await deckEditorText(back)).toContain('typed in tab A before Safari was killed');
	expect(new URL(back.url()).searchParams.get('deck')).toBe(o);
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
	const { a, o } = await tabWithTwoDecks(profile, DECK_O_BIG);
	const c = await profile.newPage();
	await openVaultStudio(c); // on deck O, the deck last used: A's deck is still the last used

	const release = await holdVault(c);
	try {
		await appendLine(a, '\n- typed before tab C switched\n');
		const typed = (await deckEditorText(a)) ?? '';
		await expect.poll(() => recordedLength(a, o), { timeout: 30_000, message: 'tab A saved the line' }).toBe(JSON.stringify(typed).length);
		expect(await a.evaluate(() => sessionStorage.getItem('lattice-studio-tab-boot-src')), 'a big deck in both roles is in the shared slot alone').toBeNull();
		// Tab C switches: the shared slot now holds deck S. Tab A hears the switch and keeps its own text for its reload.
		await switchDeck(c, 'Deck S');
		await expect
			.poll(() => a.evaluate(() => sessionStorage.getItem('lattice-studio-tab-boot-src') ?? ''), { timeout: 30_000, message: 'tab A keeps its own text on hearing the switch' })
			.toContain('typed before tab C switched');
		await a.reload();
		await expect.poll(() => deckEditorText(a), { timeout: 30_000, message: "tab A's cut-off edit is back after the reload" }).toContain('typed before tab C switched');
	} finally {
		await release();
	}
	await replayedSaveLands(a, o);
});

// A DISCARDED TAB hears no `storage` event, so it cannot copy its text when another tab switches. So a tab keeps its own
// copy before it can go: a small deck's every save writes the tab's slot (studio-store TAB_SLOT_EAGER_MAX), and any deck is
// written there when the page is hidden (`onLeave`), which every engine reports before it freezes or discards a tab.
// Modeled in Chromium:
// - tab A is hidden: headless Chromium keeps every page visible, so the browser's `visibilitychange` is dispatched with
//   `visibilityState` reading hidden;
// - CDP freezes A (a frozen page queues events and would run them on waking, so A is never woken);
// - A's sessionStorage is copied at that moment, tab C switches decks, and a fresh page restored with that copy boots,
//   as the browser restores a discarded tab.
async function frozenAndDiscarded(profile: BrowserContext, deckO: string, line: string): Promise<void> {
	const { a, o } = await tabWithTwoDecks(profile, deckO);
	const c = await profile.newPage();
	await openVaultStudio(c); // on deck O, the deck last used: A's deck is still the last used

	const release = await holdVault(c);
	try {
		await appendLine(a, `\n- ${line}\n`);
		const typed = (await deckEditorText(a)) ?? '';
		await expect.poll(() => recordedLength(a, o), { timeout: 30_000, message: 'tab A saved the line' }).toBe(JSON.stringify(typed).length);
		await a.evaluate(() => {
			Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
			document.dispatchEvent(new Event('visibilitychange'));
		});
		await (await profile.newCDPSession(a)).send('Page.setWebLifecycleState', { state: 'frozen' });
		// What a discarded tab keeps: its sessionStorage as it froze. Script evaluation still runs in a frozen page; its tasks do not.
		const kept = await a.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(sessionStorage))));
		await switchDeck(c, 'Deck S');
		await expect.poll(() => c.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-boot-src') ?? 'null')?.text ?? ''), { message: 'the shared slot left deck O' }).toContain('# Deck S');
		// The person comes back: the browser restores the discarded tab with its sessionStorage, and it boots afresh.
		const back = await profile.newPage();
		await back.addInitScript((k) => {
			if (sessionStorage.length) return;
			for (const [key, v] of Object.entries(JSON.parse(k) as Record<string, string>)) sessionStorage.setItem(key, v);
		}, kept);
		await openVaultStudio(back);
		await expect.poll(() => deckEditorText(back), { timeout: 30_000, message: "the discarded tab's edit is back" }).toContain(line);
		await release();
		await replayedSaveLands(back, o);
	} finally {
		await release();
	}
}

test(`a tab hidden, frozen mid-save and discarded keeps its edit after another tab switches @crosswidth`, async ({ profile }, info) => {
	test.skip(info.project.name !== 'desktop', 'Chromium only: CDP freezes the page');
	await frozenAndDiscarded(profile, DECK_O, 'typed, then the tab froze');
});

test(`a big deck's tab hidden, frozen mid-save and discarded keeps its edit after another tab switches @crosswidth`, async ({ profile }, info) => {
	test.skip(info.project.name !== 'desktop', 'Chromium only: CDP freezes the page');
	await frozenAndDiscarded(profile, DECK_O_BIG, 'typed in a big deck, then the tab froze');
});
