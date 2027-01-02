// @vitest-environment node
// EACH TAB'S OWN BOOT TEXT (followups.d/4344-p1, now deleted; engineering/decisions/2026-11-28-vault-slice-3-as-built.md). The shared boot cache follows the deck last used in any tab; a tab whose
// own deck is another one caches that deck's text in sessionStorage, so its reload paints it at once and replays a save
// the reload cut off. One slot per tab: bounded by the tabs open, dropped with its deck.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { hydrate } from './deck-shelf-io';
import { deckPath } from './deck-vault';
import { moveDecksIntoVault } from './deck-vault-move';
import { pinStudioVault } from './media-vault';
import { BOOT_CACHE_MAX, BOOT_SRC_LS, decksReady, deckVaultSettled, loadDeckList, loadSource, purgeDeckDelete, resetShelfForTests, restoreDeckDelete, SRC_PREFIX, saveActiveDeck, saveSource, shelfInternals, stageDeckDelete, TAB_BOOT_SRC_SS, TAB_SLOT_EAGER_MAX } from './studio-store';

const mem = installMemoryStorage();
const tab = installMemoryStorage('sessionStorage');

const INDEX = 'feybon-studio-deck-index';
const ACTIVE = 'feybon-studio-active';
const deckA = '---\nsize: square\n---\n# Alpha\n\n- one\n';
const deckB = '# Beta\n\n- two\n';
let vault: VaultHandle;
const text = async (path: string) => (await vault.read(path)).text();
const slot = () => JSON.parse(tab.get(TAB_BOOT_SRC_SS) ?? 'null') as { id: string; text: string; base?: string } | null;
const shared = () => JSON.parse(mem.get(BOOT_SRC_LS) ?? 'null') as { id: string; text: string } | null;

/** A reload of this tab: memory goes; localStorage, this tab's sessionStorage and the vault stay. */
function reload(): void {
	resetShelfForTests();
	shelfInternals.resetTabDeck();
}
/** Tab C switches to deck B: the shared "deck last used" key and the shared slot move to B, and this tab hears it (the
 *  `storage` event); this tab stays on deck A. */
function otherTabSwitchesToB(): void {
	const oldValue = mem.get(ACTIVE) ?? null;
	const newValue = JSON.stringify({ deckId: 'deck-b', slideIndex: 0 });
	mem.set(ACTIVE, newValue);
	mem.set(BOOT_SRC_LS, JSON.stringify({ id: 'deck-b', text: deckB }));
	shelfInternals.heardActive({ key: ACTIVE, oldValue, newValue });
}
/** A deck past `TAB_SLOT_EAGER_MAX`: while it is the last used, a save writes the shared slot alone. */
const big = (line: string) => `${deckA}<!-- ${'x'.repeat(TAB_SLOT_EAGER_MAX)} -->\n- ${line}\n`;

/** Run `save` while every vault write hangs, as a reload cuts it off: returns once the save's first write is reached. */
async function cutOff(save: () => void): Promise<void> {
	const realWrite = vault.write.bind(vault);
	let hit!: () => void;
	const reached = new Promise<void>((r) => {
		hit = r;
	});
	vault.write = (() => {
		hit();
		return new Promise(() => {});
	}) as never;
	save();
	await reached;
	vault.write = realWrite;
}

beforeEach(async () => {
	mem.clear();
	tab.clear();
	vault = await openMemoryVault();
	pinStudioVault(vault as never);
	reload();
	mem.set(INDEX, JSON.stringify([{ id: 'deck-a', title: 'Alpha', builtin: false }, { id: 'deck-b', title: 'Beta', builtin: false }]));
	mem.set(SRC_PREFIX + 'deck-a', JSON.stringify(deckA));
	mem.set(SRC_PREFIX + 'deck-b', JSON.stringify(deckB));
	saveActiveDeck('deck-a', 0);
	await moveDecksIntoVault({ pack: async () => new Blob(['zip']) });
	await decksReady();
});
afterEach(async () => {
	await deckVaultSettled();
	pinStudioVault(undefined);
});

