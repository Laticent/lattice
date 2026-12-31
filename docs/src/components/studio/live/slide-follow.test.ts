// Which slide an open menu acts on after co-editors changed the deck, when slides read the same (#4735). The menu follows
// its slide with `heldAt`. The same random changes show how often its number, as before #4625, is wrong.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { type HeldSlide, heldAt, holdSlide } from '@/lib/compose/held-slide';
import { type DeckIndex, deckOutliner } from '@/lib/deck-outline';
import { createFocusHub } from '@/lib/fuoco';
import { seeded } from '@/test/seeded';
import type { Known } from './live-store';
import { onMovedSlide } from './session-click';
import { TextCarry, View } from './text-carry';
import type { Span } from './text-edits';

type Slide = { key: number; text: string };
const deckOf = (slides: Slide[]) => slides.map((s) => s.text).join('\n\n---\n\n');

/** A shared text, and the slide its writer put in or took out, as the slide menus, the slide map and Compose say it. */
type Shared = string | { text: string; known?: Known };

/** As the live session puts a write into the shared text. */
const write = (ytext: Y.Text, edits: readonly Span[]) =>
	ytext.doc?.transact(() => {
		for (const { from, to, insert } of edits) {
			ytext.delete(from, to - from);
			ytext.insert(from, insert);
		}
	});

/** A shared text, and a way to write the next one into it. */
function session(deck: string) {
	const carry = new TextCarry(deck);
	const ytext = new Y.Doc().getText('t');
	ytext.insert(0, deck);
	const together = (texts: Shared[]) => ytext.doc?.transact(() => texts.forEach(put));
	ytext.observe((e) => carry.changed(e.delta, ytext.toString()));
	const put = (next: Shared) => {
		const { text, known } = typeof next === 'string' ? { text: next } : next;
		write(ytext, View.of(ytext.toString()).placeKnown(text, true, known)?.edits ?? []);
	};
	return { carry, put, together };
}

/** Where a menu opened on slide `mine` of `deck` is, once the Studio draws the last of `texts`, which came one by one, or
 *  `together` in one update, as after a reconnect. */
function follow(deck: string, mine: number, texts: Shared[], together = false): number {
	const hub = createFocusHub({ outliner: deckOutliner });
	hub.update(deck);
	const held = holdSlide(hub.outline() as DeckIndex, mine) as HeldSlide;
	const live = session(deck);
	if (together) live.together(texts);
	else texts.forEach(live.put);
	live.carry.catchUp(hub, live.carry.newest);
	return heldAt(held, hub.outline() as DeckIndex);
}

/** One random change by a co-editor. */
function change(deck: Slide[], pick: (n: number) => number, fresh: () => Slide): { next: Slide[]; known?: Known } {
	const at = pick(deck.length);
	const next = [...deck];
	const kind = pick(8);
	if (kind < 4) {
		// In the middle of the slide, or a class line at its top, as a layout pick writes it.
		const { text } = next[at];
		next[at] = { ...next[at], text: kind || text.startsWith('<!--') ? text.replace('says', `says ${pick(999)}`) : `<!-- _class: quote -->\n\n${text}` };
		return { next };
	}
	if (kind === 7) {
		const to = pick(next.length);
		next.splice(to, 0, ...next.splice(at, 1));
		return { next, known: { slide: to, moved: deck.map((s) => next.indexOf(s)) } };
	}
	const slide = kind === 6 ? at + pick(2) : at; // a copy goes above its slide or below it
	if (kind === 5) next.splice(at, 1);
	else next.splice(slide, 0, kind === 6 ? { ...fresh(), text: next[at].text } : fresh());
	return { next, known: { slide, moved: deck.map((s) => next.indexOf(s)) } };
}

/** 3,000 decks where `changes` come before one draw. Counts where each rule lands on another slide. `twin`: another slide reads
 *  as mine does from the start. `says`: the writers say which slide they put in or took out. `together`: the changes come as
 *  one update. `refusedThere`: refused although my slide is still in the deck. */
