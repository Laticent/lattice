import { describe, expect, it } from 'vitest';
import { buildDeckIndex } from '@/lib/deck-outline';
import { frontMatterBlock } from '../../lib/front-matter';
import BUILTIN_PAGES from './builtin-pages.json';
import { DECKS, deckSource } from './decks';
import { slideTotal } from './share-export';
import { clearAllDecks, deckMetaFor, deckPages, deckRendered, loadDeckList, onPagesMeasured, saveSource, shelfInternals, slideRendered, storeDeckPages } from './studio-store';

// The deck's pages as last known (owner, 2026-12-22, event bad7dac7): a whole-deck render's count for its exact text,
// else Lente's count per slide with each slide the preview measured counted as it rendered. Each test uses its own
// text: the measured counts live for the module, as they do for a page.
const pagesOf = (src: string, units?: readonly number[]) => deckPages(buildDeckIndex(src), frontMatterBlock(src), { units });

describe('deckPages', () => {
	it('ships each built-in deck with the count the PDF render measured, under its fingerprint', () => {
		for (const d of DECKS) {
			const src = deckSource(d);
			const shipped = (BUILTIN_PAGES as Record<string, number>)[shelfInternals.fnv(src)];
			expect(shipped, `${d.id} has a shipped count (node tools/build-builtin-pages.mjs)`).toBeGreaterThan(0);
			expect(pagesOf(src), d.id).toBe(shipped);
			// The switcher's row for a built-in never edited reads it too.
			expect(deckMetaFor(d.id), d.id).toBe(`${shipped} pages`);
		}
		expect(Object.keys(BUILTIN_PAGES)).toHaveLength(DECKS.length);
	});

	it('counts an edited built-in, or one the table does not hold yet, as Lente does', () => {
		const src = `${deckSource(DECKS[0])}\n\n---\n\n# One more slide`;
		const shipped = (BUILTIN_PAGES as Record<string, number>)[shelfInternals.fnv(deckSource(DECKS[0]))];
		expect(pagesOf(src)).toBe(shipped + 1);
	});

	it('counts a slide the preview split as it rendered, under its deck front matter only', () => {
		const fm = '---\nsize: portrait\n---\n\n';
		const tall = '# Tall one\n\n- a\n- b\n- c';
		const src = `${fm}# Cover\n\n---\n\n${tall}\n\n---\n\n# End`;
		expect(pagesOf(src)).toBe(3);
		slideRendered(frontMatterBlock(src), tall, 3, 1);
		expect(pagesOf(src)).toBe(5);
		expect(pagesOf(src, [0, 1])).toBe(4);
		// The same slide under another front matter is another render: its count does not carry.
		const other = src.replace('portrait', 'square');
		expect(pagesOf(other)).toBe(3);
		// Edited, the slide is new text: Lente's count stands until the preview measures it.
		expect(pagesOf(src.replace('- c', '- c\n- d'))).toBe(3);
	});

	it("stores nothing for a render Lente already counts, and drops a count a render no longer gives", () => {
		const slide = '# Same as Lente says';
		const src = `# Cover same\n\n---\n\n${slide}`;
		let heard = 0;
		const off = onPagesMeasured(() => heard++);
		slideRendered('', slide, 1, 1);
		expect(heard, 'a one-page render of a one-page slide writes nothing').toBe(0);
		slideRendered('', slide, 2, 1);
		expect(pagesOf(src)).toBe(3);
		slideRendered('', slide, 1, 1);
		expect(pagesOf(src), 'the slide fits again: Lente counts it').toBe(2);
		off();
		expect(heard).toBe(2);
		expect(JSON.parse(localStorage.getItem('lattice-studio-pages') ?? '{}')[shelfInternals.fnv(slide)]).toBeUndefined();
	});

	it("lets the preview's drawing of a built-in slide win over the shipped count", () => {
		const src = deckSource(DECKS[1]);
		const ix = buildDeckIndex(src);
		const shipped = (BUILTIN_PAGES as Record<string, number>)[shelfInternals.fnv(src)];
		const fm = frontMatterBlock(src);
		slideRendered(fm, ix.source.slice(ix.units[1].from, ix.units[1].end).trim(), 3, 1);
		expect(pagesOf(src)).toBe(shipped + 2);
		slideRendered(fm, ix.source.slice(ix.units[1].from, ix.units[1].end).trim(), 1, 1);
		expect(pagesOf(src)).toBe(shipped);
	});

	it("the switcher's row takes an export's total, and a count measured after the save", () => {
		const id = loadDeckList()[0].id;
		const src = '# Saved deck\n\n---\n\n# Two';
		saveSource(id, src, { pages: 2 });
		expect(deckMetaFor(id)).toBe('2 pages');
		deckRendered(src, 5);
		expect(deckMetaFor(id), 'an export of the stored text').toBe('5 pages');
		storeDeckPages(id, src, 4);
		expect(JSON.parse(localStorage.getItem('lattice-studio-list-titles') ?? '{}')[id][3]).toBe(4);
		storeDeckPages(id, `${src}!`, 9);
		expect(JSON.parse(localStorage.getItem('lattice-studio-list-titles') ?? '{}')[id][3], 'never for other text').toBe(4);
	});

	it('Delete Everything clears the measured counts with the decks', () => {
		deckRendered('# Cleared with the decks', 3);
		clearAllDecks();
		expect(localStorage.getItem('lattice-studio-pages')).toBeNull();
		expect(pagesOf('# Cleared with the decks')).toBe(1);
	});

	it('leaves a hidden slide out, whatever a render measured for it', () => {
		const hidden = '<!-- @meta{hide} -->\n\n## Backup slide';
		const src = `# Cover hidden\n\n---\n\n${hidden}`;
		slideRendered(frontMatterBlock(src), hidden, 4, 1);
		expect(pagesOf(src)).toBe(1);
	});

	it("takes an export's total for its exact text, never for a view or another text", () => {
		const src = '# Exported\n\n---\n\n# Second\n\n---\n\n# Third';
		deckRendered(src, 7);
		expect(pagesOf(src)).toBe(7);
		expect(pagesOf(src, [0, 1, 2]), 'a view counts its own slides').toBe(3);
		expect(pagesOf(`${src}!`)).toBe(3);
	});

	it('stores what it measured, and tells listeners only when a count changes', () => {
		let heard = 0;
		const off = onPagesMeasured(() => heard++);
		deckRendered('# Heard once', 2);
		deckRendered('# Heard once', 2);
		off();
		deckRendered('# Heard once', 3);
		expect(heard).toBe(1);
		const stored = JSON.parse(localStorage.getItem('lattice-studio-pages') ?? '{}');
		expect(stored[shelfInternals.fnv('# Heard once')]).toBe(3);
	});

	it('keeps at most 400 counts, dropping the oldest first', () => {
		deckRendered('# The oldest', 5);
		for (let i = 0; i < 400; i++) deckRendered(`# Filler ${i}`, 2);
		expect(pagesOf('# The oldest')).toBe(1);
		expect(pagesOf('# Filler 399')).toBe(2);
		expect(Object.keys(JSON.parse(localStorage.getItem('lattice-studio-pages') ?? '{}')).length).toBeLessThanOrEqual(400);
	});
});

describe('slideTotal', () => {
	it('counts top-level slides, never a section nested inside one', () => {
		expect(slideTotal('<section>a</section><section>b<section>inner</section></section><SECTION id="c">c</SECTION>')).toBe(3);
		expect(slideTotal('<div class="lattice"></div>')).toBe(0);
	});
});
