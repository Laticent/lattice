import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { buildDeckIndex } from '@/lib/deck-outline';
import { sanitizeEntries } from '@/lib/tavola/adapters/yjs';
import type { Session } from '@/lib/tavola/session';
import { VIEW_MAX_BYTES } from '@/lib/tavola/view';
import { addSlideAfter, deleteSlide, duplicateSlide, moveSlide } from '../deck-apply';
import type { DeckOpResult } from '../deck-ops';
import { waitingWords } from '../waiting-words';
import { applyEdits, BreakKeeper } from './break-keeper';
import { andThen, cleanSeen, LeftBehindWatch } from './left-behind-watch';
import { TextCarry } from './text-carry';

const DECK = '# One\n\nalpha\n\n---\n\n# Two\n\nbeta\n\n---\n\n# Three\n\ngamma\n';

const slidesIn = (text: string) => text.split('---').map((x) => x.trim()).filter(Boolean);

/** Me, and one other person, who each have the deck. My words and their delete of slide 2 then cross. */
function pair({ deck = DECK, me = 1 } = {}) {
	const [mine, theirs] = [me, 3 - me].map((clientID) => Object.assign(new Y.Doc(), { clientID }));
	const text = mine.getText('source');
	text.insert(0, deck);
	const sync = () => {
		Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine), 'peer');
		Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs), 'peer');
	};
	sync();
	const sent: [Y.Doc, Uint8Array][] = [];
	for (const [from, to] of [[mine, theirs], [theirs, mine]]) from.on('update', (u: Uint8Array, by: unknown) => { if (by !== 'peer') sent.push([to, u]); });
	const each = (): void => { for (const [to, u] of sent.splice(0)) Y.applyUpdate(to, u, 'peer'); };
	const aw = new Awareness(mine);
	const members: { client?: number }[] = [{ client: 1 }, { client: 2 }];
	let onRoster = () => {};
	const subscribe = (cb: () => void) => { onRoster = cb; return () => {}; };
	let role = 'edit';
	const watch = new LeftBehindWatch(text, aw, { getState: () => ({ members, me: { role } }), subscribe } as unknown as Session, () => 'deck');
	let before = text.toString();
	let during = '';
	const breaks = new BreakKeeper(text);
	text.observe((e) => {
		const taken = watch.changed(before, e.delta, e.transaction.origin === 'keep-breaks' ? 'keeper' : e.transaction.local ? 'me' : 'them');
		if (taken.length) during = before = text.toString();
		before = text.toString();
		breaks.changed(e, before, taken);
	});
	return {
		watch, text, aw, theirs: theirs.getText('source'), sync, each,
		roster: () => onRoster(),
		during: () => during,
		is: (now: 'edit' | 'view') => { role = now; },
		says: (seen: Record<string, number> | null | undefined) => {
			aw.getStates().set(3 - me, { seen });
			watch.heard();
		},
		has: () => ({ [me]: Y.getState(theirs.store, me) }),
		cross: () => {
			text.insert(text.toString().indexOf('beta') + 4, ' MINE');
			const other = theirs.getText('source');
			const at = other.toString().indexOf('# Two');
			other.delete(at, other.toString().indexOf('# Three') - at);
			sync();
		},
	};
}

