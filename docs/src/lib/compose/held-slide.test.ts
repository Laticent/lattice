import { describe, expect, it } from 'vitest';
import { slideSteps } from '@/components/studio/live/slide-edits';
import { editOf } from '@/components/studio/live/text-edits';
import { buildDeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import { followHeld, type HeldSlide, heldAt, holdSlide, isSwallowed } from './held-slide';

const deckOf = (slides: string[]) => slides.join('\n\n---\n\n');
const A = '# A\n\nWords of A.';
const B = '# B\n\nWords of B.';
const C = '# C\n\nWords of C.';
const OPEN = `${A}\n\n\`\`\`yaml\na: 1`;
const SHUT = `${OPEN}\n\`\`\``;

/** Slide `n` of `decks[0]` is held while a live session's changes make the others, one by one. `lost`: its id is gone each time.
 *  `slides`: for each change, the slide its writer put in or took out, when it says so. */
function follow(n: number, decks: string[][], lost = false, slides: number[] = []) {
	let deck = buildDeckIndex(deckOf(decks[0]));
	const held = holdSlide(deck, n);
	if (!held) throw new Error('no such slide');
	const at = decks.slice(1).map((next, k) => {
		const was = deck.source;
		deck = lost ? buildDeckIndex(deckOf(next)) : updateDeckIndex(deck, deckOf(next));
		const known = slides[k] === undefined ? null : slideSteps(was, deck.source, { slide: slides[k] });
		const edits = known?.map((s) => s.edit) ?? [editOf(was, deck.source) ?? { from: 0, to: 0, insert: '' }];
		followHeld(deck, { was, steps: edits.flatMap(({ from, to, insert }) => [{ from, to, insert: '' }, { from, to: from, insert }]), many: false });
		return heldAt(held, deck);
	});
	return { at, held, deck };
}

describe('a slide whose id is gone', () => {
	it('is where it was, or further down by what was added above', () => {
		expect(follow(1, [[A, B, B], [A, B, B], [`${A} More.`, B, B], [C, `${A} More.`, B, B], [C, `${A} More.`, B, B, A]], true).at).toEqual([1, 1, 2, 2]);
	});
	it('is found after a co-editor opened a code block on it and closed it', () => {
		expect(follow(1, [[C, A, B, C], [C, OPEN, B, C], [C, SHUT, B, C]]).at).toEqual([1, 1]);
	});
	it('is not another one that starts the same, when it was deleted with its code block open', () => {
		expect(follow(1, [[SHUT, OPEN, B], [SHUT, B]], true).at).toEqual([-1]);
	});
	it('is not the next one, which takes its id over then', () => {
		expect(follow(1, [[C, OPEN, B, A], [C, B, A]]).at).toEqual([-1]);
	});
	it('is not a new one with an open code block that swallowed it, which can take its id over', () => {
		expect(follow(2, [[A, B, C], ['# D\n\n```js\nx', A, B, C], ['# D\n\n```js\nx\n```', A, B, C]]).at).toEqual([-1, 3]);
	});
	it('is none of two that could be it', () => {
		expect(follow(1, [[C, A, B], [A, B, A]], true).at).toEqual([-1]);
		expect(follow(1, [[C, A, B, A], [C, B, A]], true).at).toEqual([-1]);
	});
	it('is known beside a copy of it, above or below', () => {
		const E = `${B} Edited.`;
		for (const mine of [2, 1]) expect(follow(1, [[A, B, C], [A, B, B, C], [A, B, E, C]], true, [3 - mine]).at).toEqual([mine, mine]);
		for (const mine of [2, 1]) expect(follow(1, [[A, B, C], [A, B, B, C], [A, E, B, C]], true, [3 - mine]).at).toEqual([mine, mine]);
	});
	it('is refused for good when it was deleted beside one that reads the same, also when that is undone', () => {
		const E = `${B} Edited.`;
		expect(follow(1, [[A, B, B, C], [A, B, C], [A, E, C]], false, [1]).at).toEqual([-1, -1]);
		expect(follow(1, [[A, B, B, C], [A, B, C], [A, B, B, C]], false, [1, 1]).at).toEqual([-1, -1]);
	});
	it('is still known when the other one that reads the same was deleted, and put back', () => {
		expect(follow(1, [[A, B, B, C], [A, B, C], [A, B, B, C]], false, [2, 1]).at).toEqual([1, 2]);
		expect(follow(2, [[A, B, B, C], [A, B, C]], false, [1]).at).toEqual([1]);
	});
	it('is not a new slide where it was deleted', () => {
		expect(follow(1, [[A, B, C], [A, C], [A, '# D', C]]).at).toEqual([-1, -1]);
		expect(follow(1, [[A, B, C], [A, C], [A, B, C]]).at).toEqual([-1, 1]);
	});
	it('is still known when its twin is edited, or another slide is deleted', () => {
		expect(follow(1, [[A, B, B, C], [A, B, `${B} Edited.`, C]]).at).toEqual([1]);
		expect(follow(1, [[A, B, B, C], [A, B, B]]).at).toEqual([1]);
	});
	it('is not the one that swallowed it, and is found again once that one closes', () => {
		expect(follow(1, [[C, A, B], [C, A, `${B}\n\n\`\`\`js\nx`], [`${B}\n\n\`\`\`js\nx`, C, A], [`${B}\n\n\`\`\`js\nx\n\`\`\``, C, A]]).at).toEqual([1, -1, 2]);
	});
	it('is refused when another reads the same, and the deck it was held in was older, or four were held since', () => {
		const E = `${B} Edited.`;
		const [was, now] = [[A, B, B, C], [A, E, B, C]].map((d) => buildDeckIndex(deckOf(d)));
		expect(heldAt(holdSlide(was, 1, now) as HeldSlide, now)).toBe(-1);
		const first = holdSlide(was, 1) as HeldSlide;
		for (let n = 0; n < 3; n++) holdSlide(was, 0);
		expect(heldAt(first, now)).toBe(1);
		const second = holdSlide(was, 1) as HeldSlide;
		for (let n = 0; n < 4; n++) holdSlide(was, 0);
		expect(heldAt(second, now)).toBe(-1);
	});
	it('is known when it was held in the text an own change made, before that change came by', () => {
		const was = deckOf([A, B, B, C]);
		const deck = buildDeckIndex(`${was}\n`);
		const held = holdSlide(deck, 1) as HeldSlide;
		followHeld(deck, { was, steps: [{ from: was.length, to: was.length, insert: '\n' }], many: false });
		const at = deck.source.indexOf(B) + B.length;
		const next = updateDeckIndex(deck, `${deck.source.slice(0, at)} More.${deck.source.slice(at)}`);
		followHeld(next, { was: deck.source, steps: [{ from: at, to: at, insert: ' More.' }], many: false });
		expect(heldAt(held, next)).toBe(1);
	});
	it('is known when several slides above those that read the same made way for one more', () => {
		expect(follow(2, [[A, C, B, B], [B, B, B]]).at).toEqual([1]);
	});
	it('is known again after it was hidden and the slides above changed, not when those that read the same did', () => {
		expect(follow(1, [[A, B, B, C], [OPEN, B, B, C], [A, '# B\n\nOther.', B, C]]).at).toEqual([-1, -1]);
		expect(follow(1, [[A, B, B, C], [OPEN, B, B, C], [C, A, B, B, C]]).at[1]).toBe(2);
		expect(follow(2, [[A, C, B, B], [OPEN, C, B, B], [C, A, B, B]]).at).toEqual([-1, 2]);
	});
	it('is not a blank one', () => {
		expect(follow(1, [[A, '', B], [C, '', A]], true).at).toEqual([-1]);
	});
});

describe('a slide that an open code block swallowed', () => {
	const swallowed = (n: number, ...decks: string[][]) => {
		const { held, deck } = follow(n, decks);
		return isSwallowed(held, deck);
	};
	it('is told from one that was deleted', () => {
		expect(swallowed(1, [A, B, C], [OPEN, B, C])).toBe(true);
		expect(swallowed(1, [A, B, C], [A, C])).toBe(false);
		expect(swallowed(1, [A, B, `${B} More.`], [A, `${B} More.`])).toBe(false);
		expect(swallowed(1, [A, '', B], [OPEN, '', B])).toBe(false);
		expect(swallowed(1, [A, B, B], [OPEN, B])).toBe(false);
	});
});
