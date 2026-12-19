// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { describe, expect, it } from 'vitest';
import { lensIndices } from './project';
import type { LensRegistry } from './types';
import { rebaseLensTags, unknownLensTokens, validateRegistry } from './validate';

const REG: LensRegistry = {
	default: 'full',
	lenses: [
		{ id: 'full', label: 'Full deck', base: 'all' },
		{ id: 'brief', label: 'Bottom line', base: 'none' },
		{ id: 'evidence', label: 'Show the work', base: 'all' },
	],
};

describe('unknownLensTokens', () => {
	it('flags tokens naming no registered lens (a typo)', () => {
		const src = '<!-- _lens: brief -->\n---\n<!-- _lens: brif -evidense -->';
		expect(unknownLensTokens(src, REG).sort()).toEqual(['brif', 'evidense']);
	});
	it('is empty when every token is registered', () => {
		expect(unknownLensTokens('<!-- _lens: brief -evidence -->', REG)).toEqual([]);
	});
});

describe('validateRegistry', () => {
	it('warns when the default lens is unavailable', () => {
		const r: LensRegistry = { ...REG, default: 'brief' }; // brief is unapproved
		const d = validateRegistry(['<!-- _lens: brief -->\n# X'], r);
		expect(d.some((x) => x.code === 'default-unavailable')).toBe(true);
	});
	it('leaves a +x / -x contradiction to the linter: one rule, one home (HARD RULE #7)', () => {
		// lib/authoring/lint-core.js reports it (`tag-contradiction`); memberOf hides the slide either way.
		const d = validateRegistry(['<!-- _lens: brief -brief -->\n# X'], REG);
		expect(d.some((x) => x.code === 'tag-contradiction')).toBe(false);
	});
	it('flags an orphan tag', () => {
		const d = validateRegistry(['<!-- _lens: ghost -->\n# X'], REG);
		expect(d.find((x) => x.code === 'orphan-tag')).toMatchObject({ slide: 0, lensId: 'ghost' });
	});
});

describe('rebaseLensTags — a base flip preserves membership', () => {
	it('none -> all keeps the same member set', () => {
		const deck = [
			'<!-- _lens: brief -->\n# A', // member
			'# B', // not a member (base:none default = out)
			'<!-- _lens: brief -->\n# C', // member
		];
		const membersBefore = lensIndices(deck, REG, 'brief'); // [0, 2]
		const flipped = rebaseLensTags(deck, REG, 'brief', 'none', 'all');
		const allBase: LensRegistry = { ...REG, lenses: REG.lenses.map((l) => (l.id === 'brief' ? { ...l, base: 'all' } : l)) };
		expect(lensIndices(flipped, allBase, 'brief')).toEqual(membersBefore);
		// slide B is now excluded with a -brief token; A and C carry none
		expect(flipped[1]).toContain('-brief');
		expect(flipped[0]).not.toContain('-brief');
	});
	it('a slide that names the lens both ways stays out across a flip, either way (LFM-1.0 §6.1; card grader on #3919)', () => {
		const deck = ['<!-- _lens: brief -brief -->\n# A', '<!-- _lens: brief -->\n# B'];
		const allBase: LensRegistry = { ...REG, lenses: REG.lenses.map((l) => (l.id === 'brief' ? { ...l, base: 'all' } : l)) };
		expect(lensIndices(deck, REG, 'brief')).toEqual([1]);
		expect(lensIndices(rebaseLensTags(deck, REG, 'brief', 'none', 'all'), allBase, 'brief'), 'none -> all put the contradicted slide in').toEqual([1]);
		expect(lensIndices(deck, allBase, 'brief')).toEqual([1]);
		expect(lensIndices(rebaseLensTags(deck, REG, 'brief', 'all', 'none'), REG, 'brief'), 'all -> none put the contradicted slide in').toEqual([1]);
	});
	it('is a no-op when from === to', () => {
		const deck = ['<!-- _lens: brief -->\n# A'];
		expect(rebaseLensTags(deck, REG, 'brief', 'none', 'none')).toEqual(deck);
	});
});
