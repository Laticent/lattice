// Which slide an open menu acts on after co-editors changed the deck, when slides read the same (#4735). The menu follows
// its slide with `heldAt`. The two rules are compared on the same random changes: that one, and by number, as before #4625.
import { describe, expect, it } from 'vitest';
import { type HeldSlide, heldAt, holdSlide } from '@/lib/compose/held-slide';
import { buildDeckIndex, type DeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import { seeded } from '@/test/seeded';
import { TextCarry } from './text-carry';

type Slide = { key: number; text: string };
const deckOf = (slides: Slide[]) => slides.map((s) => s.text).join('\n\n---\n\n');

/** The index the Studio has once it draws the last of `texts`, which reached the session one by one. */
function drawn(index: DeckIndex, texts: string[]): DeckIndex {
	const carry = new TextCarry(index.source);
	for (const text of texts) carry.changed([{ delete: carry.newest.length }, { insert: text }], text);
	return [...carry.between(index.source, carry.newest), carry.newest].reduce((ix, text) => updateDeckIndex(ix, text), index);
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

/** 6,000 decks where my slide has a twin and two changes come before one draw. Counts by where each rule lands. */
function count(seed: number) {
	const pick = seeded(seed);
	const counts = { wrong: 0, wrongByNumber: 0, onlyNow: 0 };
	for (let run = 0; run < 6000; run++) {
		let key = 0;
		const fresh = (): Slide => ({ key: ++key, text: `# Slide ${key}\n\nWhat slide ${key} says, in ${pick(90)} words.` });
		let deck = Array.from({ length: 6 }, fresh);
		const mine = pick(6);
		deck[mine === 5 ? 4 : mine + 1].text = deck[mine].text;
		const my = deck[mine].key;
		let words = deck[mine].text;
		const index = buildDeckIndex(deckOf(deck));
		const texts: string[] = [];
		for (let n = 0; n < 2; n++) {
			deck = change(deck, pick, fresh);
			words = deck.find((s) => s.key === my)?.text ?? words;
			texts.push(deckOf(deck));
		}
		// A slide with my slide's words is as good as mine: when one of two such slides is deleted, nothing says which.
		const wrong = (at: number) => at >= 0 && at < deck.length && deck[at].key !== my && deck[at].text !== words;
		const after = drawn(index, texts);
		const now = wrong(heldAt(holdSlide(index, mine) as HeldSlide, after));
		if (now) counts.wrong++;
		if (wrong(mine)) counts.wrongByNumber++;
		if (now && !wrong(mine)) counts.onlyNow++;
	}
	return counts;
}

describe('the slide a menu is open on, when another reads the same and two changes come before a draw', () => {
	it.each([1, 2, 3])('is never wrong where its number would be right (seed %i)', (seed) => {
		const { wrong, wrongByNumber, onlyNow } = count(seed);
		expect(wrongByNumber).toBeGreaterThan(500); // the changes do move slides
		expect(wrong).toBeLessThan(wrongByNumber / 10);
		expect(onlyNow).toBe(0);
	});
});

describe('the shared texts between two draws', () => {
	const carryOf = (...texts: string[]) => {
		const carry = new TextCarry(texts[0]);
		for (const text of texts.slice(1)) carry.changed([], text);
		return carry;
	};
	it('are the ones after the first and before the last, in order', () => {
		expect(carryOf('a', 'ab', 'abc', 'abcd').between('a', 'abcd')).toEqual(['ab', 'abc']);
		expect(carryOf('a', 'ab', 'abc', 'abcd').between('ab', 'abc')).toEqual([]);
	});
	it('leave out one where an open code block swallows the slides below it', () => {
		const deck = (mid: string) => ['# One' + mid, '# Two', '# Three'].join('\n\n---\n\n');
		const texts = [deck(''), deck('\n\n```js'), deck('\n\n```js\n```'), deck('\n\n```js\n```\n\nEnd')];
		expect(carryOf(...texts).between(texts[0], texts[3])).toEqual([texts[2]]);
	});
	it('start at the last time the first one was shared: a slide deleted and put back keeps its id', () => {
		expect(carryOf('a', 'b', 'a', 'c').between('a', 'c')).toEqual([]);
	});
	it('are none for a text the session never shared, or when too many came at once', () => {
		expect(carryOf('a', 'b', 'c').between('x', 'c')).toEqual([]);
		expect(carryOf('a', 'b', 'c').between('a', 'x')).toEqual([]);
		expect(carryOf(...Array.from({ length: 600 }, (_, i) => `t${i}`)).between('t0', 't599')).toEqual([]);
	});
});
