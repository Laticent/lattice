// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { describe, expect, it, test } from 'vitest';
import { isSectionBoundary, sectionNameOf, sectionOfIndex, sectionsFromSlides } from './present-sections';

const assert = {
	equal: (a: unknown, b: unknown) => expect(a).toBe(b),
	deepEqual: (a: unknown, b: unknown) => expect(a).toEqual(b),
};

const slide = (cls: string, heading = '') => `${cls ? `<!-- @meta{class=${cls}} -->\n` : ''}${heading ? `# ${heading}\n` : ''}body text`;

test('present-sections: a deck with no boundary slides is one flat section', () => {
	const secs = sectionsFromSlides([slide('', 'A'), slide('', 'B'), slide('kpi', 'C')]);
	assert.equal(secs.length, 1);
	assert.deepEqual(secs[0], { name: '', start: 0, count: 3 });
});

test('present-sections: empty deck yields no sections', () => {
	assert.deepEqual(sectionsFromSlides([]), []);
});

test('present-sections: divider slides open sections named by their heading', () => {
	const slides = [
		slide('divider', 'Framing'), // 0
		slide('', 'why'), // 1
		slide('kpi', 'cost'), // 2
		slide('divider', 'The model'), // 3
		slide('', 'cap'), // 4
		slide('divider', 'Rollout'), // 5
		slide('', 'week one'), // 6
	];
	const secs = sectionsFromSlides(slides);
	assert.deepEqual(secs, [
		{ name: 'Framing', start: 0, count: 3, runs: [{ t: 'Framing' }] },
		{ name: 'The model', start: 3, count: 2, runs: [{ t: 'The model' }] },
		{ name: 'Rollout', start: 5, count: 2, runs: [{ t: 'Rollout' }] },
	]);
	// tiles with no gaps/overlaps
	assert.equal(secs.reduce((a, s) => a + s.count, 0), slides.length);
});

test('present-sections: the leading cover run before the first divider is a NAMELESS section', () => {
	// A title/agenda run before the first divider is the cover — the rail shows its segments
	// but no section title (else it would print the deck title, truncated, as a "section").
	const slides = [slide('title', 'Deck'), slide('', 'intro'), slide('divider', 'Body'), slide('', 'point')];
	const secs = sectionsFromSlides(slides);
	assert.equal(secs.length, 2);
	assert.deepEqual(secs[0], { name: '', start: 0, count: 2 });
	assert.deepEqual(secs[1], { name: 'Body', start: 2, count: 2, runs: [{ t: 'Body' }] });
});

test('present-sections: a multi-class divider is a boundary, light or dark (the one rule, section-boundary.mjs)', () => {
	// A dark `divider` (with any extra modifiers like `numbered`) opens a section…
	const dark = sectionsFromSlides([slide('title', 'Deck'), slide('divider numbered', 'The model'), slide('', 'x')]);
	assert.equal(dark.length, 2);
	assert.equal(dark[1].name, 'The model');
	assert.equal(dark[1].start, 1);
	// …and so does `divider light`: `light` and `dark` choose a divider's look, never whether it opens a section
	// (the owner, 2026-12-18, events 38b5ea5a and 2a27495f; the 2026-11-06 call, section-rail-placement.md).
	const light = sectionsFromSlides([slide('title', 'Deck'), slide('divider light', 'Narrowing'), slide('', 'x')]);
	assert.equal(light.length, 2);
	assert.deepEqual(light[1], { name: 'Narrowing', start: 1, count: 2, runs: [{ t: 'Narrowing' }] });
});

test('present-sections: a boundary slide with no heading falls back to Section N', () => {
	const secs = sectionsFromSlides([slide('divider', ''), slide('', 'x')]);
	assert.equal(secs[0].name, 'Section 1');
});

test('present-sections: a heading with a trailing HTML comment keeps only the visible title', () => {
	// The comment strip cuts at the first `<!--` (no fragile regex that can leave a partial
	// `<!--` or miss a newline comment — CodeQL-clean). A heading is text before its comment.
	const secs = sectionsFromSlides([`<!-- @meta{layout=divider} -->\n# Rollout <!-- speaker: pace this -->\nbody`, slide('', 'x')]);
	assert.equal(secs[0].name, 'Rollout');
	// A malformed / unterminated comment can't leak a dangling marker into the title.
	const secs2 = sectionsFromSlides([`<!-- @meta{layout=divider} -->\n# Framing <!--<!--\nbody`, slide('', 'x')]);
	assert.equal(secs2[0].name, 'Framing');
});

