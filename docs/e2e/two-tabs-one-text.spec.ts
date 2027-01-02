import { type BrowserContext, expect, type Page } from '@playwright/test';
import { CHROME, deckSwitcher, expectNotice, openSection, openSlideSettings, setEditorContent, studioUndo, waitForStudioPaint } from './studio-fixture';
import { activeId, appendLine, deckEditorText, edit, newDeck, openVaultStudio, pinFullTier, saved, storedDecks, switchDeck, test } from './vault-profile';

// TWO AND THREE TABS ON ONE DECK (#4617, #4660, #4661, #4728): every typed line ends up in the deck once, and a deleted
// line stays gone, when a tab's save is slow, or the tab is closed, reloaded or moved to another deck before it lands.
//
// A SLOW SAVE IS A HELD ONE. A tab's store asks for the vault's lock before every read and write. `hold` makes that tab
// wait before it asks, until `letGo`, so only its own work stands still, for as long as a step needs and on any machine.
// `stopMidSave` stops it where it has just got a deck's lock, and it keeps that lock: a tab the system puts to sleep mid-save.

test.describe.configure({ timeout: 180_000 });
const TAGS = '@crosswidth @webkit-tablet @gecko';
const ENGINES = ['desktop', 'webkit-tablet', 'gecko'];
test.beforeEach(async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	await pinFullTier(profile);
	await profile.addInitScript(() => {
		const w = window as unknown as { __held?: Promise<void> | null; __letGo?: () => void; __hold: () => void; __pause: () => void; __paused?: boolean; __stopped?: boolean; __waits?: boolean; __deaf?: boolean };
		w.__hold = () => {
			w.__waits = w.__stopped = false;
			w.__held = new Promise<void>((go) => {
				w.__letGo = () => {
					w.__held = null;
					go();
				};
			});
		};
		w.__pause = () => {
			w.__paused = true;
		};
		if (sessionStorage.getItem('hold-from-start')) w.__hold();
		if (sessionStorage.getItem('pause-from-start')) w.__pause();
		// `__deaf`: this tab misses what other tabs say, as a tab the system stopped can.
		const listen = BroadcastChannel.prototype.addEventListener;
		BroadcastChannel.prototype.addEventListener = function (this: BroadcastChannel, type: string, fn: (e: MessageEvent) => void) {
			listen.call(this, type, ((e: MessageEvent) => (w.__deaf && type === 'message' ? undefined : fn(e))) as EventListener);
		} as typeof listen;
		window.addEventListener('storage', (e) => w.__deaf && e.stopImmediatePropagation(), true);
		const locks = navigator.locks;
		const request = locks?.request.bind(locks) as ((...a: unknown[]) => Promise<unknown>) | undefined;
		if (request) {
			Object.defineProperty(locks, 'request', {
				value: async (name: string, ...rest: unknown[]) => {
					while (w.__held && name.startsWith('feybon-vault')) {
						w.__waits = true;
						await w.__held;
					}
					const work = rest.pop() as (lock: unknown) => unknown;
					return request(name, ...rest, async (lock: unknown) => {
						if (lock && w.__paused && name.startsWith('feybon-deck-doc:')) {
							w.__paused = false;
							w.__hold();
							w.__stopped = true;
							await w.__held;
						}
						return work(lock);
					});
				},
			});
		}
	});
});

const hold = (page: Page) => page.evaluate(() => (window as unknown as { __hold: () => void }).__hold());
/** A tab files each edit as one of its own 4 s after its save, under the deck's lock too, and a hidden tab does not. So that
 *  `stopMidSave` stops a save and never that, the tab reads as hidden, and is not told so. */
