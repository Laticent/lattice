import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import type { Session } from '@/lib/tavola/session';
import { waitingWords } from '../waiting-words';
import { cleanSeen, LeftBehindWatch } from './left-behind-watch';

const DECK = '# One\n\nalpha\n\n---\n\n# Two\n\nbeta\n\n---\n\n# Three\n\ngamma\n';

/** Me, and one other person, who each have the deck. My words and their delete of slide 2 then cross. */
function pair() {
	const [mine, theirs] = [1, 2].map((clientID) => Object.assign(new Y.Doc(), { clientID }));
	const text = mine.getText('source');
	text.insert(0, DECK);
	const sync = () => {
		Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine), 'peer');
		Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs), 'peer');
	};
	sync();
	const aw = new Awareness(mine);
	const members: { client?: number }[] = [{ client: 1 }, { client: 2 }];
	let onRoster = () => {};
	const subscribe = (cb: () => void) => { onRoster = cb; return () => {}; };
	const watch = new LeftBehindWatch(text, aw, { getState: () => ({ members }), subscribe } as unknown as Session, () => 'deck');
	let before = text.toString();
	text.observe((e) => {
		watch.changed(e.transaction.local ? null : before, e.delta);
		before = text.toString();
	});
	return {
		watch, text, aw,
		roster: () => onRoster(),
		says: (seen: Record<string, number> | undefined) => {
			aw.getStates().set(2, { seen });
			watch.heard();
		},
		has: () => ({ 1: Y.getState(theirs.store, 1) }),
		cross: () => {
			text.insert(text.toString().indexOf('beta') + 4, ' MINE');
			const other = theirs.getText('source');
			const at = other.toString().indexOf('# Two');
			other.delete(at, other.toString().indexOf('# Three') - at);
			sync();
		},
	};
}

describe('words left behind in a session', () => {
	beforeEach(() => {
		localStorage.clear();
		vi.useFakeTimers();
	});
	afterEach(() => vi.useRealTimers());

	it('are taken out of the deck and wait for me', () => {
		const p = pair();
		p.says(p.has());
		p.cross();
		expect(p.text.toString()).not.toContain('MINE');
		expect(waitingWords('deck').map((w) => w.text)).toEqual(['beta MINE']);
	});

	it('stay where they are while someone, on an older Studio, does not say what they have; and go once they say it', () => {
		const p = pair();
		p.says(undefined);
		const had = p.has();
		p.cross();
		expect(p.text.toString()).toContain('MINE');
		expect(waitingWords('deck')).toEqual([]);
		p.says(had);
		expect(p.text.toString()).not.toContain('MINE');
		expect(waitingWords('deck')).toHaveLength(1);
	});

	it('stay where they are when this browser can store nothing', () => {
		const p = pair();
		p.says(p.has());
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
		p.cross();
		vi.restoreAllMocks();
		expect(p.text.toString()).toContain('MINE');
		expect(waitingWords('deck')).toEqual([]);
	});

	it('the others hear what I have once a second at most, and only when it changed', () => {
		const p = pair();
		const says = vi.spyOn(p.aw, 'setLocalStateField');
		const stop = p.watch.start();
		const type = (n: number) => { const other = Object.assign(new Y.Doc(), { clientID: n }); Y.applyUpdate(other, Y.encodeStateAsUpdate(p.text.doc as Y.Doc)); other.getText('source').insert(0, 'x'); Y.applyUpdate(p.text.doc as Y.Doc, Y.encodeStateAsUpdate(other), 'peer'); };
		for (const n of [5, 6, 7]) type(n);
		vi.advanceTimersByTime(1000);
		expect(says.mock.calls).toEqual([['seen', { 5: 1, 6: 1, 7: 1 }]]);
		p.roster();
		vi.advanceTimersByTime(5000);
		expect(says).toHaveBeenCalledTimes(1);
		type(8);
		stop();
		vi.advanceTimersByTime(5000);
		expect(says).toHaveBeenCalledTimes(1);
	});

	it.each([[{ 12: 3 }, true], [{}, true], [null, false], [{ x: 1 }, false], [{ 12: -1 }, false], [{ 12: 'a' }, false], [Object.fromEntries(Array.from({ length: 257 }, (_, i) => [i, 1])), false]])('what a peer says is counts by client id: %j', (said, ok) => {
		expect(cleanSeen(said)).toEqual(ok ? said : undefined);
	});
});
