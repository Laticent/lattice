import { describe, expect, test } from 'vitest';
import { buildDeckIndex } from '@/lib/deck-outline';
import { presentPageRuns, previewPageRuns, shownPages } from './page-runs';
import { paneRule } from './pane-pages';

// A portrait panes deck: a plain slide, a hidden slide, a two-heading slide and a columns slide with two panes.
const FM = '---\nsize: portrait\n---\n\n';
const PLAIN = '# One';
const HIDDEN = '<!-- @meta{hide} -->\n\n## Backup';
const HEADS = '## A\n\nfirst\n\n## B\n\nsecond';
const PANES = '<!-- @meta{layout=columns} -->\n<!-- @meta{pane=list, title=L} -->\n\n- a\n- b\n\n<!-- @meta{pane=list, title=R} -->\n\n- c\n- d';
const SEP = '\n\n---\n\n';
const DECK = FM + [PLAIN, HIDDEN, HEADS, PANES].join(SEP);
const mod = { paneRule };

describe('previewPageRuns', () => {
	test('counts each viewed slide in the preview render: hidden slides kept, heading parts and panes split', () => {
		expect(previewPageRuns(buildDeckIndex(DECK), [0, 1, 2, 3], mod, true, DECK)).toEqual([1, 1, 2, 2]);
	});
	test('panes count whole until the pane rule loads', () => {
		expect(previewPageRuns(buildDeckIndex(DECK), [0, 1, 2, 3], null, true, DECK)).toEqual([1, 1, 2, 1]);
	});
	test('no map when every slide is one page and no pane rule applies', () => {
		const plain = FM + [PLAIN, HIDDEN].join(SEP);
		expect(previewPageRuns(buildDeckIndex(plain), [0, 1], null, false, plain)).toBeUndefined();
	});
});

describe('presentPageRuns', () => {
	test('counts the presented set itself', () => {
		expect(presentPageRuns([PLAIN, HEADS, PANES], FM, SEP, mod, true)).toEqual([1, 2, 2]);
	});
	test('undefined when Lente reads the set as a different number of slides', () => {
		// A member holding its own separator reads as two slides, so the map would misalign.
		expect(presentPageRuns([PLAIN, `${HEADS}${SEP}## Extra`], FM, SEP, mod, true)).toBeUndefined();
	});
});

describe('shownPages', () => {
	test('counts shown pages with the rule: the hidden slide takes none', () => {
		expect(shownPages(buildDeckIndex(DECK), mod, true, DECK)).toBe(5);
	});
	test('counts each pane slide whole until the rule loads', () => {
		expect(shownPages(buildDeckIndex(DECK), null, true, DECK)).toBe(4);
	});
	test('counts only the slides in view', () => {
		expect(shownPages(buildDeckIndex(DECK), mod, true, DECK, [1, 3])).toBe(2);
	});
});