/** Changes `t` as the Studio's own buttons do. */
function press(t: Y.Text, edit: (text: string) => DeckOpResult & { moved?: readonly number[] }, watch?: LeftBehindWatch): string {
	const was = t.toString();
	const { source, active, moved } = edit(was);
	t.doc?.transact((tr) => {
		applyEdits(t, new TextCarry(was).viewOf(was)?.placeKnown(source, true, { slide: active, moved })?.edits ?? []);
		watch?.putSlides(tr);
	});
	expect(t.toString()).toBe(source);
	return source;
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

	it('are taken out after the change that comes in, never during it: others that listen still have to see that one', () => {
		const p = pair();
		p.says(p.has());
		p.cross();
		expect(p.during()).toContain('MINE');
		expect(p.text.toString()).not.toContain('MINE');
	});

	it.each([
		['type on elsewhere', (t: Y.Text) => t.insert(0, 'x')],
		['type on behind them', (t: Y.Text) => t.insert(t.toString().indexOf('MINE') + 4, 'S')],
		['take a letter out', (t: Y.Text) => t.delete(t.toString().indexOf('MINE') + 3, 1)],
		['add a slide', (t: Y.Text): void => { press(t, (x) => addSlideAfter(x, 0, '# New\n\nnew')); }],
	] as const)('stay in the deck, as without this, when I %s before the others said what they had', (_, change) => {
		const p = pair();
		p.says(undefined);
		const had = p.has();
		p.cross();
		change(p.text);
		const deck = p.text.toString();
		p.says(had);
		expect(p.text.toString()).toBe(deck);
		expect(waitingWords('deck')).toEqual([]);
	});

	it.each(['## ', ''])('never are a slide of mine whose neighbor I deleted before the others said what they had: titles with "%s"', (h) => {
		const p = pair({ deck: DECK.replaceAll('# ', h) });
		p.says(undefined);
		press(p.text, (t) => moveSlide(t, 0, 2));
		press(p.theirs, (t) => deleteSlide(t, 2));
		const had = p.has();
		p.sync();
		press(p.text, (t) => deleteSlide(t, 0));
		p.says(had);
		expect(slidesIn(p.text.toString())).toEqual([`${h}One\n\nalpha`]);
	});

	it.each(['## ', '', 'setext'])('never are a slide I moved, however its title is written: "%s"', (h) => {
		const p = pair({ deck: h === 'setext' ? DECK.replace(/# (\w+)/g, '$1\n=====') : DECK.replaceAll('# ', h) });
		p.says(p.has());
		press(p.text, (t) => moveSlide(t, 0, 1), p.watch);
		press(p.text, (t) => deleteSlide(t, 0), p.watch);
		press(p.theirs, (t) => moveSlide(t, 2, 1));
		press(p.theirs, (t) => deleteSlide(t, 1));
		p.each();
		expect(waitingWords('deck')).toEqual([]);
		expect(p.text.toString()).toContain('alpha');
	});

	it('never are what I type on a slide that is still there, in front of its title', () => {
		const p = pair();
		p.says(undefined);
		press(p.theirs, (t) => deleteSlide(t, 0));
		const had = p.has();
		p.sync();
		p.text.insert(0, 'Our plan \n\n');
		p.says(had);
		expect(slidesIn(p.text.toString())).toEqual(['Our plan \n\n# Two\n\nbeta', '# Three\n\ngamma']);
	});

	it('leave the slides around them apart when they are taken out late', () => {
		const p = pair({ me: 2 });
		p.says(undefined);
		p.text.insert(p.text.toString().indexOf('alpha') + 5, ' MINE');
		press(p.text, (t) => addSlideAfter(t, 0, '# New\n\nnew'));
		const had = p.has();
		press(p.theirs, (t) => moveSlide(t, 2, 1));
		press(p.theirs, (t) => deleteSlide(t, 0));
		p.sync();
		p.says(had);
		expect(p.text.toString()).not.toMatch(/[^\s]\n---$/m);
		expect(buildDeckIndex(p.text.toString()).units.map((u) => p.text.toString().slice(u.start, u.end).match(/^# /gm)?.length ?? 0).every((n) => n <= 1)).toBe(true);
	});

	it('stay where they are when the others change more than can be kept before they say what they had', () => {
		const p = pair();
		p.says(undefined);
		const had = p.has();
		p.theirs.insert(p.theirs.length, 'ab'.repeat(300));
		p.sync();
		p.cross();
		for (let at = p.theirs.length - 1, n = 0; n < 290; n++, at -= 2) p.theirs.insert(at, '.');
		p.sync();
		p.says(had);
		expect(p.text.toString()).toContain('MINE');
	});

	const TYPED: Record<string, (t: Y.Text) => void> = {
		'at the end of a line': (t) => t.insert(t.toString().indexOf('beta') + 4, ' MINE'),
		'at the start of a line': (t) => t.insert(t.toString().indexOf('beta'), 'MINE '),
		'on a new line': (t) => t.insert(t.toString().indexOf('beta') + 4, '\n\nMINE'),
		'in the title': (t) => t.insert(t.toString().indexOf('# Two') + 5, ' MINE'),
		'as a subheading': (t) => t.insert(t.toString().indexOf('beta') + 4, '\n\n## MINE'),
		'as code': (t) => t.insert(t.toString().indexOf('beta') + 4, '\n\n```sh\n# MINE\nrun\n```'),
	};
	it.each(Object.entries(TYPED).flatMap(([where, type]) => [0, 1, 2].map((more) => [where, more, type] as const)))('are taken out %s when what they had is said after their change, and %i more', (_, more, type) => {
		const p = pair();
		p.says(undefined);
		const had = p.has();
		type(p.text);
		const at = p.theirs.toString().indexOf('# Two');
		p.theirs.delete(at, p.theirs.toString().indexOf('# Three') - at);
		p.sync();
		for (let i = 0; i < more; i++) {
			p.theirs.insert(i ? 5 : p.theirs.toString().indexOf('gamma'), i ? ' and only' : 'so ');
			p.sync();
		}
		expect(p.text.toString()).toContain('MINE');
		p.says(had);
		expect(p.text.toString()).not.toContain('MINE');
		expect(slidesIn(p.text.toString())).toEqual([more > 1 ? '# One and only\n\nalpha' : '# One\n\nalpha', more > 0 ? '# Three\n\nso gamma' : '# Three\n\ngamma']);
		expect(waitingWords('deck')).toHaveLength(1);
	});

	// A slide that waits in my box has left the deck for everyone else.
	const EDITS: Record<string, (t: string) => DeckOpResult & { moved?: readonly number[] }> = {
		'add one': (t) => addSlideAfter(t, 0, '# New\n\nnew'),
		'copy one': (t) => duplicateSlide(t, 0),
		'move one up': (t) => moveSlide(t, slidesIn(t).length - 1, 0),
		'move one down': (t) => moveSlide(t, 0, slidesIn(t).length - 1),
		'write one anew': (t) => ({ source: t.replace('# One\n\nalpha', '# First\n\nIt says this now.'), active: 0 }),
	};
	/** Where I type on the slide that goes: the text before it, and how far into that. */
	const WHERE = { 'in the middle': ['beta', 2, ' MINE '], 'in front': ['beta', 0, 'MINE\n\n'], 'at the end of the last slide': ['gamma', 5, ' MINE'], 'in front on the last slide': ['gamma', 0, 'MINE\n\n'] } as const;
	it.each(Object.entries(EDITS).flatMap(([what, edit]) => Object.entries(WHERE).flatMap(([where, at]) => ['before', 'after'].map((when) => [what, when, where, at, edit] as const))))('never take a slide of mine with them: I %s %s the others said what they had, having typed %s', (_, when, _where, [near, into, word], edit) => {
		const p = pair();
		p.says(undefined);
		const had = p.has();
		p.text.insert(p.text.toString().indexOf(near) + into, word);
		press(p.theirs, (t) => deleteSlide(t, near === 'beta' ? 1 : 2));
		p.sync();
		if (when === 'after') p.says(had);
		const titles = (t: string) => t.split('\n').filter((line) => line.startsWith('# '));
		const all = titles(press(p.text, edit));
		p.sync();
		p.says(had);
		const box = waitingWords('deck').map((w) => w.text);
		expect(titles(p.text.toString())).toEqual(all);
		expect(box.flatMap(titles)).toEqual([]);
		// The word is on a slide or in my box.
		expect([p.text.toString(), ...box].join()).toContain('MINE');
	});
	it('never are the slide I had the AI write anew as two, when someone who had done the same takes theirs back', () => {
		const p = pair();
		const [mine, theirs] = [p.text.doc, p.theirs.doc] as [Y.Doc, Y.Doc];
		mine.transact(() => {
			p.text.delete(0, p.text.length);
			p.text.insert(0, DECK.replaceAll('# ', '<!-- @meta{layout=content} -->\n\n# '));
		});
		p.sync();
		const has = () => ({ 1: Y.getState(theirs.store, 1), 2: Y.getState(theirs.store, 2) });
		p.says(has());
		const undo = new Y.UndoManager(p.theirs, { captureTimeout: 0 });
		const sent: Uint8Array[] = [];
		theirs.on('update', (u: Uint8Array) => sent.push(u));
		const anew = (by: string) => (t: string) => ({ source: t.replace('<!-- @meta{layout=content} -->\n\n# Two\n\nbeta', `# Two\n\nIt says this now.\n\n---\n\n# More\n\n${by}`), active: 1 });
		press(p.theirs, anew('theirs'));
		press(p.text, anew('mine'));
		undo.undo();
		// Each change arrives on its own.
		for (const u of sent) Y.applyUpdate(mine, u, 'peer');
		p.says(has());
		expect(waitingWords('deck')).toEqual([]);
		expect(p.text.toString()).toContain('It says this now.');
		expect(p.text.toString()).toContain('# More\n\nmine');
	});

	it('two changes are one: each letter that stays, comes or goes', () => {
		const run = (text: string, delta: Parameters<typeof andThen>[0]) => {
			let at = 0;
			let out = '';
			for (const { retain = 0, delete: gone = 0, insert = '' } of delta) {
				out += typeof insert === 'number' ? '_'.repeat(insert) : insert;
				out += text.slice(at, at + retain);
				at += retain + gone;
			}
			return out + text.slice(at);
		};
		const first = [{ retain: 2 }, { delete: 2 }, { insert: 'xyz' }, { retain: 1 }];
		const next = [{ retain: 1 }, { insert: 'NEW' }, { retain: 2 }, { delete: 3 }, { insert: '!' }];
		const [mended, theirs] = [true, false].map((by) => run('abcdefgh', andThen(first, next, by)));
		expect(theirs).toBe(run(run('abcdefgh', first), next));
		expect(mended).toBe(theirs.replace('NEW', '___').replace('!', '_'));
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

	it('stay where they are when the host made me a viewer: the others would not hear of it', () => {
		const p = pair();
		p.says(p.has());
		p.is('view');
		p.cross();
		expect(p.text.toString()).toContain('MINE');
		expect(waitingWords('deck')).toEqual([]);
	});

	it('stay where they are when someone can no longer say what they have', () => {
		const p = pair();
		p.says(p.has());
		p.says(null);
		p.cross();
		expect(p.text.toString()).toContain('MINE');
	});

	it('what I have never costs me my presence: with too many people to name, I say nothing', () => {
		const p = pair();
		const stop = p.watch.start();
		const sent = (people: number) => {
			const other = new Y.Doc();
			Y.applyUpdate(other, Y.encodeStateAsUpdate(p.text.doc as Y.Doc));
			for (let i = 0; i < people; i++) {
				other.clientID = 4_000_000_000 + i;
				other.getText('source').insert(0, 'x'.repeat(1000));
			}
			Y.applyUpdate(p.text.doc as Y.Doc, Y.encodeStateAsUpdate(other), 'peer');
			vi.advanceTimersByTime(1000);
			// With the largest view, and a long name.
			p.aw.setLocalStateField('view', { at: 'v'.repeat(VIEW_MAX_BYTES - 8) });
			p.aw.setLocalStateField('user', { name: 'n'.repeat(200) });
			const entries = sanitizeEntries(encodeAwarenessUpdate(p.aw, [1]), 'me', { ownerOf: () => 'me', member: { id: 'me', name: 'Me', color: 1, role: 'edit' }, identity: () => ({}), fields: { seen: cleanSeen } } as unknown as Parameters<typeof sanitizeEntries>[2]);
			return { entries: entries?.length, seen: (p.aw.getLocalState() as { seen?: unknown }).seen };
		};
		const few = sent(100);
		expect(few.entries).toBe(1);
		expect(Object.keys(few.seen as object)).toHaveLength(100);
		expect(sent(400)).toEqual({ entries: 1, seen: null });
		stop();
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

	it.each([[{ 12: 3 }, true], [{}, true], [null, false], [{ x: 1 }, false], [{ 12: -1 }, false], [{ 12: 'a' }, false], [Object.fromEntries(Array.from({ length: 200 }, (_, i) => [4_000_000_000 + i, 1])), false]])('what a peer says is counts by client id: %j', (said, ok) => {
		expect(cleanSeen(said)).toEqual(ok ? said : undefined);
	});
});
