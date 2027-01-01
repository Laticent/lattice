// A deck delete acts at once and offers Undo (design/editorial.md §Studio buttons that commit). These pin the store's
// half: a staged deck leaves the list but keeps its text until it is purged, Undo puts it back at its old place, and a
// stage that outlives its tab is still listed for the next boot to finish.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAllDecks, createDeck, loadDeckList, loadSource, purgeDeckDelete, restoreDeckDelete, STAGED_DELETES_EVENT, saveSource, stageDeckDelete, stagedAt, stagedDeckDeletes } from './studio-store';

afterEach(() => {
	localStorage.clear();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const ids = () => loadDeckList().map((d) => d.id);

describe('a staged deck delete', () => {
	it('takes the deck off the list but keeps its text', () => {
		const d = createDeck('Doomed');
		saveSource(d.id, '# Doomed\n\nbody');
		expect(stageDeckDelete(d.id)).toBe(true);
		expect(ids()).not.toContain(d.id);
		expect(loadSource(d.id)).toBe('# Doomed\n\nbody');
		expect(stagedDeckDeletes()).toEqual([d.id]);
	});

	it('Undo puts the deck back at its old place, with its text', () => {
		const a = createDeck('A');
		const b = createDeck('B');
		const c = createDeck('C');
		saveSource(b.id, '# B\n\nkept');
		const before = ids();
		// B sits between two decks, so putting it back anywhere but its old place changes the order.
		expect(before.indexOf(b.id)).toBeGreaterThan(0);
		expect(before.indexOf(b.id)).toBeLessThan(before.length - 1);
		stageDeckDelete(b.id);
		expect(restoreDeckDelete(b.id)).toBe(true);
		expect(ids()).toEqual(before);
		expect(loadSource(b.id)).toBe('# B\n\nkept');
		expect(stagedDeckDeletes()).toEqual([]);
		expect(ids()).toEqual(expect.arrayContaining([a.id, c.id]));
	});

	it('a purge deletes the text for good, and Undo after it finds nothing', () => {
		const d = createDeck('Gone');
		saveSource(d.id, '# Gone\n\nbody');
		stageDeckDelete(d.id);
		expect(purgeDeckDelete(d.id)).toBe(true);
		expect(loadSource(d.id)).toBeNull();
		expect(restoreDeckDelete(d.id)).toBe(false);
		expect(ids()).not.toContain(d.id);
		expect(stagedDeckDeletes()).toEqual([]);
	});

	it('a restored deck is never purged by a late timer', () => {
		const d = createDeck('Saved');
		saveSource(d.id, '# Saved\n\nbody');
		stageDeckDelete(d.id);
		restoreDeckDelete(d.id);
		expect(purgeDeckDelete(d.id)).toBe(false);
		expect(loadSource(d.id)).toBe('# Saved\n\nbody');
	});

	it('a boot leaves alone a deck staged inside the window: another tab may still show its Undo', () => {
		vi.useFakeTimers({ now: 1_000_000 });
		const d = createDeck('Fresh');
		stageDeckDelete(d.id);
		expect(stagedDeckDeletes(7000), 'staged just now').toEqual([]);
		vi.setSystemTime(1_000_000 + 7001);
		expect(stagedDeckDeletes(7000), 'its window has ended').toEqual([d.id]);
	});

	it('Delete everything forgets a staged deck, so a late Undo brings back nothing', () => {
		const d = createDeck('Private');
		saveSource(d.id, '# Private');
		stageDeckDelete(d.id);
		clearAllDecks();
		expect(localStorage.getItem('feybon-studio-staged-deletes')).toBeNull();
		expect(restoreDeckDelete(d.id)).toBe(false);
		expect(ids()).not.toContain(d.id);
	});

	it('the welcome deck deleted on a first visit leaves the list at once and for good', () => {
		expect(ids(), 'the built-ins, never saved yet').toContain('welcome');
		stageDeckDelete('welcome');
		expect(ids()).not.toContain('welcome');
		purgeDeckDelete('welcome');
		expect(ids()).not.toContain('welcome');
	});

	it('a browser with no room for the list keeps the deck in Deleted: never on neither', () => {
		const d = createDeck('Stuck');
		stageDeckDelete(d.id);
		const real = Storage.prototype.setItem;
		const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
			if (k === 'feybon-studio-deck-index') throw new DOMException('full', 'QuotaExceededError');
			real.call(this, k, v);
		});
		expect(restoreDeckDelete(d.id)).toBe(false);
		expect(stagedDeckDeletes()).toEqual([d.id]);
		set.mockRestore();
		expect(restoreDeckDelete(d.id)).toBe(true);
		expect(ids()).toContain(d.id);
	});

	it('a browser with no room for the stage refuses the delete: the deck stays on the list', () => {
		const d = createDeck('No room');
		const before = ids();
		const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new DOMException('full', 'QuotaExceededError');
		});
		expect(stageDeckDelete(d.id)).toBe(false);
		set.mockRestore();
		expect(ids()).toEqual(before);
		expect(stagedDeckDeletes()).toEqual([]);
	});

	it('refuses a deck that is not on the list', () => {
		expect(stageDeckDelete('no-such-deck')).toBe(false);
		expect(stagedDeckDeletes()).toEqual([]);
	});

	it('a purge timer ends only the stage it was set for: restored from Deleted and deleted again, the deck waits its own window', () => {
		vi.useFakeTimers({ now: 1_000_000 });
		const d = createDeck('Twice');
		saveSource(d.id, '# Twice\n\nbody');
		stageDeckDelete(d.id);
		const first = stagedAt(d.id);
		restoreDeckDelete(d.id); // Restore in Deleted: the first timer is still set
		vi.setSystemTime(1_001_000);
		stageDeckDelete(d.id); // deleted again
		const second = stagedAt(d.id);
		expect(second).not.toBe(first);
		expect(purgeDeckDelete(d.id, first), 'the first timer, firing late').toBe(false);
		expect(loadSource(d.id)).toBe('# Twice\n\nbody');
		expect(purgeDeckDelete(d.id, second)).toBe(true);
	});

	it('Delete everything tells an open Deleted list that the staged set changed', () => {
		const d = createDeck('Listed');
		stageDeckDelete(d.id);
		let heard = 0;
		const on = () => void heard++;
		window.addEventListener(STAGED_DELETES_EVENT, on);
		clearAllDecks();
		window.removeEventListener(STAGED_DELETES_EVENT, on);
		expect(heard).toBeGreaterThan(0);
	});
});