test('present-sections: sectionOfIndex maps every slide to its section', () => {
	const secs = sectionsFromSlides([slide('divider', 'A'), slide('', 'a2'), slide('divider', 'B'), slide('', 'b2')]);
	assert.equal(sectionOfIndex(secs, 0), 0);
	assert.equal(sectionOfIndex(secs, 1), 0);
	assert.equal(sectionOfIndex(secs, 2), 1);
	assert.equal(sectionOfIndex(secs, 3), 1);
	// out-of-range clamps to the last section, never throws
	assert.equal(sectionOfIndex(secs, 99), 1);
	assert.equal(sectionOfIndex([], 0), -1);
});

test('present-sections: sectionNameOf returns the section name (or empty for flat)', () => {
	const grouped = sectionsFromSlides([slide('divider', 'A'), slide('', 'a2')]);
	assert.equal(sectionNameOf(grouped, 1), 'A');
	const flat = sectionsFromSlides([slide('', 'x'), slide('', 'y')]);
	assert.equal(sectionNameOf(flat, 0), '');
});

describe('a slide record is a section break as its `_class` comment is (meta record step 3)', () => {
	it('reads `{layout=divider}` and `{layout=divider, class=light}` alike', () => {
		expect(isSectionBoundary('<!-- @meta{layout=divider} -->\n\n## Part two')).toBe(true);
		expect(isSectionBoundary('<!-- @meta{layout=divider, class=light} -->\n\n## Part two')).toBe(true);
	});
});

describe('present-sections: the boundary reads the class the way the engine does', () => {
	it('a record holding several keys opens a section; an old comment opens none, as the engine reads them', () => {
		expect(isSectionBoundary('<!-- @meta{layout=divider,\n  paginate=false} -->\n# Part two')).toBe(true);
		// Since the cut the door blanks an old directive comment (record note §15), whatever order its keys come in, so
		// the slide renders no divider and opens no section.
		expect(isSectionBoundary('<!--\n_class: divider\npagination: false\n-->\n# Part two')).toBe(false);
		expect(isSectionBoundary('<!-- paginate: false\n_class: divider -->\n# Part two')).toBe(false);
	});
	it('a `_class` comment inside fenced code is an example, not the slide', () => {
		expect(isSectionBoundary('# How to\n\n```md\n<!-- @meta{layout=divider} -->\n```\n')).toBe(false);
	});
	it('a `_class` comment in an indented code block is an example, not the slide', () => {
		expect(isSectionBoundary('# How to\n\n    <!-- @meta{layout=divider} -->\n')).toBe(false);
	});
});

describe('present-sections: a class set twice', () => {
	it('opens a section when the class that wins is a divider', () => {
		expect(isSectionBoundary('<!-- @meta{layout=divider} -->\n<!-- @meta{layout=divider} -->\n\n# A')).toBe(true);
		expect(isSectionBoundary('<!-- @meta{layout=divider} -->\n<!-- @meta{layout=divider} -->\n\n# A')).toBe(true);
	});
	it('follows the last one, as the engine does', () => {
		expect(isSectionBoundary('<!-- @meta{layout=divider} -->\n<!-- @meta{layout=content} -->\n\n# A')).toBe(false);
		expect(isSectionBoundary('<!-- @meta{layout=content} -->\n<!-- @meta{layout=divider} -->\n\n# A')).toBe(true);
	});
});

test('present-sections: a quoted divider opens a section, as the engine reads it', () => {
	expect(isSectionBoundary('<!-- @meta{layout=divider} -->\n\n# A')).toBe(true);
	expect(isSectionBoundary("<!-- @meta{layout=divider, class=light} -->\n\n# A")).toBe(true);
});

test('present-sections: a section keeps its title\'s marks for the rail, and its name stays plain', () => {
	// engineering/decisions/2026-12-20-title-text-and-runs.md: `name` is the text every label and aria string reads;
	// `runs` is what the rail draws. A section named by number has no runs to draw.
	const secs = sectionsFromSlides([slide('divider', 'Why *costs* grew'), slide('', 'x'), slide('divider', ''), slide('', 'y')]);
	assert.equal(secs[0].name, 'Why costs grew');
	assert.deepEqual(secs[0].runs, [{ t: 'Why ' }, { t: 'costs', m: ['em'] }, { t: ' grew' }]);
	assert.equal(secs[1].name, 'Section 2');
	assert.equal(secs[1].runs, undefined);
});