const filesNothing = (page: Page) => page.evaluate(() => void Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
/** The tab stops for good, or until `letGo`, at its next save, with the deck's lock in its hands. */
const stopMidSave = async (page: Page) => {
	await filesNothing(page);
	await page.evaluate(() => (window as unknown as { __pause: () => void }).__pause());
};
const stopped = (page: Page) => expect.poll(() => page.evaluate(() => (window as unknown as { __stopped?: boolean }).__stopped === true), { timeout: 60_000 }).toBe(true);
const letGo = (page: Page) => page.evaluate(() => (window as unknown as { __letGo?: () => void }).__letGo?.());
/** The tab has given the text with `line` to its save: `saveSource` records the text's length in the same call. */
const handedOver = (page: Page, line: string) =>
	expect
		.poll(
			async () => {
				const text = (await deckEditorText(page)) ?? '';
				const length = await page.evaluate((id) => JSON.parse(localStorage.getItem('feybon-studio-list-titles') ?? '{}')[id ?? '']?.[0] as number | undefined, await activeId(page));
				return text.includes(line) && length === JSON.stringify(text).length;
			},
			{ timeout: 30_000, message: `"${line}" was handed over to be saved` },
		)
		.toBe(true);
/** The system stops the tab, hidden, and starts it again when it is back in front: what other tabs said meanwhile is lost. */
const deaf = async (page: Page, on: boolean) => {
	await page.evaluate((on) => {
		(window as unknown as { __deaf?: boolean }).__deaf = on;
	}, on);
	await shown(page, !on);
};
const shown = (page: Page, yes: boolean) =>
	page.evaluate((state) => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
		document.dispatchEvent(new Event('visibilitychange'));
	}, yes ? 'visible' : 'hidden');
/** Type `line` at the end of the deck, and wait until the tab saves it. In a held tab, that save must really stand still. */
async function typed(page: Page, line: string): Promise<void> {
	await appendLine(page, `\n- ${line}\n`);
	await handedOver(page, line);
	const heldBack = () =>
		page.evaluate(() => {
			const w = window as unknown as { __held?: object | null; __waits?: boolean; __stopped?: boolean };
			return !w.__held || w.__waits === true || w.__stopped === true; // before it asks for the vault, or inside its save
		});
	await expect.poll(heldBack, { message: `the save of "${line}" is held` }).toBe(true);
}
/** Whether deck `id` is still in its localStorage key: a new deck is, until the vault has been read (`newDeck` accepts it). */
const inKey = (page: Page, id: string) => page.evaluate((k) => localStorage.getItem(k) !== null, `feybon-studio-src-${id}`);
async function tab(profile: BrowserContext): Promise<Page> {
	const page = await profile.newPage();
	await openVaultStudio(page);
	return page;
}
/** Every open tab, then a new one, shows the saved deck, with each of `want` once and none of `gone`. */
async function ends(profile: BrowserContext, open: Page[], want: string[], gone: string[] = []): Promise<void> {
	const counts = (text: string) => Object.fromEntries([...want, ...gone].map((l) => [l, text.split('\n').filter((x) => x === `- ${l}`).length]));
	const right = Object.fromEntries([...want.map((l) => [l, 1]), ...gone.map((l) => [l, 0])]);
	for (const page of open) await saved(page);
	for (const page of open) await expect.poll(async () => counts((await deckEditorText(page)) ?? ''), { timeout: 45_000, message: 'an open tab' }).toEqual(right);
	const last = await tab(profile);
	await saved(last);
	expect(counts((await deckEditorText(last)) ?? ''), 'a new tab').toEqual(right);
}

/** `a` closes before its line is saved, beside a second tab that is typed in. */
async function closedBeside(profile: BrowserContext, a: Page): Promise<void> {
	const b = await tab(profile);
	await hold(a);
	await typed(a, 'from the closed tab');
	await a.close();
	await typed(b, 'from tab two');
	await ends(profile, [b], ['from the closed tab', 'from tab two', 'first line']);
}

test(`a second tab opens and is typed in while the first tab's save is still running ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Two');
	await hold(a);
	await typed(a, 'from tab one');
	const b = await tab(profile);
	await typed(b, 'from tab two');
	await letGo(a);
	await ends(profile, [a, b], ['from tab one', 'from tab two', 'first line']);
});

test(`a tab closed before its save lands, beside a tab that is typed in ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Two');
	await closedBeside(profile, a);
});