describe("each tab's own boot text", () => {
	it('caches this tab’s deck in its own slot while another tab’s deck is the last used, and leaves the shared slot alone', async () => {
		otherTabSwitchesToB();
		expect(saveSource('deck-a', `${deckA}- typed here\n`, { fromShell: true })).toBe(true);
		expect(slot()).toMatchObject({ id: 'deck-a', text: `${deckA}- typed here\n` }); // synchronous, before any vault write
		expect(shared()).toEqual({ id: 'deck-b', text: deckB });
	});

	it('a reload cut off mid-save paints the edit at once and replays it into the vault', async () => {
		otherTabSwitchesToB();
		const edit = `${deckA}- cut off by the reload\n`;
		await cutOff(() => saveSource('deck-a', edit, { fromShell: true }));
		reload();
		expect(loadSource('deck-a'), 'the boot deck has its text before the vault is read').toBe(edit);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(edit);
	});

	it('with no slot of its own, the reload waits for the vault, and the cut-off edit is there from its record (the shared slot is deck B)', async () => {
		otherTabSwitchesToB();
		await cutOff(() => saveSource('deck-a', `${deckA}- cut off by the reload\n`, { fromShell: true }));
		tab.delete(TAB_BOOT_SRC_SS); // main's storage: one slot per origin
		reload();
		expect(loadSource('deck-a')).toBeNull();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- cut off by the reload\n`);
	});

	it('a small deck that is also the last used is in both slots, so a tab frozen mid-save keeps its edit without the event', () => {
		saveSource('deck-a', `${deckA}- a\n`, { fromShell: true });
		expect(slot()).toMatchObject({ id: 'deck-a', text: `${deckA}- a\n` });
		expect(shared()).toMatchObject({ id: 'deck-a', text: `${deckA}- a\n` });
	});

	it('one sessionStorage write less per save for a big deck that is also the last used: the shared slot alone holds it', () => {
		saveSource('deck-a', `${deckA}- a\n`, { fromShell: true });
		saveSource('deck-a', big('a'), { fromShell: true });
		expect(slot(), 'no older copy stays').toBeNull();
		expect(shared()).toMatchObject({ id: 'deck-a', text: big('a') });
	});

	it('a 300 KB text pasted before the deck’s doc is open is still in the slot: how it was made would hold it a second time', () => {
		reload();
		const pasted = `${deckA}<!-- ${'x'.repeat(300 * 1024)} -->\n`;
		saveSource('deck-a', pasted, { fromShell: true });
		expect(shared()).toMatchObject({ id: 'deck-a', text: pasted });
	});

	it('holds one deck: the slot takes this tab’s deck when another tab switches, and moves when this tab switches', () => {
		saveSource('deck-a', big('a'), { fromShell: true });
		otherTabSwitchesToB();
		expect(slot()).toMatchObject({ id: 'deck-a', text: big('a') });
		saveActiveDeck('deck-b', 0); // this tab switches too
		expect(slot()?.id).toBe('deck-b');
		expect(shared()).toMatchObject({ id: 'deck-b', text: deckB });
	});

	it('a slide change in another tab rewrites nothing here; only its change of deck off this tab’s deck does', () => {
		saveSource('deck-a', big('a'), { fromShell: true });
		const store = globalThis.sessionStorage;
		const setItem = store.setItem;
		let writes = 0;
		store.setItem = (k: string, v: string) => {
			writes++;
			setItem.call(store, k, v);
		};
		try {
			const on = (deckId: string, slideIndex: number) => JSON.stringify({ deckId, slideIndex });
			mem.set(ACTIVE, on('deck-a', 1));
			shelfInternals.heardActive({ key: ACTIVE, oldValue: on('deck-a', 0), newValue: on('deck-a', 1) }); // another tab on A moves a slide
			expect(writes).toBe(0);
			otherTabSwitchesToB();
			expect(writes).toBe(1);
			for (let i = 1; i <= 30; i++) {
				const [oldValue, newValue] = [on('deck-b', i - 1), on('deck-b', i)];
				mem.set(ACTIVE, newValue);
				shelfInternals.heardActive({ key: ACTIVE, oldValue, newValue }); // tab C steps through deck B
			}
			expect(writes).toBe(1);
		} finally {
			store.setItem = setItem;
		}
	});

	it('a big deck’s edit typed while it was the last used, cut off, survives another tab’s switch and a reload', async () => {
		const edit = big('typed before tab C switched');
		await cutOff(() => saveSource('deck-a', edit, { fromShell: true }));
		otherTabSwitchesToB(); // the shared slot now holds B; this tab copies its own text on hearing the switch
		expect(slot()).toMatchObject({ id: 'deck-a', text: edit });
		reload();
		expect(loadSource('deck-a')).toBe(edit);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(edit);
	});

	it('goes with its deck: deleting this tab’s deck drops the slot (kept through the Undo window)', async () => {
		otherTabSwitchesToB();
		saveSource('deck-a', `${deckA}- a\n`, { fromShell: true });
		expect(slot()?.id).toBe('deck-a');
		stageDeckDelete('deck-a');
		expect(loadSource('deck-a'), 'a staged deck is out of the list, so a reload would not seed it').toBeNull();
		purgeDeckDelete('deck-a');
		await deckVaultSettled(); // the rest of the deck goes once its files are in the Trash
		expect(slot()).toBeNull();
	});

	it('ignores a slot whose deck another tab deleted', () => {
		tab.set(TAB_BOOT_SRC_SS, JSON.stringify({ id: 'deck-gone', text: '# Gone\n' }));
		reload();
		expect(loadSource('deck-gone')).toBeNull();
	});

	it('a refused shared write leaves this tab’s slot as the copy', () => {
		const setItem = globalThis.localStorage.setItem;
		globalThis.localStorage.setItem = (k: string, v: string) => {
			if (k === BOOT_SRC_LS) throw new DOMException('full', 'QuotaExceededError');
			setItem.call(globalThis.localStorage, k, v);
		};
		try {
			saveSource('deck-a', big('a'), { fromShell: true });
			expect(shared()).toBeNull();
			expect(slot()).toMatchObject({ id: 'deck-a', text: big('a') });
		} finally {
			globalThis.localStorage.setItem = setItem;
		}
	});

	it('caches no text past the size cap, never a stale one', () => {
		otherTabSwitchesToB();
		saveSource('deck-a', `${deckA}- a\n`, { fromShell: true });
		expect(slot()?.id).toBe('deck-a');
		saveSource('deck-a', `${deckA}${'x'.repeat(BOOT_CACHE_MAX)}\n`, { fromShell: true });
		expect(slot()).toBeNull();
	});

	it('for a deck both slots of an older version hold, shows this tab’s text, and saves the lines of both', async () => {
		const base = shelfInternals.fnv(deckA); // both texts are built on what the vault holds
		const mine = `${deckA}- typed in this tab\n`;
		tab.set(TAB_BOOT_SRC_SS, JSON.stringify({ id: 'deck-a', text: mine, base }));
		mem.set(BOOT_SRC_LS, JSON.stringify({ id: 'deck-a', text: `${deckA}- typed in another tab\n`, base }));
		reload();
		expect(loadSource('deck-a')).toBe(mine);
		await decksReady();
		await deckVaultSettled();
		const now = await text(deckPath('deck-a'));
		expect(now.split('- typed in this tab')).toHaveLength(2);
		expect(now.split('- typed in another tab')).toHaveLength(2);
	});

	it('an older version’s shared slot with this tab’s text of a moment ago adds no line twice', async () => {
		const base = shelfInternals.fnv(deckA);
		tab.set(TAB_BOOT_SRC_SS, JSON.stringify({ id: 'deck-a', text: `${deckA}- one\n- two\n`, base }));
		mem.set(BOOT_SRC_LS, JSON.stringify({ id: 'deck-a', text: `${deckA}- one\n`, base }));
		reload();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- one\n- two\n`);
	});

	it('a switch away mid-save keeps a record of the edit while the shared slot holds another deck', async () => {
		otherTabSwitchesToB();
		const edit = `${deckA}- typed, then switched\n`;
		await cutOff(() => saveSource('deck-a', edit, { fromShell: true }));
		saveActiveDeck('deck-b', 0); // this tab moves to B: its slot leaves deck A while A's save is still in flight
		reload(); // the hung save goes with the page
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(edit);
	});

	it('a refused sessionStorage leaves no slot and saves as before', () => {
		const store = globalThis.sessionStorage;
		const setItem = store.setItem;
		store.setItem = () => {
			throw new DOMException('full', 'QuotaExceededError');
		};
		try {
			tab.set(TAB_BOOT_SRC_SS, JSON.stringify({ id: 'deck-a', text: deckA }));
			reload();
			otherTabSwitchesToB();
			expect(saveSource('deck-a', `${deckA}- a\n`, { fromShell: true })).toBe(true);
			expect(slot(), 'never a stale slot').toBeNull();
			expect(shared()).toEqual({ id: 'deck-b', text: deckB });
		} finally {
			store.setItem = setItem;
		}
	});

	it('a big deck that is also the last used goes in this tab’s slot when the page is hidden, frozen or unloaded', async () => {
		const edit = big('typed, then the tab was hidden');
		await cutOff(() => saveSource('deck-a', edit, { fromShell: true }));
		expect(slot(), 'a big deck in both roles: the shared slot alone').toBeNull();
		shelfInternals.onLeave(); // the page is hidden: it may be frozen or discarded next, and hear no other tab
		expect(slot()).toMatchObject({ id: 'deck-a', text: edit });
		mem.set(ACTIVE, JSON.stringify({ deckId: 'deck-b', slideIndex: 0 })); // another tab switches; this tab never hears it
		mem.set(BOOT_SRC_LS, JSON.stringify({ id: 'deck-b', text: deckB }));
		reload();
		expect(loadSource('deck-a')).toBe(edit);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(edit);
	});
});

