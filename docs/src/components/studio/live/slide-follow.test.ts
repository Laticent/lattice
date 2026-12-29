// Which slide an open menu acts on after co-editors changed the deck, when slides read the same (#4735). The menu follows
// its slide with `heldAt`. The same random changes show how often its number, as before #4625, is wrong.
import { describe, expect, it } from 'vitest';
import { type HeldSlide, heldAt, holdSlide } from '@/lib/compose/held-slide';
import { type DeckIndex, deckOutliner } from '@/lib/deck-outline';
import { createFocusHub } from '@/lib/fuoco';
import { seeded } from '@/test/seeded';
import { TextCarry } from './text-carry';

type Slide = { key: number; text: string };
const deckOf = (slides: Slide[]) => slides.map((s) => s.text).join('\n\n---\n\n');

/** Where a menu opened on slide `mine` of `deck` is, once the Studio draws the last of `texts`, which came one by one. */
function follow(deck: string, mine: number, texts: string[]): number {
	const hub = createFocusHub({ outliner: deckOutliner });
	hub.update(deck);
	const held = holdSlide(hub.outline() as DeckIndex, mine) as HeldSlide;
	const carry = new TextCarry(deck);
	for (const text of texts) carry.changed([{ delete: carry.newest.length }, { insert: text }], text);
	carry.catchUp(hub, carry.newest);
	return heldAt(held, hub.outline() as DeckIndex);
}

/** One random change by a co-editor. */
function change(deck: Slide[], pick: (n: number) => number, fresh: () => Slide): Slide[] {
	const at = pick(deck.length);
	const next = [...deck];
	const kind = pick(8);
	if (kind < 4) next[at] = { ...next[at], text: next[at].text.replace('says', `says ${pick(999)}`) };
	else if (kind === 4) next.splice(at, 0, fresh());
	else if (kind === 5) next.splice(at, 1);
	else if (kind === 6) next.splice(at + 1, 0, { ...fresh(), text: next[at].text });
	else next.splice(pick(next.length), 0, ...next.splice(at, 1));
	return next;
}

/** 3,000 decks where my slide has a twin and `changes` come before one draw. Counts where each rule lands on another slide. */
function count(seed: number, changes: number) {
	const pick = seeded(seed);
	const counts = { wrong: 0, wrongByNumber: 0, refused: 0 };
	for (let run = 0; run < 3000; run++) {
		let key = 0;
		const fresh = (): Slide => ({ key: ++key, text: `# Slide ${key}\n\nWhat slide ${key} says, in ${pick(90)} words.` });
		let deck = Array.from({ length: 6 }, fresh);
		const mine = pick(6);
		deck[mine === 5 ? 4 : mine + 1].text = deck[mine].text;
		const my = deck[mine].key;
		let words = deck[mine].text;
		const start = deckOf(deck);
		const texts: string[] = [];
		for (let n = 0; n < changes; n++) {
			const next = change(deck, pick, fresh);
			// Two slides that read the same and trade places change no text: nobody can know.
			if (deckOf(next) === deckOf(deck)) continue;
			deck = next;
			words = deck.find((s) => s.key === my)?.text ?? words;
			texts.push(deckOf(deck));
		}
		// A slide with my slide's words is as good as mine: when one of two such slides is deleted, nothing says which.
		const wrong = (at: number) => at >= 0 && at < deck.length && deck[at].key !== my && deck[at].text !== words;
		const now = follow(start, mine, texts);
		if (wrong(now)) counts.wrong++;
		if (wrong(mine)) counts.wrongByNumber++;
		if (now < 0) counts.refused++;
	}
	return counts;
}

