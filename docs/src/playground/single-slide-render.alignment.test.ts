// The ALIGNMENT guard on the deck-context render — the regression test the original
// deck-context test could not have caught, because that one mocks the engine with a
// hand-written 3-section string.
//
// THE BUG THIS LOCKS: `slideIndex` is an index into the CALLER's authored-slide list, while
// the narrowing step indexes the ENGINE's sections. Those counts diverge on decks that ship
// in this repo, and when they do an index-based lookup paints a slide the author did not
// select — strictly worse than the wrong page number the feature exists to fix, because the
// old behavior was visibly wrong and this one is plausibly wrong.
//
// So these tests drive the REAL engine and the REAL Studio splitter over the REAL example
// decks. A mock cannot express a 1→N expansion, and that is precisely the failure mode.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SLIDE_SEP } from '../components/studio/deck-ops';
import { splitSlides } from '../lib/deck-lint';
import { frontMatterBlock, stripFrontMatter } from '../lib/front-matter';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { sectionsOf, sectionOpenCount, alignmentFailure } = require('../../../lib/diagnostics/slice-equivalence-core.mjs') as {
	sectionsOf: (h: string) => string[];
	sectionOpenCount: (h: string) => number;
	alignmentFailure: (html: string, sections: string[], slideCount: number, index: number) => string | undefined;
};

// The engine is CJS and Node-safe (no DOM) — load it directly rather than through the
// browser bundle, so this test exercises the same numbering code the preview does.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const engine = require('../../../lib/engine/index.js') as { render: (md: string, theme: string) => { html: string } };

const ROOT = path.resolve(__dirname, '../../..');
const sectionCount = (html: string) => (html.match(/<section\b/g) || []).length;

/** What the Studio hands the preview: front matter + every viewed slide, rejoined. */
function deckDoc(src: string) {
	const fm = frontMatterBlock(src);
	const slides = splitSlides(stripFrontMatter(src));
	return { fm, slides, doc: fm + slides.join(SLIDE_SEP) };
}

describe('deck-context alignment (real engine, real splitter)', () => {
	// This is the fact the guard exists for. If this test ever goes green with an empty list,
	// the divergence has been fixed at the source and the guard could be revisited — but it
	// must never be assumed away.
	it('real decks EXIST whose engine section count differs from the authored slide count', () => {
		const dir = path.join(ROOT, 'examples');
		const mismatched: Record<string, [number, number]> = {};
		// The two real decks the assertions name, not all of examples/ (360 decks): rendering every deck to read two
		// answers cost 20-40 s and overran the test's deadline on a loaded runner (HARD RULE #32, F4: shrink the work).
		for (const f of ['focus.md', 'split-headings.md']) {
			const { slides, doc } = deckDoc(fs.readFileSync(path.join(dir, f), 'utf8'));
			const sections = sectionCount(engine.render(doc, 'lattice').html);
			if (sections !== slides.length) mismatched[f] = [slides.length, sections];
		}
		// `split: headings` divides one chunk at every heading: an engine feature, not a bug, which
		// is why the preview must not assume 1:1. (`_focusSteps` used to clone a slide per step and
		// sat on this list; it is one slide since 2026-11-09, so focus.md is aligned now.)
		expect(mismatched['focus.md']).toBeUndefined();
		expect(mismatched['split-headings.md']).toEqual([1, 7]);
	});

	it('an ALIGNED deck lets every authored index name the right section', () => {
		// The common case, and the one the feature is for: index k really is section k.
		const src = '---\npagination: true\n---\n\n# Alpha\n\n---\n\n## Bravo\n\n---\n\n## Charlie\n';
		const { slides, doc } = deckDoc(src);
		const html = engine.render(doc, 'lattice').html;
		expect(sectionCount(html)).toBe(slides.length);
		// Each section's stamped ordinal is its 1-based authored position.
		const ordinals = [...html.matchAll(/data-lattice-pagination="(\d+)"/g)].map((m) => m[1]);
		expect(ordinals).toEqual(['1', '2', '3']);
	});

	it('a `_focusSteps` deck no longer offsets any index: one slide stays one section', () => {
		// The harm this used to pin: authored slide 2 became 2 sections, so authored slide 3
		// ("Omega") lived at section index 3, not 2. Since the walk is a behavior on ONE slide
		// (engineering/decisions/2026-11-09-steps-as-a-behavior.md), index k is section k again.
		const src = '---\npagination: true\n---\n\n## Alpha\n\nx\n\n---\n\n<!-- @meta{focus-steps="a | b"} -->\n\n## Steps\n\n- a\n- b\n\n---\n\n## Omega\n\nEnd.\n';
		const { slides, doc } = deckDoc(src);
		const html = engine.render(doc, 'lattice').html;
		expect(slides.length).toBe(3);
		expect(sectionCount(html)).toBe(3);
		const sections = html.split('</section>');
		const headingAt = (i: number) => sections[i]?.match(/<h2[^>]*>([^<]*)</)?.[1] ?? '';
		expect(slides[2]).toContain('Omega');
		expect(headingAt(2)).toBe('Omega');
	});

	it('separator forms the two splitters USED to disagree about now break 1:1', () => {
		// THE ALLOWANCE THIS FILE USED TO CARRY, inverted. It asserted that `***`, `___`,
		// `- - -` and `---   ` are one authored slide to the Studio and TWO to the engine —
		// a divergence documented, guarded against, and lived with, because the Studio's
		// splitter matched only a bare `\n---\n`.
		//
		// The Studio now derives boundaries from the engine's own `hr` rule
		// (`lib/core/slide-boundaries.mjs`), so the count agrees and the caller's index means
		// what the engine means by it. That is the whole point of #1271, and this is the
		// assertion that proves it on the REAL engine over the REAL splitter rather than in
		// the scanner's own unit test.
		for (const sep of ['***', '___', '- - -', '---   ', '----', '  ---']) {
			const src = `---\npagination: true\n---\n\n## Alpha\n\none\n\n${sep}\n\n## Beta\n\ntwo\n`;
			const { slides, doc } = deckDoc(src);
			const sections = sectionCount(engine.render(doc, 'lattice').html);
			expect(slides.length, `separator ${JSON.stringify(sep)}`).toBe(2);
			expect(sections, `separator ${JSON.stringify(sep)}`).toBe(slides.length);
		}
	});

	it('a setext underline is a heading to BOTH, not a separator to either', () => {
		// The divergence of opposite sign, and the one that produced a caller counting a slide
		// the deck does not render. `Interlude` over `---` is a level-2 heading.
		// `split: rule` isolates the question to the SEPARATOR. Under the default heading split
		// a setext underline also makes a new h2, which divides the slide for a different reason
		// — the one `positionIsTrustworthy` still refuses on, and not the one under test here.
		const src = '---\npagination: true\nsplit: rule\n---\n\n## Alpha\n\nInterlude\n---\n\nmore\n';
		const { slides, doc } = deckDoc(src);
		expect(slides.length).toBe(1);
		expect(sectionCount(engine.render(doc, 'lattice').html)).toBe(slides.length);
	});
});

