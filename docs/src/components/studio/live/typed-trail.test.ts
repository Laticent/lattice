import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { TypedTrail } from './typed-trail';

/** A shared text with its trail, as the session keeps them. */
function shared(start: string) {
	const doc = new Y.Doc();
	const y = doc.getText('t');
	y.insert(0, start);
	const trail = new TypedTrail();
	trail.reset(start);
	y.observe((e) => trail.changed(e.delta, y.toString()));
	const type = (base: string, next: string) => {
		const p = trail.place(base, next);
		if (!p) return false;
		doc.transact(() => {
			for (const e of p.edits) {
				y.delete(e.from, e.remove);
				y.insert(e.from, e.insert);
			}
		});
		p.took(y.toString());
		return true;
	};
	return { y, trail, type };
}

describe('TypedTrail', () => {
	it('a word typed before a change is shown stays one word, in order, beside a co-editor typing at the same place', () => {
		const { y, type } = shared('ab');
		y.insert(1, 'XY'); // theirs, not shown to us yet
		expect(type('ab', 'a1b')).toBe(true);
		y.insert(1, 'Z');
		expect(type('a1b', 'a12b')).toBe(true);
		expect(type('a12b', 'a123b')).toBe(true);
		expect(y.toString()).toContain('123');
		expect([...y.toString()].sort().join('')).toBe([...'aXYZ123b'].sort().join(''));
	});

	it('deleting a word keeps what a co-editor typed inside it', () => {
		const { y, type } = shared('one word here');
		y.insert(6, 'NEW');
		expect(type('one word here', 'one here')).toBe(true);
		expect(y.toString()).toBe('one NEWhere');
	});

	it('both deleting the same letter deletes it once', () => {
		const { y, type } = shared('abcd');
		y.delete(1, 1);
		expect(type('abcd', 'acd')).toBe(true);
		expect(y.toString()).toBe('acd');
	});

	it('changes in two places at once, and line endings, keep every position', () => {
		const { y, type } = shared('one\r\ntwo\r\nthree');
		y.doc?.transact(() => {
			y.insert(0, '>>\r\n');
			y.insert(y.length, '\r\n<<');
		});
		expect(type('one\r\ntwo\r\nthree', 'one\r\ntwo!\r\n\r\nthree')).toBe(true);
		expect(y.toString()).toBe('>>\r\none\r\ntwo!\r\n\r\nthree\r\n<<');
	});

	it('a slide moved past one a co-editor is writing in leaves their words where they typed them', () => {
		const { y, type } = shared('# A\n\n---\n\n# Bee\n\n---\n\n# C\n');
		y.insert(y.toString().indexOf('Bee') + 3, ' theirs');
		expect(type('# A\n\n---\n\n# Bee\n\n---\n\n# C\n', '# Bee\n\n---\n\n# C\n\n---\n\n# A\n')).toBe(true);
		expect(y.toString()).toBe('# Bee theirs\n\n---\n\n# C\n\n---\n\n# A\n');
	});

	it('bolding words a co-editor is changing keeps their change', () => {
		const gone = shared('Say one two three now');
		gone.y.delete(7, 4);
		expect(gone.type('Say one two three now', 'Say **one two three** now')).toBe(true);
		expect(gone.y.toString()).toBe('Say **one three** now');
		const more = shared('Say one two three now');
		more.y.insert(10, 'XX');
		expect(more.type('Say one two three now', 'Say **one two three** now')).toBe(true);
		expect(more.y.toString()).toBe('Say **one twXXo three** now');
	});

	it('an emoji replaced by its neighbor is replaced whole', () => {
		const { y, type } = shared('Hi \u{1F600} there');
		expect(type('Hi \u{1F600} there', 'Hi \u{1F601} there')).toBe(true);
		expect(y.toString()).toBe('Hi \u{1F601} there');
	});

	it('a rendered text forgets the ones before it, and an unknown text has no place', () => {
		const { y, trail, type } = shared('a');
		y.insert(1, 'b');
		trail.rendered('ab');
		expect(type('a', 'ax')).toBe(false);
		expect(type('ab', 'abc')).toBe(true);
		trail.reset();
		expect(type('abc', 'abcd')).toBe(false);
	});
});
