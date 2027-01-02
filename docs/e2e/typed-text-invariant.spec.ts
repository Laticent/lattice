// @critical: type and keep the text
import { type BrowserContext, expect, type Page } from '@playwright/test';
import { capQuotaAtUsage } from './storage-quota';
import { deckSwitcher, expectNotice, waitForStudioPaint } from './studio-fixture';
import { activeId, appendLine, deckEditorText, neverSaved, newDeck, openVaultStudio as open, saved, savedText, showEditor, storedDecks, test, type } from './vault-profile';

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

/** A sentence no deck holds by chance, unique to the test. */
const sentence = (what: string) => `Typed before ${what}: ${test.info().project.name} ${test.info().repeatEachIndex}.`;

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

	// #4603: a deck that was never saved has no text in the vault or on a tab's shelf, so a tab must merge against the text
	// it OPENED. The test above saves the deck before tab B opens, so it never met this.
	async function twoTabsNeverSaved(profile: BrowserContext): Promise<{ a: Page; b: Page; shipped: string }> {
		const a = await profile.newPage();
		await open(a);
		const b = await profile.newPage();
		await open(b);
		await neverSaved(a, 'welcome');
		await neverSaved(b, 'welcome');
		const shipped = (await deckEditorText(a)) as string;
		expect(await deckEditorText(b)).toBe(shipped);
		return { a, b, shipped };
	}

	test('when two tabs open a deck that was never saved, and each types', async ({ profile }) => {
		const { a, b, shipped } = await twoTabsNeverSaved(profile);
		const first = sentence('typed first, in tab A');
		await appendLine(a, `\n- ${first}`);
		await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toBe(`${shipped}\n- ${first}`);
		const second = sentence('typed second, in tab B');
		await appendLine(b, `\n- ${second}`);
		await expect.poll(() => deckEditorText(a), { timeout: 30_000 }).toBe(`${shipped}\n- ${first}\n- ${second}`);
		await saved(a);
		await reload(a);
		await reload(b);
		for (const tab of [a, b]) await expect.poll(() => deckEditorText(tab), { timeout: 30_000 }).toBe(`${shipped}\n- ${first}\n- ${second}`);
	});

	test('when two tabs type at once into a deck that was never saved', async ({ profile }) => {
		const { a, b, shipped } = await twoTabsNeverSaved(profile);
		const first = sentence('typed at once, in tab A');
		const second = sentence('typed at once, in tab B');
		await Promise.all([appendLine(a, `\n- ${first}`), appendLine(b, `\n- ${second}`)]);
		// Each line once, in either order, and nothing the deck shipped with doubled or gone.
		const both = (t: string | null) => t === `${shipped}\n- ${first}\n- ${second}` || t === `${shipped}\n- ${second}\n- ${first}`;
		for (const tab of [a, b]) await expect.poll(async () => both(await deckEditorText(tab)), { timeout: 30_000 }).toBe(true);
		await saved(a);
		await reload(a);
		await reload(b);
		for (const tab of [a, b]) await expect.poll(async () => both(await deckEditorText(tab)), { timeout: 30_000 }).toBe(true);
	});

	test("when something opened the vault's database by name first, two tabs still share their saves", async ({ profile }) => {
		// A script or a test helper that opens `feybon-vault` with no version before the Studio first does makes an
		// empty database. The vault must still open (#4252): without it, every deck stays in one tab's localStorage and
		// neither tab hears the other. The open here is queued before the Studio's own, so the database is made empty first.
		await profile.addInitScript(() => {
			const r = indexedDB.open('feybon-vault');
			r.onsuccess = () => r.result.close();
		});
		const a = await profile.newPage();
		await open(a);
		const id = await newDeck(a, 'Opened by name first');
		// In the vault, not in this tab's localStorage. Polled: a new deck is written to localStorage until the vault is
		// ready and the move takes it in after, so read once it raced the move on a loaded Edge (harness run 49586300732).
		await expect.poll(() => a.evaluate((k) => localStorage.getItem(k), `feybon-studio-src-${id}`), { timeout: 30_000, message: 'the vault did not open: the deck is in localStorage' }).toBeNull();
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

	// The red behind :216 on #4534 (studio-smoke run 51852033083): two of tab A's saves reached tab B before B's read of the
	// first landed. The first read landed, and its text made B drop the last save, so B opened A's deck cut off. Under load
	// that order came by chance; here an e2e-only gate (deck-shelf-io `readGate`) holds B's first read until its second has
	// returned, so the order is the same on every run.
	test("when two of one tab's saves reach the other tab before its first read lands, the other tab opens the last", async ({ profile }) => {
		const a = await profile.newPage();
		await open(a);
		const b = await profile.newPage();
		await open(b);
		const id = await newDeck(a, 'Saved twice in tab A');
		await expect.poll(async () => {
			await deckSwitcher(b).click();
			const n = await b.getByRole('menuitem').filter({ hasText: 'Saved twice in tab A' }).count();
			await b.keyboard.press('Escape');
			await expect(b.getByRole('menu')).toHaveCount(0);
			return n;
		}, { timeout: 30_000 }).toBe(1);
		// Tab B's reads of the first save wait until a read of the last save has returned; then they are handled first, a
		// task before it: a turn of the event loop, not a duration. One save can reach tab B as more than one change, so
		// the gate goes by the text each read holds, not by how many reads came.
		const first = sentence('the first of two saves');
		const last = sentence('the last of two saves');
		await b.evaluate(([deck, one, two]) => {
			const held: (() => void)[] = [];
			const released: Promise<void>[] = [];
			const nextTask = () =>
				new Promise<void>((r) => {
					const c = new MessageChannel();
					c.port1.onmessage = () => r();
					c.port2.postMessage(0);
				});
			(window as unknown as { __studioReadGate?: (id: string, text: string | null) => Promise<void> | undefined }).__studioReadGate = (id, text) => {
				if (id !== deck || text === null) return undefined;
				if (text.includes(one) && !text.includes(two)) {
					const p = new Promise<void>((r) => held.push(r));
					released.push(p);
					return p;
				}
				if (!text.includes(two)) return undefined;
				for (const r of held.splice(0)) r();
				return Promise.all(released).then(nextTask);
			};
		}, [id, first, last]);
		await appendLine(a, `\n- ${first}`);
		await saved(a);
		await appendLine(a, `\n- ${last}`);
		await saved(a);
		await switchTo(b, 'Saved twice in tab A');
		await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain(last);
		expect(await deckEditorText(b)).toContain(first);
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

	// A deck still in localStorage moves into the vault as the Studio starts. A save that lands while it is copied makes the
	// move start over, and after three times it gave up until the next start (the red in "when storage is full" below).
	test('when typing goes on all through the move into the vault', async ({ profile }) => {
		const page = await profile.newPage();
		await page.addInitScript(() => localStorage.getItem('feybon-deck-storage') ?? localStorage.setItem('feybon-deck-storage', 'local'));
		await open(page);
		const id = await newDeck(page, 'Moving deck');
		const key = `feybon-studio-src-${id}`;
		// Each try of the move waits until a save has landed, as on a slow phone.
		await profile.addInitScript(
			({ deck, src }) => {
				// The next save wakes the move; `__pause` lets every later try go at once.
				const w = window as unknown as { __pause: () => void };
				let paused = false;
				const waiting: (() => void)[] = [];
				const wake = () => {
					for (const go of waiting.splice(0)) go();
				};
				w.__pause = () => {
					paused = true;
					wake();
				};
				const set = Storage.prototype.setItem;
				Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
					set.call(this, k, v);
					if (k === src) wake();
				};
				// On the prototype: WebKit can drop what is set on `navigator.locks` itself.
				const real = LockManager.prototype.request as (...args: unknown[]) => Promise<unknown>;
				LockManager.prototype.request = async function (this: LockManager, name: string, opts: LockOptions, fn: unknown) {
					if (name === `feybon-deck-doc:${deck}` && !paused && localStorage.getItem(src) !== null)
						await new Promise<void>((done) => waiting.push(done));
					return real.call(this, name, opts, fn);
				} as typeof LockManager.prototype.request;
			},
			{ deck: id, src: key },
		);
		await page.evaluate(() => localStorage.setItem('feybon-deck-storage', 'vault'));
		let gaveUp = false;
		page.on('console', (m) => {
			gaveUp ||= m.text().includes('its key changed during the move');
		});
		await reload(page);
		const lines: string[] = [];
		while (!gaveUp && lines.length < 40) {
			lines.push(sentence(`save ${lines.length + 1}`));
			await type(page, `\n- ${lines.at(-1)}`);
			await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toContain(lines.at(-1));
		}
		expect(gaveUp, 'the move never met a save in all its tries').toBe(true);
		await page.evaluate(() => (window as unknown as { __pause: () => void }).__pause());
		await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key), { timeout: 30_000, message: 'the deck stayed in localStorage' }).toBeNull();
		// The vault's file has every line, once.
		const found = async () => {
			const text = (await savedText(page)) ?? '';
			return lines.map((l) => text.split(l).length - 1);
		};
		await expect.poll(found, { timeout: 30_000 }).toEqual(lines.map(() => 1));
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
		await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), `feybon-studio-src-${id}`), { timeout: 30_000, message: 'the vault did not open: the deck is in localStorage' }).toBeNull();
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
					if (this.transaction.db.name === 'feybon-vault') throw new DOMException('injected full disk', 'QuotaExceededError');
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
