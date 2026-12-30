// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { describe, expect, it } from 'vitest';
import { slideNote } from '../../../../lib/core/slide-notes.mjs';
import { type NoteName, setSlideNote } from './slide-notes';

// A slide's four notes in its source: `@note`, `@say`, `@alt`, `@handout`
// (engineering/decisions/2026-11-20-four-notes.md). Each is read and written on its own, and no
// write ever touches a comment that is not that note.

const SLIDE = '<!-- @meta{layout=kpi} -->\n\n## Revenue\n\n1. $4M\n   - Net';
const NAMES: NoteName[] = ['note', 'say', 'alt', 'handout'];

describe('one note at a time', () => {
	it('reads nothing on a slide with no notes, whatever other comments it has', () => {
		const slide = `${SLIDE}\n\n<!-- remember to smile -->\n\n<!-- @meta{footer="Q3"} -->`;
		for (const name of NAMES) expect(slideNote(slide, name)).toBe('');
	});

	it('writes each note as `<!-- @name{…} -->` and reads it back', () => {
		for (const name of NAMES) {
			const out = setSlideNote(SLIDE, name, 'Pause on the number, then look up.');
			expect(out).toBe(`${SLIDE}\n\n<!-- @${name}{Pause on the number, then look up.} -->`);
			expect(slideNote(out, name)).toBe('Pause on the number, then look up.');
		}
	});

	it('replaces rather than stacks, and clears with empty text', () => {
		for (const name of NAMES) {
			const twice = setSlideNote(setSlideNote(SLIDE, name, 'first'), name, 'second');
			expect(slideNote(twice, name)).toBe('second');
			expect(twice.match(new RegExp(`@${name}\\{`, 'g'))).toHaveLength(1);
			expect(setSlideNote(twice, name, '')).toBe(SLIDE);
		}
	});

	it('joins several notes of one name as the engine does: paragraphs for note and handout, one line for say and alt', () => {
		const slide = (name: NoteName) => `# Hi\n\n<!-- @${name}{one} -->\n\n<!-- @${name}{two} -->`;
		expect(slideNote(slide('note'), 'note')).toBe('one\n\ntwo');
		expect(slideNote(slide('handout'), 'handout')).toBe('one\n\ntwo');
		expect(slideNote(slide('say'), 'say')).toBe('one two');
		expect(slideNote(slide('alt'), 'alt')).toBe('one two');
	});

	it('keeps the four apart: setting one never moves another', () => {
		let src = '# Hi';
		src = setSlideNote(src, 'note', 'Pause before the number.');
		src = setSlideNote(src, 'alt', 'A revenue bar chart, up 40 percent.');
		src = setSlideNote(src, 'say', 'Q3 revenue reached forty million.');
		src = setSlideNote(src, 'handout', 'Measured over 30 days.');
		src = setSlideNote(src, 'note', 'New note.');
		expect(slideNote(src, 'note')).toBe('New note.');
		expect(slideNote(src, 'alt')).toBe('A revenue bar chart, up 40 percent.');
		expect(slideNote(src, 'say')).toBe('Q3 revenue reached forty million.');
		expect(slideNote(src, 'handout')).toBe('Measured over 30 days.');
	});
});

