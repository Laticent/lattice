// The Studio's map through a split panes slide, against the REAL engine: Lente's `pageRuns` with this module's pane
// rule (`paneRule`) is only worth having if it predicts the section count the engine actually renders, so every case
// here renders.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDeck, pageRuns } from '../../../../lib/core/lente-host.mjs';
import { frontMatterBlock, stripFrontMatter } from '../../lib/front-matter';
import { SLIDE_SEP } from './deck-ops';
import { foldPages, type SlideScript } from './narration-projection';
import { paneMarkerComponents, panePageOfCaret, paneRule, paneSplitLineOf } from './pane-pages';

// The module under test reads the split rule from lib/authoring/pane-split.mjs, never the lint core, so nothing loads the
// core first: a regression back to `authoring()` throws here (engineering/decisions/2026-12-19-studio-lighthouse.md §S2).


// eslint-disable-next-line @typescript-eslint/no-require-imports
const engine = require('../../../../lib/engine/index.js') as { render: (md: string, theme: string) => { html: string } };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { sectionsOf } = require('../../../../lib/diagnostics/slice-equivalence-core.mjs') as { sectionsOf: (h: string) => string[] };

const ROOT = path.resolve(__dirname, '../../../..');

const PANES = [
	'`Pipeline review · Q3`',
	'',
	'## EMEA carried the quarter while APAC held flat.',
	'',
	'<!-- @meta{panes=35/65} -->',
	'<!-- @meta{pane=list} -->',
	'',
	'- EMEA closed three late deals',
	'- APAC renewals slipped',
	'',
	'<!-- @meta{pane=table} -->',
	'',
	'| Region | Q2 | Q3 |',
	'|---|---|---|',
	'| EMEA | 4.1 | 5.3 |',
	'| APAC | 2.8 | 2.8 |',
].join('\n');

/** A deck with the panes slide MID-deck, so there is a slide after the split to land on. */
function deck(size?: string) {
	const fm = `---\npagination: true\n${size ? `size: ${size}\n` : ''}---\n\n`;
	const body = ['# Opening', PANES, '## After the split\n\nThe slide the caret moves to.', '## Closing'].join(SLIDE_SEP);
	return fm + body;
}

function rendered(doc: string) {
	return sectionsOf(engine.render(doc, 'lattice').html);
}

/** The map the Studio hands the preview: Lente's pages per written slide, with this module's pane rule. */
const runsOf = (doc: string) => pageRuns(openDeck(doc), { pieces: paneRule(doc) });
const total = (runs: number[]) => runs.reduce((a, b) => a + b, 0);

describe('pageRuns with paneRule (the map) predicts the engine', () => {
	it('a portrait deck: the panes slide is two rendered slides, every later one shifts by one', () => {
		const doc = deck('9:16');
		expect(runsOf(doc)).toEqual([1, 2, 1, 1]);
		const sections = rendered(doc);
		expect(sections.length).toBe(5);
		// Source slide 2 ("After the split") is rendered section 3, not 2 — the map's offset.
		expect(sections[3]).toContain('After the split');
		// And the split slide's two pages are its two panes.
		expect(sections[1]).toContain('EMEA closed three late deals');
		expect(sections[2]).toContain('4.1');
		expect(sections[2]).not.toContain('EMEA closed three late deals');
	});

	it('a 16:9 deck whose panes fit: all ones — nothing moves', () => {
		const doc = deck();
		expect(runsOf(doc)).toEqual([1, 1, 1, 1]);
		expect(rendered(doc).length).toBe(4);
	});

	it('a deck with a duplicated `size:` is planned at the size the engine renders (the last)', () => {
		const doc = deck('9:16').replace('size: 9:16\n', 'size: 9:16\nsize: 16:9\n');
		expect(total(runsOf(doc))).toBe(rendered(doc).length);
	});

	it('agrees with the engine on every size family, for every committed panes deck', () => {
		const src = fs.readFileSync(path.join(ROOT, 'examples/panes.md'), 'utf8');
		for (const size of [undefined, '1:1', '4:5', '9:16']) {
			const fm = frontMatterBlock(src);
			const doc = size ? fm.replace(/^---\n/, `---\nsize: ${size}\n`) + stripFrontMatter(src) : src;
			expect({ size, total: total(runsOf(doc)) }).toEqual({ size, total: rendered(doc).length });
		}
	});

	// A heading-split slide whose last part is a split panes slide makes its parts plus one more page; a hidden slide
	// still renders (marked) in the preview; a leading link definition renders nothing. The old map took the larger of
	// the heading count and the pane count, one page short here.
	it('heading parts, split panes, a hidden slide and a leading link definition, against the render', () => {
		const doc = `---\npagination: true\nsize: 9:16\n---\n\n[a]: https://example.com\n${SLIDE_SEP}# Opening${SLIDE_SEP}<!-- @meta{hide} -->\n\n# Hidden${SLIDE_SEP}## Intro part\n\nWords.\n\n${PANES}${SLIDE_SEP}## Closing`;
		const runs = runsOf(doc);
		expect(runs).toEqual([0, 1, 1, 3, 1]);
		expect(total(runs)).toBe(rendered(doc).length);
	});

	// Record note §5.4.1: the record spelling is read by the same shared reader as `_pane:`, so the map and the
	// engine agree on it too.
	it('a portrait deck written in the record form splits where the engine splits it', () => {
		const doc = deck('9:16').replace('<!-- @meta{panes=35/65} -->', '<!-- @meta{panes="35/65"} -->').replace('<!-- @meta{pane=list} -->', '<!-- @meta{pane="list"} -->').replace('<!-- @meta{pane=table} -->', '<!-- @meta{footer=x, pane="table"} -->');
		expect(runsOf(doc)).toEqual([1, 2, 1, 1]);
		expect(rendered(doc).length).toBe(5);
	});

	it('a slide with no panes pays one substring test and is one piece', () => {
		expect(paneSplitLineOf('# Just a slide\n\n- a\n- b', deck('9:16'))).toBe(-1);
		expect(paneRule(deck('9:16'))('# Just a slide')).toBe(1);
	});
});

