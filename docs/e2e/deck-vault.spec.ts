import { createHash } from 'node:crypto';
import { type BrowserContext, expect, type Page } from '@playwright/test';
import { DECKS } from '../src/components/studio/decks';
import { capQuotaAtUsage } from './storage-quota';
import { expectNotice, gotoStudio, reloadAsNewTab, waitForStudioPaint } from './studio-fixture';
import { liveVaultRecord } from './vault-index';
import { appendLine, deckEditorText, edit, neverSaved, onVault, openVaultStudio, saved, showEditor, switchDeck, test, type } from './vault-profile';

// Vault slice 3 on real engines: deck text moves from localStorage into the storage vault, survives a reload from
// the vault alone, merges across two tabs, moves back on the undo path, and a full disk shows a notice
// (engineering/decisions/2026-11-28-vault-slice-3-as-built.md). Every wait is on a signal (#32).
//
// A PERSISTENT PROFILE PER TEST (vault-profile.ts): WebKit refuses OPFS in an ephemeral context.
// The full disk is REAL on Chromium (a CDP quota override) and INJECTED on WebKit and Firefox (see that test).
// `webkit-phone` is Linux WebKit at an iPhone's size, NOT iOS: iOS Safari stays UNVERIFIED.

test.describe.configure({ timeout: 180_000 });

const ID = 'e2e-vault';
const DECK = '# Vault deck\n\n- first line\n';
const ls = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);

/** A deck stored the pre-slice-3 way, opened as the active deck; the move takes it in on this load. */
async function seedLegacyDeck(page: Page): Promise<void> {
	watchMove(page);
	await onVault(page);
	await gotoStudio(page);
	await page.evaluate(
		({ id, deck }) => {
			const idx = JSON.parse(localStorage.getItem('feybon-studio-deck-index') || '[]');
			localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id, title: 'Vault deck', builtin: false }, ...idx.filter((e: { id: string }) => e.id !== id)]));
			localStorage.setItem(`feybon-studio-src-${id}`, JSON.stringify(deck));
		},
		{ id: ID, deck: DECK },
	);
	await reloadAsNewTab(page, ID);
}
/** What each page logged about the move (deck-vault-move.ts `warnIfShort`), so a failure says which path it took. */
const moveLogs = new WeakMap<Page, string[]>();
function watchMove(page: Page): void {
	if (moveLogs.has(page)) return;
	const lines: string[] = [];
	moveLogs.set(page, lines);
	page.on('console', (m) => {
		if (m.text().startsWith('feybon: the deck move')) lines.push(m.text());
	});
}
/** The move has taken the deck in: its key is gone and the index marks it. */
async function moved(page: Page): Promise<void> {
	// The key stays when the vault never opened ("stopped: no-vault", #4256), when a deck failed (each names its cause:
	// a save landed, a different read-back, a failed write), or when the move never finished (no line at all). The
	// failure quotes what the page logged instead of guessing (#33: ":148 pre-slice-3" failed here once, untraced).
	// No line: the move found nothing to move (the index does not list the deck) or never finished (still waiting on
	// the storage lock, or still running). A throw names itself ("stopped: threw").
	const logged = () => moveLogs.get(page)?.join(' | ') || 'no move warning: the move found nothing to move, or never finished (still waiting on the storage lock, or still running)';
	await expect
		.poll(() => ls(page, `feybon-studio-src-${ID}`), { timeout: 60_000 })
		.toBeNull()
		.catch((err: Error) => {
			throw new Error(`the deck is still in localStorage; the page logged: ${logged()}\n${err.message}`);
		});
	const idx = JSON.parse((await ls(page, 'feybon-studio-deck-index')) ?? '[]');
	expect(idx.find((e: { id: string }) => e.id === ID)?.vault).toBe(true);
}
/** Reload with the boot cache removed, so the text can only come from the vault. */
async function reloadFromVault(page: Page): Promise<void> {
	await page.evaluate(() => localStorage.removeItem('feybon-studio-boot-src'));
	await page.reload();
	await waitForStudioPaint(page);
}
/** True when the vault's record for the deck's file has the SHA-256 of the boot cache's text. */
const vaultHoldsCache = async (page: Page) => {
	const text = await bootCacheText(page);
	if (typeof text !== 'string') return false;
	return (await liveVaultRecord(page, `Decks/${ID}.md`))?.sha256 === createHash('sha256').update(text).digest('hex');
};
const bootCacheText = async (page: Page) => JSON.parse((await ls(page, 'feybon-studio-boot-src')) ?? 'null')?.text ?? null;