function count(seed: number, changes: number, { twin = true, says = true, together = false } = {}) {
	const pick = seeded(seed);
	const counts = { wrong: 0, wrongByNumber: 0, refused: 0, refusedThere: 0 };
	for (let run = 0; run < 3000; run++) {
		let key = 0;
		const fresh = (): Slide => ({ key: ++key, text: pick(3) ? `# Slide ${key}\n\nWhat slide ${key} says, in ${pick(90)} words.` : `# Config\n\n\`\`\`yaml\n---\nname: it says ${key}\n\`\`\`` });
		let deck = Array.from({ length: 6 }, fresh);
		const mine = pick(6);
		if (twin) deck[mine === 5 ? 4 : mine + 1].text = deck[mine].text;
		const my = deck[mine].key;
		let words = deck[mine].text;
		const start = deckOf(deck);
		const texts: Shared[] = [];
		for (let n = 0; n < changes; n++) {
			const { next, known } = change(deck, pick, fresh);
			// Two slides that read the same and trade places change no text: nobody can know.
			if (deckOf(next) === deckOf(deck)) continue;
			deck = next;
			words = deck.find((s) => s.key === my)?.text ?? words;
			texts.push(says ? { text: deckOf(deck), known } : deckOf(deck));
		}
		// A slide with my slide's words is as good as mine: when one of two such slides is deleted, nothing says which.
		const wrong = (at: number) => at >= 0 && at < deck.length && deck[at].key !== my && deck[at].text !== words;
		const now = follow(start, mine, texts, together);
		if (wrong(now)) counts.wrong++;
		if (wrong(mine)) counts.wrongByNumber++;
		if (now < 0) counts.refused++;
		if (now < 0 && deck.some((s) => s.key === my)) counts.refusedThere++;
	}
	return counts;
}

