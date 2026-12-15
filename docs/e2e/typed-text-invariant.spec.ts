import { expect, type Page } from '@playwright/test';
import { capQuotaAtUsage } from './storage-quota';
import { deckSwitcher, expectNotice, gotoStudio, waitForStudioPaint } from './studio-fixture';
import { vaultRecords } from './vault-index';
import { deckEditorText, onVault, showEditor, test, type } from './vault-profile';

// THE INVARIANT: text a person typed is never lost, whatever they do next. Each test types a known sentence into a
// deck, waits until the vault holds it, does ONE risky thing (reload, delete another deck, delete the open deck,
// switch decks mid-edit, edit in a second tab, run out of storage), and then checks two things:
//   1. the sentence is still in the deck it was typed into, after a reload;
//   2. no other deck changed: every other deck file in the vault has the same SHA-256 as before.
// The second check is what catches the #4209 shape: a delete that wrote one deck's text over the next deck.
//
// The shipped store: decks in the storage vault, each test in its own persistent profile (vault-profile.ts).
// Every wait is on a signal (#32). `webkit-phone` is Linux WebKit at an iPhone's size, NOT iOS: iOS Safari stays
// UNVERIFIED. The audit that asked for these: studio-watch, 2026-12-14 (gap 3, "paths, not invariants").

test.describe.configure({ timeout: 180_000 });

/** Every stored deck, `Decks/<id>.md` → SHA-256 of its text: the vault's deck files (deleted records left out),
 *  and any deck still in its localStorage key, which wins, as `saveSource` writes there first. A Firefox under load
 *  can fail to open the vault ("stopped: no-vault"); the Studio then keeps decks in localStorage, as designed. */
