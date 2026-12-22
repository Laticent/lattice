// @vitest-environment node
// The deck-derived fact registry answers per slide (typing-latency census, 2026-12-21 §2): the deck is cut into
// segments, each segment's answers are kept by its text, and a keystroke re-tests only the segment it changed. That is
// exact only if every fact's slide half answers the same for the deck as the OR over its segments. These tests hold
// that contract for every registry entry, over every committed deck and over seeded random decks built from the shapes
// that could break it, and they hold the memo to the uncached answer through edit sequences.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../../test/helpers/regex-differential.js';
import { clearDeckFactsMemo, DECK_DERIVED_FACTS, deckDerivedFactsFor, deckDerivedFactsUncached, deckFactsMemoSize, deckFactsSegmentTestCount, deckSegments } from './single-slide-render';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const CORPUS = ['examples', 'test/integration/baseline-decks'].flatMap((dir) =>
	fs
		.readdirSync(path.join(ROOT, dir))
		.filter((f) => f.endsWith('.md'))
		.sort()
		.map((f) => ({ name: `${dir}/${f}`, text: fs.readFileSync(path.join(ROOT, dir, f), 'utf8') })),
);

const slideHalf = (f: (typeof DECK_DERIVED_FACTS)[number], t: string) => f.probes.some((p) => p.test(t)) || (f.test ? f.test(t) : false);

/** The facts whose slide half answers differently for the deck than the OR over `cut(deck)`. Empty when exact. */
function localityBreaks(deck: string, cut: (d: string) => string[] = deckSegments): string[] {
	const segments = cut(deck);
	return DECK_DERIVED_FACTS.filter((f) => slideHalf(f, deck) !== segments.some((s) => slideHalf(f, s))).map((f) => f.fact);
}

// Every shape a cut could split wrongly: records and comments across `---` lines, unclosed openers, fences, a record in
// a code span, CRLF and lone CR line ends, separators with spaces, and each fact's own trigger.
const POOL = [
	'<!-- @meta{class=dark, carry} -->', '<!-- @meta{class=dark,\n---\ncarry} -->', '<!-- @meta{class=dark, carry}\n---\n-->', '<!-- @meta{layout=divider} -->', '<!-- @meta{class=divider} -->',
	'<!-- _class: divider -->', '<!-- note\n---\n_class: divider -->', '<!-- @meta{layout=agenda} -->\n\n## Agenda', '- one', '1. first', '<!-- start',
	'-->', '`<!--`', '```md\n<!-- @meta{class=divider} -->\n---\n```', '```', '~~~', '---', ' --- ', '***', 'split: headings', 'glossary: auto',
	'class: split-panel proof', '<!-- @meta{split-panel, class=capstone} -->', '[q3]: https://example.com/q3', '   [r]: /x', 'See [the report][q3].',
	'## Heading', 'Title\n===', '> quote', '    indented', '<!-- @meta{hide} -->', 'plain words', '', '\r\n---\r\n', 'a\r---\rb', '<!-->', '<!--->',
];

function randomDeck(rand: () => number): string {
	const pick = () => POOL[Math.floor(rand() * POOL.length)];
	const parts = Array.from({ length: 1 + Math.floor(rand() * 12) }, () => Array.from({ length: 1 + Math.floor(rand() * 3) }, pick).join(rand() < 0.5 ? '\n' : '\n\n'));
	return (rand() < 0.3 ? '---\nsplit: rule\n---\n\n' : '') + parts.join(rand() < 0.8 ? '\n\n---\n\n' : '\n---\n');
}

describe('deck segments', () => {
	it('join back to the deck, on every committed deck and on random ones', () => {
		for (const { name, text } of CORPUS) expect(deckSegments(text).join(''), name).toBe(text);
		const rand = mulberry32(0xdec4);
		for (let i = 0; i < 2000; i++) {
			const deck = randomDeck(rand);
			expect(deckSegments(deck).join(''), JSON.stringify(deck)).toBe(deck);
		}
	});

	it('cut a plain deck at each separator, and never inside a comment', () => {
		expect(deckSegments('# A\n\n---\n\n# B\n\n---\n\n# C')).toEqual(['# A\n\n', '---\n\n# B\n\n', '---\n\n# C']);
		expect(deckSegments('# A\n\n<!-- a\n---\nb -->\n\n---\n\n# C')).toEqual(['# A\n\n<!-- a\n---\nb -->\n\n', '---\n\n# C']);
		expect(deckSegments('# A\n\n<!-- open\n\n---\n\n# C')).toEqual(['# A\n\n<!-- open\n\n---\n\n# C']);
	});
});