test(`one of three tabs closes before its save lands, as another opens (#4728) ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Three');
	const b = await tab(profile);
	await hold(a);
	await typed(a, 'from the closed tab');
	await typed(b, 'from tab two');
	const [c] = await Promise.all([tab(profile), a.close()]);
	await typed(c, 'from tab three');
	await ends(profile, [b, c], ['from the closed tab', 'from tab two', 'from tab three', 'first line']);
});

test(`a tab reloaded before its save lands, and typed in again at once ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Two');
	const b = await tab(profile);
	await hold(a);
	await typed(a, 'before the reload');
	await a.reload();
	await expect.poll(() => deckEditorText(a), { timeout: 30_000 }).toContain('first line');
	await typed(a, 'after the reload');
	await typed(b, 'from tab two');
	await ends(profile, [a, b], ['before the reload', 'after the reload', 'from tab two', 'first line']);
});

test(`typed in before the deck's files are read, then closed ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Two');
	const b = await tab(profile);
	await b.evaluate(() => sessionStorage.setItem('hold-from-start', '1'));
	await b.reload(); // its store stands still from the first moment
	await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain('first line');
	await typed(b, 'typed early');
	await b.close();
	await typed(a, 'from tab one');
	await ends(profile, [a], ['typed early', 'from tab one', 'first line']);
});

test(`moved to another deck before the save lands, then reloaded ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Other');
	await newDeck(a, 'Two');
	const two = await activeId(a);
	await hold(a);
	await typed(a, 'before the switch');
	await switchDeck(a, 'Other');
	await a.reload();
	await saved(a);
	const before = (await storedDecks(a))[`Decks/${two}.md`];
	expect(before).toBeTruthy();
	await switchDeck(a, 'Two');
	await typed(a, 'after the switch');
	await ends(profile, [a], ['before the switch', 'after the switch', 'first line']);
});

test(`a tab that missed what the others did shows it when it is in front again ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Two');
	const b = await tab(profile);
	const c = await tab(profile);
	await deaf(a, true);
	await typed(b, 'typed meanwhile');
	await saved(b);
	await b.close();
	await hold(c);
	await typed(c, 'from a closed tab'); // no other tab is there to save it
	await c.close();
	expect(await deckEditorText(a)).not.toContain('typed meanwhile');
	await deaf(a, false);
	await expect.poll(() => deckEditorText(a)).toContain('typed meanwhile');
	await expect.poll(() => deckEditorText(a)).toContain('from a closed tab');
	await typed(a, 'typed next');
	await ends(profile, [a], ['typed meanwhile', 'from a closed tab', 'typed next', 'first line']);
});

test(`a tab stopped in its save each time it hides still shows what the others typed ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Two');
	const b = await tab(profile);
	await stopMidSave(a);
	await typed(a, 'from tab one');
	await stopped(a);
	await shown(a, false); // it saves again as it hides, with nothing new
	await typed(b, 'from tab two');
	await stopMidSave(a); // and is stopped again, should it start another save
	await letGo(a);
	await expect.poll(() => deckEditorText(a)).toContain('from tab two');
	await a.evaluate(() => {
		(window as unknown as { __paused?: boolean }).__paused = false;
	});
	await letGo(a);
	await shown(a, true);
	await ends(profile, [a, b], ['from tab one', 'from tab two', 'first line']);
});