test.describe('decks in the storage vault @crosswidth @webkit-phone @gecko', () => {
	test('the move takes a deck in, and an edit survives a reload from the vault alone', async ({ profile }) => {
		const page = await profile.newPage();
		await seedLegacyDeck(page);
		await moved(page);
		await reloadFromVault(page);
		await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('- first line');
		await type(page, '\n- typed after the move');
		// The boot cache is written in the same moment as the save; then the vault write lands.
		await expect.poll(() => bootCacheText(page)).toContain('typed after the move');
		// The signal that the vault holds it: the index record for Decks/<id>.md carries the cached text's SHA-256.
		await expect.poll(() => vaultHoldsCache(page), { timeout: 30_000 }).toBe(true);
		await reloadFromVault(page);
		await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('- typed after the move');
	});

	test('two tabs: an edit in one reaches the other, merged', async ({ profile }) => {
		const a = await profile.newPage();
		await seedLegacyDeck(a);
		await moved(a);
		const b = await profile.newPage();
		await onVault(b);
		await gotoStudio(b);
		await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain('- first line');
		await type(a, '\n- from tab A');
		await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toContain('- from tab A');
		await type(b, '\n- from tab B');
		await expect.poll(() => deckEditorText(a), { timeout: 30_000 }).toContain('- from tab B');
		expect(await deckEditorText(a)).toContain('- from tab A');
	});

	test('a pre-slice-3 tab that writes the old key after the move wins the next read, and moves in', async ({ profile }) => {
		const page = await profile.newPage();
		await seedLegacyDeck(page);
		await moved(page);
		// A tab still on the old code saves into the key it knows: main's last-save-wins, carried on the card.
		await page.evaluate(
			({ id, deck }) => localStorage.setItem(`feybon-studio-src-${id}`, JSON.stringify(`${deck}- from an old tab\n`)),
			{ id: ID, deck: DECK },
		);
		await page.reload();
		await waitForStudioPaint(page);
		await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('- from an old tab');
		await moved(page); // the next move takes the key in as a save
		await reloadFromVault(page);
		await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('- from an old tab');
	});

	test('the move-back puts the deck in its key again, read back', async ({ profile }) => {
		const page = await profile.newPage();
		await seedLegacyDeck(page);
		await moved(page);
		await page.evaluate(() => localStorage.setItem('feybon-deck-storage', 'local'));
		await page.reload();
		await waitForStudioPaint(page);
		await expect.poll(() => ls(page, `feybon-studio-src-${ID}`), { timeout: 60_000 }).toBe(JSON.stringify(DECK));
		const idx = JSON.parse((await ls(page, 'feybon-studio-deck-index')) ?? '[]');
		expect(idx.find((e: { id: string }) => e.id === ID)?.vault).toBeUndefined();
		await page.reload();
		await waitForStudioPaint(page);
		await expect.poll(() => deckEditorText(page), { timeout: 30_000 }).toContain('- first line');
	});

	test('a full disk shows a notice', async ({ profile, browserName }) => {
		const page = await profile.newPage();
		await seedLegacyDeck(page);
		await moved(page);
		if (browserName === 'chromium') {
			// REAL: the origin's quota is set to exactly what it already uses, so the next vault write is refused.
			await capQuotaAtUsage(profile, page);
		} else {
			// INJECTED on WebKit and Firefox: neither gives Playwright a quota control. Firefox keeps a 10 GiB quota whatever
			// `dom.quotaManager.temporaryStorage.fixedLimit` says (measured 2026-11-28, three profiles), so the vault index's
			// writes throw QuotaExceededError instead.
			await page.evaluate(() => {
				const put = IDBObjectStore.prototype.put;
				IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
					if (this.transaction.db.name === 'feybon-vault') throw new DOMException('injected full disk', 'QuotaExceededError');
					return put.apply(this, args);
				};
			});
		}
		// Any vault write trips it, so a short edit does: a 4,000-character line typed key by key outran the test's
		// timeout on Firefox under load (#33, the repeat run's root cause).
		await type(page, `\n- ${'a line to save '.repeat(25)}`);
		await expectNotice(page, /storage is full/, { timeout: 30_000 });
	});
});

