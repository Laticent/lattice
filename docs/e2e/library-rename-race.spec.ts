import { expect, type Page } from '@playwright/test';
import { addPhoto, openLibraryImages } from './library-fixture';
import { deckSwitcher, expectNotice, gotoStudio, test as localTest, setEditorContent } from './studio-fixture';
import { activeId, edit, newDeck, openVaultStudio, saved, test as vaultTest } from './vault-profile';

// "USE NEW NAME IN DECKS" KEEPS EDITS MADE WHILE IT SAVES THE WAY BACK (#4323). Before it rewrites a deck, the rename saves
// that deck's Version history entry and waits for it. Another tab can save the same deck during that wait. The rename used
// to write the text it read before the wait, over that save. Here the wait is held open on purpose: the page's own
// IndexedDB write of the rename's entry ("Before using asset:…") does not report complete until the test releases it,
// and while it is held another tab changes the deck. Both edits must survive. A real person cannot type into the open
// deck in the same tab meanwhile (the photo's dialog is modal), so the other edit always comes from another tab.

/** A rename entry the page holds back, and which deck it is for. */
type Held = { deckId: string; release: () => void };
type HoldWindow = { __renameHold?: boolean; __renameHeld?: Held[]; __deckListHeard?: number };

/** In `page`, from its next load: while `__renameHold` is on, each write of a rename's Version history entry holds its
 *  completion until the test releases it. Also counts the Studio's deck-list events, which fire when this tab's deck
 *  store takes in another tab's save. */
async function holdRenameUndo(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const w = window as unknown as HoldWindow;
		w.__renameHeld = [];
		w.__deckListHeard = 0;
		window.addEventListener('lattice:deck-list', () => {
			w.__deckListHeard = (w.__deckListHeard ?? 0) + 1;
		});
		const holds = new WeakMap<IDBTransaction, string>();
		const put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
			const v = value as { label?: unknown; deckId?: unknown } | null;
			if (w.__renameHold && typeof v?.label === 'string' && v.label.startsWith('Before using asset:')) holds.set(this.transaction, String(v.deckId));
			return key === undefined ? put.call(this, value) : put.call(this, value, key);
		};
		const done = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete') as PropertyDescriptor;
		Object.defineProperty(IDBTransaction.prototype, 'oncomplete', {
			configurable: true,
			get(this: IDBTransaction) {
				return done.get?.call(this);
			},
			set(this: IDBTransaction, fn: unknown) {
				done.set?.call(
					this,
					typeof fn !== 'function'
						? fn
						: (ev: Event) => {
								const deckId = holds.get(this);
								if (deckId === undefined) return fn.call(this, ev);
								w.__renameHeld?.push({ deckId, release: () => fn.call(this, ev) });
							},
				);
			},
		});
	});
}

/** Wait until the rename holds its next entry, and return the deck it is for. */
async function nextHeld(page: Page): Promise<string> {
	await expect.poll(() => page.evaluate(() => (window as unknown as HoldWindow).__renameHeld?.length ?? 0), { timeout: 30_000 }).toBeGreaterThan(0);
	return page.evaluate(() => (window as unknown as HoldWindow).__renameHeld?.[0]?.deckId as string);
}
const release = (page: Page) => page.evaluate(() => (window as unknown as HoldWindow).__renameHeld?.shift()?.release());

/** Rename the photo `from` to `to` in its details, reopen them, and press "Use new name" with the rename's entries held. */
async function renameAndUse(page: Page, from: string, to: string, decks: number): Promise<void> {
	await openLibraryImages(page);
	await page.locator(`[data-media-card="${from}"]`).getByRole('button', { name: `Details for ${from}` }).click();
	const first = page.locator(`[data-media-detail="${from}"]`);
	await first.getByLabel('Name', { exact: true }).fill(to);
	await first.getByRole('button', { name: 'Save' }).click();
	await expect(first).toBeHidden();
	await page.locator(`[data-media-card="${to}"]`).getByRole('button', { name: `Details for ${to}` }).click();
	const again = page.locator(`[data-media-detail="${to}"]`);
	await expect(again.locator('li').getByText(`in ${decks} deck${decks === 1 ? '' : 's'}`)).toBeVisible({ timeout: 15_000 });
	await page.evaluate(() => {
		(window as unknown as HoldWindow).__renameHold = true;
	});
	await again.getByRole('button', { name: decks === 1 ? 'Use new name in the deck' : 'Use new name in decks' }).click();
}

