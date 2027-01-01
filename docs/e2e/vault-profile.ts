import { rm } from 'node:fs/promises';
import { type BrowserContext, test as base, expect, type Page } from '@playwright/test';
import { appendToEditor, deckSwitcher, deckEditorText as editorText, expectNotice, gotoStudio } from './studio-fixture';
import { vaultRecords } from './vault-index';

// The shipped deck store on real engines: decks live in the storage vault (vault slice 3), which the suite's
// `feybon-deck-storage: local` pin keeps out of every other spec. A spec about what users actually run opens its
// own persistent profile here and calls `onVault` first.
//
// A PERSISTENT PROFILE PER TEST, as vault.spec.ts explains: WebKit refuses OPFS in an ephemeral context.
// `webkit-phone` is Linux WebKit at an iPhone's size, NOT iOS: iOS Safari stays UNVERIFIED.

export const test = base.extend<{ profile: BrowserContext }>({
	profile: async ({ playwright, browserName, baseURL }, use, testInfo) => {
		const u = testInfo.project.use;
		const dir = testInfo.outputPath('profile');
		const ctx = await playwright[browserName].launchPersistentContext(dir, {
			baseURL,
			viewport: u.viewport,
			userAgent: u.userAgent,
			deviceScaleFactor: u.deviceScaleFactor,
			isMobile: u.isMobile,
			hasTouch: u.hasTouch,
		});
		// A persistent context takes no storageState, so set the config's notice pin here: notices are logged, not drawn.
		await ctx.addInitScript(() => {
			try {
				localStorage.setItem('feybon-notices', 'record');
			} catch {
				// about:blank has no localStorage.
			}
		});
		await use(ctx);
		await ctx.close();
		// A profile is ~15 MB with lock symlinks; leaving it races any tool that walks the tree.
		await rm(dir, { recursive: true, force: true });
	},
});

/** The shipped direction: `gotoStudio` keeps decks in localStorage unless the key already says `vault`. A context of a spec's
 *  own needs `storageState: storagePin({ deck: false })` as well, or the suite's pin is there first. */
export async function onVault(page: Page | BrowserContext): Promise<void> {
	await page.addInitScript(() => {
		if (localStorage.getItem('feybon-deck-storage') === null) localStorage.setItem('feybon-deck-storage', 'vault');
	});
}

/** The e2e build's hold on the vault read (deck-shelf-io.ts `shelfHold`). */
export type Hooks = { __feybonShelfHold?: boolean; __feybonShelfHeld?: boolean; __feybonShelfRelease: () => void };

/** The next visit finds no start copy, and `how` decides what its vault read does. */
export async function reopenWithoutCopy(page: Page, how: 'held' | 'unreadable'): Promise<void> {
	await page.addInitScript(() => {
		const mode = sessionStorage.getItem('no-copy');
		if (!mode) return;
		// What a deck over 512 KB, or a full localStorage, leaves.
		localStorage.removeItem('feybon-studio-boot-src');
		sessionStorage.removeItem('feybon-studio-tab-boot-src');
		if (mode === 'held') (window as unknown as Hooks).__feybonShelfHold = true;
		else {
			// Neither storage engine opens: private modes and a broken profile.
			Object.defineProperty(StorageManager.prototype, 'getDirectory', { value: () => Promise.reject(new DOMException('no', 'SecurityError')) });
			Object.defineProperty(IDBFactory.prototype, 'open', { value: () => { throw new DOMException('no', 'SecurityError'); } });
		}
	});
	await page.evaluate((mode) => sessionStorage.setItem('no-copy', mode), how);
	await page.reload();
}

/** The vault read of this visit has stopped at the hold. */
export const heldOpen = (page: Page) => expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__feybonShelfHeld === true), { timeout: 60_000 }).toBe(true);

/** Let the vault read finish. */
export const release = (page: Page) =>
	page.evaluate(() => {
		sessionStorage.removeItem('no-copy');
		(window as unknown as Hooks).__feybonShelfRelease();
	});