/** `n` tabs on the built-in deck `id`, never saved; and the text they all show. */
async function tabsOn(profile: BrowserContext, n: number, id = 'welcome', title = ''): Promise<{ tabs: Page[]; shipped: string }> {
	const tabs: Page[] = [];
	for (let i = 0; i < n; i++) {
		const page = await profile.newPage();
		await openVaultStudio(page);
		if (title) await switchDeck(page, title);
		await neverSaved(page, id);
		tabs.push(page);
	}
	const shipped = (await deckEditorText(tabs[0])) as string;
	for (const page of tabs) expect(await deckEditorText(page)).toBe(shipped);
	return { tabs, shipped };
}
/** Every tab shows `shipped` with each of `lines` added at its end once, in one order, now and after its reload. */
async function allHold(tabs: Page[], shipped: string, lines: string[]): Promise<void> {
	const added = async (page: Page) => {
		const text = (await deckEditorText(page)) ?? '';
		return text.startsWith(shipped) ? text.slice(shipped.length).split('\n').filter(Boolean).sort() : text;
	};
	const want = [...lines].sort();
	for (const page of tabs) await expect.poll(() => added(page), { timeout: 30_000 }).toEqual(want);
	await saved(tabs[0]);
	for (const page of tabs) {
		await page.reload();
		await waitForStudioPaint(page);
		await showEditor(page);
		await expect.poll(() => added(page), { timeout: 30_000 }).toEqual(want);
	}
}

// #4603: a built-in deck nothing has saved yet, open in more than one tab. The two everyday cases (one tab, then the other;
// both at once) are in typed-text-invariant.spec.ts, on every PR; these are the rest.
test.describe('a deck that was never saved, open in several tabs @crosswidth @webkit-phone @gecko', () => {
	for (const [id, title] of DECKS.filter((d) => d.id !== 'welcome').map((d) => [d.id, d.title] as const))
		test(`the built-in ${id} keeps what two tabs type`, async ({ profile }) => {
			const { tabs, shipped } = await tabsOn(profile, 2, id, title);
			await appendLine(tabs[0], '\n- from tab A');
			await expect.poll(() => deckEditorText(tabs[1]), { timeout: 30_000 }).toContain('- from tab A');
			await appendLine(tabs[1], '\n- from tab B');
			await allHold(tabs, shipped, ['- from tab A', '- from tab B']);
		});

	test('three tabs typing at once keep all three lines', async ({ profile }) => {
		const { tabs, shipped } = await tabsOn(profile, 3);
		const lines = ['- from tab A', '- from tab B', '- from tab C'];
		await Promise.all(tabs.map((page, i) => appendLine(page, `\n${lines[i]}`)));
		await allHold(tabs, shipped, lines);
	});

	test('the same line changed in two tabs at once keeps both versions of it', async ({ profile }) => {
		// The merge works by line: each tab's change deletes the old line and adds its own, so both stand, for the person
		// to choose. A deck saved before merges the same way.
		const { tabs } = await tabsOn(profile, 2);
		const line = '## Where to start.';
		await Promise.all([edit(tabs[0], { replace: line, with: '## Where to start, said A.' }), edit(tabs[1], { replace: line, with: '## Where to start, said B.' })]);
		for (const page of tabs)
			await expect.poll(async () => ((await deckEditorText(page)) ?? '').split('\n').filter((l) => l.startsWith('## Where to start')).sort(), { timeout: 30_000 }).toEqual(['## Where to start, said A.', '## Where to start, said B.']);
	});

	test('a tab that typed and closed: what it saved is kept when the other tab types', async ({ profile }) => {
		const { tabs, shipped } = await tabsOn(profile, 2);
		await appendLine(tabs[0], '\n- from tab A');
		await saved(tabs[0]);
		await tabs[0].close();
		await appendLine(tabs[1], '\n- from tab B');
		await allHold([tabs[1]], shipped, ['- from tab A', '- from tab B']);
	});

	test('Undo takes back this tab\'s own line and keeps the other tab\'s', async ({ profile }) => {
		const { tabs, shipped } = await tabsOn(profile, 2);
		await appendLine(tabs[0], '\n- from tab A');
		await expect.poll(() => deckEditorText(tabs[1]), { timeout: 30_000 }).toBe(`${shipped}\n- from tab A`);
		await appendLine(tabs[1], '\n- from tab B');
		await expect.poll(() => deckEditorText(tabs[0]), { timeout: 30_000 }).toBe(`${shipped}\n- from tab A\n- from tab B`);
		await tabs[1].getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).first().click();
		await allHold(tabs, shipped, ['- from tab A']);
	});
});