describe('the slide a menu is open on, when another reads the same and co-editors changed the deck before a draw', () => {
	it.each([[1, 1, true], [2, 2, true], [3, 3, true], [4, 2, false], [5, 3, false]])('is never another one (seed %i, %i changes, another reads the same from the start: %s)', (seed, changes, twin) => {
		const { wrong, wrongByNumber, refused } = count(seed, changes, { twin });
		expect(wrongByNumber).toBeGreaterThan(200); // the changes do move slides
		expect(wrong).toBe(0);
		expect(refused).toBeLessThan(400);
	});
	it('is rarely another one when the writers have an older version, which does not say what it put in or took out', () => {
		const { wrong, wrongByNumber } = count(6, 2, { says: false });
		expect(wrong).toBeLessThan(40);
		expect(wrongByNumber).toBeGreaterThan(20 * wrong);
	});
	it.each([[7, 1], [20, 2], [21, 3]])('is refused only when it was deleted (seed %i, %i changes)', (seed, changes) => {
		const { refused, refusedThere } = count(seed, changes);
		expect(refused).toBeGreaterThan(50);
		expect(refusedThere).toBe(0);
	});
	it.each([[8, 2], [9, 3]])('is rarely another one when the changes come as one update, as after a lost connection (seed %i, %i changes)', (seed, changes) => {
		expect(count(seed, changes, { together: true }).wrong).toBeLessThanOrEqual(5); // today's number, to bring to 0 (#4767)
	});

	const T = '# Same\n\nWords.';
	const CLASS = `<!-- _class: quote -->\n\n${T}`;
	const CODE = (name: string) => `# Config\n\n\`\`\`yaml\n---\nname: ${name}\n\`\`\``;
	const EDITED = '# Same\n\nOther words.';
	const join = (...slides: string[]) => slides.join('\n\n---\n\n');
	const copy = (slide: number, ...slides: string[]): Shared => ({ text: join(...slides), known: { slide } });
	const op = (slide: number, moved: number[], ...slides: string[]): Shared => ({ text: join(...slides), known: { slide, moved } });
	it.each<[string, string, Shared[], number]>([
		['the original, after a copy went below it and it was edited', join('# A', T, '# B'), [copy(2, '# A', T, T, '# B'), join('# A', EDITED, T, '# B')], 1],
		['the original, after a copy went above it and the copy was edited', join('# A', T, '# B'), [copy(1, '# A', T, T, '# B'), join('# A', EDITED, T, '# B')], 2],
		['its own, after another slide moved past both and one was edited', join('# A', T, T, '# B'), [op(1, [0, 2, 3, 1], '# A', '# B', T, T), join('# A', '# B', EDITED, T)], 2],
		['its own, after the other one moved away and was edited', join('# A', T, T, '# B'), [op(3, [0, 1, 3, 2], '# A', T, '# B', T), join('# A', T, '# B', EDITED)], 1],
		['its own, after it moved past the other one and more, and the other was edited', join('# A', T, T, '# B'), [op(3, [0, 3, 1, 2], '# A', T, '# B', T), join('# A', EDITED, '# B', T)], 3],
		['its own, after the other one was deleted and put back, and one was edited', join('# A', T, T, '# B'), [op(1, [0, 1, -1, 2], '# A', T, '# B'), copy(2, '# A', T, T, '# B'), join('# A', EDITED, T, '# B')], 1],
		['none, after it was deleted and put back, and one was edited', join('# A', T, T, '# B'), [op(1, [0, -1, 1, 2], '# A', T, '# B'), copy(1, '# A', T, T, '# B'), join('# A', EDITED, T, '# B')], -1],
		['its own, after its twin was edited and a slide was added above', join('# A', T, T, '# B'), [join('# A', T, EDITED, '# B'), join('# New', '# A', T, EDITED, '# B')], 2],
		['its own, after its twin got a class line and moved past it', join('# A', T, T, '# B'), [join('# A', T, CLASS, '# B'), op(1, [0, 2, 1, 3], '# A', CLASS, T, '# B')], 2],
		['its own, after it got a class line and moved past its twin', join('# A', T, T, '# B'), [join('# A', CLASS, T, '# B'), op(2, [0, 2, 1, 3], '# A', T, CLASS, '# B')], 2],
		['its own, after a copy of it got a class line and moved above it', join('# A', T, '# B'), [copy(2, '# A', T, T, '# B'), join('# A', T, CLASS, '# B'), op(1, [0, 2, 1, 3], '# A', CLASS, T, '# B')], 2],
		['its own, after it got a class line and an older version moved it past its twin', join('# A', T, T, '# B'), [join('# A', CLASS, T, '# B'), join('# A', T, CLASS, '# B')], 2],
		['its own, after a slide with nearly the same code block moved above it', join('# A', CODE('one'), CODE('two'), '# B'), [op(1, [0, 2, 1, 3], '# A', CODE('two'), CODE('one'), '# B')], 2],
		['the same with an older version', join('# A', CODE('one'), CODE('two'), '# B'), [join('# A', CODE('two'), CODE('one'), '# B')], 2],
	])('is %s', (_, deck, texts, at) => {
		expect(follow(deck, 1, texts)).toBe(at);
	});

	it.each<[string, string, Shared[], number]>([
		['a copy went below it and it was edited', join('# A', T, '# B'), [copy(2, '# A', T, T, '# B'), join('# A', EDITED, T, '# B')], 1],
		['a copy went below it and it got a class line', join('# A', T, '# B'), [copy(2, '# A', T, T, '# B'), join('# A', CLASS, T, '# B')], 1],
		['it was edited, and another slide to what it said', join('# A', T, '# B', '# C'), [join('# A', EDITED, '# B', '# C'), join('# A', EDITED, '# B', T)], 1],
	])('is its own when, in one update, %s', (_, deck, texts, at) => {
		expect(follow(deck, 1, texts, true)).toBe(at);
	});

	it('is its own after a pick on it that is not drawn yet, when the other slide that reads the same moved above it', () => {
		const start = join('# A', T, T, '# B');
		const picked = join('# A', EDITED, T, '# B');
		const hub = createFocusHub({ outliner: deckOutliner });
		hub.update(start);
		const held = holdSlide(hub.outline() as DeckIndex, 1) as HeldSlide;
		const { carry, put } = session(start);
		put(picked);
		hub.update(picked); // Compose tells the index about its own edit at once
		put({ text: join('# A', T, EDITED, '# B'), known: { slide: 1, moved: [0, 2, 1, 3] } });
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
		expect(carryOf('a', 'ab', 'abc', 'abcd').between('a', 'abcd')).toEqual([{ text: 'ab', at: 1 }, { text: 'abc', at: 2 }, { text: 'abcd', at: 3 }]);
		expect(carryOf('a', 'ab', 'abc', 'abcd').between('ab', 'abc')).toEqual([{ text: 'abc', at: 2 }]);
	});
	it('leave out those inside a run of typing, and keep the ones around a change that can alter the slides', () => {
		const carry = new TextCarry('ab');
		let text = 'ab';
		const type = (at: number, insert: string) => {
			text = text.slice(0, at) + insert + text.slice(at);
			carry.changed([{ retain: at }, { insert }], text);
		};
		for (const letter of 'cdefg') type(text.length, letter);
		expect(carry.between('ab', text)).toEqual([{ text: 'abcdefg', at: 5 }]);
		type(3, '\n');
		for (const letter of 'hij') type(text.length, letter);
		expect(carry.between('ab', text).map((x) => x.at)).toEqual([5, 6, 9]);
	});
	it('leave out one where an open code block swallows the slides below it', () => {
		const deck = (mid: string) => [`# One${mid}`, '# Two', '# Three'].join('\n\n---\n\n');
		const texts = [deck(''), deck('\n\n```js'), deck('\n\n```js\n```'), deck('\n\n```js\n```\n\nEnd')];
		expect(carryOf(...texts).between(texts[0], texts[3])).toEqual([{ text: texts[2], at: 2 }, { text: texts[3], at: 3 }]);
	});
	it('start at the last time the first one was shared: a slide deleted and put back keeps its id', () => {
		expect(carryOf('a', 'b', 'a', 'c').between('a', 'c')).toEqual([{ text: 'c', at: 3 }]);
	});
	it('are only the last one for a text the session never shared, or when too many came at once', () => {
		expect(carryOf('a', 'b', 'c').between('x', 'c')).toEqual([{ text: 'c', at: 2 }]);
		expect(carryOf('a', 'b', 'c').between('a', 'x')).toEqual([{ text: 'x', at: -1 }]);
		expect(carryOf(...Array.from({ length: 600 }, (_, i) => `t${i}`)).between('t0', 't599')).toEqual([{ text: 't599', at: 599 }]);
	});
});

