import { createHash } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { capQuotaAtUsage } from './storage-quota';
import { expectNotice, gotoStudio, waitForStudioPaint } from './studio-fixture';
import { liveVaultRecord } from './vault-index';
import { deckEditorText, onVault, test, type } from './vault-profile';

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
			const idx = JSON.parse(localStorage.getItem('lattice-studio-deck-index') || '[]');
			localStorage.setItem('lattice-studio-deck-index', JSON.stringify([{ id, title: 'Vault deck', builtin: false }, ...idx.filter((e: { id: string }) => e.id !== id)]));
			localStorage.setItem(`lattice-studio-src-${id}`, JSON.stringify(deck));
			localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: id, slideIndex: 0 }));
			sessionStorage.removeItem('lattice-studio-tab-deck'); // a seed is a new tab's state: no deck of its own (open-deck-per-tab)
		},
		{ id: ID, deck: DECK },
	);
	await page.reload();
	await waitForStudioPaint(page);
}
/** What each page logged about the move (deck-vault-move.ts `warnIfShort`), so a failure says which path it took. */
const moveLogs = new WeakMap<Page, string[]>();
function watchMove(page: Page): void {
	if (moveLogs.has(page)) return;
	const lines: string[] = [];
	moveLogs.set(page, lines);
	page.on('console', (m) => {
		if (m.text().startsWith('lattice: the deck move')) lines.push(m.text());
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
		.poll(() => ls(page, `lattice-studio-src-${ID}`), { timeout: 60_000 })
		.toBeNull()
		.catch((err: Error) => {
			throw new Error(`the deck is still in localStorage; the page logged: ${logged()}\n${err.message}`);
		});
	const idx = JSON.parse((await ls(page, 'lattice-studio-deck-index')) ?? '[]');
	expect(idx.find((e: { id: string }) => e.id === ID)?.vault).toBe(true);
}
/** Reload with the boot cache removed, so the text can only come from the vault. */
async function reloadFromVault(page: Page): Promise<void> {
	await page.evaluate(() => localStorage.removeItem('lattice-studio-boot-src'));
	await page.reload();
	await waitForStudioPaint(page);
}
/** True when the vault's record for the deck's file has the SHA-256 of the boot cache's text. */
const vaultHoldsCache = async (page: Page) => {
	const text = await bootCacheText(page);
	if (typeof text !== 'string') return false;
	return (await liveVaultRecord(page, `Decks/${ID}.md`))?.sha256 === createHash('sha256').update(text).digest('hex');
};
const bootCacheText = async (page: Page) => JSON.parse((await ls(page, 'lattice-studio-boot-src')) ?? 'null')?.text ?? null;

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
			({ id, deck }) => localStorage.setItem(`lattice-studio-src-${id}`, JSON.stringify(`${deck}- from an old tab\n`)),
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
		await page.evaluate(() => localStorage.setItem('lattice-deck-storage', 'local'));
		await page.reload();
		await waitForStudioPaint(page);
		await expect.poll(() => ls(page, `lattice-studio-src-${ID}`), { timeout: 60_000 }).toBe(JSON.stringify(DECK));
		const idx = JSON.parse((await ls(page, 'lattice-studio-deck-index')) ?? '[]');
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
					if (this.transaction.db.name === 'lattice-vault') throw new DOMException('injected full disk', 'QuotaExceededError');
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
