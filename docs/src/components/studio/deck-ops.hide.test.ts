import { describe, expect, it } from 'vitest';
import { writeMeta } from '../../../../lib/core/meta-edit.mjs';
import { slideSourceHidden } from '../../../../lib/diagnostics/slice-equivalence-core.mjs';
import { setHiddenAt, withHidden } from './deck-apply';
import { isHiddenAt } from './deck-ops';

const deck = '---\npalette: indaco\n---\n\n# One\n\n---\n\n# Two\n\nBody.\n\n---\n\n# Three\n';

describe('hide / show a slide (2026-11-06-hidden-slides.md)', () => {
	it('Hide writes `<!-- @meta{hide} -->` on the slide and touches nothing else', () => {
		const r = setHiddenAt(deck, { unit: 1, part: 0 }, true);
		expect(r.source).toBe('---\npalette: indaco\n---\n\n# One\n\n---\n\n<!-- @meta{hide} -->\n# Two\n\nBody.\n\n---\n\n# Three\n');
		expect(isHiddenAt(r.source, { unit: 1, part: 0 })).toBe(true);
		expect(isHiddenAt(r.source, { unit: 0, part: 0 })).toBe(false);
		expect(r.active).toBe(1);
	});

	it('Show removes it, byte for byte back to the original', () => {
		const hidden = setHiddenAt(deck, { unit: 1, part: 0 }, true).source;
		expect(setHiddenAt(hidden, { unit: 1, part: 0 }, false).source).toBe(deck);
	});

	it('Show removes every hide line, either spelling', () => {
		const out = withHidden('<!-- @meta{hide=true} -->\n<!-- @meta{layout=content} -->\n<!-- @meta{hide} -->\n# Two', false);
		expect(out).toBe('<!-- @meta{layout=content} -->\n# Two');
		expect(slideSourceHidden(out)).toBe(false);
	});

	it('a hide shown in a code sample is not a directive and survives Show', () => {
		const sample = '# Teaching\n\n```md\n<!-- @meta{hide} -->\n```';
		expect(slideSourceHidden(sample)).toBe(false);
		expect(withHidden(sample, false)).toBe(sample);
		const hidden = withHidden(sample, true);
		expect(slideSourceHidden(hidden)).toBe(true);
		expect(withHidden(hidden, false)).toBe(sample);
	});

	it('a no-op when the slide is already in that state', () => {
		expect(setHiddenAt(deck, { unit: 0, part: 0 }, false).source).toBe(deck);
	});

	it('under split: headings, Hide on a part hides its whole `---` block, without cutting it', () => {
		const split = '---\nsplit: headings\n---\n\n## A\n\n---\n\n## B1\n\nb\n\n## B2\n\nb2\n';
		const r = setHiddenAt(split, { unit: 1, part: 1 }, true);
		expect(r.source).toBe('---\nsplit: headings\n---\n\n## A\n\n---\n\n<!-- @meta{hide} -->\n## B1\n\nb\n\n## B2\n\nb2\n');
		expect(isHiddenAt(r.source, { unit: 1, part: 0 })).toBe(true);
		expect(isHiddenAt(r.source, { unit: 1, part: 1 })).toBe(true);
		expect(setHiddenAt(r.source, { unit: 1, part: 1 }, false).source).toBe(split);
	});

	it('a `hide:` note survives Hide then Show, and a hide in indented code is left alone', () => {
		const note = '<!-- @meta{hide=if short on time} -->\n## A';
		const hidden = withHidden(note, true);
		expect(slideSourceHidden(hidden)).toBe(true);
		expect(withHidden(hidden, false)).toBe(note);
		const code = '## A\n\n    <!-- @meta{hide} -->';
		expect(withHidden(withHidden(code, true), false)).toBe(code);
	});

	it('Hide wins over an older `_hide: false` on the slide', () => {
		const shown = '## A\n\nbody\n\n<!-- @meta{hide=false} -->';
		const hidden = withHidden(shown, true);
		expect(slideSourceHidden(hidden)).toBe(true);
		expect(hidden).toBe('<!-- @meta{hide} -->\n## A\n\nbody');
	});

	it('a hide comment that is not top level (a list item, an HTML block) is the author\'s, kept by Hide and Show', () => {
		const list = '- item\n  <!-- @meta{hide} -->\n\nbody';
		expect(withHidden(list, true)).toBe(`<!-- @meta{hide} -->\n${list}`);
		expect(withHidden(withHidden(list, true), false)).toBe(list);
		const block = '## A\n\n<div>\n<!-- @meta{hide} -->\n</div>';
		expect(withHidden(withHidden(block, true), false)).toBe(block);
	});

	it('removing a hide line in the middle of a slide leaves no extra blank line', () => {
		const mid = '## A\n\n<!-- @meta{hide=false} -->\n\nbody';
		const hidden = withHidden(mid, true);
		expect(hidden).toBe('<!-- @meta{hide} -->\n## A\n\nbody');
		expect(withHidden(hidden, false)).toBe('## A\n\nbody');
	});

	it('never takes a blank line that keeps two blocks apart', () => {
		expect(withHidden('Para one.\n\n<!-- @meta{hide} -->\nPara two.', false)).toBe('Para one.\n\nPara two.');
		expect(withHidden('Para one.\n<!-- @meta{hide} -->\n\nPara two.', false)).toBe('Para one.\n\nPara two.');
		expect(withHidden('- a\n- b\n\n<!-- @meta{hide=false} -->\nNext para.', true)).toBe('<!-- @meta{hide} -->\n- a\n- b\n\nNext para.');
	});
});

describe('Show slide keeps the block\'s first line as written (the third checker\'s finding)', () => {
	it('Show keeps the other settings of a record Hide wrote: a drawer edit that joined it loses nothing', () => {
		const hidden = withHidden('## A\n\nbody', true);
		expect(hidden).toBe('<!-- @meta{hide} -->\n## A\n\nbody');
		// The drawer's footer joins the slide's record, which is the one Hide wrote.
		const edited = writeMeta(hidden, { footer: 'Q3' });
		expect(edited).toBe('<!-- @meta{hide, footer=Q3} -->\n## A\n\nbody');
		const shown = withHidden(edited, false);
		expect(shown).toBe('<!-- @meta{footer=Q3} -->\n## A\n\nbody');
		expect(slideSourceHidden(shown)).toBe(false);
	});

	it('an indented code block that follows the hide stays code', () => {
		const deck = '# A\n\n---\n\n<!-- @meta{hide} -->\n    code line\n\n---\n\n# C\n';
		expect(setHiddenAt(deck, { unit: 1, part: 0 }, false).source).toBe('# A\n\n---\n\n    code line\n\n---\n\n# C\n');
	});
});
