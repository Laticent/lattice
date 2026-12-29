import { describe, expect, it } from 'vitest';
import { deckToDoc } from './deck-doc';
import { slideChange } from './slide-change';

const doc = deckToDoc(['# One', '# Same', '# Three'].join('\n\n---\n\n'));
const copy = deckToDoc('# Same').child(0);
const [one, same, three] = doc.children;
const change = (...slides: (typeof one)[]) => slideChange(doc, doc.type.create(null, slides));

describe('what Compose says about a change to the slides', () => {
	it('names the slide put in, above or below one that reads the same', () => {
		expect(change(one, copy, same, three)).toEqual({ slide: 1 });
		expect(change(one, same, copy, three)).toEqual({ slide: 2 });
	});
	it('names the slide taken out', () => {
		expect(change(one, three)).toEqual({ slide: 1 });
		expect(change(one, same)).toEqual({ slide: 2 });
	});
	it('names the slide that moved, and where every slide went', () => {
		expect(change(three, one, same)).toEqual({ slide: 0, moved: [1, 2, 0] });
		expect(change(same, three, one)).toEqual({ slide: 2, moved: [2, 0, 1] });
	});
	it('says nothing when only the words of a slide changed', () => {
		expect(change(one, copy, three)).toBeUndefined();
		expect(change(one, same, three)).toBeUndefined();
	});
});