test(`a line another tab saved shows while this tab still has a save to make ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Two');
	await filesNothing(a); // or it can wait for the lock `b` stops with, ahead of the save this test stops
	const b = await tab(profile);
	await stopMidSave(b);
	await typed(b, 'from tab two');
	await stopped(b);
	await stopMidSave(a);
	await typed(a, 'one, being saved'); // its save waits for the other tab's
	await typed(a, 'two, to be saved'); // and this one for that
	await letGo(b);
	await stopped(a);
	await a.evaluate(() => {
		const w = window as unknown as { __letGo: () => void; __pause: () => void };
		w.__letGo();
		w.__pause(); // the first save ends, and the tab stops in the second
	});
	await expect.poll(() => deckEditorText(a)).toContain('from tab two');
	await letGo(a);
	await ends(profile, [a, b], ['from tab two', 'one, being saved', 'two, to be saved', 'first line']);
});

for (const [deck, title, text] of [['a new deck', 'Fresh', '# Fresh\n\n- only here\n'], ['a built-in deck', 'You tell the story', '']] as const)
	for (const next of ['a tab open on another deck', 'the next tab, on another deck'] as const)
		test(`${deck} closed before its first save is there in ${next} ${TAGS}`, async ({ profile }) => {
			const b = await tab(profile);
			await newDeck(b, 'Other');
			const other = await activeId(b);
			const a = await tab(profile);
			await hold(a);
			await deckSwitcher(a).click();
			await a.getByRole('menuitem', { name: text ? 'New deck' : title }).click();
			await expect.poll(() => activeId(a)).not.toBe(other);
			if (text) await setEditorContent(a, text);
			else await appendLine(a, '\n- only here\n');
			await handedOver(a, 'only here');
			let c = b;
			if (next !== 'a tab open on another deck') await b.close();
			await a.close();
			if (c.isClosed()) {
				c = await profile.newPage();
				await c.goto('/');
				// The startup copy holds the text too, until another deck is used: here it is gone.
				await c.evaluate((id) => {
					localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: id }));
					localStorage.removeItem('feybon-studio-boot-src');
				}, other);
				await openVaultStudio(c);
			}
			await appendLine(c, '\n- typed elsewhere\n');
			// It can take the page a moment to see that the tab closed; until then the Studio says to try again.
			await expect(async () => {
				await deckSwitcher(c).click();
				await c.getByRole('menu').getByRole('menuitem').filter({ hasText: title }).first().click();
				await expect.poll(() => deckEditorText(c), { timeout: 3000 }).toContain('only here');
			}).toPass({ timeout: 45_000 });
			await ends(profile, [c], ['only here']);
		});

// The deck opens on its saved text, while its undo history already ends at the line the reload cut off. The line then arrives,
// and the next key must be saved: the history once threw there, before the save (#4693). Under load this was 3 runs in 100.
test(`typed right after a cut-off line comes back into the open deck ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Other');
	await newDeck(a, 'Two');
	await hold(a);
	await typed(a, 'cut off');
	await switchDeck(a, 'Other');
	await a.evaluate(() => sessionStorage.setItem('pause-from-start', '1'));
	await a.reload();
	await stopped(a); // it is taking the cut-off line in, with the deck's lock in its hands
	await switchDeck(a, 'Two');
	expect(await deckEditorText(a)).not.toContain('cut off');
	await expect(a.getByRole('button', { name: /^Undo/ }).first(), 'the stored history is there').toBeEnabled();
	await letGo(a);
	await expect.poll(() => deckEditorText(a)).toContain('cut off');
	await typed(a, 'typed next');
	await ends(profile, [a], ['cut off', 'typed next', 'first line']);
});