describe('a plain comment is not a note', () => {
	it('is never read as the speaker note', () => {
		expect(slideNote('<!-- @meta{layout=title} -->\n\n# Hi\n\n<!-- remember to smile -->', 'note')).toBe('');
	});

	it('survives every write, so an author’s own comment is never deleted', () => {
		const slide = '# Hi\n\n<!-- TODO: check the Q3 number -->\n\n<!-- @note{old} -->';
		const out = setSlideNote(slide, 'note', 'new');
		expect(out).toContain('<!-- TODO: check the Q3 number -->');
		expect(setSlideNote(out, 'note', '')).toBe('# Hi\n\n<!-- TODO: check the Q3 number -->');
	});

	it('the retired spellings are plain comments now: neither read nor removed', () => {
		// Built from the keys, not written out: the repo's old-form gate (test/unit/tools/no-old-note-forms.test.js) reads
		// every tracked file for the retired spellings.
		const old = ['# Hi', ...['note', 'say', 'describe', 'reader'].map((k) => `<!-- ${k}: x -->`)].join('\n\n');
		for (const name of NAMES) expect(slideNote(old, name)).toBe('');
		expect(setSlideNote(old, 'say', 'new')).toBe(`${old}\n\n<!-- @say{new} -->`);
	});

	it('a near miss is not a note: wrong case, an unknown name, unbalanced braces', () => {
		const slide = '# Hi\n\n<!-- @Say{x} -->\n\n<!-- @speaker{x} -->\n\n<!-- @say{x -->';
		expect(slideNote(slide, 'say')).toBe('');
		expect(setSlideNote(slide, 'say', 'y')).toBe(`${slide}\n\n<!-- @say{y} -->`);
	});

	it('a record and a panes marker are structure, kept through every write', () => {
		const panes = '## Title\n\n<!-- @meta{panes=35/65} -->\n<!-- @meta{pane=list} -->\n\n- a\n\n<!-- @meta{footer=x, pane="table"} -->\n\n| a |\n|---|\n| 1 |';
		const out = setSlideNote(panes, 'note', 'say the total');
		expect(out).toContain('<!-- @meta{panes=35/65} -->');
		expect(out).toContain('<!-- @meta{pane=list} -->');
		expect(out).toContain('<!-- @meta{footer=x, pane="table"} -->');
		expect(slideNote(out, 'note')).toBe('say the total');
		expect(setSlideNote(out, 'note', '')).toBe(panes);
	});
});

describe('the body round-trips whatever the author types', () => {
	it('a body holding `-->` or `--!>` is escaped on write and read back as typed', () => {
		for (const text of ['a --> b', 'x --!> y']) {
			const out = setSlideNote('# Hi', 'say', text);
			expect(out).not.toMatch(/--!?>(?! *$)/); // the only comment close is the note's own
			expect(slideNote(out, 'say')).toBe(text);
		}
	});

	it('unbalanced braces are escaped, so the note stays a note', () => {
		const out = setSlideNote('# Hi', 'alt', 'A set { opens and never closes');
		expect(slideNote(out, 'alt')).toBe('A set { opens and never closes');
	});

	it('a note shown inside a fenced code sample is content, never read or removed', () => {
		const slide = '# How to write one\n\n```markdown\n<!-- @note{an example} -->\n```';
		expect(slideNote(slide, 'note')).toBe('');
		expect(setSlideNote(slide, 'note', 'real')).toBe(`${slide}\n\n<!-- @note{real} -->`);
	});
});

describe('everything but the note stays as it was', () => {
	const typing = '# Hi  \n\n\n\nBody and ';
	it.each([
		['a note at the end is written in place', `${typing}\n\n<!-- @say{old} -->`, 'new', `${typing}\n\n<!-- @say{new} -->`],
		['a note at the end is taken out', `${typing}\n\n<!-- @say{old} -->`, '', typing],
		['a note in the middle moves to the end', `${typing}\n\n<!-- @say{old} -->\n\nMore. `, 'new', `${typing}\n\nMore. \n\n<!-- @say{new} -->`],
		['a note at the start is taken out', '<!-- @say{old} -->\n\n    code\n\n\nBody ', '', '    code\n\n\nBody '],
		['a note inside a line is taken out', 'One <!-- @say{old} --> two \nthree', '', 'One  two \nthree'],
		['a code sample keeps its blank lines', '```\ncode   \n\n\nmore\n```\n\n<!-- @say{old} -->\n\nBody', '', '```\ncode   \n\n\nmore\n```\n\nBody'],
		// Written there, the comment would end early and show its last lines on the slide.
		['a note in a list item gets a paragraph of its own', '- one\n  <!-- @say{old} -->', 'two\nlines', '- one\n\n<!-- @say{two\nlines} -->'],
		['a note in a quote gets a paragraph of its own', '> q\n> <!-- @say{old} -->', 'two\nlines', '> q\n> \n\n<!-- @say{two\nlines} -->'],
		['a note that ends a line gets a paragraph of its own', 'Body. <!-- @say{old} -->', 'two\n\nparas', 'Body. \n\n<!-- @say{two\n\nparas} -->'],
		['a note under an HTML block gets a paragraph of its own', '<div>\nx\n<!-- @say{old} -->', 'two\n\nparas', '<div>\nx\n\n<!-- @say{two\n\nparas} -->'],
		['a slide that is only a note', '<!-- @say{old} -->', '', ''],
	])('%s', (_, slide, text, want) => {
		expect(setSlideNote(slide, 'say', text)).toBe(want);
	});
});
