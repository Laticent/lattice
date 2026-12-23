// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { EditorState } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { deckSchema, deckToDoc, docToDeck, emitDeck, initBaseline } from './deck-doc';

// The whole-deck round-trip through the ONE document: source → doc → source.
// Directives, front-matter, slide order, and structured nesting must all survive.

const norm = (s: string) => s.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
const rt = (src: string) => docToDeck(deckToDoc(src));

describe('deck round-trip (one document)', () => {
	it('preserves directives, front-matter, slide order, and a KPI slide', () => {
		const source = [
			'---',
			'palette: indaco',
			'---',
			'',
			'<!-- @meta{layout=title} -->',
			'',
			'# Q4 board review',
			'',
			'`Financial · Q4 2026`',
			'',
			'---',
			'',
			'<!-- @meta{layout=kpi} -->',
			'',
			'## Revenue ahead of plan.',
			'',
			'1. $2.4B',
			'   - Total revenue',
			'   - target $2.2B `On plan`',
			'2. 42%',
			'   - Gross margin',
			'',
			'---',
			'',
			'<!-- @meta{layout=content} -->',
			'',
			'## Closing',
			'',
			'- One',
			'- Two',
		].join('\n');
		const out = rt(source);
		expect(out).toContain('palette: indaco'); // front-matter kept
		expect(out).toContain('<!-- @meta{layout=title} -->');
		expect(out).toContain('<!-- @meta{layout=kpi} -->');
		expect(out).toContain('<!-- @meta{layout=content} -->');
		expect(/1\.\s+\$2\.4B\n\s+-\s+Total revenue/.test(out)).toBe(true); // KPI nesting kept
		expect((out.match(/<!-- @meta\{/g) || []).length).toBe(3); // three slides, order preserved
		expect(norm(out)).toBe(norm(source));
	});

	it('a directive-only / empty slide does not crash and keeps its directive', () => {
		const source = '<!-- @meta{layout=divider} -->\n\n# Section\n\n---\n\n<!-- @meta{layout=content} -->';
		const out = rt(source);
		expect(out).toContain('<!-- @meta{layout=divider} -->');
		expect(out).toContain('<!-- @meta{layout=content} -->');
	});

	it('a single-slide deck round-trips', () => {
		const source = '<!-- @meta{class=statement} -->\n\n## One thing to remember.';
		expect(norm(rt(source))).toBe(norm(source));
	});

	it('a top-level thematic break IS a slide split, and the round-trip says so', () => {
		// THIS TEST USED TO ASSERT THE OPPOSITE — "a thematic break in prose does not split the
		// slide (stays one slide, keeps its class)" — and the premise was never true of the
		// RENDER. `***` is a top-level markdown-it `hr`, so `lib/engine/slides.js splitOnHr`
		// breaks there and the engine emits TWO sections, the second with no `_class`. Checked
		// against the real parser, not assumed.
		//
		// What the old assertion described was the compose layer's own splitter, which matched
		// only a bare `\n---\n` and so kept the break inside the slide. The editor therefore
		// showed one slide where the deck rendered two — the same "two derivations of what a
		// slide is" defect #1271 is about, reached through the Write surface.
		//
		// The round-trip now models the split, which CANONICALIZES the separator: a deck
		// written with `***` comes back with `---`. Same render, different bytes; recorded in
		// the CHANGELOG rather than hidden.
		const source = '<!-- @meta{layout=content} -->\n\n## A\n\nfoo\n\n***\n\nbar';
		const out = rt(source);
		expect(out).toContain('<!-- @meta{layout=content} -->');
		expect((out.match(/\n---\n/g) || []).length).toBe(1);
		expect(out).toContain('bar');
		// The second slide carries no directive, exactly as the engine renders it.
		expect((out.match(/<!-- @meta\{/g) || []).length).toBe(1);
	});

	it('a thematic break INSIDE a container is not a slide split', () => {
		// Where a horizontal rule can still live in prose: below a container's content column,
		// where the engine emits it under level 0. One slide, rule intact.
		const source = '<!-- @meta{layout=content} -->\n\n## A\n\n> foo\n>\n> ***\n>\n> bar';
		const out = rt(source);
		expect((out.match(/\n---\n/g) || []).length).toBe(0);
	});
});

describe('edit-local emit — untouched slides re-emit their bytes verbatim', () => {
	// Edit-local emit leaves a slide the author never touched byte-for-byte, so it can never
	// degrade from a keystroke made elsewhere. A GFM table is now a MODELED construct (real
	// schema nodes, round-trippable), so it survives even a full re-serialize — but the
	// raw-bytes path still guarantees untouched slides keep their exact source spacing.
	const TABLE = '<!-- @meta{layout=content} -->\n\n## Data\n\n| A | B |\n| --- | --- |\n| 1 | 2 |';
	const source = ['<!-- @meta{layout=title} -->\n\n# Deck', TABLE, '<!-- @meta{layout=content} -->\n\n## End'].join('\n\n---\n\n');

	it('a full re-serialize (docToDeck) now PRESERVES the table (modeled nodes, not flattened)', () => {
		// The Compose parser models the table as real nodes and the serializer re-emits the
		// pipe grid, so a full re-serialize keeps it intact — this is the feature.
		expect(docToDeck(deckToDoc(source))).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |');
	});

	it('editing slide 0 leaves the untouched table slide byte-exact', () => {
		const doc = deckToDoc(source);
		const baseline = initBaseline(doc);
		// Simulate a keystroke in the FIRST slide: insert text inside its heading.
		let state = EditorState.create({ doc });
		const posInSlide0 = 3; // inside "# Deck" heading text
		state = state.apply(state.tr.insertText('X', posInSlide0));
		const out = emitDeck(state.doc, baseline);
		// The edited slide reflects the change...
		const firstSlide = out.split('\n\n---\n\n')[0];
		expect(firstSlide).toContain('X');
		expect(firstSlide).toContain('# D');
		// ...and the untouched table slide is preserved verbatim (grid intact, not flattened).
		expect(out).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |');
	});

	it('with no edit, the first emit reproduces the deck bytes exactly (raw seed)', () => {
		const doc = deckToDoc(source);
		const baseline = initBaseline(doc);
		expect(emitDeck(doc, baseline)).toBe(source);
	});

	it('an untouched slide stays byte-exact even when the SLIDE COUNT changes (identity-keyed emit)', () => {
		// The adversarial trio's CRITICAL: the old positional emit flattened every untouched
		// slide the instant the count moved (a slide merge/delete). Identity-keyed emit must
		// keep a reused slide node byte-exact regardless of position or count.
		const doc = deckToDoc(source); // [title, TABLE, content]
		const baseline = initBaseline(doc);
		// Simulate a merge/delete that drops slide 0 but REUSES slides 1 and 2 by reference —
		// exactly what a joinBackward leaves for the surviving nodes.
		const kept = [doc.child(1), doc.child(2)];
		const merged = deckSchema.nodes.doc.create({ frontMatter: doc.attrs.frontMatter }, kept);
		const out = emitDeck(merged, baseline);
		expect(out).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |'); // table grid survived the count change
		expect((out.match(/<!-- @meta\{/g) || []).length).toBe(2);
	});

	it('a plain GFM table slide is NOT locked (tables are modeled + round-trippable now)', () => {
		const doc = deckToDoc(source); // [title, TABLE, content]
		expect(doc.child(0).attrs.locked).toBe(false); // "# Deck" — plain prose
		expect(doc.child(1).attrs.locked).toBe(false); // the table slide — editable in place
		expect(doc.child(2).attrs.locked).toBe(false); // "## End" — plain prose
	});

	it('a table cell that holds inline math is editable: math is modeled now (raw-block.ts)', () => {
		const mathCell = '<!-- @meta{layout=content} -->\n\n## Areas\n\n| Shape | Area |\n| --- | --- |\n| Circle | $\\pi r^2$ |';
		const doc = deckToDoc(['<!-- @meta{layout=title} -->\n\n# Deck', mathCell].join('\n\n---\n\n'));
		expect(doc.child(1).attrs.locked).toBe(false);
	});
	it('a table whose cell holds an unmodeled construct (inline HTML) STILL locks the whole slide', () => {
		const cell = '<!-- @meta{layout=content} -->\n\n## Areas\n\n| Shape | Area |\n| --- | --- |\n| Circle | <b>big</b> |';
		const doc = deckToDoc(['<!-- @meta{layout=title} -->\n\n# Deck', cell].join('\n\n---\n\n'));
		expect(doc.child(1).attrs.locked).toBe(true); // HTML in a cell → safe degradation to lock
	});
});

describe('inline code in the editor', () => {
	it('opts out of spellcheck — notation is not prose, so a pill or spark must not get a red squiggle', () => {
		const mark = deckSchema.marks.code.create();
		expect(deckSchema.marks.code.spec.toDOM?.(mark, true)).toEqual(['code', { spellcheck: 'false' }]);
	});

	it('still parses and emits inline code unchanged', () => {
		const src = '<!-- @meta{layout=content} -->\n\n## Status\n\nShipped `{SHIPPED, c2}` today.\n';
		expect(norm(rt(src))).toBe(norm(src));
	});
});