/** On a phone the editor sits behind the Edit tab (one pane at a time) and may open in Compose: show the Markdown
 *  source before reading or typing. The one helper for this: drive-fixture.ts uses it too.
 *
 *  WAIT FOR THE CONTROL, never count it once. While a deck switch renders, a phone redraws its bar, and the bar's
 *  "Markdown source" button is out of the accessibility tree for a moment. A single `count()` then read 0, nothing was
 *  clicked, and the wait for the editor spent the caller's whole poll on an editor nobody showed (undo-switch-race on
 *  mobile and webkit-phone, 10 of 10). So wait for the editor or a visible control that shows it, then act on it.
 *  `timeout` bounds that first wait (a page still painting after a sync takes longer). */
export async function showEditor(page: Page, { timeout }: { timeout?: number } = {}): Promise<void> {
	const editor = page.getByLabel('Deck source');
	if (await editor.isVisible()) return;
	const tab = page.getByRole('tab', { name: 'Edit', exact: true }).filter({ visible: true });
	const source = page.getByRole('button', { name: 'Markdown source', exact: true }).filter({ visible: true });
	await expect(editor.filter({ visible: true }).or(tab).or(source).first()).toBeVisible({ timeout });
	if (!(await editor.isVisible()) && (await tab.count())) await tab.first().click();
	if (!(await editor.isVisible())) await source.first().click();
	await expect(editor).toBeVisible();
}

/** The deck editor's text, with the editor shown first. */
export async function deckEditorText(page: Page): Promise<string | null> {
	await showEditor(page);
	return editorText(page);
}

/** Type at the end of the deck editor, with the editor shown first. */
export async function type(page: Page, text: string): Promise<void> {
	await showEditor(page);
	await appendToEditor(page, text);
}

/** The SHA-256 of `text` in hex, as `storedDecks` gives each deck's. */
export const sha = (page: Page, text: string) =>
	page.evaluate(async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join(''), text);

/** Every stored deck, `Decks/<id>.md` → SHA-256 of its text: the vault's deck files (deleted records left out),
 *  and any deck still in its localStorage key, which wins, as `saveSource` writes there first. A Firefox under load
 *  can fail to open the vault ("stopped: no-vault"); the Studio then keeps decks in localStorage, as designed. */
export async function storedDecks(page: Page): Promise<Record<string, string>> {
	const local = await page.evaluate(async () => {
		const hex = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
		const out: Record<string, string> = {};
		for (const k of Object.keys(localStorage)) {
			if (!k.startsWith('feybon-studio-src-')) continue;
			try {
				const text = JSON.parse(localStorage.getItem(k) ?? 'null');
				if (typeof text === 'string') out[`Decks/${k.slice('feybon-studio-src-'.length)}.md`] = await hex(text);
			} catch {
				/* not a deck text */
			}
		}
		return out;
	});
	const vault: Record<string, string> = {};
	for (const r of await vaultRecords(page)) if (/^Decks\/[^/]+\.md$/.test(r.path) && !r.deleted && r.sha256) vault[r.path] = r.sha256;
	return { ...vault, ...local };
}

/** The open deck's id, from the Studio's own record of it. */
export const activeId = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('feybon-studio-active') ?? 'null')?.deckId as string | undefined);

/** The open deck's text once the vault holds it, and null while it does not (an empty deck is ''): this tab's startup copy,
 *  when its hash is the stored file's. */
export async function savedText(page: Page): Promise<string | null> {
	const copy = await page.evaluate(() => {
		const own = JSON.parse(sessionStorage.getItem('feybon-studio-tab-boot-src') ?? 'null');
		return (own ?? JSON.parse(localStorage.getItem('feybon-studio-boot-src') ?? 'null')) as { id?: string; text?: string } | null;
	});
	if (!copy?.id || copy.text === undefined) return null;
	return (await storedDecks(page))[`Decks/${copy.id}.md`] === (await sha(page, copy.text)) ? copy.text : null;
}

/** This tab has the built-in deck `id` open, its vault is ready, and nothing ever saved the deck: no mark in the index, no
 *  file in the vault, no key. A test about a never-saved deck says so first, or it could pass on a saved one. */