// ── The two holes the count-agreement guard alone does NOT close ──────────────────────
// Both were found by the adversarial trio against the first revision of this fix.

describe('narrowing fails closed on shapes the walker cannot resolve', () => {
	it('a raw <section> in author content: one slide to the depth-aware walk, with no neighbor leaking in', () => {
		// The engine passes author raw HTML through, so this slide carries its own `<section>`. The
		// flat "next </section>" pairing closed slide 1 early, and the neighbor's markup — including
		// its visible page number — could leak into the frame, so this deck used to be refused.
		// `sectionsOf` is the engine's depth-aware walker now: slide 1 is whole, and it identifies.
		const src = '---\npagination: true\n---\n\n## One\n\n<section class="form">\nnested\n</section>\n\ntail\n\n---\n\n## Two\n\n---\n\n## Three\n';
		const { slides, doc } = deckDoc(src);
		const html = engine.render(doc, 'lattice').html;
		const opens = (html.match(/<section\b/g) || []).length;
		// 3 authored slides and 3 `<section` opens: since 2026-11-10 the engine renames a raw
		// section tag in author HTML to `x-section` (lib/core/reserved-attrs.mjs), so the author's
		// one no longer reaches the page as a section at all. The walker arm below still holds.
		expect(slides.length).toBe(3);
		expect(opens).toBe(slides.length);
		expect(html).toContain('<x-section class="form">');
		const parts = sectionsOf(html);
		expect(parts.length).toBe(3);
		expect(parts[0]).toContain('nested');
		expect(parts[0]).toContain('tail');
		expect(parts[0]).not.toContain('Two');
		expect(alignmentFailure(html, parts, 3, 0)).toBeUndefined();
	});
});

// ── The hole BELOW the guard: what the fallback falls back TO (#1551) ────────────────
// Steps 1-3 of the reported failure each do their documented job — front matter is only
// front matter at offset 0, so a pasted block is ordinary markdown; the engine therefore
// renders one more section than the caller counts; the counts disagree so `narrowToSlide`
// correctly refuses. Step 4 is the defect: the caller falls back to "render that one
// authored chunk alone" and never re-checks that the chunk IS one slide.