/** The Source editor's text, read from CodeMirror's state, without showing the editor (a dialog is open over it). */
const editorState = (page: Page) =>
	page.evaluate(() => {
		// biome-ignore lint/suspicious/noExplicitAny: CodeMirror's DOM handle is untyped.
		const el: any = document.querySelector('[aria-label="Deck source"]');
		const root = el?.cmTile ? el.cmTile.root : el?.cmView?.rootView;
		return (root?.view?.state.doc.toString() as string | undefined) ?? '';
	});

vaultTest.describe.configure({ timeout: 240_000 });

/** One project per engine: Chromium, WebKit and Gecko. */
const ENGINES = ['desktop', 'webkit-tablet', 'gecko'];

vaultTest('another tab edits the open deck while the rename saves its way back: both edits are kept @crosswidth @webkit-tablet @gecko', async ({ profile }, info) => {
	vaultTest.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	const a = await profile.newPage();
	await holdRenameUndo(a);
	await openVaultStudio(a);
	const open = await newDeck(a, 'Open deck');
	await setEditorContent(a, '# Open deck\n\n![o](asset:race-probe)\n');
	await saved(a);
	await openLibraryImages(a);
	await addPhoto(a, 'race-probe');
	const b = await profile.newPage();
	await openVaultStudio(b);
	expect(await activeId(b)).toBe(open);

	await renameAndUse(a, 'race-probe', 'race-new', 1);
	expect(await nextHeld(a)).toBe(open);
	// Held: tab B adds a line to the open deck, and tab A's editor takes it in before the rename goes on.
	const fromB = `- line from tab B ${info.repeatEachIndex}`;
	await edit(b, { append: `\n${fromB}\n` });
	await expect.poll(() => editorState(a), { timeout: 30_000 }).toContain(fromB);
	await release(a);

	await expectNotice(a, /Updated 1 deck to asset:race-new/, { timeout: 15_000 });
	// The notice comes when the rename's work returns; the editor takes the shell's new text on its next render, so wait
	// for the rename to show there (a rename that never lands times out here), then check nothing else was lost.
	await expect.poll(() => editorState(a), { timeout: 30_000 }).toContain('![o](asset:race-new)');
	const final = await editorState(a);
	expect(final, "tab B's line survives the rename").toContain(fromB);
	expect(final).toContain('![o](asset:race-new)');
	expect(final).not.toContain('asset:race-probe');
	await expect.poll(() => editorState(b), { timeout: 30_000 }).toBe(final);
});

/** Every deck in localStorage: id → text. */
const localDecks = (page: Page) =>
	page.evaluate(() => {
		const out: Record<string, string> = {};
		for (const k of Object.keys(localStorage)) if (k.startsWith('lattice-studio-src-')) out[k.slice('lattice-studio-src-'.length)] = JSON.parse(localStorage.getItem(k) ?? '""');
		return out;
	});

localTest('another tab saves a deck that is not open while the rename saves its way back: both edits are kept @crosswidth @webkit-tablet @gecko', async ({ page }, info) => {
	localTest.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	localTest.slow();
	await holdRenameUndo(page);
	await gotoStudio(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	await setEditorContent(page, '# Stored deck\n\n![s](asset:race-probe)\n');
	await expect.poll(async () => Object.values(await localDecks(page)).some((t) => t.includes('# Stored deck')), { timeout: 15_000 }).toBe(true);
	const stored = (await activeId(page)) as string;
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expectNotice(page, 'New deck created');
	await expect.poll(() => activeId(page)).not.toBe(stored);
	await setEditorContent(page, '# Open deck\n\n![o](asset:race-probe)\n');
	await expect.poll(async () => Object.values(await localDecks(page)).some((t) => t.includes('# Open deck')), { timeout: 15_000 }).toBe(true);
	await openLibraryImages(page);
	await addPhoto(page, 'race-probe');

	await renameAndUse(page, 'race-probe', 'race-new', 2);
	// Each deck's entry is held in turn. While the stored deck's is held, another tab saves that deck: its stored text
	// changes under the rename, as a save from another tab changes it.
	const fromOther = `- saved by another tab ${info.repeatEachIndex}`;
	for (let i = 0; i < 2; i++) {
		if ((await nextHeld(page)) === stored)
			await page.evaluate(
				({ id, line }) => {
					const k = `lattice-studio-src-${id}`;
					localStorage.setItem(k, JSON.stringify(`${JSON.parse(localStorage.getItem(k) ?? '""')}${line}\n`));
				},
				{ id: stored, line: fromOther },
			);
		await release(page);
	}

	await expectNotice(page, /Updated 2 decks to asset:race-new/, { timeout: 15_000 });
	const after = (await localDecks(page))[stored];
	expect(after, "the other tab's save survives the rename").toContain(fromOther);
	expect(after).toContain('![s](asset:race-new)');
	expect(after).not.toContain('asset:race-probe');
});