async function storedDecks(page: Page): Promise<Record<string, string>> {
	const local = await page.evaluate(async () => {
		const hex = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
		const out: Record<string, string> = {};
		for (const k of Object.keys(localStorage)) {
			if (!k.startsWith('lattice-studio-src-')) continue;
			try {
				const text = JSON.parse(localStorage.getItem(k) ?? 'null');
				if (typeof text === 'string') out[`Decks/${k.slice('lattice-studio-src-'.length)}.md`] = await hex(text);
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
const activeId = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('lattice-studio-active') ?? 'null')?.deckId as string | undefined);

/** The SHA-256 of the editor's text, the way the vault hashes a deck file. */
async function editorSha(page: Page): Promise<string> {
	const text = await deckEditorText(page);
	return page.evaluate(async (t) => {
		const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t ?? ''));
		return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
	}, text);
}

/** Settled: the vault's file for the open deck holds exactly what the editor shows. The save signal. */
async function saved(page: Page): Promise<void> {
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

/** A sentence no deck holds by chance, unique to the test. */
const sentence = (what: string) => `Typed before ${what}: ${test.info().project.name} ${test.info().repeatEachIndex}.`;

/** Open the Studio on the shipped store. */
async function open(page: Page): Promise<void> {
	await onVault(page);
	await gotoStudio(page);
	await showEditor(page);
}

/** A new deck titled `title`, open and saved in the vault. Returns its id. */
async function newDeck(page: Page, title: string, body = '- first line'): Promise<string> {
	const before = await activeId(page);
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expectNotice(page, 'New deck created');
	await expect.poll(() => activeId(page)).not.toBe(before);
	await type(page, `# ${title}\n\n${body}`);
	await saved(page);
	return (await activeId(page)) as string;
}

/** Open the deck titled `title` from the switcher. */
async function switchTo(page: Page, title: string): Promise<void> {
	await deckSwitcher(page).click();
	await page.getByRole('menuitem').filter({ hasText: title }).first().click();
	await expect(page.getByRole('menu')).toHaveCount(0);
}

/** Delete the deck titled `title` from the switcher. The row's trash button shows on hover, which touch has none of,
 *  so the click goes to the button itself (as decks.spec.ts does). A delete acts at once and offers Undo (#4210):
 *  "Deleted “<title>”." names the deck; its files go when the Undo window ends. */
async function deleteDeck(page: Page, title: string): Promise<void> {
	await deckSwitcher(page).click();
	await expect(page.getByRole('menuitem').filter({ hasText: title }).first()).toBeVisible();
	await page.locator(`button[aria-label="Delete ${title}"]`).dispatchEvent('click');
	await expectNotice(page, /^Deleted “|^Deck deleted/);
	if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
	await expect(page.getByRole('menu')).toHaveCount(0);
}

/** Reload and wait for the Studio to paint again (`reload` returns at the load event, before it hydrates, F3). */
async function reload(page: Page): Promise<void> {
	await page.reload();
	await waitForStudioPaint(page);
	await showEditor(page);
}

/** Every deck in `before` other than `except` is unchanged in the vault now. */
async function othersUnchanged(page: Page, before: Record<string, string>, except: string[]): Promise<void> {
	const skip = new Set(except.map((id) => `Decks/${id}.md`));
	const now = await storedDecks(page);
	for (const [path, sha] of Object.entries(before)) if (!skip.has(path)) expect(now[path], `${path} changed`).toBe(sha);
}

// One body, two runs: `@smoke @gecko` runs on desktop Chromium AND Firefox (and in the PR's desktop smoke job);
// `@webkit-phone @phone-smoke` runs on WebKit at a phone's size (and in the PR's phone smoke job). The desktop
// project's grepInvert leaves a WebKit-tagged title to the WebKit project. `@journey-<n>` names the core journeys
// these hold up, numbered as in the studio-watch journey list: 2 (type, survive reload), 4 (switch, delete decks),
// 5 (two tabs, full storage).
const JOURNEYS = '@journey-2 @journey-4 @journey-5';
for (const tag of ['@smoke @gecko', '@webkit-phone @phone-smoke']) test.describe(`typed text is never lost ${tag} ${JOURNEYS}`, () => {
	test('across a reload', async ({ profile }) => {
		const page = await profile.newPage();
		await open(page);
		const id = await newDeck(page, 'Reload deck');
		const said = sentence('a reload');
		await type(page, `\n- ${said}`);
		await saved(page);
		const before = await storedDecks(page);
		await reload(page);
		expect(await activeId(page)).toBe(id);
		await expect.poll(() => deckEditorText(page)).toContain(said);
		await othersUnchanged(page, before, []);
	});

	test('when another deck is deleted', async ({ profile }) => {
		const page = await profile.newPage();
		await open(page);
		const other = await newDeck(page, 'Other deck');
		const id = await newDeck(page, 'Kept deck');
		const said = sentence('a delete');
		await type(page, `\n- ${said}`);
		await saved(page);
		const before = await storedDecks(page);
		await deleteDeck(page, 'Other deck');
		expect(await activeId(page)).toBe(id);
		await expect.poll(() => deckEditorText(page)).toContain(said);
		await reload(page);
		await expect.poll(() => deckEditorText(page)).toContain(said);
		// Its files go once the Undo window (6 s) ends.
		await expect.poll(async () => Object.keys(await storedDecks(page)), { timeout: 30_000 }).not.toContain(`Decks/${other}.md`);
		await othersUnchanged(page, before, [other]);
	});

	// THE MODEL CASE (#4209): deleting the open deck once kept its text in the editor under the next deck's id, and
	// the next save wrote it over that deck. The deck that holds the sentence is the newest other deck, so it is the
	// one the Studio opens next: the sentence is what the bug would overwrite.
	test('when the open deck is deleted', async ({ profile }) => {
		const page = await profile.newPage();
		await open(page);
		const id = await newDeck(page, 'Kept deck');
		const said = sentence('the open deck was deleted');
		await type(page, `\n- ${said}`);
		await saved(page);
		const doomed = await newDeck(page, 'Doomed deck', '- delete me');
		const before = await storedDecks(page);
		await deleteDeck(page, 'Doomed deck');
		await expect.poll(() => activeId(page)).not.toBe(doomed);
		await expect.poll(() => deckEditorText(page)).not.toContain('delete me');
		// The person keeps typing in whatever deck opened: that keystroke is the save that once overwrote it.
		const next = (await activeId(page)) as string;
		const more = sentence('the next keystroke');
		await type(page, `\n- ${more}`);
		await saved(page);
		await reload(page);
		await expect.poll(() => deckEditorText(page)).toContain(more);
		expect(await deckEditorText(page)).not.toContain('delete me');
		if (next !== id) await switchTo(page, 'Kept deck');
		await expect.poll(() => deckEditorText(page)).toContain(said);
		expect(await deckEditorText(page)).not.toContain('delete me');
		await othersUnchanged(page, before, [doomed, next]);
	});

	// THE RACE, HELD OPEN. The shell saves an edit 400 ms after the last keystroke, and a switch must flush what that
	// timer has not written yet (StudioShell `flushActiveDeck`). Left to timing, the menu clicks outlast 400 ms and the
	// save lands first, so the test never reached the flush (its failing arm stayed green). So, as #3250 did, the stall
	// is injected: while `__holdSaves` is set, a 400 ms timer waits a minute instead, and the vault is provably behind
	// when the switch begins.
	test('when the deck is switched before the save lands', async ({ profile }) => {
		const page = await profile.newPage();
		await page.addInitScript(() => {
			const later = window.setTimeout;
			const w = window as unknown as { __holdSaves?: boolean };
			window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => later(fn, ms === 400 && w.__holdSaves ? 60_000 : ms, ...args)) as typeof window.setTimeout;
		});
		await open(page);
		const other = await newDeck(page, 'Other deck');
		const id = await newDeck(page, 'Typed deck');
		const before = await storedDecks(page);
		const said = sentence('a deck switch');
		await page.evaluate(() => {
			(window as unknown as { __holdSaves?: boolean }).__holdSaves = true;
		});
		await type(page, `\n- ${said}`);
		// On screen, as the person saw it, and not yet in the vault: the switch has an unsaved edit to carry.
		expect(await deckEditorText(page)).toContain(said);
		expect((await storedDecks(page))[`Decks/${id}.md`]).toBe(before[`Decks/${id}.md`]);
		await switchTo(page, 'Other deck');
		await page.evaluate(() => {
			(window as unknown as { __holdSaves?: boolean }).__holdSaves = false;
		});
		await expect.poll(() => activeId(page)).toBe(other);
		await expect.poll(() => deckEditorText(page)).not.toContain(said);
		// The flush's write lands before the reload. A reload while it is still in flight loses the edit today: the
		// boot cache backs up only the ACTIVE deck's cut-off save, and the deck just left is no longer active
		// (deck-shelf-io.ts hydrate). The storage desk fixes that gap on `fix/switch-then-reload-keeps-edit`, with a test
		// that reloads at once. This test holds what is true now: the switch carries the edit.
		await expect.poll(async () => (await storedDecks(page))[`Decks/${id}.md`] !== before[`Decks/${id}.md`], { timeout: 45_000 }).toBe(true);
		await reload(page);
		expect(await deckEditorText(page)).not.toContain(said);
		await switchTo(page, 'Typed deck');
		await expect.poll(() => activeId(page)).toBe(id);
		await expect.poll(() => deckEditorText(page)).toContain(said);
		await othersUnchanged(page, before, [id]);
	});

	test('when a second tab edits the same deck', async ({ profile }) => {
		const a = await profile.newPage();
		await open(a);
		const id = await newDeck(a, 'Shared deck');
		const first = sentence('a second tab opened');
		await type(a, `\n- ${first}`);
		await saved(a);
		const before = await storedDecks(a);
		const b = await profile.newPage();
		await open(b);
		expect(await activeId(b)).toBe(id);
		await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain(first);
		const second = sentence('typed in tab B');
		await type(b, `\n- ${second}`);
		await expect.poll(() => deckEditorText(a), { timeout: 30_000 }).toContain(second);
		const third = sentence('typed in tab A after B');
		await type(a, `\n- ${third}`);
		await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain(third);
		await saved(a);
		await b.close();
		await reload(a);
		for (const said of [first, second, third]) await expect.poll(() => deckEditorText(a)).toContain(said);
		await othersUnchanged(a, before, [id]);
	});

	test("when something opened the vault's database by name first, two tabs still share their saves", async ({ profile }) => {
		// A script or a test helper that opens `lattice-vault` with no version before the Studio first does makes an
		// empty database. The vault must still open (#4252): without it, every deck stays in one tab's localStorage and
		// neither tab hears the other. The open here is queued before the Studio's own, so the database is made empty first.
		await profile.addInitScript(() => {
			const r = indexedDB.open('lattice-vault');
			r.onsuccess = () => r.result.close();
		});
		const a = await profile.newPage();
		await open(a);
		const id = await newDeck(a, 'Opened by name first');
		// In the vault, not in this tab's localStorage. Polled: a new deck is written to localStorage until the vault is
		// ready and the move takes it in after, so read once it raced the move on a loaded Edge (harness run 49586300732).
		await expect.poll(() => a.evaluate((k) => localStorage.getItem(k), `lattice-studio-src-${id}`), { timeout: 30_000, message: 'the vault did not open: the deck is in localStorage' }).toBeNull();
		const b = await profile.newPage();
		await open(b);
		expect(await activeId(b)).toBe(id);
		const second = sentence('typed in tab B, the database made empty first');
		await type(b, `\n- ${second}`);
		await expect.poll(() => deckEditorText(a), { timeout: 30_000 }).toContain(second);
	});

	// The owner's iPhone check of #4250: a deck made in tab A was missing from tab B's switcher until B reloaded. The
	// list is the tab's own state; it now re-reads when another tab rewrites the shared deck index.
	test('when one tab makes or deletes a deck, the other tab lists it or drops it', async ({ profile }) => {
		const a = await profile.newPage();
		await open(a);
		const b = await profile.newPage();
		await open(b);
		const listed = async (title: string) => {
			await deckSwitcher(b).click();
			const n = await b.getByRole('menuitem').filter({ hasText: title }).count();
			await b.keyboard.press('Escape');
			await expect(b.getByRole('menu')).toHaveCount(0);
			return n;
		};
		const said = sentence('a deck made in the other tab');
		await newDeck(a, 'Made in tab A', `- ${said}`);
		await expect.poll(() => listed('Made in tab A'), { timeout: 30_000 }).toBe(1);
		await newDeck(a, 'Gone from tab A');
		await expect.poll(() => listed('Gone from tab A'), { timeout: 30_000 }).toBe(1);
		await deleteDeck(a, 'Gone from tab A');
		await expect.poll(() => listed('Gone from tab A'), { timeout: 30_000 }).toBe(0);
		// The deck made in tab A opens in tab B with what A typed.
		await switchTo(b, 'Made in tab A');
		await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain(said);
	});

	// The owner's iPhone check of #4257: Compose in tab A did not show what tab B typed. A hidden tab keeps its focused
	// element, so Compose held the change back for a person who was not typing, until a blur that never came. Playwright
	// shows every page as visible and focused, so tab A is made "away" as a hidden tab reports it (the stub at the boundary).
	test('when another tab types, Compose in a tab left in the background shows it', async ({ profile }) => {
		const a = await profile.newPage();
		await open(a);
		const id = await newDeck(a, 'Compose in tab A');
		await saved(a);
		if (!(await a.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().isVisible())) await showEditor(a);
		await a.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
		await a.locator('.cs-host .ProseMirror').click();
		await a.evaluate(() => {
			Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
			document.hasFocus = () => false;
			document.dispatchEvent(new Event('visibilitychange'));
		});
		const b = await profile.newPage();
		await open(b);
		expect(await activeId(b)).toBe(id);
		const said = sentence('typed in tab B while tab A was away');
		await type(b, `\n- ${said}`);
		await saved(b);
		await expect.poll(() => a.locator('.cs-host').textContent(), { timeout: 30_000 }).toContain(said);
	});

	test('when storage is full: the person is told, and nothing stored is lost', async ({ profile, browserName }) => {
		const page = await profile.newPage();
		await open(page);
		const id = await newDeck(page, 'Full deck');
		const kept = sentence('storage filled up');
		await type(page, `\n- ${kept}`);
		await saved(page);
		// The deck must be in the vault: with no vault ("stopped: no-vault") it stays in localStorage, which neither the
		// quota cap nor the injected refusal touches, and the notice never comes. Fail here, by name (#4256: Edge's red).
		// Polled, not read once: a new deck is written to localStorage until the vault is ready, and the move takes it in
		// after, so on a loaded Edge it can still be there just after the save (the race #4252's test met there).
		await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), `lattice-studio-src-${id}`), { timeout: 30_000, message: 'the vault did not open: the deck is in localStorage' }).toBeNull();
		const before = await storedDecks(page);
		if (browserName === 'chromium') {
			// REAL: the origin's quota is set to exactly what it already uses, so the next vault write is refused.
			await capQuotaAtUsage(profile, page);
		} else {
			// INJECTED on WebKit and Firefox, which give Playwright no quota control (deck-vault.spec.ts measured it):
			// the vault index's writes throw QuotaExceededError.
			await page.evaluate(() => {
				const put = IDBObjectStore.prototype.put;
				IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
					if (this.transaction.db.name === 'lattice-vault') throw new DOMException('injected full disk', 'QuotaExceededError');
					return put.apply(this, args);
				};
			});
		}
		const refused = sentence('the disk was full');
		await type(page, `\n- ${refused} ${'more words '.repeat(25)}`);
		await expectNotice(page, /storage is full/, { timeout: 30_000 });
		// Told, and the typed text is still on screen to copy out.
		expect(await deckEditorText(page)).toContain(refused);
		// What the vault held is whole: the deck file still holds the last saved text, and every other deck is as it was.
		const now = await storedDecks(page);
		expect(now[`Decks/${id}.md`]).toBe(before[`Decks/${id}.md`]);
		await othersUnchanged(page, before, []);
	});
});