test(`a line deleted in one tab while the other tab's save is still running ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Two');
	const b = await tab(profile);
	await hold(a);
	await typed(a, 'from tab one');
	await edit(b, { replace: '- first line', with: '- kept instead' });
	await handedOver(b, 'kept instead');
	await letGo(a);
	await ends(profile, [a, b], ['from tab one', 'kept instead'], ['first line']);
});

const rail = (page: Page, n: number) => page.locator('nav[aria-label="Slide navigator"] button[data-unit]').nth(n);
const typeOnTwo = async (page: Page, words: string) => {
	await rail(page, 1).click();
	await openSlideSettings(page);
	await openSection(page, CHROME.slideTab.notes);
	await page.getByLabel(/^Say \(voice.* for this slide$/).click();
	await page.keyboard.insertText(words);
};
const deleteTwo = async (page: Page) => {
	await rail(page, 1).click({ button: 'right' });
	await page.getByRole('menuitem', { name: /^Delete/ }).click();
};
/** The heading of each slide that holds `words`, in the text a tab shows. */
const slidesWith = async (page: Page, words: string) => ((await deckEditorText(page)) ?? '').split('\n---\n').filter((x) => x.includes(words)).map((x) => /^# .*/m.exec(x)?.[0]);

test(`words typed in a panel for a slide the other tab deletes wait, and go on one slide once ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'One', '- first line\n\n---\n\n# Two\n\n- second\n\n---\n\n# Three\n\n- third');
	const b = await tab(profile);
	const waiting = a.getByLabel(/^Say .* for a deleted slide$/);
	const both = async (words: string, on: string[]) => {
		for (const page of [a, b]) await expect.poll(() => slidesWith(page, words), { timeout: 45_000, message: `"${words}" is on ${on.join() || 'no slide'}` }).toEqual(on);
	};

	// The other tab deletes the slide while its panel is typed in, and takes that back. The words stay in the field and out of
	// the deck, also after a reload.
	await typeOnTwo(a, 'once more');
	await deleteTwo(b);
	await both('# Two', []);
	await expect(waiting).toHaveValue('once more');
	await studioUndo(b).click();
	await both('# Two', ['# Two']);
	await both('@say{once more}', []);
	await saved(a);
	await a.reload();
	await a.bringToFront();
	await waitForStudioPaint(a);
	await expect.poll(() => slidesWith(a, '# Three'), 'the page has the deck, and takes keys').toEqual(['# Three']);
	await rail(a, 0).click();
	await openSlideSettings(a);
	await openSection(a, CHROME.slideTab.notes);
	await a.getByRole('button', { name: 'Put on slide 2' }).click();
	await both('@say{once more}', ['# Two']);

	// Deleted for good: they go on the slide the person is on.
	await rail(a, 2).click();
	await rail(a, 1).click();
	await typeOnTwo(a, ' and again');
	await deleteTwo(b);
	await expect(waiting).toHaveValue('once more and again');
	await a.getByRole('button', { name: 'Put on this slide' }).click();
	await both('@say{once more and again}', ['# Three']);
	for (const page of [a, b]) await saved(page);
	const last = await tab(profile);
	expect(await slidesWith(last, '@say{'), 'a new tab').toEqual(['# Three']);
});

test(`a deck nobody saved before, typed in first in two tabs at once (#4660) ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	const b = await tab(profile);
	const lines = ((await deckEditorText(a)) ?? '').split('\n').length;
	await hold(a);
	await typed(a, 'from tab one');
	await typed(b, 'from tab two');
	await letGo(a);
	await ends(profile, [a, b], ['from tab one', 'from tab two']);
	expect(((await deckEditorText(b)) ?? '').split('\n').length, 'the shipped text is there once').toBeLessThan(lines + 10);
});

test(`a new deck with nothing in it yet, typed in by two tabs, one closed before its line is saved ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	const before = await activeId(a);
	await deckSwitcher(a).click();
	await a.getByRole('menuitem', { name: 'New deck' }).click();
	await expect.poll(() => activeId(a)).not.toBe(before);
	await saved(a);
	const b = await tab(profile);
	for (const page of [a, b]) await edit(page, { append: '' });
	expect(await deckEditorText(b)).toBe('');
	await hold(b);
	await typed(b, 'from the closed tab');
	await typed(a, 'from tab one');
	await b.close();
	await ends(profile, [a], ['from the closed tab', 'from tab one']);
});

test(`a built-in deck nobody saved, typed in by two tabs, one closed before its line is saved ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	const b = await tab(profile);
	expect(await activeId(b)).toBe(await activeId(a));
	await hold(b);
	await typed(b, 'from the closed tab');
	await b.close();
	await typed(a, 'from tab one');
	await ends(profile, [a], ['from the closed tab', 'from tab one']);
});

test(`a line begun in a new deck, the tab reloaded before it is saved, and typed on: one line ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	const before = await activeId(a);
	await hold(a);
	await deckSwitcher(a).click();
	await a.getByRole('menuitem', { name: 'New deck' }).click();
	await expect.poll(() => activeId(a)).not.toBe(before);
	await edit(a, { append: '- begun' });
	await handedOver(a, '- begun');
	await a.reload();
	await expect.poll(() => deckEditorText(a), { timeout: 30_000 }).toBe('- begun');
	await edit(a, { append: ' and typed on' });
	await handedOver(a, 'and typed on');
	await ends(profile, [a], ['begun and typed on'], ['begun']);
	expect(await deckEditorText(a)).toBe('- begun and typed on');
});