export async function neverSaved(page: Page, id: string): Promise<void> {
	expect(await activeId(page)).toBe(id);
	// The shelf is built from the vault: the e2e hook deck-shelf-io `hydrate` adds as it ends. Before that, an edit goes to
	// the deck's localStorage key and is moved in later, a different path from the one these tests are about.
	await page.waitForFunction(() => typeof (window as unknown as { __feybonDropFromShelf?: unknown }).__feybonDropFromShelf === 'function');
	const marked = await page.evaluate((deck) => {
		const index = JSON.parse(localStorage.getItem('feybon-studio-deck-index') ?? '[]') as { id: string; vault?: true }[];
		return !!index.find((e) => e.id === deck)?.vault;
	}, id);
	expect(marked, `${id} is marked as saved in the vault`).toBe(false);
	expect(Object.keys(await storedDecks(page))).not.toContain(`Decks/${id}.md`);
}

/** The SHA-256 of the editor's text, the way the vault hashes a deck file. */
async function editorSha(page: Page): Promise<string> {
	const text = await deckEditorText(page);
	return page.evaluate(async (t) => {
		const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t ?? ''));
		return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
	}, text);
}

/** Settled: the vault's file for the open deck holds exactly what the editor shows. The save signal. */
export async function saved(page: Page): Promise<void> {
	await expect
		.poll(
			async () => {
				const id = await activeId(page);
				const decks = await storedDecks(page);
				return !!id && decks[`Decks/${id}.md`] === (await editorSha(page));
			},
			{ timeout: 30_000 },
		)
		.toBe(true);
}

/** Open the Studio on the shipped store. */
export async function openVaultStudio(page: Page): Promise<void> {
	await onVault(page);
	await gotoStudio(page);
	await showEditor(page);
}

/** A new deck titled `title`, open and saved in the vault. Returns its id. */
export async function newDeck(page: Page, title: string, body = '- first line'): Promise<string> {
	const before = await activeId(page);
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expectNotice(page, 'New deck created');
	await expect.poll(() => activeId(page)).not.toBe(before);
	await type(page, `# ${title}\n\n${body}`);
	await saved(page);
	return (await activeId(page)) as string;
}

/** One edit a tab makes in its Source editor. */
export type Edit = { append: string } | { before: string; insert: string } | { replace: string; with: string } | { order: number[]; replace?: string; with?: string };

/**
 * A TAB EDITS AS ONE TRANSACTION against the text its editor holds AT THAT MOMENT, as typing does. Never a whole-document
 * replace built from an earlier read: tab A's words that reached tab B between the read and the write would be deleted
 * by it, as a person pasting an old copy over the deck deletes them (traced on #4300: tab A's composed に went that way).
 * Not typed keys either: the Source editor carries a list's indent onto the next line, so a typed `---` is not a slide
 * break. `order` reorders the slides (indices into the current `---` split).
 */
export async function edit(page: Page, change: Edit): Promise<void> {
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
			if (i < 0) throw new Error(`this tab's text has no ${JSON.stringify(needle)}`);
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

/** One line appended in this tab's Source editor, as ONE transaction on its current text, so the autosave saves it in one call. */
export async function appendLine(page: Page, text: string): Promise<void> {
	await page.evaluate((t) => {
		// biome-ignore lint/suspicious/noExplicitAny: CodeMirror's DOM handle is untyped.
		const el: any = document.querySelector('[aria-label="Deck source"]');
		const view = (el.cmTile ? el.cmTile.root : el.cmView.rootView).view;
		view.dispatch({ changes: { from: view.state.doc.length, insert: t }, userEvent: 'input.type' });
	}, text);
}

/** Switch this tab to the deck titled `title` from the deck menu. */
export async function switchDeck(page: Page, title: string): Promise<void> {
	await deckSwitcher(page).click();
	await page.getByRole('menu').getByRole('menuitem').filter({ hasText: title }).first().click();
	await expect.poll(() => deckEditorText(page)).toContain(`# ${title}`);
}

/** Pin the Full tier in every page of `profile`. Under heavy load the Studio's speed test drops a tab to Lite mode, which
 *  slows its saves and live sync past a multi-tab spec's waits; those specs are not about Lite mode. */
export async function pinFullTier(profile: BrowserContext): Promise<void> {
	await profile.addInitScript(() => {
		try {
			localStorage.setItem('feybon-device-tier-override', 'full');
		} catch {
			// about:blank has no localStorage.
		}
	});
}
