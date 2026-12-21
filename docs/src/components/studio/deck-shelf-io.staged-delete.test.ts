// @vitest-environment node
// A deck delete with Undo (studio-store `stageDeckDelete`) takes the deck off the list at once and leaves its vault files
// where they are until the Undo window ends. A read of the vault in that window (`hydrate`: a deck sync brought, or a
// restore from the Deleted tab, which the shelf hears as sync) must not list the deck again: the delete the person just
// made, or the Undo they just pressed, would come undone on its own.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { hydrate } from './deck-shelf-io';
import { deckPath } from './deck-vault';
import { moveDecksIntoVault } from './deck-vault-move';
import { pinStudioVault } from './media-vault';
import { decksReady, deckVaultSettled, loadDeckList, purgeDeckDelete, resetShelfForTests, restoreDeckDelete, SRC_PREFIX, saveActiveDeck, shelfInternals, stageDeckDelete } from './studio-store';

const mem = installMemoryStorage();
installMemoryStorage('sessionStorage');

const INDEX = 'lattice-studio-deck-index';
let vault: VaultHandle;
const listed = () => loadDeckList().map((d) => d.id);

beforeEach(async () => {
	mem.clear();
	vault = await openMemoryVault();
	pinStudioVault(vault as never);
	resetShelfForTests();
	shelfInternals.resetTabDeck();
	mem.set(INDEX, JSON.stringify([{ id: 'deck-a', title: 'Alpha', builtin: false }, { id: 'deck-b', title: 'Beta', builtin: false }]));
	mem.set(SRC_PREFIX + 'deck-a', JSON.stringify('# Alpha\n\n- one\n'));
	mem.set(SRC_PREFIX + 'deck-b', JSON.stringify('# Beta\n\n- two\n'));
	saveActiveDeck('deck-a', 0);
	await moveDecksIntoVault({ pack: async () => new Blob(['zip']) });
	await decksReady();
});
afterEach(async () => {
	await deckVaultSettled();
	pinStudioVault(undefined);
});

describe('a read of the vault during a staged delete', () => {
	it('leaves the staged deck off the list, its files still in the vault', async () => {
		expect(stageDeckDelete('deck-b')).toBe(true);
		await hydrate();
		expect(listed()).not.toContain('deck-b');
		expect(await vault.read(deckPath('deck-b')).then(() => true)).toBe(true);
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
