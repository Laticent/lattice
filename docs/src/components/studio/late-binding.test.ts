import { describe, expect, it } from 'vitest';
import { createLateBinding, createTaker } from './late-binding';
import type { SceneRef } from './present-guide';

// The quick reading runs the slide together; the full one breaks its paragraphs, so its offsets sit one further on.
const quick = 'Title. One. Two.';
const full = 'Title.\n\nOne. Two.';
const ONE = quick.indexOf('One');
const TWO = quick.indexOf('Two');
const STARTS = [0, ONE, TWO];
const span = (text: string, unit: string, act: string, i: number) => ({ start: full.indexOf(text), end: full.indexOf(text) + text.length, unit, act, id: { i } });
// A plain slide plays as a statement, whose key beat is the first part it names: here the first bullet.
const refs = [span('Title.', 'heading', 'frame', 1), span('One.', 'item', 'visit', 1), span('Two.', 'item', 'visit', 2)] as readonly SceneRef[];
const landed = { text: full, refs };
const waiting = { text: quick };

const setup = () => {
	document.body.innerHTML = '<section><h2>Title</h2><ul><li>One</li><li>Two</li></ul></section>';
	return { late: createTaker(), record: { text: quick }, section: document.querySelector('section') };
};

describe('late-binding — a binding that lands while its slide is read', () => {
	it('is taken at the next sentence, at its place in the full text, and kept to the end of the slide', () => {
		const { late, record, section } = setup();
		expect(late.take(record, waiting, 0, STARTS, section)).toBeNull();
		expect(late.take(record, landed, ONE, STARTS, section)).toEqual({ refs, at: full.indexOf('One') });
		late.after(record, true);
		expect(late.take(record, landed, TWO, STARTS, section)).toEqual({ refs, at: full.indexOf('Two') });
	});

	it('follows the words where the two readings split their sentences differently', () => {
		const { late, section } = setup();
		// Six sentences in the quick reading, three in the full one.
		const read = 'Steps. Draft. One "clause". Review. Ship it.';
		const text = 'Steps.\n\nDraft: One “clause”. Review: Ship it.';
		const item = (from: string, to: string, i: number) => ({ start: text.indexOf(from), end: text.indexOf(to) + to.length, unit: 'item', act: 'visit', id: { i } });
		const bound = { text, refs: [item('Draft', 'clause”.', 1), item('Review', 'it.', 2)] as readonly SceneRef[] };
		const starts = ['Steps', 'Draft', 'One', 'Review', 'Ship'].map((w) => read.indexOf(w));
		const record = { text: read };
		const places = starts.map((at) => late.take(record, bound, at, starts, section)?.at);
		expect(places).toEqual(['Steps', 'Draft', 'One', 'Review', 'Ship'].map((w) => text.indexOf(w)));
	});

	it('is left alone on a slide with no key beat', () => {
		const { late, record, section } = setup();
		expect(late.take(record, { text: full, refs: refs.slice(0, 1) }, 0, STARTS, section)).toBeNull();
	});

	it('is left alone when the deck turns to somber with a light already up', () => {
		const { late, record, section } = setup();
		late.after(record, true); // another delivery's beat: `take` was never asked
		expect(late.take(record, landed, ONE, STARTS, section)).toBeNull();
	});

	it('is left alone when the key beat starts partway through a sentence being read', () => {
		const { late, section } = setup();
		const read = 'Title One. Two.';
		expect(late.take({ text: read }, landed, 0, [0, read.indexOf('Two')], section)).toBeNull();
	});

	it('is left alone when the same words come in another order', () => {
		const { late, record, section } = setup();
		expect(late.take(record, { text: 'One. Title. Two.', refs }, 0, STARTS, section)).toBeNull();
	});

	it('is left alone when a word differs', () => {
		const { late, record, section } = setup();
		expect(late.take(record, { text: full.replace('Two', 'Three'), refs }, 0, STARTS, section)).toBeNull();
	});

	it('is left alone once the key beat has been read', () => {
		const { late, record, section } = setup();
		late.take(record, waiting, ONE, STARTS, section);
		late.after(record, false);
		expect(late.take(record, landed, TWO, STARTS, section)).toBeNull();
	});

	it('is left alone for the sentence being said, when a pause asks about it again', () => {
		const { late, record, section } = setup();
		late.take(record, waiting, 0, STARTS, section);
		late.take(record, waiting, ONE, STARTS, section);
		expect(late.take(record, landed, ONE, STARTS, section), 'the key beat, resumed partway').toBeNull();
		const other = { text: quick };
		late.take(other, waiting, 0, STARTS, section);
		expect(late.take(other, landed, 0, STARTS, section), 'the title, resumed partway').toBeNull();
		expect(late.take(other, landed, ONE, STARTS, section), 'the next sentence').toEqual({ refs, at: full.indexOf('One') });
	});

	it('is left alone while the slide already shows a light, so the light never jumps', () => {
		const { late, record, section } = setup();
		late.take(record, waiting, 0, STARTS, section);
		late.after(record, true);
		expect(late.take(record, landed, ONE, STARTS, section)).toBeNull();
	});

	it('starts over when the reading ends, and for another slide', () => {
		const { late, record, section } = setup();
		late.take(record, waiting, 0, STARTS, section);
		late.after(record, true);
		expect(late.take(record, landed, -1, STARTS, section)).toBeNull();
		expect(late.take(record, landed, 0, STARTS, section), 'the same slide, played again').toEqual({ refs, at: 0 });
		expect(late.take({ text: quick }, waiting, 0, STARTS, section), 'another slide').toBeNull();
	});

	it('takes nothing without a slide to read it on', () => {
		const { late, record } = setup();
		expect(late.take(record, landed, 0, STARTS, null)).toBeNull();
	});

	it('is asked only in somber, only for a slide with no binding of its own, and never for a greeting', () => {
		const { record, section } = setup();
		const beat = { record, bookend: false, delivery: 'somber', landed: () => landed, at: ONE, starts: STARTS, section: () => section };
		expect(createLateBinding().boundFor(beat)).toEqual({ refs, at: full.indexOf('One') });
		expect(createLateBinding().boundFor({ ...beat, delivery: 'restrained' })).toBeNull();
		expect(createLateBinding().boundFor({ ...beat, delivery: 'expressive' })).toBeNull();
		expect(createLateBinding().boundFor({ ...beat, bookend: true })).toBeNull();
		expect(createLateBinding().boundFor({ ...beat, record: landed, delivery: 'restrained', at: 3 }), 'its own').toEqual({ refs, at: 3 });
	});
});
