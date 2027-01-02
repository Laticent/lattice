import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { setFrontMatterTerms, type TermEntry } from '@/lib/front-matter';
import { termEntries } from '@/lib/resolve-narration';
import { stepsOf } from '@/test/text-delta';
import { addAfterAt, deleteAt, dropAt, moveAt } from '../deck-apply';
import { mergeTerms, onMovedSlide, placeIn, slideIn, wordsShown } from './session-click';
import { editOf, TextCarry } from './text-carry';

// Where a slide on screen stands in a newer text, one rule at a time. The rules together, over random edits, are in
// live-controller.test.ts.

const SEP = '\n\n---\n\n';
const slide = (body: string, heading = 'Agenda') => `# ${heading}\n\n${body}`;
const at = (unit: number, part = 0) => ({ unit, part });

/** A deck on screen, and a co-editor's changes to it that are not drawn yet. */
function deck(...slides: string[]) {
	const text = slides.join(SEP);
	const doc = new Y.Doc();
	const y = doc.getText('t');
	y.insert(0, text);
	const carry = new TextCarry(text);
	y.observe((e) => carry.changed(stepsOf(e.delta), y.toString()));
	const theirs = (edit: (s: string) => string) => {
		const e = editOf(y.toString(), edit(y.toString()));
		if (e) y.applyDelta([...(e.from ? [{ retain: e.from }] : []), ...(e.to > e.from ? [{ delete: e.to - e.from }] : []), ...(e.insert ? [{ insert: e.insert }] : [])]);
	};
	const view = () => {
		const v = carry.viewOf(text);
		if (!v) throw new Error('the deck on screen is lost');
		return v;
	};
	return { text, theirs, now: () => y.toString(), slide: (i: number) => slideIn(view(), y.toString(), i), moved: (next: string) => onMovedSlide(view(), y.toString(), next), shown: (p: { unit: number; part: number }) => wordsShown(text, y.toString(), p), place: (p: { unit: number; part: number }) => placeIn(view(), y.toString(), p) };
}

describe('slideIn: the slide on screen, by its number in the newest text', () => {
	const FIRST = 'We open with the numbers for the quarter.';
	const SECOND = 'Then the plan, in three short steps.';
	const THIRD = 'Last, what we need from all of you.';

	it('takes the one slide with its heading, only when the heading was on one slide before', () => {
		const one = deck(slide(FIRST, 'One'), slide(SECOND, 'Two'), slide(THIRD, 'Three'));
		one.theirs((s) => moveAt(s, at(1), 1).source);
		one.theirs((s) => s.replace(SECOND, 'All new words here.'));
		expect(one.slide(1)).toBe(2);
		const two = deck(slide(FIRST), slide(SECOND), slide(THIRD, 'Three'));
		two.theirs((s) => deleteAt(s, at(0)).source);
		two.theirs((s) => s.replace('Then the plan', 'Then our plan'));
		expect(two.slide(0), 'the other Agenda is not it').toBe(null);
	});

	it('refuses when its heading is on a new slide and it stands where it was under another one', () => {
		const d = deck(slide(FIRST, 'One'), slide(SECOND, 'Two'));
		d.theirs((s) => s.replace('# Two', '# Our plan'));
		d.theirs((s) => `${s}${SEP}${slide(THIRD, 'Two')}`);
		expect(d.slide(1)).toBe(null);
	});

	it('knows a slide with a shared heading after most of it was written anew', () => {
		const d = deck(slide(FIRST), slide(SECOND), slide(THIRD));
		d.theirs((s) => s.replace(', in three short steps.', ' that the whole team wrote together over the summer, and that nobody has read yet.'));
		expect(d.slide(1)).toBe(1);
	});

	it('does not take a similar slide put in the place of a deleted one', () => {
		const d = deck(slide(FIRST), slide(SECOND), slide(THIRD));
		d.theirs((s) => deleteAt(s, at(1)).source);
		d.theirs((s) => addAfterAt(s, at(0), slide(SECOND.replace('three', 'four'))).source);
		expect(d.slide(1)).toBe(null);
	});

	it('refuses when two new slides could be it', () => {
		const d = deck(slide(FIRST), slide(SECOND), slide(THIRD));
		d.theirs((s) => addAfterAt(s, at(0), slide(SECOND.replace('three', 'four'))).source);
		d.theirs((s) => s.replace('three short', 'three very short'));
		expect(d.slide(1)).toBe(null);
	});

	it('finds the first slide of a deck that was empty', () => {
		const d = deck('');
		d.theirs(() => `${slide(FIRST)}${SEP}${slide(SECOND)}`);
		expect(d.slide(0)).toBe(0);
	});
});

