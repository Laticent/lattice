import { type BrowserContext, expect, type Page } from '@playwright/test';
import { activeId, appendLine, deckEditorText, edit, newDeck, openVaultStudio, pinFullTier, saved, storedDecks, switchDeck, test } from './vault-profile';

// TWO AND THREE TABS ON ONE DECK (#4617, #4660, #4661, #4728): every typed line ends up in the deck once, and a deleted
// line stays gone, when a tab's save is slow, or the tab is closed, reloaded or moved to another deck before it lands.
//
// A SLOW SAVE IS A HELD ONE. A tab's store asks for the vault's lock before every read and write. `hold` makes that tab
// wait before it asks, until `letGo`, so only its own work stands still, for as long as a step needs and on any machine.

test.describe.configure({ timeout: 180_000 });
const TAGS = '@crosswidth @webkit-tablet @gecko';
const ENGINES = ['desktop', 'webkit-tablet', 'gecko'];
test.beforeEach(async ({ profile }, info) => {
	test.skip(!ENGINES.includes(info.project.name), 'one project per engine');
	await pinFullTier(profile);
	await profile.addInitScript(() => {
		const w = window as unknown as { __held?: Promise<void> | null; __letGo?: () => void; __hold: () => void };
		w.__hold = () => {
			w.__held = new Promise<void>((go) => {
				w.__letGo = () => {
					w.__held = null;
					go();
				};
			});
		};
		if (sessionStorage.getItem('hold-from-start')) w.__hold();
		const locks = navigator.locks;
		const request = locks?.request.bind(locks) as ((...a: unknown[]) => Promise<unknown>) | undefined;
		if (request) {
			Object.defineProperty(locks, 'request', {
				value: async (name: string, ...rest: unknown[]) => {
					while (w.__held && name.startsWith('feybon-vault')) await w.__held;
					return request(name, ...rest);
				},
			});
		}
	});
});

const hold = (page: Page) => page.evaluate(() => (window as unknown as { __hold: () => void }).__hold());
const letGo = (page: Page) => page.evaluate(() => (window as unknown as { __letGo?: () => void }).__letGo?.());
/** The tab has given `line` to its save: it is in the browser's storage, or the vault's. */
const handedOver = (page: Page, line: string) =>
	expect
		.poll(() => page.evaluate((l) => [localStorage, sessionStorage].some((s) => (s.getItem('feybon-studio-boot-src') ?? s.getItem('feybon-studio-tab-boot-src') ?? '').includes(l)), line), {
			timeout: 30_000,
			message: `"${line}" was handed over to be saved`,
		})
		.toBe(true);
/** Type `line` at the end of the deck, and wait until the tab saves it. */
async function typed(page: Page, line: string): Promise<void> {
	await appendLine(page, `\n- ${line}\n`);
	await handedOver(page, line);
}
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
	const b = await tab(profile);
	await hold(a);
	await typed(a, 'from the closed tab');
	await a.close();
	await typed(b, 'from tab two');
	await ends(profile, [b], ['from the closed tab', 'from tab two', 'first line']);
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