describe('panePageOfCaret — which page of the split holds the caret line', () => {
	const doc = deck('9:16');
	it('a line in the first pane is page 0, in the second pane page 1', () => {
		expect(panePageOfCaret(PANES, doc, '- APAC renewals slipped')).toBe(0);
		expect(panePageOfCaret(PANES, doc, '| EMEA | 4.1 | 5.3 |')).toBe(1);
		expect(panePageOfCaret(PANES, doc, '<!-- @meta{pane=table} -->')).toBe(1);
	});
	it('the Compose editor reports plain text, and it places the same way', () => {
		expect(panePageOfCaret(PANES, doc, 'EMEA closed three late deals')).toBe(0);
	});
	it('the masthead is on every page, so it keeps the page shown', () => {
		expect(panePageOfCaret(PANES, doc, '## EMEA carried the quarter while APAC held flat.')).toBeUndefined();
	});
	it('a blank line, or a slide that does not split, keeps the page shown', () => {
		expect(panePageOfCaret(PANES, doc, '')).toBeUndefined();
		expect(panePageOfCaret(PANES, deck(), '- APAC renewals slipped')).toBeUndefined(); // 16:9, fits
	});
});

describe('foldPages — narration keeps projecting through a split', () => {
	const runs = runsOf(deck('9:16')); // [1, 2, 1, 1]
	const s = (text: string, emphasis: SlideScript['emphasis'] = []): SlideScript => ({ text, emphasis });
	it('folds the two pages onto their one source slide, masthead said once, emphasis shifted', () => {
		const title = 'EMEA carried the quarter while APAC held flat.';
		const out = foldPages(
			[s('Opening'), s(`${title} EMEA closed three late deals.`), s(`${title} Region table.`, [{ start: title.length + 1, end: title.length + 7, weight: 1 }]), s('After the split'), s('Closing')],
			runs,
			['', title, title, '', ''],
		);
		expect(out.map((x) => x.text)).toEqual(['Opening', `${title} EMEA closed three late deals. Region table.`, 'After the split', 'Closing']);
		const e = out[1].emphasis[0];
		expect(out[1].text.slice(e.start, e.end)).toBe('Region');
	});
	it("never drops a word two panes merely share — only the slide's repeated masthead is cut", () => {
		const out = foldPages([s('Opening'), s('Pipeline review. Revenue rose in EMEA.'), s('Pipeline review. Revenue fell in APAC.'), s('After'), s('Closing')], runs, ['', 'Pipeline review.', 'Pipeline review.', '', '']);
		expect(out[1].text).toBe('Pipeline review. Revenue rose in EMEA. Revenue fell in APAC.');
		// No masthead text at all: nothing is cut, even a shared opening word.
		const bare = foldPages([s('Opening'), s('Revenue rose.'), s('Revenue fell.'), s('After'), s('Closing')], runs);
		expect(bare[1].text).toBe('Revenue rose. Revenue fell.');
	});
	it('gives a slide that renders nothing an empty script, so every later slide keeps its place', () => {
		const out = foldPages([s('Opening'), s('Closing')], [0, 1, 1]);
		expect(out.map((x) => x.text)).toEqual(['', 'Opening', 'Closing']);
	});

	it("keeps an unsplit slide's bindings, and drops a folded slide's (its ordinals count per page)", () => {
		const refs = [{ start: 0, end: 7, act: 'visit', unit: 'paragraph', id: { i: 1 } }];
		const out = foldPages([{ ...s('Opening'), refs }, { ...s('Page one.'), refs }, { ...s('Page two.'), refs }, s('After'), s('Closing')], runs);
		expect(out[0].refs).toEqual(refs);
		expect(out[1].refs).toBeUndefined();
	});

	it('leaves a projection the runs do not account for untouched (the callers guard it)', () => {
		const scripts = [s('a'), s('b'), s('c')];
		expect(foldPages(scripts, runs)).toBe(scripts);
	});
});

describe('paneMarkerComponents — the components a deck puts in a pane', () => {
	it('reads every marker spelling through the shared reader, unique, in order', () => {
		const src = ['<!-- @meta{pane=bar no-title} -->', '<!-- @meta{pane=list} -->', '<!-- @meta{pane="table"} -->', '<!-- @meta{pane="kpi sides"} -->', '<!-- @meta{footer=x, pane="bar"} -->', '<!-- lat-meta: {"carry":false,"d":{"pane":"quote"}} -->'].join('\n\n');
		expect(paneMarkerComponents(src)).toEqual(['bar', 'list', 'table', 'kpi', 'quote']);
	});
	it('names nothing for `no-title` alone, a note, or a record with no pane', () => {
		expect(paneMarkerComponents('<!-- @meta{pane=no-title} -->\n<!-- pane: check the numbers -->\n<!-- @meta{footer=x} -->\n<!-- @meta{panes="60/40"} -->')).toEqual([]);
	});
	it('names nothing for an old marker comment or a bare record: the door blanks both since the cut (record note §15)', () => {
		expect(paneMarkerComponents('<!-- _pane: bar -->\n\n<!-- pane: list -->\n\n<!-- {pane="table"} -->')).toEqual([]);
	});
});