describe('placeIn', () => {
	it('has no place for an insert beside a slide they deleted', () => {
		const d = deck(slide('Our numbers.', 'One'), slide('Their plan.', 'Two'), slide('What we need.', 'Three'));
		d.theirs((s) => deleteAt(s, at(1)).source);
		expect(d.place(at(1))).toBe(null);
		expect(d.place(at(2))).toEqual(at(1));
	});

	it('finds a heading part by its words, else by its number while there are as many parts', () => {
		const parts = (...p: string[]) => `---\nsplit: headings\n---\n\n${p.map((x) => slide(`What ${x} says.`, x)).join('\n\n')}`;
		const added = deck(parts('One', 'Two', 'Three'));
		added.theirs((s) => s.replace('# Two', `${slide('What New says.', 'New')}\n\n# Two`));
		expect(added.place(at(0, 1)), 'a part added above').toEqual(at(0, 2));
		added.theirs((s) => s.replace('What Two says', 'What Two THEIRS says'));
		expect(added.place(at(0, 1)), 'and its words changed').toBe(null);
		const edited = deck(parts('One', 'Two', 'Three'));
		edited.theirs((s) => s.replace('What Two says', 'What Two THEIRS says'));
		expect(edited.place(at(0, 1))).toEqual(at(0, 1));
		expect([edited.shown(at(0, 0)), edited.shown(at(0, 1))], 'only the part they changed holds words not on screen').toEqual([true, false]);
	});
});

describe('onMovedSlide: a rewrite of the whole deck that changes one slide', () => {
	it('follows a slide they moved, and not one they moved and changed, nor a change over two slides', () => {
		const d = deck(slide('Our numbers.', 'One'), slide('Their plan.', 'Two'), slide('What we need.', 'Three'));
		d.theirs((s) => moveAt(s, at(1), 1).source);
		const change = d.moved(d.text.replace('Their plan', 'Their best plan'));
		expect(change && d.now().slice(0, change.from) + change.insert + d.now().slice(change.to)).toBe(d.now().replace('Their plan', 'Their best plan'));
		expect(d.moved(d.text.replace('Their plan', 'Their best plan').replace('Our numbers', 'My numbers'))).toBe(null);
		d.theirs((s) => s.replace('Their plan.', 'Their plan, in short.'));
		expect(d.moved(d.text.replace('Their plan', 'Their best plan'))).toBe(null);
	});
});

describe('dropAt: a dragged slide lands on the side of the slide it was dropped at', () => {
	const names = (s: string) => [...s.matchAll(/^# (.+)$/gm)].map((m) => m[1]).join();
	const DECK = ['A', 'B', 'C', 'D'].map((n) => slide(`What ${n} says.`, n));
	for (const [what, from, to, moved, want] of [
		['dropped after C, which they moved above A', 0, 2, [2, -2], 'C,A,B,D'],
		['dropped before B, which they moved to the end', 3, 1, [1, 2], 'A,C,D,B'],
	] as const) it(what, () => {
		const d = deck(...DECK);
		const [unit, by] = moved;
		for (let k = 0; k < Math.abs(by); k++) d.theirs((s) => moveAt(s, at(unit + k * Math.sign(by)), by < 0 ? -1 : 1).source);
		const op = dropAt(d.text, at(from), to);
		expect(names(op(d.now(), (p) => d.place(p) as ReturnType<typeof at>).source)).toBe(want);
	});
});

describe('mergeTerms', () => {
	it('takes out a term this person removed and keeps the one a co-editor added', () => {
		const deckWith = (...terms: string[]) => setFrontMatterTerms('---\ntitle: T\n---\n\n# One\n', terms.map((t) => [t, { expansion: `what ${t} means` }] as [string, TermEntry]));
		const next = mergeTerms(deckWith('ARR', 'CRO', 'NPS'), deckWith('ARR', 'CRO'), [['ARR', { expansion: 'what ARR means' }]]);
		expect([...termEntries(next as string).keys()]).toEqual(['ARR', 'NPS']);
	});
});
