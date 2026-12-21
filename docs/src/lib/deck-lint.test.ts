import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildDeckIndex } from '@/lib/deck-outline';
import { partStart, unitAt } from '@/lib/fuoco';
import { boundaryParser as md } from '../../../lib/core/boundary-parser.js';
import { splitSlideChunks } from '../../../lib/core/slide-boundaries.mjs';
import { presentationIndices, presentationSet, slideClass, slideClasses, slideClassesStats, slideRanges, slideTitle, splitSlides, unknownComponents, usedComponents } from './deck-lint';
import { stripFrontMatter } from './front-matter';

// The caret ↔ slide locators moved into the slide index (docs/src/lib/fuoco); the cases below
// keep their history, run against it. The old functions clamped (a caret before the first
// slide names slide 0; an index past the end names the last slide), and these adapters say so.
const slideIndexAt = (src: string, pos: number) => Math.max(0, unitAt(buildDeckIndex(String(src ?? '')), Math.max(0, pos)));
const slideStartOffset = (src: string, i: number) => {
	const ix = buildDeckIndex(src);
	return ix.units.length ? partStart(ix, Math.max(0, Math.min(i, ix.units.length - 1)), 0) : 0;
};

const KNOWN = ['title', 'kpi', 'quote', 'cards-grid', 'stats'];
// Component-name-ish tokens (won't accidentally contain a `-->` or a fence).
const nameArb = fc.stringMatching(/^[a-z][a-z0-9-]{0,11}$/);
// A slide body that carries no slide boundary of its own.
//
// The character class alone does not guarantee that: `*` is in it, so the generator produces
// `***` — a thematic break — and a deck built from it has more slides than bodies. The old
// splitter did not recognize `***`, so the claim held by accident.
//
// FILTERED BY THE PARSER, NOT BY THE CODE UNDER TEST. An interim cut filtered on
// `slideBoundaries(b)` — the very kernel `splitSlides` is built on — which made the property
// circular: a false negative in the kernel would silently EXCLUDE the input that exposes it
// (found by the independent checker). The filter asks markdown-it directly, so it stays an
// independent statement about the generated deck.
const boundaryFree = (b: string) =>
	md
		.parse(b, {})
		.filter((t: { type: string; level: number }) => t.type === 'hr' && t.level === 0).length === 0;