test(`one tab types on in the last line while the other puts a line above it: two lines, in their order ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Rows');
	const b = await tab(profile);
	for (const page of [a, b]) await hold(page);
	await edit(a, { append: ' goes on' });
	await handedOver(a, 'goes on');
	await edit(b, { before: '- first line', insert: '- above\n' });
	await handedOver(b, '- above');
	for (const page of [b, a]) await letGo(page);
	await ends(profile, [a, b], ['above', 'first line goes on'], ['first line']);
	for (const page of [a, b]) expect(await deckEditorText(page)).toBe('# Rows\n\n- above\n- first line goes on');
});

test(`a deck deleted and brought back while a closed tab's line was still waiting ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Stays');
	await newDeck(a, 'Doomed');
	const b = await tab(profile);
	await hold(a);
	await typed(a, 'from the closed tab');
	await a.close();
	await deckSwitcher(b).click();
	await b.locator('button[aria-label="Delete Doomed"]').dispatchEvent('click');
	await expectNotice(b, 'Deleted “Doomed”.');
	await b.evaluate(() => {
		const w = window as unknown as { __feybonNotices: { message: string; press?: (label: string) => void }[] };
		w.__feybonNotices.findLast((n) => n.message === 'Deleted “Doomed”.')?.press?.('Undo');
	});
	await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain('# Doomed');
	await typed(b, 'after the Undo');
	await ends(profile, [b], ['from the closed tab', 'after the Undo', 'first line']);
});

test(`two tabs type in a new deck before the browser has read its store ${TAGS}`, async ({ profile }) => {
	// The store's own script is slow to arrive, so neither tab knows yet that it has a vault.
	let arrives = () => {};
	const script = new Promise<void>((go) => {
		arrives = go;
	});
	await profile.route(/\/deck-vault\.[^/]*\.js$/, (route) => script.then(() => route.continue()));
	const a = await tab(profile);
	const id = await newDeck(a, 'Two');
	const b = await tab(profile);
	await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain('first line');
	await typed(b, 'from tab two');
	expect(await inKey(a, id), 'the deck is still in its key').toBe(true);
	await typed(a, 'from tab one'); // typed on the text without tab two's line
	arrives();
	await ends(profile, [a, b], ['from tab one', 'from tab two', 'first line']);
	expect(await inKey(a, id), 'the deck is in the vault').toBe(false);
});