describe('the slide a menu is open on, when another reads the same and co-editors changed the deck before a draw', () => {
	it.each([[1, 1], [2, 2], [3, 3], [4, 2], [5, 3]])('is never another one (seed %i, %i changes)', (seed, changes) => {
		const { wrong, wrongByNumber, refused } = count(seed, changes);
		expect(wrongByNumber).toBeGreaterThan(200); // the changes do move slides
		expect(wrong).toBe(0);
		expect(refused).toBeLessThan(1500);
	});

	const T = '# Same\n\nWords.';
	const EDITED = '# Same\n\nOther words.';
	const join = (...slides: string[]) => slides.join('\n\n---\n\n');
	it.each([
		['the original, after it was copied and then edited', join('# A', T, '# B'), [join('# A', T, T, '# B'), join('# A', EDITED, T, '# B')], 1],
		['none, after another slide moved past both and one was edited', join('# A', T, T, '# B'), [join('# A', '# B', T, T), join('# A', '# B', EDITED, T)], -1],
		['none, after one was deleted and put back, and one was edited', join('# A', T, T, '# B'), [join('# A', T, '# B'), join('# A', T, T, '# B'), join('# A', EDITED, T, '# B')], -1],
		['none, after one was deleted and put back', join('# A', T, T, '# B'), [join('# A', T, '# B'), join('# A', T, T, '# B'), join('# A', T, T, '# B', '# C')], -1],
		['its own, after its twin was edited and a slide was added above', join('# A', T, T, '# B'), [join('# A', T, EDITED, '# B'), join('# New', '# A', T, EDITED, '# B')], 2],
	])('is %s', (_, deck, texts, at) => {
		expect(follow(deck, 1, texts)).toBe(at);
	});

	it('is its own after a pick on it that is not drawn yet, when the other slide that reads the same moved above it', () => {
		const start = join('# A', T, T, '# B');
		const picked = join('# A', EDITED, T, '# B');
		const hub = createFocusHub({ outliner: deckOutliner });
		hub.update(start);
		const held = holdSlide(hub.outline() as DeckIndex, 1) as HeldSlide;
		const carry = new TextCarry(start);
		carry.changed([], picked);
		hub.update(picked); // Compose tells the index about its own edit at once
		carry.changed([], join('# A', T, EDITED, '# B'));
		carry.catchUp(hub, carry.newest);
		expect(heldAt(held, hub.outline() as DeckIndex)).toBe(2);
	});
});

describe('the shared texts from one draw to the next', () => {
	const carryOf = (...texts: string[]) => {
		const carry = new TextCarry(texts[0]);
		for (const text of texts.slice(1)) carry.changed([], text);
		return carry;
	};
	it('are the ones after the first, in order', () => {
		expect(carryOf('a', 'ab', 'abc', 'abcd').between('a', 'abcd')).toEqual({ texts: ['ab', 'abc', 'abcd'], one: true });
		expect(carryOf('a', 'ab', 'abc', 'abcd').between('ab', 'abc')).toEqual({ texts: ['abc'], one: true });
	});
	it('leave out one where an open code block swallows the slides below it', () => {
		const deck = (mid: string) => ['# One' + mid, '# Two', '# Three'].join('\n\n---\n\n');
		const texts = [deck(''), deck('\n\n```js'), deck('\n\n```js\n```'), deck('\n\n```js\n```\n\nEnd')];
		expect(carryOf(...texts).between(texts[0], texts[3])).toEqual({ texts: [texts[2], texts[3]], one: false });
	});
	it('start at the last time the first one was shared: a slide deleted and put back keeps its id', () => {
		expect(carryOf('a', 'b', 'a', 'c').between('a', 'c')).toEqual({ texts: ['c'], one: false });
	});
	it('hold every change, also from a text that came twice, when the slide index was given each one', () => {
		const carry = carryOf('a', 'b', 'a');
		expect(carry.between('a', 'a').one).toBe(false);
		const hub = createFocusHub({ outliner: deckOutliner });
		hub.update('a');
		carry.catchUp(hub, 'a');
		carry.changed([], 'c');
		expect(carry.between('a', 'c')).toEqual({ texts: ['c'], one: true });
		hub.update('c'); // this browser's own edit, which the index has first
		carry.changed([], 'd');
		expect(carry.between('c', 'd')).toEqual({ texts: ['d'], one: true });
	});
	it('are only the last one, which can be several changes on, for a text the session never shared, or when too many came at once', () => {
		expect(carryOf('a', 'b', 'c').between('x', 'c')).toEqual({ texts: ['c'], one: false });
		expect(carryOf('a', 'b', 'c').between('a', 'x')).toEqual({ texts: ['x'], one: false });
		expect(carryOf(...Array.from({ length: 600 }, (_, i) => `t${i}`)).between('t0', 't599')).toEqual({ texts: ['t599'], one: false });
	});
});