const bodyArb = fc.stringMatching(/^[\p{L}\p{N} .,!?#*]{0,40}$/u).filter((b) => b.trim().length > 0 && boundaryFree(b));
// HOW A DECK JOINS ITS SLIDES, and it is not `\n---\n`.
//
// These fuzz decks used to be built with the separator hard against the text above it. To the
// ENGINE that is not a separator at all: a run of `-` directly under a paragraph is that
// paragraph's setext underline, so `one\n---\ntwo\n---\nthree` renders as ONE slide titled
// "one". The old splitter cut it into three, the tests asserted three, and the property held
// while every assertion in it described behavior the renderer does not have.
//
// Blank-line-flanked is what every committed deck writes and what the engine reads as a break.
// The tight form now has its own test asserting it is a HEADING (below), so the shape is still
// covered — it is just covered with the right expectation.
const SEP = '\n\n---\n\n';

// Every property here runs on a FIXED seed (HARD RULE #32): the same 100 inputs on every run, so a red run is
// the code, not the draw. fast-check prints the seed and the counterexample on a failure; to explore other
// inputs locally, set LATTICE_FC_SEED. An unseeded run drew "___" once in CI (PR #3157) and failed on an
// invariant the splitter does not promise; that input is now a fixed case below.
const FC = { seed: Number(process.env.LATTICE_FC_SEED ?? 20_261_112) };

describe('splitSlides (fuzz)', () => {
	// An EMPTY chunk is a slide (a trailing or doubled separator renders a blank one), so the property does not
	// ask for non-empty chunks. For ANY string it never throws and every chunk is trimmed.
	it('never throws and yields trimmed chunks, for ANY input', () => {
		fc.assert(
			fc.property(fc.string(), (s) => {
				const out = splitSlides(s);
				expect(Array.isArray(out)).toBe(true);
				for (const chunk of out) expect(chunk).toBe(chunk.trim());
			}),
			FC,
		);
	});

	// fc.string() draws no newline, so it never makes a separator. This property builds decks from separators,
	// headings, prose and blank lines, and holds splitSlides to the engine's own kernel (splitSlideChunks, the
	// split the renderer uses): the same slides, blank ones included, with only a blank FIRST chunk dropped.
	it('splits a deck of separators, headings and prose exactly as the engine kernel does', () => {
		const piece = fc.constantFrom('---', '___', '***', '- - -', '# A', '## B', 'prose', '- item', '');
		fc.assert(
			fc.property(fc.array(piece, { maxLength: 10 }), (pieces) => {
				const body = pieces.join('\n\n');
				// One documented difference: an empty body is no slides here (`splitSlides('')` is []), one empty chunk there.
				const kernel = body.trim() ? splitSlideChunks(body).chunks.map((c: string) => c.trim()) : [];
				expect(splitSlides(body)).toEqual(kernel);
			}),
			FC,
		);
	});

	it('recovers exactly N slides from N fenced bodies', () => {
		fc.assert(
			fc.property(fc.array(bodyArb, { minLength: 1, maxLength: 8 }), (bodies) => {
				const src = bodies.join(SEP);
				expect(splitSlides(src)).toHaveLength(bodies.length);
			}),
			FC,
		);
	});

	// Lente's written view (lib/core/lente-host.mjs `writtenSlideSpans`) keeps a first chunk that holds only a link
	// reference definition, though it renders nothing: a structural edit rejoins this list (deck-ops.ts, Compose), and
	// dropping the chunk would delete every link that uses it. The kernel's chunker (`splitSlideChunks`) merges it away.
	it('keeps a leading link-definition chunk, so a rejoin keeps every link that uses it (F2)', () => {
		const body = '[a]: https://example.com\n\n---\n\n# One [a]\n\n---\n\n# Two [a]\n';
		expect(splitSlides(body)).toEqual(['[a]: https://example.com', '# One [a]', '# Two [a]']);
		expect(`${splitSlides(body).join('\n\n---\n\n')}\n`).toBe(body);
		expect(slideRanges(body).map((r) => body.slice(r.from, r.to))).toEqual(splitSlides(body));
	});

	it('a body that is only a separator is ONE blank slide, as the engine renders it', () => {
		// The engine drops the blank chunk before the break and renders the one after it (lib/engine/slides.js
		// `splitOnHr`; checked: `render("___")` emits one <section>). Every thematic-break spelling counts.
		for (const sep of ['___', '---', '***', '- - -']) expect(splitSlides(sep), sep).toEqual(['']);
		// Two separators are two blank slides: the blank chunk before the first is dropped, the other two are not.
		expect(splitSlides('___\n\n___')).toEqual(['', '']);
		expect(splitSlides('# A\n\n---\n')).toEqual(['# A', '']);
	});

	it('handles undefined/empty without throwing', () => {
		expect(splitSlides(undefined as unknown as string)).toEqual([]);
		expect(splitSlides('')).toEqual([]);
	});
});

describe('unknownComponents (fuzz)', () => {
	it('flags exactly the names not in the known set — never throws', () => {
		fc.assert(
			fc.property(fc.array(nameArb, { maxLength: 12 }), (names) => {
				const src = names.map((n) => `<!-- @meta{class=${n}} -->\n# ${n}`).join('\n---\n');
				const flagged = unknownComponents(src, KNOWN);
				const expected = names.filter((n) => !KNOWN.includes(n));
				expect(flagged).toEqual(expected);
				// Invariant: flagged ⊆ used, and none are known.
				const used = new Set(usedComponents(src));
				for (const f of flagged) {
					expect(used.has(f)).toBe(true);
					expect(KNOWN.includes(f)).toBe(false);
				}
			}),
			FC,
		);
	});

	it('a deck of only-known components has zero issues', () => {
		fc.assert(
			fc.property(fc.array(fc.constantFrom(...KNOWN), { minLength: 1, maxLength: 10 }), (names) => {
				const src = names.map((n) => `<!-- @meta{class=${n}} -->`).join('\n---\n');
				expect(unknownComponents(src, KNOWN)).toEqual([]);
			}),
			FC,
		);
	});

	it('arbitrary prose never crashes the detector', () => {
		fc.assert(
			fc.property(fc.string(), (s) => {
				expect(() => unknownComponents(s, KNOWN)).not.toThrow();
			}),
			FC,
		);
	});
});

describe('slideClass (fuzz)', () => {
	it("returns the slide's first `_class`, or `text` for a bare slide — never throws", () => {
		fc.assert(
			fc.property(nameArb, bodyArb, (name, body) => {
				expect(slideClass(`<!-- @meta{class=${name}} -->\n${body}`)).toBe(name);
			}),
			FC,
		);
		// Bare-Markdown slide (no _class) and degenerate inputs fall back to `text`.
		expect(slideClass('## Just a heading\n\nSome prose.')).toBe('content');
		expect(slideClass('')).toBe('content');
		expect(slideClass(undefined as unknown as string)).toBe('content');
	});

	// CORRECTED 2026-09-05, and the correction is the interesting part: this test used to
	// assert `kpi` — the FIRST — and it was written from the implementation rather than from
	// the renderer. `render()` on that exact source emits `class="quote form"`: within one
	// slide the LAST `_class` wins. A slide "somehow carries two" whenever an author deletes
	// a `---` to merge two slides, so the rail was naming the slide that got absorbed.
	it('names a panes slide `panes`: its two components are the panes\', not the slide\'s', () => {
		expect(slideClass('## Title\n\n<!-- @meta{pane=list} -->\n\n- a\n\n<!-- @meta{pane=table} -->\n\n| a |\n|---|\n| 1 |\n')).toBe('panes');
		expect(slideClass('## Title\n\n<!-- @meta{pane=list} -->\n\n- a\n')).toBe('content'); // one marker carves nothing
	});

	// Every marker spelling is read by the one shared reader (lib/core/meta-door.mjs `parsePaneMarker`, record note §5.4.1).
	it('names a panes slide `panes` in every marker spelling', () => {
		const two = (a: string, b: string) => `## Title\n\n${a}\n\n- a\n\n${b}\n\n- b\n`;
		expect(slideClass(two('<!-- @meta{pane=list} -->', '<!-- @meta{pane=table no-title} -->'))).toBe('panes');
		expect(slideClass(two('<!-- @meta{pane="list"} -->', '<!-- @meta{pane="table no-title"} -->'))).toBe('panes');
		expect(slideClass(two('<!-- @meta{pane="list"} -->', '<!-- @meta{pane="table"} -->'))).toBe('panes');
		expect(slideClass(two('<!-- @meta{footer=x, pane="list"} -->', '<!-- @meta{pane="table", footer=y} -->'))).toBe('panes');
		expect(slideClass(two('<!-- lat-meta: {"carry":false,"d":{"pane":"list"}} -->', '<!-- lat-meta: {"carry":false,"d":{"pane":"table"}} -->'))).toBe('panes');
		expect(slideClass(two('<!-- @meta{pane=list} -->', '<!-- @meta{pane="table"} -->'))).toBe('panes');
		expect(slideClass('## Title\n\n<!-- @meta{pane="list"} -->\n\n- a\n')).toBe('content');
		expect(slideClass(two('<!-- @meta{footer=x} -->', '<!-- @meta{footer=y} -->'))).toBe('content');
	});

	it('reads the LAST class when a slide carries two — the one the engine applies', () => {
		expect(slideClass('<!-- @meta{layout=kpi} -->\n<!-- @meta{layout=quote} -->\n\ntext\n')).toBe('quote');
	});
});

describe('slideTitle (reader-facing navigator label)', () => {
	it("returns the slide's first heading, past directives, stripped of inline syntax", () => {
		expect(slideTitle('<!-- @meta{layout=title} -->\n\n# Welcome to Lattice')).toBe('Welcome to Lattice');
		expect(slideTitle('<!-- @meta{layout=big-number} -->\n\n## What’s in the box')).toBe('What’s in the box');
		// Inline emphasis / code / links are stripped to plain text.
		expect(slideTitle('# The **bold** `truth` and a [link](https://x.io)')).toBe('The bold truth and a link');
		// A closing-hash ATX heading trims the trailing hashes.
		expect(slideTitle('### Closing ###')).toBe('Closing');
	});

	it('returns empty string when the slide has no heading (caller falls back to "Slide N") — never throws', () => {
		expect(slideTitle('<!-- @meta{layout=quote} -->\n\nJust a pull quote, no heading.')).toBe('');
		expect(slideTitle('')).toBe('');
		expect(slideTitle(undefined as unknown as string)).toBe('');
		// A `#` without the required space is not an ATX heading.
		expect(slideTitle('#notaheading')).toBe('');
	});

	it('takes the FIRST heading when a slide has several', () => {
		expect(slideTitle('# First\n\nbody\n\n## Second')).toBe('First');
	});
});

describe('slideIndexAt / slideStartOffset (editor↔preview sync, fuzz)', () => {
	it('the index at a slide start round-trips back to that slide — for any deck', () => {
		fc.assert(
			fc.property(fc.array(bodyArb, { minLength: 1, maxLength: 8 }), (bodies) => {
				const src = bodies.join(SEP);
				for (let i = 0; i < bodies.length; i++) {
					const start = slideStartOffset(src, i);
					// The offset lands inside slide i, so reading the index back gives i.
					expect(slideIndexAt(src, start)).toBe(i);
				}
			}),
			FC,
		);
	});

	it('the index is monotonic across the document and never throws', () => {
		fc.assert(
			fc.property(fc.string(), fc.nat(), (src, pos) => {
				expect(() => slideIndexAt(src, pos)).not.toThrow();
				const here = slideIndexAt(src, pos);
				// A position never sees more fences than the whole doc has.
				expect(here).toBeLessThanOrEqual(slideIndexAt(src, src.length));
				expect(here).toBeGreaterThanOrEqual(0);
			}),
			FC,
		);
	});

	it('clamps degenerate input', () => {
		expect(slideIndexAt('', 0)).toBe(0);
		expect(slideIndexAt(undefined as unknown as string, 5)).toBe(0);
		expect(slideStartOffset('a\n\n---\n\nb', 0)).toBe(0);
		expect(slideStartOffset('a\n\n---\n\nb', 1)).toBe(8);
	});

	it('a separator hard against the text above it is a HEADING, not a slide break', () => {
		// The shape these tests used to be built from, now asserted the way the ENGINE reads it.
		// `a` over `---` with no blank line is a setext h2, so the deck is ONE slide called "a"
		// — and `slideStartOffset(src, 1)` has no second slide to reach, so it clamps to the
		// only one there is. The old splitter cut here, the old tests asserted the cut, and the
		// preview painted a slide the renderer never produced.
		const tight = 'a\n---\nb';
		expect(splitSlides(tight)).toEqual([tight]);
		expect(slideStartOffset(tight, 1)).toBe(0);
		expect(slideIndexAt(tight, 6)).toBe(0);
		// Every OTHER thematic-break form does split there, because none of them is an underline.
		for (const sep of ['***', '___', '- - -']) expect(splitSlides(`a\n${sep}\nb`)).toHaveLength(2);
	});

	// THE GAP THE FUZZ TEST ABOVE COULD NOT SEE. It joins non-empty bodies with `\n---\n`, so it never
	// produces a deck with FRONT MATTER — and front matter is what broke this pair on every real deck.
	// Its closing `---` is newline-flanked, so a raw separator count treats it as separator #0 while the
	// rail counts slides in the STRIPPED body: `slideStartOffset(src, 3)` framed slide 2 and a caret in
	// slide 0 reported slide 1. Both functions were self-consistent, so the round-trip property held and
	// the editor still framed a different slide than the preview showed.
	const FM = '---\nmarp: true\npagination: true\nheader: "H"\n---\n\n';

	it('indexes slides the same way the rail does — WITH front matter', () => {
		fc.assert(
			fc.property(fc.array(bodyArb, { minLength: 1, maxLength: 8 }), (bodies) => {
				const src = FM + bodies.join(SEP);
				const slides = splitSlides(stripFrontMatter(src));
				expect(slides.length).toBe(bodies.length);
				for (let i = 0; i < slides.length; i++) {
					const start = slideStartOffset(src, i);
					// The offset must be the FIRST CHARACTER of slide i, so revealing it frames that slide.
					expect(src.slice(start, start + slides[i].length)).toBe(slides[i]);
					// And reading the index back at that offset must return i, not i+1.
					expect(slideIndexAt(src, start)).toBe(i);
				}
			}),
			FC,
		);
	});

	it('slide 0 starts after the front matter, not at offset 0', () => {
		const src = `${FM}<!-- @meta{layout=title} -->\n\n# Title`;
		expect(slideStartOffset(src, 0)).toBe(FM.length);
		expect(slideIndexAt(src, FM.length)).toBe(0);
		// A caret INSIDE the front matter clamps to slide 0 rather than naming a slide that isn't there.
		expect(slideIndexAt(src, 5)).toBe(0);
	});

	it('an EMPTY slide chunk is a slide, and does not shift every later slide', () => {
		// The engine renders a blank slide for each empty chunk (only a body's empty FIRST chunk is dropped), so
		// `splitSlides` keeps them; every index, offset and caret lookup must agree with that list.
		const src = `${FM}one${SEP}---${SEP}two${SEP}three`;
		const slides = splitSlides(stripFrontMatter(src));
		expect(slides).toEqual(['one', '', '', 'two', 'three']);
		for (let i = 0; i < slides.length; i++) {
			const start = slideStartOffset(src, i);
			expect(src.slice(start, start + slides[i].length)).toBe(slides[i]);
			expect(slideIndexAt(src, start)).toBe(i);
		}
	});

	it('a separator inside a fence is still not a slide boundary', () => {
		// Guards the interaction: fence masking has to survive the front-matter offset.
		const src = `${FM}one\n\n\`\`\`yaml\n---\nkey: v\n---\n\`\`\`${SEP}two`;
		const slides = splitSlides(stripFrontMatter(src));
		expect(slides.length).toBe(2);
		expect(slideStartOffset(src, 1)).toBe(src.lastIndexOf('two'));
		expect(slideIndexAt(src, src.indexOf('key: v'))).toBe(0);
	});

	// THE GAP BOTH TIERS ABOVE STILL MISS (#1548). A slide range carries two edges: `from`,
	// the raw chunk start immediately after the separator, and `start`, which skips the
	// leading whitespace. `slideIndexAt` deliberately keys on `from` — "a caret anywhere in a
	// slide, INCLUDING the blank line above its first line, maps to that slide" (see
	// slideRanges' header) — so the two differ by exactly the blank line a `---` leaves
	// behind, at every boundary.
	//
	// Nothing covered that gap. The fuzz above asserts slideIndexAt(slideStartOffset(i)) === i,
	// and slideStartOffset returns `start` — the ONE offset in the range that stays correct if
	// the comparison is flipped to `start`. It is the same shape as the original #1315-era
	// fuzz: a round-trip between two functions that share an assumption proves only that they
	// share it. The e2e tier misses it too — studio-jargon-alignment clicks each slide's LAST
	// line by design, so nothing ever clicks a leading edge.
	//
	// Flipping `ranges[i].from <= at` to `ranges[i].start <= at` in lint.ts leaves 33 unit
	// tests and all three alignment specs green while inverting behavior at every boundary:
	// click the blank line under a `---` — an ordinary thing to do when you are about to add a
	// slide — and the preview jumps to the PREVIOUS slide. That is verbatim the report these
	// functions exist to prevent. main is correct today; this is the missing coverage.

	// Each case splits its separator into the LEAD (up to and including the newline that ends
	// the `---` line) and the GAP (the whitespace after it, which belongs to the slide below).
	// Splitting it this way lets the test compute both edges by arithmetic on a literal it
	// authored — `from` = sep + lead.length, `start` = from + gap.length — instead of walking
	// whitespace or re-deriving boundaries, which would re-share the assumption under test.
	// The lead's trailing newline is NOT part of the gap: a caret there is still on the
	// separator line, and mapping it to the slide above is correct.
	const boundaryDecks = [
		{ label: 'no front matter', fm: '', bodies: ['one', 'two', 'three'], lead: '\n\n---\n', gap: '\n' },
		{ label: 'with front matter', fm: FM, bodies: ['one', 'two', 'three'], lead: '\n\n---\n', gap: '\n' },
		// A wider gap: the caret can sit several lines above the text, not just one.
		{ label: 'multi-blank-line gap', fm: '', bodies: ['one', 'two'], lead: '\n\n---\n', gap: '\n\n\n' },
		// Whitespace that is not a newline — trailing spaces on the blank line.
		{ label: 'gap containing spaces', fm: FM, bodies: ['one', 'two'], lead: '\n\n---\n', gap: '   \n\n' },
	];

	for (const { label, fm, bodies, lead, gap } of boundaryDecks) {
		it(`a caret in the blank line above a slide maps to THAT slide — ${label}`, () => {
			const sep = lead + gap;
			const src = fm + bodies.join(sep);
			expect(splitSlides(stripFrontMatter(src))).toHaveLength(bodies.length);

			let searchAt = fm.length;
			for (let i = 1; i < bodies.length; i++) {
				const sepAt = src.indexOf(sep, searchAt);
				expect(sepAt).toBeGreaterThan(-1);
				const from = sepAt + lead.length; // raw chunk start — right after the `---` line
				const start = from + gap.length; // first character of the slide's text
				searchAt = start;

				// Cross-check the arithmetic against the public inverse before relying on it —
				// otherwise a miscomputed offset would quietly test the wrong character.
				expect(slideStartOffset(src, i)).toBe(start);
				// The offset the fuzz above already pins, kept so a regression in the gap is
				// distinguishable from one at the text edge.
				expect(slideIndexAt(src, start)).toBe(i);

				// THE UNCOVERED OFFSETS: every caret from `from` up to `start`. Each sits inside
				// slide i's range, so each must report i — not i - 1.
				expect(start).toBeGreaterThan(from); // a separator always leaves a gap
				for (let off = from; off < start; off++) {
					expect(slideIndexAt(src, off), `caret at ${off} (gap above slide ${i})`).toBe(i);
				}
			}
		});
	}
});

// The toy `scoreDeck` heuristic was deleted (replaced by the engine's real scorecard
// via coach/coach-core.ts — see coach-core.test.ts). Its tests are removed here rather
// than repointed by name: the engine export is also called `scoreDeck` but takes a
// different (object) signature, so a name-match repoint would have silently tested the
// wrong function. The real assessment (incl. the empty-deck K1 guard) is covered by
// coach/coach-core.test.ts.

describe('presentationSet (reader lenses)', () => {
	// A registry with a `brief` lens (base:none — additive, tag-driven). The old author-blind
	// `exec`/`onepager` heuristics are RETIRED: `full` is the identity, every other id is a registry lens.
	const registry = {
		default: 'full',
		lenses: [
			{ id: 'full', label: 'Full deck', base: 'all' as const },
			{ id: 'brief', label: 'Bottom line', base: 'none' as const },
		],
	};

	it('`full` is the whole deck; an unknown lens with no registry falls back to the whole deck', () => {
		const slideArb = fc.array(fc.constantFrom('title', 'kpi', 'quote', 'stats', 'closing'), { minLength: 1, maxLength: 8 }).map((cs) => cs.map((c) => `<!-- @meta{class=${c}} -->\n# ${c}`));
		fc.assert(
			fc.property(slideArb, (slides) => {
				expect(presentationSet(slides, 'full')).toEqual(slides);
				expect(presentationSet(slides, 'brief')).toEqual(slides); // no registry → safe full-deck fallback
			}),
			FC,
		);
	});

	it('handles an empty / undefined deck without throwing', () => {
		expect(presentationSet([], 'brief', registry)).toEqual([]);
		expect(presentationSet(undefined as unknown as string[], 'full')).toEqual([]);
	});

	it('under `full`, presentationIndices is the identity 0..n-1', () => {
		const slides = ['<!-- @meta{layout=title} -->\n# a', '<!-- @meta{layout=kpi} -->\n# b', '<!-- @meta{layout=quote} -->\n# c'];
		expect(presentationIndices(slides, 'full')).toEqual([0, 1, 2]);
	});

	// The tag-driven read path: when the deck defines a `lenses:` registry, projection flows through the
	// @laticent/lente library, and the author-index contract (what keeps number-keyed front-matter
	// `say:` resolving under a FILTERED lens) is preserved — a dropped slide shifts the ORIGINAL
	// index, not the set position.
	it('projects a registry (tag-driven) lens via the library, preserving author indices', () => {
		const slides = [
			'<!-- @meta{layout=title} -->\n<!-- @meta{lens=brief} -->\n# t', // 0 — tagged into brief
			'<!-- @meta{layout=quote} -->\n# q', // 1 — not in brief (dropped)
			'<!-- @meta{layout=kpi} -->\n<!-- @meta{lens=brief} -->\n# k', // 2 — tagged into brief
		];
		expect(presentationSet(slides, 'brief', registry)).toEqual([slides[0], slides[2]]);
		// The second SHOWN slide is authored slide 3 (index 2) → its number-keyed caption resolves via
		// presentationIndices[1] + 1, not the set position.
		expect(presentationIndices(slides, 'brief', registry)).toEqual([0, 2]);
		// A registry lens with no members projects an EMPTY set (honest, not fail-open to the whole deck)
		// — the reader path renders "unavailable"; a fail-open here would show slides the author
		// scoped out of that view.
		expect(presentationSet(['<!-- @meta{layout=title} -->\n# t'], 'brief', registry)).toEqual([]);
	});
});

// ── `_class` is read the way the ENGINE reads it ─────────────────────────────
// A DIFFERENTIAL table, and it is written as one on purpose: every "renders" answer below
// was produced by running `lib/engine/index.js` `render()` over that exact source and
// reading the `class` off the emitted `<section>` (2026-09-05). The point is not that these
// strings are pleasing — it is that the rail, the inline linter and the Coach count cannot
// drift away from the render.
//
// TWO regressions this pins, and the second is the instructive one. `CLASS_RE` was
// unanchored, so one character typed after a directive's `-->` still counted and the rail
// named a component the engine ignores. Anchoring it to column 0 then LOST every
// container-prefixed directive — a mistake `lib/core/class-directive-scan.mjs` had already
// made, fixed and documented, because markdown-it opens the `html_block` inside the
// container. Both are gone now for the same reason: this file asks that kernel instead of
// carrying a fifth copy of the parse.
describe('usedComponents / slideClass agree with the engine about what a directive is', () => {
	const HONORED: Array<[string, string, string]> = [
		['the plain shape', '<!-- @meta{layout=title} -->\n\n# Hi\n', 'title'],
		['trailing spaces after the close', '<!-- @meta{layout=title} -->   \n\n# Hi\n', 'title'],
		['extra modifier tokens', '<!-- @meta{layout=kpi, class=dark scale-xl} -->\n\n# Hi\n', 'kpi'],
		['below the slide’s content', '# Hi\n\n<!-- @meta{layout=title} -->\n', 'title'],
		['a running global (no underscore)', '<!-- @meta{layout=kpi, carry} -->\n\n# Hi\n', 'kpi'],
	];
	for (const [what, src, cls] of HONORED) {
		it(`honors ${what}`, () => {
			expect(slideClass(src)).toBe(cls);
			expect(usedComponents(src)).toEqual([cls]);
		});
	}

	const IGNORED: Array<[string, string]> = [
		// The one a stray keystroke produces. Engine: `content form`.
		['one character after the close', '<!-- @meta{layout=title} -->.\n\n# Hi\n'],
		['words after the close', '<!-- @meta{layout=title} --> trailing\n\n# Hi\n'],
		['prose before the open', 'text <!-- @meta{layout=title} -->\n\n# Hi\n'],
		// A deck that documents Lattice quotes a directive. Engine: `content form`.
		['a directive quoted inside a fence', '```md\n<!-- @meta{layout=kpi} -->\n```\n\n# Hi\n'],
		['a directive inside a tilde fence', '~~~\n<!-- @meta{layout=kpi} -->\n~~~\n\n# Hi\n'],
		// A TAB indent is an indented code block to markdown-it, so this is not a directive.
		['a tab-indented directive', '\t<!-- @meta{layout=kpi} -->\n\n# Hi\n'],
		['a four-space-indented directive', '    <!-- @meta{layout=kpi} -->\n\n# Hi\n'],
		// A record inside a list item or a blockquote applies nothing (record note D1). Before the cut an old
		// `_class` comment there did set the class, because markdown-it opens the html_block inside the container.
		['a record behind a bullet prefix', '- <!-- @meta{layout=kpi} -->\n\n# Hi\n'],
		['a record behind a blockquote prefix', '> <!-- @meta{layout=kpi} -->\n\n# Hi\n'],
		['a record behind an ordered-list prefix', '1. <!-- @meta{layout=kpi} -->\n\n# Hi\n'],
		// The old comment sets nothing anywhere since the cut (record note §15).
		['an old `_class` comment', '<!-- _class: kpi -->\n\n# Hi\n'],
	];
	for (const [what, src] of IGNORED) {
		it(`ignores ${what}`, () => {
			expect(slideClass(src)).toBe('content');
			expect(usedComponents(src)).toEqual([]);
		});
	}

	it('reads every honored directive in a multi-slide deck, in order', () => {
		const deck = '<!-- @meta{layout=title} -->\n\n# A\n\n---\n\n```md\n<!-- @meta{layout=quote} -->\n```\n\n---\n\n<!-- @meta{layout=kpi} -->\n\n# C\n';
		expect(usedComponents(deck)).toEqual(['title', 'kpi']);
		expect(unknownComponents(deck, KNOWN)).toEqual([]);
	});

	// A running global resolves onto every slide below it, so the kernel reports it per
	// CHUNK. `usedComponents` counts DIRECTIVE LINES, because `issues` is a count of things
	// an author has to go and fix — one typo'd global is one problem, not one per slide.
	it('counts a running global once, not once per slide it governs', () => {
		expect(usedComponents('<!-- @meta{layout=kpi, carry} -->\n\n# A\n\n---\n\n# B\n\n---\n\n# C\n')).toEqual(['kpi']);
	});

	// Two directives on ONE slide — what deleting a `---` to merge two slides produces. The
	// engine applies the LAST (measured: `big-number` … `stats` renders `stats form`), so the
	// rail must name that one or it names a slide that was absorbed. The overridden directive
	// is not reported either: the engine never applies it, so it is not a lint target.
	it('takes the directive the engine applies — the last one on the slide', () => {
		const merged = '<!-- @meta{layout=big-number} -->\n\n- 0\n  - x\n\n<!-- @meta{layout=stats} -->\n\ntext here\n';
		expect(slideClass(merged)).toBe('stats');
		expect(usedComponents(merged)).toEqual(['stats']);
	});
});

describe('slideClasses: a slide that only inherits a running class is named by it (PR #3239)', () => {
	it('carries a running class across heading parts and `---` slides, and a spot class stays on its slide', () => {
		const parts = ['<!-- @meta{layout=image, carry} -->\n## One\n\n![A](a.jpg)', '## Two\n\n![B](b.jpg)', '<!-- @meta{layout=kpi} -->\n## Three', '## Four'];
		expect(slideClasses(parts)).toEqual(['image', 'image', 'kpi', 'image']);
		expect(slideClasses(['<!-- @meta{layout=image} -->\n## A', '## B'])).toEqual(['image', 'content']);
	});
	it('reads one slide as `slideClass` does, and a pasted photo is cut short before the scan', () => {
		expect(slideClasses(['<!-- @meta{layout=quote} -->\n> x'])).toEqual(['quote']);
		const photo = `![P](data:image/png;base64,${'QUJD'.repeat(2000)})`;
		expect(slideClasses([`<!-- @meta{layout=image, carry} -->\n## A\n\n${photo}`, `## B\n\n${photo}`])).toEqual(['image', 'image']);
	});
});

describe('slideClasses reads a deck of pasted photos once, not on every keystroke (the checker on #3239)', () => {
	it('cuts each slide once, and a slide with no comment is never read for payloads', () => {
		const photo = `![P](data:image/png;base64,${'QUJD'.repeat(50_000)})`;
		const slides = [`<!-- @meta{layout=image, carry} -->\n## A\n\n${photo}`, `## B\n\n${photo}`, `<!-- @meta{layout=quote} -->\n## C\n\n${photo}`];
		const before = slideClassesStats.charsCut;
		expect(slideClasses(slides)).toEqual(['image', 'image', 'quote']);
		const first = slideClassesStats.charsCut - before;
		// The two slides with a comment are read once; the one without is not read for payloads at all.
		expect(first).toBe(slides[0].length + slides[2].length);
		// A keystroke elsewhere re-runs the scan on the same slide texts: nothing is read again.
		const again = slideClassesStats.charsCut;
		expect(slideClasses(slides)).toEqual(['image', 'image', 'quote']);
		expect(slideClassesStats.charsCut).toBe(again);
	});
});

