// @vitest-environment node
// The head move's deck pass for a browser that moved before the engine read the new key (checker round 2, N3): decks
// already under the new name in localStorage get the version fix once per key, before the app runs.
import { describe, expect, it } from 'vitest';
import { fixVersionKey, moveSavedData, NEW_NAME } from './storage-move.js';

const store = (init: Record<string, string>) => {
	const m = new Map(Object.entries(init));
	return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; }, m };
};
const opts = (versionKey: string | null) => ({ oldName: 'old', newName: NEW_NAME, movedKey: `${NEW_NAME}-moved`, pendingKey: `${NEW_NAME}-p`, triedKey: `${NEW_NAME}-t`, reload: false, fixDeck: fixVersionKey, versionKey });
const deck = JSON.stringify('---\nlfm: 2.0\n---\n# A\n');

describe('the head move fixes decks it moved before the engine read the new key', () => {
	it('fixes each deck once per key, after the move is done, and leaves other keys alone', async () => {
		const ls = store({ [`${NEW_NAME}-moved`]: '1', [`${NEW_NAME}-studio-src-a`]: deck, [`${NEW_NAME}-studio-settings`]: deck });
		const win = { localStorage: ls, sessionStorage: store({}) } as unknown as Window & typeof globalThis;
		await moveSavedData(win, opts('ffm'));
		expect(ls.m.get(`${NEW_NAME}-studio-src-a`)).toBe(JSON.stringify('---\nffm: 2.0\n---\n# A\n'));
		expect(ls.m.get(`${NEW_NAME}-studio-settings`)).toBe(deck);
		expect(ls.m.get(`${NEW_NAME}-deck-key-done`)).toBe('ffm');
		// Once per key: a deck the owner writes back with the old line afterwards is theirs.
		ls.setItem(`${NEW_NAME}-studio-src-a`, deck);
		await moveSavedData(win, opts('ffm'));
		expect(ls.m.get(`${NEW_NAME}-studio-src-a`)).toBe(deck);
	});

	it('does nothing while the engine reads lfm:', async () => {
		const ls = store({ [`${NEW_NAME}-moved`]: '1', [`${NEW_NAME}-studio-src-a`]: deck });
		await moveSavedData({ localStorage: ls, sessionStorage: store({}) } as unknown as Window & typeof globalThis, opts(null));
		expect(ls.m.get(`${NEW_NAME}-studio-src-a`)).toBe(deck);
		expect(ls.m.has(`${NEW_NAME}-deck-key-done`)).toBe(false);
	});
});