describe('every fact answers per slide (the registry contract)', () => {
	it('on every committed deck', () => {
		expect(CORPUS.length).toBeGreaterThan(300);
		const broken = CORPUS.flatMap(({ name, text }) => localityBreaks(text).map((fact) => `${name}: ${fact}`));
		expect(broken).toEqual([]);
	});

	it('on 5,000 seeded random decks built from the shapes that could break a cut', () => {
		const rand = mulberry32(0x5e9a);
		const broken: string[] = [];
		for (let i = 0; i < 5000; i++) {
			const deck = randomDeck(rand);
			for (const fact of localityBreaks(deck)) broken.push(`${fact}: ${JSON.stringify(deck)}`);
		}
		expect(broken.slice(0, 5)).toEqual([]);
	});

	// The failing arm, kept in the suite: a cut that ignores comments splits a record from its `carry`, and the check
	// above must see that. If this stops failing for the naive cut, the contract check has gone blind.
	it('sees a cut that splits a comment', () => {
		const naive = (d: string) => d.split(/(?=^---$)/m);
		const deck = '# A\n\n---\n\n<!-- @meta{class=dark, carry}\n---\n-->\n\n## B\n';
		expect(localityBreaks(deck, naive)).toContain('running-global directive');
		expect(localityBreaks(deck)).toEqual([]);
	});
});

describe('the segment memo', () => {
	it('equals the uncached answer through seeded edits of every committed deck', () => {
		const rand = mulberry32(0xed17);
		const differ: string[] = [];
		for (const { name, text } of CORPUS) {
			clearDeckFactsMemo();
			let deck = text;
			for (let edit = 0; edit < 6; edit++) {
				const at = Math.floor(rand() * (deck.length + 1));
				const insert = POOL[Math.floor(rand() * POOL.length)];
				deck = `${deck.slice(0, at)}${insert}${deck.slice(at)}`;
				if (JSON.stringify(deckDerivedFactsFor(deck)) !== JSON.stringify(deckDerivedFactsUncached(deck))) differ.push(`${name} edit ${edit}`);
			}
		}
		expect(differ).toEqual([]);
	});

	it('equals the uncached answer through seeded edits of random decks', () => {
		const rand = mulberry32(0xface);
		for (let run = 0; run < 300; run++) {
			clearDeckFactsMemo();
			let deck = randomDeck(rand);
			for (let edit = 0; edit < 10; edit++) {
				const at = Math.floor(rand() * (deck.length + 1));
				const cut = rand() < 0.3 ? Math.floor(rand() * 8) : 0;
				deck = `${deck.slice(0, at)}${POOL[Math.floor(rand() * POOL.length)]}${deck.slice(at + cut)}`;
				expect(deckDerivedFactsFor(deck), JSON.stringify(deck)).toEqual(deckDerivedFactsUncached(deck));
			}
		}
	});

	// A count, not a time: a one-slide edit tests one segment. The failing arm: drop the memo and the edit tests 41.
	it('re-tests only the segment a keystroke changed', () => {
		const slides = Array.from({ length: 40 }, (_, i) => `<!-- @meta{layout=${i % 9 === 0 ? 'divider' : 'content'}} -->\n\n## Slide ${i}\n\n- point`);
		clearDeckFactsMemo();
		deckDerivedFactsFor(slides.join('\n\n---\n\n'));
		const cold = deckFactsSegmentTestCount();
		expect(cold).toBe(40);
		slides[20] += ' edited';
		deckDerivedFactsFor(slides.join('\n\n---\n\n'));
		expect(deckFactsSegmentTestCount() - cold).toBe(1);
	});

	it('hands every caller its own list', () => {
		const deck = '<!-- @meta{class=dark, carry} -->\n\n# A';
		const first = deckDerivedFactsFor(deck);
		first.push('changed by a caller');
		expect(deckDerivedFactsFor(deck)).toEqual(['running-global directive']);
	});
});