test(`the browser's storage is full: a line typed, then a reload before the save lands ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	const id = await newDeck(a, 'Full');
	await expect.poll(() => inKey(a, id), { timeout: 60_000, message: 'the deck is in the vault' }).toBe(false);
	await a.evaluate(() => {
		for (let size = 1 << 20; size >= 1; size >>= 1)
			for (let i = 0; ; i++) {
				try {
					localStorage.setItem(`filler-${size}-${i}`, 'x'.repeat(size));
				} catch {
					break;
				}
			}
	});
	await hold(a);
	await appendLine(a, '\n- typed with no room\n');
	await expect
		.poll(() => a.evaluate(() => [localStorage, sessionStorage].some((s) => Object.keys(s).some((k) => k.startsWith('feybon-studio-') && (s.getItem(k) ?? '').includes('typed with no room')))), { timeout: 30_000 })
		.toBe(true);
	await a.reload();
	await a.evaluate(() => {
		for (const k of Object.keys(localStorage)) if (k.startsWith('filler-')) localStorage.removeItem(k);
	});
	await ends(profile, [a], ['typed with no room', 'first line']);
});

for (const then of ['one more line is typed', 'the page is reloaded', 'the tab is closed'])
	test(`a save refused for want of room, another tab saves the deck, and ${then} ${TAGS}`, async ({ profile }) => {
		const a = await tab(profile);
		await newDeck(a, 'No room');
		const b = await tab(profile);
		await a.evaluate(() => {
			const w = window as unknown as { __full: boolean; __refused: number };
			const put = IDBObjectStore.prototype.put;
			w.__full = true;
			w.__refused = 0;
			IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
				if (w.__full && this.transaction.db.name === 'feybon-vault') {
					w.__refused++;
					throw new DOMException('injected full disk', 'QuotaExceededError');
				}
				return put.apply(this, args);
			};
		});
		await typed(a, 'with no room');
		await expect.poll(() => a.evaluate(() => (window as unknown as { __refused: number }).__refused)).toBeGreaterThan(0);
		await typed(b, 'from the other tab');
		await saved(b);
		const lines = ['with no room', 'from the other tab', 'first line'];
		// The line stays on the screen through the other tab's save, which this tab hears: each refused write since is it trying to land both.
		const tries = await a.evaluate(() => (window as unknown as { __refused: number }).__refused);
		await edit(b, { append: '\n- and one more\n' });
		await saved(b);
		await expect.poll(() => a.evaluate(() => (window as unknown as { __refused: number }).__refused)).toBeGreaterThan(tries);
		expect(await deckEditorText(a)).toContain('- with no room');
		if (then === 'the tab is closed') await a.close();
		else {
			await a.evaluate(() => {
				(window as unknown as { __full: boolean }).__full = false;
			});
			if (then === 'the page is reloaded') await a.reload();
			else {
				await typed(a, 'typed next');
				lines.push('typed next');
			}
		}
		await ends(profile, then === 'the tab is closed' ? [b] : [a, b], [...lines, 'and one more']);
	});

test(`a deck with a 700 KB picture in its text, closed before the save lands ${TAGS}`, async ({ profile }) => {
	const a = await tab(profile);
	await newDeck(a, 'Big');
	await setEditorContent(a, `# Big\n\n- first line\n\n![a](data:image/png;base64,${'iVBORw0KGgoAAAAN'.repeat(45_000)})\n`);
	await saved(a);
	await closedBeside(profile, a);
});

test(`a deck moved from localStorage into the vault while it is typed in, open in a second tab too ${TAGS}`, async ({ profile }) => {
	const a = await profile.newPage();
	await a.addInitScript(() => localStorage.getItem('feybon-deck-storage') ?? localStorage.setItem('feybon-deck-storage', 'local'));
	await openVaultStudio(a);
	const id = await newDeck(a, 'Moved');
	await a.evaluate(() => {
		localStorage.setItem('feybon-deck-storage', 'vault');
		sessionStorage.setItem('hold-from-start', 'yes');
	});
	await a.reload();
	await waitForStudioPaint(a);
	// This tab does the move: it has the move's lock before the second tab opens.
	const moving = () => a.evaluate(async () => !!(await navigator.locks.query()).held?.some((l) => l.name === 'feybon-media-move'));
	await expect.poll(moving, { timeout: 60_000 }).toBe(true);
	const b = await tab(profile);
	await typed(a, 'typed before the move');
	expect(await inKey(a, id)).toBe(true);
	await letGo(a);
	await expect.poll(() => inKey(a, id), { timeout: 60_000 }).toBe(false);
	await typed(b, 'from the second tab');
	await saved(b);
	await ends(profile, [a, b], ['typed before the move', 'from the second tab', 'first line']);
});

for (const wakes of [true, false])
	test(`a tab paused in the middle of its save, beside one that is typed in, ${wakes ? 'and woken later' : 'then closed without waking'} ${TAGS}`, async ({ profile }) => {
		const a = await tab(profile);
		await newDeck(a, 'Paused');
		const b = await tab(profile);
		await stopMidSave(a);
		await typed(a, 'from the paused tab');
		await stopped(a);
		await typed(b, 'beside it');
		const c = await tab(profile);
		await typed(c, 'from a third tab');
		await b.close();
		if (wakes) await letGo(a);
		else await a.close();
		await ends(profile, wakes ? [a, c] : [c], ['from the paused tab', 'beside it', 'from a third tab', 'first line']);
	});