/** 3,000 decks where a co-editor types a word in the slide I move or delete, before I see it. Another slide reads the same.
 *  `apart`: the word is in the deck, but not in the slide it was typed in. `lost`: it is not in the deck. */
function typedMeanwhile(seed: number, move: boolean, place: string) {
	const pick = seeded(seed);
	const counts = { apart: 0, refused: 0, lost: 0 };
	for (let run = 0; run < 3000; run++) {
		const deck: Slide[] = Array.from({ length: 6 }, (_, key) => ({ key, text: `# Slide ${key}\n\nWhat slide ${key} says, in ${pick(90)} words.` }));
		const mine = pick(6);
		deck[mine === 5 ? 4 : mine + 1].text = deck[mine].text;
		const before = deckOf(deck);
		const live = session(before);
		const typed = deck.map((s, i) => (i === mine ? { ...s, text: place === 'middle' ? s.text.replace('says', 'says TYPED') : `${s.text} TYPED` } : s));
		live.put(deckOf(typed));
		const next = [...deck];
		const [slide] = next.splice(mine, 1);
		const to = move ? (mine + 1 + pick(5)) % 6 : mine;
		if (move) next.splice(to, 0, slide);
		const view = live.carry.viewOf(before);
		if (!view || deckOf(next) === before) continue; // the two that read the same traded places: no text changed
		// As `write` in live-controller.ts does it.
		const edits = view.placeKnown(deckOf(next), true, { slide: to, moved: deck.map((s) => next.indexOf(s)) })?.edits ?? onMovedSlide(view, deckOf(typed), deckOf(next));
		if (!edits) {
			counts.refused++;
			continue;
		}
		let text = deckOf(typed);
		for (const { from, to: end, insert } of [edits].flat()) text = text.slice(0, from) + insert + text.slice(end);
		if (!text.includes('TYPED')) counts.lost++;
		else if (!text.split('\n\n---\n\n').includes(typed[mine].text)) counts.apart++;
	}
	return counts;
}

describe('a word a co-editor types in the slide I move or delete, when another slide reads the same', () => {
	// A move is "take out here, put in there", so a word typed in the slide meanwhile clashes with it, also at its end: the move is
	// refused, and can be made again. Today's numbers, to bring to 0 (#4767).
	it.each([[10, 'middle', 0, 2423], [12, 'end', 0, 1969]])('is not lost by a move, but is refused (seed %i, typed at its %s)', (seed, place, apart, refused) => {
		const now = typedMeanwhile(seed, true, place);
		expect(now.lost).toBe(0);
		expect(now.apart).toBeLessThanOrEqual(apart);
		expect(now.refused).toBeLessThanOrEqual(refused);
	});
	it.each([[11, 'middle'], [13, 'end']])('is not lost when the slide is deleted (seed %i, typed at its %s)', (seed, place) => {
		expect(typedMeanwhile(seed, false, place).lost).toBe(0);
	});
});