// The checker's plan review named these edit classes: an edit that moves where segments fall. Each step is compared
// with the uncached answer, so a segment answer kept from before the move would show.
describe('edits that move the segment cuts', () => {
	const steps: [string, (d: string) => string][] = [
		['type a separator into a slide', (d) => d.replace('## B', '## B\n\n---\n\n<!-- @meta{class=dark, carry} -->')],
		['delete that separator again', (d) => d.replace('\n\n---\n\n<!-- @meta{class=dark, carry} -->', '\n\n<!-- @meta{class=dark, carry} -->')],
		['open a comment that swallows the slides after it', (d) => d.replace('## A', '## A\n\n<!-- unclosed')],
		['close it again', (d) => d.replace('<!-- unclosed', '<!-- closed -->')],
		['open a comment across a separator', (d) => d.replace('## C', '<!-- @meta{class=dark, carry}\n## C')],
		['close it after the separator', (d) => d.replace('## D', '-->\n## D')],
		['add a divider', (d) => d.replace('## D', '<!-- @meta{layout=divider} -->\n\n## D')],
		['show a divider in code too', (d) => d.replace('## A', '## A\n\n`<!-- @meta{layout=divider} -->`')],
	];
	for (const [eol, label] of [['\n', 'LF'], ['\r\n', 'CRLF']] as const) {
		for (const bom of ['', '\uFEFF']) {
			it(`stays exact step by step (${label}${bom ? ', BOM' : ''})`, () => {
				clearDeckFactsMemo();
				let deck = `${bom}---\npaginate: true\n---\n\n## A\n\n---\n\n## B\n\n---\n\n## C\n\n---\n\n## D\n`;
				const fix = (d: string) => (eol === '\n' ? d : d.replace(/\r?\n/g, '\r\n'));
				deck = fix(deck);
				expect(deckDerivedFactsFor(deck)).toEqual(deckDerivedFactsUncached(deck));
				for (const [name, step] of steps) {
					deck = fix(step(deck.replace(/\r\n/g, '\n')));
					expect(deckDerivedFactsFor(deck), name).toEqual(deckDerivedFactsUncached(deck));
				}
			});
		}
	}

	// A slide changed in place gives up its old answer: the carry goes, so the fact goes.
	it('drops a stale answer when a slide text changes in place', () => {
		clearDeckFactsMemo();
		const on = '## A\n\n---\n\n<!-- @meta{class=dark, carry} -->\n\n## B';
		expect(deckDerivedFactsFor(on)).toEqual(['running-global directive']);
		expect(deckDerivedFactsFor(on.replace(', carry', ''))).toEqual([]);
	});
});

describe('the deck half (ambiguous divider count)', () => {
	// The slide half finds a mention, the deck half asks the whole deck's count. Zero, one and many dividers give no
	// fact; a divider shown in code beside a real one gives the fact. Cached and uncached, and the one-entry memo asked
	// twice, all agree.
	const cases: [string, string, string[]][] = [
		['no divider', '## A\n\n---\n\n## B', []],
		['one divider', '<!-- @meta{layout=divider} -->\n\n# A\n\n---\n\n## B', []],
		['many dividers', Array.from({ length: 9 }, (_, i) => `<!-- @meta{layout=divider} -->\n\n# Part ${i}\n\n---\n\n## S${i}`).join('\n\n---\n\n'), []],
		['a divider in code beside a real one', '<!-- @meta{layout=divider} -->\n\n# A\n\n---\n\nWrite `<!-- @meta{layout=divider} -->` to divide.', ['ambiguous divider count']],
	];
	for (const [name, deck, want] of cases) {
		it(name, () => {
			clearDeckFactsMemo();
			expect(deckDerivedFactsUncached(deck)).toEqual(want);
			expect(deckDerivedFactsFor(deck)).toEqual(want);
			expect(deckDerivedFactsFor(deck)).toEqual(want);
		});
	}
});

// Bounded: the memo holds the current deck's segments and nothing older, however long the session types.
it('the segment memo holds only the current deck', () => {
	clearDeckFactsMemo();
	const slides = Array.from({ length: 30 }, (_, i) => `## Slide ${i}`);
	for (let edit = 0; edit < 200; edit++) {
		slides[edit % 30] += 'x';
		deckDerivedFactsFor(slides.join('\n\n---\n\n'));
	}
	expect(deckFactsMemoSize()).toBe(30);
});