/** The texts Version history keeps from closed tabs, read from its store (checkpoint-store.ts). */
const closedTabVersions = (page: Page): Promise<string[]> =>
	page.evaluate(
		() =>
			new Promise<string[]>((resolve, reject) => {
				const open = indexedDB.open('feybon-studio-versions');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const all = open.result.transaction('checkpoints').objectStore('checkpoints').getAll();
					all.onerror = () => reject(all.error);
					all.onsuccess = () => {
						open.result.close();
						resolve((all.result as { label: string; source: string }[]).filter((c) => c.label === 'Text from a closed tab').map((c) => c.source));
					};
				};
			}),
	);

// #4617: a tab closed before its autosave leaves its last line only in the startup copy every tab shares. A tab already
// open never reads that copy, and its next save overwrites it, so the closing tab leaves the text for it to take. When the
// deck changed in that same moment, the text goes to Version history instead (merging both is #4617's later half). The save is cut off by the close, so nothing here waits
// for one: the close follows the keystroke at once, as a person's Ctrl+W can.
test.describe('a tab closed right after typing keeps its line @crosswidth @webkit-phone @gecko', () => {
	const [A, B] = ['- from the closed tab', '- from tab B'];
	for (const kind of ['saved before', 'never saved'] as const) {
		/** Two tabs on one deck of this kind, both showing `shipped`. */
		async function twoTabs(profile: BrowserContext): Promise<{ a: Page; b: Page; shipped: string }> {
			const { tabs: [a, b], shipped } = await tabsOn(profile, 2);
			if (kind === 'never saved') return { a, b, shipped };
			await appendLine(a, '\n- saved before');
			await saved(a);
			await expect.poll(() => deckEditorText(b), { timeout: 30_000 }).toBe(`${shipped}\n- saved before`);
			return { a, b, shipped: `${shipped}\n- saved before` };
		}

		test(`a deck ${kind}: the other tab types next`, async ({ profile }) => {
			const { a, b, shipped } = await twoTabs(profile);
			await appendLine(a, `\n${A}`);
			await a.close();
			await appendLine(b, `\n${B}`);
			await allHold([b], shipped, [A, B]);
		});

		test(`a deck ${kind}: the other tab has typed too, not saved yet`, async ({ profile }) => {
			const { a, b, shipped } = await twoTabs(profile);
			await Promise.all([appendLine(a, `\n${A}`), appendLine(b, `\n${B}`)]);
			await a.close();
			await allHold([b], shipped, [A, B]);
		});

		test(`a deck ${kind}: both tabs close together, and each line is in the deck or in Version history`, async ({ profile }) => {
			const { a, b } = await twoTabs(profile);
			await Promise.all([appendLine(a, `\n${A}`), appendLine(b, `\n${B}`)]);
			await Promise.all([a.close(), b.close()]);
			const next = await profile.newPage();
			await openVaultStudio(next);
			const places = async () => [(await deckEditorText(next)) ?? '', ...(await closedTabVersions(next))];
			for (const line of [A, B]) await expect.poll(async () => (await places()).some((t) => t.split('\n').includes(line)), { timeout: 30_000 }).toBe(true);
			// Never both copies of one line in the deck.
			for (const line of [A, B]) expect(((await deckEditorText(next)) ?? '').split('\n').filter((l) => l === line).length).toBeLessThanOrEqual(1);
		});
	}
});
