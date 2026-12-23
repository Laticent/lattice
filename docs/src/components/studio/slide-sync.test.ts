// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { describe, expect, it } from 'vitest';
import { buildDeckIndex, deckEditableOffset } from '@/lib/deck-outline';
import { partStart } from '@/lib/fuoco';

// Moved into the slide index (docs/src/lib/deck-outline/deck-outline.ts); the cases are unchanged.
const clamp = (src: string, i: number) => Math.max(0, Math.min(i, buildDeckIndex(src).units.length - 1));
const slideStartOffset = (src: string, i: number) => partStart(buildDeckIndex(src), clamp(src, i), 0);
const slideEditableOffset = (src: string, i: number) => deckEditableOffset(buildDeckIndex(src), clamp(src, i), 0);

// #1288 / #1291 — picking a slide in the preview parks the caret in the editor. It
// must land somewhere worth typing: a slide opens with machinery (`<!-- _class -->`
// and friends) and a first keystroke inside a directive comment corrupts it.
describe('slideEditableOffset — where the caret lands on a slide jump', () => {
	const at = (src: string, i: number) => src.slice(slideEditableOffset(src, i)).split('\n')[0];

	it('skips the _class directive to the first line of real content', () => {
		const src = '<!-- @meta{layout=kpi} -->\n\n# The number\n\nbody';
		expect(at(src, 0)).toBe('# The number');
	});

	it('skips a run of directives and the blank lines between them', () => {
		const src = '<!-- @meta{layout=title} -->\n<!-- @meta{footer=ACME} -->\n\n\n# Hello\n';
		expect(at(src, 0)).toBe('# Hello');
	});

	it('lands on an eyebrow when the eyebrow is what opens the slide', () => {
		const src = '<!-- @meta{layout=content} -->\n\n`Q4 · FINANCE`\n\n## Where the leverage is\n';
		expect(at(src, 0)).toBe('`Q4 · FINANCE`');
	});

	it('finds the right slide in a multi-slide deck', () => {
		const src = '<!-- @meta{layout=title} -->\n\n# One\n\n---\n\n<!-- @meta{layout=quote} -->\n\n> Two\n';
		expect(at(src, 1)).toBe('> Two');
	});

	it('respects front matter — slide 0 is the first slide, not the YAML', () => {
		const src = '---\npalette: cuoio\n---\n\n<!-- @meta{layout=title} -->\n\n# One\n';
		expect(at(src, 0)).toBe('# One');
	});

	// A multi-line HTML comment is an authored note, not machinery — the rule keys on
	// a comment that opens AND closes on its own line, so a note stays a landing spot.
	it('treats a multi-line comment as content, not a directive', () => {
		const src = '<!-- @meta{layout=content} -->\n\n<!-- a speaker note\n   over two lines -->\n\n# Later\n';
		expect(at(src, 0)).toBe('<!-- a speaker note');
	});

	// A directive may carry inline HTML. A `[^>]*` body stops matching at the first
	// tag, so the line read as content and the caret parked inside the directive —
	// exactly what this helper exists to prevent (flagged in review on #1301).
	it('recognizes a directive that carries inline HTML', () => {
		const src = '<!-- @meta{layout=title} -->\n<!-- @meta{footer="<sup>1</sup> Draft"} -->\n\n# Hello\n';
		expect(at(src, 0)).toBe('# Hello');
	});

	it('still lands on a directive line that has trailing content after it', () => {
		// That line DOES carry something to write on, so it is a valid landing spot.
		const src = '<!-- @meta{layout=content} --> a stray note\n\n# Later\n';
		expect(at(src, 0)).toBe('<!-- @meta{layout=content} --> a stray note');
	});

	it('falls back to the slide start when a slide is nothing but directives', () => {
		const src = '<!-- @meta{layout=divider} -->\n';
		expect(slideEditableOffset(src, 0)).toBe(slideStartOffset(src, 0));
	});

	it('never returns an offset outside the slide it was asked for', () => {
		const src = '<!-- @meta{layout=title} -->\n\n# One\n\n---\n\n<!-- @meta{layout=content} -->\n\n# Two\n';
		const s1 = slideStartOffset(src, 1);
		expect(slideEditableOffset(src, 1)).toBeGreaterThanOrEqual(s1);
		expect(slideEditableOffset(src, 0)).toBeLessThan(s1);
	});
});