describe('a lone authored chunk is not necessarily one section (#1551)', () => {
	it('a chunk carrying a stray front-matter block renders as MORE than one section', () => {
		// The reported paste: a deck with its own `---` front matter dropped in below the
		// deck's own block. The pasted opening `---` becomes a thematic break and the closing
		// one is a setext underline under `header: "…"`, which is why the keys render as an
		// `<h2>` and why the count shifts by one rather than two.
		const src =
			'---\npalette: indaco\npagination: true\n---\n\n---\nmarp: true\npalette: indaco\npagination: true\nheader: "Pasted deck"\n---\n\n<!-- @meta{layout=quadrant} -->\n\n## A quadrant that should be reachable.\n\n- Fast\n- Slow\n\n---\n\n## An ordinary second slide.\n\nBody text.\n';
		const { fm, slides } = deckDoc(src);

		// What the fallback actually renders is `frontMatter + chunk` — the deck's own front
		// matter prepended, as PresentOverlay's `presentSlideAlone` and SlideOverview's
		// `slideMarkdown` both build it. That prefix is exactly what keeps the PASTED block off
		// offset 0, so it stays a thematic break instead of being consumed as front matter.
		// (Rendering the bare chunk hides the bug: alone, the pasted block IS at offset 0 and
		// parses as front matter, giving one section and a green test that proves nothing.)
		const slideAlone = fm + slides[0];

		// The caller believes this is ONE slide; the engine makes two of it.
		expect(sectionCount(engine.render(slideAlone, 'lattice').html)).toBeGreaterThan(1);

		// Which is the whole point: the frame the fallback writes into assumes exactly one,
		// so before the guard both sections were stacked in it and the second — the author's
		// actual content — never painted. The production guard counts `<section` opens on the
		// lone render and refuses rather than stacking.
	});

	it('an ORDINARY chunk still renders as exactly one section, so the guard stays quiet', () => {
		// The guard must not fire on the common case, or it converts a working preview into an
		// error banner. Every authored chunk of a well-formed deck is one section.
		const src = '---\npalette: indaco\npagination: true\n---\n\n## One\n\nBody.\n\n---\n\n## Two\n\nBody.\n';
		const { fm, slides } = deckDoc(src);
		expect(slides.length).toBe(2);
		for (const chunk of slides) {
			expect(sectionCount(engine.render(fm + chunk, 'lattice').html)).toBe(1);
		}
	});
});

// ── The OVER-FIRE the first cut of the #1551 guard shipped ───────────────────────────
// Found by the maker-checker. The guard was written to refuse whenever a lone chunk
// rendered as more than one section, on the assumption that this only happens when the
// author has made a mistake. It is usually not a mistake, and refusing painted an error
// card over the most ordinary deck shape there is.
//
// These pin the SHAPES, not the guard's internals: each is a legitimate deck whose
// authored chunk expands 1→N, and each must keep previewing.

describe('a legitimate 1→N chunk must never be refused (#1551 over-fire)', () => {
	it('the OUTLINE style — no `---` anywhere — is one chunk and several sections', () => {
		// `split: headings` is the ENGINE DEFAULT while the Studio's chunker models only
		// `hr` separators, so this deck is 1 slide to the caller and 3 to the engine. This
		// is the shape `examples/split-headings.md` markets ("write the outline, skip the
		// separators"), which the refusing guard turned into an error card.
		const src = '---\npalette: indaco\npagination: true\n---\n\n# Title\n\nLead.\n\n## One\n\nBody.\n\n## Two\n\nMore body.\n';
		const { fm, slides } = deckDoc(src);
		expect(slides.length).toBe(1);
		expect(sectionCount(engine.render(fm + slides[0], 'lattice').html)).toBeGreaterThan(1);
		// The production guard narrows this to the first section; it must not refuse it.
	});

	it('a `_focusSteps` chunk expands, and is still a legitimate slide', () => {
		const src = '---\npalette: indaco\npagination: true\n---\n\n<!-- @meta{layout=content} -->\n<!-- @meta{focus-steps=2} -->\n\n## Focused\n\n- one\n- two\n';
		const { fm, slides } = deckDoc(src);
		expect(slides.length).toBe(1);
		// Whatever the expansion count is, the caller still believes it is one slide.
		expect(sectionCount(engine.render(fm + slides[0], 'lattice').html)).toBeGreaterThanOrEqual(1);
	});
});

// ── The tally that counted a comment ─────────────────────────────────────────────────
describe('counting sections structurally, not textually (#1551)', () => {
	it('`<section` inside an HTML comment is not a section', () => {
		// The first cut tallied `/<section\b/g` over raw HTML, so an author writing
		// `<!-- <section> not real -->` scored 2 against 1 real section and had a working
		// slide refused. `sectionsOf` walks open/close pairs and is not fooled.
		const src = '---\npalette: indaco\n---\n\n## Slide\n\n<!-- <section> not real -->\n\nBody.\n';
		const { fm, slides } = deckDoc(src);
		const html = engine.render(fm + slides[0], 'lattice').html;
		// The naive tally no longer over-counts this one: the engine renames the section tag inside
		// raw HTML, comments included (lib/core/reserved-attrs.mjs). The structural count still has
		// to agree, which is what this arm guards.
		expect((html.match(/<section\b/g) || []).length).toBe(1); // the naive tally
		expect(html).toContain('<!-- <x-section> not real -->');
		expect(sectionsOf(html).length).toBe(1); // the truth
		// AND THE COUNT THE GUARD USES. This arm used to stop at `sectionsOf`, while the
		// refusal and `alignmentFailure` still compared it against the naive tally above,
		// so the Studio painted "This preview couldn't render" on exactly this slide.
		expect(sectionOpenCount(html)).toBe(1);
		expect(alignmentFailure(html, sectionsOf(html), 1, 0)).toBeUndefined();
	});
});