// A deck delete with Undo (studio-store `stageDeckDelete`) takes the deck off the list at once and leaves its vault files
// where they are until the Undo window ends. A read of the vault in that window (`hydrate`: a different deck that sync
// brought, or a restore from the Deleted tab, which the shelf hears as sync) must not list the deck again: the delete the
// person just made, or the Undo they just pressed, would come undone on its own (studio-deleted.spec.ts). Here, beside
// the boot slots, because this file's setup already puts two decks in the vault.
describe('a read of the vault during a staged delete', () => {
	const listed = () => loadDeckList().map((d) => d.id);

	it('leaves the staged deck off the list, its files still in the vault', async () => {
		expect(stageDeckDelete('deck-b')).toBe(true);
		await hydrate();
		expect(listed()).not.toContain('deck-b');
		expect(await text(deckPath('deck-b'))).toBe(deckB);
	});

	it('Undo after that read still puts the deck back, and a purge still deletes it', async () => {
		stageDeckDelete('deck-b');
		await hydrate();
		expect(restoreDeckDelete('deck-b')).toBe(true);
		expect(listed()).toContain('deck-b');
		stageDeckDelete('deck-b');
		await hydrate();
		expect(purgeDeckDelete('deck-b')).toBe(true);
		await deckVaultSettled();
		await hydrate();
		expect(listed()).not.toContain('deck-b');
	});
});
